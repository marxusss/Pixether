# Release smoke checks (opt-in)

Default checks cover formatting, TypeScript, deterministic unit tests and the production build. GPU/browser checks require a WebGPU-capable machine.

- Browser/GPU: `npm run test:browser` (Edge by default; set PIXETHER_BROWSER to select another Chromium channel).
- Compiled app: set PIXETHER_PRODUCTION=1 and run `npm test`.
- Live weather: set both PIXETHER_PRODUCTION=1 and PIXETHER_LIVE=1 and run `npm test`.
- Default browser settings: set PIXETHER_DEFAULT_GPU=1 in addition to PIXETHER_PRODUCTION=1.

Manually check city search, forecast selection, rotating both liquid reservoirs, damage on adjacent panels, mobile layout and text fallback. Verify the deployed source and notice links. Physical mobile and slower hardware testing are useful but not mandatory for the initial beta.
