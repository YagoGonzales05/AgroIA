import { describeHour } from './daily-weather.js';
import { byLimaDay, clamp, communities, getForecast, gridEdges, limaDate, limaDay, limaHour, number, regional, sample } from './forecast.js';
import { fitCanvas, WeatherMap } from './weather-map.js';
import { initAgriculture } from './agriculture.js';
import { initAnalytics } from './analytics.js';

const byId = id => document.getElementById(id);
const ui = {
  select: byId('community'), time: byId('hour'), play: byId('play'), map: byId('weather-map'),
  markers: byId('map-markers'), legend: byId('legend'), chart: byId('temp-chart'),
  comparison: byId('comparison'), compareControl: byId('compare-control'),
  compare: byId('toggle-compare'), compareSlider: byId('compare-slider'), threshold: byId('threshold'),
};
const text = (id, value) => { byId(id).textContent = value; };
const state = { place: communities[0], hour: 0, layer: 'temperature', forecast: null, timer: null, compare: false };

const markers = communities.map(place => {
  ui.select.add(new Option(place.name, place.id));
  byId('community-names').append(new Option(place.name));
  const button = document.createElement('button');
  button.className = 'map-marker';
  button.type = 'button';
  button.textContent = place.name;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => selectPlace(place));
  ui.markers.append(button);
  return { place, button };
});

const map = new WeatherMap(ui.map, markers, ui.legend, drawMap, byId('wind-flow'));
const analytics = initAnalytics(() => state.place);
const agri = initAgriculture({ state, selectPlace, jumpHour, threshold: activeThreshold, setThreshold, showColdLayer,
  elevation: ({ lon, lat }) => map.elevationAt(lon, lat) });
if (agri.savedParcel()) {
  setThreshold(agri.savedParcel().threshold);
  selectPlace(agri.savedParcel());
}
map.updateLegend(state.layer);
new ResizeObserver(() => { if (state.forecast) drawChart(); }).observe(ui.chart);

async function loadTerrain() {
  try {
    const response = await fetch('/api/terrain');
    if (!response.ok) return;
    const result = await response.json();
    if (result.rows !== 70 || result.cols !== 35 || result.metres.length !== 2450) return;
    map.elevation = result.metres;
    if (state.forecast) update();
  } catch { /* The shaded relief remains available in 2D. */ }
}
loadTerrain();

function selectPlace(place) {
  if (!place) return;
  state.place = place;
  for (let i = markers.length - 1; i >= communities.length; i--) markers.pop().button.remove();
  ui.select.querySelector('[data-custom]')?.remove();
  if (!communities.some(p => p.id === place.id)) {
    const item = new Option(place.name, place.id); item.dataset.custom = '';
    ui.select.add(item);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'map-marker'; button.textContent = place.name;
    ui.markers.append(button); markers.push({ place, button });
  }
  ui.select.value = place.id;
  for (const marker of markers) marker.button.setAttribute('aria-pressed', String(marker.place === place));
  if (state.forecast) update();
  analytics.updateLocation();
}

function activeThreshold() {
  const value = ui.threshold.value === 'custom' ? byId('custom-threshold').valueAsNumber : Number(ui.threshold.value);
  return Number.isFinite(value) ? clamp(value, -40, 30) : 0;
}

function setThreshold(value) {
  if (!Number.isFinite(value)) return;
  ui.threshold.value = [2, 0, -2].includes(value) ? String(value) : 'custom';
  byId('custom-threshold').value = value;
  byId('custom-limit').hidden = ui.threshold.value !== 'custom';
  map.threshold = activeThreshold();
  if (state.forecast) update();
}

function showColdLayer() {
  map.setOblique(false);
  changeLayer('cold');
  location.hash = 'explorador';
}

function drawMap() {
  if (!state.forecast) return;
  const frame = state.forecast.frames[state.hour];
  map.threshold = activeThreshold();
  map.draw(frame, state.layer, state.compare && !map.oblique && !map.globeVisible && state.layer !== 'terrain' ? Number(ui.compareSlider.value) / 100 : null);
}

function changeZoom(ratio) {
  if (map.globeVisible) map.globe.zoom = clamp(map.globe.zoom * ratio, .65, 2.2);
  else map.zoom = clamp(map.zoom * ratio, map.oblique ? .7 : 1, 3.4);
  drawMap();
}

