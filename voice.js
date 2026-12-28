/* Fertige Ansagen (künstlich erzeugte Stimme) aus dem Ordner stimme/. Geladen wird nur, was gebraucht wird. */
(function () {
'use strict';
const PHRASES = ['fastest', 'lead', 'last', 'ahead', 'win', 'goal', 'minute', 'timeup', 'next', 'r16', 'r8', 'r4', 'third', 'final', 'vs', 'cupwin', 'reg1', 'reg2', 'reg3', 'reg4', 'reg5', 'reg6'];
const WHOLE = ['fastest', 'lead', 'ahead', 'win'];          // als ganzer Satz mit Namen vorhanden
const cache = new Map();
let names = new Set();
const ready = fetch('stimme/names.json').then((r) => r.json()).then((l) => { names = new Set(l); }).catch(() => {});
const slug = (n) => n.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z0-9]/g, '');
function load(path) {
  if (!cache.has(path)) {
    const p = fetch('stimme/' + path + '.mp3').then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((b) => Sound.context().decodeAudioData(b));
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return cache.get(path);
}
/* Bausteine -> Liste von {file} | {pcm} | {text}. Eigene Aufnahmen gehen vor. */
function plan(parts, own) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], q = parts[i + 1] || '';
    const mine = (x) => own && Clips.get(x[0] === '@' ? Clips.nameId(x.slice(1)) : x);
    const name = p[0] === '@' ? p : q[0] === '@' ? q : null, phrase = p === name ? q : p;
    if (name && WHOLE.includes(phrase) && (p === name) === (phrase !== 'fastest') && names.has(slug(name.slice(1))) && !mine(name) && !mine(phrase)) {
      out.push({ file: `s/${slug(name.slice(1))}-${phrase}`, text: p === name ? `${name.slice(1)} ${Clips.TEXT.get(phrase)}` : `${Clips.TEXT.get(phrase)} ${name.slice(1)}` });
      i++; continue;
    }
    if (p[0] === '#') {                                                // Rundenzeit in ms
      const [s, h] = (Number(p.slice(1)) / 1000).toFixed(2).split('.');
      if (s.length === 1 && s >= '3') out.push({ file: 't/' + s + h, text: `${s} Komma ${h[0]}, ${h[1]}` });   // 3,00 bis 9,99 in einem Zug
      else if (Number(s) >= 2 && Number(s) <= 60) out.push({ file: 'z/' + Number(s), text: s }, { file: 'k/' + h, text: `Komma ${h[0]}, ${h[1]}` });
      continue;
    }
    // kleine Atempausen nur dort, wo ein neuer Satz beginnt
    const gap = ['next', 'r16', 'r8', 'r4', 'third', 'final'].includes(p) || (p[0] === '@' && /^reg/.test(q)) ? 0.35 : p === 'last' ? 0.15 : 0.02;
    if (mine(p)) { out.push({ pcm: mine(p).pcm, gap }); continue; }
    if (p[0] === '@') { const n = p.slice(1); out.push(names.has(slug(n)) ? { file: 'n/' + slug(n), text: n, gap } : { text: n }); continue; }
    out.push({ file: 'p/' + p, text: Clips.TEXT.get(p), gap });
  }
  return out;
}
/* Vor dem Rennen laden, damit nichts stockt; Zeiten kommen bei Bedarf dazu */
async function preload(who) {
  await ready;
  const files = [...PHRASES.map((p) => 'p/' + p), ...who.map(slug).filter((n) => names.has(n)).flatMap((n) => ['n/' + n, ...WHOLE.map((w) => `s/${n}-${w}`)])];
  for (let i = 0; i < files.length; i += 6) await Promise.all(files.slice(i, i + 6).map((f) => load(f).catch(() => {})));
}
window.Voice = { load, plan, preload, ready, knows: (n) => names.has(slug(n)) };
})();
