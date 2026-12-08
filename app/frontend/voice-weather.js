import { communities, limaDate, limaDay, limaHour, number, sample } from './forecast.js';

import { conditionFor } from './daily-weather.js';
import { messages } from './quechua.js';
import { scoreCrops } from './parcel-atlas.js';

export const prompts = [
  ['¿Habrá helada esta noche?', '¿Kanan tuta qasankachu?'],
  ['¿Cómo estará el tiempo en Carhuaz?', '¿Carhuazchaw imanawtaq kanqa?'],
  ['¿Habrá mucho viento?', '¿Achka wayra kanqachu?'],
  ['¿Qué temperatura habrá mañana?', '¿Waray ayka gradu kanqa?'],
];

const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const hourShift = (date, hours) => new Date(Date.parse(date) + hours * 3_600_000).toISOString();
const digits = ['chusaq', 'huk', 'ishkay', 'kimsa', 'chusku', 'pichqa', 'suqta', 'qanchis', 'pusaq', 'isqun'];

function wholeNumber(value) {
  if (value < 10) return digits[value];
  if (value === 100) return 'patsak';
  const tens = Math.floor(value / 10);
  const remainder = value % 10;
  const base = tens === 1 ? 'chunka' : digits[tens] + ' chunka';
  return remainder ? base + ' ' + digits[remainder] + (/[aeiou]$/.test(digits[remainder]) ? 'yuq' : 'niyuq') : base;
}

export function quechuaSpeech(text) {
  return text
    .replaceAll('°C', 'gradu Celsius')
    .replaceAll('m/s', 'mitru sigundu')
    .replaceAll('%', 'pachakmanta')
    .replace(/(\d{2}):(\d{2})(?= ura)/g, (_, h, m) => wholeNumber(Number(h)) + (m === '00' ? '' : ' y ' + wholeNumber(Number(m)) + ' minutu'))
    .replace(/(-?)(\d+)(?:[.,](\d+))?/g, (match, negative, whole, fraction) => {
      if (Number(whole) > 100) return match;
      return (negative ? 'minusu ' : '') + wholeNumber(Number(whole)) +
        (fraction ? ' puntu ' + [...fraction].map(digit => digits[Number(digit)]).join(' ') : '');
    });
}

// Include common spellings produced by dictation and the Quechua locative suffix.
const towns = {
  huaraz: /\b(?:huaraz|huaras|waras|waraz)(?:chaw|pi)?\b/,
  carhuaz: /\b(?:carhuaz|carhuas|caruas|caruaz|carguas|karwas)(?:chaw|pi)?\b/,
  yungay: /\b(?:yungay|yungai|yunkay)(?:chaw|pi)?\b/,
  caraz: /\b(?:caraz|caras|qaras)(?:chaw|pi)?\b/,
  recuay: /\b(?:recuay|recuai|rikuway)(?:chaw|pi)?\b/,
};
const topics = {
  frost: /helad|escarcha|umbral|bajo cero|congel|qasa|ranra/,
  wind: /viento|ventos|ventarron|sopla|brisa|rafaga|wayi?ra|waira/,
  humidity: /humed|humedo|uqhu|uqu|rata/,
  temperature: /temperatura|grado|gradu|frio|calor|caliente|minima|maxima|termometro|tsiri|chiri|rupay/,
  rain: /lluv|llov|lluev|precipit|tamya|paran/,
  sky: /nube|nubos|nubl|despej|solead|pukuta/,
  crops: /cultiv|sembr|siembr|plantar|\bpapa\b|\bmaiz\b|quin[uoa]+|trigo|tarp[uio]|\bsara|\bkinwa|\btrigu/,
  watering: /regar|riego|regamos|riega|qarpa/,
};
const weatherSummary = /clima|tiempo|pronostico|resumen|panorama|condiciones|imanaw|que tal|como (?:esta|se (?:ve|viene)|va|amanec)/;
const weekdays = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const dayParts = {
  dawn: ['de madrugada', 'tutapa', 0, 6],
  morning: ['por la mañana', 'tutapay', 6, 12],
  afternoon: ['por la tarde', 'tardichaw', 12, 18],
  night: ['por la noche', 'tutachaw', 18, 30],
  day: ['', 'hunaq', 0, 24],
};

