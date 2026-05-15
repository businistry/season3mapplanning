require("dotenv").config();

const http = require("http");
const path = require("path");
const express = require("express");
const { Pool, Client } = require("pg");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
const server = http.createServer(app);
const port = Number(process.env.PORT || 3000);
const defaultRoom = process.env.SEASON3_ROOM || "season3";
const instanceId = `${process.pid}-${Date.now()}`;
const rooms = new Map();
const postgresConfig = buildPostgresConfig();
const pool = postgresConfig ? new Pool(postgresConfig) : null;
let notificationClient = null;

function defaultAlliances() {
  return [
    { id: "a1", name: "Alliance 1", color: "#70ad47" },
    { id: "a2", name: "Alliance 2", color: "#5b9bd5" },
    { id: "a3", name: "Alliance 3", color: "#ffc000" },
    { id: "a4", name: "Alliance 4", color: "#c00000" }
  ];
}

function buildPostgresConfig() {
  if (!process.env.DATABASE_URL) return null;

  const config = {
    connectionString: process.env.DATABASE_URL
  };

  try {
    const url = new URL(process.env.DATABASE_URL);
    if (url.searchParams.get("channel_binding") === "require") {
      config.enableChannelBinding = true;
    }
    if (process.env.PGSSLMODE === "require" && !url.searchParams.has("sslmode")) {
      config.ssl = { rejectUnauthorized: false };
    }
  } catch (error) {
    if (process.env.PGSSLMODE === "require") {
      config.ssl = { rejectUnauthorized: false };
    }
  }

  return config;
}

function normalizeSharedState(input) {
  const alliances = Array.isArray(input?.alliances) && input.alliances.length
    ? input.alliances
    : defaultAlliances();
  return {
    alliances: alliances
      .filter(item => item && item.id && item.name)
      .map(item => ({
        id: String(item.id),
        name: String(item.name),
        color: /^#[0-9a-f]{6}$/i.test(item.color || "") ? item.color : "#70ad47"
      })),
    claims: input?.claims && typeof input.claims === "object" ? input.claims : {},
    updatedAt: Date.now()
  };
}

async function initStorage() {
  if (!pool) {
    console.log("No DATABASE_URL set; using in-memory room storage.");
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS map_room_states (
      room TEXT PRIMARY KEY,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await startRoomNotifications();
  console.log("Persistent room storage connected.");
}

async function startRoomNotifications() {
  notificationClient = new Client(postgresConfig);
  notificationClient.on("notification", async message => {
    if (message.channel !== "season3_room_state") return;
    let payload;
    try {
      payload = JSON.parse(message.payload);
    } catch (error) {
      return;
    }
    if (!payload.room || payload.instanceId === instanceId) return;

    const state = await readRoomState(payload.room);
    if (!state) return;
    rooms.set(payload.room, state);
    broadcast(payload.room, { type: "state", room: payload.room, state });
  });
  notificationClient.on("error", error => {
    console.error("Postgres notification listener error", error);
  });
  await notificationClient.connect();
  await notificationClient.query("LISTEN season3_room_state");
}

async function readRoomState(room) {
  if (!pool) return rooms.get(room);
  const result = await pool.query(
    "SELECT state FROM map_room_states WHERE room = $1",
    [room]
  );
  return result.rows[0]?.state ? normalizeSharedState(result.rows[0].state) : null;
}

async function loadRoomState(room, fallbackState) {
  if (rooms.has(room)) return rooms.get(room);

  const stored = await readRoomState(room);
  if (stored) {
    rooms.set(room, stored);
    return stored;
  }

  const initialState = normalizeSharedState(fallbackState);
  await saveRoomState(room, initialState, { notify: false });
  return initialState;
}

async function saveRoomState(room, nextState, options = {}) {
  const state = normalizeSharedState(nextState);
  rooms.set(room, state);
  if (!pool) return state;

  await pool.query(
    `
      INSERT INTO map_room_states (room, state, updated_at)
      VALUES ($1, $2::jsonb, now())
      ON CONFLICT (room)
      DO UPDATE SET state = EXCLUDED.state, updated_at = now()
    `,
    [room, JSON.stringify(state)]
  );

  if (options.notify !== false) {
    await pool.query(
      "SELECT pg_notify('season3_room_state', $1)",
      [JSON.stringify({ room, instanceId, updatedAt: state.updatedAt })]
    );
  }

  return state;
}

function send(socket, payload) {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(payload));
}

function broadcast(room, payload, exceptSocket) {
  for (const client of wss.clients) {
    if (client !== exceptSocket && client.room === room) send(client, payload);
  }
}

app.get("/activity-config.js", (request, response) => {
  response.type("application/javascript");
  response.send(`window.SEASON3_ACTIVITY_CONFIG = ${JSON.stringify({
    discordClientId: process.env.DISCORD_CLIENT_ID || "",
    room: defaultRoom,
    sync: true
  })};`);
});

app.get("/", (request, response) => {
  response.sendFile(path.join(__dirname, "map_planner.html"));
});

app.get("/health", (request, response) => {
  response.json({
    ok: true,
    rooms: rooms.size,
    storage: pool ? "postgres" : "memory"
  });
});

app.use(express.static(__dirname));

const wss = new WebSocketServer({ server, path: "/sync" });

wss.on("connection", (socket, request) => {
  const url = new URL(request.url, "http://localhost");
  const room = url.searchParams.get("room") || defaultRoom;
  socket.room = room;
  socket.isAlive = true;

  socket.on("pong", () => {
    socket.isAlive = true;
  });

  socket.on("message", async raw => {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      return;
    }

    if (message.type === "hello") {
      try {
        const state = await loadRoomState(room, message.state);
        send(socket, { type: "state", room, state });
      } catch (error) {
        console.error(`Failed to load room ${room}`, error);
        send(socket, { type: "error", message: "Could not load this room." });
      }
      return;
    }

    if (message.type === "state") {
      try {
        const state = await saveRoomState(room, message.state);
        broadcast(room, { type: "state", room, state }, socket);
      } catch (error) {
        console.error(`Failed to save room ${room}`, error);
        send(socket, { type: "error", message: "Could not save this room." });
      }
    }
  });
});

const heartbeat = setInterval(() => {
  for (const client of wss.clients) {
    if (client.isAlive === false) {
      client.terminate();
      continue;
    }
    client.isAlive = false;
    client.ping();
  }
}, 30000);

async function shutdown() {
  clearInterval(heartbeat);
  for (const client of wss.clients) client.close(1001, "Server shutting down");
  server.close();
  if (notificationClient) await notificationClient.end().catch(() => {});
  if (pool) await pool.end().catch(() => {});
}

process.on("SIGTERM", () => {
  shutdown().finally(() => process.exit(0));
});

initStorage()
  .then(() => {
    server.listen(port, () => {
      console.log(`Season 3 map planner running at http://localhost:${port}`);
    });
  })
  .catch(error => {
    console.error("Failed to start persistent storage", error);
    process.exit(1);
  });
