export type Mode = 'clear' | 'cloudy' | 'rainy' | 'snowy' | 'foggy' | 'thunderstorm';
export type Place = {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
};
export const seattle: Place = {
  name: 'Seattle',
  latitude: 47.6062,
  longitude: -122.3321,
  admin1: 'Washington',
  country: 'United States',
};
const currentFields = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'is_day',
  'precipitation',
  'rain',
  'snowfall',
  'weather_code',
  'cloud_cover',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
] as const;
const hourlyFields = [...currentFields, 'precipitation_probability', 'visibility'] as const;
const dailyFields = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_probability_max',
  'uv_index_max',
  'precipitation_sum',
  'wind_speed_10m_max',
] as const;
type Measurement = number | null;
export type Forecast = {
  timezone: string;
  current: { time: string; interval?: number } & Record<
    (typeof currentFields)[number],
    Measurement
  >;
  hourly: { time: string[] } & Record<(typeof hourlyFields)[number], Measurement[]>;
  daily: { time: string[]; sunrise: (string | null)[]; sunset: (string | null)[] } & Record<
    (typeof dailyFields)[number],
    Measurement[]
  >;
};
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const measurement = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));
function series(
  value: unknown,
  fields: readonly string[],
  strings: readonly string[],
  minimum: number,
) {
  if (
    !record(value) ||
    !Array.isArray(value.time) ||
    value.time.length < minimum ||
    !value.time.every((t) => typeof t === 'string')
  )
    return false;
  const length = value.time.length;
  return (
    fields.every(
      (k) => Array.isArray(value[k]) && value[k].length === length && value[k].every(measurement),
    ) &&
    strings.every(
      (k) =>
        Array.isArray(value[k]) &&
        value[k].length === length &&
        value[k].every((t) => t === null || typeof t === 'string'),
    )
  );
}
export function isForecast(value: unknown): value is Forecast {
  if (!record(value) || typeof value.timezone !== 'string' || !record(value.current)) return false;
  const current = value.current;
  return (
    typeof current.time === 'string' &&
    (current.interval === undefined ||
      (typeof current.interval === 'number' &&
        Number.isFinite(current.interval) &&
        current.interval > 0)) &&
    currentFields.every((k) => measurement(current[k])) &&
    series(value.hourly, hourlyFields, [], 1) &&
    series(value.daily, dailyFields, ['sunrise', 'sunset'], 7)
  );
}
export function modeOf(code: number | null): Mode {
  if (code === null || !Number.isFinite(code)) return 'cloudy';
  if (code >= 95) return 'thunderstorm';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snowy';
  if (code >= 51) return 'rainy';
  if (code >= 45) return 'foggy';
  return code >= 2 ? 'cloudy' : 'clear';
}
export const description = (c: number | null) =>
  c === null || !Number.isFinite(c)
    ? 'Unavailable'
    : ((
        {
          0: 'Clear sky',
          1: 'Mostly clear',
          2: 'Partly cloudy',
          3: 'Overcast',
          45: 'Fog',
          48: 'Freezing fog',
          51: 'Light drizzle',
          53: 'Drizzle',
          55: 'Heavy drizzle',
          56: 'Light freezing drizzle',
          57: 'Freezing drizzle',
          61: 'Light rain',
          63: 'Rain',
          65: 'Heavy rain',
          66: 'Light freezing rain',
          67: 'Freezing rain',
          71: 'Light snow',
          73: 'Snow',
          75: 'Heavy snow',
          77: 'Snow grains',
          80: 'Rain showers',
          81: 'Rain showers',
          82: 'Heavy showers',
          85: 'Snow showers',
          86: 'Heavy snow showers',
          95: 'Thunderstorm',
          96: 'Thunderstorm',
          99: 'Thunderstorm',
        } as Record<number, string>
      )[c] ?? modeOf(c));