function readPeriod(words, previous, instant) {
  const hour = Number(limaHour(instant).slice(0, 2));
  const dated = words.replace(/(?:por|en|de) la manana/g, '');
  const weekday = weekdays.findIndex(name => dated.includes(name));
  const today = new Date(limaDay(instant) + 'T12:00:00Z').getUTCDay();
  const offset = /pasado manana/.test(dated) ? 2 : /manana|waray|wara/.test(dated) ? 1
    : /\bhoy\b|kanan hunaq/.test(dated) ? 0 : weekday >= 0 ? (weekday - today + 7) % 7 : undefined;
  const part = /madrugada/.test(words) ? 'dawn' : /(?:por|en|de) la manana|temprano/.test(words) ? 'morning'
    : /tarde/.test(words) ? 'afternoon' : /noche|tuta/.test(words) ? 'night' : undefined;
  const now = /\b(?:ahora|ahorita|kunan)\b/.test(words);
  const clock = words.match(/\ba (?:las|la) (\d{1,2})(?::(00))?\b(?!:)/);
  let at = clock ? Number(clock[1]) : null;
  if (clock && at <= 12 && /tarde|noche|p\.?\s?m\b/.test(words)) at = at % 12 + 12;
  if (clock && at === 12 && /madrugada|a\.?\s?m\b/.test(words)) at = 0;
  if (now) return { offset: 0, part: 'hour', at: hour };
  return {
    offset: offset ?? previous?.offset ?? 0,
    part: clock ? 'hour' : part || previous?.part || 'day',
    at: at ?? previous?.at ?? hour,
  };
}

