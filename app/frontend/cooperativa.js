import { communities } from './forecast.js';

const byId = id => document.getElementById('coop-' + id);
const outcomes = ['Detectada', 'Omitida', 'Falsa alarma', 'Sin evento'];
const classes = ['hit', 'miss', 'false', 'quiet'];
const models = {AgroPacha: 'AgroPacha E50 Final', GFS: 'GFS'};
const place = byId('place'), sector = byId('sector'), fold = byId('fold');
for (const community of communities) place.add(new Option(community.name));
place.value = 'Recuay';
sector.value = 'Zona alta';
let data, loading = false, filter, selected;

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

const degrees = value => Number(value).toLocaleString('es-PE', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' °C';
const day = iso => new Intl.DateTimeFormat('es-PE', {day: 'numeric', month: 'short', timeZone:'UTC'}).format(new Date(iso + 'T12:00:00Z'));

function showCase(row) {
  selected = row;
  const card = byId('case');
  const explanation = {
    Detectada: 'El modelo y WRF coinciden en que la temperatura cayó por debajo de cero.',
    Omitida: 'WRF cruzó el umbral de frío. El modelo mantuvo ambas lecturas en cero grados o más.',
    'Falsa alarma': 'El modelo indicó frío bajo cero. WRF mantuvo ambas lecturas en cero grados o más.',
    'Sin evento': 'Las dos lecturas de WRF y del modelo se mantuvieron en cero grados o más.',
  };
  card.replaceChildren(element('strong', row.Comunidad + ' · ' + row.Sector + ' · ' + day(row.Fecha) + ' · ' + models[row.Modelo]),
    element('p', explanation[row.Resultado] + ' Mínima WRF de ' + degrees(row.MinWRF) + ' a las ' + row.HoraWRF +
    '. Mínima prevista de ' + degrees(row.MinModelo) + ' a las ' + row.HoraModelo + ' (hora de Lima).'));
  card.hidden = false;
  card.tabIndex = -1;
  card.focus();
}

function render() {
  if (!data) return;
  const rows = data.filter(r => r.Comunidad === place.value && r.Sector === sector.value && r.Bloque === fold.value);
  const nights = rows.filter(r => r.Modelo === 'AgroPacha');
  const cold = nights.filter(r => ['Detectada', 'Omitida'].includes(r.Resultado));
  const sample = rows[0];
  byId('total').textContent = String(cold.length);
  byId('caption').textContent = 'de ' + nights.length + ' madrugadas evaluadas';
  byId('strip').replaceChildren(...nights.map(r => element('i', '', ['Detectada', 'Omitida'].includes(r.Resultado) ? 'cold' : '')));
  byId('status').textContent = sample ? place.value + ' · ' + sample.Altitud + ' m s. n. m. · ' +
    (sector.value === 'Zona alta' ? 'Celda más elevada en un radio de 10 km' : 'Celda más próxima al centro de la localidad') +
    ' · A ' + sample.DistanciaKm + ' km del centro.' : 'Sin datos en esta selección.';

  const matrix = element('table', '');
  const head = matrix.createTHead().insertRow();
  for (const label of ['Modelo', 'Detectadas', 'Omitidas', 'Falsas alarmas', 'Sin evento']) head.append(element('th', label));
  const body = matrix.createTBody();
  for (const [model, name] of Object.entries(models)) {
    const line = body.insertRow();
    line.append(element('th', name));
    outcomes.forEach((outcome, i) => {
      const count = rows.filter(r => r.Modelo === model && r.Resultado === outcome).length;
      const button = element('button', count, classes[i]);
      button.type = 'button';
      button.setAttribute('aria-label', name + ', ' + outcome + ', ' + count + ' madrugadas');
      button.setAttribute('aria-pressed', String(filter?.model === model && filter?.outcome === outcome));
      button.onclick = () => { filter = {model, outcome}; selected = null; render(); byId('selection').focus(); };
      line.insertCell().append(button);
    });
  }
  byId('matrix').replaceChildren(matrix);
  const visible = filter ? rows.filter(r => r.Modelo === filter.model && r.Resultado === filter.outcome) : rows;
  byId('selection').tabIndex = -1;
  byId('selection').textContent = (filter ? models[filter.model] + ' · ' + filter.outcome : 'GFS y AgroPacha E50 Final · Todos los resultados') + ' · ' + visible.length + ' registros';
  byId('clear').disabled = !filter;
  byId('empty').hidden = visible.length > 0;
  byId('case').hidden = !selected;
  byId('rows').replaceChildren(...visible.map(r => {
    const tr = document.createElement('tr');
    const open = element('button', day(r.Fecha) + ' ↗', 'coop-date');
    open.setAttribute('aria-label', 'Ver caso del ' + day(r.Fecha) + ', ' + models[r.Modelo]);
    open.onclick = () => showCase(r);
    tr.insertCell().append(open);
    tr.insertCell().textContent = models[r.Modelo];
    tr.insertCell().append(element('span', r.Resultado, 'coop-label ' + classes[outcomes.indexOf(r.Resultado)]));
    for (const v of [r.MinWRF, r.MinModelo, r.MinModelo - r.MinWRF]) tr.insertCell().textContent = degrees(v);
    return tr;
  }));
  byId('report').hidden = false;
}

async function load() {
  if (loading || data) return;
  loading = true;
  byId('retry').hidden = true;
  byId('status').textContent = 'Cargando el histórico de validación…';
  try {
    const response = await fetch('assets/cooperativa.csv');
    if (!response.ok) throw Error();
    // This controlled extract contains plain fields without embedded commas or newlines.
    const [header, ...lines] = (await response.text()).trim().split(/\r?\n/);
    const fields = header.split(',');
    if (!fields.includes('Resultado') || !lines.length) throw Error();
    data = lines.map(line => Object.fromEntries(line.split(',').map((v, i) => [fields[i], v])));
    render();
  } catch {
    data = null;
    byId('status').textContent = 'No se pudo cargar el histórico de la cooperativa.';
    byId('retry').hidden = false;
  } finally { loading = false; }
}
for (const control of [place, sector, fold]) control.addEventListener('change', () => {
  filter = null; selected = null; render();
});
byId('clear').onclick = () => { filter = null; selected = null; render(); };
byId('retry').onclick = load;
document.addEventListener('pacha:view', e => { if (e.detail === 'cooperativa') load(); });
if (location.hash === '#cooperativa') load();
