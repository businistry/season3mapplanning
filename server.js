require("dotenv").config();

const http = require("http");
const path = require("path");
const express = require("express");
const { WebSocketServer, WebSocket } = require("ws");

const app = express();
const server = http.createServer(app);
const port = Number(process.env.PORT || 3000);
const defaultRoom = process.env.SEASON3_ROOM || "season3";
const rooms = new Map();

function defaultAlliances() {
  return [
    { id: "a1", name: "Alliance 1", color: "#70ad47" },
    { id: "a2", name: "Alliance 2", color: "#5b9bd5" },
    { id: "a3", name: "Alliance 3", color: "#ffc000" },
    { id: "a4", name: "Alliance 4", color: "#c00000" }
  ];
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
  response.json({ ok: true, rooms: rooms.size });
});

app.use(express.static(__dirname));

const wss = new WebSocketServer({ server, path: "/sync" });

wss.on("connection", (socket, request) => {
  const url = new URL(request.url, "http://localhost");
  const room = url.searchParams.get("room") || defaultRoom;
  socket.room = room;

  socket.on("message", raw => {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      return;
    }

    if (message.type === "hello") {
      if (!rooms.has(room)) rooms.set(room, normalizeSharedState(message.state));
      send(socket, { type: "state", room, state: rooms.get(room) });
      return;
    }

    if (message.type === "state") {
      const state = normalizeSharedState(message.state);
      rooms.set(room, state);
      broadcast(room, { type: "state", room, state }, socket);
    }
  });
});

server.listen(port, () => {
  console.log(`Season 3 map planner running at http://localhost:${port}`);
});
