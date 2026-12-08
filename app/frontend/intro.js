const intro = document.getElementById('quina-intro');
const site = document.getElementById('site');
const canvas = intro.querySelector('canvas');
const context = canvas.getContext('2d');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const sessionKey = 'pacha-quina-illustrated-v1';
const duration = 6500;

const stem = [[0, 0], [-2, -27], [-1, -51], [2, -83], [-1, -111], [3, -141], [2, -170], [1, -205]];
const branches = [
  { node: 2, points: [[22, -65], [48, -75]], start: 2820, width: 1.7 },
  { node: 3, points: [[-27, -96], [-50, -108]], start: 3220, width: 2.0 },
  { node: 3, points: [[23, -99], [46, -120], [57, -126]], start: 3370, width: 1.85 },
  { node: 4, points: [[-22, -126], [-47, -135], [-62, -144]], start: 3610, width: 1.9 },
  { node: 5, points: [[24, -155], [49, -157]], start: 3970, width: 1.55 },
  { node: 5, points: [[-11, -158], [-36, -171]], start: 4100, width: 1.4 },
  { node: 6, points: [[20, -187], [37, -198]], start: 4550, width: 1.35 },
];
const leaves = [
  { origin: stem[1], angle: 155, length: 26, width: 10, start: 2430 },
  { origin: stem[1], angle: -42, length: 25, width: 10, start: 2540 },
  { origin: stem[2], angle: -166, length: 42, width: 15, start: 2900 },
  { origin: branches[0].points.at(-1), angle: 19, length: 35, width: 15, start: 3570 },
  { origin: branches[1].points.at(-1), angle: -160, length: 39, width: 15, start: 3980 },
  { origin: branches[2].points.at(-1), angle: -16, length: 41, width: 16, start: 4140 },
  { origin: branches[3].points.at(-1), angle: -132, length: 38, width: 15, start: 4350 },
  { origin: branches[4].points.at(-1), angle: -15, length: 41, width: 16, start: 4740 },
  { origin: branches[5].points.at(-1), angle: -162, length: 37, width: 14, start: 4860 },
  { origin: branches[6].points.at(-1), angle: -57, length: 35, width: 13, start: 5270 },
  { origin: stem[7], angle: -135, length: 33, width: 12, start: 5370 },
  { origin: stem[7], angle: -61, length: 31, width: 11, start: 5490 },
];
branches.forEach((branch, index) => {
  const origin = branch.points[0];
  const outward = origin[0] < 0 ? 180 : 0;
  const tilt = origin[0] < 0 ? 1 : -1;
  const start = branch.start + 440;
  const length = 18 + (index % 3) * 3;
  leaves.push(
    { origin, angle: outward + tilt * 65, length, width: length * .37, start },
    { origin, angle: outward - tilt * 24, length: length * .88, width: length * .32, start: start + 120 },
  );
});

const flowerClusters = [
  { origin: branches[1].points.at(-1), tilt: -.57, start: 4430 },
  { origin: branches[2].points.at(-1), tilt: .35, start: 4650 },
  { origin: branches[4].points.at(-1), tilt: .65, start: 5000 },
  { origin: branches[5].points.at(-1), tilt: -.48, start: 5170 },
  { origin: branches[6].points.at(-1), tilt: .30, start: 5350 },
];
const florets = [[-6,-9], [6,-12], [-4,-16], [3,-19], [0,-22]];
const petals = new Path2D();
for (let i = 0; i < 5; i++) {
  const angle = i * 2 * Math.PI / 5;
  petals.moveTo(0, 0);
  petals.ellipse(Math.cos(angle) * 1.25, Math.sin(angle) * 1.25, 1.7, .92, angle, 0, 2 * Math.PI);
}
const roots = Array.from({ length: 23 }, (_, index) => {
  const spread = (index - 11) / 11;
  const reach = 101 * spread;
  const depth = 44 - 18 * Math.abs(spread) + 3 * Math.sin(index * 2.16);
  return Array.from({ length: 12 }, (_, step) => {
    const part = step / 11;
    const bend = Math.sin(part * Math.PI) * Math.sin(index * 1.37) * 2.8;
    return [reach * part + bend, depth * part + Math.sin(step * .81 + index) * part];
  });
});

