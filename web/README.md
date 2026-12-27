# car-sim web layer

The public web presence for **car-sim**, a realistic driving simulator built in Unreal Engine 5.
This Next.js app is what gets deployed to **Vercel** — the game binary itself is distributed
on **itch.io** (see `/download`).

## What's inside
- `/` — marketing / landing page
- `/download` — download page + system requirements + controls (links to itch.io)
- `/leaderboard` — global fastest-lap board (client) + submit form (for API testing)
- `/api/leaderboard` — GET (list) and POST (submit a lap) endpoints

## Local development
```bash
npm install
npm run dev      # http://localhost:3000
```

Without a Vercel KV store configured, the leaderboard uses an in-memory fallback seeded with
sample laps. It resets when the dev server restarts — fine for local testing.

## Persisting the leaderboard (Vercel KV)
On Vercel, create a KV store and link it to the project, then the app uses it automatically
(no code change). It reads these env vars:
```
KV_REST_API_URL=...
KV_REST_API_TOKEN=...
```
If those are absent at runtime, it silently falls back to in-memory (non-persistent).

> For production scale you may swap `lib/leaderboard.ts` for Postgres/Supabase or Upstash
> Redis — the `listLeaderboard` / `addEntry` interface stays the same.

## Deploy to Vercel
```bash
# From this folder, with the Vercel CLI:
vercel            # preview
vercel --prod     # production
```
Or push this `web/` folder to a Git repo and import it in the Vercel dashboard. Vercel detects
Next.js automatically.
