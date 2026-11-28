# Setup

Pixether needs JavaScript and WebGPU for its interactive simulation. Use HTTPS or localhost. Location permission is optional; search for any city instead. The text forecast remains available if graphics fail.

## Controls

- Select current, hourly or seven-day forecasts. Select a forecast period to preview its weather.
- Drag panels to move and rotate them. Lock them to prevent movement.
- Choose a material tool to paint or destroy parts of the scene; reset to restore it.
- On supported mobile devices, enable tilt to use motion sensors.

## Weather and privacy

Forecasts refresh every 15 minutes. Cached forecasts can be shown as stale during an outage and retried after one minute; entries expire after 24 hours and are pruned on startup or refresh. Weather requests include coordinates and are sent directly to Open-Meteo. See its [terms and privacy policy](https://open-meteo.com/en/terms). The free service is intended for noncommercial use.

## Troubleshooting

- If WebGPU is unavailable, open the text forecast or try a supported browser and graphics driver.
- If the graphics device is lost, reload graphics.
- If location access is denied, use city search.