/** Use a controller and timer rather than AbortSignal.any for older browsers. */
async function requestJson(url: string, signal: AbortSignal, message: string): Promise<unknown> {
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw Error(`${message} (HTTP ${response.status})`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
  }
}
export async function searchPlaces(name: string, signal: AbortSignal): Promise<Place[]> {
  const data = await requestJson(
    'https://geocoding-api.open-meteo.com/v1/search?' +
      new URLSearchParams({ name, count: '6', language: 'en', format: 'json' }),
    signal,
    'Location search unavailable',
  );
  if (!record(data)) throw Error('Invalid location response');
  if (data.results === undefined) return [];
  if (!Array.isArray(data.results)) throw Error('Invalid location response');
  return data.results.filter(
    (p): p is Place =>
      record(p) &&
      typeof p.name === 'string' &&
      typeof p.latitude === 'number' &&
      Number.isFinite(p.latitude) &&
      Math.abs(p.latitude) <= 90 &&
      typeof p.longitude === 'number' &&
      Number.isFinite(p.longitude) &&
      Math.abs(p.longitude) <= 180 &&
      (p.admin1 === undefined || typeof p.admin1 === 'string') &&
      (p.country === undefined || typeof p.country === 'string'),
  );
}
export async function getForecast(p: Place, signal: AbortSignal): Promise<Forecast> {
  const q = new URLSearchParams({
    latitude: String(p.latitude),
    longitude: String(p.longitude),
    timezone: 'auto',
    forecast_days: '8',
    current: currentFields.join(','),
    hourly: hourlyFields.join(','),
    daily: [...dailyFields, 'sunrise', 'sunset'].join(','),
  });
  const url = 'https://api.open-meteo.com/v1/forecast?' + q;
  const request = () => requestJson(url, signal, 'Weather service unavailable');
  let data: unknown;
  try {
    data = await request();
  } catch (error) {
    if (
      signal.aborted ||
      !(error instanceof Error) ||
      !(
        error.name === 'TypeError' ||
        error.name === 'AbortError' ||
        /HTTP 5\d\d/.test(error.message)
      )
    )
      throw error;
    // One bounded retry for transient connectivity, timeout or server failures.
    await new Promise((resolve) => setTimeout(resolve, 750));
    data = await request();
  }
  if (!isForecast(data)) throw Error('Invalid weather response');
  return data;
}
export type Conditions = {
  mode: Mode;
  rain: number;
  snow: number;
  fog: number;
  wind: number;
  cloud: number;
  temperature: number;
  day: number;
  sunX?: number;
  sunY?: number;
  solar?: number;
};
const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function conditions(w: Forecast | null, preview: Mode | null): Conditions {
  const c = w?.current;
  const mode = preview ?? modeOf(c?.weather_code ?? 3);
  if (preview || !c) {
    return {
      mode,
      rain: mode === 'rainy' ? 0.48 : mode === 'thunderstorm' ? 0.85 : 0,
      snow: mode === 'snowy' ? 0.24 : 0,
      fog: mode === 'foggy' ? 0.75 : 0,
      wind: mode === 'thunderstorm' ? 0.85 : mode === 'rainy' ? 0.3 : mode === 'snowy' ? 0.2 : 0.08,
      cloud: mode === 'clear' ? 0.06 : mode === 'cloudy' ? 0.78 : 0.92,
      temperature: mode === 'snowy' ? -3 : 12,
      day: 1,
    };
  }
  const index = Math.max(
    0,
    w!.hourly.time.findIndex((t) => t >= String(c.time).slice(0, 13) + ':00'),
  );
  const visibility = Number(w!.hourly.visibility[index] ?? 10000);
  return {
    mode,
    rain: clamp(
      precipitationStrength(c.rain, 0, c.interval) +
        (mode === 'rainy' || mode === 'thunderstorm' ? 0.15 : 0),
    ),
    snow: clamp(precipitationStrength(0, c.snowfall, c.interval) + (mode === 'snowy' ? 0.08 : 0)),
    fog: clamp((1 - visibility / 10000) * 0.8),
    wind:
      Math.sin((Number(c.wind_direction_10m) * Math.PI) / 180 + Math.PI) *
      clamp(Number(c.wind_speed_10m) / 55),
    cloud: clamp((c.cloud_cover ?? 50) / 100),
    temperature: c.temperature_2m ?? 12,
    day: c.is_day ?? 1,
  };
}

