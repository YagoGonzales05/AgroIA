import { clamp, communities, gridEdges, limaDate, limaHour, number, regional, sample } from './forecast.js';

const byId = id => document.getElementById(id);
const bounds = gridEdges(regional);
const dLat = (regional.north - regional.south) / (regional.rows - 1);
const dLon = (regional.east - regional.west) / (regional.cols - 1);
const crops = [
  { name: 'Papa', icon: 'papa', low: 15, high: 25 },
  { name: 'Trigo', icon: 'trigo', low: 15, high: 23 },
  { name: 'Maíz', icon: 'maiz', low: 18, high: 33 },
  { name: 'Quinua', variety: 'Pasankalla', icon: 'quinua', low: 4, high: 15 },
];

function inDomain(point) {
  return Number.isFinite(point.lat) && Number.isFinite(point.lon) && point.lat >= bounds.south
    && point.lat <= bounds.north && point.lon >= bounds.west && point.lon <= bounds.east;
}

export function compareCrops(frames, hour, point) {
  const start = Date.parse(frames[hour].validAt);
  const window = frames.slice(hour).filter(frame => Date.parse(frame.validAt) < start + 72 * 3600000);
  const temperatures = window.map(frame => sample(frame.regional, point)?.temperature).filter(Number.isFinite);
  return { items: scoreCrops(temperatures), count: temperatures.length, total: window.length, start: window[0].validAt, end: window.at(-1).validAt };
}

export function scoreCrops(temperatures) {
  const items = crops.map(crop => {
    const matches = temperatures.filter(value => value >= crop.low && value <= crop.high).length;
    return { ...crop, matches, percent: temperatures.length ? Math.round(matches * 100 / temperatures.length) : null };
  }).sort((a, b) => b.matches - a.matches);
  return items;
}

