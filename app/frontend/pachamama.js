import { inQuechua, originalText } from './language.js';
import { createWeatherConversation, prompts } from './voice-weather.js';
import { communities } from './forecast.js';

const sections = {
  inicio: {
    name: 'Inicio',
    welcome: ['Soy PachaIA. ¿De qué comunidad te gustaría conocer el pronóstico?', 'PachaIA kaa. May markapa tiempunta musyayta munanki?'],
    tip: ['Desliza el comparador para ver cómo cambia la temperatura cuando el modelo distingue las laderas y los valles.', 'Kay mapata kuyuchiy, urqukunachaw, qichwakunachaw temperaturata rikanaykipaq.'],
    question: ['¿Cómo estará el tiempo en Huaraz?', '¿Huarazchaw imanawtaq kanqa?'],
  },
  planner: {
    name: 'Pronóstico',
    tip: ['Elige un día y mueve el reloj. Así puedes ver a qué hora cambia el viento en tu comunidad.', 'Huk hunaqta akray. Urata kuyuchiy, wayrata rikanaykipaq.'],
    question: ['¿A qué hora habrá menos viento?', '¿Ima urataq wayra pisiyanqa?'],
  },
  explorador: {
    name: 'Atlas',
    tip: ['Prueba la capa de viento y avanza la hora. Las líneas te muestran cómo se mueve el aire sobre el relieve.', 'Wayrata akray, urata kuyuchiy. Mapachaw wayrapa puriyninta rikay.'],
    question: ['¿De dónde viene el viento?', '¿Maypita wayra shamun?'],
  },
  heladas: {
    name: 'Heladas',
    tip: ['Elige el umbral de tu cultivo. Las ventanas de frío agrupan las horas seguidas en que el aire cae por debajo de esa temperatura.', 'Temperaturata akray. Kaychaw rikanki mayqan urakunachaw mas tsirinqanta.'],
    question: ['¿Habrá helada esta noche?', '¿Kanan tuta qasankachu?'],
  },
  parcela: {
    name: 'Mi parcela',
    tip: ['Marca tu parcela en el mapa. Cada barra indica qué porcentaje de las horas consultadas cae dentro del rango térmico de ese cultivo.', 'Chakraykita mapachaw akray. Kaychaw rikanki mayqan murupaq temperatura allin kanqanta.'],
    question: ['¿Qué puedo sembrar en mi parcela?', '¿Chakrachaw imata tarpuy?'],
  },
  analytics: {
    name: 'Análisis',
    tip: ['Elige un experimento y un bloque de validación. Compara su curva con WRF y abre Diagnóstico espacial para localizar el error.', 'Huk modeluta akray. WRFwan tupachiy, mapachaw maychaw pantanqanta rikanaykipaq.'],
    question: ['¿Qué es WRF?', '¿Imataq WRF?'],
  },
  cooperativa: {
    name: 'Cooperativa',
    tip: ['Elige una comunidad y su zona alta. Pulsa una cifra de la tabla para abrir las fechas en que el modelo detectó u omitió el frío.', 'Markata, urqutapis akray. Huk yupayta ñitiy, mayqan hunaqchaw qasanqanta rikanaykipaq.'],
    question: ['¿Qué muestra este balance?', '¿Kay yupaykuna imata willan?'],
  },
};
const id = name => document.getElementById('guide-' + name);
const clean = words => words.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
const helpQuestion = ['¿Qué puedo hacer aquí?', 'Kaychaw imata rurashaq?'];
const knownQuestions = [helpQuestion, ...Object.values(sections).map(s => s.question), ...prompts,
  ...communities.flatMap(({ name }) => [
    [`¿Cómo estará el tiempo en ${name}?`, `¿${name}chaw imanawtaq kanqa?`],
    [`¿Y en ${name}?`, `¿${name}chawqa?`],
  ]),
  ['¿Y mañana?', '¿Warayqa?'],
];
const questionKey = text => clean(text).replace(/[¿?¡!.]/g, '').trim().replace(/\s+/g, ' ');

