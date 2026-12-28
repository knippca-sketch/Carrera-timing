/* Eigene Aufnahmen für die Ansagen: Liste der Sätze, Speicherung (IndexedDB) und Aufbereitung. */
(function () {
'use strict';
const RATE = 24000;
/* [Kennung, Satz, Hinweis] */
const GROUPS = [
  ['Rennen', [
    ['fastest', 'Neue schnellste Runde!', 'Begeistert. Danach folgt der Name.'],
    ['lead', 'übernimmt die Führung!', 'Aufgeregt. Davor kommt der Name, also mitten im Satz einsteigen.'],
    ['last', 'Letzte Runde!', 'Laut und dramatisch.'],
    ['ahead', 'ist in Führung!', 'Davor kommt der Name.'],
    ['win', 'gewinnt das Rennen!', 'Jubelnd. Davor kommt der Name.'],
    ['goal', 'ist im Ziel!', 'Davor kommt der Name. Nur wenn einer allein fährt.'],
    ['minute', 'Noch eine Minute!', 'Drängend.'],
    ['timeup', 'Die Zeit ist abgelaufen! Runde noch zu Ende fahren!', 'Klar und deutlich.'],
  ]],
  ['Turnier', [
    ['next', 'Nächstes Rennen!', 'Wie ein Stadionsprecher.'],
    ['r8', 'Viertelfinale!', ''],
    ['r4', 'Halbfinale!', ''],
    ['third', 'Rennen um Platz drei!', ''],
    ['final', 'Finale!', 'Ganz groß, das ist der Höhepunkt.'],
    ['vs', 'gegen', 'Kurz. Steht zwischen zwei Namen.'],
    ['reg1', 'Regler eins geht an', 'Stimme am Ende oben lassen, danach kommt der Name.'],
    ['reg2', 'Regler zwei geht an', 'Stimme am Ende oben lassen, danach kommt der Name.'],
    ['cupwin', 'gewinnt das Turnier! Herzlichen Glückwunsch!', 'Feierlich. Davor kommt der Name.'],
  ]],
  ['Nur bei Bedarf', [
    ['r16', 'Achtelfinale!', 'Ab neun Fahrern.'],
    ['reg3', 'Regler drei geht an', 'Nur wenn ihr Regler 3 im Turnier nutzt.'],
    ['reg4', 'Regler vier geht an', ''], ['reg5', 'Regler fünf geht an', ''], ['reg6', 'Regler sechs geht an', ''],
  ]],
];
const TEXT = new Map(GROUPS.flatMap(([, l]) => l.map(([id, t]) => [id, t])));
const nameId = (n) => '@' + n.trim().toLowerCase();
const store = new Map();                       // Kennung -> {id, label, pcm:Int16Array}

function db() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('carrera-clips', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction('clips', mode), q = fn(t.objectStore('clips'));
    t.oncomplete = () => { d.close(); ok(q && q.result); };
    t.onerror = t.onabort = () => { d.close(); no(t.error); };
  });
}
const ready = tx('readonly', (s) => s.getAll()).then((all) => all.forEach((c) => store.set(c.id, c))).catch(() => {});
async function put(id, label, pcm) { const c = { id, label, pcm }; await tx('readwrite', (s) => s.put(c)); store.set(id, c); }
async function remove(id) { await tx('readwrite', (s) => s.delete(id)); store.delete(id); }

/* Stille abschneiden, Lautstärke angleichen, auf 24 kHz mono bringen. null = nichts zu hören */
function prepare(data, rate) {
  const win = Math.round(rate / 100), n = Math.floor(data.length / win), lev = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * win; k < (i + 1) * win; k++) s += data[k] * data[k]; lev.push(Math.sqrt(s / win)); }
  const top = Math.max(0, ...lev);
  if (top < 0.004) return null;
  const loud = (v) => v > top * 0.07;
  const first = Math.max(0, lev.findIndex(loud) - 5), last = Math.min(n, n - [...lev].reverse().findIndex(loud) + 12);
  const part = data.subarray(first * win, last * win);
  let peak = 0; for (const v of part) peak = Math.max(peak, Math.abs(v));
  const len = Math.floor(part.length * RATE / rate), out = new Int16Array(len), step = rate / RATE;
  for (let i = 0; i < len; i++) {
    const a = Math.floor(i * step), b = Math.max(a + 1, Math.min(part.length, Math.floor((i + 1) * step)));
    let s = 0; for (let k = a; k < b; k++) s += part[k];
    const fade = Math.min(1, i / 200, (len - 1 - i) / 800);
    out[i] = Math.round(s / (b - a) / peak * 0.92 * Math.max(0, fade) * 32767);
  }
  return out;
}
const toB64 = (pcm) => { const b = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const fromB64 = (s) => new Int16Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);
window.Clips = {
  RATE, GROUPS, TEXT, nameId, ready, put, remove, prepare,
  get: (id) => store.get(id), has: (id) => store.has(id), names: () => [...store.values()].filter((c) => c.id[0] === '@').map((c) => c.label),
  dump: () => [...store.values()].map((c) => ({ id: c.id, label: c.label, pcm: toB64(c.pcm) })),
  async restore(list) { for (const c of list || []) if (typeof c.id === 'string' && (TEXT.has(c.id) || c.id[0] === '@')) await put(c.id, String(c.label || ''), fromB64(c.pcm)); },
};
})();
