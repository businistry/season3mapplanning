# Discord App Setup

This branch turns the planner into a hosted web app with live shared planning state.

## Local test

```bash
npm install
npm run dev
```

Open `http://localhost:3000/map_planner.html`.

`npm run dev` builds the local Discord Activity client bundle, then starts the planner server.

The plain `file://` version still works as a local-only copy. The hosted version connects to `/sync` and shares assignments with other users in the same room.

If `DATABASE_URL` is set, the server persists each room to Postgres. If it is not set, the server falls back to in-memory storage for local testing.

## Rooms

Use a room query string to keep different servers or planning groups separate:

```text
http://localhost:3000/map_planner.html?room=my-server-name
```

## Discord Activity path

1. Create a Discord application in the Developer Portal.
2. Enable Activities for the application.
3. Host this Node app somewhere with HTTPS and WebSocket support.
4. Set `DISCORD_CLIENT_ID` in the hosting environment.
5. Point the Activity URL mapping at the hosted planner URL.
6. Launch the Activity from Discord's default Entry Point command or add commands later.

## Render persistent storage

1. In Render, create a Postgres database in the same region as the web service.
2. Copy the database's internal connection URL.
3. In the web service environment variables, set `DATABASE_URL` to that internal URL.
4. Redeploy the web service.
5. Visit `/health`; it should report `"storage":"postgres"`.

Use the internal URL when the app and database are in the same Render account and region. It keeps the app-to-database traffic on Render's private network.

For Neon, paste the pooled connection string into `DATABASE_URL`. If the URL includes `sslmode=require&channel_binding=require`, the server enables TLS and channel binding automatically.

The server creates the `map_room_states` table automatically on startup. Each room is saved as one JSON document, so `?room=my-server-name` keeps that server's plan separate.

## Realtime behavior

Clients connect to `/sync` with WebSockets. The server saves every update to Postgres, broadcasts it to users in the same room, and uses Postgres notifications so another running instance can reload and broadcast the same room update. The browser reconnects automatically if the socket drops.
