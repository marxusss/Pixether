import { description, type Forecast, type Place } from '../weather/forecast.ts';

const temp = (c: number | null) =>
  c === null ? '—' : Math.round(c * 1.8 + 32) + '°F / ' + Math.round(c) + '°C';
const percent = (n: number | null) => (n === null ? '—' : Math.round(n) + '%');
const label = (place: Place) =>
  [place.name, place.admin1, place.country].filter(Boolean).join(', ');

export function createTextForecast() {
  const details = document.querySelector<HTMLDetailsElement>('#text-forecast')!;
  const location = document.querySelector<HTMLElement>('#text-location')!;
  const current = document.querySelector<HTMLElement>('#text-current')!;
  const hourly = document.querySelector<HTMLTableSectionElement>('#text-hourly')!;
  const daily = document.querySelector<HTMLTableSectionElement>('#text-daily')!;
  const search = document.querySelector<HTMLInputElement>('#text-search')!;
  const searchStatus = document.querySelector<HTMLElement>('#text-search-status')!;
  const results = document.querySelector<HTMLElement>('#text-results')!;
  const reload = document.querySelector<HTMLButtonElement>('#graphics-retry')!;
  reload.addEventListener('click', () => window.location.reload());
  function row(parent: HTMLTableSectionElement, values: string[]) {
    const tr = parent.insertRow();
    for (const value of values) tr.insertCell().textContent = value;
  }
  function clear(place: Place) {
    location.textContent = label(place);
    current.textContent = 'Loading forecast';
    hourly.replaceChildren();
    daily.replaceChildren();
  }
  function forecast(data: Forecast, place: Place) {
    location.textContent = label(place);
    const c = data.current;
    current.textContent = [
      description(c.weather_code),
      temp(c.temperature_2m),
      'Feels like ' + temp(c.apparent_temperature),
      'Humidity ' + percent(c.relative_humidity_2m),
      c.wind_speed_10m === null
        ? 'Wind unavailable'
        : 'Wind ' +
          Math.round(c.wind_speed_10m * 0.621371) +
          ' mph / ' +
          Math.round(c.wind_speed_10m) +
          ' km/h',
    ].join(' · ');
    hourly.replaceChildren();
    daily.replaceChildren();
    const h = data.hourly;
    const start = h.time.findIndex((time) => time >= c.time.slice(0, 13) + ':00');
    if (start >= 0)
      for (let k = start; k < Math.min(start + 12, h.time.length); k++)
        row(hourly, [
          h.time[k].slice(5).replace('T', ' '),
          description(h.weather_code[k]),
          temp(h.temperature_2m[k]),
          percent(h.precipitation_probability[k]),
        ]);
    const d = data.daily;
    for (let k = 0; k < Math.min(7, d.time.length); k++)
      row(daily, [
        d.time[k],
        description(d.weather_code[k]),
        temp(d.temperature_2m_min[k]),
        temp(d.temperature_2m_max[k]),
        percent(d.precipitation_probability_max[k]),
      ]);
  }
  function showResults(places: Place[], message: string, choose: (place: Place) => void) {
    searchStatus.textContent = message;
    results.replaceChildren();
    for (const place of places) {
      const li = document.createElement('li'),
        button = document.createElement('button');
      button.type = 'button';
      button.textContent = label(place);
      button.addEventListener('click', () => choose(place));
      li.append(button);
      results.append(li);
    }
  }
  return {
    search,
    clear,
    forecast,
    showResults,
    unavailable() {
      if (!hourly.rows.length)
        current.textContent = 'Forecast unavailable. Search another city or retry later.';
    },
    graphicsFailed() {
      details.open = true;
      reload.hidden = false;
    },
  };
}
