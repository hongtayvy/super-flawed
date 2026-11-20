# super_flawed (GitHub repo: super-flawed)

Real-time multiplayer party game, 3 to 8 players in private rooms: a judge flips a Super Power, everyone else plays a "Flaw" to sabotage it, the judge picks one winner, first to 5 wins. Live at https://superflawed.com. `README.md` documents all rules, the 16 Plot Twists, reconnect behavior and card-writing guidelines in detail.

## Structure: two packages
- Root = React client (React + TS + Vite, Tailwind 4, Socket.IO client, framer-motion). `src/pages/` (HomePage, Rules, Lobby, GameRoom), `src/contexts/GameContext.tsx` (socket + room state), `src/hooks/`, `src/components/{cards,game,layout,ui}`, `src/types/game.ts` (wire types), `src/socket.ts`.
- `server/` = Node + Express + Socket.IO. `server/src/`: `index.ts` (socket handlers), `room.ts` (engine: rounds, judging, reconnect), `cards.ts` (Power and Flaw data), `twists.ts` (twists as plain data), `deck.ts`, `config.ts` (rules/timing), `types.ts`; `server/scripts/check-cards.ts`.
- The server is authoritative: it deals hands, scores rounds and sends each client only its own view.

## Commands
- Server (port 4000): `cd server && npm install && npm run dev` (also `npm run build`, `npm start`, `npm run check-cards`)
- Client: `npm install && npm run dev` (http://localhost:5173, talks to localhost:4000 in dev), also `npm run build`, `npm run lint`
- After editing `server/src/cards.ts` run `npm run check-cards` in `server/` (duplicates, length, wording, licensed names, deck size).
- No automated test suite.

## Deploy
- Client on Cloudflare Pages, server on Render (`render.yaml`, rootDir `server`, Node 20, health check on the socket.io polling path). `src/socket.ts` uses `https://super-flawed.onrender.com` in production builds.
- Version stamp: bump `version` in BOTH `package.json` files (root and `server/`) to release; the landing footer shows site and server versions (server exposes `GET /version`).

## Conventions and gotchas
- Rules/twist text on the Rules page and landing page is read from `server/src/twists.ts`; other numbers mirror `server/src/config.ts`. Change data there, not in the UI copy.
- Adding a twist = adding an object to `twists.ts` (id, name, description plus engine flags like `passes`, `teamUp`, `hidePower`, `target`, `afterWinner`). Some twists have minimum player counts. Time Loop is deliberately switched off.
- Players are identified by a persistent player ID (kept in client localStorage), separate from the socket ID. Hand, score and judge-queue position belong to the player ID; reconnect re-attaches by ID. Do not key game state on socket IDs.
- Cards: no licensed characters; flaws start with "But" and must read naturally after any power. One `round` JSON log line per round feeds card win/swap stats.
- Hosting: Render free plan (`render.yaml`; Victor's vynco dashboard also lists it as a free service sharing the 750 monthly hours). The server sleeps when idle.
- Client `src/types/game.ts` and `server/src/types.ts` describe the same wire protocol; change both together.
- `.wrangler/` and `dist/` are gitignored.
