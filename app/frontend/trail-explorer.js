import {trails} from './andes-routes.js';
import {regional, gridEdges, sample, limaDay, limaDate, limaHour, number} from './forecast.js';
const id = key => document.getElementById(key);
const hour = 3600000;
function routeStops(points) {
  const distances = [0];
  for (let i=1; i<points.length; i++) {
    const [lat,lon] = points[i], [a,b] = points[i-1];
    distances.push(distances[i-1] + 111.2 * Math.hypot(lat-a,(lon-b)*Math.cos((lat+a)*Math.PI/360)));
  }
  const total = distances.at(-1);
  if (!total) throw new Error('La ruta necesita dos ubicaciones distintas.');
  let i=1;
  return Array.from({length:9}, (_,n) => {
    const km = n*total/8;
    while (i<points.length-1 && distances[i]<km) i++;
    const f = (km-distances[i-1])/(distances[i]-distances[i-1] || 1);
    return {km, lat:points[i-1][0]+f*(points[i][0]-points[i-1][0]),
      lon:points[i-1][1]+f*(points[i][1]-points[i-1][1])};
  });
}


// Regional relief is registered to the forecast grid with north at the top.
const edges = gridEdges(regional);
const regionalTerrain = {terrain:'assets/relieve.webp', bounds:[edges.west, edges.north, edges.east, edges.south]};
const normalized = text => text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
const summary = reading => reading ? number(reading.temperature)+' °C · '+number(reading.wind)+' m/s '+reading.direction : 'Sin cobertura';