export function initPachaIA(getWeather) {
  const weatherAnswers = [createWeatherConversation(), createWeatherConversation()];
  const launch = id('launch'), panel = id('chat'), log = id('log'), input = id('input'), language = id('language');
  const stage = id('stage'), pet = id('pet'), note = id('note');
  const tip = id('tip'), tipText = id('tip-text');
  // Positions are fractions of the available travel, so both edges stay on screen.
  const placements = {inicio: [1, .82], planner: [0, .92], explorador: [1, .62],
    heladas: [0, .70], parcela: [1, .86], analytics: [1, .56], cooperativa: [0, .86]};
  let position = [1, 1], moved = false, drag = null, suppressClick = false;
  function place(x, y) {
    position = [x, y].map(value => Math.max(0, Math.min(1, value)));
    pet.style.setProperty('--x', position[0]);
    pet.style.setProperty('--y', position[1]);
  }
  function moveBy(origin, dx, dy) {
    const w = Math.max(1, stage.clientWidth - pet.offsetWidth);
    const h = Math.max(1, stage.clientHeight - pet.offsetHeight);
    place(origin[0] + dx / w, origin[1] + dy / h);
    moved = true;
  }
  launch.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    suppressClick = false;
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, origin:position};
    launch.setPointerCapture(e.pointerId);
  });
  launch.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!suppressClick && Math.hypot(dx, dy) < 5) return;
    suppressClick = true;
    moveBy(drag.origin, dx, dy);
  });
  launch.addEventListener('lostpointercapture', () => { drag = null; });
  const arrows = {ArrowLeft:[-24, 0], ArrowRight:[24, 0], ArrowUp:[0, -24], ArrowDown:[0, 24]};
  launch.addEventListener('keydown', e => {
    if (!arrows[e.key]) return;
    e.preventDefault();
    moveBy(position, ...arrows[e.key]);
  });
  id('dismiss').onclick = () => { note.hidden = true; launch.focus({preventScroll:true}); };
  let section, opener, lastGreeting;
  const historyBubbles = [];
  const pick = pair => pair[language.value === 'qu' ? 1 : 0];

  function display(message) {
    const {row, body, tag, texts, sources} = message;
    const translated = pick(texts);
    const content = translated ?? texts.find(value => value != null);
    const lang = translated != null ? language.value : texts[0] != null ? 'es' : 'qu';
    row.lang = lang === 'qu' ? 'qwh' : 'es';
    if (body.data !== content) body.data = content;
    if (tag && tag.textContent !== pick(sources)) tag.textContent = pick(sources);
  }
  function bubble(texts, own = false, sources = null) {
    const row = document.createElement('div');
    row.className = 'guide-bubble' + (own ? ' mine' : '');
    const tag = sources ? document.createElement('small') : null;
    if (tag) row.append(tag);
    const body = document.createTextNode('');
    row.append(body);
    const message = {row, body, tag, texts, sources};
    historyBubbles.push(message);
    display(message);
    log.append(row);
    log.scrollTop = log.scrollHeight;
  }
  function greet() {
    if (panel.hidden) return;
    if (lastGreeting !== section) {
      const heading = 'PachaIA · ' + section.name;
      bubble(section.welcome || section.tip, false, [heading, 'PachaIA · ' + inQuechua(section.name)]);
      lastGreeting = section;
    }
  }
  function submit(question, suggestion) {
    const text = question.trim();
    if (!text) return;
    const words = clean(text);
    const weather = getWeather();
    const translations = suggestion || knownQuestions.find(pair => pair.some(q => questionKey(q) === questionKey(text)));
    const questionTexts = translations ? [...translations] : [null, null];
    const matched = translations?.findIndex(q => questionKey(q) === questionKey(text));
    questionTexts[matched >= 0 ? matched : language.value === 'qu' ? 1 : 0] = text;
    bubble(questionTexts, true);
    input.value = '';
    let reply, source = [section.name, inQuechua(section.name)];
    if (/que (?:puedo hacer|estoy viendo|hago aqui)|como (?:se usa|uso esta)|imata rur/.test(words)) {
      reply = section.tip;
    } else if (/\bwrf\b/.test(words) && /que es|imataq|significa/.test(words)) {
      reply = ['WRF es la simulación meteorológica regional que usamos como referencia. En Análisis puedes comparar su temperatura con la de cada modelo para la misma celda y hora.', 'WRFqa kay suyupa tiempunta rikatsikuq modelumi. Yupaykuna rakichaw huk modelukunawan tupachiy.'];
    } else if (section === sections.cooperativa && /este balance|kay yupaykuna|cuantas madrugadas (?:aqui|hubo aqui)/.test(words)) {
      const field = key => document.getElementById('coop-' + key);
      reply = field('report').hidden ? section.tip : [
        `En ${field('place').value}, ${field('sector').value.toLowerCase()}, WRF registra ${field('total').textContent} madrugadas bajo cero ${originalText(field('caption'))} en ${field('fold').value} de 2024. Pulsa una cifra de AgroPacha E50 Final o GFS para ver las fechas.`,
        `${field('place').value}, ${inQuechua(field('sector').value)}: WRFchaw ${field('total').textContent} tutakuna 0 °C-pita mas tsiri. AgroPacha E50 Final utaq GFS yupayta ñitiy.`,
      ];
    } else if (/^(hola|buenos dias|buenas tardes|buenas noches|rimaykullayki)[!. ]*$/.test(words)) {
      reply = ['Hola, soy PachaIA. ' + section.tip[0], 'PachaIA kaa. ' + section.tip[1]];
    } else {
      const query = translations?.[0] || text;
      reply = [weatherAnswers[0](query, 'es', weather), weatherAnswers[1](query, 'qu', weather)];
      source = weather.state.forecast?.source === 'demo'
        ? ['Pronóstico · Datos simulados', 'Willakuy · Simulashqa yupaykuna']
        : ['Pronóstico regional', 'Suyupa willakuynin'];
    }
    bubble(reply, false, source);
    input.focus({preventScroll:true});
  }
  function update(view = document.body.dataset.view) {
    const next = sections[view] || sections.inicio;
    if (section !== next) {
      note.hidden = false;
      if (!moved) place(...(placements[view] || placements.inicio));
    }
    section = next;
    tipText.textContent = pick(section.tip);
    tip.setAttribute('aria-label', 'PachaIA · ' + tipText.textContent + ' · Abrir chat');
    tip.lang = language.value === 'qu' ? 'qwh' : 'es';
    id('view').textContent = section.name;
    input.placeholder = pick(['Escribe tu pregunta…', 'Kaychaw tapukuy…']);
    const choices = [section.question, helpQuestion];
    id('choices').replaceChildren(...choices.map(question => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = pick(question);
      btn.onclick = () => submit(pick(question), question);
      return btn;
    }));
    greet();
  }
  function open(from) {
    opener = from;
    panel.hidden = false;
    stage.hidden = true;
    launch.setAttribute('aria-expanded', 'true');
    greet();
    input.focus({preventScroll:true});
    log.scrollTop = log.scrollHeight;
  }
  function close() {
    panel.hidden = true;
    stage.hidden = false;
    launch.setAttribute('aria-expanded', 'false');
    (opener?.getClientRects().length ? opener : launch).focus({preventScroll:true});
  }
  launch.onclick = e => {
    if (!suppressClick || e.detail === 0) open(launch);
    suppressClick = false;
  };
  tip.onclick = () => open(tip);
  for (const link of document.querySelectorAll('[data-open-guide]')) link.onclick = () => open(link);
  id('close').onclick = close;
  panel.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  id('form').onsubmit = e => { e.preventDefault(); submit(input.value); };
  document.addEventListener('pacha:language', () => {
    historyBubbles.forEach(display);
    update();
  });
  function route() {
    update();
    if (location.hash === '#voz') {
      history.replaceState(null, '', '#inicio');
      open(launch);
    }
  }
  document.addEventListener('pacha:view', route);
  route();
}
