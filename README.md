# SidelineReel — Frontend

SidelineReel turns one full youth-sports game video into highlight reels
automatically. A coach uploads a game; the AI watches it, finds the scoring
plays, and cuts a game reel plus a reel for every player. The coach shares
reels with families by email — no scrubbing through hours of footage.

This repository is the web frontend. The API lives in the companion
backend repository (`sideline-reel-backend`) and the background
processing worker in its own repository (`sideline-reel-processor`).

- **Live app:** https://sideline-frontend-y7rlydmpfa-uc.a.run.app
- **Backend API:** https://sideline-backend-y7rlydmpfa-uc.a.run.app

## Features

- **Landing page** with a real, fully processed sample game (watchable
  without an account), feature overview, and Free/Premium pricing.
- **Accounts** — Supabase Auth: Google sign-in or email. Two public demo
  accounts (Free and Premium) are offered as one-click buttons on the
  sign-in page so anyone can evaluate the product end to end.
- **Upload & live progress** — signed-URL upload straight to storage, then
  a processing view that observes the background worker: windows cut,
  plays checked, plays being double-checked, an ETA computed from the
  job's own measured pace, and a partial reel that becomes watchable
  while processing continues.
- **My Reels** — Games and Players tabs with search/filter. Player reels
  are generated for everyone; on the Free tier they are locked (player
  name and moment count visible, playback blocked server-side) and
  Premium unlocks them.
- **Sharing** — any reel or single play can be shared to named email
  recipients. Each share gets an unguessable token link (`/s/<token>`);
  revoking a share kills the link.
- **Premium** — $20/month via a Stripe Payment Link; the tier is applied
  by the backend webhook.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 15 (App Router) + React 19 |
| Auth & data client | Supabase (`@supabase/supabase-js`, `@supabase/ssr`) |
| Hosting | Google Cloud Run (project `sideline-reel-worker`, us-central1) |
| API | SidelineReel backend (separate repo) over REST with the user's Supabase JWT |

## How it fits together

```
Browser ──► this app (Next.js) ──► Backend REST API ──► Supabase (Postgres + Storage)
                │                        │
                └── Supabase Auth ◄──────┘        └──► Processing worker (Cloud Run Jobs, `sideline-reel-processor` repo)
```

The browser never holds a service-role key. Uploads go directly to
Supabase Storage on a signed URL issued by the backend; all reel data is
read through the backend, which enforces per-user ownership and tier
rules before minting any playback URL.

## Project structure

```
app/            Routes: landing (/), login, auth callbacks, dashboard,
                upload + processing view, reel pages, share view (/s/[token])
components/     Nav, SampleGame (landing sample), SegmentPlayer, UpgradeButton
lib/            api.js (backend client), supabase.js / supabase-server.js,
                players.js, frames.js
public/         Landing imagery
```

## Local setup

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev                  # http://localhost:3000
```

The backend must be running (or point `NEXT_PUBLIC_BACKEND_URL` at the
production API).

## Environment variables

Names only — values live in the Cloud Run service configuration (and
locally in `.env.local`, which is git-ignored). See `.env.example`.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (auth + client) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (public, RLS-bound) |
| `NEXT_PUBLIC_BACKEND_URL` | Base URL of the SidelineReel backend API |
| `SUPABASE_URL` | Supabase URL used by server-side auth helpers |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |

## Deployment

Deployed to Google Cloud Run: the `Dockerfile` in this repo is built by
Cloud Build (`cloudbuild.yaml`) and the resulting image is rolled out
to the `sideline-frontend` Cloud Run service (us-central1).
