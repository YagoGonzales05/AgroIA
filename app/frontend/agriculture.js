import { byLimaDay, communities, gridEdges, limaDate, limaDay, limaHour, number, regional, sample } from './forecast.js';
import { createDayCard, initDayDetails } from './daily-weather.js';
import { fitCanvas } from './weather-map.js';
import { initParcelAtlas } from './parcel-atlas.js';
import { initPachaIA } from './pachamama.js';

import { initTerritoryTools } from './territory-tools.js';

const byId = id => document.getElementById(id);
const text = (id, value) => { byId(id).textContent = value; };
const notes = {
  'Protección contra frío': 'Revisa el inicio de las ventanas frías y el umbral elegido para la consulta.',
  Siembra: 'Consulta las temperaturas mínimas y su continuidad antes de planificar el trabajo.',
  Riego: 'Compara el viento y la humedad a lo largo del día. Verifica también la humedad del suelo en la parcela.',
  Cosecha: 'Consulta la temperatura y el viento de las horas en las que planeas trabajar.',
  'Aplicación de productos': 'Consulta la velocidad y dirección del viento y sigue las indicaciones del producto.',
};

export function coldWindows(entries, threshold) {
  const windows = [];
  for (const entry of entries) {
    if (!entry.reading || entry.reading.temperature >= threshold) continue;
    const current = windows.at(-1);
    if (current && Date.parse(entry.date) - Date.parse(current.end) === 3_600_000) {
      current.end = entry.date;
      current.hours++;
    } else windows.push({ start: entry.date, end: entry.date, hours: 1 });
  }
  return windows;
}

const labelWindow = interval => `${limaDate(interval.start)}, ${limaHour(interval.start)}${interval.end !== interval.start ? ` a ${limaHour(interval.end)}` : ''} h · ${interval.hours} h`;

