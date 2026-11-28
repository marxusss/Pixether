import type { Forecast } from '../../src/weather/forecast.ts';
/** Explicitly fictional fixture: all weather types without a network dependency. */
export function showcaseForecast(): Forecast {
  const codes = [63, 0, 2, 51, 73, 45, 95, 3, 65, 75, 0, 48];
  const temp = [16, 21, 19, 14, -2, 8, 12, 15, 13, -5, 20, 6];
  const probs = [85, 0, 10, 40, 90, 5, 100, 20, 100, 100, 0, 10];
  return {
    timezone: 'UTC',
    current: {
      time: '2026-01-01T12:00',
      interval: 900,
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
      time: codes.map((_, j) => '2026-01-01T' + String((12 + j) % 24).padStart(2, '0') + ':00'),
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

/** Extend the deterministic sample to cover the detailed seven-day forecast. */
export function multiDayForecast(): Forecast {
  const forecast = showcaseForecast();
  const hourly = forecast.hourly;
  const initial = hourly.time.length;
  const keys = Object.keys(hourly).filter(
    (key): key is Exclude<keyof Forecast['hourly'], 'time'> => key !== 'time',
  );
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const time = forecast.daily.time[day] + 'T' + String(hour).padStart(2, '0') + ':00';
      if (hourly.time.includes(time)) continue;
      hourly.time.push(time);
      for (const key of keys)
        hourly[key].push(
          key === 'is_day' ? (hour >= 8 && hour < 17 ? 1 : 0) : hourly[key][(hour + day) % initial],
        );
    }
  }
  const order = hourly.time
    .map((_, j) => j)
    .sort((a, b) => hourly.time[a].localeCompare(hourly.time[b]));
  hourly.time = order.map((j) => hourly.time[j]);
  for (const key of keys) hourly[key] = order.map((j) => hourly[key][j]);
  return forecast;
}
