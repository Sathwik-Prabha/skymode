# SKYMODE production-readiness baseline

Baseline source commit `f8baf8f437c250ae516c661204a1afa33a929ca6` matched GitHub `main` when the clean refinement worktree was created. This baseline was captured on Windows with Node.js `v26.13.1`, npm `11.20.0`, Vite `8.4.5`, and headless Chrome `159.0.8154.113`. Provider timestamps in the captures are December 24, 2026. The branch is documentation and browser evidence only.

## Reproduce

From the refinement checkout, without optional API URL or Google Maps environment overrides:

```powershell
npm.cmd ci --ignore-scripts --legacy-peer-deps --no-audit --no-fund
npm.cmd test
npx.cmd tsc --noEmit
npm.cmd run build
```

- **Tests:** 119 passed, 0 failed, 0 skipped across 18 test files. The npm test glob includes the Worker and chat transport suites.
- **Type checking and production build:** both exited 0. The existing `inlineDynamicImports` warning came from the PWA service-worker build. No 500 kB chunk warning.
- **Browser capture:** run `node docs/refinement-capture.cjs` from the checkout after building, with Chrome installed and `playwright` resolvable on Node's module path. This run used an existing local Playwright installation. The script serves `dist/` on an ephemeral loopback port, fetches the two forecast payloads, freezes each capture clock and supplies the case-specific fields below. Live upstream values can change between runs. [First browser log](refinement-browser-observations.json), [follow-up browser log](refinement-followup-observations.json), [live service probes](refinement-live-observations.json).
- The production build above uses the Vite root base. GitHub Pages uses `npx vite build --base=/skymode/` with deployment-supplied endpoint variables. URLs, content hashes, and sizes can differ with that configuration.

## Build output

These are the exact rounded size readings emitted by Vite for this run. The [full build transcript](refinement-build-output.txt) includes the filenames, precache count, build times and warning.

| Output | kB | gzip kB | Load path |
| --- | ---: | ---: | --- |
| `manifest.webmanifest` | 0.57 | — | PWA metadata |
| `index.html` | 3.43 | 1.28 | Navigation |
| `index-DEl_9sdN.css` | 150.75 | 23.94 | Eager stylesheet |
| `index-Bh2ANEfz.js` | 429.86 | 125.39 | Eager entry |
| `react-runtime-abKbf8a7.js` | 217.83 | 67.89 | Eager module preload |
| `rolldown-runtime-Dd404Og2.js` | 1.05 | 0.57 | Eager module preload |
| `workbox-window.prod.es5-Bd17z0YL.js` | 5.65 | 2.20 | Service-worker registration path |
| `PrecipitationRadar-D7Y0M-ly.js` | 43.40 | 14.19 | Dynamic import mounted by Forecast after data loads |
| `play-D20HPFKv.js` | 0.62 | 0.34 | Shared dynamic dependency, used by Radar and 3D Sky |
| `arrow-up-UNphrP1j.js` | 0.15 | 0.15 | Shared dynamic UI dependency |
| `SavedCities-D29kBPSG.js` | 13.61 | 4.50 | Saved tab |
| `CityCompare-B45Ig7g3.js` | 21.86 | 6.18 | Compare tab |
| `WeatherChatDrawer-tfm4pQ9X.js` | 18.10 | 6.65 | Ask AI drawer |
| `Sky3DObservatory-Dojjb-Jr.js` | 181.10 | 53.58 | 3D Sky tab |
| `three-core-B4NUy-mx.js` | 198.71 | 52.44 | 3D Sky dependency |
| `three-renderer--HE5UlJz.js` | 351.76 | 83.92 | 3D Sky dependency |
| Service-worker bundle before manifest injection, `sw.mjs` | 27.46 | 9.08 | Generated as `dist/sw.js` after manifest injection |

The initial entry and its two preload scripts total **648.74 kB minified / 193.85 kB gzip** before CSS and dynamic requests. The three observatory chunks total **731.57 kB / 189.94 kB gzip**. The PWA precaches **31 entries / 1868.21 KiB**. Most lazy chunks can still transfer during service-worker installation. The 3D entry and Three.js chunks are excluded from precache and cached after use.

