# Pixether

An interactive pixel weather forecast and material sandbox powered by WebGPU. Drag forecast panels, explore weather, paint materials and watch the scene respond.

## Development

Requires Node.js 22+, npm, Git (for the pinned TypeGPU compiler patch), and a WebGPU-capable browser. Run:

```sh
npm ci
npm run dev
npm run build
npm run typecheck
npm test
```

Tests use Microsoft Edge with a WebGPU-capable GPU. Production hosting must use HTTPS (localhost also works for development). Weather data and location search are provided by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The free API is intended for noncommercial use subject to its terms. Forecasts are cached locally for up to 15 minutes before refresh; location permission is optional. Forecast data and rounded coordinate cache keys are stored locally for up to 24 hours; weather requests are sent directly to Open-Meteo. The source uses TypeGPU's recommended operator-aware TypeScript compiler (tsover). The pinned compiler patch runs on install.

## Source structure

- `src/main.ts` — application bootstrap
- `src/app/` — browser inputs, location search, refresh scheduling and tilt
- `src/instrument/` — panel state, layout, drawing commands, forecast presentation and collision geometry
- `src/simulation/` — GPU materials, lighting, rendering and scene integration
- `src/weather/` — forecast API, conversions and caching
- `tests/` — browser GPU and weather cache tests
- `patches/` — pinned compiler compatibility fix

## Attribution

The GPU simulation is adapted from Software Mansion's [TypeGPU Kit Falling Sand example](https://github.com/software-mansion/typegpu-kit/tree/e612ba45eef8b6d69b5968f4bf0c7c11901b0095/packages/typegpu-kit-examples/src/falling-sand). The upstream MIT notice is retained in `THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt`. Pixether also uses Matter.js. A project-wide license has not yet been selected.
