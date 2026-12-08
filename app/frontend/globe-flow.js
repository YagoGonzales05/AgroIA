const RAD = Math.PI / 180;
const TRACKS = 820;
const STEPS = 19;

// Cell centers span [-180, 180) and are ordered from north to south.
function sampleWind(field, lon, lat) {
  const { width, height, windU, windV } = field;
  const x = ((lon + 180) / 360 * width - .5 + width) % width;
  const y = Math.min(height - 1, Math.max(0, (90 - lat) / 180 * height - .5));
  const west = Math.floor(x), east = (west + 1) % width;
  const north = Math.floor(y), south = Math.min(north + 1, height - 1);
  const dx = x - west, dy = y - north;
  function interpolate(values) {
    const top = values[north * width + west] * (1 - dx) + values[north * width + east] * dx;
    const bottom = values[south * width + west] * (1 - dx) + values[south * width + east] * dx;
    return top + (bottom - top) * dy;
  }
  return [interpolate(windU), interpolate(windV)];
}

function trace(field, startLon, startLat) {
  const points = [];
  let lon = startLon, lat = startLat, totalSpeed = 0;
  for (let step = 0; step <= STEPS && Math.abs(lat) < 86; step++) {
    const [u, v] = sampleWind(field, lon, lat);
    const speed = Math.hypot(u, v);
    if (!Number.isFinite(speed) || speed < .15) break;
    totalSpeed += speed;
    points.push([lon, lat]);
    const angleStep = Math.min(.82, .21 + speed * .055) / speed;
    lon = (lon + u * angleStep / Math.cos(lat * RAD) + 540) % 360 - 180;
    lat += v * angleStep;
  }
  return { points, speed: totalSpeed / points.length };
}

export class GlobeFlow {
  update(field) {
    if (this.field && this.field.windU === field.windU && this.field.windV === field.windV &&
        this.field.width === field.width && this.field.height === field.height) return;
    this.field = field;
    this.camera = '';
    this.tracks = [];
    // Equal-area seeds avoid crowding near the poles. The phase staggers pulses.
    for (let i = 0; i < TRACKS; i++) {
      const lat = Math.asin(1 - 2 * (i + .5) / TRACKS) / RAD;
      const lon = (i * 137.507764 + 43) % 360 - 180;
      const track = trace(field, lon, lat);
      if (track.points.length > 3) this.tracks.push({ ...track, phase: (i * .754877666) % 1 });
    }
  }

  projectTracks(project, radius) {
    // Three axes identify a camera even when the caller recreates its projection closure.
    const axes = [[0, 0], [90, 0], [0, 90]].map(([lon, lat]) => project(lon, lat));
    const camera = [radius, ...axes.flatMap(p => [p.x, p.y, p.front])].join(',');
    if (camera === this.camera) return;
    this.camera = camera;
    this.base = new Path2D();
    this.projected = [];
    const stride = radius < 175 ? 3 : radius < 270 ? 2 : 1;
    for (let i = 0; i < this.tracks.length; i += stride) {
      const track = this.tracks[i];
      if (project(...track.points[0]).front < -.3) continue;
      const points = track.points.map(([lon, lat]) => project(lon, lat));
      if (!points.some(p => p.front > 0)) continue;
      let visible = false;
      for (const point of points) {
        if (point.front > 0) {
          if (visible) this.base.lineTo(point.x, point.y);
          else this.base.moveTo(point.x, point.y);
        }
        visible = point.front > 0;
      }
      this.projected.push({ points, phase: track.phase, speed: track.speed });
    }
  }

  draw(ctx, project, radius, timeMs = 0, reducedMotion = false) {
    if (!this.tracks?.length) return;
    this.projectTracks(project, radius);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.min(1.25, Math.max(.7, radius / 360));
    ctx.strokeStyle = 'rgba(245, 253, 240, .24)';
    ctx.stroke(this.base);

    ctx.beginPath();
    for (const { points, phase, speed } of this.projected) {
      const period = 5600 / (1 + Math.min(speed, 24) * .10);
      const progress = reducedMotion ? phase : (phase + timeMs / period) % 1;
      const head = progress * (points.length + 3);
      for (let i = Math.max(0, Math.floor(head - 4)); i < Math.min(head, points.length - 1); i++) {
        const a = points[i], b = points[i + 1];
        if (a.front <= 0 || b.front <= 0) continue;
        const from = Math.max(0, head - 4 - i), to = Math.min(1, head - i);
        ctx.moveTo(a.x + (b.x - a.x) * from, a.y + (b.y - a.y) * from);
        ctx.lineTo(a.x + (b.x - a.x) * to, a.y + (b.y - a.y) * to);
      }
      if (reducedMotion && phase < .22) {
        const a = points[points.length - 2], b = points.at(-1);
        if (a.front < .15 || b.front < .15) continue;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const dx = Math.cos(angle) * 3, dy = Math.sin(angle) * 3;
        ctx.moveTo(b.x - dx - dy * .65, b.y - dy + dx * .65);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x - dx + dy * .65, b.y - dy - dx * .65);
      }
    }
    ctx.strokeStyle = 'rgba(255, 255, 248, .82)';
    ctx.stroke();
    ctx.restore();
  }
}