## Feature audit

The baseline code integrates the React tabs and navigation, preferences and storage, weather/AQI/radar/archive/geocoding/alert/notification requests, outfit and garden scoring, Cloudflare chat and geocoding, Three.js scene modules, semantic CSS contrast and reduced-motion rules, and the Vite/PWA and Node test pipelines. File references below identify the implementation paths reviewed. Test outcomes distinguish the local production bundle with real providers, the public production site, and controlled browser probes.

| # | Feature | Browser or code evidence |
| --- | --- | --- |
| 1 | Global place search including Vijayawada | Local production browser hit the live geocode Worker (200). Three Vijayawada results, first `Vijayawada, NTR, Andhra Pradesh, India`. Search cache, stale-response suppression and instant coordinates covered by `src/utils/locationSearch.test.ts` and `src/utils/geocoding.test.ts`. `src/components/LocationSearch.tsx`, `src/services/locationSearch.ts`, `worker/weather-chat-worker.js`. |
| 2 | City forecast, timezone and background | Selected Vijayawada in Chrome and confirmed live forecast timezone `Asia/Kolkata`, WMO 0, and night scene. Captures separately exercise the evening and rainy scene combinations. `src/services/openMeteo.ts`, `src/App.tsx`, `src/utils/atmosphere.ts`, `src/components/WeatherHero.tsx`, `src/components/LiquidBackdropCanvas.tsx`. |
| 3 | Celsius/Fahrenheit | Flipped the header toggle to Fahrenheit and back to Celsius on the local production build. Unit formatters also have unit tests. `src/components/Header.tsx`, `src/utils/weather.ts`. |
| 4 | Compare and swap A/B | Local production browser exercised Compare and the A/B swap. The follow-up waited for both headings and verified New York / Tokyo became Tokyo / New York. `src/components/CityCompare.tsx:349` and `:442`. |
| 5 | Favorite add, read, reorder and remove | Local production browser saved Vijayawada, moved it after New York, reloaded to verify persistence, then removed it. `src/components/SavedCities.tsx`, `src/App.tsx`, `src/hooks/useLocalStorage.ts`. |
| 6 | Hourly chart and expanded daily | Switched to Temp & rain chart, found its accessible chart, and expanded the first day with `aria-expanded=true`. `src/components/HourlyForecast.tsx`, `src/components/DailyForecast.tsx`. |
| 7 | Precipitation animation and AQI scale | Exercised radar Play and Pause with live forecast grid data, and selected EU EAQI then US EPA. No Google Maps key was configured in this baseline, so the standalone canvas path was exercised. Actual Google Maps overlay and its quota fallback remain unverified. `src/components/PrecipitationRadar.tsx`, `src/services/radar.ts`, `src/components/WeatherInsights.tsx`. |
| 8 | Weather Assistant city and AQI context | Public GitHub Pages chat made a real Worker request and returned 200. The answer named Vijayawada, clear night, 25°C and US AQI 159. Client context assembly and both answer paths were reviewed. `src/components/WeatherChatDrawer.tsx`, `src/utils/weatherChat.ts:103`, `src/services/weatherChat.ts`, `worker/weather-chat-worker.js`. |
| 9 | 500 px mobile navigation | Four visible nav buttons (Forecast, 3D Sky, Compare, Saved) and document width 500 px with no horizontal overflow. Captures also show 320/390 mobile, 768 tablet, and 1440 desktop variants. The 768 visual tablet buttons exist outside a navigation landmark (see findings). `src/components/Header.tsx:235` and `:289`. |
| 10 | WebGL fallback | Local Chrome with WebGL context creation explicitly disabled displayed **3D Sky Unavailable**. The separate software WebGL run rendered the canvas on two visits and removed it on exit. `src/components/Sky3DObservatory.tsx:387` and `:1413`. |

## Higher-risk paths

