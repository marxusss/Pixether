import type { Forecast, Place } from '../../src/weather/forecast.ts';
/** Explicitly fictional fixture: all weather types without a network dependency. */
export const showcase: Place = {
  name: 'Weather Lab',
  latitude: 0,
  longitude: 0,
  admin1: 'SIMULATED FORECAST',
  country: '',
};
export function showcaseForecast(): Forecast {
  const codes = [63, 0, 2, 51, 73, 45, 95, 3, 65, 75, 0, 48];
  const temp = [16, 21, 19, 14, -2, 8, 12, 15, 13, -5, 20, 6];
  const probs = [85, 0, 10, 40, 90, 5, 100, 20, 100, 100, 0, 10];
  return {
    timezone: 'UTC',
    current: {
      time: '2026-01-01T12:00',
      temperature_2m: 16,
      apparent_temperature: 14,
      is_day: 1,
      relative_humidity_2m: 78,
      precipitation: 1.2,
      rain: 1.2,
      snowfall: 0,
      weather_code: 63,
      cloud_cover: 86,
      wind_speed_10m: 27,
      wind_direction_10m: 260,
      wind_gusts_10m: 42,
    },
    hourly: {
      time: codes.map(
        (_, j) =>
          '2026-01-' +
          (j < 12 ? '01' : '02') +
          'T' +
          String((12 + j) % 24).padStart(2, '0') +
          ':00',
      ),
      temperature_2m: temp,
      weather_code: codes,
      precipitation_probability: probs,
      apparent_temperature: temp.map((n) => n - 2),
      wind_speed_10m: codes.map((_, j) => 15 + j * 4),
      wind_direction_10m: codes.map(() => 260),
      wind_gusts_10m: codes.map((_, j) => 25 + j * 5),
      precipitation: probs.map((n) => n / 50),
      rain: probs.map((n) => n / 50),
      snowfall: codes.map((c) => (c === 73 || c === 75 ? 1 : 0)),
      cloud_cover: codes.map((c) => (c === 0 ? 0 : 85)),
      visibility: codes.map((c) => (c === 45 ? 500 : 10000)),
      relative_humidity_2m: codes.map(() => 78),
      is_day: [1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
    },
    daily: {
      time: Array.from({ length: 7 }, (_, j) => '2026-01-' + String(j + 1).padStart(2, '0')),
      weather_code: [0, 3, 63, 73, 45, 95, 65],
      temperature_2m_min: [12, 10, 8, -5, 4, 9, 7],
      temperature_2m_max: [24, 19, 16, 1, 11, 19, 15],
      sunrise: Array.from(
        { length: 7 },
        (_, j) => '2026-01-' + String(j + 1).padStart(2, '0') + 'T08:00',
      ),
      sunset: Array.from(
        { length: 7 },
        (_, j) => '2026-01-' + String(j + 1).padStart(2, '0') + 'T17:00',
      ),
      uv_index_max: [3, 2, 1, 1, 1, 1, 1],
      precipitation_sum: [0, 1, 5, 8, 0, 12, 10],
      wind_speed_10m_max: [14, 17, 25, 26, 10, 48, 35],
      precipitation_probability_max: [0, 15, 85, 90, 5, 100, 100],
    },
  };
}
