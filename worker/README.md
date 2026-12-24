# SKYMODE Weather AI Worker (free tier)

Why: GitHub Pages is static, so Weather AI needs this tiny backend to hold the Gemini key secretly. Never put the key in frontend code or chat.

## Deploy (when Sathwik approves)
1. From the repository root, run `npx wrangler deploy worker/weather-chat-worker.js --name skymode-weather-ai --compatibility-date 2026-12-24`. Wrangler bundles the geocoding module shared with the UI.
2. Worker -> Settings -> Variables and Secrets -> add secret `GEMINI_API_KEY` (Sathwik enters it himself in Cloudflare only).
3. Copy the worker URL, e.g. `https://skymode-weather.<account>.workers.dev`.
4. GitHub repo -> Settings -> Secrets and variables -> Actions -> **Variables** tab (not Secrets; the URL is public) -> New variable `VITE_WEATHER_API_URL` = worker base URL only, no path (frontend appends /api/weather-chat).
   - The deploy workflow passes this variable into the Vite build. Setting it only on a laptop does nothing for GitHub Pages.
5. Re-run the Deploy workflow (or push), then test Ask AI on the live site.

## Checks before calling it done
- Live site Ask AI answers a real question; browser network shows the worker URL, never a Gemini key.
- Wrong-origin request returns 403; empty message 400; GET 405 (all tested locally with a mocked Gemini, 23 Dec 2026).
- If the variable is unset, the frontend falls back to `/api/weather-chat` and shows its honest error (current behaviour).

## Studio warning
A Google AI Studio export can overwrite `src/services/weatherChat.ts` and `.github/workflows/deploy.yml`. Re-check both in the diff before pushing; main auto-deploys.