function placeSeries() {
  const day = limaDay(state.forecast.frames[state.hour].validAt);
  let start = state.hour, end = state.hour;
  const frames = state.forecast.frames;
  while (start > 0 && limaDay(frames[start - 1].validAt) === day) start--;
  while (end + 1 < frames.length && limaDay(frames[end + 1].validAt) === day) end++;
  return frames.slice(start, end + 1).map((frame,i) => ({ validAt: frame.validAt, date: frame.validAt, index: start + i, reading: sample(frame.regional, state.place) }));
}

function drawChart() {
  const series = placeSeries();
  const values = series.map(entry => entry.reading?.temperature ?? null);
  const { context: ctx, width, height } = fitCanvas(ui.chart);
  ctx.clearRect(0, 0, width, height);
  const available = values.filter(v => v !== null);
  if (!available.length) {
    ui.chart.setAttribute('aria-label', 'Temperatura sin datos para esta comunidad');
    return;
  }
  const low = Math.floor(Math.min(...available, 0)) - 1;
  const high = Math.ceil(Math.max(...available, 0)) + 1;
  const x = i => 6 + (width - 12) * i / Math.max(1, values.length - 1);
  const y = temperature => 7 + (height - 14) * (high - temperature) / (high - low);
  ctx.strokeStyle = '#52757175';
  ctx.setLineDash([4, 5]);
  ctx.beginPath();
  ctx.moveTo(0, y(0)); ctx.lineTo(width, y(0)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#a2e9c5';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  let open = false;
  values.forEach((value, i) => {
    if (value === null) { open = false; return; }
    if (open) ctx.lineTo(x(i), y(value));
    else ctx.moveTo(x(i), y(value));
    open = true;
  });
  ctx.stroke();
  const active = series.findIndex(entry => entry.index === state.hour);
  if (active >= 0 && values[active] !== null) {
    ctx.fillStyle = '#c8f6dd';
    ctx.beginPath(); ctx.arc(x(active), y(values[active]), 4, 0, Math.PI * 2); ctx.fill();
  }
  ui.chart.setAttribute('aria-label', `Serie horaria de ${state.place.name}. Mínima ${number(Math.min(...available))} °C, máxima ${number(Math.max(...available))} °C.`);
}

function applyTicks(id, entries) {
  const select = new Set(entries.length < 4 ? entries.map((_, index) => index) : [0, Math.floor(entries.length / 2), entries.length - 1]);
  const ticks = [...select].map(index => {
    const item = document.createElement('span');
    item.textContent = id === 'time-ticks' && entries.length > 24 ? limaDay(entries[index].validAt).slice(5) : limaHour(entries[index].validAt);
    return item;
  });
  byId(id).replaceChildren(...ticks);
}

function showFrost(series) {
  const selectedThreshold = activeThreshold();
  const frames = series.filter(item => item.reading);
  const cold = frames.filter(item => item.reading.temperature < selectedThreshold);
  const minimum = frames.reduce((best, current) => !best || current.reading.temperature < best.reading.temperature ? current : best, null);
  text('frost-place', state.place.name);
  text('frost-min', minimum ? `${number(minimum.reading.temperature)} °C` : '—');
  text('frost-min-time', minimum ? `${limaDate(minimum.date)}, ${limaHour(minimum.date)} h` : 'Sin datos en el periodo');
  text('frost-hours', frames.length ? `${cold.length} de ${frames.length}` : '—');
  if (!cold.length) {
    text('frost-window', frames.length ? `Ninguna hora bajo ${selectedThreshold} °C` : 'Sin datos en el periodo');
    return;
  }
  const starts = [cold[0]];
  let firstEnd = cold[0];
  for (let i = 1; i < cold.length; i++) {
    if (Date.parse(cold[i].date) - Date.parse(cold[i - 1].date) !== 3_600_000) starts.push(cold[i]);
    else if (starts.length === 1) firstEnd = cold[i];
  }
  const start = limaHour(cold[0].date);
  const end = limaHour(firstEnd.date);
  const span = start !== end ? `${start} a ${end}` : start;
  text('frost-window', `${limaDate(cold[0].date)}, ${span} h${starts.length > 1 ? ` · ${starts.length} ventanas` : ''}`);
}

function update() {
  const frame = state.forecast.frames[state.hour];
  const point = sample(frame.regional, state.place);
  text('home-weather', point ? state.place.name + ' · ' + number(point.temperature) + ' °C' : 'Calendario agrícola');
  text('home-wind', point ? number(point.wind) + ' m/s ' + point.direction : 'Explorar el relieve');
  text('map-time', `${limaDay(frame.validAt).slice(5)} · ${limaHour(frame.validAt)} h`);
  byId('forecast-day').value = limaDay(frame.validAt);
  ui.time.setAttribute('aria-valuetext', `${limaDate(frame.validAt)}, ${limaHour(frame.validAt)} hora de Lima`);
  ui.time.value = state.hour;
  text('community-name', state.place.name);
  describeHour(byId('climate-condition'), point, frame.validAt, state.forecast.source);
  text('conditions-date', `${limaDate(frame.validAt)} · ${limaHour(frame.validAt)} h`);
  const temp = byId('temperature');
  temp.textContent = point ? number(point.temperature) : '—';
  if (point) {
    const unit = document.createElement('small');
    unit.textContent = '°C';
    temp.append(unit);
  }
  text('humidity', point ? `${Math.round(point.humidity)} %` : '—');
  text('wind', point ? `${number(point.wind)} m/s${point.direction ? ` · ${point.direction}` : ''}` : '—');
  const limit = activeThreshold();
  const isCold = point?.temperature < limit;
  byId('cold-reading').dataset.cold = String(isCold);
  text('cold-state', !point ? 'Sin datos en esta celda' : isCold ? `Temperatura bajo ${limit} °C` : `Temperatura de ${limit} °C o más`);
  text('cold-detail', 'Indicador térmico del aire a 2 m');
  const comparable = frame.gfs && !map.oblique && !map.globeVisible && state.layer !== 'terrain';
  ui.compareControl.hidden = !comparable;
  ui.comparison.hidden = !comparable || !state.compare;
  const series = placeSeries();
  const temperatures = series.flatMap(item => item.reading ? [item.reading.temperature] : []);
  text('day-extrema', temperatures.length ? `${number(Math.min(...temperatures))} / ${number(Math.max(...temperatures))} °C` : '—');
  const height = map.elevationAt(state.place.lon, state.place.lat);
  text('point-elevation', height == null ? '—' : `${Math.round(height).toLocaleString('es-PE')} m`);
  applyTicks('chart-ticks', series);
  if (state.layer === 'cold') map.updateLegend(state.layer);
  drawMap();
  drawChart();
  showFrost(series);
  agri.refresh();
}

function stopPlayback() {
  clearInterval(state.timer);
  state.timer = null;
  ui.play.setAttribute('aria-pressed', 'false');
  ui.play.setAttribute('aria-label', 'Reproducir horas');
}

function jumpHour(hour, pause = true) {
  if (!state.forecast) return;
  if (pause) stopPlayback();
  state.hour = clamp(hour, 0, state.forecast.frames.length - 1);
  update();
}
ui.select.addEventListener('change', () => selectPlace(communities.find(p => p.id === ui.select.value) || state.place));
ui.threshold.addEventListener('change', () => {
  byId('custom-limit').hidden = ui.threshold.value !== 'custom';
  map.threshold = activeThreshold();
  if (state.forecast) update();
});
byId('custom-threshold').addEventListener('input', () => { map.threshold = activeThreshold(); if (state.forecast) update(); });
ui.time.addEventListener('input', () => {
  jumpHour(Number(ui.time.value));
});
function startPlayback() {
  if (!state.forecast || state.forecast.frames.length < 2) return;
  ui.play.setAttribute('aria-pressed', 'true');
  ui.play.setAttribute('aria-label', 'Pausar horas');
  state.timer = setInterval(() => {
    jumpHour((state.hour + 1) % state.forecast.frames.length, false);
  }, 850 / Number(byId('playback-speed').value));
}
ui.play.addEventListener('click', () => {
  if (state.timer) stopPlayback();
  else startPlayback();
});
byId('previous-hour').addEventListener('click', () => jumpHour(state.hour - 1));
byId('next-hour').addEventListener('click', () => jumpHour(state.hour + 1));
byId('forecast-day').addEventListener('change', event => {
  if (!state.forecast) return;
  const index = state.forecast.frames.findIndex(frame => limaDay(frame.validAt) === event.target.value);
  if (index >= 0) jumpHour(index);
});
byId('playback-speed').addEventListener('change', () => { if (state.timer) { stopPlayback(); startPlayback(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) stopPlayback(); });

function changeLayer(layer) {
  state.layer = layer;
  for (const item of document.querySelectorAll('[data-layer]')) item.setAttribute('aria-pressed', String(item.dataset.layer === layer));
  map.updateLegend(state.layer);
  if (state.forecast) update();
}
for (const button of document.querySelectorAll('[data-layer]')) button.addEventListener('click', () => changeLayer(button.dataset.layer));
ui.compare.addEventListener('click', () => {
  if (!state.forecast) return;
  state.compare = !state.compare;
  ui.compare.setAttribute('aria-pressed', String(state.compare));
  update();
});
byId('story-compare').addEventListener('click', () => {
  map.setOblique(false);
  byId('map-3d').setAttribute('aria-pressed', 'false');
  state.compare = true;
  ui.compare.setAttribute('aria-pressed', 'true');
  changeLayer('temperature');
});
ui.compareSlider.addEventListener('input', drawMap);
byId('zoom-in').addEventListener('click', () => changeZoom(1.25));
byId('zoom-out').addEventListener('click', () => changeZoom(.8));
byId('zoom-reset').addEventListener('click', () => { map.reset(); drawMap(); });
byId('map-rotate').addEventListener('click', () => {
  if (map.globeVisible) map.globe.lon = (map.globe.lon + 30 + 540) % 360 - 180;
  else map.angle = (map.angle + Math.PI / 6) % (Math.PI * 2);
  drawMap();
});
byId('map-3d').addEventListener('click', () => {
  if (!map.elevation) { locateStatus('El relieve 3D requiere los datos de elevación del servidor local.'); return; }
  map.setOblique(true);
  if (state.forecast) update();
});
byId('map-flat').addEventListener('click', () => { map.setOblique(false); if (state.forecast) update(); });
byId('map-globe').addEventListener('click', () => {
  map.setOblique(false); map.globeVisible = true;
  if (state.forecast) update();
});
function openGlobeRegion() {
  map.setOblique(Boolean(map.elevation)); map.reset();
  if (state.forecast) update();
  byId(map.oblique ? 'map-3d' : 'map-flat').focus();
}
byId('globe-region').addEventListener('click', openGlobeRegion);
byId('globe-inset').addEventListener('click', openGlobeRegion);
function expandMap(open) {
  ui.map.closest('.map-panel').classList.toggle('expanded', open);
  byId('map-full').setAttribute('aria-pressed', String(open));
  byId('map-full').setAttribute('aria-label', open ? 'Cerrar mapa ampliado' : 'Ampliar explorador');
}
byId('map-full').addEventListener('click', event => expandMap(event.currentTarget.getAttribute('aria-pressed') !== 'true'));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && byId('map-full').getAttribute('aria-pressed') === 'true') expandMap(false); });

