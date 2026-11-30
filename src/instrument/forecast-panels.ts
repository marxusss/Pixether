import {
  description,
  sunPosition,
  precipitationStrength,
  hourlyStrength,
  dailyStrength,
  type Forecast,
} from '../weather/forecast.ts';
import type { createDrawingCommands } from './drawing-commands.ts';
import type { Panel } from './types.ts';

type Context = {
  commands: ReturnType<typeof createDrawingCommands>;
  mobile: boolean;
  page: number;
  forecast: Forecast | null;
  notice: string;
  selected: number;
  dayHour: number | null;
  playing: boolean;
  playback: boolean;
  mph: boolean;
  hourlyIndex: number;
  forecastDetail: Forecast | null;
  temp: (value: unknown) => string;
  num: (value: unknown) => string;
  terrainFor: (key: string, index: number) => number;
};
export function renderHourly(p: Panel, w: number, hh: number, ctx: Context) {
  const {
    commands,
    mobile,
    page,
    forecast,
    selected,
    playing,
    playback,
    mph,
    hourlyIndex,
    forecastDetail,
    temp,
    num,
    terrainFor,
  } = ctx;
  const { text, bar, mini, button, target } = commands;
  const h = forecast?.hourly;
  const expanded = page === 1,
    compact = mobile && !expanded;
  text(p, 'NEXT 12 HOURS', 18, 19, compact ? 11 : 14, 700, 'left', true);
  button(p, expanded ? 'page:0' : 'page:1', expanded ? 'BACK' : 'EXPAND >', w - 95, 2, 90, 26);
  if (!h) {
    text(p, ctx.notice || 'Loading forecast', 18, 45);
    return;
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
      precipitationStrength(fc.rain, fc.snowfall, fc.interval),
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
        num(fc.wind_speed_10m == null ? null : Number(fc.wind_speed_10m) * (mph ? 0.621371 : 1)) +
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
        num(fc.wind_gusts_10m == null ? null : Number(fc.wind_gusts_10m) * (mph ? 0.621371 : 1)),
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
        hourlyStrength(forecast!, k),
        0,
        terrainFor(String(h.time[k]).slice(0, 10), j),
        sunPosition(forecast, String(h.time[k])),
      );
      if (compact)
        text(
          p,
          (j === 0 ? 'NOW' : String(h.time[k]).slice(11, 16)) + ' ' + temp(h.temperature_2m[k]),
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
}
export function renderDaily(p: Panel, w: number, hh: number, ctx: Context) {
  const { commands, mobile, forecast, temp, num, terrainFor } = ctx;
  const { text, mini, button, target } = commands;
  const d = forecast?.daily;
  const compact = mobile;
  text(p, '7 DAY OUTLOOK', 18, 19, compact ? 11 : 14, 700, 'left', true);
  button(p, 'page:2', 'EXPAND >', w - 95, 2, 90, 26);
  if (!d) {
    text(p, ctx.notice || 'Loading forecast', 18, 45);
    return;
  }
  const rows = false,
    base = 32,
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
      dailyStrength(forecast!, j),
      0,
      terrainFor(String(d.time[j]).slice(0, 7), j),
      sunPosition(forecast, d.time[j] + 'T12:00'),
    );
    if (compact)
      text(p, label + ' ' + temp(d.temperature_2m_max[j]), x + span / 2, mid, 11, 700, 'center');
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
    target(p, 'day:' + j, x, y, span, rh);
  }
}