const leafShape = new Path2D('M0 0 Q.14 -.76 .46 -.88 Q.75 -.97 1 -.09 Q.87 .57 .55 .76 Q.25 .91 0 0Z');
const leafVeins = new Path2D('M0 0 Q.51 -.11 1 -.09 M.24 -.04 Q.29 -.46 .40 -.80 M.43 -.07 Q.50 -.58 .64 -.80 M.65 -.09 L.80 -.58 M.24 -.04 Q.32 .45 .46 .73 M.46 -.08 Q.56 .43 .68 .60 M.69 -.11 L.85 .31');
const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

let width, height, frame, finishTimer;
let startedAt;

function resizeCanvas() {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  canvas.width = width * scale;
  canvas.height = height * scale;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  drawIntro(motionPreference.matches ? duration : performance.now() - startedAt);
}

function trace(points, growth) {
  const end = growth * (points.length - 1);
  const last = Math.floor(end);
  context.beginPath();
  context.moveTo(...points[0]);
  for (let i = 1; i <= last; i++) context.lineTo(...points[i]);
  if (last < points.length - 1) {
    const [x, y] = points[last];
    const [nextX, nextY] = points[last + 1];
    const fraction = end - last;
    context.lineTo(x + (nextX - x) * fraction, y + (nextY - y) * fraction);
  }
}

function drawStem(points, growth, width) {
  if (!growth) return;
  trace(points, growth);
  context.lineWidth = width;
  context.strokeStyle = '#a9eab0';
  context.shadowColor = '#a0f8a8';
  context.shadowBlur = 11;
  context.stroke();
  context.lineWidth = width * .55;
  context.strokeStyle = '#e8ffd2';
  context.shadowBlur = 2;
  context.stroke();
}

function drawLeaf(leaf, elapsed) {
  const growth = ease((elapsed - leaf.start) / 850);
  if (!growth) return;
  context.save();
  context.translate(...leaf.origin);
  context.rotate(leaf.angle * Math.PI / 180 + (1 - growth) * .23);
  context.scale(leaf.length * growth, leaf.width * growth * (.55 + .45 * growth));
  const fill = context.createLinearGradient(0, .61, .76, -.64);
  fill.addColorStop(0, '#a2e4ac5c');
  fill.addColorStop(1, '#c5f9c68c');
  context.fillStyle = fill;
  context.shadowColor = '#b8ffc8';
  context.shadowBlur = 8;
  context.fill(leafShape);
  context.shadowBlur = 1;
  context.strokeStyle = '#d3f9caba';
  context.lineWidth = .035;
  context.stroke(leafShape);
  context.strokeStyle = '#dcffdaa0';
  context.stroke(leafVeins);
  context.restore();
}

function drawFlowers(cluster, elapsed) {
  const growth = ease((elapsed - cluster.start) / 520);
  if (!growth) return;
  context.save();
  context.translate(...cluster.origin);
  context.rotate(cluster.tilt);
  context.scale(growth, growth);
  context.strokeStyle = '#c5e8b8';
  context.lineWidth = .65;
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(0, -22);
  for (const [x, y] of florets) {
    context.moveTo(0, y + 5);
    context.lineTo(x, y);
  }
  context.stroke();
  florets.forEach(([x, y], index) => {
    const bloom = ease((elapsed - cluster.start - 200 - index * 65) / 420);
    if (!bloom) return;
    context.save();
    context.translate(x, y);
    context.rotate(index * .8);
    context.scale(bloom, bloom);
    context.fillStyle = '#f5f4de';
    context.shadowColor = '#ecffd4';
    context.shadowBlur = 4;
    context.fill(petals);
    context.shadowBlur = 0;
    context.fillStyle = '#e3ba99';
    context.beginPath();
    context.arc(0, 0, .8, 0, 2 * Math.PI);
    context.fill();
    context.restore();
  });
  context.restore();
}

