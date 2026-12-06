# RoadGuard AI photo validation server

Sends complaint, inspector-evidence and resolution photos to a vision-capable Claude model and returns
`{ status, authentic, confidence, note }`, which the web app uses to allow or block submission.

## Run
1. `cd server && cp .env.example .env` and fill in `ANTHROPIC_API_KEY` and `FIREBASE_API_KEY`
   (the same web API key as `VITE_FIREBASE_API_KEY`).
2. `npm start`   (Node 18+, no `npm install` needed; keep this terminal open while using the app)
3. In the web app's `.env`: `VITE_AI_API_URL=http://localhost:8787`, then restart `npm run dev`.
4. Check: open `http://localhost:8787/health`.

## Deploy
Any Node host works (Render, Railway, Fly, Cloud Run). Set the same variables, set `ALLOWED_ORIGIN` to your
site's address, and put the server's HTTPS address in `VITE_AI_API_URL`.

## Notes
- Only signed-in app users (citizens are anonymous Firebase users) can call it; each user is limited to
  `RATE_PER_HOUR` checks. Every photo check is a paid model call, so keep this limit.
- Model: `AI_MODEL` (default `claude-sonnet-5-5`). Use `claude-opus-5-5` for the hardest cases, `claude-haiku-5-5` to cut cost.
- Tests: `node --test` (uses fake model and sign-in endpoints; makes no real API calls).
- This check runs when the form is used. To make it binding even against someone writing to Firestore directly,
  have this server record the verdict on the complaint and make the Firestore rules require it.
