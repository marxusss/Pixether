import { getForecast, isForecast, type Forecast, type Place } from './forecast.ts';
export const FORECAST_REFRESH_MS = 15 * 60 * 1000;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const CACHE_LIMIT = 8;
type CachedForecast = { at: number; data: Forecast };
const CACHE_KEY = 'pixether:forecasts:v1';
const cache = new Map<string, CachedForecast>();
const placeKey = (p: Place) => p.latitude.toFixed(3) + ',' + p.longitude.toFixed(3);
function loadCache() {
  try {
    const entries = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]') as [
      string,
      CachedForecast,
    ][];
    if (!Array.isArray(entries)) return;
    for (const [key, entry] of entries.slice(0, CACHE_LIMIT)) {
      if (
        typeof key === 'string' &&
        Number.isFinite(entry?.at) &&
        isForecast(entry.data) &&
        Date.now() - entry.at < RETENTION_MS &&
        Date.now() >= entry.at
      )
        cache.set(key, entry);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify([...cache.entries()]));
  } catch {
    /* Storage can be disabled or cleared; memory cache still works. */
  }
}
loadCache();
export async function cachedForecast(
  p: Place,
  signal: AbortSignal,
): Promise<CachedForecast & { stale: boolean }> {
  const key = placeKey(p),
    entry = cache.get(key),
    now = Date.now();
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  if (entry && now >= entry.at && now - entry.at < FORECAST_REFRESH_MS)
    return { ...entry, stale: false };
  let data: Forecast;
  try {
    data = await getForecast(p, signal);
  } catch (error) {
    if (!signal.aborted && entry && now >= entry.at && now - entry.at < RETENTION_MS)
      return { ...entry, stale: true };
    throw error;
  }
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const result = { at: Date.now(), data };
  cache.delete(key);
  cache.set(key, result);
  const entries = [...cache.entries()]
    .filter(([, v]) => Date.now() >= v.at && Date.now() - v.at < RETENTION_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, CACHE_LIMIT);
  cache.clear();
  for (const [k, v] of entries) cache.set(k, v);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch {
    /* Optional cache. */
  }
  return { ...result, stale: false };
}
