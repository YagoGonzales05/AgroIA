import { buildGlobeField } from './globe-fields.js';
import { GlobeFlow } from './globe-flow.js';

const radians = Math.PI / 180;
const degrees = 1 / radians;
const atlasWidth = 1440, atlasHeight = 720;

export class CoverageGlobe {
  constructor(redraw) {
    this.redraw = redraw;
    this.surface = document.createElement('canvas');
    this.atlas = document.createElement('canvas');
    this.atlas.width = atlasWidth;
    this.atlas.height = atlasHeight;
    this.fieldCanvas = document.createElement('canvas');
    this.flow = new GlobeFlow();
    this.reset();
  }

  loadMap(name, url) {
    const image = new Image();
    image.onload = () => {
      this[name] = image;
      if (name === 'land') {
        const ctx = this.atlas.getContext('2d', {willReadFrequently:true});
        ctx.drawImage(image, 0, 0, atlasWidth, atlasHeight);
        this.landTexture = ctx.getImageData(0, 0, atlasWidth, atlasHeight);
      }
      this.atlasKey = '';
      this.redraw();
    };
    image.src = url;
  }

  reset() {
    this.lon = -74;
    this.lat = -12;
    this.zoom = 1;
  }

  orbit(dx, dy) {
    this.lon = ((this.lon - dx * .32 + 540) % 360) - 180;
    this.lat = Math.max(-80, Math.min(80, this.lat + dy * .32));
  }

  prepareAtlas(layer, time, threshold, scale) {
    if (!this.started) {
      this.started = true;
      this.loadMap('land', 'assets/globo-cobertura.webp');
      this.loadMap('boundaries', 'assets/globe-boundaries.webp');
    }
    if (layer === 'terrain' && !this.terrainRequested) {
      this.terrainRequested = true;
      this.loadMap('relief', 'assets/globe-relief.webp');
    }
    const key = layer === 'terrain' ? layer : [layer, time, layer === 'cold' ? threshold : ''].join('/');
    if (key === this.atlasKey) return;
    const ctx = this.atlas.getContext('2d', {willReadFrequently:true});
    ctx.fillStyle = '#163746';
    ctx.fillRect(0, 0, atlasWidth, atlasHeight);
    if (this.land) ctx.drawImage(this.land, 0, 0, atlasWidth, atlasHeight);
    if (layer === 'terrain') {
      if (this.relief) ctx.drawImage(this.relief, 0, 0, atlasWidth, atlasHeight);
    } else {
      const field = buildGlobeField(layer, time, threshold, scale, this.landTexture);
      this.fieldCanvas.width = field.width;
      this.fieldCanvas.height = field.height;
      const brush = this.fieldCanvas.getContext('2d');
      brush.putImageData(new ImageData(field.colors, field.width, field.height), 0, 0);
      ctx.globalAlpha = .89;
      ctx.drawImage(this.fieldCanvas, 0, 0, atlasWidth, atlasHeight);
      ctx.globalAlpha = 1;
      if (layer === 'wind' || layer === 'direction') this.flow.update(field);
    }
    // Graticules and geographic borders are projected with the weather layer.
    ctx.strokeStyle = 'rgba(221,239,234,.17)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < atlasWidth; x += 120) { ctx.moveTo(x, 0); ctx.lineTo(x, atlasHeight); }
    for (let y = 0; y < atlasHeight; y += 120) { ctx.moveTo(0, y); ctx.lineTo(atlasWidth, y); }
    ctx.stroke();
    if (this.boundaries) {
      ctx.globalAlpha = .78;
      ctx.drawImage(this.boundaries, 0, 0);
      ctx.globalAlpha = 1;
    }
    this.base = ctx.getImageData(0, 0, atlasWidth, atlasHeight);
    this.atlasKey = key;
  }

  draw(ctx, width, height, layer, frame, threshold, scale, regionCanvas) {
    this.prepareAtlas(layer, frame.validAt, threshold, scale);
    const radius = Math.min(width * .465, height * .458) * this.zoom;
    const cx = width / 2, cy = height / 2;
    const diameter = Math.max(48, Math.min(700, Math.round(radius * 2)));
    const cosLat = Math.cos(this.lat * radians), sinLat = Math.sin(this.lat * radians);
    const key = [width, height, radius, this.lon, this.lat].join('/');
    if (this.cameraKey !== key) {
      this.cameraKey = key;
      this.project = (lon, lat) => {
        const delta = (lon - this.lon) * radians, phi = lat * radians;
        const meridian = Math.cos(phi) * Math.cos(delta);
        return { x: cx + radius * Math.cos(phi) * Math.sin(delta),
          y: cy - radius * (cosLat * Math.sin(phi) - sinLat * meridian),
          front: sinLat * Math.sin(phi) + cosLat * meridian };
      };
    }
    if (this.renderedBase !== this.base || this.renderedPose !== key || this.regionCanvas !== regionCanvas) {
      const grid = frame.regional;
      const region = regionCanvas?.getContext('2d').getImageData(0, 0, grid.cols, grid.rows).data;
      this.surface.width = this.surface.height = diameter;
      const raster = this.surface.getContext('2d');
      const buffer = raster.createImageData(diameter, diameter);
      for (let row = 0; row < diameter; row++) {
        const north = 1 - 2 * (row + .5) / diameter;
        for (let col = 0; col < diameter; col++) {
          const east = 2 * (col + .5) / diameter - 1;
          const squared = east * east + north * north;
          if (squared > 1) continue;
          const front = Math.sqrt(1 - squared);
          const lat = Math.asin(north * cosLat + front * sinLat) * degrees;
          const lon = ((this.lon + Math.atan2(east, front * cosLat - north * sinLat) * degrees + 540) % 360) - 180;
          const tx = Math.floor((lon + 180) / 360 * atlasWidth);
          const ty = Math.min(atlasHeight - 1, Math.floor((90 - lat) / 180 * atlasHeight));
          let source = this.base.data, input = (ty * atlasWidth + tx) * 4;
          if (region && lon >= grid.west && lon <= grid.east && lat >= grid.south && lat <= grid.north) {
            const ix = Math.round((lon - grid.west) / (grid.east - grid.west) * (grid.cols - 1));
            const iy = Math.round((grid.north - lat) / (grid.north - grid.south) * (grid.rows - 1));
            const sample = (iy * grid.cols + ix) * 4;
            if (region[sample + 3]) { input = sample; source = region; }
          }
          const output = (row * diameter + col) * 4;
          const shade = .76 + .24 * front + .08 * north - .075 * east;
          for (let k = 0; k < 3; k++) buffer.data[output + k] = source[input + k] * shade;
          buffer.data[output + 3] = Math.min(255, (1 - Math.sqrt(squared)) * radius * 255);
        }
      }
      raster.putImageData(buffer, 0, 0);
      this.renderedBase = this.base;
      this.renderedPose = key;
      this.regionCanvas = regionCanvas;
    }
    ctx.save();
    ctx.fillStyle = '#112b41';
    ctx.shadowColor = '#739cbb'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, 2 * Math.PI); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.drawImage(this.surface, cx-radius, cy-radius, radius*2, radius*2);
    ctx.strokeStyle = '#c4dfeb99'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
    this.radius = radius;
    const point = this.project(-77.57, -9.33);
    return point.front > 0 ? point : null;
  }
}