function describe(topic, entries, { qu, source, limit, words, coldWindows }) {
  const say = (es, qa) => qu ? qa : es;
  const time = e => limaHour(e.date);
  const peak = (key, lowest = false) => entries.reduce((a, b) =>
    (lowest ? b.reading[key] < a.reading[key] : b.reading[key] > a.reading[key]) ? b : a);
  const value = (entry, key) => number(entry.reading[key]);
  const low = peak('temperature', true);
  const high = peak('temperature');
  const min = value(low, 'temperature'), max = value(high, 'temperature');
  const wind = peak('wind');
  const rh = entries.map(e => e.reading.humidity).filter(Number.isFinite);
  const humidity = rh.length ? Math.round(rh.reduce((a, b) => a + b, 0) / rh.length) : null;
  switch (topic) {
    case 'frost': {
      const windows = coldWindows(entries, limit);
      const count = windows.reduce((sum, span) => sum + span.hours, 0);
      const first = windows[0];
      return say((first ? `Hay ${count} h por debajo de ${limit} °C. La primera lectura bajo ese umbral es a las ${limaHour(first.start)}.` :
        `En las horas disponibles, la temperatura del aire se mantiene en ${limit} °C o más.`) +
        ` La mínima a 2 m es de ${min} °C a las ${time(low)}.`,
        (first ? `${limaHour(first.start)} uramanta ${limit} °C-pita mas tsirinqa.` : `Manam ${limit} °C-pita mas tsirichu.`) + ` ${time(low)} urata ${min} °C.`);
    }
    case 'wind': {
      const calm = /menos|calm|suave/.test(words);
      const e = calm ? peak('wind', true) : wind;
      const names = { N: 'norte', NE: 'noreste', E: 'este', SE: 'sureste', S: 'sur', SO: 'suroeste', O: 'oeste', NO: 'noroeste' };
      const direction = names[e.reading.direction];
      const measure = entries.length === 1 ? 'Viento' : calm ? 'Viento mínimo' : 'Viento máximo';
      return say(`${measure} de ${value(e, 'wind')} m/s (unos ${Math.round(e.reading.wind * 3.6)} km/h) a las ${time(e)}${direction ? ', desde el ' + direction : ''}.` +
        (/rafaga/.test(words) ? ' La serie mide viento a 10 m y carece de datos de ráfagas.' : ''),
        `Wayra ${value(e, 'wind')} m/s, ${time(e)} urata.`);
    }
    case 'humidity':
      if (humidity === null) return say('Faltan lecturas de humedad.', 'Manam uqhumanta willakuy kanchu.');
      return say(entries.length === 1 ? `La humedad relativa es del ${humidity} %.` :
        `La humedad relativa varía entre ${Math.round(Math.min(...rh))} y ${Math.round(Math.max(...rh))} %, con una media del ${humidity} %.`,
        `Wayrapa uqhunqa ${humidity} %.`);
    case 'rain':
    case 'sky': {
      const isRain = topic === 'rain';
      const field = isRain ? 'precipitationMmH' : 'cloudCoverPct';
      const available = source === 'demo' ? entries : entries.filter(e => Number.isFinite(e.reading[field]));
      if (!available.length) return say(`El pronóstico disponible no incluye ${isRain ? 'precipitación' : 'nubosidad'} para esas horas.`, 'Chaypaq manam willakuy kanchu.');
      const wet = available.filter(e => source === 'demo' ? conditionFor(e.reading, e.date, source).kind === 'rain' : e.reading.precipitationMmH > 0);
      if (isRain) return say(wet.length ? `Hay lluvia en ${wet.length} de ${available.length} lecturas. La primera es a las ${time(wet[0])}.` :
        'Las lecturas disponibles indican 0 mm/h de lluvia.', wet.length ? `${time(wet[0])} urata tamyanqa.` : 'Kay urakunachaw manam tamyanchu.');
      const e = available[Math.floor(available.length / 2)];
      const sky = conditionFor(e.reading, e.date, source);
      return say(`A las ${time(e)} la condición prevista es «${sky.label.toLowerCase()}».`,
        `${time(e)} urata: ${messages[sky.label] ?? sky.label}.`);
    }
    case 'watering':
      return say(`El tramo con menos viento tiene una lectura de ${value(peak('wind', true), 'wind')} m/s a las ${time(peak('wind', true))}. Para decidir el riego, comprueba también la humedad del suelo en tu parcela.`,
        `${time(peak('wind', true))} urata wayra ${value(peak('wind', true), 'wind')} m/s. Qarpanaykipaq allpata rikay.`);
    case 'crops': {
      const scores = scoreCrops(entries.map(e => e.reading.temperature));
      const label = crop => messages[crop.name] ?? crop.name;
      const named = scores.filter(crop => [crop.name, label(crop)].some(name => words.includes(normalize(name))));
      const ranked = (named.length ? named : scores).map(crop => `${qu ? label(crop) : crop.name} ${crop.percent} %`).join(', ');
      return say(`Porcentaje de horas dentro del rango térmico de cada cultivo: ${ranked}. El cálculo usa ${entries.length} lecturas y solo describe la temperatura del aire.`,
        `Kay urakunachaw, allin temperaturachaw: ${ranked}.`);
    }
    case 'temperature':
      return say(entries.length === 1 ? `La temperatura del aire a 2 m es de ${min} °C.` :
        `La mínima es de ${min} °C a las ${time(low)} y la máxima de ${max} °C a las ${time(high)}.`,
        `${time(low)} urata ${min} °C.` + (entries.length > 1 ? ` Aswan rupayqa ${max} °C, ${time(high)} urata.` : ''));
    default:
      return say(`Temperatura de ${min}${entries.length > 1 ? ' a ' + max : ''} °C, viento de hasta ${value(wind, 'wind')} m/s${humidity === null ? '' : ' y humedad media del ' + humidity + ' %'}.`,
        `${min} °C, aswan rupayqa ${max} °C. Wayra ${value(wind, 'wind')} m/s.` +
        (humidity === null ? '' : ` Wayrapa uqhunqa ${humidity} %.`));
  }
}

