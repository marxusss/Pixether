import { test, expect } from '@playwright/test';
import { modeOf, forecastAt, sunPosition, conditions } from '../src/weather/forecast.ts';
import { showcaseForecast } from './fixtures/weather.ts';

test('maps WMO weather codes to simulation modes', () => {
  for (const [code, mode] of [[0,'clear'],[3,'cloudy'],[45,'foggy'],[63,'rainy'],[73,'snowy'],[86,'snowy'],[95,'thunderstorm']] as const) expect(modeOf(code)).toBe(mode);
});
test('hourly forecast selection and daylight arc', () => {
  const f = showcaseForecast();
  const hour = forecastAt(f, 4);
  expect(hour.current.time).toBe(f.hourly.time[4]);
  expect(hour.current.weather_code).toBe(73);
  expect(conditions(hour,null).mode).toBe('snowy');
  expect(sunPosition(f,'2026-01-01T08:00').solar).toBeCloseTo(0);
  expect(sunPosition(f,'2026-01-01T12:30').solar).toBeCloseTo(1);
});
