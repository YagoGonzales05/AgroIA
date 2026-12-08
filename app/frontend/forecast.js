import { forecastEndpoint } from './forecast-config.js';

export const communities = [
  { id: 'huaraz', name: 'Huaraz', lat: -9.52681, lon: -77.52619 },
  { id: 'carhuaz', name: 'Carhuaz', lat: -9.27917, lon: -77.64333 },
  { id: 'yungay', name: 'Yungay', lat: -9.13417, lon: -77.74361 },
  { id: 'caraz', name: 'Caraz', lat: -9.04444, lon: -77.80778 },
  { id: 'recuay', name: 'Recuay', lat: -9.71972, lon: -77.45361 },
];

export const regional = { rows: 70, cols: 35, south: -10.26420, north: -8.40310, west: -78.03300, east: -77.10360 };
const gfs = { rows: 17, cols: 13, south: -11.25, north: -7.25, west: -79, east: -76 };
const fields = ['temperatureC', 'rhPct', 'windUms', 'windVms'];
const hoursLima = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const datesLima = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'short' });
const digits = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export const number = n => digits.format(n);
export const limaHour = iso => hoursLima.format(new Date(iso));
export const limaDate = iso => datesLima.format(new Date(iso));
export const limaDay = iso => new Date(Date.parse(iso) - 5 * 3_600_000).toISOString().slice(0, 10);
export function byLimaDay(entries, date = item => item) {
  const groups = new Map();
  for (const entry of entries) {
    const key = limaDay(date(entry));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return groups;
}
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function windDirection(u, v) {
  const angle = (270 - Math.atan2(v, u) * 180 / Math.PI + 360) % 360;
  const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return Math.hypot(u, v) < .05 ? '' : cardinal[Math.round(angle / 45) % cardinal.length];
}

export function gridEdges(grid) {
  const dLat = (grid.north - grid.south) / (grid.rows - 1) / 2;
  const dLon = (grid.east - grid.west) / (grid.cols - 1) / 2;
  return { south: grid.south - dLat, north: grid.north + dLat, west: grid.west - dLon, east: grid.east + dLon };
}

export function sample(grid, { lat, lon }) {
  const bounds = gridEdges(grid);
  if (lat < bounds.south || lat > bounds.north || lon < bounds.west || lon > bounds.east) return null;
  const row = clamp(Math.round((lat - grid.south) / (grid.north - grid.south) * (grid.rows - 1)), 0, grid.rows - 1);
  const col = clamp(Math.round((lon - grid.west) / (grid.east - grid.west) * (grid.cols - 1)), 0, grid.cols - 1);
  const index = row * grid.cols + col;
  const [temperature, humidity, u, v] = fields.map(key => grid[key][index]);
  if (temperature === null) return null;
  const result = { temperature, humidity, wind: Math.hypot(u, v), direction: windDirection(u, v), row, col };
  // Optional supplementary measurements on the same grid, if supplied by the endpoint.
  for (const [key, max] of [['precipitationMmH', Infinity], ['cloudCoverPct', 100]]) {
    const channel = grid[key];
    const value = channel?.[index];
    if (channel?.length === grid.rows * grid.cols && Number.isFinite(value) && value >= 0 && value <= max) result[key] = value;
  }
  return result;
}

function mockGrid(bounds, hour, coarse) {
  const { rows, cols, south, north, west, east } = bounds;
  const grid = { ...bounds };
  for (const key of fields) grid[key] = new Float32Array(rows * cols);
  const circadian = Math.cos((hour - 14) * Math.PI / 12);
  const trend = Math.sin(Math.floor(hour / 24) * .74) * 2.3;
  for (let row = 0; row < rows; row++) {
    const lat = south + (north - south) * row / (rows - 1);
    for (let col = 0; col < cols; col++) {
      const lon = west + (east - west) * col / (cols - 1);
      const index = row * cols + col;
      const ridgeLon = -77.39 - .48 * (lat + 9.55);
      const ridge = Math.exp(-((lon - ridgeLon) ** 2) / (coarse ? .15 : .045));
      const valleys = coarse ? 0 : 2.4 * Math.sin(lat * 24 + lon * 17) * ridge;
      const temperature = 14.1 - ridge * (coarse ? 5.1 : 10.9) + circadian * 5.8 + valleys + (lat + 9.4) * 1.4 + trend;
      grid.temperatureC[index] = temperature;
      grid.rhPct[index] = clamp(69 - circadian * 15 + ridge * 9 + Math.cos(lon * 13 - lat * 2) * 9, 18, 99);
      grid.windUms[index] = 1.1 + Math.sin(lat * 9 + hour / 4) * 1.7 + ridge * .9;
      grid.windVms[index] = -1.6 + Math.cos(lon * 11 - hour / 4) * 2.5 - ridge * 1.5;
    }
  }
  return grid;
}

export function makeDemoForecast() {
  const start = Date.UTC(2026, 10, 27, 5);
  const frames = Array.from({ length: 16 * 24 }, (_, hour) => ({
    validAt: new Date(start + hour * 3_600_000).toISOString(),
    regional: mockGrid(regional, hour, false),
    gfs: mockGrid(gfs, hour, true),
  }));
  return { source: 'demo', generatedAt: null, frames };
}

function validGrid(grid, expected) {
  const { rows, cols } = expected;
  if (!grid || grid.rows !== rows || grid.cols !== cols) return false;
  const axes = ['south', 'north', 'west', 'east'];
  if (!axes.every(key => Number.isFinite(grid[key]) && Math.abs(grid[key] - expected[key]) <= .0001)) return false;
  return fields.every(key => Array.isArray(grid[key]) && grid[key].length === rows * cols && grid[key].every((value, index) =>
    value === null ? fields.every(field => grid[field]?.[index] === null)
      : Number.isFinite(value) && (key !== 'rhPct' || (value >= 0 && value <= 100))));
}

function validInstant(value) {
  return typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

export async function getForecast(endpoint = forecastEndpoint) {
  if (!endpoint) return makeDemoForecast();
  const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (data.source !== 'model' || !validInstant(data.generatedAt) || typeof data.modelVersion !== 'string'
      || !Array.isArray(data.frames) || !data.frames.length || data.frames.length > 384) throw new Error('Formato de pronóstico inválido');
  let previous = -Infinity;
  for (const frame of data.frames) {
    if (!frame || !validInstant(frame.validAt) || Date.parse(frame.validAt) <= previous || !validGrid(frame.regional, regional) ||
        (frame.gfs && !validGrid(frame.gfs, gfs))) throw new Error('Grilla o fecha inválida');
    previous = Date.parse(frame.validAt);
  }
  return data;
}
