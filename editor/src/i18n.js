// Sprache der Oberfläche. Der Quelltext bleibt deutsch; auf Englisch übersetzt ein Beobachter jeden Text, der im Fenster erscheint.
// Eigene Inhalte (Projektname, Clipnamen, Untertitel) stehen in Elementen mit der Klasse notranslate oder .cap und bleiben unberührt.
import { PATTERNS, WORDS } from './english.js';

let lang = 'de';
export const missing = new Set(); // für den Test: was noch keine Übersetzung hat
const cache = new Map();

/** Übersetzt einen ganzen Text; Unbekanntes bleibt stehen. */
export function translate(text) {
  const key = text.trim(); if (!key || !/\p{L}{2}/u.test(key)) return number(text);
  if (cache.has(key)) return text.replace(key, () => cache.get(key));
  const out = lookup(key); if (out == null) { missing.add(key); return text; }
  if (cache.size > 4000) cache.clear(); cache.set(key, out);
  return text.replace(key, () => out);
}
/** Dezimalkomma wird Punkt, aber nur in reinen Zahlenangaben. */
const number = (t) => (/^\s*[-−+]?\d+,\d+\s*(?:s|%|×|°|dB|px|Hz)?\s*$/.test(t) ? t.replace(',', '.') : t);
function lookup(key) {
  if (WORDS[key] != null) return WORDS[key];
  for (const [re, to] of PATTERNS) { const m = re.exec(key); if (m) return typeof to === 'function' ? to(...m.slice(1).map((x) => x ?? '')) : to.replace(/\$(\d)/g, (_, i) => m[i] ?? ''); }
  const tail = /^(.+) \(([^()]+)\)$/.exec(key); // „Löschen (Entf)": das Kürzel ist schon in der richtigen Sprache
  if (tail && WORDS[tail[1]] != null) return `${WORDS[tail[1]]} (${WORDS[tail[2]] ?? tail[2]})`;
  return null;
}
export const word = (t) => lookup(t) ?? t;
/** Für Texte, die ins Projekt geschrieben werden, etwa der Vorgabetext eines neuen Titels. */
export const T = (text) => (lang === 'en' ? word(text) : text);

const SKIP = '.notranslate,.cap,script,style,textarea,.keepde', ATTRS = ['title', 'placeholder', 'aria-label'], done = new WeakMap(), doneAttr = new WeakMap();
function text(node) {
  if (done.get(node) === node.data || node.parentElement?.closest(SKIP)) return;
  const box = node.parentElement; if (box?.tagName === 'OPTION' && !box.hasAttribute('value')) box.value = node.data.trim(); // der Wert bleibt deutsch, nur die Anzeige wechselt
  const out = translate(node.data); done.set(node, out); if (out !== node.data) node.data = out;
}
function attrs(el) {
  if (el.closest('.notranslate')) return;
  for (const a of ATTRS) { const v = el.getAttribute(a); if (!v) continue; const seen = doneAttr.get(el) ?? {}; if (seen[a] === v) continue; const out = translate(v); seen[a] = out; doneAttr.set(el, seen); if (out !== v) el.setAttribute(a, out); }
}
export function sweep(root) {
  if (root.nodeType === 3) return text(root); if (root.nodeType !== 1 || root.matches('script,style')) return;
  attrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? text(n) : attrs(n);
}
export function startI18n(next) {
  lang = next; document.documentElement.lang = lang; if (lang !== 'en') return;
  window.translate = word;
  const say = window.confirm.bind(window); window.confirm = (t) => say(word(t));
  sweep(document.body);
  new MutationObserver((list) => { for (const m of list) { if (m.type === 'childList') m.addedNodes.forEach(sweep); else if (m.type === 'characterData') text(m.target); else attrs(m.target); } }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