function frostChart(entries, threshold, hour) {
  const { context: ctx, width, height } = fitCanvas(byId('frost-chart'));
  ctx.clearRect(0, 0, width, height);
  const values = entries.flatMap(entry => [entry.reading?.temperature, entry.gfs?.temperature]).filter(Number.isFinite);
  if (!values.length) return;
  const low = Math.floor(Math.min(...values, threshold)) - 1;
  const high = Math.ceil(Math.max(...values, threshold)) + 1;
  const x = i => 35 + (width - 47) * i / Math.max(1, entries.length - 1);
  const y = v => 13 + (height - 38) * (high - v) / (high - low);
  ctx.fillStyle = '#28567759';
  ctx.fillRect(35, y(threshold), width - 46, height - 25 - y(threshold));
  ctx.strokeStyle = '#f58d93'; ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.moveTo(35, y(threshold)); ctx.lineTo(width - 12, y(threshold)); ctx.stroke();
  ctx.setLineDash([]);
  for (const [key, color] of [['gfs', '#e6c186'], ['reading', '#95efbf']]) {
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath();
    let connected = false;
    entries.forEach((entry, index) => {
      const value = entry[key]?.temperature;
      if (!Number.isFinite(value)) { connected = false; return; }
      if (connected) ctx.lineTo(x(index), y(value)); else ctx.moveTo(x(index), y(value));
      connected = true;
    });
    ctx.stroke();
  }
  const active = entries.findIndex(entry => entry.index === hour);
  if (active >= 0 && entries[active].reading) {
    ctx.fillStyle = '#d6ffe8'; ctx.beginPath();
    ctx.arc(x(active), y(entries[active].reading.temperature), 4, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.fillStyle = '#b8d2d4'; ctx.font = '11px monospace';
  for (const v of [high, threshold, low]) ctx.fillText(`${v}°`, 3, y(v) + 3);
  for (const i of new Set([0, Math.floor((entries.length - 1) / 2), entries.length - 1])) {
    ctx.fillText(limaHour(entries[i].date), Math.min(x(i), width - 34), height - 6);
  }
}

function readStored(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function isParcel(value) {
  return value && typeof value.name === 'string' && Number.isFinite(value.lat) && Number.isFinite(value.lon);
}

export function initAgriculture({ state, selectPlace, jumpHour, threshold, setThreshold, showColdLayer, elevation }) {
  const activeKey = 'pacha-parcel-v1';
  const collectionKey = 'pacha-parcels-v2';
  const initial = readStored(activeKey);
  const stored = readStored(collectionKey);
  const parcelKey = entry => entry.name.trim().toLocaleLowerCase('es');
  const entries = Array.isArray(stored) ? stored : [initial];
  const saved = new Map(entries.filter(isParcel).map(entry => [parcelKey(entry), entry]));
  let parcel = isParcel(initial) ? saved.get(parcelKey(initial)) ?? null : null;
  let startDay = 0;
  const showDayDetails = initDayDetails(jumpHour);
  const plannerPlace = byId('planner-community');
  for (const place of communities) plannerPlace.add(new Option(place.name, place.id));
  plannerPlace.addEventListener('change', () => selectPlace(communities.find(p => p.id === plannerPlace.value)));
  let lastSummary;
  let fullSeries = [];
  let currentDay = [];
  let latestPlace;
  let latestForecast;

  function fillParcel(point) {
    byId('parcel-lat').value = point.lat.toFixed(5);
    byId('parcel-lon').value = point.lon.toFixed(5);
  }

  function showParcelFields(value) {
    fillParcel(value);
    byId('parcel-name').value = value.name;
    byId('parcel-crop').value = value.crop;
    byId('parcel-language').value = value.language;
    byId('parcel-threshold').value = value.threshold;
  }

  function savedOptions() {
    const control = byId('parcel-saved');
    control.replaceChildren(new Option('Mis parcelas…', ''), ...Array.from(saved, ([key, entry]) => new Option(entry.name, key)));
    control.value = parcel ? parcelKey(parcel) : '';
    byId('parcel-saved-control').hidden = saved.size === 0;
    byId('parcel-list-empty').hidden = saved.size > 0;
    byId('parcel-list').replaceChildren(...Array.from(saved, ([key, entry], index) => {
      const row = document.createElement('li');
      const info = document.createElement('div');
      const name = document.createElement('strong');
      const details = document.createElement('p');
      name.textContent = entry.name;
      name.translate = false;
      details.textContent = [entry.crop, `${entry.lat.toFixed(5)}, ${entry.lon.toFixed(5)}`].filter(Boolean).join(' · ');
      info.append(name, details);
      const actions = document.createElement('div');
      const select = document.createElement('button');
      select.type = 'button';
      select.className = 'quiet-button';
      select.textContent = 'Seleccionar';
      name.id = `parcel-label-${index}`;
      select.setAttribute('aria-describedby', name.id);
      select.onclick = () => {
        chooseParcel(entry);
        text('parcel-list-status', 'Parcela seleccionada en Climate y Planner.');
        byId('parcel-name').focus();
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'quiet-button parcel-remove';
      remove.textContent = 'Eliminar';
      remove.setAttribute('aria-describedby', name.id);
      remove.onclick = () => deleteParcel(key);
      actions.append(select, remove);
      row.append(info, actions);
      return row;
    }));
  }

  if (parcel) showParcelFields(parcel);
  else fillParcel(state.place);
  savedOptions();

  function datasets() {
    if (latestPlace !== state.place || latestForecast !== state.forecast) {
      latestPlace = state.place;
      latestForecast = state.forecast;
      fullSeries = state.forecast.frames.map((frame, index) => ({ index, date: frame.validAt,
        reading: sample(frame.regional, state.place), gfs: frame.gfs ? sample(frame.gfs, state.place) : null }));
    }
    const date = limaDay(state.forecast.frames[state.hour].validAt);
    currentDay = fullSeries.filter(e => limaDay(e.date) === date);
  }

  const parcelAtlas = initParcelAtlas({ state, elevation, fillParcel, selectPlace });

  function drawFrost() {
    const windows = coldWindows(currentDay, threshold());
    const crop = parcel?.crop;
    text('frost-date', currentDay.length ? limaDate(currentDay[0].date) : '');
    text('frost-advice', `${windows.length ? 'Se identificaron horas bajo el umbral.' : 'Sin horas bajo el umbral para este día.'}${crop ? ` Cultivo registrado: ${crop}.` : ''} Revisa las condiciones de tu parcela.`);
    const container = byId('frost-windows');
    container.replaceChildren(...windows.map(interval => {
      const item = document.createElement('li'); item.textContent = labelWindow(interval); return item;
    }));
    frostChart(currentDay, threshold(), state.hour);
  }

  function drawPlanner() {
    const all = fullSeries;
    const date = limaDay(state.forecast.frames[state.hour].validAt);
    const days = byLimaDay(all, item => item.date);
    const keys = [...days.keys()];
    const active = keys.indexOf(date);
    const width = 7;
    if (active < startDay || active >= startDay + width) startDay = Math.floor(active / width) * width;
    const visibleDays = keys.slice(startDay, startDay + width);
    const focused = document.activeElement?.closest('#planner-days button');
    const cards = visibleDays.map(key => createDayCard(days.get(key), key === date, state.forecast.source, threshold(), jumpHour));
    byId('planner-days').replaceChildren(...cards);
    if (focused) cards[visibleDays.indexOf(date)]?.focus({ preventScroll: true });
    if (!communities.some(place => place.id === state.place.id)) {
      let custom = plannerPlace.querySelector('[data-custom]');
      if (!custom) {
        custom = new Option();
        custom.dataset.custom = '';
        plannerPlace.add(custom);
      }
      custom.text = state.place.name;
      custom.value = state.place.id;
    } else plannerPlace.querySelector('[data-custom]')?.remove();
    plannerPlace.value = state.place.id;
    byId('days-back').disabled = startDay === 0;
    byId('days-next').disabled = startDay + width >= keys.length;
    byId('days-back').onclick = () => jumpHour(days.get(keys[Math.max(0, startDay - width)])[0].index);
    byId('days-next').onclick = () => jumpHour(days.get(keys[startDay + width])[0].index);
    text('planner-context', `${state.place.name} · ${keys.length} ${keys.length === 1 ? 'día disponible' : 'días disponibles'}`);
    text('planner-source', state.forecast.source === 'demo' ? 'Escenario simulado · El cielo y la lluvia son ilustrativos.' : 'Pronóstico regional · Las condiciones se calculan con las variables disponibles.');
    text('planner-day-title', limaDate(currentDay[0].date));
    text('planner-range', `${currentDay.length} horas disponibles`);
    text('planner-crop', parcel ? `Cultivo registrado · ${parcel.crop}` : 'Puedes vincular un cultivo en Mi Parcela.');
    const rows = currentDay.map(item => {
      const row = document.createElement('tr');
      const time = document.createElement('button'); time.type = 'button'; time.textContent = limaHour(item.date);
      time.setAttribute('aria-label', `Seleccionar ${limaHour(item.date)} hora de Lima`);
      time.addEventListener('click', () => { jumpHour(item.index); location.hash = 'explorador'; });
      const cell = row.insertCell(); cell.append(time);
      const p = item.reading;
      for (const value of p ? [`${number(p.temperature)} °C`, `${Math.round(p.humidity)} %`, `${number(p.wind)} m/s`, p.temperature < threshold() ? 'Bajo' : 'Sobre o en'] : ['—', '—', '—', '—']) row.insertCell().textContent = value;
      row.lastChild.dataset.cold = String(Boolean(p && p.temperature < threshold()));
      return row;
    });
    byId('planner-hours').replaceChildren(...rows);
  }

  function openParcelForecast(chosen, date) {
    const index = state.forecast.frames.findIndex(frame => frame.validAt === date);
    chooseParcel(chosen);
    if (index >= 0) jumpHour(index);
    document.addEventListener('pacha:view', () => {
      const heading = byId('planner-hourly-title');
      heading.scrollIntoView({block:'center'});
      heading.focus({preventScroll:true});
    }, {once:true});
    location.hash = 'planner';
  }
  const territory = initTerritoryTools(state, saved, coldWindows, openParcelForecast);

  function refresh() {
    if (!state.forecast) return;
    datasets();
    territory();
    drawFrost();
    showDayDetails(currentDay, state.hour, state.forecast.source);
    const key = [state.forecast, state.place, currentDay[0]?.date, threshold(), parcel];
    if (!lastSummary || key.some((value, i) => value !== lastSummary[i])) {
      drawPlanner();
      lastSummary = key;
    }
    parcelAtlas.render();
  }

  byId('activity').addEventListener('change', event => text('activity-note', notes[event.target.value]));
  text('activity-note', notes[byId('activity').value]);
  byId('frost-map').addEventListener('click', showColdLayer);
  function chooseParcel(chosen) {
    parcel = chosen;
    byId('parcel-saved').value = parcelKey(chosen);
    showParcelFields(chosen);
    parcelAtlas.recenter();
    setThreshold(Number.isFinite(chosen.threshold) ? chosen.threshold : 0);
    selectPlace(chosen);
    try { localStorage.setItem(activeKey, JSON.stringify(chosen)); } catch { /* Session selection stays active. */ }
  }

  function resetParcelForm(point) {
    byId('parcel-form').reset();
    byId('parcel-saved').value = '';
    byId('parcel-feedback').textContent = '';
    fillParcel(point);
    parcelAtlas.recenter();
  }

  function deleteParcel(key) {
    const entry = saved.get(key);
    const remaining = Array.from(saved).filter(([id]) => id !== key).map(([, value]) => value);
    try {
      localStorage.setItem(collectionKey, JSON.stringify(remaining));
    } catch {
      text('parcel-list-status', 'El navegador impidió eliminar la parcela guardada.');
      return;
    }
    saved.delete(key);
    const { place } = state;
    const wasDisplayed = place === entry || (place.id === 'parcel-preview'
      && parcelKey(place) === key && Math.abs(place.lat - entry.lat) < 0.00001 && Math.abs(place.lon - entry.lon) < 0.00001);
    const wasActive = parcel === entry;
    if (wasActive) {
      parcel = null;
      try { localStorage.removeItem(activeKey); } catch { /* The collection takes precedence on reload. */ }
    }
    savedOptions();
    if (wasActive || wasDisplayed) {
      const next = wasDisplayed ? communities[0] : place;
      resetParcelForm(next);
      if (wasActive) setThreshold(0);
      selectPlace(next);
    } else refresh();
    text('parcel-list-status', 'Parcela eliminada.');
    byId('parcel-add').focus();
  }

  byId('parcel-add').addEventListener('click', () => {
    resetParcelForm(state.place);
    byId('parcel-list-status').textContent = '';
    byId('parcel-name').focus();
  });
  byId('parcel-saved').addEventListener('change', event => {
    const chosen = saved.get(event.target.value);
    if (!chosen) return;
    chooseParcel(chosen);
    text('parcel-feedback', 'Parcela seleccionada en Climate y Planner.');
  });
  byId('parcel-form').addEventListener('submit', event => {
    event.preventDefault();
    const lat = byId('parcel-lat').valueAsNumber;
    const lon = byId('parcel-lon').valueAsNumber;
    const name = byId('parcel-name').value.trim();
    const bounds = gridEdges(regional);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < bounds.south || lat > bounds.north || lon < bounds.west || lon > bounds.east) {
      text('parcel-feedback', 'Escribe un nombre y selecciona un punto dentro del dominio de Áncash.'); return;
    }
    parcel = { id: 'parcel', name, lat, lon, crop: byId('parcel-crop').value,
      language: byId('parcel-language').value, threshold: byId('parcel-threshold').valueAsNumber };
    saved.set(parcelKey(parcel), parcel);
    savedOptions();
    byId('parcel-list-status').textContent = '';
    let persisted = true;
    try {
      localStorage.setItem(collectionKey, JSON.stringify(Array.from(saved.values())));
      localStorage.setItem(activeKey, JSON.stringify(parcel));
    } catch { persisted = false; }
    setThreshold(parcel.threshold);
    selectPlace(parcel);
    text('parcel-feedback', persisted ? 'Parcela guardada en este navegador.' : 'Parcela disponible durante esta sesión.');
  });

  initPachaIA(() => ({ state, parcel, threshold, coldWindows }));
  new ResizeObserver(() => { if (currentDay.length) frostChart(currentDay, threshold(), state.hour); }).observe(byId('frost-chart'));
  return { refresh, savedParcel: () => parcel };
}