/** Approximate daylight arc in the forecast location's local time. */
export function sunPosition(f: Forecast | null, time?: string) {
  const stamp = time ?? String(f?.current.time ?? ''),
    index = f?.daily.time.indexOf(stamp.slice(0, 10)) ?? -1;
  const minutes = (v: unknown) => {
    const match = String(v ?? '').match(/T(\d\d):(\d\d)/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  };
  const rise = minutes(f?.daily.sunrise?.[index]),
    set = minutes(f?.daily.sunset?.[index]),
    now = minutes(stamp);
  const p =
    Number.isFinite(rise + set + now) && set > rise ? clamp((now - rise) / (set - rise)) : 0.5;
  const height = Math.sin(Math.PI * p);
  return { sunX: 0.14 + 0.72 * p, sunY: 0.69 - 0.55 * height, solar: height };
}
export function forecastAt(f: Forecast, index: number): Forecast {
  const h = f.hourly;
  index = Math.max(0, Math.min(h.time.length - 1, index));
  const current: Forecast['current'] = { ...f.current, time: h.time[index], interval: 3600 };
  for (const key of currentFields) {
    current[key] = h[key][index] ?? null;
  }
  return { ...f, current };
}

/** Daily selection previews the day's reported weather, not the live forecast. */
export function dailySimulation(f: Forecast, index: number): Conditions {
  const day = f.daily.time[index];
  if (!day) return { ...conditions(f, null), ...sunPosition(f) };
  const code = f.daily.weather_code[index],
    mode = modeOf(code);
  let sample = -1,
    best = Infinity;
  for (let k = 0; k < f.hourly.time.length; k++) {
    const time = f.hourly.time[k];
    if (!time.startsWith(day + 'T') || modeOf(f.hourly.weather_code[k]) !== mode) continue;
    const distance = Math.abs(Number(time.slice(11, 13)) - 12);
    if (distance < best) {
      best = distance;
      sample = k;
    }
  }
  if (sample >= 0) {
    const forecast = forecastAt(f, sample);
    return { ...conditions(forecast, null), ...sunPosition(forecast) };
  }
  return { ...conditions(null, mode), ...sunPosition(f, day + 'T12:00') };
}

/** Nice, explicitly labeled gauge ranges preserve visibility during drizzle and downpours. */
export function precipitationGauge(amount: number | null | undefined) {
  const value = amount != null && Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  const maximum =
    [1, 2, 5, 10].map((step) => step * magnitude).find((step) => step >= value) ?? magnitude * 10;
  return { value, maximum, fill: value / maximum };
}

/** Amount-based miniature intensity. Normalize hourly amounts to the current-weather 15-minute basis. */
export function precipitationStrength(rain: Measurement, snow: Measurement, interval = 900) {
  return clamp((Math.max(0, Number(rain) * 0.12, Number(snow) * 0.3) * 900) / interval);
}
export function hourlyStrength(f: Forecast, index: number) {
  return precipitationStrength(f.hourly.rain[index], f.hourly.snowfall[index], 3600);
}
export function dailyStrength(f: Forecast, index: number) {
  const date = f.daily.time[index];
  const mode = modeOf(f.daily.weather_code[index]);
  let peak = 0;
  for (let k = 0; k < f.hourly.time.length; k++)
    if (f.hourly.time[k].startsWith(date + 'T') && modeOf(f.hourly.weather_code[k]) === mode)
      peak = Math.max(peak, hourlyStrength(f, k));
  return peak || clamp((Number(f.daily.precipitation_sum[index]) * 0.12) / 96);
}
