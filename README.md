# SKYMODE
SKYMODE v2 is a weather PWA built with React, TypeScript, Vite and Three.js. It shows live Open-Meteo forecasts over sky backgrounds that change with the city local time and weather condition, with a 3D Sky Observatory, city comparison, saved cities, radar, air quality, outfit and garden planning, and a Weather Assistant. Built with Google AI Studio assistance.

**Live demo:** https://sathwik-prabha.github.io/skymode/

![SKYMODE morning theme in Los Angeles](docs/theme-morning-los-angeles.jpg)

## Features
- Live forecasts, next 6 hours, 24-hour and 7-day views, air quality and climate insights
- Morning, afternoon, evening and night sky backgrounds with live weather effects
- 3D Sky Observatory, city comparison, saved cities, precipitation radar
- Outfit and garden planning, weather alerts, installable PWA with offline caching
- Weather Assistant through a server endpoint; no API key in the frontend

## Themes
The sky background follows the city's local time of day:

| Morning — Los Angeles | Afternoon |
| --- | --- |
| ![SKYMODE morning theme in Los Angeles](docs/theme-morning-los-angeles.jpg) | ![SKYMODE afternoon theme](docs/theme-afternoon.jpg) |
| **Evening — Johannesburg** | **Night — Singapore** |
| ![SKYMODE evening theme in Johannesburg](docs/theme-evening-johannesburg.jpg) | ![SKYMODE night theme in Singapore](docs/theme-night-singapore.jpg) |

## Local development
Requires Node.js 24 and npm. Dependency installation, type checking, unit tests and production build passed in the audit environment; the production build and PWA build pass, along with 77 utility tests.

```sh
npm ci --ignore-scripts
npm test
npm run lint
npm run build
npm run dev
```

Open http://localhost:3000. For development only. No secrets or paid services are required for the intended zero-cost configuration, subject to third-party free API terms and limits. Weather Assistant needs VITE_WEATHER_API_URL pointing to a deployed worker/server with a Gemini key in server secrets. Do not expose the development server publicly.

## Data and privacy
Forecasts, air quality, historical weather and search suggestions use Open-Meteo (https://open-meteo.com/) — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Data is transformed and displayed by the application. The hosted free API is limited to non-commercial use; check current terms and self-host for commercial deployment. Saved cities and preferences stay in local browser storage. The Weather Assistant sends the current weather context and your question to the configured server endpoint; do not enter personal or sensitive information. Forecasts and advisories are informational; follow official weather and emergency guidance.

For searches of three or more characters, the app also sends the place name to [Photon](https://photon.komoot.io/) when Open-Meteo is unavailable or returns no strong matches. If suggestions are empty, press Enter or select **Search OpenStreetMap** to send the place name to [Nominatim](https://operations.osmfoundation.org/policies/nominatim/). Results © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The public endpoint forbids autocomplete and limits the entire application to one request per second. The browser cooldown only covers one page. For larger deployments use a shared rate-limited proxy or a dedicated provider.

## Release status
v2 major update. Verify the deployed endpoint, privacy notice, accessibility, performance, and third-party terms before production or commercial use.