let drag;
let moved = false;
ui.map.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || !state.forecast) return;
  moved = false;
  drag = { x: event.clientX, y: event.clientY, id: event.pointerId };
  ui.map.setPointerCapture(event.pointerId);
});
ui.map.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId) return;
  if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 2) moved = true;
  map.pan(event.clientX - drag.x, event.clientY - drag.y);
  drag.x = event.clientX; drag.y = event.clientY;
  drawMap();
});
ui.map.addEventListener('lostpointercapture', () => { drag = null; });
ui.map.addEventListener('click', event => {
  if (moved || map.oblique || map.globeVisible || !state.forecast) return;
  const bounds = ui.map.getBoundingClientRect();
  selectCoordinate(map.fromScreen(event.clientX - bounds.left, event.clientY - bounds.top), 'Punto del mapa');
});

function locateStatus(message) {
  const node = byId('location-status'); node.hidden = !message; node.textContent = message;
}

function selectCoordinate({ lat, lon }, name) {
  const edges = gridEdges(regional);
  if (lat < edges.south || lat > edges.north || lon < edges.west || lon > edges.east) { locateStatus('Ese punto queda fuera de la cobertura.'); return; }
  locateStatus(`${lat.toFixed(3)}°, ${lon.toFixed(3)}° · ${name}`);
  selectPlace({ id: 'point', name, lat, lon });
}

