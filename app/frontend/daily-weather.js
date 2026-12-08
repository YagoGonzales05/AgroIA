import { limaDay, limaHour, number } from './forecast.js';

const directions = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const byId = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';
const rainCloud = '<path class="wx-cloud" d="M17 40a9 9 0 0 1-1-18 13 13 0 0 1 24-3 10.5 10.5 0 1 1 4 21Z"/>';
const sun = '<g class="wx-sun"><circle cx="32" cy="31" r="11"/><path d="M32 8v5m0 36v5M9 31h5m36 0h5M16 15l4 4m24 24 4 4m0-32-4 4M20 43l-4 4"/></g>';
const paths = {
  sun,
  moon: '<path class="wx-moon" d="M43 46A21 21 0 0 1 28 9a18 18 0 1 0 23 26 21 21 0 0 1-8 11Z"/>',
  cloud: rainCloud,
  rain: rainCloud + '<path class="wx-rain" d="m20 46-2 5m12-6-3 8m12-8-2 5"/>',
  frost: '<g class="wx-ice"><path d="M32 7v50M10 19l44 26M10 45l44-26M26 12l6 6 6-6m-12 40 6-6 6 6M11 27l8-3-1-8m35 21-8 3 1 8M11 37l8 3-1 8m35-21-8-3 1-8"/></g>',
  wind: '<path class="wx-wind" d="M8 24h28a7 7 0 1 0-7-7M4 33h45a6 6 0 1 0-5-10M13 42h22a7 7 0 1 1-7 7"/>',
  humid: '<path class="wx-drop" d="M32 7C24 20 14 30 14 39a18 18 0 0 0 36 0C50 30 40 20 32 7Z"/><path class="wx-wind" d="M22 38a10 10 0 0 0 5 9"/>',
  thermal: '<path class="wx-thermal" d="M25 36V13a7 7 0 0 1 14 0v23a13 13 0 1 1-14 0Z"/><path class="wx-temp-line" d="M32 22v24"/><circle cx="32" cy="46" r="4" class="wx-temp-line"/>',
  empty: '<path class="wx-wind" d="M20 32h24"/>'
};