| Area | Observed and still open |
| --- | --- |
| WebGL disposal, context loss, device performance | Headless Chrome software WebGL rendered on two mounts and unmounted without captured page errors. Teardown cancels the frame loop, disconnects listeners and disposes controls, render targets, atmosphere, celestial objects, geometry and textures. Reviewed `src/components/Sky3DObservatory.tsx:1413` and all eight modules under `src/scene/`. Physical GPU performance, heap/GPU resource growth, reduced-power devices, context loss and restore were not verified. |
| GPS | The deployed browser accepted a Playwright geolocation fix at Vijayawada and persisted `16.51, 80.65`, rounded from the supplied coordinates. Controlled denied and timed-out callbacks displayed the expected notices locally. Code review identified the selection epoch guards and approximate-location threshold. Physical GPS accuracy, browser/OS permission prompts, approximate fixes and stale in-flight races were not exercised. `src/App.tsx:154` and `:338`, `src/services/openMeteo.ts:187`. |
| Notifications | Production `/api/push/public-key` returned HTTP 404. The client falls back to in-browser monitoring and can display local notifications where permission and APIs allow it. A service worker alone does not make saved-city polling run with the tab closed. Real OS delivery, background VAPID delivery, iOS installed-PWA permission and notification click-through were not verified. `src/services/notifications.ts:156`, `src/hooks/useAlertNotifications.ts:191` and `:344`, `src/sw.ts`, `server.ts:616`. |
| Offline/stale recovery | The warm-cache probe went offline and reloaded an already visited Vijayawada forecast. Chrome showed the offline banner and loaded the cached city. Source path uses about five minutes for fresh forecast and up to six hours for stale forecast. Cold install offline, worker upgrades, expired data and online upstream failure still need runtime coverage. `src/sw.ts`, `src/hooks/useWeather.ts:85`, `src/services/openMeteo.ts:28` and `:169`. |
| Historical climate normals | Archive HTTP 429 blocked a live normals calculation for Vijayawada. Tests for the math passed. Reviewed archive period, ±7 calendar days, missing-field filtering, percentiles, wet-day frequency and cache. Thirty-year coverage and the numerical output for the requested cities were not confirmed against live data. `src/services/climateNormals.ts:82`, `src/utils/climate.ts:85`, `src/components/ClimateAnomaliesCard.tsx:119`. |
| Client keys and public endpoints | No Google API key or PEM private-key pattern was found in emitted JS assets in this environment. Gemini and VAPID private keys are read in the backend. The optional Maps key is embedded when supplied, as required for browser Maps, so any deployed key needs upstream HTTP referrer/API restrictions. The local bundle scan cannot certify deployed bundles or provider-side restrictions. `vite.config.ts:12`, `src/components/PrecipitationRadar.tsx:60`, `worker/weather-chat-worker.js:426`, `server.ts:52` and `:383`. |
| Styling/planners and alert data | Viewed responsive color/contrast behavior at five widths, and reviewed tokens, liquid-glass overrides and reduced motion in `src/index.css`. Inspected application wiring for outfit and gardening (`src/components/LifestyleCards.tsx`, `src/utils/outfitPlanner.ts`, `src/utils/gardenPlanner.ts`) and official NWS vs forecast-derived alert labels (`src/services/alerts.ts`, `src/utils/alerts.ts`, `src/components/WeatherAlertsBanner.tsx`). No full contrast conformance, screen-reader, gardening advice outcome, real severe-alert delivery or cross-browser certification was performed. |

## Concrete bugs and contradictions

