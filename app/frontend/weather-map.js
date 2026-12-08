import { clamp, gridEdges, regional } from './forecast.js';
import { CoverageGlobe } from './wind-globe.js';

const scales = {
  temperature: { label: 'Temperatura (°C)', stops: [-8, 0, 8, 16, 24], colors: ['#515ac5', '#44a8d0', '#72c69c', '#e5c66f', '#de784e'] },
  humidity: { label: 'Humedad (%)', stops: [0, 25, 50, 75, 100], colors: ['#b89158', '#94a66c', '#68b69d', '#409eba', '#4055a6'] },
  wind: { label: 'Velocidad del viento (m/s)', stops: [0, 2, 4, 6, 8, 10], colors: ['#395cb0', '#297ea5', '#32aa88', '#acbf58', '#e4a353', '#ad587e'] },
  direction: { label: 'Procedencia del viento', stops: [0, 90, 180, 270, 360], colors: ['#8bc0e6', '#89d79a', '#e6af77', '#c195df', '#8bc0e6'], labels: ['N', 'E', 'S', 'O', 'N'] },
  terrain: { label: 'Elevación (m)', stops: [0, 1500, 3000, 4500, 6000], colors: ['#24404b', '#477152', '#829760', '#b2a37a', '#d6e0d7'] },
  cold: { label: 'Umbral térmico', stops: [0, 1], colors: ['#447ba3', '#a0dfff'], labels: ['≥ 0 °C', '< 0 °C'] },
};
const hex = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
for (const scale of Object.values(scales)) scale.rgb = scale.colors.map(hex);

function weatherValue(grid, index, layer, limit) {
  if (layer === 'terrain') return grid.elevation[index];
  if (grid.temperatureC[index] === null) return null;
  if (layer === 'humidity') return grid.rhPct[index];
  if (layer === 'wind') return Math.hypot(grid.windUms[index], grid.windVms[index]);
  if (layer === 'direction') return (270 - Math.atan2(grid.windVms[index], grid.windUms[index]) * 180 / Math.PI + 360) % 360;
  if (layer === 'cold') return Number(grid.temperatureC[index] < limit);
  return grid.temperatureC[index];
}

function palette(scale, value) {
  const t = clamp((value - scale.stops[0]) / (scale.stops.at(-1) - scale.stops[0]), 0, 1) * (scale.stops.length - 1);
  const lo = Math.min(Math.floor(t), scale.rgb.length - 2);
  return scale.rgb[lo].map((channel, i) => channel + (scale.rgb[lo + 1][i] - channel) * (t - lo));
}

export function fitCanvas(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const context = canvas.getContext('2d');
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { context, width, height };
}

export class WeatherMap {
  constructor(canvas, markers, legend, draw, flow) {
    this.canvas = canvas;
    this.markers = markers;
    this.legend = legend;
    this.zoom = 1;
    this.reset();
    this.raster = document.createElement('canvas');
    this.flow = flow;
    this.threshold = 0;
    this.elevation = null;
    this.oblique = false;
    this.flowVisible = false;
    this.flowDate = 0;
    this.globe = new CoverageGlobe(draw);
    this.globeVisible = false;
    this.regionButton = document.getElementById('globe-region');
    this.hint = document.getElementById('atlas-hint');
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    new IntersectionObserver(([entry]) => {
      this.flowVisible = entry.isIntersecting;
      this.startFlow();
    }).observe(canvas);
    document.addEventListener('visibilitychange', () => this.startFlow());
    this.motion.addEventListener('change', draw);
    this.contourControl = document.getElementById('map-contours');
    this.contourControl.addEventListener('change', draw);
    this.contours = new Image();
    this.contours.onload = draw;
    this.contours.src = './assets/relieve-curvas.webp';
    this.relief = new Image();
    this.relief.onload = draw;
    this.relief.src = './assets/relieve.webp';
    this.resizeObserver = new ResizeObserver(draw);
    this.resizeObserver.observe(canvas);
  }