function svg(tag, attrs = {}) {
  const el = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function weatherIcon(kind) {
  const icon = svg('svg', { viewBox: '0 0 64 64', class: 'weather-symbol', 'aria-hidden': 'true' });
  icon.innerHTML = paths[kind] || paths.empty;
  return icon;
}

// This illustrative cycle exists only in the demo; its date is the first demo frame.
function demoSky(iso) {
  const day = Math.floor((Date.parse(limaDay(iso)) - Date.UTC(2026,10,27)) / 86400000);
  const hour = Number(limaHour(iso).slice(0,2));
  const cloud = [15, 81, 94, 24, 63, 91, 18][(day % 7 + 7) % 7];
  return { cloud, rain: cloud > 90 && hour >= 11 && hour <= 18 ? 0.6 + (hour % 3) * 0.3 : 0 };
}

export function conditionFor(point, iso, source) {
  if (!point) return { kind: 'empty', label: 'Sin datos' };
  const { cloud, rain } = source === 'demo' ? demoSky(iso) : { cloud: point.cloudCoverPct, rain: point.precipitationMmH };
  if (Number.isFinite(rain) && rain > 0) return { kind: 'rain', label: 'Lluvia', rain };
  if (Number.isFinite(cloud)) {
    if (cloud > 40) return { kind: 'cloud', label: cloud >= 75 ? 'Nublado' : 'Con nubes' };
    const hour = Number(limaHour(iso).slice(0,2));
    return { kind: hour >= 6 && hour < 18 ? 'sun' : 'moon', label: 'Despejado' };
  }
  if (point.temperature <= 0) return { kind: 'frost', label: 'Frío intenso' };
  if (point.wind >= 5) return { kind: 'wind', label: 'Con viento' };
  if (point.humidity >= 85) return { kind: 'humid', label: 'Aire húmedo' };
  return { kind: 'thermal', label: point.temperature < 12 ? 'Fresco' : 'Templado' };
}

export function describeHour(container, point, iso, source) {
  const condition = conditionFor(point, iso, source);
  const label = document.createElement('span');
  label.textContent = condition.label;
  container.replaceChildren(weatherIcon(condition.kind), label);
}

const weekday = new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',weekday:'short'});
const shortDate = new Intl.DateTimeFormat('es-PE',{timeZone:'America/Lima',day:'numeric',month:'short'});

export function createDayCard(entries, selected, source, threshold, select) {
  const points = entries.filter(entry => entry.reading);
  const temps = points.map(entry => entry.reading.temperature);
  const hourDistance = entry => Math.abs(Number(limaHour(entry.date).slice(0,2)) - 12);
  const midday = points.reduce((best, entry) => hourDistance(best) <= hourDistance(entry) ? best : entry, points[0] || entries[0]);
  const condition = conditionFor(midday.reading, midday.date, source);
  const date = new Date(entries[0].date);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'forecast-day-card';
  button.setAttribute('aria-pressed',String(selected));
  const weekdayLabel = document.createElement('b');
  weekdayLabel.textContent = weekday.format(date).replace('.', '');
  const dateLabel = document.createElement('span');
  dateLabel.textContent = shortDate.format(date);
  const sky = document.createElement('span');
  sky.className = 'day-condition';
  sky.textContent = condition.label;
  const temperatures = document.createElement('strong');
  temperatures.textContent = temps.length ? Math.round(Math.max(...temps)) + '° / ' + Math.round(Math.min(...temps)) + '°' : '—';
  const label = document.createElement('small');
  label.textContent = 'máx. / mín.';
  button.append(weekdayLabel, dateLabel, weatherIcon(condition.kind), sky, temperatures, label);
  const note = 'Condición a las ' + limaHour(midday.date) + '. ' + temps.filter(t => t < threshold).length + ' lecturas bajo ' + threshold + ' °C.';
  button.title = note;
  button.setAttribute('aria-label', [weekdayLabel.textContent, dateLabel.textContent, condition.label, temperatures.textContent, note].join(', '));
  button.addEventListener('click', () => select(midday.index));
  return button;
}

function textSvg(root, x, y, label, attrs = {}) {
  const el = svg('text', { x, y, ...attrs });
  el.textContent = label;
  root.append(el);
}

export function windDistribution(entries) {
  const bins = directions.map(() => [0,0,0]);
  let count = 0, calm = 0;
  for (const {reading} of entries) {
    if (!reading || !Number.isFinite(reading.wind)) continue;
    const i = directions.indexOf(reading.direction);
    count++;
    if (i < 0) calm++;
    else bins[i][reading.wind < 3 ? 0 : reading.wind < 6 ? 1 : 2]++;
  }
  return { bins, count, calm };
}

function plotRose(entries) {
  const { bins, count, calm } = windDistribution(entries);
  const totals = bins.map(group => group.reduce((sum,n) => sum+n,0));
  const maximum = Math.max(...totals);
  const size = 200, radius = 66, c = size / 2;
  const cap = Math.max(25,Math.ceil((maximum * 100 / (count || 1)) / 25) * 25);
  const root = svg('svg', {viewBox:'0 0 200 200',role:'img','aria-label':'Rosa de viento. Frecuencia por dirección de procedencia y velocidad.'});
  const point = (angle,r) => [c+Math.sin(angle)*r,c-Math.cos(angle)*r];
  for (const frac of [.25,.5,.75,1]) {
    root.append(svg('circle',{cx:c,cy:c,r:radius*frac,class:'rose-ring'}));
  }
  const colors = ['#8abca0','#47956b','#daba4d'];
  directions.forEach((dir,i) => {
    const angle = i*Math.PI/4;
    const [tx,ty] = point(angle,radius+16);
    const [x,y] = point(angle,radius);
    root.append(svg('line',{x1:c,y1:c,x2:x,y2:y,class:'rose-axis'}));
    textSvg(root,tx,ty+3.5,dir,{'text-anchor':'middle'});
    let inside = 0;
    bins[i].forEach((n,j) => {
      if (!n) return;
      const outside = inside + radius * n / count * 100 / cap;
      const poly = [point(angle-.19,inside),point(angle-.19,outside),point(angle+.19,outside),point(angle+.19,inside)];
      const bar = svg('polygon',{points:poly.map(v=>v.join(',')).join(' '),fill:colors[j]});
      const title = svg('title'); title.textContent = dir + ' · ' + n + (n === 1 ? ' lectura' : ' lecturas'); bar.append(title); root.append(bar);
      inside = outside;
    });
  });
  byId('planner-rose').replaceChildren(root);
  const dominant = directions.filter((_,i) => totals[i] === maximum);
  byId('planner-wind-summary').textContent = !count ? 'Sin lecturas de viento.' : maximum ? 'Predominio ' + dominant.join(' / ') + ' · ' + Math.round(maximum*100/count) + ' % por dirección.' : 'Calma en todas las lecturas.';
  byId('planner-wind-scale').textContent = 'Anillo exterior ' + cap + ' % · ' + count + ' lecturas' + (calm ? ' · ' + calm + ' en calma.' : '.');
}

function drawHourly(entries, current) {
  const root = svg('svg',{viewBox:'0 0 520 115',preserveAspectRatio:'none',role:'img','aria-label':'Temperatura por hora en grados Celsius'});
  const values = entries.flatMap(e=>e.reading?[e.reading.temperature]:[]);
  if (!values.length) { byId('planner-curve').replaceChildren(); return; }
  const lo = Math.floor(Math.min(...values)), hi = Math.max(lo+1,Math.ceil(Math.max(...values)));
  const x = e => 31 + (entries.length > 1 ? (Date.parse(e.date)-Date.parse(entries[0].date))/(Date.parse(entries.at(-1).date)-Date.parse(entries[0].date)) : .5)*466;
  const y = value => 12 + (hi-value)/(hi-lo)*63;
  for (const level of [lo,hi]) {
    root.append(svg('line',{x1:31,y1:y(level),x2:506,y2:y(level),class:'temp-rule'}));
    textSvg(root,0,y(level)+4,level+'°');
  }
  let path='', joined=false;
  for (const entry of entries) {
    if (!entry.reading) { joined=false; continue; }
    path += (joined?'L':'M') + x(entry)+' '+y(entry.reading.temperature)+' ';
    joined=true;
  }
  root.append(svg('path',{d:path,class:'temp-line'}));
  const active = entries.find(e=>e.index===current);
  if (active?.reading) root.append(svg('circle',{cx:x(active),cy:y(active.reading.temperature),r:4.5,class:'temp-point'}));
  const ticks = [...new Set([0,Math.floor((entries.length-1)/2),entries.length-1])];
  for (const idx of ticks) textSvg(root,x(entries[idx]),104,limaHour(entries[idx].date),{'text-anchor':'middle'});
  byId('planner-curve').replaceChildren(root);
}

export function initDayDetails(jumpHour) {
  const hour = byId('planner-clock');
  hour.addEventListener('input',() => jumpHour(Number(hour.value)));
  let previousFirst;
  return function update(entries, current, source) {
    const active = entries.find(entry => entry.index === current);
    if (!active) return;
    if (previousFirst !== entries[0]) {
      plotRose(entries);
      previousFirst = entries[0];
    }
    hour.min = entries[0].index; hour.max = entries.at(-1).index; hour.value = current;
    hour.setAttribute('aria-valuetext', limaHour(active.date) + ' h de Lima');
    hour.disabled = entries.length < 2;
    byId('planner-clock-time').textContent = limaHour(active.date) + ' h';
    describeHour(byId('planner-symbol'),active.reading,active.date,source);
    byId('planner-selected-temp').textContent = active.reading ? number(active.reading.temperature) + ' °C' : '—';
    byId('planner-selected-wind').textContent = active.reading ? number(active.reading.wind) + ' m/s' : '—';
    byId('planner-selected-rh').textContent = active.reading ? Math.round(active.reading.humidity) + ' %' : '—';
    drawHourly(entries,current);
  };
}