export function initTrails(state, table) {
  const options = [...trails];
  const day = id('route-day'), a = id('route-start'), b = id('route-alt'), duration = id('route-duration');
  const canvas = id('route-sketch'), pins = id('trail-pins');
  let trail = trails[0], stops = routeStops(trail.points), active = 0, overview = false;
  let forecast, byTime = new Map(), days = new Map(), request = 0;
  const images = new Map();
  const overviewBtn = document.createElement('button');
  overviewBtn.type='button'; overviewBtn.className='trail-overview'; id('trail-map').append(overviewBtn);
  overviewBtn.onclick=()=>{overview=!overview;drawMap();};
  for(let h=1;h<=16;h++) duration.add(new Option(h+' h',h));
  duration.value=trail.hours;

  function choose(item) {
    trail=item; stops=routeStops(item.points); active=0; overview=false;
    duration.value=item.hours; id('trail-search').value='';
    list(); drawMap(); report();
  }
  function list(){
    const q=normalized(id('trail-search').value.trim());
    const shown=options.filter(t=>normalized(t.name+' '+t.origin).includes(q));
    const box=id('trail-options');box.replaceChildren();
    for(const item of shown){
      const button=document.createElement('button');button.type='button';
      button.textContent=item.name;button.setAttribute('aria-pressed',String(trail===item));
      button.onclick=()=>choose(item);box.append(button);
    }
    if(!shown.length) box.textContent='Ningún sendero coincide.';
  }
  function title(i){
    if(i===0) return trail.origin;
    if(i===8) return trail.name;
    return 'Punto '+(i+1);
  }
  function drawMap(){
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(!width || !height) return;
    const dpr=Math.min(2,devicePixelRatio);
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
    const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
    const coords=overview?options.map(t=>t.points[0]):trail.points;
    let west=Infinity,east=-Infinity,north=-Infinity,south=Infinity;
    for(const [lat,lon] of coords){
      west=Math.min(west,lon);east=Math.max(east,lon);
      north=Math.max(north,lat);south=Math.min(south,lat);
    }
    const cos=Math.max(.01,Math.cos((north+south)*Math.PI/360));
    const scale=Math.min((width-90)/Math.max(.002,(east-west)*cos),(height-84)/Math.max(.002,north-south));
    const xy=(lat,lon)=>[width/2+(lon-(west+east)/2)*cos*scale,height/2+((north+south)/2-lat)*scale];
    const terrain=!overview && trail.terrain?trail:regionalTerrain;
    let img=images.get(terrain.terrain);
    if(!img){img=new Image();images.set(terrain.terrain,img);img.onload=drawMap;img.src=terrain.terrain;}
    const [w,n,e,s]=terrain.bounds;
    const [left,top]=xy(n,w),[right,bottom]=xy(s,e);
    ctx.fillStyle='#d9e2d7';ctx.fillRect(0,0,width,height);
    if(img.complete && img.naturalWidth)ctx.drawImage(img,left,top,right-left,bottom-top);
    pins.replaceChildren();
    function pin(x,y,label,fn,selected,compact){
      const btn=document.createElement('button');btn.type='button';btn.className='trail-pin';
      btn.textContent=compact||label;btn.title=label;btn.setAttribute('aria-label',label);
      btn.setAttribute('aria-pressed',String(selected));
      btn.style.left=x+'px';btn.style.top=y+'px';btn.onclick=fn;pins.append(btn);
    }
    overviewBtn.textContent=overview?'Volver al recorrido':'Ver senderos';
    if(overview){
      for(const item of options)pin(...xy(...item.points[0]),item.name,()=>choose(item),false);
      return;
    }
    ctx.beginPath();trail.points.forEach(([lat,lon],i)=>i?ctx.lineTo(...xy(lat,lon)):ctx.moveTo(...xy(lat,lon)));
    ctx.lineJoin='round';ctx.strokeStyle='#fafaf2';ctx.lineWidth=6;ctx.stroke();
    ctx.strokeStyle='#174c43';ctx.lineWidth=3;ctx.stroke();
    stops.forEach((p,i)=>pin(...xy(p.lat,p.lon),title(i),()=>{
      active=i;for(const [j,btn] of Array.from(pins.children).entries())btn.setAttribute('aria-pressed',String(j===i));report();
    },active===i,String(i+1)));
  }
  function hours(){
    const frames=days.get(day.value)||[];
    for(const [control,preferred] of [[a,'07:00'],[b,'09:00']]){
      control.replaceChildren(...frames.map(f=>new Option(limaHour(f.validAt),f.validAt)));
      const index=frames.findIndex(f=>limaHour(f.validAt)===preferred);
      if(frames.length)control.selectedIndex=index>=0?index:(control===a?0:Math.min(2,frames.length-1));
    }
    report();
  }
  function report(){
    id('trail-title').textContent=trail.origin+' → '+trail.name;
    id('trail-meta').textContent=number(stops.at(-1).km)+' km de ida · Toca un punto del mapa para comparar sus condiciones.';
    if(!a.value || !b.value)return;
    function pass(start,p,i){
      const t=Date.parse(start)+Math.round(i*Number(duration.value)/8)*hour;
      const f=byTime.get(t);
      return {time:t,r:f && sample(f.regional,p)};
    }
    const data=stops.map((p,i)=>[pass(a.value,p,i),pass(b.value,p,i)]);
    const clock=t=>(limaDay(new Date(t).toISOString())===day.value?'':limaDate(t)+' · ')+limaHour(t);
    const detail=id('trail-detail');detail.replaceChildren();
    const heading=document.createElement('strong');heading.textContent=title(active)+' · km '+number(stops[active].km);detail.append(heading);
    for(const [j,entry] of data[active].entries()){
      const card=document.createElement('div'),label=document.createElement('small'),value=document.createElement('b');
      label.textContent='Salida '+(j?'B':'A')+' · paso '+clock(entry.time);value.textContent=summary(entry.r);
      card.append(label,value);detail.append(card);
    }
    const comparable=data.map(([x,y],i)=>({i,delta:x.r && y.r?Math.abs(x.r.wind-y.r.wind):null})).filter(d=>d.delta!==null).sort((x,y)=>y.delta-x.delta);
    id('mountain-status').textContent=comparable.length?'Mayor diferencia de viento entre salidas: '+number(comparable[0].delta)+' m/s en '+title(comparable[0].i)+'.':'Sin lecturas coincidentes para estas salidas.';
    table(id('mountain-result'),['Punto','Km','Paso A','Temperatura y viento A','Paso B','Temperatura y viento B'],data.map(([x,y],i)=>[title(i),number(stops[i].km),clock(x.time),summary(x.r),clock(y.time),summary(y.r)]));
  }
  id('route-file').onchange=async event=>{
    const file=event.target.files[0],version=++request;if(!file)return;
    try{
      if(file.size>5000000)throw Error('Elige un GPX de hasta 5 MB.');
      const doc=new DOMParser().parseFromString(await file.text(),'application/xml');
      if(version!==request)return;
      const segments=doc.querySelectorAll('trkseg,rte');
      if(doc.querySelector('parsererror')||segments.length!==1)throw Error('Usa una sola ruta o tramo continuo.');
      const points=Array.from(segments[0].querySelectorAll('trkpt,rtept'),p=>['lat','lon'].map(k=>p.getAttribute(k)?.trim()?Number(p.getAttribute(k)):NaN));
      if(points.length<2 || points.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>90||Math.abs(y)>180))throw Error('Revisa las coordenadas del GPX.');
      routeStops(points);
      const item={name:file.name,origin:'Inicio del GPX',hours:4,points};
      options.splice(trails.length,1,item);choose(item);id('route-import-status').textContent='Recorrido importado.';
    }catch(err){id('route-import-status').textContent=err.message;}
  };
  id('trail-search').oninput=list;day.onchange=hours;
  for(const ctrl of [a,b,duration])ctrl.onchange=report;
  list();report();
  new ResizeObserver(drawMap).observe(canvas);
  return ()=>{
    if(forecast!==state.forecast){
      forecast=state.forecast;days=new Map();byTime=new Map();
      for(const f of forecast.frames){
        const key=limaDay(f.validAt);if(!days.has(key))days.set(key,[]);
        days.get(key).push(f);byTime.set(Date.parse(f.validAt),f);
      }
      day.replaceChildren(...Array.from(days,([key,frames])=>new Option(limaDate(frames[0].validAt),key)));
      day.value=Array.from(days).find(([,frames])=>frames.some(f=>limaHour(f.validAt)==='07:00'))?.[0]||day.value;
      hours();drawMap();
    }
  };
}