  reset() {
    this.zoom = 1;
    this.angle = this.oblique ? -.48 : 0;
    this.center = { lat: -9.34, lon: -77.57 };
    this.globe?.reset();
  }

  setOblique(enabled) {
    this.globeVisible = false;
    if (this.oblique !== enabled) {
      this.oblique = enabled;
      this.reset();
    }
  }

  project(lon, lat, height = 0) {
    const east = (lon - this.center.lon) * this.scale * .9866;
    const south = (this.center.lat - lat) * this.scale;
    if (this.oblique) {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const depth = east * s + south * c;
      return { x: this.width / 2 + east*c - south*s,
        y: this.height * .55 + depth * .62 - height * this.scale * .000033, depth };
    }
    return { x: this.width / 2 + east, y: this.height / 2 + south };
  }

  rotatePoint(x, y, angle) {
    x -= this.width / 2; y -= this.height / 2;
    const cos = Math.cos(angle); const sin = Math.sin(angle);
    return { x: this.width / 2 + x * cos - y * sin, y: this.height / 2 + x * sin + y * cos };
  }

  elevationAt(lon, lat) {
    if (!this.elevation) return null;
    const row = clamp(Math.round((lat - regional.south) / (regional.north - regional.south) * 69), 0, 69);
    const col = clamp(Math.round((lon - regional.west) / (regional.east - regional.west) * 34), 0, 34);
    return this.elevation[row * 35 + col];
  }

  toScreen(lon, lat) {
    const point = this.project(lon, lat, this.oblique ? this.elevationAt(lon, lat) || 0 : 0);
    return this.oblique ? point : this.rotatePoint(point.x, point.y, this.angle);
  }

  fromScreen(x, y) {
    const point = this.rotatePoint(x, y, -this.angle);
    return { lon: this.center.lon + (point.x - this.width / 2) / (this.scale * .9866), lat: this.center.lat - (point.y - this.height / 2) / this.scale };
  }

  pan(dx, dy) {
    if (this.globeVisible) { this.globe.orbit(dx,dy); return; }
    if (this.oblique) { this.angle += dx * .009; return; }
    const relative = this.rotatePoint(dx + this.width / 2, dy + this.height / 2, -this.angle);
    this.center.lon -= (relative.x - this.width / 2) / (.9866 * this.scale);
    this.center.lat += (relative.y - this.height / 2) / this.scale;
  }

  fitFlatView() {
    const bounds = gridEdges(regional);
    // Express the viewport in map axes so all four corners stay over the grid even after rotation.
    const c = Math.abs(Math.cos(this.angle)), s = Math.abs(Math.sin(this.angle));
    const spanX = this.width * c + this.height * s + 2;
    const spanY = this.width * s + this.height * c + 2;
    const cover = Math.max(spanX / ((bounds.east - bounds.west) * .9866), spanY / (bounds.north - bounds.south));
    this.scale = this.zoom * cover;
    const halfLon = spanX / (2 * this.scale * .9866);
    const halfLat = spanY / (2 * this.scale);
    this.center.lon = clamp(this.center.lon, bounds.west + halfLon, bounds.east - halfLon);
    this.center.lat = clamp(this.center.lat, bounds.south + halfLat, bounds.north - halfLat);
  }

  toRect(grid) {
    const b = gridEdges(grid);
    const start = this.project(b.west, b.north);
    const end = this.project(b.east, b.south);
    return [start.x, start.y, end.x - start.x, end.y - start.y];
  }

