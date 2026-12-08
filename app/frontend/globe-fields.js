// Illustrative weather for the world outside the regional forecast. Columns run
// west to east from −180°; row zero is the northern edge of the texture.
const width = 512;
const height = 256;
const radians = Math.PI / 180;
const twoPi = Math.PI * 2;
const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
let latest;

// Longitude, latitude, radius in degrees and signed tangential speed (m/s).
// Opposite signs produce the opposite circulations of the two hemispheres.
const systems = [
  [-113, 37, 17, 8.1], [-51, 47, 15, 7.4], [-89, -37, 18, -8.6],
  [-30, -22, 14, -5.4], [5, 57, 14, 6.8], [52, -41, 17, -7.4],
  [137, 36, 18, 7.2], [178, -47, 15, -8.1], [82, 16, 12, 4.8]
];

function buildAtmosphere(hour, land) {
  const count = width * height;
  const temp = new Float32Array(count), humidity = new Float32Array(count);
  const windU = new Float32Array(count), windV = new Float32Array(count);
  const days = hour / 24;
  const phase = days * twoPi / 19;
  const sunDeclination = .409 * Math.sin((days - 79) * twoPi / 365.2422);
  const localSun = (hour % 24 - 14) * twoPi / 24;
  const eddies = systems.map(([lon, lat, radius, speed], i) => {
    const centerLat = lat + 4 * Math.sin(phase * .7 + i);
    return {
      lon: lon + 12 * Math.sin(phase + i * 1.3), lat: centerLat,
      cos: Math.cos(centerLat * radians), radius, speed
    };
  });

  for (let y = 0; y < height; y++) {
    const lat = 90 - (y + .5) * 180 / height;
    const phi = lat * radians;
    const latitudeEddies = eddies.filter(e => Math.abs(lat - e.lat) < e.radius * 2.55);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const lon = (x + .5) * 360 / width - 180;
      const lambda = lon * radians;
      let bentLat = lat, bentLon = lon, swirlU = 0, swirlV = 0;
      for (const e of latitudeEddies) {
        // Shortest longitude distance across the antimeridian.
        const dx = (((lon - e.lon + 540) % 360) - 180) * e.cos / e.radius;
        const dy = (lat - e.lat) / e.radius;
        const distance2 = dx * dx + dy * dy;
        if (distance2 >= 6.5) continue;
        const envelope = Math.exp(-distance2 * .65);
        // A smooth compact envelope keeps the field continuous at the edge.
        const weight = envelope * (1 - distance2 / 6.5) ** 2;
        swirlU -= dy * e.speed * 2.75 * weight;
        swirlV += dx * e.speed * 2.75 * weight;
        const twist = Math.sign(e.speed) * 3.4 * weight;
        const c = Math.cos(twist), s = Math.sin(twist);
        bentLat += (dx * s + dy * c - dy) * e.radius;
        bentLon += (dx * c - dy * s - dx) * e.radius / e.cos;
      }
      const p = bentLat * radians, l = bentLon * radians;
      const meander = .13 * Math.sin(2*l + 1.5*p - phase) + .07 * Math.sin(4*l - 2*p + .63*phase);
      const front = p + meander;
      const trade = -2.5 * Math.cos(3*front);
      const jetDistance = (Math.abs(front) - .74) / .27;
      const jet = 4 * Math.exp(-jetDistance * jetDistance);
      windU[i] = trade + jet + 1.4 * Math.sin(3*l - 3*p - .5*phase) + swirlU;
      windV[i] = -1.4 * Math.cos(2*l + p - phase) + 1.3 * Math.sin(3*p + l) + swirlV;

      let continentality = .4;
      if (land) {
        const col = Math.floor((x + .5) * land.width / width);
        const row = Math.floor((y + .5) * land.height / height);
        continentality = clip((land.data[(row * land.width + col) * 4] - 20) / 53, 0, 1);
      }
      const sunlight = Math.cos(lambda + localSun) * Math.cos(phi);
      const frontalWave = Math.sin(12*front + 1.3*Math.sin(2*l - phase));
      temp[i] = 22 - 38 * Math.sin(front - .47 * sunDeclination) ** 2
        + (1.4 + 3.1 * continentality) * sunlight + 2.5 * frontalWave;
      humidity[i] = clip(59 + 20*Math.cos(8*front + 1.6*Math.sin(2*l-phase))
        + 13*frontalWave + 7*Math.sin(3*l + 2*p + phase) - 8*continentality, 5, 99);
    }
  }
  return { hour, land, temp, humidity, windU, windV, layers: new Map() };
}

function colorLookup(scale) {
  const colors = new Uint8ClampedArray(256 * 3);
  const { stops, rgb } = scale;
  let section = 0;
  for (let j = 0; j <= 255; j++) {
    const value = stops[0] + j / 255 * (stops.at(-1) - stops[0]);
    while (section < stops.length - 2 && value > stops[section + 1]) section++;
    const blend = (value - stops[section]) / (stops[section + 1] - stops[section]);
    for (let c = 0; c < 3; c++) colors[j * 3 + c] = rgb[section][c] * (1 - blend) + rgb[section + 1][c] * blend;
  }
  return colors;
}

export function buildGlobeField(layer, validAt, threshold, scale, landTexture) {
  if (layer === 'terrain') return null; // The renderer samples the separate GMT relief texture.
  const hour = Math.floor(new Date(validAt).valueOf() / 3600000) || 0;
  if (!latest || latest.hour !== hour || latest.land !== landTexture) latest = buildAtmosphere(hour, landTexture);
  const { temp, humidity, windU, windV, layers } = latest;
  const cached = layers.get(layer);
  if (cached && (layer !== 'cold' || cached.threshold === threshold)) return cached;

  const colors = new Uint8ClampedArray(width * height * 4);
  const lookup = colorLookup(scale);
  const min = scale.stops[0], spread = scale.stops.at(-1) - min;
  for (let i = 0; i < temp.length; i++) {
    let value = temp[i];
    if (layer === 'humidity') value = humidity[i];
    if (layer === 'wind') value = Math.hypot(windU[i], windV[i]);
    if (layer === 'direction') value = (270 - Math.atan2(windV[i], windU[i]) / radians + 360) % 360;
    if (layer === 'cold') value = Number(temp[i] < threshold);
    const color = 3 * Math.round(clip((value - min) / spread, 0, 1) * 255);
    const out = i * 4;
    colors[out] = lookup[color]; colors[out + 1] = lookup[color + 1]; colors[out + 2] = lookup[color + 2];
    colors[out + 3] = 255;
  }
  const field = { width, height, colors, windU, windV, threshold };
  layers.set(layer, field);
  return field;
}