export function createWeatherConversation() {
  let last;
  return function answer(question, language, { state, parcel, threshold, coldWindows }) {
    const qu = language === 'qu';
    const say = (es, qa) => qu ? qa : es;
    const words = normalize(question);
    const frame = state.forecast?.frames[state.hour];
    if (!frame) return say('El pronóstico aún no está disponible.', 'Manaraq willakuy kanchu.');
    if (last?.frame !== frame || last?.selected !== state.place || last?.parcel !== parcel) last = null;
    const townsList = communities.map(p => p.name).join(', ');
    if (/que (?:lugares|ciudades|localidades)|cobertura/.test(words)) return say(`Puedes consultar ${townsList} o tu parcela guardada.`, townsList + '.');
    if (/datos (?:reales|simulados)|en vivo|tiempo real|de donde (?:sale|viene)n? (?:el (?:dato|pronostico)|los datos|es[ao]s? (?:datos?|valores?))|fuente/.test(words)) {
      return state.forecast.source === 'demo' ? say('Estás viendo un escenario simulado. La hora de referencia es la seleccionada en el Atlas. Para comparar con una estación, verifica el lugar y la hora de ambos datos.', 'Kay yupaykunaqa simulashqa.') :
        say(`La página usa el pronóstico regional del modelo ${state.forecast.modelVersion || ''}. Cada valor corresponde a una celda y a una hora del pronóstico.`, 'Kay willakuyqa modelupitam shamun.');
    }
    const places = communities.filter(p => towns[p.id].test(words));
    const myField = /parcela|chacra|chakra/.test(words);
    if (myField && !parcel) return say('Guarda tu parcela en «Mi parcela» para consultar ese punto. También puedes decirme una localidad.', 'Chakraykipa markanta willamay.');
    if (myField) places.push(parcel);
    // A location outside the available list should never silently use the map selection.
    if (!places.length && /\ben (?!la\b|el\b|mi\b|que\b|general\b|grados\b|km\b|metros\b|vivo\b|promedio\b|total\b|porcentaje\b)[a-z]+/.test(words)) {
      return say(`¿Qué localidad quieres consultar? Tengo datos para ${townsList} y para los puntos que guardes en «Mi parcela» dentro de la región.`, `May markachaw? ${townsList}.`);
    }
    const explicit = Object.keys(topics).filter(key => topics[key].test(words));
    const explain = /por que|que significa|que (?:es|mide) (?:el|la)|como (?:lo |se )?calcul/.test(words);
    if (explain) {
      const topic = explicit[0] || last?.intents[0];
      const notes = {
        frost: ['Para detectar frío, comparo cada temperatura del aire a 2 m con el umbral que elegiste. Si varias horas seguidas caen por debajo, aparecen juntas en Heladas. La temperatura en las hojas puede ser distinta.', 'Iskay mitruchaw temperaturata rikayku. Chakrachawqa hukman tikrakunman.'],
        wind: ['El viento se calcula a 10 m de altura. La velocidad indica qué tan rápido se mueve el aire y la dirección indica de dónde viene. Para hallar la hora más ventosa, comparo las velocidades del periodo.', 'Chunka mitruchaw wayrapa kallpanta rikayku.'],
        humidity: ['La humedad relativa indica cuán cerca está el aire de saturarse de vapor de agua a su temperatura actual. Para el promedio, uso las lecturas disponibles del periodo. Un valor alto por sí solo no confirma lluvia.', 'Kay yupayqa wayrapa uqhunmi.'],
        crops: ['Cuento las horas en que la temperatura cae dentro del rango de cada cultivo y divido por las horas con datos. Por ejemplo, 6 de 12 horas equivalen al 50 %. Para elegir qué sembrar también importan el suelo, el agua y la etapa del cultivo.', 'Allin temperaturayuq urakunata yupayku. Allpatapis, yakutapis rikay.'],
        temperature: ['La mínima y la máxima son las lecturas más fría y más cálida del periodo en la celda de la localidad. El modelo representa la temperatura del aire a 2 metros.', 'Iskay mitruchaw temperaturata rikayku.'],
      };
      if (notes[topic]) return say(...notes[topic]);
    }
    const continuation = /^[¿¡\s]*(?:y\b|entonces\b|tambien\b)/.test(words);
    const detail = /^(?:[¿\s]*)(?:y )?(?:a que hora|cuando|cuant[oa]s?(?: horas)?|hasta que hora|alli|alla|ahi)[?\s]*$/.test(words);
    const timeMention = /\b(?:hoy|ahora|ahorita|manana|noche|madrugada|tarde|waray|tuta|kunan)\b|a (?:las|la) \d/.test(words) || weekdays.some(d => words.includes(d));
    const summary = weatherSummary.test(words);
    let intents = explicit;
    if (!intents.length) {
      if (last && (places.length || timeMention || detail) && !/resumen|clima|tiempo|pronostico|imanawtaq/.test(words)) intents = last.intents;
      else if (places.length || summary || timeMention) intents = ['summary'];
      else return say('Puedes pedirme un resumen, comparar el tiempo de dos localidades o preguntar por lluvia, riego y cultivos. Por ejemplo, «¿Dónde hará más frío, en Huaraz o en Carhuaz?».', 'Tsirimanta, wayramanta, tamyamanta, chakramanta tapukuy.');
    }
    const follow = continuation || !explicit.length && !summary;
    const period = readPeriod(words, follow ? last?.period : null, frame.validAt);
    const targets = places.length ? places : last?.places || [state.place];
    const startDate = limaDay(hourShift(frame.validAt, period.offset * 24));
    const midnight = Date.parse(startDate + 'T00:00:00-05:00');
    const [spanish, quechua, start, end] = period.part === 'hour' ? ['', '', period.at, period.at + 1] : dayParts[period.part];
    const frames = state.forecast.frames.filter(item => {
      const h = (Date.parse(item.validAt) - midnight) / 3600000;
      return h >= start && h < end;
    });
    const label = limaDate(new Date(midnight).toISOString()).replace(/\.$/, '');
    const when = period.part === 'hour' ? `${String(period.at).padStart(2, '0')}:00` : say(spanish, quechua);
    const detailWords = explicit.length ? words : last?.detailWords || words;
    const rankings = [];
    const answers = targets.map(place => {
      const entries = frames.map(item => ({ date: item.validAt, reading: sample(item.regional, place) })).filter(e => e.reading);
      const limit = place === parcel && Number.isFinite(parcel?.threshold) ? parcel.threshold : threshold();
      const header = qu ? `${place.name}-chaw · ${startDate}, ${when || 'hunaq'}.` : `${place.name} · ${label}${when ? ', ' + when : ''}.`;
      if (!entries.length) return header + ' ' + say('No hay lecturas para ese periodo.', 'Manam willakuy kanchu.');
      if (targets.length > 1 && intents.length === 1 && !/menos viento/.test(detailWords)) {
        const topic = intents[0];
        const key = { frost: 'temperature', temperature: 'temperature', wind: 'wind', humidity: 'humidity' }[topic];
        const values = entries.map(e => e.reading[key]).filter(Number.isFinite);
        if (values.length) {
          const lowest = key === 'temperature' && !/calor|caliente|maxima/.test(detailWords);
          const reading = lowest ? Math.min(...values) : Math.max(...values);
          const title = lowest ? say('La temperatura más baja','Aswan tsiri') : {
            temperature: say('La temperatura más alta','Aswan quñu'),
            wind: say('El viento más intenso','Aswan sinchi wayra'),
            humidity: say('La humedad máxima','Aswan uqu')
          }[key];
          rankings.push({ place, reading, lowest, title, unit: { temperature: '°C', wind: 'm/s', humidity: '%' }[key] });
        }
      }
      return header + ' ' + intents.map(topic => describe(topic, entries, { qu, source: state.forecast.source, limit, words: detailWords, coldWindows })).join(' ');
    });
    if (rankings.length === targets.length && rankings.length > 1) {
      rankings.sort((a, b) => a.lowest ? a.reading - b.reading : b.reading - a.reading);
      const best = rankings[0];
      const names = rankings.filter(x => number(x.reading) === number(best.reading)).map(x => x.place.name);
      answers.unshift(say(`${best.title} se registra en ${names.join(' y ')}: ${number(best.reading)} ${best.unit}.`,
        `${names.join(', ')}: ${best.title}, ${number(best.reading)} ${best.unit}.`));
    }
    last = { intents, detailWords, places: targets, period, selected: state.place, parcel, frame };
    return answers.join('\n\n');
  };
}
