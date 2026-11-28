import {
  conditions,
  description,
  forecastAt,
  sunPosition,
  type Forecast,
  type Mode,
  type Place,
} from '../weather/forecast.ts';
import { createDrawingCommands, brushTools } from './drawing-commands.ts';
import type { Panel } from './types.ts';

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
    playing,
    playback,
    tiltEnabled,
  } = state;
  const commands = createDrawingCommands(scale, mobile, place);
  const { text, bar, mini, button, target } = commands;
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
  for (const p of panels) {
    const w = p.rect.w / scale,
      hh = p.rect.h / scale;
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
          Math.max(0.04, live.rain || live.snow || live.cloud * 0.3),
          0,
          0,
          sunPosition(forecast),
        );
        text(p, 'CURRENT', 24, 27, 12, 650, 'left', true);
        if (w > 700) {
          text(p, temp(c?.temperature_2m), 28, 94, 64, 750);
          text(p, c ? description(c.weather_code) : 'Loading forecast', w * 0.25, 63, 24, 650);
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
          text(p, c ? description(c.weather_code) : 'Loading forecast', 24, hh - 85, 18, 650);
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
      case 'hourly': {
        const expanded = page === 1,
          compact = mobile && !expanded;
        text(p, 'NEXT 12 HOURS', 18, 19, compact ? 11 : 14, 700, 'left', true);
        button(
          p,
          expanded ? 'page:0' : 'page:1',
          expanded ? 'BACK' : 'EXPAND >',
          w - 95,
          2,
          90,
          26,
        );
        if (!h) {
          text(p, 'Loading forecast', 18, 45);
          break;
        }
        if (expanded && forecastDetail) {
          const k = hourlyIndex + selected,
            fc = forecastDetail.current,
            showH = mobile ? 156 : 190;
          mini(
            p,
            10,
            31,
            w - 20,
            showH,
            fc.weather_code ?? 3,
            !!Number(fc.is_day),
            'current',
            Math.max(0.1, Number(h.precipitation_probability[k] ?? 0) / 100),
            0,
            0,
            sunPosition(forecast, String(fc.time)),
          );
          text(
            p,
            !playback ? 'NOW' : String(fc.time).slice(11, 16),
            20,
            47,
            mobile ? 10 : 13,
            650,
            'left',
            true,
          );
          text(p, description(fc.weather_code), mobile ? 100 : 150, 47, mobile ? 12 : 17, 650);
          text(p, temp(fc.temperature_2m), 20, mobile ? 87 : 94, mobile ? 25 : 34, 750);
          const detailY = mobile ? 118 : 137;
          text(
            p,
            'FEELS ' + temp(fc.apparent_temperature) + '  RH ' + num(fc.relative_humidity_2m) + '%',
            20,
            detailY,
            mobile ? 11 : 16,
            600,
          );
          text(
            p,
            'WIND ' +
              num(
                fc.wind_speed_10m == null ? null : Number(fc.wind_speed_10m) * (mph ? 0.621371 : 1),
              ) +
              ' ' +
              (mph ? 'MPH' : 'KM/H'),
            w - 20,
            detailY,
            mobile ? 11 : 16,
            600,
            'right',
          );
          text(
            p,
            'PRECIP ' +
              (fc.precipitation == null ? '—' : Number(fc.precipitation).toFixed(1)) +
              ' mm  ' +
              num(h.precipitation_probability?.[k]) +
              '%',
            20,
            detailY + 19,
            mobile ? 11 : 14,
            600,
          );
          text(
            p,
            'GUST ' +
              num(
                fc.wind_gusts_10m == null ? null : Number(fc.wind_gusts_10m) * (mph ? 0.621371 : 1),
              ),
            w - 20,
            detailY + 19,
            mobile ? 11 : 14,
            600,
            'right',
          );
          const bw = (w - 20) / 4;
          ['<', playing ? 'PAUSE' : 'PLAY HOURS', '>', 'NOW'].forEach((label, j) =>
            button(
              p,
              ['hour-prev', 'play', 'hour-next', 'live'][j],
              label,
              10 + j * bw,
              showH + 33,
              bw,
              24,
              (j === 1 && playing) || (j === 3 && !playback),
              mobile ? 10 : 13,
            ),
          );
          for (let j = 0; j < 12; j++)
            bar(p, 12 + (j * (w - 24)) / 12, showH + 59, (w - 24) / 12 - 2, 2, j === selected);
          text(
            p,
            playback ? 'FORECAST ' + (selected + 1) + '/12' : 'LIVE CONDITIONS',
            w / 2,
            showH + 72,
            mobile ? 9 : 11,
            650,
            'center',
            true,
          );
          const y = showH + 84,
            cols = mobile ? 3 : 6,
            cw = (w - 20) / cols,
            rh = (hh - y - 8) / Math.ceil(12 / cols);
          for (let j = 0; j < 12; j++) {
            const a = hourlyIndex + j;
            if (!h.time[a]) break;
            const x = 10 + (j % cols) * cw,
              yy = y + Math.floor(j / cols) * rh;
            mini(
              p,
              x + 2,
              yy + 2,
              cw - 4,
              rh - 4,
              h.weather_code[a] ?? 3,
              h.is_day[a] === 1,
              'weather',
              Math.max(0.1, Number(h.precipitation_probability[a] ?? 0) / 100),
              0,
              terrainFor(String(h.time[a]).slice(0, 10), j),
              sunPosition(forecast, String(h.time[a])),
            );
            text(
              p,
              j === 0 ? 'NOW' : String(h.time[a]).slice(11, 16),
              x + cw / 2,
              yy + 12,
              11,
              700,
              'center',
              true,
            );
            text(
              p,
              temp(h.temperature_2m[a]) + '  ' + num(h.precipitation_probability[a]) + '%',
              x + cw / 2,
              yy + rh * 0.64,
              mobile ? 11 : 16,
              700,
              'center',
            );
            if (j === selected) bar(p, x + 3, yy + rh - 4, cw - 6, 2, true);
            target(p, 'hour:' + j, x, yy, cw, rh);
          }
        } else {
          const cols = compact ? 3 : 6,
            cw = (w - 20) / cols,
            rh = compact ? 39 : (hh - 37) / 2;
          for (let j = 0; j < (compact ? 3 : 12); j++) {
            const k = hourlyIndex + j;
            if (!h.time[k]) break;
            const x = 10 + (j % cols) * cw,
              y = 29 + Math.floor(j / cols) * rh;
            mini(
              p,
              x + 3,
              y + 3,
              cw - 6,
              rh - 7,
              h.weather_code[k] ?? 3,
              h.is_day[k] === 1,
              'weather',
              Math.max(0.1, Number(h.precipitation_probability[k] ?? 50) / 100),
              0,
              terrainFor(String(h.time[k]).slice(0, 10), j),
              sunPosition(forecast, String(h.time[k])),
            );
            if (compact)
              text(
                p,
                (j === 0 ? 'NOW' : String(h.time[k]).slice(11, 16)) +
                  ' ' +
                  temp(h.temperature_2m[k]),
                x + cw / 2,
                y + rh * 0.5,
                11,
                700,
                'center',
              );
            else {
              text(
                p,
                j === 0 ? 'NOW' : String(h.time[k]).slice(11, 16),
                x + cw / 2,
                y + 16,
                13,
                650,
                'center',
                true,
              );
              text(p, temp(h.temperature_2m[k]), x + cw / 2, y + rh * 0.53, 18, 700, 'center');
              text(
                p,
                num(h.precipitation_probability[k]) + '%',
                x + cw / 2,
                y + rh * 0.75,
                12,
                600,
                'center',
                true,
              );
            }
            target(p, 'hour:' + j, x, y, cw, rh);
          }
        }
        break;
      }
      case 'daily': {
        const expanded = page === 2,
          compact = mobile && !expanded;
        text(p, '7 DAY OUTLOOK', 18, 19, compact ? 11 : 14, 700, 'left', true);
        button(
          p,
          expanded ? 'page:0' : 'page:2',
          expanded ? 'BACK' : 'EXPAND >',
          w - 95,
          2,
          90,
          26,
        );
        if (!d) {
          text(p, 'Loading forecast', 18, 45);
          break;
        }
        const showH = expanded ? (mobile ? 181 : 210) : 0;
        if (expanded) {
          const j = selected,
            wind = d.wind_speed_10m_max?.[j],
            date = String(d.time[j]);
          const label =
            j === 0
              ? 'TODAY'
              : new Date(date + 'T12:00:00')
                  .toLocaleDateString('en', { weekday: 'long' })
                  .toUpperCase();
          text(p, label + '  HOURLY', 18, 43, mobile ? 13 : 17, 700, 'left', true);
          text(
            p,
            temp(d.temperature_2m_min[j]) + ' / ' + temp(d.temperature_2m_max[j]),
            w - 18,
            43,
            mobile ? 13 : 18,
            700,
            'right',
          );
          const samples = (h?.time ?? [])
            .map((time, k) => ({ time: String(time), k }))
            .filter((a) => a.time.startsWith(date + 'T'));
          const shown = samples.filter((a) => Number(a.time.slice(11, 13)) % 4 === 0);
          const cols = mobile ? 3 : 6,
            cw = (w - 20) / cols,
            rh = mobile ? 56 : 120;
          shown.slice(0, 6).forEach(({ time, k }, n) => {
            const x = 10 + (n % cols) * cw,
              y = 58 + Math.floor(n / cols) * rh;
            mini(
              p,
              x + 2,
              y + 2,
              cw - 4,
              rh - 5,
              h!.weather_code[k] ?? 3,
              h!.is_day[k] === 1,
              'weather',
              Math.max(0.1, Number(h!.precipitation_probability[k] ?? 0) / 100),
              0,
              terrainFor(date, n),
              sunPosition(forecast, time),
            );
            text(p, time.slice(11, 16), x + cw / 2, y + 12, mobile ? 9 : 12, 650, 'center', true);
            text(
              p,
              temp(h!.temperature_2m[k]) + ' ' + num(h!.precipitation_probability[k]) + '%',
              x + cw / 2,
              y + rh * 0.59,
              mobile ? 10 : 15,
              700,
              'center',
            );
          });
          if (!shown.length) text(p, 'HOURLY FORECAST UNAVAILABLE', w / 2, 90, 12, 650, 'center');
          text(
            p,
            'PRECIP ' + num(d.precipitation_sum?.[j]) + ' mm  UV ' + num(d.uv_index_max?.[j]),
            18,
            showH + 13,
            mobile ? 9 : 14,
            600,
          );
          text(
            p,
            'WIND ' +
              num(wind == null ? null : Number(wind) * (mph ? 0.621371 : 1)) +
              ' ' +
              (mph ? 'MPH' : 'KM/H'),
            w - 18,
            showH + 13,
            mobile ? 9 : 14,
            600,
            'right',
          );
          text(
            p,
            'SUN ' +
              (d.sunrise[j]?.slice(11, 16) ?? '—') +
              ' / ' +
              (d.sunset[j]?.slice(11, 16) ?? '—'),
            18,
            showH + 27,
            mobile ? 9 : 12,
            600,
          );
        }
        const rows = mobile && !compact,
          base = expanded ? showH + 40 : 32,
          available = hh - base - 6;
        const large = rows ? (available / 8.35) * 1.45 : available * 0.57,
          small = rows ? available / 8.35 : available * 0.43;
        for (let j = 0; j < (compact ? 3 : 7); j++) {
          const first = j < 3,
            rh = compact ? 39 : first ? large : small,
            span = rows ? w - 16 : (w - 16) / (first ? 3 : 4);
          const y =
              base +
              (compact
                ? 0
                : rows
                  ? first
                    ? j * large
                    : 3 * large + (j - 3) * small
                  : first
                    ? 0
                    : large),
            mid = y + rh / 2,
            x = 8 + (rows ? 0 : (first ? j : j - 3) * span);
          const label =
            j === 0
              ? 'TODAY'
              : new Date(d.time[j] + 'T12:00:00')
                  .toLocaleDateString('en', { weekday: 'short' })
                  .toUpperCase();
          mini(
            p,
            x + 2,
            y + 2,
            span - 4,
            rh - 5,
            d.weather_code[j] ?? 3,
            true,
            'weather',
            Math.max(0.1, Number(d.precipitation_probability_max[j] ?? 50) / 100),
            0,
            terrainFor(String(d.time[j]).slice(0, 7), j),
            sunPosition(forecast, d.time[j] + 'T12:00'),
          );
          if (compact)
            text(
              p,
              label + ' ' + temp(d.temperature_2m_max[j]),
              x + span / 2,
              mid,
              11,
              700,
              'center',
            );
          else if (rows) {
            text(p, label, x + 12, mid, first ? 15 : 12, 650);
            text(
              p,
              num(d.precipitation_probability_max[j]) + '%',
              w * 0.59,
              mid,
              12,
              600,
              'center',
              true,
            );
            text(p, temp(d.temperature_2m_min[j]), w * 0.79, mid, 14, 600, 'center');
            text(p, temp(d.temperature_2m_max[j]), w - 17, mid, 15, 700, 'right', true);
          } else {
            text(p, label, x + 12, y + 17, first ? 15 : 12, 650);
            text(
              p,
              num(d.precipitation_probability_max[j]) + '%',
              x + span - 10,
              y + 17,
              12,
              600,
              'right',
              true,
            );
            text(
              p,
              temp(d.temperature_2m_min[j]) + ' / ' + temp(d.temperature_2m_max[j]),
              x + span / 2,
              y + rh * 0.6,
              first ? 18 : 13,
              700,
              'center',
            );
          }
          if (expanded && j === selected) bar(p, x + 3, y + rh - 4, span - 6, 2, true);
          target(p, 'day:' + j, x, y, span, rh);
        }
        break;
      }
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
        text(p, '0', w * 0.52, hh - 14, 10, 600, 'center', true);
        text(p, '100', w * 0.87, hh - 14, 10, 600, 'center', true);
        break;
      }
      case 'precip': {
        const amount = Math.max(0, Number(c?.precipitation ?? 0));
        mini(p, 9, 9, w - 18, hh - 18, 63, true, 'precip', Math.min(1, amount / 10));
        text(p, w < 200 ? 'RAIN' : 'PRECIPITATION', 17, 19, 12, 650, 'left', true);
        text(
          p,
          (c?.precipitation == null ? '—' : amount.toFixed(1)) + ' mm',
          17,
          hh * 0.49,
          mobile ? 20 : 25,
          700,
        );
        text(p, '0-10 MM', w * 0.54, hh - 13, 10, 650, 'center', true);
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
        text(
          p,
          brush < 0 ? 'PLAY WITH THE WEATHER' : 'TAP OR DRAG TO APPLY',
          w / 2,
          10,
          mobile ? 10 : 12,
          650,
          'center',
          true,
        );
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