/** Expanded forecast cards own their body, chamber, glyphs and hit target. */
export function renderForecastCard(p: Panel, w: number, hh: number, ctx: Context) {
  const { commands, forecast, mobile, selected, dayHour, hourlyIndex, temp, num, terrainFor, mph } =
    ctx;
  const { text, bar, mini, button, target } = commands;
  const h = forecast?.hourly,
    d = forecast?.daily;
  const [kind, index] = p.id.split(':');
  const j = Number(index);
  if (kind === 'daily-header') {
    text(p, '7 DAY OUTLOOK', 18, 15, mobile ? 11 : 14, 700, 'left', true);
    button(p, 'page:0', 'BACK', w - 95, 2, 90, 26);
    if (!d) {
      text(p, ctx.notice || 'Loading forecast', 18, 40, 12);
      return;
    }
    const date = d.time[selected];
    const label =
      selected === 0
        ? 'TODAY'
        : new Date(date + 'T12:00:00').toLocaleDateString('en', { weekday: 'long' }).toUpperCase();
    text(p, label + ' HOURLY', 18, 40, mobile ? 13 : 17, 700, 'left', true);
    text(
      p,
      temp(d.temperature_2m_min[selected]) + ' / ' + temp(d.temperature_2m_max[selected]),
      w - 18,
      40,
      mobile ? 13 : 18,
      700,
      'right',
    );
    return;
  }
  if (!forecast) return;
  if (kind === 'daily-stats') {
    const wind = d!.wind_speed_10m_max?.[selected];
    text(
      p,
      'PRECIP ' + num(d!.precipitation_sum?.[selected]) + ' mm  UV ' + num(d!.uv_index_max?.[selected]),
      12,
      hh * 0.3,
      mobile ? 10 : 14,
      600,
    );
    text(
      p,
      'WIND ' + num(wind == null ? null : wind * (mph ? 0.621371 : 1)) + (mph ? ' MPH' : ' KM/H'),
      w - 12,
      hh * 0.3,
      mobile ? 10 : 14,
      600,
      'right',
    );
    text(
      p,
      'SUN ' + (d!.sunrise[selected]?.slice(11, 16) ?? '—') + ' / ' + (d!.sunset[selected]?.slice(11, 16) ?? '—'),
      12,
      hh * 0.72,
      mobile ? 10 : 12,
      600,
    );
    return;
  }
  if (kind === 'hour-card' || kind === 'day-hour-card') {
    const samples =
      kind === 'day-hour-card'
        ? h!.time
            .map((time, k) => ({ time: String(time), k }))
            .filter(
              ({ time }) => time.startsWith(d!.time[selected] + 'T') && Number(time.slice(11, 13)) % 4 === 0,
            )
        : [];
    const k = kind === 'hour-card' ? hourlyIndex + j : samples[j]?.k;
    if (k == null || !h!.time[k]) return;
    const time = String(h!.time[k]);
    mini(
      p,
      3,
      3,
      w - 6,
      hh - 6,
      h!.weather_code[k] ?? 3,
      h!.is_day[k] === 1,
      'weather',
      hourlyStrength(forecast, k),
      0,
      terrainFor(time.slice(0, 10), j),
      sunPosition(forecast, time),
    );
    text(
      p,
      kind === 'hour-card' && j === 0 ? 'NOW' : time.slice(11, 16),
      w / 2,
      13,
      mobile ? 9 : 12,
      700,
      'center',
      true,
    );
    text(
      p,
      temp(h!.temperature_2m[k]) + '  ' + num(h!.precipitation_probability[k]) + '%',
      w / 2,
      hh * 0.64,
      mobile ? 10 : 16,
      700,
      'center',
    );
    if (kind === 'hour-card' ? j === selected : k === dayHour)
      bar(p, 4, hh - 5, w - 8, 2, true);
    target(p, kind === 'hour-card' ? 'hour:' + j : 'day-hour:' + k, 0, 0, w, hh);
    return;
  }
  if (kind !== 'day-card' || !d?.time[j]) return;
  const date = d.time[j];
  const label =
    j === 0
      ? 'TODAY'
      : new Date(date + 'T12:00:00').toLocaleDateString('en', { weekday: 'short' }).toUpperCase();
  mini(
    p,
    3,
    3,
    w - 6,
    hh - 6,
    d.weather_code[j] ?? 3,
    true,
    'weather',
    dailyStrength(forecast, j),
    0,
    terrainFor(date.slice(0, 7), j),
    sunPosition(forecast, date + 'T12:00'),
  );
  if (mobile) {
    text(p, label, 12, hh / 2, 12, 700);
    text(p, num(d.precipitation_probability_max[j]) + '%', w * 0.5, hh / 2, 12, 600, 'center', true);
    text(p, temp(d.temperature_2m_min[j]) + ' / ' + temp(d.temperature_2m_max[j]), w - 12, hh / 2, 12, 700, 'right');
  } else {
    text(p, label, 12, 17, j < 3 ? 15 : 12, 700);
    text(p, num(d.precipitation_probability_max[j]) + '%', w - 10, 17, 12, 600, 'right', true);
    text(p, temp(d.temperature_2m_min[j]) + ' / ' + temp(d.temperature_2m_max[j]), w / 2, hh * 0.6, j < 3 ? 18 : 13, 700, 'center');
  }
  if (j === selected) bar(p, 4, hh - 5, w - 8, 2, true);
  target(p, 'day:' + j, 0, 0, w, hh);
}
