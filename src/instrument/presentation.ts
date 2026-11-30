import {
  conditions,
  precipitationGauge,
  precipitationStrength,
  description,
  forecastAt,
  sunPosition,
  type Forecast,
  type Mode,
  type Place,
} from '../weather/forecast.ts';
import { createDrawingCommands, brushTools } from './drawing-commands.ts';
import type { Panel } from './types.ts';
import { renderHourly, renderDaily, renderForecastCard } from './forecast-panels.ts';

export type PresentationState = {
  forecast: Forecast | null;
  place: Place;
  preview: Mode | null;
  night: boolean;
  fahrenheit: boolean;
  mph: boolean;
  notice: string;
  query: string;
  searchStatus: string;
  searching: boolean;
  results: Place[];
  resultIndex: number;
  brush: number;
  page: number;
  locked: boolean;
  selected: number;
  dayHour: number | null;
  playing: boolean;
  playback: boolean;
  tiltEnabled: boolean;
};
export function renderPanels(
  panels: Panel[],
  scale: number,
  mobile: boolean,
  state: PresentationState,
) {
  const {
    forecast,
    place,
    preview,
    night,
    fahrenheit,
    mph,
    notice,
    query,
    searchStatus,
    searching,
    results,
    resultIndex,
    brush,
    page,
    locked,
    selected,
    dayHour,
    playing,
    playback,
    tiltEnabled,
  } = state;
  const commands = createDrawingCommands(scale, mobile, place);
  const { text, mini, button, target } = commands;
  const temp = (n: unknown) =>
    n == null ? '—' : Math.round(fahrenheit ? Number(n) * 1.8 + 32 : Number(n)) + '°';
  const num = (n: unknown) => (n == null ? '—' : String(Math.round(Number(n))));
  const terrainFor = (key: string, index: number) =>
    (Array.from(key).reduce((hash, ch) => (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0, 17) +
      index) %
    3;
  const c = forecast?.current,
    h = forecast?.hourly,
    d = forecast?.daily;
  const hourlyIndex = Math.max(
    0,
    h?.time.findIndex((t) => t >= String(c?.time).slice(0, 13) + ':00') ?? 0,
  );
  const forecastDetail =
    page === 1 && h
      ? playback
        ? forecastAt(forecast!, Math.min(h.time.length - 1, hourlyIndex + selected))
        : forecast
      : null;
  const forecastContext = {
    commands,
    mobile,
    page,
    forecast,
    notice,
    selected,
    dayHour,
    playing,
    playback,
    mph,
    hourlyIndex,
    forecastDetail,
    temp,
    num,
    terrainFor,
  };
  for (const p of panels) {
    const w = p.rect.w / scale,
      hh = p.rect.h / scale;
    if (/^(hour-card:|day-hour-card:|day-card:|daily-header$|daily-stats$)/.test(p.id)) {
      renderForecastCard(p, w, hh, forecastContext);
      continue;
    }
    switch (p.id) {
      case 'tools': {
        const labels = [
          ['unit', fahrenheit ? '°F' : '°C'],
          ['wind-unit', mph ? 'MPH' : 'KM/H'],
          ['reset', 'RESET'],
          ...(mobile
            ? [['tilt', tiltEnabled ? 'TILT ON' : 'TILT']]
            : [['lock', locked ? 'LOCKED' : 'MOVE']]),
        ];
        const bw = (w - 12) / labels.length;
        labels.forEach(([id, label], j) =>
          button(
            p,
            id,
            label,
            6 + j * bw,
            2,
            bw,
            hh - 4,
            id === 'unit' ||
              id === 'wind-unit' ||
              (id === 'lock' && locked) ||
              (id === 'tilt' && tiltEnabled),
            mobile ? 11 : 13,
          ),
        );
        break;
      }
      case 'location':
        if (searching) {
          text(p, (query || 'TYPE A CITY').slice(0, 25) + '_', 15, 18, 13, 650, 'left', true);
          button(p, 'close-search', 'X', w - 35, 2, 30, 27);
          if (results.length) {
            const result = results[resultIndex];
            button(p, 'result:' + resultIndex, result.name.slice(0, 24), 8, 31, w - 80, hh - 35);
            button(p, 'search-prev', '<', w - 68, 31, 28, hh - 35);
            button(p, 'search-next', '>', w - 35, 31, 28, hh - 35);
          } else
            text(
              p,
              query.length >= 2 ? searchStatus || 'SEARCHING...' : 'ENTER A CITY',
              15,
              hh - 17,
              12,
              500,
            );
        } else {
          target(p, 'search', 0, 0, w, hh);
          text(p, 'LOCATION', 18, 14, 11, 650, 'left', true);
          const label =
            place.name === 'Current location'
              ? 'Near you'
              : place.name.length > 28
                ? place.name.slice(0, 27) + '…'
                : place.name;
          const font = Math.min(mobile ? 26 : 40, (w - 36) / Math.max(1, label.length) / 0.96);
          text(p, label, 18, mobile ? 34 : 46, font, 750);
          text(
            p,
            notice ||
              [place.admin1, place.country]
                .filter(Boolean)
                .join(', ')
                .slice(0, mobile ? 35 : 52),
            18,
            hh - 13,
            mobile ? 10 : 12,
            500,
          );
          text(p, 'SEARCH >', w - 14, 14, 10, 600, 'right', true);
        }
        break;
      case 'current': {
        const live = conditions(forecast, preview),
          code = preview
            ? { clear: 0, cloudy: 3, rainy: 63, snowy: 73, foggy: 45, thunderstorm: 95 }[preview]
            : Number(c?.weather_code ?? 3);
        mini(
          p,
          10,
          10,
          w - 20,
          hh - 20,
          code,
          night ? false : !!live.day,
          'current',
          preview
            ? live.rain || live.snow
            : precipitationStrength(c?.rain ?? null, c?.snowfall ?? null, c?.interval),
          0,
          0,
          sunPosition(forecast),
        );
        text(p, 'CURRENT', 24, 27, 12, 650, 'left', true);
        if (w > 700) {
          text(p, temp(c?.temperature_2m), 28, 94, 64, 750);
          text(
            p,
            c ? description(c.weather_code) : notice || 'Loading forecast',
            w * 0.25,
            63,
            24,
            650,
          );
          text(
            p,
            'H ' + temp(d?.temperature_2m_max[0]) + ' L ' + temp(d?.temperature_2m_min[0]),
            w * 0.25,
            98,
            16,
            550,
          );
          text(p, 'FEELS ' + temp(c?.apparent_temperature), w * 0.25, 120, 16, 550);
        } else {
          text(p, temp(c?.temperature_2m), 24, mobile ? 79 : 92, mobile ? 56 : 68, 750);
          text(
            p,
            c ? description(c.weather_code) : notice || 'Loading forecast',
            24,
            hh - 85,
            18,
            650,
          );
          text(
            p,
            'H ' + temp(d?.temperature_2m_max[0]) + ' L ' + temp(d?.temperature_2m_min[0]),
            24,
            hh - 60,
            13,
            550,
          );
          text(p, 'FEELS ' + temp(c?.apparent_temperature), w - 24, hh - 60, 13, 550, 'right');
        }
        break;
      }
      case 'hourly':
        renderHourly(p, w, hh, forecastContext);
        break;
      case 'daily':
        renderDaily(p, w, hh, forecastContext);
        break;
      case 'wind': {
        const speed = Number(c?.wind_speed_10m ?? 0),
          dir = Number(c?.wind_direction_10m ?? 0),
          factor = mph ? 0.621371 : 1;
        const wind = Math.sin(((dir + 180) * Math.PI) / 180) * Math.min(1, speed / 90);
        const direction =
          c?.wind_direction_10m == null
            ? '—'
            : (['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(dir / 45) % 8] ?? '—');
        mini(p, 9, 9, w - 18, hh - 18, 63, true, 'wind', wind, dir);
        text(p, 'WIND', 17, 19, 12, 650, 'left', true);
        text(p, num(c?.wind_speed_10m == null ? null : speed * factor), 17, hh * 0.43, 26, 700);
        text(p, mph ? 'mph' : 'km/h', 17, hh * 0.64, 10, 500);
        text(
          p,
          'GUST ' + num(c?.wind_gusts_10m == null ? null : c.wind_gusts_10m * factor),
          17,
          hh - 15,
          mobile ? 8 : 10,
          600,
        );
        text(p, 'N', w * 0.8, 17, 10, 700, 'center', true);
        text(
          p,
          'FROM ' + direction,
          mobile ? w - 12 : w * 0.8,
          hh - 15,
          mobile ? 8 : 10,
          700,
          mobile ? 'right' : 'center',
          true,
        );
        if (!mobile) text(p, 'E/W FLOW', w * 0.5, hh - 14, 10, 600, 'center', true);
        break;
      }
      case 'humidity': {
        const rh = Number(c?.relative_humidity_2m ?? 0) / 100;
        mini(p, 9, 9, w - 18, hh - 18, 45, true, 'humidity', rh);
        text(p, 'HUMIDITY', 17, 19, 12, 650, 'left', true);
        text(p, num(c?.relative_humidity_2m) + '%', 17, hh * 0.46, mobile ? 20 : 28, 700);
        text(p, 'RH', 17, hh - 14, 10, 500);

        break;
      }
      case 'precip': {
        const { value: amount, maximum, fill } = precipitationGauge(c?.precipitation);
        mini(p, 9, 9, w - 18, hh - 18, 63, true, 'precip', fill);
        text(p, w < 200 ? 'RAIN' : 'PRECIPITATION', 17, 19, 12, 650, 'left', true);
        text(
          p,
          (c?.precipitation == null ? '—' : amount.toFixed(1)) + ' mm',
          17,
          hh * 0.49,
          mobile ? 20 : 25,
          700,
        );
        text(p, '0-' + maximum + ' MM', w * 0.575, hh - 9, 10, 650, 'center', true);
        text(p, 'LAST ' + Math.round((c?.interval ?? 900) / 60) + ' MIN', 17, hh - 14, 10, 500);
        text(p, 'CHANCE', w - 17, hh * 0.36, 11, 600, 'right', true);
        text(
          p,
          num(h?.precipitation_probability[hourlyIndex]) + '%',
          w - 17,
          hh * 0.65,
          18,
          700,
          'right',
        );
        break;
      }
      case 'controls': {
        if (brush >= 0)
          text(p, 'TAP OR DRAG TO APPLY', w / 2, 10, mobile ? 10 : 12, 650, 'center', true);
        if (mobile) {
          const bw = (w - 16) / 4;
          brushTools
            .slice(0, 4)
            .forEach((tool, j) =>
              button(p, 'brush:' + tool.id, tool.label, 8 + j * bw, 19, bw, 29, brush === tool.id),
            );
          const tw = (w - 16) / 3;
          brushTools
            .slice(4)
            .forEach((tool, j) =>
              button(p, 'brush:' + tool.id, tool.label, 8 + j * tw, 50, tw, 30, brush === tool.id),
            );
        } else {
          const bw = (w - 16) / brushTools.length;
          brushTools.forEach((tool, j) =>
            button(p, 'brush:' + tool.id, tool.label, 8 + j * bw, 20, bw, 49, brush === tool.id),
          );
        }
        break;
      }
    }
  }
  return commands;
}