byId('locate').addEventListener('click', () => {
  if (!navigator.geolocation) { locateStatus('La ubicación no está disponible en este navegador.'); return; }
  locateStatus('Buscando ubicación…');
  navigator.geolocation.getCurrentPosition(({coords}) => selectCoordinate({ lat: coords.latitude, lon: coords.longitude }, 'Mi ubicación'),
    () => locateStatus('No se pudo obtener tu ubicación. Puedes seleccionar un punto del mapa.'), {timeout: 8000, maximumAge: 60000});
});
byId('community-search-form').addEventListener('submit', event => {
  event.preventDefault();
  const query = byId('community-search').value.toLowerCase().trim();
  const choices = communities.filter(place => place.name.toLowerCase().startsWith(query));
  if (!query || choices.length !== 1) { locateStatus(choices.length ? 'Escribe más letras para elegir una comunidad.' : 'No encontré esa comunidad en el explorador.'); return; }
  locateStatus('');
  selectPlace(choices[0]);
});

if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const hero = document.querySelector('.hero');
  hero.addEventListener('pointermove', event => hero.style.setProperty('--hero-tilt', `${(event.clientX / hero.clientWidth - .5) * 18}deg`));
  hero.addEventListener('pointerleave', () => hero.style.removeProperty('--hero-tilt'));
  addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < hero.offsetHeight) hero.style.setProperty('--hero-rise', `${y * .065}px`);
  }, {passive: true});
}

