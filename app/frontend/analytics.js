import { localText, originalText } from './language.js';
import { byLimaDay, clamp, limaDate, limaDay, limaHour, number, regional } from './forecast.js';
import { fitCanvas } from './weather-map.js';

const byId = id => document.getElementById(id);
const set = (id, value) => { byId(id).textContent = value; };
const decimals = value => value == null ? '—' : value.toFixed(3);
const dayMonth = new Intl.DateTimeFormat('es-PE', {day:'numeric', month:'short', timeZone:'America/Lima'});
const units = { T: '°C', RH: 'pp', U: 'm/s', V: 'm/s' };
const mapNames = ['GFS · interpolado', 'Modelo · 3 km', 'WRF de referencia', 'Error · modelo − WRF'];
const ramp = [[42, 61, 111], [59, 130, 177], [119, 195, 178], [224, 197, 133], [237, 118, 83]];
const errorRamp = [[53, 100, 173], [125, 186, 211], [40, 54, 70], [225, 144, 114], [216, 72, 74]];

function rampColor(stops, p) {
  const t = clamp(p, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  return stops[i].map((a, index) => Math.round(a + (stops[i + 1][index] - a) * (t - i)));
}

function renderSpatial(canvas, raw, range, error, row, col) {
  const { context: ctx, width, height } = fitCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#0b1a26'; ctx.fillRect(0, 0, width, height);
  const bitmap = document.createElement('canvas'); bitmap.width = 35; bitmap.height = 70;
  const image = bitmap.getContext('2d');
  const pixels = image.createImageData(35, 70);
  for (let n = 0; n < raw.length; n++) {
    if (raw[n] === null) continue;
    const tint = rampColor(error ? errorRamp : ramp, (raw[n] - range[0]) / (range[1] - range[0]));
    const pixel = (69 - Math.floor(n / 35)) * 35 + n % 35;
    pixels.data.set([...tint, 255], pixel * 4);
  }
  image.putImageData(pixels, 0, 0);
  const displayHeight = Math.min(height - 12, (width - 10) * 2);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bitmap, (width - displayHeight / 2) / 2, (height - displayHeight) / 2, displayHeight / 2, displayHeight);
  const step = displayHeight / 70;
  const px = (width - displayHeight/2)/2 + (col + .5)*step;
  const py = (height - displayHeight)/2 + (69 - row + .5)*step;
  ctx.beginPath(); ctx.arc(px,py,4.5,0,2*Math.PI);
  ctx.strokeStyle='#17272e'; ctx.lineWidth=3; ctx.stroke();
  ctx.strokeStyle='#f8edd2'; ctx.lineWidth=1.4; ctx.stroke();

}

function plot(canvas, sets, labels, type, config = {}) {
  const { context: ctx, width, height } = fitCanvas(canvas);
  ctx.clearRect(0, 0, width, height);
  const numbers = sets.flatMap(series => series.values.map(point => Array.isArray(point) ? point[1] : point)).filter(Number.isFinite);
  if (!numbers.length) return;
  if (!width || !height) return;
  const min = config.sameAxes ? config.xRange[0] : Math.min(...numbers, ...(type === 'bars' ? [0] : []));
  const max = config.sameAxes ? config.xRange[1] : Math.max(...numbers);
  const ySpan = max - min || 1;
  const xSpan = config.xRange ? config.xRange[1] - config.xRange[0] || 1 : 1;
  const first = 45, last = width - 11, bottom = height - 28;
  const y = value => bottom - (bottom - 17) * (value - min) / ySpan;
  const x = value => first + (last - first) * value;
  ctx.font = '11px monospace'; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = min + ySpan * i / 4;
    ctx.strokeStyle = '#d5ded8'; ctx.beginPath(); ctx.moveTo(first, y(v)); ctx.lineTo(last, y(v)); ctx.stroke();
    ctx.fillStyle = '#53615d'; ctx.fillText(v.toFixed(max < 1.5 ? 2 : 1), 1, y(v) + 3);
  }
  labels.forEach(([label, value]) => {
    const caption = localText(String(label));
    ctx.fillText(caption, Math.min(x(value), last - ctx.measureText(caption).width), height - 8);
  });
  if (type === 'scatter' && config.sameAxes) {
    ctx.strokeStyle = '#8a948b'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(first, bottom); ctx.lineTo(last,17); ctx.stroke(); ctx.setLineDash([]);
  }
  if (Number.isFinite(config.cursor)) {
    ctx.strokeStyle = '#938266'; ctx.setLineDash([3,3]); ctx.beginPath();
    ctx.moveTo(x(config.cursor), 17); ctx.lineTo(x(config.cursor), bottom); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const series of sets) {
    ctx.fillStyle = series.color; ctx.strokeStyle = series.color; ctx.lineWidth = 2;
    if (type === 'bars') {
      const band = (last - first) / series.values.length;
      series.values.forEach((v, i) => ctx.fillRect(first + i * band + 2, y(v), Math.max(1, band - 4), bottom - y(v)));
    } else if (type === 'scatter') {
      ctx.globalAlpha = .67;
      series.values.forEach(([a, b]) => { ctx.beginPath(); ctx.arc(x((a - config.xRange[0]) / xSpan), y(b), 2.7, 0, 2 * Math.PI); ctx.fill(); });
      ctx.globalAlpha = 1;
    } else {
      ctx.beginPath();
      let connected = false;
      series.values.forEach((v, i) => {
        if (!Number.isFinite(v)) { connected = false; return; }
        const px = x(config.positions?.[i] ?? i / Math.max(1, series.values.length - 1));
        if (!connected || config.breaks?.[i]) ctx.moveTo(px, y(v)); else ctx.lineTo(px, y(v));
        connected = true;
      });
      ctx.stroke();
    }
  }
}

