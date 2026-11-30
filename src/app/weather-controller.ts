import type { Instrument } from '../instrument/instrument.ts';
import type { createTextForecast } from './text-forecast.ts';
import { cachedForecast, FORECAST_REFRESH_MS } from '../weather/cache.ts';
import { searchPlaces, type Place } from '../weather/forecast.ts';

const RETRY_MS = 60000;
export function createWeatherController(
  ui: Instrument,
  search: HTMLInputElement,
  invalidate: () => void,
  text: ReturnType<typeof createTextForecast>,
) {
  const status = document.querySelector<HTMLElement>('#forecast-status');
  const retry = document.querySelector<HTMLButtonElement>('#forecast-retry');
  let lastUpdate: number | null = null;
  const updateStatus = (message: string) => {
    if (status) status.textContent = message;
    if (retry) retry.hidden = !/^(Forecast unavailable|Stale)/.test(message);
  };
  const timeLabel = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  let request: AbortController | null = null,
    searchRequest: AbortController | null = null,
    queryTimer = 0,
    refreshTimer = 0,
    userChose = false;
  let searchSource: 'canvas' | 'text' | null = null;
  async function refresh() {
    request?.abort();
    clearTimeout(refreshTimer);
    const ac = new AbortController();
    request = ac;
    if (retry) retry.hidden = true;
    let delay = FORECAST_REFRESH_MS;
    try {
      const place = ui.place,
        old = ui.conditions().mode;
      const { data, at, stale } = await cachedForecast(place, ac.signal);
      if (ac.signal.aborted) return;
      ui.forecast(data);
      text.forecast(data, place);
      lastUpdate = at;
      updateStatus((stale ? 'Stale · ' : 'Updated ') + timeLabel(at));
      if (old !== ui.conditions().mode) invalidate();
      delay = stale ? RETRY_MS : Math.max(1000, FORECAST_REFRESH_MS - (Date.now() - at));
    } catch (error) {
      if (!ac.signal.aborted) {
        console.warn(
          'Pixether forecast request failed:',
          error instanceof Error ? error.message : 'Error',
        );
        ui.error('FORECAST UNAVAILABLE');
        text.unavailable();
        updateStatus(
          lastUpdate === null ? 'Forecast unavailable' : 'Stale · ' + timeLabel(lastUpdate),
        );
        delay = RETRY_MS;
      }
    } finally {
      if (request === ac) {
        request = null;
        if (!ac.signal.aborted && !document.hidden)
          refreshTimer = window.setTimeout(refresh, delay);
      }
    }
  }
  // Always finish a requested forecast, even if the tab was opened in the background.
  // Suspend only periodic refreshes while hidden, not the initial or selected-city request.
  function resume() {
    if (!document.hidden && !request) void refresh();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(refreshTimer);
    else resume();
  });
  window.addEventListener('focus', resume);
  window.addEventListener('online', resume);
  retry?.addEventListener('click', () => void refresh());
  function cancelQuery() {
    searchRequest?.abort();
    searchRequest = null;
    clearTimeout(queryTimer);
  }
  function closeSearch() {
    if (searchSource === 'canvas') {
      cancelQuery();
      searchSource = null;
    }
    search.hidden = true;
    ui.closeSearch();
  }
  function openSearch() {
    cancelQuery();
    searchSource = 'canvas';
    text.showResults([], '', selectPlace);
    text.search.value = '';
    ui.search('');
    search.hidden = false;
    search.value = '';
    search.focus();
  }
  function selectPlace(place: Place) {
    userChose = true;
    cancelQuery();
    searchSource = null;
    closeSearch();
    text.search.value = '';
    text.showResults([], '', selectPlace);
    lastUpdate = null;
    updateStatus('Loading forecast');
    ui.setPlace(place);
    text.clear(place);
    invalidate();
    void refresh();
  }
  function choose(i: number) {
    const place = ui.results[i];
    if (place) selectPlace(place);
  }
  function scheduleSearch(source: 'canvas' | 'text', value: string) {
    cancelQuery();
    if (source === 'text' && ui.searching) closeSearch();
    searchSource = source;
    const q = value.trim();
    if (source === 'canvas') ui.search(q);
    else
      text.showResults(
        [],
        q.length >= 2 ? 'Searching…' : 'Enter at least two characters',
        selectPlace,
      );
    if (q.length < 2) return;
    queryTimer = window.setTimeout(async () => {
      const ac = new AbortController();
      searchRequest = ac;
      try {
        const places = await searchPlaces(q, ac.signal);
        if (ac.signal.aborted) return;
        if (source === 'canvas') ui.found(places);
        else text.showResults(places, places.length ? 'Choose a city' : 'No results', selectPlace);
      } catch {
        if (ac.signal.aborted) return;
        if (source === 'canvas') ui.searchFailed();
        else text.showResults([], 'Search unavailable', selectPlace);
      }
    }, 200);
  }
  search.addEventListener('input', () => scheduleSearch('canvas', search.value));
  text.search.addEventListener('input', () => scheduleSearch('text', text.search.value));
  text.search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      cancelQuery();
      searchSource = null;
      text.search.value = '';
      text.showResults([], '', selectPlace);
    }
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSearch();
    if (e.key === 'Enter') choose(ui.resultIndex);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      ui.cycle(e.key === 'ArrowDown' ? 1 : -1);
    }
  });
  function start() {
    text.clear(ui.place);
    void refresh();
    if (navigator.geolocation)
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (userChose || ui.searching || searchSource === 'text') return;
          const { latitude, longitude } = position.coords;
          const place = { name: 'Current location', latitude, longitude, admin1: 'LOCAL FORECAST' };
          lastUpdate = null;
          updateStatus('Loading forecast');
          ui.setPlace(place);
          text.clear(place);
          void refresh();
          invalidate();
        },
        () => {},
        { timeout: 8000, maximumAge: 300000 },
      );
  }
  return { start, refresh, openSearch, closeSearch, choose, focus: () => search.focus() };
}
