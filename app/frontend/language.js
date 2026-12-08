import { messages, formats } from './quechua.js';

const key = 'agropacha-language';
const attributes = ['title', 'placeholder', 'alt', 'aria-label', 'aria-valuetext'];
const skip = 'script,style,[translate="no"],#guide-log .guide-bubble,#guide-choices button,#guide-tip-text,#visit-site option,#parcel-saved option:not([value=""]),option[data-custom]';
const originals = new WeakMap();
const weekdays = {domingo:'Dumingu', lunes:'Lunis', martes:'Martis', miércoles:'Mirkulis', jueves:'Huwis', viernes:'Wirnis', sábado:'Sawadu'};
const months = ['ene','feb','mar','abr','may','jun','jul','ago','set','oct','nov','dic'];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const patterns = Object.entries(formats).sort(([a],[b]) => b.length-a.length).map(([pattern, replacement]) => {
  const pieces = pattern.split(/\{\d+\}/).map(escape);
  return [new RegExp('^' + pieces.join('(.+?)') + '$', 'u'), replacement];
});
let active = 'es';
try { if (localStorage.getItem(key) === 'qu') active = 'qu'; } catch {}

export function inQuechua(text) {
  if (!text || !/[a-záéíóúñ]/iu.test(text)) return text;
  if (Object.hasOwn(messages, text)) return messages[text];
  if (/^\d+ de \d+$/.test(text)) return text.replace(' de ', ' / ');
  if (text.includes(' · ') && !text.startsWith('Pronóstico del ')) {
    return text.split(/\s+·\s+/u).map(inQuechua).join(' · ');
  }
  if (text.includes('. Mínima ')) return text.split(/(?<=\.) (?=Mínima )/u).map(inQuechua).join(' ');
  if (text.includes(', Condición a las ')) return text.split(', ').map(inQuechua).join(', ');
  const label = 'Ver pronóstico por hora de ';
  if (text.startsWith(label)) return formats[label+'{0}'].replace('{0}', () => text.slice(label.length));
  // Keep full sentences together before resolving their date or metric fields.
  for (const [pattern, replacement] of patterns) {
    const found = text.match(pattern);
    if (found) return replacement.replace(/\{(\d+)\}/g, (_, i) => inQuechua(found[Number(i)+1]));
  }
  const sentences = text.split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  if (sentences.length > 1) return sentences.map(inQuechua).join(' ');
  const shortDay = Object.keys(weekdays).find(d => text.toLowerCase() === d.slice(0,3));
  if (shortDay) return weekdays[shortDay].slice(0,3);
  return text.replace(/\b(domingo|lunes|martes|miércoles|jueves|viernes|sábado)\b/giu, word => weekdays[word.toLowerCase()])
    .replace(/\b(\d{1,2})\s+(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|set|sep|oct|nov|dic)\b\.?/giu, (_, day, month) =>
      day.padStart(2,'0') + '/' + String(month === 'sep' ? 9 : months.indexOf(month.toLowerCase())+1).padStart(2,'0'));
}
export const localText = text => active === 'qu' ? inQuechua(text) : text;

// Remember the original per node and per attribute. A later render can replace either.
function field(node, attr) {
  const raw = attr ? node.getAttribute(attr) : node.data;
  if (!raw || !raw.trim()) return;
  const records = originals.get(node);
  const previous = records?.get(attr);
  const source = previous?.shown === raw ? previous.source : raw;
  const shown = active === 'qu' ? source.replace(/\S(?:[\s\S]*\S)?/u, inner => inQuechua(inner.replace(/\s+/gu, ' '))) : source;
  if (shown !== raw) {
    if (attr) node.setAttribute(attr, shown);
    else node.data = shown;
  }
  if (shown === source) records?.delete(attr);
  else {
    const fields = records || new Map();
    fields.set(attr,{source, shown});
    if (!records) originals.set(node, fields);
  }
}
export function originalText(element) {
  const node = element.firstChild;
  return originals.get(node)?.get(null)?.source ?? element.textContent;
}
function visit(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (!node.parentElement?.closest(skip)) field(node,null);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.closest(skip)) return;
  // Options without an explicit value otherwise change their application ID along with their label.
  if (node.tagName === 'OPTION' && !node.hasAttribute('value')) node.value = node.text;
  for (const attr of attributes) if (node.hasAttribute(attr)) field(node,attr);
  for (const child of node.childNodes) visit(child);
}
const observer = new MutationObserver(changes => {
  if (active !== 'qu') return;
  for (const change of changes) {
    if (!change.target.isConnected) continue;
    if (change.type === 'childList') {
      for (const node of change.addedNodes) if (node.isConnected) visit(node);
    } else if (change.type === 'characterData') visit(change.target);
    else if (!change.target.closest(skip)) field(change.target, change.attributeName);
  }
});
const select = document.getElementById('site-language');
const chat = document.getElementById('guide-language');
const validation = new Set();
document.addEventListener('invalid', event => {
  const input = event.target;
  if (active !== 'qu' || !input.validity || (input.validity.customError && !validation.has(input))) return;
  const error = input.validity;
  let message = 'Kay qillqayta rikapay.';
  if (error.badInput) message = 'Huk yupayta qillqay.';
  else if (error.valueMissing) message = 'Kayta huntatsiy.';
  else if (error.rangeUnderflow) message = input.min + '-pita hananman akray.';
  else if (error.rangeOverflow) message = input.max + '-pita uranman akray.';
  input.setCustomValidity(message);
  validation.add(input);
}, true);
document.addEventListener('input', ({target}) => {
  if (validation.delete(target)) target.setCustomValidity('');
});
function apply(value) {
  for (const input of validation) input.setCustomValidity('');
  validation.clear();
  active = value === 'qu' ? 'qu' : 'es';
  document.documentElement.lang = active === 'qu' ? 'qwh' : 'es';
  select.value = active;
  chat.value = active;
  visit(document.body);
  const nav = document.querySelector('#section-menu [aria-current]');
  if (nav) document.title = nav.textContent + ' · AgroPacha';
  document.dispatchEvent(new Event('pacha:language'));
}
function choose(event) {
  apply(event.currentTarget.value);
  try { localStorage.setItem(key,active); } catch {}
}
select.addEventListener('change',choose);
chat.addEventListener('change',choose);
apply(active);
observer.observe(document.body,{subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:attributes});