function drawAtmosphere(elapsed) {
  context.save();
  context.globalAlpha = ease((elapsed - 1600) / 2100);
  context.strokeStyle = '#bee8cc29';
  context.lineWidth = .65;
  for (let index = 0; index < 3; index++) {
    const start = .76 * index + elapsed / 26000;
    context.beginPath();
    context.arc(0, -106, 107 + 13 * index, start, start + Math.PI * (1.25 + index * .09));
    context.stroke();
  }
  for (let index = 0; index < 19; index++) {
    const x = (index * 83 % 376) - 188;
    const y = -(index * 47 % 251) - Math.sin(elapsed / 1600 + index) * 6;
    context.fillStyle = index % 4 ? '#b9edc23b' : '#ccf7a680';
    context.beginPath();
    context.arc(x, y, index % 4 ? .65 : 1.15, 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function drawIntro(elapsed) {
  context.clearRect(0, 0, width, height);
  const scale = Math.min(width / 265, height / 405, 2.9);
  context.save();
  context.translate(width * .5, height * .65);
  context.scale(scale, scale);
  context.lineJoin = 'round';
  context.lineCap = 'round';

  drawAtmosphere(elapsed);
  const ignition = ease((elapsed - 380) / 580);
  const glow = context.createRadialGradient(0, 0, 0, 0, 0, 80);
  glow.addColorStop(0, '#c2ff9747');
  glow.addColorStop(1, '#aaff8000');
  context.globalAlpha = ignition;
  context.fillStyle = glow;
  context.fillRect(-80, -80, 160, 160);
  context.globalAlpha = 1;

  context.strokeStyle = '#badd81ab';
  context.shadowColor = '#c2f889';
  context.shadowBlur = 3;
  for (const [index, root] of roots.entries()) {
    const growth = ease((elapsed - 820 - (index * 7 % 13) * 22) / 1990);
    if (!growth) continue;
    context.lineWidth = .50 + (index % 4) * .075;
    trace(root, growth);
    context.stroke();
  }

  drawStem(stem, ease((elapsed - 1430) / 3520), 2.8 + .5 * ease((elapsed - 2300) / 2100));
  for (const branch of branches) {
    drawStem([stem[branch.node], ...branch.points], ease((elapsed - branch.start) / 800), branch.width);
  }
  context.shadowBlur = 0;
  for (const leaf of leaves) drawLeaf(leaf, elapsed);
  for (const cluster of flowerClusters) drawFlowers(cluster, elapsed);

  context.globalAlpha = ignition * (1 - .38 * ease((elapsed - 1800) / 1900));
  context.shadowColor = '#d5ffb0';
  context.shadowBlur = 15;
  context.fillStyle = '#e4ffcc';
  context.beginPath();
  context.arc(0, 0, 2.6, 0, Math.PI * 2);
  context.fill();
  context.restore();

}

function closeIntro() {
  if (intro.hidden || intro.dataset.closing) return;
  cancelAnimationFrame(frame);
  clearTimeout(finishTimer);
  window.removeEventListener('resize', resizeCanvas);
  intro.dataset.closing = 'true';
  site.inert = false;
  document.body.classList.remove('intro-visible');
  setTimeout(() => { intro.hidden = true; }, motionPreference.matches ? 0 : 500);
}

function playIntro(replay = false) {
  if (!context || !intro.hidden || (motionPreference.matches && !replay)) return;
  try {
    if (!replay && sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, 'seen');
  } catch { /* The animation also works when storage is unavailable. */ }

  if (replay) window.scrollTo({ top: 0, behavior: 'instant' });
  delete intro.dataset.closing;
  intro.hidden = false;
  site.inert = true;
  document.body.classList.add('intro-visible');
  startedAt = performance.now();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);

  if (motionPreference.matches) {
    finishTimer = setTimeout(closeIntro, 2000);
    return;
  }
  function tick(now) {
    const elapsed = now - startedAt;
    drawIntro(Math.min(elapsed, duration));
    if (elapsed >= duration) closeIntro();
    else frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  finishTimer = setTimeout(closeIntro, duration + 80);
}

document.addEventListener('keydown', event => { if (event.key === 'Escape') closeIntro(); });
motionPreference.addEventListener('change', event => { if (event.matches) closeIntro(); });
playIntro(new URLSearchParams(location.search).get('intro') === '1');