  layer(grid, key, ctx, opacity, rect = this.toRect(grid)) {
    const canvas = this.raster;
    canvas.width = grid.cols;
    canvas.height = grid.rows;
    const brush = canvas.getContext('2d');
    const field = brush.createImageData(grid.cols, grid.rows);
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const cell = row * grid.cols + col;
        const value = weatherValue(grid, cell, key, this.threshold);
        if (value === null) continue;
        const target = ((grid.rows - row - 1) * grid.cols + col) * 4;
        const color = palette(scales[key], value);
        field.data.set([...color, key === 'cold' && value === 0 ? 52 : 255], target);
      }
    }
    brush.putImageData(field, 0, 0);
    ctx.globalAlpha = opacity;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, ...rect);
    ctx.globalAlpha = 1;
  }

  winds(ctx, grid) {
    const { rows, cols, west, east, south, north } = grid;
    ctx.strokeStyle = '#e9fff0ac';
    ctx.lineWidth = 1;
    for (let row = 2; row < rows; row += 4) {
      for (let col = 2; col < cols; col += 3) {
        const index = row * cols + col;
        if (grid.windUms[index] === null) continue;
        const u = grid.windUms[index];
        const v = grid.windVms[index];
        if (Math.hypot(u, v) < .25) continue;
        const p = this.project(west + (east - west) * col / (cols - 1), south + (north - south) * row / (rows - 1));
        const end = [p.x + u * 2.8, p.y - v * 2.8];
        const a = Math.atan2(-v, u);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(...end);
        ctx.lineTo(end[0] - 4 * Math.cos(a + .55), end[1] - 4 * Math.sin(a + .55));
        ctx.moveTo(...end);
        ctx.lineTo(end[0] - 4 * Math.cos(a - .55), end[1] - 4 * Math.sin(a - .55));
        ctx.stroke();
      }
    }
  }

  mesh(ctx, grid, layer) {
    const { rows, cols, south, north, west, east } = regional;
    const points = this.elevation.map((height,i) => this.project(west + (east - west) * (i % cols) / (cols - 1),
      south + (north - south) * Math.floor(i / cols) / (rows - 1), height));
    const faces = [];
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < cols - 1; col++) {
        const n = row * cols + col;
        const polygon = [points[n], points[n+1], points[n+cols+1], points[n+cols]];
        const value = layer === 'terrain' ? this.elevation[n] : weatherValue(grid, n, layer, this.threshold);
        if (value === null) continue;
        const color = palette(scales[layer], value);
        const shade = clamp(.91 + (this.elevation[n+1]-this.elevation[n+cols]) / 1650, .63, 1.23);
        const fill = 'rgb(' + color.map(v => Math.round(v * shade)).join(',') + ')';
        faces.push({ polygon, fill, depth: (polygon[0].depth + polygon[2].depth) / 2 });
        const edges = [];
        if (row === 0) edges.push([n,n+1]);
        if (row === rows - 2) edges.push([n+cols,n+cols+1]);
        if (col === 0) edges.push([n,n+cols]);
        if (col === cols - 2) edges.push([n+1,n+cols+1]);
        for (const [i,j] of edges) {
          const base = k => ({ x: points[k].x, y: points[k].y + (this.elevation[k]+120)*this.scale*.000033 });
          faces.push({polygon: [points[i],points[j],base(j),base(i)], fill: '#234a49',
            depth: (points[i].depth + points[j].depth) / 2 });
        }
      }
    }
    faces.sort((a,b) => a.depth - b.depth);
    for (const {polygon,fill} of faces) {
      ctx.fillStyle = ctx.strokeStyle = fill;
      ctx.lineWidth = .8;
      ctx.beginPath(); ctx.moveTo(polygon[0].x,polygon[0].y);
      for (const vertex of polygon.slice(1)) ctx.lineTo(vertex.x,vertex.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }

  // Trace each streamline in the selected frame's U/V field. Dash phase shows
  // the flow direction even in a tilted or rotated camera.
  traceFlow(grid) {
    const paths = [];
    const { rows, cols, west, east, south, north } = grid;
    const dx = (east - west) / (cols - 1), dy = (north - south) / (rows - 1);
    const sampleField = (field, n, rx, ry) =>
      (field[n] * (1-rx) + field[n+1] * rx) * (1-ry)
      + (field[n+cols] * (1-rx) + field[n+cols+1] * rx) * ry;
    for (let row = .65; row < rows - 1; row += 1.65) {
      for (let col = .65; col < cols - 1; col += 1.8) {
        let x = col + .5*Math.sin(row*4.28+col), y = row + .4*Math.cos(col*4.3);
        const path = new Path2D();
        let speed = 0;
        for (let step = 0; step < 23; step++) {
          if (x < 0 || y < 0 || x >= cols-1 || y >= rows-1) break;
          const ix = Math.floor(x), iy = Math.floor(y), n = iy*cols+ix;
          if ([n,n+1,n+cols,n+cols+1].some(i => grid.windUms[i] == null || grid.windVms[i] == null)) break;
          const rx = x-ix, ry = y-iy;
          const u = sampleField(grid.windUms,n,rx,ry), v = sampleField(grid.windVms,n,rx,ry);
          const height = this.oblique ? sampleField(this.elevation,n,rx,ry) : 0;
          const point = this.project(west+x*dx, south+y*dy, height);
          const screen = this.oblique ? point : this.rotatePoint(point.x,point.y,this.angle);
          if (!step) {
            speed = Math.hypot(u,v);
            if (speed < .1) break;
            path.moveTo(screen.x,screen.y);
          } else path.lineTo(screen.x,screen.y);
          // Uniform elapsed time with longitudinal distance corrected for latitude.
          x += u * .0016 / (dx * .9866);
          y += v * .0016 / dy;
        }
        if (speed >= .1) paths.push({ path, speed, phase: (row*17+col*43)%23 });
      }
    }
    return paths;
  }

  startFlow() {
    if (this.flowTimer) cancelAnimationFrame(this.flowTimer);
    this.flowTimer = 0;
    if (!this.flow) return;
    const { context, width, height } = fitCanvas(this.flow);
    context.clearRect(0,0,width,height);
    const globeFlow = this.globeVisible && this.globeWind && this.globe.project;
    if ((!globeFlow && !this.flowPaths?.length) || !this.flowVisible || document.hidden) return;
    const reduced = this.motion.matches;
    const paint = time => {
      context.clearRect(0,0,width,height);
      if (globeFlow) {
        this.globe.flow.draw(context, this.globe.project, this.globe.radius, time, reduced);
        return;
      }
      context.lineCap = 'round';
      context.strokeStyle = '#edfff65e'; context.lineWidth = .8;
      context.setLineDash([]);
      for (const {path} of this.flowPaths) context.stroke(path);
      context.strokeStyle = '#f2fff0dc'; context.lineWidth = 1.25;
      context.setLineDash([4,17]);
      for (const {path,speed,phase} of this.flowPaths) {
        context.lineDashOffset = -phase - time * (.007 + speed * .002);
        context.stroke(path);
      }
      context.setLineDash([]);
    };
    paint(0);
    if (reduced) return;
    const tick = now => {
      if (now - this.flowDate >= 48) { this.flowDate = now; paint(now); }
      this.flowTimer = requestAnimationFrame(tick);
    };
    this.flowTimer = requestAnimationFrame(tick);
  }

  draw(frame, layer, position) {
    const { context: ctx, width, height } = fitCanvas(this.canvas);
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    if (this.oblique) this.scale = this.zoom * Math.min(width / 1.45, height / 1.24) * .91;
    else if (!this.globeVisible) this.fitFlatView();
    const wind = layer === 'wind' || layer === 'direction';
    const comparable = Number.isFinite(position) && frame.gfs && layer !== 'terrain';
    this.flowPaths = wind && !comparable && !this.globeVisible ? this.traceFlow(frame.regional) : [];
    this.globeWind = this.globeVisible && wind;
    if (!this.globeVisible) this.startFlow();
    const mode = this.globeVisible ? 'globe' : this.oblique ? 'relief' : 'flat';
    this.canvas.parentElement.dataset.view = mode;
    for (const [id, pressed] of [['map-globe',this.globeVisible],['map-3d',this.oblique],['map-flat',mode === 'flat']]) {
      document.getElementById(id).setAttribute('aria-pressed',String(pressed));
    }
    this.contourControl.disabled = mode !== 'flat';
    const globeHint = layer === 'terrain' ? 'Relieve mundial · GMT Earth Relief (30′)' : 'Simulación mundial · Pronóstico regional en el detalle de Áncash';
    this.hint.textContent = this.globeVisible ? globeHint : this.oblique ? 'Arrastra para girar el relieve' : wind ? 'Las estelas siguen el viento a 10 m' : '';
    this.regionButton.hidden = true;
    document.getElementById('globe-inset').hidden = !this.globeVisible;
    this.legend.hidden = false;
    const background = ctx.createRadialGradient(width*.5,height*.45,5,width*.5,height*.45,Math.max(width,height)*.7);
    background.addColorStop(0,'#213d43'); background.addColorStop(1,'#091b25');
    ctx.fillStyle = background;
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = '#bed4bf45';
    for (let x = width / 2 % 27; x < width; x += 27) {
      for (let y = height / 2 % 27; y < height; y += 27) ctx.fillRect(x,y,1,1);
    }
    if (this.globeVisible) {
      if (frame !== this.insetFrame || layer !== this.insetLayer || this.threshold !== this.insetThreshold || this.elevation !== this.insetElevation) {
        this.regionRaster = this.drawInset(frame.regional, layer);
        this.insetFrame = frame;
        this.insetLayer = layer;
        this.insetThreshold = this.threshold;
        this.insetElevation = this.elevation;
      }
      const point = this.globe.draw(ctx, width, height, layer, frame, this.threshold, scales[layer], this.regionRaster);
      this.startFlow();
      if (point && point.x > 0 && point.x < width-40 && point.y > 0 && point.y < height) {
        this.regionButton.hidden = false;
        this.regionButton.style.left = point.x + 'px';
        this.regionButton.style.top = point.y + 'px';
      }
      for (const marker of this.markers) marker.button.hidden = true;
      return;
    }
    if (this.oblique && this.elevation) {
      this.mesh(ctx,frame.regional,layer);
      if (wind && this.motion.matches) {
        ctx.fillStyle = '#e5f5d8';
        for (let row=4;row<regional.rows-1;row+=9) for (let col=3;col<regional.cols-1;col+=6) {
          const n=row*regional.cols+col, u=frame.regional.windUms[n], v=frame.regional.windVms[n];
          if (u == null || Math.hypot(u,v)<.2) continue;
          const lon=regional.west+col*(regional.east-regional.west)/(regional.cols-1);
          const lat=regional.south+row*(regional.north-regional.south)/(regional.rows-1);
          const a=this.project(lon,lat,this.elevation[n]), b=this.project(lon+u*.003,lat+v*.003,this.elevation[n]);
          ctx.save(); ctx.translate(a.x,a.y); ctx.rotate(Math.atan2(b.y-a.y,b.x-a.x));
          ctx.beginPath(); ctx.moveTo(4,0); ctx.lineTo(-3,-2); ctx.lineTo(-3,2); ctx.fill(); ctx.restore();
        }
      }
    } else {
      const box = this.toRect(regional);
      const paintGrid = (grid, from, to) => {
        ctx.save();
        ctx.beginPath(); ctx.rect(from,0,to-from,height); ctx.clip();
        ctx.translate(width/2,height/2); ctx.rotate(this.angle); ctx.translate(-width/2,-height/2);
        ctx.beginPath(); ctx.rect(...box); ctx.clip();
        if (this.relief.complete && this.relief.naturalWidth) {
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(this.relief,...box);
        }
        if (layer === 'terrain') {
          if (this.elevation) this.layer({...regional,elevation:this.elevation},layer,ctx,.55);
        } else this.layer(grid,layer,ctx,wind ? .79 : .64);
        if (this.contourControl.checked && this.contours.complete && this.contours.naturalWidth) {
          ctx.imageSmoothingEnabled = true; ctx.globalAlpha = wind ? .38 : .74;
          ctx.drawImage(this.contours,...box); ctx.globalAlpha = 1;
        }
        if (wind && (comparable || this.motion.matches)) this.winds(ctx,grid);
        ctx.strokeStyle = '#ceddbe95'; ctx.strokeRect(...box);
        ctx.restore();
      };
      if (comparable) {
        paintGrid(frame.gfs,0,width*position);
        paintGrid(frame.regional,width*position,width);
        ctx.fillStyle = '#ecffce'; ctx.fillRect(width*position-1,0,2,height);
      } else paintGrid(frame.regional,0,width);
    }
    this.canvas.parentElement.style.setProperty('--north-rotation', `${this.angle}rad`);
    const shade = ctx.createLinearGradient(0, 0, 0, height);
    shade.addColorStop(0, '#07141918');
    shade.addColorStop(.8, '#07141900');
    shade.addColorStop(1, '#07141962');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);

    for (const marker of this.markers) {
      const { x, y } = this.toScreen(marker.place.lon, marker.place.lat);
      marker.button.style.left = `${x}px`;
      marker.button.style.top = `${y}px`;
      marker.button.hidden = x < 3 || x > width - 56 || y < 12 || y > height - 13;
    }
  }

  drawInset(grid, layer) {
    const canvas = document.getElementById('globe-field');
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0,0,w,h);
    const surface = layer === 'terrain' ? {...regional,elevation:this.elevation} : grid;
    let regionRaster;
    if (layer !== 'terrain' || this.elevation) {
      this.layer(surface,layer,ctx,1,[0,0,w,h]);
      regionRaster = document.createElement('canvas');
      regionRaster.width = grid.cols;
      regionRaster.height = grid.rows;
      regionRaster.getContext('2d').drawImage(this.raster, 0, 0);
    }
    if (layer === 'wind' || layer === 'direction') {
      ctx.strokeStyle = '#f2f6db'; ctx.lineWidth = 1;
      for (let r=5;r<grid.rows;r+=10) for (let c=4;c<grid.cols;c+=8) {
        const n=r*grid.cols+c, u=grid.windUms[n], v=grid.windVms[n];
        if (u == null || Math.hypot(u,v)<.2) continue;
        const x=c/(grid.cols-1)*w, y=(1-r/(grid.rows-1))*h;
        ctx.save(); ctx.translate(x,y); ctx.rotate(Math.atan2(-v,u));
        ctx.beginPath(); ctx.moveTo(-3,0); ctx.lineTo(3,0);
        ctx.lineTo(1,-1.5); ctx.moveTo(3,0); ctx.lineTo(1,1.5); ctx.stroke(); ctx.restore();
      }
    }
    const scale = scales[layer];
    document.getElementById('globe-layer').textContent = scale.label;
    const legend = document.getElementById('globe-scale');
    legend.style.setProperty('--inset-colors',scale.colors.join(','));
    const ticks = scale.labels || scale.stops;
    legend.textContent = layer === 'cold' ? 'Umbral ' + this.threshold + ' °C' :
      layer === 'direction' ? ticks.join(' · ') : ticks[0] + ' – ' + ticks.at(-1);
    return regionRaster;
  }

  updateLegend(layer) {
    const scale = scales[layer];
    const text = document.createElement('strong');
    text.textContent = scale.label;
    const bar = document.createElement('div');
    bar.className = 'legend-gradient';
    bar.style.background = `linear-gradient(90deg, ${scale.colors.join(', ')})`;
    const ticks = document.createElement('div');
    ticks.className = 'legend-ticks';
    const foot = layer === 'cold' ? [`≥ ${this.threshold} °C`, `< ${this.threshold} °C`] : scale.labels || scale.stops;
    foot.forEach(value => {
      const tick = document.createElement('span');
      tick.textContent = value;
      ticks.append(tick);
    });
    this.legend.replaceChildren(text, bar, ticks);
  }
}