document.querySelector('[data-open-layer="wind"]').addEventListener('click', () => {
  state.compare = false;
  map.setOblique(Boolean(map.elevation));
  ui.compare.setAttribute('aria-pressed', 'false');
  changeLayer('wind');
});
document.addEventListener('pacha:view', event => {
  if (event.detail !== 'explorador') {
    stopPlayback();
    if (byId('map-full').getAttribute('aria-pressed') === 'true') expandMap(false);
  }
});

function sourceTag(message, state) {
  const tag = byId('site-source');
  tag.dataset.source = state;
  const dot = document.createElement('span');
  dot.setAttribute('aria-hidden', 'true');
  tag.replaceChildren(dot, message);
  text('map-source', message);
}

async function load() {
  const status = byId('forecast-status');
  status.hidden = false;
  status.removeAttribute('data-error');
  status.textContent = 'Cargando el pronóstico…';
  byId('dashboard').setAttribute('aria-busy', 'true');
  try {
    state.forecast = await getForecast();
    const demo = state.forecast.source === 'demo';
    const expired = !demo && Date.parse(state.forecast.frames.at(-1).validAt) < Date.now();
    sourceTag(demo ? 'Datos simulados' : expired ? 'Pronóstico vencido' : 'Pronóstico del modelo', expired ? 'error' : state.forecast.source);
    status.hidden = true;
    status.textContent = '';
    ui.time.max = state.forecast.frames.length - 1;
    ui.time.disabled = state.forecast.frames.length === 1;
    ui.play.disabled = state.forecast.frames.length === 1;
    state.hour = demo ? 9 : Math.max(0, state.forecast.frames.findIndex(f => Date.parse(f.validAt) >= Date.now() - 3_600_000));
    const options = [...byLimaDay(state.forecast.frames, frame => frame.validAt).entries()];
    byId('forecast-day').replaceChildren(...options.map(([day, frames]) => new Option(limaDate(frames[0].validAt), day)));
    applyTicks('time-ticks', state.forecast.frames);
    selectPlace(state.place);
  } catch {
    sourceTag('Pronóstico no disponible', 'error');
    for (const tag of document.querySelectorAll('[data-model-source]')) {
      tag.hidden = false;
      tag.textContent = 'Pronóstico no disponible · Reintenta en Atlas';
    }
    status.dataset.error = '';
    status.textContent = 'El pronóstico no está disponible. ';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'retry-button';
    retry.textContent = 'Volver a intentar';
    retry.addEventListener('click', load);
    status.append(retry);
  } finally {
    byId('dashboard').setAttribute('aria-busy', 'false');
  }
}

load();