export function initAnalytics(place) {
  let catalog, current, pending, loaded = false;
  const canvases = mapNames.map((title, index) => {
    const figure = document.createElement('figure');
    const caption = document.createElement('figcaption'); caption.textContent = title;
    const canvas = document.createElement('canvas'); canvas.setAttribute('aria-label', title); canvas.setAttribute('role', 'img');
    const legend = document.createElement('div');
    legend.className = 'map-colors';
    const colors = index === 3 ? errorRamp : ramp;
    legend.style.setProperty('--colors', colors.map(rgb => 'rgb(' + rgb.join(',') + ')').join(','));
    legend.append(document.createElement('span'), document.createElement('span'));
    figure.append(caption, canvas, legend);
    byId('science-maps').append(figure);
    return canvas;
  });
  const filters = ['model', 'fold', 'variable', 'zone', 'elevation'];
  const val = name => byId(`analysis-${name}`).value;
  const run = () => catalog?.[val('fold')]?.models[val('model')];

  function dates() {
    const list = catalog[val('fold')].times;
    const group = byLimaDay(list);
    byId('analysis-date').replaceChildren(...Array.from(group, ([key,value]) => new Option(limaDate(value[0]), key)));
    const preferred = val('fold') === 'junio' ? '2024-06-19' : Array.from(group.keys())[2];
    if (group.has(preferred)) byId('analysis-date').value = preferred;
    hours();
  }

  function hours() {
    const list = catalog[val('fold')].times;
    const selected = val('date');
    const options = list.flatMap((time, index) => limaDay(time) === selected ? [new Option(limaHour(time), index)] : []);
    byId('analysis-time').replaceChildren(...options);
    const morning = options.find(option => option.text === '04:00');
    if (morning) byId('analysis-time').value = morning.value;
  }

  function cards() {
    const selected = run();
    const m = selected.validation;
    const unit = units[val('variable')];
    const delta = m.skill_local - catalog[val('fold')].models.gfs.validation.skill_local;
    const items = [
      ['Skill local', decimals(m.skill_local), (delta > 0 ? '+' : '') + decimals(delta) + ' vs. GFS · bloque'],
      ['RMSE', decimals(current.filtered.rmse), unit + ' · raíz del error cuadrático medio'],
      ['MAE', decimals(current.filtered.mae), unit + ' · error absoluto medio'],
      ['Sesgo', decimals(current.filtered.bias), unit + ' · modelo menos WRF']
    ];
    const properties = [
      ['Modelo', selected.name], ['Horas evaluadas', catalog[val('fold')].times.length], ['Frecuencia', 'Cada 3 horas']];
    const fragment = document.createDocumentFragment();
    for (const [title, value, scope] of items) {
      const item = document.createElement('article'); const label = document.createElement('span'); const data = document.createElement('strong');
      label.textContent = title; data.textContent = value; const note = document.createElement('small'); note.textContent = scope; item.append(label,data,note); fragment.append(item);
    }
    byId('analysis-kpis').replaceChildren(fragment);
    byId('model-properties').replaceChildren(...properties.map(([name, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = name;
      detail.textContent = value;
      row.append(term, detail);
      return row;
    }));
    const models = catalog[val('fold')].models;
    const ordered = Object.entries(models).sort(([,a], [,b]) => b.validation.skill_local - a.validation.skill_local);
    set('matrix-rmse', 'RMSE (' + unit + ') ↓');
    byId('report-models').replaceChildren(...ordered.map(([key, model]) => {
      const row = document.createElement('tr');
      const name = document.createElement('th');
      name.scope = 'row';
      const choose = document.createElement('button');
      choose.type = 'button'; choose.textContent = model.name;
      choose.setAttribute('aria-pressed', String(key === val('model')));
      choose.onclick = () => { if (key !== val('model')) { byId('analysis-model').value = key; update(); } };
      name.append(choose); row.append(name);
      const stats = model.validation;
      const diff = stats.skill_local - models.gfs.validation.skill_local;
      for (const value of [decimals(stats.skill_local), (diff > 0 ? '+' : '') + decimals(diff),
        decimals(stats.rmse[val('variable')]), decimals(stats.thermal_threshold_0C.f1)]) {
        const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
      }
      return row;
    }));
    const heights = m.elevation_edges_m.map(v => Math.round(v).toLocaleString('es-PE'));
    const rmse = m.rmse_by_elevation.map(row => row[val('variable')]);
    byId('report-terciles').replaceChildren(...rmse.map((value,i) => {
      const group = document.createElement('div');
      const label = document.createElement('span'); label.textContent = heights[i] + '–' + heights[i+1] + ' m';
      const amount = document.createElement('strong'); amount.textContent = decimals(value) + ' ' + unit;
      const line = document.createElement('i'); line.style.setProperty('--extent', value / (Math.max(...rmse) || 1) * 100 + '%');
      group.append(label,amount,line);return group;
    }));
    set('terrain-note', 'Mayor RMSE entre ' + heights[rmse.indexOf(Math.max(...rmse))] + ' y ' + heights[rmse.indexOf(Math.max(...rmse))+1] + ' m.');
    const score = m.thermal_threshold_0C;
    set('analysis-extremes', `Bloque completo · Frío bajo 0 °C: F1 ${decimals(score.f1)}. RMSE en viento intenso: ${decimals(m.high_wind_rmse_ms)} m/s.`);
  }

  function render() {
    if (!current || byId('analytics').hidden) return;
    if (byId('report-spatial').hidden) { seriesChart(); return; }
    const visible = current.maps.slice(0, 3).flat().filter(Number.isFinite);
    const errors = current.maps[3].filter(Number.isFinite);
    const a = visible.length ? Math.min(...visible) : 0;
    const b = visible.length ? Math.max(...visible) : 1;
    const limit = errors.length ? Math.max(...errors.map(Math.abs), .01) : 1;
    const ranges = [[a, b > a ? b : a + 1], [-limit, limit]];
    const unit = units[val('variable')];
    const row = clamp(Math.round(byId('report-row').valueAsNumber || 1),1,70)-1;
    const col = clamp(Math.round(byId('report-col').valueAsNumber || 1),1,35)-1;
    const fieldUnit = val('variable') === 'RH' ? '%' : unit;
    const cell = row * 35 + col;
    const reading = current.maps.map((field,i) => ['GFS','Modelo','WRF','Error'][i] + ' ' + (Number.isFinite(field[cell]) ? number(field[cell]) + ' ' + (i === 3 ? unit : fieldUnit) : '—')).join('   ·   ');
    set('cell-reading', Number.isFinite(current.maps[1][cell]) ? reading : 'Celda sin datos para estos filtros.');
    canvases.forEach((canvas, i) => {
      const isError = i === 3;
      const range = ranges[Number(isError)];
      renderSpatial(canvas, current.maps[i], range, isError, row, col);
      const mapUnit = val('variable') === 'RH' && !isError ? '%' : unit;
      const legend = canvas.nextElementSibling;
      legend.hidden = !visible.length;
      legend.firstChild.textContent = number(range[0]) + ' ' + mapUnit;
      legend.lastChild.textContent = number(range[1]) + ' ' + mapUnit;
    });
    set('map-scale', visible.length ? 'GFS, modelo y WRF comparten escala. El error usa una escala centrada en cero.' : 'Los filtros seleccionados no contienen celdas.');
    set('case-note', `${limaDate(current.validAt)} · ${limaHour(current.validAt)} h · Norte arriba`);
    chart();
  }

  function seriesAxis() {
    const times = catalog[val('fold')].times;
    const epoch = times.map(Date.parse);
    const span = epoch.at(-1) - epoch[0] || 1;
    const positions = epoch.map(t => (t - epoch[0]) / span);
    const breaks = epoch.map((t,i) => i > 0 && t - epoch[i-1] > 3 * 3600000);
    const labels = [0, Math.floor(times.length / 2), times.length - 1].map(i => [dayMonth.format(epoch[i]),positions[i]]);
    return { times, epoch, positions, breaks, labels };
  }

  function seriesChart() {
    if (!current) return;
    const { times, epoch, positions, breaks, labels } = seriesAxis();
    const slider = byId('series-index');
    slider.max = times.length - 1;
    const ix = slider.valueAsNumber;
    const unit = val('variable') === 'RH' ? '%' : units[val('variable')];
    set('series-context', place().name + ' · ' + originalText(byId('analysis-variable').selectedOptions[0]) + ' (' + unit + ') · bloque completo');
    plot(byId('report-series'), [{values:current.series[0],color:'#507591'}, {values:current.series[1],color:'#b35f34'}], labels, 'line', {positions,breaks,cursor:positions[ix]});
    const reading = dayMonth.format(epoch[ix]) + ' · ' + limaHour(times[ix]) + ' h   |   WRF ' + number(current.series[0][ix]) + ' ' + unit + '   ·   Modelo ' + number(current.series[1][ix]) + ' ' + unit;
    set('series-reading', reading); slider.setAttribute('aria-valuetext', reading);
  }

  function chart() {
    const canvas = byId('analysis-chart');
    if (!current) return;
    const m = run().validation;
    const mode = byId('analysis-chart-mode').value;
    const blue = '#507591'; const mint = '#ae5e34';
    let sets, labels, type, title, note, config;
    if (mode === 'histogram') {
      sets = [{ values: current.histogram.counts, color: blue }];
      const e = current.histogram.edges;
      labels = e.length ? [[number(e[0]), 0], [number(e.at(-1)), 1]] : [];
      type = 'bars'; title = 'Distribución del error'; note = 'Frecuencia de celdas · eje X en ' + units[val('variable')] + ' · hora y zona seleccionadas.';
    } else if (mode === 'scatter') {
      sets = [{ values: current.scatter, color: blue }];
      const x = current.scatter.flat();
      config = { xRange: x.length ? [Math.min(...x), Math.max(...x)] : [0,1], sameAxes:true };
      labels = [[number(config.xRange[0]),0], ['WRF',.47],[number(config.xRange[1]),1]];
      const unit = val('variable') === 'RH' ? '%' : units[val('variable')];
      type = 'scatter'; title = 'Modelo frente a WRF'; note = 'WRF en X y modelo en Y (' + unit + '). Cada punto es una celda. La diagonal indica igualdad.';
    } else if (mode === 'elevation') {
      sets = [{values: m.rmse_by_elevation.map(row => row[val('variable')]), color: mint}];
      labels = [['Baja',.10],['Media',.44],['Alta',.78]];
      type = 'bars'; title = 'RMSE por elevación'; note = 'Resumen de todo el bloque y dominio, dividido por terciles del relieve.';
    } else {
      sets = [{values: current.series[0], color: blue}, {values: current.series[1], color: mint}];
      config = seriesAxis();
      labels = config.labels;
      type = 'line'; title = `Serie de validación · ${place().name}`; note = 'WRF en azul y modelo en cobre. Horas evaluadas en el bloque.';
    }
    set('analysis-chart-title', title); set('analysis-chart-note',note); canvas.setAttribute('aria-label', `${title}. ${note}`);
    plot(canvas, sets, labels, type, config);
  }

  async function update() {
    if (!catalog) return;
    byId('report-results').setAttribute('aria-busy','true');
    byId('report-export').disabled = true; byId('report-retry').hidden = true;
    pending?.abort(); pending = new AbortController();
    const controller = pending;
    current = null;
    set('analytics-status', 'Cargando la hora de validación…');
    const coords = place();
    const params = new URLSearchParams([...filters.map(key => [key,val(key)]), ['index', val('time')],
      ['row', clamp(Math.round((coords.lat-regional.south)/(regional.north-regional.south)*69),0,69)],
      ['col', clamp(Math.round((coords.lon-regional.west)/(regional.east-regional.west)*34),0,34)]]);
    try {
      const response = await fetch(`/api/analytics/case?${params}`, { signal: controller.signal });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (controller.signal.aborted) return;
      current = result;
      set('analytics-status', `${current.filtered.count.toLocaleString('es-PE')} pares evaluados para RMSE, MAE y sesgo. Skill corresponde al bloque completo.`);
      byId('report-results').hidden = false;
      byId('series-index').max = catalog[val('fold')].times.length - 1;
      byId('series-index').value = val('time');
      cards(); render();
      byId('report-results').setAttribute('aria-busy','false'); byId('report-export').disabled = false;
    } catch (error) {
      if (error.name === 'AbortError') return;
      current = null;
      byId('report-results').setAttribute('aria-busy','false');
      byId('report-results').hidden = true; byId('report-retry').hidden = false;
      set('analytics-status','No se pudieron leer las predicciones históricas de esta corrida.');
    }
  }

  for (const key of [...filters, 'date', 'time']) byId(`analysis-${key}`).addEventListener('change', () => {
    if (!catalog) return;
    if (key === 'fold') dates();
    if (key === 'date') hours();
    update();
  });
  byId('analysis-chart-mode').addEventListener('change', chart);
  for (const canvas of canvases) {
    canvas.addEventListener('click', event => {
      const box = canvas.getBoundingClientRect();
      const height = Math.min(box.height - 12,(box.width - 10)*2);
      const x = (event.clientX-box.left-(box.width-height/2)/2)/(height/70);
      const y = (event.clientY-box.top-(box.height-height)/2)/(height/70);
      if (x < 0 || x >= 35 || y < 0 || y >= 70) return;
      byId('report-col').value = Math.floor(x)+1;
      byId('report-row').value = 70-Math.floor(y);
      render();
    });
  }
  for (const id of ['report-row','report-col']) byId(id).onchange = event => {
    const input = event.target;
    input.value = clamp(Math.round(input.valueAsNumber || 1),1,Number(input.max));
    render();
  };
  byId('series-index').addEventListener('input', seriesChart);
  for (const button of document.querySelectorAll('[data-report]')) {
    button.addEventListener('click', () => {
      for (const other of document.querySelectorAll('[data-report]')) {
        other.setAttribute('aria-pressed', String(other === button));
        byId('report-' + other.dataset.report).hidden = other !== button;
      }
      render();
    });
  }
  document.addEventListener('pacha:language', render);
  const observerSize = new ResizeObserver(render);
  observerSize.observe(byId('science-maps'));
  observerSize.observe(byId('report-series'));

  byId('report-export').addEventListener('click', () => {
    if (!current) return;
    const stats = current.filtered;
    const rows = [['experimento','bloque','variable','zona','elevacion','unidad_error','pares','rmse','mae','sesgo','skill_bloque_completo'],
      [...filters.map(val),units[val('variable')],stats.count,stats.rmse,stats.mae,stats.bias,run().validation.skill_local]];
    const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(row => row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'pacha-validacion-' + filters.map(val).join('-') + '.csv'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  byId('report-retry').onclick = () => catalog ? update() : load();

  async function load() {
    if (loaded) return;
    byId('report-retry').hidden = true; set('analytics-status','Cargando experimentos…');
    try {
      const response = await fetch('/api/analytics/catalog');
      if (!response.ok) throw new Error();
      catalog = await response.json(); loaded = true; dates(); await update();
    } catch { byId('report-retry').hidden = false; set('analytics-status','Inicia el servidor del proyecto con los artefactos de validación para consultar Analytics.'); }
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) { observer.disconnect(); load(); }
  }, { rootMargin: '250px' });
  observer.observe(byId('analytics'));
  return { updateLocation: () => { if (loaded) update(); } };
}