1. **The public static site has no background Web Push backend.** The public-key URL returned 404. `src/services/notifications.ts:170` calls a root-relative route implemented by Express in `server.ts:616`, while `.github/workflows/deploy.yml:33` uploads only `dist/`. The local notification path can still work while the browser runs. Treat background push as unavailable on this deployment.
2. **Forecast can wait indefinitely for optional AQI.** `src/services/openMeteo.ts:143` joins forecast and AQI with `Promise.all` under the caller's abort signal and supplies no per-request deadline. An AQI connection that remains pending prevents display of a successful forecast until canceled. A rejected AQI request is already handled.
3. **Online upstream failure can serve stale forecasts without the cached-forecast banner.** `src/services/openMeteo.ts:169` converts a network/upstream failure to a fulfilled cached response. `src/hooks/useWeather.ts:85` only flags that fulfilled response when `navigator.onLine` is false. The banner at `src/App.tsx:673` is consequently hidden during an online upstream outage, even though relative update age can still signal age elsewhere.
4. **A single-year climate sample can be labeled “1991–2020.”** `src/utils/climate.ts:142` requires only five temperature records, and `:159` uses the full-period label when all samples are from one year. `src/services/climateNormals.ts:97` also describes ERA5 but leaves the archive model unspecified in the actual query.
5. **Garden scores treat missing rain and wind as measured zero.** `src/utils/gardenPlanner.ts:20`, `:76`, and `:110` default missing precipitation or wind to zero, which can reward incomplete data as dry, calm conditions and drive watering copy.
6. **The Maps config can publish an operator's unprefixed key.** `vite.config.ts:14` accepts both browser-designated `VITE_GOOGLE_MAPS_API_KEY` and the generic `GOOGLE_MAPS_API_KEY`, then injects either value into the browser bundle at `:23`. The keyless baseline contained no matching key patterns. This is a config-path issue, not evidence of a leaked production key.
7. **Tablet navigation loses its landmark.** The 768 px capture has usable tablet buttons but Chrome reported no visible native nav. The tablet controls use plain containers at `src/components/Header.tsx:235`, while the desktop and mobile controls use named `nav` landmarks at `:111` and `:289`.
8. **Radar is split but still part of normal Forecast startup.** `src/App.tsx:45` lazy-imports the code; `:778` mounts its Suspense boundary as soon as the forecast bundle exists. `src/components/PrecipitationRadar.tsx:456` starts the regional grid fetch at mount. The intersection observer defers the optional Google map, not the radar module or data request. Avoid counting that 43.40 kB chunk as an exclusively on-interaction saving.
9. **Initial WebGL failure has a fallback, but mid-session loss has no app-level fallback.** `src/components/Sky3DObservatory.tsx:387` handles renderer construction failures. Its pointer, frame and visibility handlers and cleanup at `:1413` do not handle a `webglcontextlost` event in application UI. Three.js can attempt recovery, but the baseline does not establish that the running scene recovers or presents a user-visible state.

## Before screenshots

Actual headless Chrome viewport captures of the baseline UI. The test fixed the clock and used live Open-Meteo forecast payloads as the starting point; the rows below describe the inputs overridden via browser routing. These are controlled reproductions, not claims about the weather at those moments.

- **Vijayawada evening / AQI 160.** Open-Meteo supplied WMO 0 and a local 17:41 sunset. The browser clock and current observation were set to 17:33 IST and the AQI feed was supplied with US AQI 160. The app selected `evening` and raised the model-based air-quality notice.
- **New York rain.** Open-Meteo supplied WMO 65 at 09:00 local. The capture fixed that observation time and used WMO 63, 1.6 mm current precipitation, 98% cloud cover, 90% matching-hour probability and a controlled AQI of 45. The app selected `morning` and `rain`.

| Width | Vijayawada | New York |
| ---: | --- | --- |
| 320 px | [Evening / AQI 160](refinement-screenshots/vijayawada-320.jpg) | [Rain](refinement-screenshots/new-york-320.jpg) |
| 390 px | [Evening / AQI 160](refinement-screenshots/vijayawada-390.jpg) | [Rain](refinement-screenshots/new-york-390.jpg) |
| 500 px | [Evening / AQI 160](refinement-screenshots/vijayawada-500.jpg) | [Rain](refinement-screenshots/new-york-500.jpg) |
| 768 px | [Evening / AQI 160](refinement-screenshots/vijayawada-768.jpg) | [Rain](refinement-screenshots/new-york-768.jpg) |
| 1440 px | [Evening / AQI 160](refinement-screenshots/vijayawada-1440.jpg) | [Rain](refinement-screenshots/new-york-1440.jpg) |

All ten scenarios had document scroll width equal to viewport width. The initial browser log keeps the first-pass locator mismatch for favorites; the follow-up evidence uses the control's actual accessible name. No build artifacts are tracked.
