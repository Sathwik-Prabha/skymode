# Phase 2 weather trust and data integrity

Baseline commit `6d7a8c7` on `refinement/production-readiness`. See the [baseline findings](refinement-baseline.md#concrete-bugs-and-contradictions).

## Behavior

- The forecast can render while AQI is pending. AQI has a four-second deadline and updates only the matching forecast. Any outage fallback from the app's cache is marked stale with its last successful fetch time in the forecast city's timezone. The service worker no longer serves forecast or AQI responses from a second runtime cache.
- Background Web Push requires an Express deployment with `VITE_ENABLE_WEB_PUSH=true` and valid backend configuration. Static builds skip the endpoint and describe what in-session alerts can do.
- ERA5 comparisons report the actual seasonal temperature sample count and year coverage. Missing observations are skipped. HTTP 429 displays an unavailable state.
- Official warning details identify the issuer, area, issue time, validity and expiry when available. SKYMODE model-derived advisories have separate source and badges. The AQI card identifies its scale, estimate time and source. A US EPA AQI of 160 appears as Unhealthy in the health category and planner caveats. In-session and push weather notices use the weather-warning and model-advisory feeds. AQI health guidance appears separately on the dashboard and in the Assistant context.
- Warning and unhealthy AQI caveats reach the forecast summary, Today's Outlook, clothing, garden and outdoor planners, and Assistant. Outdoor timing and garden recommendations pause while an applicable safety concern is present.
- The precipitation forecast map identifies Open-Meteo model estimates and grid spacing, shows the forecast city time, and separates probability, hourly intensity, and the center cell's hourly accumulation. Unavailable grid cells remain unknown.
- Only the explicitly public `VITE_GOOGLE_MAPS_API_KEY` can configure browser Maps. Static forecast and geocoding do not require a private key.

## Consistency audit

Temperatures use Celsius in normalized data and convert for Fahrenheit display. Wind and precipitation use km/h and mm in normalized data. Formatting applies the relevant user preference, and precipitation probability stays in percent. US EPA and European indices use separate reported values and classifications. Garden and outdoor guidance now requires the data it relies on, and the garden planner states soil moisture, plant and local-condition assumptions.

Live city clocks use the selected IANA timezone. Forecast and sun times use the provider's local wall-clock fields. Outdoor windows crossing midnight label the following day. Polar conditions retain the provider's day/night flag. The existing moon phase is an estimate using the supplied UTC offset for offset-less forecast timestamps. That representation cannot distinguish the two occurrences of a repeated local hour at the fall DST transition. Coverage includes the DST clock boundary, cross-midnight formatting, polar solar state, conversions and nominal moon phases. The audit did not establish astronomical precision.

## Verification

- `npm test` passed 131 tests across the frontend and Worker, with zero failures or skips. Node emitted its experimental localStorage warning.
- `npx tsc --noEmit` passed with no diagnostics.
- `npm run build` passed. The main chunk was 431.67 kB (126.15 kB gzip). The PWA plugin still emitted its upstream `inlineDynamicImports` deprecation.
- A build with disposable unprefixed Maps, Gemini and VAPID key values contained none of those values anywhere in `dist/`.
- Local production Chrome with controlled responses verified forecast rendering before AQI, online cache fallback, ERA5 rate-limit copy, official warning and AQI 160 propagation, precipitation map labeling, and in-session alert enablement with zero calls to the push endpoint. Live provider incidents, operating-system notification delivery and production Express push delivery were outside that run.

This phase addresses the baseline's data and security findings. Its separate tablet navigation, precipitation map startup loading and mid-session WebGL context loss findings remain open.

## References

[Open-Meteo historical weather](https://open-meteo.com/en/docs/historical-weather-api) · [Open-Meteo forecast](https://open-meteo.com/en/docs) · [Open-Meteo air quality](https://open-meteo.com/en/docs/air-quality-api) · [AirNow AQI categories](https://www.airnow.gov/aqi/aqi-basics/)