export function initParcelAtlas({ state, elevation, fillParcel, selectPlace }) {
  const canvas = byId('parcel-map');
  const ctx = canvas.getContext('2d');
  const satellite = new Image();
  const relief = new Image();
  const zoomLevels = [.09, .17, .32, .60, 1.05, 2.1];
  let zoom = 2;
  let point = state.place;
  let center = point;
  let view;
  const satelliteButton = byId('parcel-satellite');
  const reliefButton = byId('parcel-relief');
  const gridControl = byId('parcel-grid');
  const satelliteCredit = canvas.parentElement.querySelector('.parcel-basemap-credit');
  const reliefCredit = byId('parcel-dem-credit');
  let historical = null;
  let historyRequest = null;
  const community = byId('parcel-community');
  for (const place of communities) community.add(new Option(place.name, place.id));

  function fields() {
    return { lat: byId('parcel-lat').valueAsNumber, lon: byId('parcel-lon').valueAsNumber };
  }

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const pixels = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== pixels[0] || canvas.height !== pixels[1]) [canvas.width, canvas.height] = pixels;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const spanX = zoomLevels[zoom];
    const spanY = spanX * height / width * Math.cos(center.lat * Math.PI / 180);
    view = { left: center.lon - spanX / 2, top: center.lat + spanY / 2, spanX, spanY };
    const x = lon => (lon - view.left) * width / spanX;
    const y = lat => (view.top - lat) * height / spanY;
    ctx.fillStyle = '#292a2c'; ctx.fillRect(0, 0, width, height);
    const showSatellite = satelliteButton.getAttribute('aria-pressed') === 'true' && satellite.complete && satellite.naturalWidth > 0;
    const image = showSatellite ? satellite : relief;
    satelliteCredit.hidden = !showSatellite;
    reliefCredit.hidden = showSatellite || !relief.naturalWidth;
    if (image.complete && image.naturalWidth) {
      ctx.drawImage(image, x(bounds.west), y(bounds.north), width * (bounds.east - bounds.west) / spanX, height * (bounds.north - bounds.south) / spanY);
    }
    ctx.fillStyle = '#221e2014'; ctx.fillRect(0, 0, width, height);
    if (gridControl.checked) {
      ctx.lineWidth = .65; ctx.strokeStyle = '#faf1df77'; ctx.beginPath();
      for (let i = 0; i <= regional.rows; i++) {
        const gy = y(bounds.south + i * dLat); ctx.moveTo(x(bounds.west), gy); ctx.lineTo(x(bounds.east), gy);
      }
      for (let i = 0; i <= regional.cols; i++) {
        const gx = x(bounds.west + i * dLon); ctx.moveTo(gx, y(bounds.north)); ctx.lineTo(gx, y(bounds.south));
      }
      ctx.stroke();
    }
    if (inDomain(point)) {
      const col = clamp(Math.floor((point.lon - bounds.west) / dLon), 0, regional.cols - 1);
      const row = clamp(Math.floor((point.lat - bounds.south) / dLat), 0, regional.rows - 1);
      const rect = [x(bounds.west + col * dLon), y(bounds.south + (row + 1) * dLat), width * dLon / spanX, height * dLat / spanY];
      ctx.fillStyle = '#f7be5729'; ctx.fillRect(...rect);
      ctx.strokeStyle = '#2f242baa'; ctx.lineWidth = 4; ctx.strokeRect(...rect);
      ctx.strokeStyle = '#fff1ca'; ctx.lineWidth = 1.8; ctx.strokeRect(...rect);
    }
    ctx.font = '600 12px "Segoe UI", sans-serif'; ctx.lineWidth = 3.5;
    for (const place of communities) {
      const px = x(place.lon), py = y(place.lat);
      ctx.fillStyle = '#fff9dd'; ctx.strokeStyle = '#183023';
      ctx.beginPath(); ctx.arc(px, py, 3, 0, 2 * Math.PI); ctx.stroke(); ctx.fill();
      ctx.strokeText(place.name, px + 10, py - 8); ctx.fillText(place.name, px + 10, py - 8);
    }
    if (inDomain(point)) {
      ctx.beginPath(); ctx.arc(x(point.lon), y(point.lat), 6, 0, 2 * Math.PI);
      ctx.fillStyle = '#c48941'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff8e9'; ctx.stroke();
    }
  }

  function render() {
    point = fields();
    const inside = inDomain(point);
    draw();
    const coordinates = inside ? point.lat.toFixed(4) + '°, ' + point.lon.toFixed(4) + '°' : 'Fuera del dominio';
    byId('parcel-coordinates').textContent = coordinates;
    const valid = inside && state.forecast?.frames.length;
    const frame = valid ? state.forecast.frames[state.hour] : null;
    const current = frame ? sample(frame.regional, point) : null;
    const list = byId('parcel-fit-list');
    list.replaceChildren();
    const near = inside ? communities.reduce((a, b) => {
      const distance = p => Math.hypot(p.lat - point.lat, (p.lon - point.lon) * Math.cos(point.lat * Math.PI / 180));
      return distance(a) <= distance(b) ? a : b;
    }) : null;
    byId('parcel-summary-title').textContent = near ? 'Sector ' + near.name : 'Ubicación fuera del dominio';
    byId('parcel-summary-community').textContent = frame ? limaDate(frame.validAt) + ' · ' + limaHour(frame.validAt) + ' h de Lima' : '';
    const altitude = inside ? elevation(point) : null;
    byId('parcel-altitude').textContent = altitude == null ? '—' : Math.round(altitude).toLocaleString('es-PE') + ' m';
    byId('parcel-temp').textContent = current ? number(current.temperature) + ' °C' : '—';
    byId('parcel-rh').textContent = current ? Math.round(current.humidity) + ' %' : '—';
    byId('parcel-wind').textContent = current ? number(current.wind) + ' m/s' : '—';
    const horizon = byId('parcel-horizon');
    if (!inside) { horizon.textContent = 'Selecciona un punto dentro de la grilla de Áncash.'; return; }
    let stats;
    let source;
    if (byId('parcel-fit-source').value === 'history') {
      const row = clamp(Math.round((point.lat - regional.south) / dLat), 0, regional.rows - 1);
      const col = clamp(Math.round((point.lon - regional.west) / dLon), 0, regional.cols - 1);
      const key = row + ',' + col;
      if (historyRequest && historyRequest.key !== key) {
        historyRequest.controller.abort();
        historyRequest = null;
      }
      if (historical?.key !== key) {
        horizon.textContent = 'Cargando predicciones de la celda…';
        if (historyRequest?.key !== key) loadHistory(key, row, col);
        return;
      }
      if (historical.error) {
        horizon.textContent = 'No se pudo cargar la validación. ';
        const retry = document.createElement('button');
        retry.type = 'button'; retry.textContent = 'Reintentar';
        retry.onclick = () => { historical = null; render(); };
        horizon.append(retry);
        return;
      }
      stats = historical;
      source = 'Validación histórica · ' + historical.model;
    } else {
      if (!valid) { horizon.textContent = 'Esperando el pronóstico del punto seleccionado.'; return; }
      stats = compareCrops(state.forecast.frames, state.hour, point);
      source = state.forecast.source === 'demo' ? 'Datos simulados' : 'Pronóstico del modelo';
    }
    horizon.textContent = source + ' · ' + stats.count + '/' + stats.total + ' lecturas válidas · ' + limaDate(stats.start) + ' ' + limaHour(stats.start) + ' – ' + limaDate(stats.end) + ' ' + limaHour(stats.end);
    for (const crop of stats.items) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.crop = crop.icon;
      button.setAttribute('aria-pressed', String(byId('parcel-crop').value === crop.name));
      const cropLabel = crop.name + (crop.variety ? ' ' + crop.variety : '');
      const fitLabel = crop.percent == null ? 'sin datos' : crop.percent + ' % de lecturas en rango';
      button.setAttribute('aria-label', 'Elegir ' + cropLabel + ', ' + fitLabel + ', de ' + crop.low + ' a ' + crop.high + ' grados Celsius');
      const illustration = document.createElement('img');
      illustration.className = 'crop-specimen';
      illustration.src = 'assets/cultivo-' + crop.icon + '.webp';
      illustration.alt = '';
      illustration.width = 48;
      illustration.height = 48;
      const name = document.createElement('strong');
      name.textContent = cropLabel;
      const value = document.createElement('b');
      value.textContent = crop.percent == null ? '—' : crop.percent + ' %';
      const range = document.createElement('small');
      range.textContent = crop.low + '–' + crop.high + ' °C';
      const bar = document.createElement('span');
      bar.className = 'crop-fit-track';
      bar.setAttribute('aria-hidden', 'true');
      bar.style.setProperty('--fit', (crop.percent ?? 0) + '%');
      button.append(illustration, name, value, range, bar);
      button.addEventListener('click', () => {
        byId('parcel-crop').value = crop.name;
        for (const other of list.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
      });
      item.append(button); list.append(item);
    }
  }

  async function loadHistory(key, row, col) {
    historyRequest?.controller.abort();
    const controller = new AbortController();
    historyRequest = { key, controller };
    try {
      const response = await fetch('/api/parcel/history?' + new URLSearchParams({ row, col }), { signal: controller.signal });
      if (!response.ok) throw new Error('Histórico no disponible');
      const result = await response.json();
      if (!Array.isArray(result.temperatures) || !result.times?.length || result.temperatures.length !== result.times.length) throw new Error('Serie incompleta');
      const values = result.temperatures.filter(Number.isFinite);
      if (!controller.signal.aborted) historical = { key, model: result.model, items: scoreCrops(values), count: values.length,
        total: result.times.length, start: result.times[0], end: result.times.at(-1) };
    } catch {
      if (!controller.signal.aborted) historical = { key, error: true };
    } finally {
      if (historyRequest?.controller === controller) { historyRequest = null; render(); }
    }
  }

  byId('parcel-fit-source').addEventListener('change', () => {
    historyRequest?.controller.abort();
    historyRequest = null;
    render();
  });
  function pick(next, recenter = false) {
    if (!inDomain(next)) { byId('parcel-feedback').textContent = 'Escoge un punto dentro de la grilla visible.'; return; }
    if (byId('parcel-saved').value && (Math.abs(next.lat - point.lat) > .00001 || Math.abs(next.lon - point.lon) > .00001)) {
      byId('parcel-name').value = '';
    }
    fillParcel(next);
    byId('parcel-saved').value = '';
    byId('parcel-feedback').textContent = '';
    if (recenter) center = next;
    community.value = next.id || '';
    render();
  }
  community.addEventListener('change', () => {
    const next = communities.find(place => place.id === community.value);
    if (next) pick(next, true);
  });
  canvas.addEventListener('click', event => {
    if (!view) return;
    const rect = canvas.getBoundingClientRect();
    pick({ lon: view.left + (event.clientX - rect.left) / rect.width * view.spanX,
      lat: view.top - (event.clientY - rect.top) / rect.height * view.spanY });
  });
  canvas.addEventListener('keydown', event => {
    const directions = { ArrowUp: [dLat, 0], ArrowDown: [-dLat, 0], ArrowLeft: [0, -dLon], ArrowRight: [0, dLon] };
    const shift = directions[event.key];
    if (!shift) return;
    event.preventDefault();
    const start = inDomain(point) ? point : center;
    pick({ lat: clamp(start.lat + shift[0], regional.south, regional.north), lon: clamp(start.lon + shift[1], regional.west, regional.east) }, true);
  });
  function setZoom(level) {
    zoom = clamp(level, 0, zoomLevels.length - 1);
    if (inDomain(point)) center = point;
    byId('parcel-zoom-in').disabled = zoom === 0;
    byId('parcel-zoom-out').disabled = zoom === zoomLevels.length - 1;
    draw();
  }
  byId('parcel-zoom-in').onclick = () => setZoom(zoom - 1);
  byId('parcel-zoom-out').onclick = () => setZoom(zoom + 1);
  for (const id of ['parcel-lat', 'parcel-lon']) byId(id).addEventListener('change', () => {
    if (inDomain(fields())) center = fields();
    byId('parcel-saved').value = '';
    community.value = '';
    render();
  });
  byId('parcel-from-map').addEventListener('click', () => pick(state.place, true));
  byId('parcel-crop').addEventListener('change', render);
  for (const link of document.querySelectorAll('#parcela .parcel-summary a')) {
    link.addEventListener('click', () => {
      if (inDomain(point)) selectPlace({ ...point, id: 'parcel-preview', name: byId('parcel-name').value.trim() || 'Punto de parcela' });
    });
  }
  if (inDomain(fields())) center = fields();
  for (const button of [satelliteButton, reliefButton]) {
    button.addEventListener('click', () => {
      satelliteButton.setAttribute('aria-pressed', String(button === satelliteButton));
      reliefButton.setAttribute('aria-pressed', String(button === reliefButton));
      draw();
    });
  }
  gridControl.addEventListener('change', draw);
  satellite.onload = draw; relief.onload = draw;
  satellite.src = 'assets/parcel-landsat.webp'; relief.src = 'assets/relieve.webp';
  new ResizeObserver(draw).observe(canvas);
  render();
  return { render, recenter() { center = fields(); community.value = ''; render(); } };
}
