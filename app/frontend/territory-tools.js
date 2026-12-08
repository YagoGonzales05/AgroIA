import {initTrails} from './trail-explorer.js';
import { sample, regional, limaHour, limaDate, limaDay, number } from './forecast.js';
import { districts } from './district-cells.js';

const id = key => document.getElementById(key);
const hour = 3600000;
const stamp = t => limaDate(t) + ' · ' + limaHour(t);
const degrees = t => number(t) + ' °C';
const speed = w => number(w) + ' m/s';

function table(target, headings, rows) {
  const el = document.createElement('table');
  const head = el.createTHead().insertRow();
  for (const label of headings) {
    const th = document.createElement('th');
    th.scope = 'col'; th.textContent = label; head.append(th);
  }
  const body = el.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  target.replaceChildren(el);
}

function csvDownload(rows) {
  const csv = rows.map(row => row.map(v => '"' + String(v).replaceAll('"','""') + '"').join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download='agropacha-exposicion-distrital.csv'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function initDistrictMap() {
  const canvas = id('district-sketch');
  const tip = id('district-tip');
  const ctx = canvas.getContext('2d');
  const { rows, cols } = regional;
  const size = canvas.width / cols;
  const owners = Array(rows * cols);
  for (const [code, , cells] of districts) {
    for (const i of cells) owners[i] = code;
  }
  const borders = new Path2D();
  owners.forEach((code, i) => {
    const col = i % cols;
    const x = col * size;
    const y = (rows - 1 - Math.floor(i / cols)) * size;
    if (col === 0 || owners[i - 1] !== code) {
      borders.moveTo(x, y); borders.lineTo(x, y + size);
    }
    if (owners[i + cols] !== code) {
      borders.moveTo(x, y); borders.lineTo(x + size, y);
    }
  });
  let byCode = new Map();
  let pointer;
  function showTip() {
    const rect = canvas.getBoundingClientRect();
    const x = pointer ? pointer.x - rect.left : -1;
    const y = pointer ? pointer.y - rect.top : -1;
    const onMap = x >= 0 && y >= 0 && x < rect.width && y < rect.height;
    const col = Math.floor(x / rect.width * cols);
    const row = rows - 1 - Math.floor(y / rect.height * rows);
    const district = onMap && byCode.get(owners[row * cols + col]);
    tip.hidden = !district;
    if (!district) return;
    tip.textContent = district.name + ' · ' + district.percentage;
    tip.style.left = Math.max(0, Math.min(x + 10, rect.width - tip.offsetWidth)) + 'px';
    tip.style.top = (y > tip.offsetHeight + 10 ? y - tip.offsetHeight - 8 : y + 10) + 'px';
  }
  function point(event) {
    pointer = { x:event.clientX, y:event.clientY };
    showTip();
  }
  function dismiss() { pointer = null; tip.hidden = true; }
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerdown', point);
  canvas.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') dismiss(); });
  document.addEventListener('pointerdown', event => { if (event.target !== canvas) dismiss(); });
  window.addEventListener('scroll', dismiss, {passive:true});
  return ranked => {
    byCode = new Map(ranked.map(d => [d.code, d]));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const [code, , cells] of districts) {
      const { peak } = byCode.get(code);
      ctx.fillStyle = peak < 0 ? '#888' : 'hsl(205,42%,' + (89 - 60 * peak) + '%)';
      for (const i of cells) ctx.fillRect(i % cols * size, (rows - 1 - Math.floor(i / cols)) * size, size, size);
    }
    ctx.strokeStyle = '#526c7a7a';
    ctx.stroke(borders);
    if (pointer) showTip();
  };
}

export function initTerritoryTools(state,saved,coldWindows,openParcelForecast) {
  let previousForecast, report=[];
  const visitSelect = id('visit-site');
  const attractions = Array.from(visitSelect.options, option => ({
    name: option.text, lat: Number(option.dataset.lat), lon: Number(option.dataset.lon)
  }));
  let visitCommunity;
  const mountain = initTrails(state, table);
  const drawDistrictMap = initDistrictMap();
  for (const button of document.querySelectorAll('[data-territory]')) {
    button.onclick = () => {
      const article = id(button.dataset.territory);
      article.tabIndex = -1;
      article.focus({preventScroll:true});
      article.scrollIntoView({block:'start'});
    };
  }
  function frost(frames) {
    const alerts=[];
    for (const parcel of saved.values()) {
      const entries=frames.map(f=>({date:f.validAt,reading:sample(f.regional,parcel)}));
      const limit=Number.isFinite(parcel.threshold)?parcel.threshold:0;
      const event=coldWindows(entries,limit)[0];
      const observed=entries.filter(e=>e.reading);
      const readings=event?observed.filter(e=>e.date>=event.start && e.date<=event.end):observed;
      const minimum=readings.length?Math.min(...readings.map(e=>e.reading.temperature)):null;
      alerts.push({parcel,event,limit,minimum});
    }
    alerts.sort((a,b) => Number(Boolean(b.event)) - Number(Boolean(a.event))
      || (a.event?.start ?? '').localeCompare(b.event?.start ?? '')
      || a.parcel.name.localeCompare(b.parcel.name, 'es'));
    id('parcel-alert-status').textContent = alerts.length
      ? 'Pronóstico del ' + stamp(frames[0].validAt) + ' al ' + stamp(frames.at(-1).validAt) + ' (hora de Lima).'
      : 'Guarda tu primera parcela para consultar su alerta de frío.';
    id('parcel-alert-result').replaceChildren(...alerts.map(({parcel,event,limit,minimum}) => {
      const item = document.createElement('li');
      const info = document.createElement('div');
      const name = document.createElement('strong');
      const status = document.createElement('span');
      const details = document.createElement('p');
      const action = document.createElement('button');
      name.textContent = parcel.name;
      name.translate = false;
      status.textContent = event ? 'Alerta de frío' : minimum === null ? 'Sin datos' : 'Sin alerta de frío';
      item.classList.toggle('has-alert', Boolean(event));
      const facts = [];
      if (event) facts.push('Inicio ' + stamp(event.start), 'Duración ' + event.hours + ' h');
      if (minimum !== null) facts.push('Mínima ' + degrees(minimum));
      facts.push('Umbral ' + degrees(limit));
      details.textContent = facts.join(' · ');
      info.append(name, status, details);
      action.type = 'button';
      action.className = 'quiet-button';
      action.textContent = 'Ver pronóstico por hora';
      action.setAttribute('aria-label', action.textContent + ' de ' + parcel.name);
      action.onclick = () => openParcelForecast(parcel, event?.start ?? frames[0].validAt);
      item.append(info, action);
      return item;
    }));
  }
  function visits() {
    const day=limaDay(state.forecast.frames[state.hour].validAt);
    if (visitCommunity !== state.place) {
      const place = state.place;
      const lonScale = Math.cos(place.lat * Math.PI / 180);
      const distance = site => Math.hypot(site.lat - place.lat, (site.lon - place.lon) * lonScale);
      visitSelect.value = attractions.reduce((a, b) => distance(a) <= distance(b) ? a : b).name;
      visitCommunity = place;
    }
    const site = attractions[visitSelect.selectedIndex];
    const count=Number(id('visit-length').value);
    const series=state.forecast.frames.filter(f=>limaDay(f.validAt)===day);
    const windows=[];
    for(let i=0;i+count<=series.length;i++) {
      const block=series.slice(i,i+count), start=Date.parse(block[0].validAt);
      const local=new Date(start-5*hour).getUTCHours();
      if(local<7 || local+count>17 || Date.parse(block.at(-1).validAt)-start!==(count-1)*hour) continue;
      const readings=block.map(f=>sample(f.regional,site));
      if(readings.some(r=>!Number.isFinite(r?.temperature) || !Number.isFinite(r.wind))) continue;
      windows.push({start,end:start+count*hour,min:Math.min(...readings.map(r=>r.temperature)),max:Math.max(...readings.map(r=>r.wind))});
    }
    windows.sort((a,b)=>a.max-b.max || b.min-a.min || a.start-b.start);
    const label = site.name + ' · ' + limaDate(series[0].validAt);
    if (!windows.length) {
      id('visits-status').textContent = label + ' · Faltan horas de pronóstico para una visita de ' + count + ' h entre las 07 y las 17 h. Elige otro día en el calendario.';
      id('visits-result').replaceChildren();
      return;
    }
    id('visits-status').textContent = label + ' · menor viento máximo; en caso de empate, mayor temperatura mínima.';
    table(id('visits-result'),['Franja (Lima)','Viento máximo','Temperatura mínima'],windows.slice(0,3).map(w=>[limaHour(w.start)+' – '+limaHour(w.end),speed(w.max),degrees(w.min)]));
  }
  function municipal(frames) {
    const until=Date.parse(frames[0].validAt)+Number(id('district-range').value)*hour;
    const period=frames.filter(f=>Date.parse(f.validAt)<until);
    const ranked=districts.map(([code,name,cells])=>{
      let peak=-1, peakTime='', minimum=Infinity, validAtPeak=0;
      for (const f of period) {
        let cold=0, valid=0;
        for (const i of cells) {
          const t=f.regional.temperatureC[i];
          if(!Number.isFinite(t)) continue;
          minimum=Math.min(minimum,t);valid++;if(t<0)cold++;
        }
        if(valid && cold/valid>peak){peak=cold/valid;peakTime=f.validAt;validAtPeak=valid;}
      }
      const percentage = peak < 0 ? 'Sin datos' : number(peak * 100) + ' %';
      return {code,name,minimum,peak,peakTime,cells:cells.length,validAtPeak,percentage};
    }).sort((a,b)=>b.peak-a.peak || a.minimum-b.minimum);
    drawDistrictMap(ranked);
    const headings=['Ubigeo','Distrito','Celdas válidas / cubiertas','Pico bajo cero','Hora del pico','Mínima'];
    const rows=ranked.map(d=>[d.code,d.name,d.validAtPeak+' / '+d.cells,d.percentage,
      d.peak < 0 ? 'Sin datos' : d.peak === 0 ? 'Sin horas bajo cero' : stamp(d.peakTime),
      Number.isFinite(d.minimum)?degrees(d.minimum):'—']);
    table(id('municipal-result'),headings,rows);
    const fc=state.forecast;
    report=[['ubigeo','distrito','celdas_validas_pico','celdas_cubiertas','pico_pct','hora_pico_utc','min_c','desde_utc','ultima_hora_utc','modelo','descarga_utc'],...ranked.map(d=>[d.code,d.name,d.validAtPeak,d.cells,d.peak<0?'':(100*d.peak).toFixed(2),d.peak>0?d.peakTime:'',Number.isFinite(d.minimum)?d.minimum:'',period[0].validAt,period.at(-1).validAt,fc.modelVersion||'Simulación',fc.generatedAt||''])];
    id('municipal-status').textContent=stamp(period[0].validAt)+' – '+stamp(period.at(-1).validAt)+' · '+period.length+' lecturas horarias · límites INEI 2007.';
    id('district-export').disabled=false;
  }
  function render(){
    const fc=state.forecast;
    if(!fc) return;
    if(fc!==previousForecast){
      for (const label of document.querySelectorAll('[data-model-source]')) {
        label.hidden = fc.source !== 'demo';
        label.textContent = label.hidden ? '' : 'Datos simulados';
      }
      previousForecast=fc;
    }
    const frames=fc.frames.slice(state.hour);
    switch(document.body.dataset.view){
      case 'heladas': frost(frames); break;
      case 'explorador': mountain(); break;
      case 'cooperativa': municipal(frames); break;
      case 'planner': visits(); break;
    }
  }
  for(const key of ['visit-site','visit-length','district-range']) id(key).onchange=render;
  id('district-export').disabled=true;
  id('district-export').onclick=()=>csvDownload(report);
  document.addEventListener('pacha:view',render);
  return render;
}
