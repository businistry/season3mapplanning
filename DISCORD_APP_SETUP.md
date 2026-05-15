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

This first pass uses in-memory sync. That is enough for local testing and a first hosted prototype, but production should add persistent storage such as Firebase, Supabase, Redis, or a database so the plan survives server restarts.
