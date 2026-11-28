import { test, expect } from '@playwright/test';
import {
  modeOf,
  dailySimulation,
  forecastAt,
  sunPosition,
  conditions,
  isForecast,
  description,
} from '../../src/weather/forecast.ts';
import { showcaseForecast } from '../fixtures/weather.ts';

test('maps WMO weather codes to simulation modes', () => {
  for (const [code, mode] of [
    [0, 'clear'],
    [3, 'cloudy'],
    [45, 'foggy'],
    [63, 'rainy'],
    [73, 'snowy'],
    [86, 'snowy'],
    [95, 'thunderstorm'],
  ] as const)
    expect(modeOf(code)).toBe(mode);
});
test('hourly forecast selection and daylight arc', () => {
  const f = showcaseForecast();
  const hour = forecastAt(f, 4);
  expect(hour.current.time).toBe(f.hourly.time[4]);
  expect(hour.current.weather_code).toBe(73);
  expect(conditions(hour, null).mode).toBe('snowy');
  expect(sunPosition(f, '2026-01-01T08:00').solar).toBeCloseTo(0);
  expect(sunPosition(f, '2026-01-01T12:30').solar).toBeCloseTo(1);
});

test('rejects incomplete or inconsistent API responses and tolerates missing measurements', () => {
  const f = showcaseForecast();
  expect(isForecast(f)).toBe(true);
  expect(isForecast({ ...f, hourly: { time: f.hourly.time } })).toBe(false);
  expect(isForecast({ ...f, daily: { ...f.daily, temperature_2m_min: [1] } })).toBe(false);
  f.current.weather_code = null;
  expect(isForecast(f)).toBe(true);
  expect(conditions(f, null).mode).toBe('cloudy');
  expect(description(null)).toBe('Unavailable');
  expect(forecastAt(f, 999).current.time).toBe(f.hourly.time.at(-1));
});

test('handles polar-day or polar-night sunrise data without rejecting a forecast', () => {
  const f = showcaseForecast();
  f.daily.sunrise[0] = null;
  f.daily.sunset[0] = null;
  expect(isForecast(f)).toBe(true);
  expect(Number.isFinite(sunPosition(f).solar)).toBe(true);
});

test('weekly selection uses forecast weather rather than current conditions', () => {
  const f = showcaseForecast();
  f.current.weather_code = 0;
  f.current.rain = 0;
  expect(dailySimulation(f, 2).mode).toBe('rainy');
  expect(dailySimulation(f, 2).rain).toBeGreaterThan(0);
  expect(dailySimulation(f, 3).mode).toBe('snowy');
  expect(dailySimulation(f, 0).mode).toBe('clear');
});
