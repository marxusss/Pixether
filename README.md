# Pixether

An interactive pixel weather forecast and material sandbox powered by WebGPU. Drag forecast panels, explore weather, paint materials and watch the scene respond.

## Development

Requires Node.js 22.12+, npm, Git (for the pinned TypeGPU compiler patch), and a WebGPU-capable browser. Run:

```sh
npm ci
npm run dev
npm run build
npm run typecheck
npm test
```

Run `npm run test:unit` or `npm run test:browser` separately. For the compiled bundle smoke test, set `PIXETHER_PRODUCTION=1` before running `npm test`. Live API verification is optional (`PIXETHER_LIVE=1` with the production flag).

Tests use Microsoft Edge with a WebGPU-capable GPU. The native **Text forecast** panel provides current, hourly and daily weather with keyboard-operable city search, including when WebGPU is unavailable. GPU errors show a reload control; the native forecast remains usable. Production hosting must use HTTPS (localhost also works for development). Weather data and location search are provided by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free API is intended for noncommercial use subject to its terms. Forecasts refresh every 15 minutes; if the network is unavailable, a cached forecast less than 24 hours old is displayed as stale and retried after one minute; location permission is optional. Forecast data and rounded coordinate cache keys are cached locally; entries expire after 24 hours and are pruned when the app opens or refreshes. Weather requests (including coordinates) are sent directly to Open-Meteo; see its [terms and privacy policy](https://open-meteo.com/en/terms). The source uses TypeGPU's recommended operator-aware TypeScript compiler (tsover). The pinned compiler patch runs on install.

## Source structure

- `src/main.ts` — application bootstrap
- `src/app/` — browser inputs, location search, refresh scheduling and tilt
- `src/instrument/` — panel state, layout, drawing commands, forecast presentation and collision geometry
- `src/simulation/` — GPU materials, lighting, rendering and scene integration
- `src/weather/` — forecast API, conversions and caching
- `tests/unit/` — deterministic weather logic tests
- `tests/browser/` — WebGPU integration, refresh and production smoke tests
- `public/` — static assets and upstream license notice
- `patches/` — pinned compiler compatibility fix

## Attribution

The GPU simulation is adapted from Software Mansion's [TypeGPU Kit Falling Sand example](https://github.com/software-mansion/typegpu-kit/tree/e612ba45eef8b6d69b5968f4bf0c7c11901b0095/packages/typegpu-kit-examples/src/falling-sand). The upstream MIT notice is retained in `public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt` (included in production builds). Vite generates `THIRD_PARTY_LICENSES/dependencies.md` for bundled dependencies. Pixether also uses Matter.js.

## License

Pixether's original code and modifications are licensed under [MPL-2.0](LICENSE), the same license as Reality Restyler. Third-party material retains its original license. See [licensing and attribution](public/NOTICE.txt) for the upstream simulation, bitmap font, dependency and data credits. The upstream MIT notice is unchanged. The production site includes the MPL license, notices and a source repository link; make the corresponding source available to recipients when distributing the compiled app.
