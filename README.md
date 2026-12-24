# SKYMODE v2.1

Live weather with a sky that follows each city's local sunlight, clouds, and precipitation.

[![Live demo](https://img.shields.io/badge/Live%20Demo-SKYMODE-6D4AFF?style=for-the-badge)](https://sathwik-prabha.github.io/skymode/)

![SKYMODE morning theme in Los Angeles](docs/theme-morning-los-angeles.jpg)

## Features

- **Solar-aware skies.** Morning, afternoon, evening, and night scenes follow the selected city's local time, sunrise, sunset, and weather.
- **3D Sky Observatory.** A Three.js scene shows live conditions and lets you scrub through the next 24 hours. It handles polar day and night and limits celestial visibility in fog.
- **Ask AI.** The global Weather Assistant uses Gemini function calling to look up live conditions, seven-day forecasts, and US AQI for cities worldwide.
- **Instant city search.** Popular Cities appear on focus. A public Cloudflare Worker queries Open-Meteo and Photon in parallel. The browser falls back to Open-Meteo if the Worker is unavailable. You can also type latitude and longitude to select a point directly.
- **Trace-drizzle reconciliation.** Current and hourly conditions use cloud cover when drizzle has both a low probability and a trace accumulation. Real rain and storms retain their reported conditions.
- **Forecast tools.** Compare and save cities, view precipitation forecast maps and air quality, and check local weather alerts and climate insights.

## Screenshots

| Morning — Los Angeles | Afternoon |
| --- | --- |
| ![SKYMODE morning theme in Los Angeles](docs/theme-morning-los-angeles.jpg) | ![SKYMODE afternoon theme](docs/theme-afternoon.jpg) |
| **Evening — Johannesburg** | **Night — Singapore** |
| ![SKYMODE evening theme in Johannesburg](docs/theme-evening-johannesburg.jpg) | ![SKYMODE night theme in Singapore](docs/theme-night-singapore.jpg) |

## Architecture and free-tier stack

| Layer | Stack |
| --- | --- |
| Dashboard | React 19, TypeScript, and Vite on GitHub Pages |
| 3D rendering | Three.js, loaded when you open the observatory |
| Weather and air quality | Open-Meteo |
| Location search | Open-Meteo Geocoding, Photon and OpenStreetMap |
| Weather Assistant | Cloudflare Workers, Gemini function calling, and live Open-Meteo data |
| Installable app | Workbox service worker with offline caching |

The project uses hosted free tiers, subject to provider limits and terms. Geocoding results may include data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Open-Meteo data is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Its hosted free API is for non-commercial use.

## Local development

Use Node.js 24 and npm. From the repository directory, run:

```sh
npm ci --ignore-scripts --legacy-peer-deps
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The forecast and city search work without an API key. The Weather Assistant uses the Worker setup below.

## Testing

The unit suite covers weather, geocoding, 3D telemetry, and chat utilities.

```sh
npm test
npx tsc --noEmit
npm run build
npm run preview -- --port 3000
```

Stop the development server before using port 3000 for preview. The production build is written to `dist/`.

## Cloudflare Worker setup

1. Bundle and deploy the Worker with Wrangler using the [deployment instructions](worker/README.md).
2. Add `GEMINI_API_KEY` under **Settings → Variables and Secrets** as a Worker secret. Keep the key in Cloudflare.
3. Set `VITE_WEATHER_API_URL` in your local `.env.local` to the Worker's public base URL. Vite embeds this URL in the client. The app uses `/api/weather-chat` for Ask AI. Set `VITE_GEOCODE_API_URL` only if you want public place search to use a different Worker than the default SKYMODE endpoint.
4. For GitHub Pages, set the same public URL as a repository **Actions variable** and rebuild. If you use a different site origin, add it to the Worker allowlist.

The Weather Assistant sends your prompt and selected weather context to the Worker. Saved cities and preferences stay in browser storage.

### Notification delivery

The static build supports local notifications while SKYMODE is open, subject to browser support and permission. For background delivery, build with `VITE_ENABLE_WEB_PUSH=true` and serve the app with the same-origin Express API and its configured VAPID keys. Deployments without that API can leave the flag unset.

Only `VITE_GOOGLE_MAPS_API_KEY` configures browser Maps. Treat it as public and restrict it to the intended origins and API in Google Cloud. Keep Gemini, VAPID private, and other server credentials outside Vite-prefixed variables.
