/* Soundeffekte (im Browser erzeugt, keine Dateien) und Sprachansagen. */
(function () {
'use strict';
const S = { sounds: true, speech: true, voice: '', clips: true, natural: true, hall: 'wenig' };
let ctx = null, keep = null, busy = 0;
/* iPad: Web-Töne laufen sonst wie Klingeltöne und sind im Stummmodus weg. Zwei Gegenmittel:
   Wiedergabe-Modus anfordern (neuere iPads) und eine stille Tonspur mitlaufen lassen (ältere). */
const RATE = 24000;
function wav(data, rate) {
  const n = data.length, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer), w = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
const silence = () => wav(new Float32Array(4000), 8000);
let carrier = null, speaker = null, mic = false, stale = false, talking = false, way = 'noch nichts gesprochen', raceWay = '', fxTrack = null;
function player(loop) {
  const a = document.createElement('audio');
  a.setAttribute('playsinline', ''); a.setAttribute('x-webkit-airplay', 'deny'); a.preload = 'auto'; a.loop = loop; a.src = silence();
  return a;
}
function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { /* ältere iPads */ } }
function unlock() {
  try {
    if (!ctx || ctx.state === 'closed') ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch (e) { ctx = null; }
}
function dropContext(old) { if (ctx === old) ctx = null; old.close().catch(() => {}); }
/* Nur bei einer echten Berührung: hier darf der Browser Ton freischalten */
function gesture() {
  if (!S.sounds && !S.speech) return;
  if (!mic) session('playback');
  if (stale && !talking) {                                    // iPad war aus oder die App im Hintergrund: alles frisch aufbauen
    stale = false;
    if (ctx) dropContext(ctx);
    if (carrier) carrier.pause();
    carrier = speaker = fxTrack = null;
  }
  unlock();
  if (!carrier) carrier = player(true);
  // beide Tonspuren einmal per Berührung starten, danach dürfen sie auch im Rennen ohne Tippen spielen
  if (!speaker) { speaker = player(false); speaker.play().catch(() => {}); }
  if (!fxTrack) { fxTrack = player(false); fxTrack.play().catch(() => {}); }
  renderFx();
  if (carrier.paused && !mic) carrier.play().catch(() => {});
  if (ctx) {                                                  // steht die Uhr, ist der Tonkanal tot, auch wenn er "running" meldet
    const old = ctx, t = old.currentTime;
    setTimeout(() => { if (ctx === old && !document.hidden && old.currentTime === t) stale = true; }, 1200);
  }
}
for (const e of ['touchend', 'pointerup', 'click', 'keydown']) document.addEventListener(e, gesture, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stale = true; if (carrier) carrier.pause(); } else if (ctx) { unlock(); if (carrier && !mic) carrier.play().catch(() => {}); }
});
window.addEventListener('pageshow', (e) => { if (e.persisted) stale = true; });
/* Fürs Mikrofon braucht das iPad einen anderen Modus */
function micMode(on) { mic = on; if (on) { if (carrier) carrier.pause(); session('play-and-record'); } else { session('playback'); if (carrier) carrier.play().catch(() => {}); } }
let out = null;                                 // Ziel, auf das die Effekte gerade geschrieben werden
function tone(freq, at, len, type = 'square', vol = 0.16) {
  const t = out.currentTime + at, o = out.createOscillator(), g = out.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.setValueAtTime(vol, t + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(out.destination);
  o.start(t); o.stop(t + len + 0.02);
}
const FX = {
  personal: () => { tone(880, 0, 0.1, 'triangle', 0.3); tone(1175, 0.1, 0.18, 'triangle', 0.3); },
  fastest: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.08, i === 3 ? 0.4 : 0.1, 'triangle', 0.35)),
  last: () => [0, 0.18, 0.36].forEach((t) => tone(1047, t, 0.12)),
  finish: () => [[523, 0, 0.14], [523, 0.16, 0.14], [523, 0.32, 0.14], [698, 0.48, 0.4], [880, 0.48, 0.4], [784, 0.92, 0.16], [1047, 1.1, 0.8], [698, 1.1, 0.8], [880, 1.1, 0.8]].forEach(([f, t, l]) => tone(f, t, l, 'square', 0.09)),
};
/* Effekte einmal vorab als Tonspur berechnen: laufen dann auch, wenn der Tonkanal stillsteht */
const fxUrl = {};
function renderFx() {
  if (renderFx.done) return;
  renderFx.done = true;
  for (const k of Object.keys(FX)) try {
    out = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 2.1 * RATE, RATE);
    FX[k]();
    out.startRendering().then((b) => { fxUrl[k] = wav(b.getChannelData(0), RATE); }).catch(() => {});
  } catch (e) { /* dann nur über den Tonkanal */ }
}
let fxClock = -1;
function play(name) {
  if (!S.sounds) return;
  unlock();
  const alive = ctx && ctx.state === 'running' && ctx.currentTime !== fxClock;
  if (ctx) fxClock = ctx.currentTime;
  if (!alive && fxTrack && fxUrl[name]) { fxTrack.src = fxUrl[name]; fxTrack.play().catch(() => {}); return; }
  if (ctx) try { out = ctx; FX[name](); } catch (e) { /* ohne Ton weiter */ }
}
/* Deutsche Stimmen, natürlichste zuerst. Die blechernen Eloquence-Stimmen (Eddy, Flo, Oma ...) landen hinten. */
const ROBOT = /eloquence|\b(eddy|flo|grandma|grandpa|gro(ß|ss)mutter|gro(ß|ss)vater|oma|opa|reed|rocko|sandy|shelley)\b/i;
const score = (v) => {
  const id = v.voiceURI + ' ' + v.name;
  if (/premium/i.test(id)) return 0;
  if (/enhanced|erweitert|natural|neural|siri/i.test(id)) return 1;
  if (ROBOT.test(id)) return 9;
  return /google/i.test(id) ? 2 : 3;
};
function voices() {
  if (!window.speechSynthesis) return [];
  return speechSynthesis.getVoices().filter((v) => /^de/i.test(v.lang)).sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}
const quality = (v) => ['Premium', 'Erweitert'][score(v)] || (score(v) === 9 ? 'Roboter' : 'Standard');
const voice = () => { const all = voices(); return all.find((v) => v.voiceURI === S.voice) || all[0]; };
let run = 0, live = null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/* MP3 -> Tondaten, unabhängig vom Tonkanal der Effekte */
let decoder = null;
function decode(bytes) {
  decoder = decoder || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, RATE);
  return decoder.decodeAudioData(bytes).then((b) => trim(b.getChannelData(0)));
}
/* Stille am Anfang und Ende (entsteht beim Komprimieren) abschneiden */
function trim(d) {
  let a = 0, z = d.length - 1;
  while (a < z && Math.abs(d[a]) < 0.012) a++;
  while (z > a && Math.abs(d[z]) < 0.012) z--;
  return d.slice(Math.max(0, a - 190), Math.min(d.length, z + 190));
}
/* Teile nahtlos aneinanderhängen und Hall wie aus Streckenlautsprechern dazumischen */
const HALL = { aus: 0, wenig: 0.45, mittel: 1, viel: 1.8 };
function mix(items) {
  let n = 0;
  for (const x of items) { x.at = n; n += x.data.length + Math.round((x.gap || 0.02) * RATE); }
  const dry = new Float32Array(n + RATE * 0.3), h = HALL[S.hall] ?? HALL.wenig;
  for (const x of items) dry.set(x.data, x.at);
  if (!h) return dry;
  const out = dry.slice();
  for (const [t, level] of [[0.07, 0.22], [0.145, 0.14], [0.23, 0.08]]) { const d = Math.round(t * RATE); for (let i = d; i < out.length; i++) out[i] += dry[i - d] * level * h; }
  return out;
}
/* Hauptweg: normale Tonspur, wie Musik. false = es kam wirklich nichts in Gang */
function playTrack(data) {
  return new Promise((done) => {
    if (!speaker) { done(false); return; }
    const el = speaker, url = wav(data, RATE), sec = data.length / RATE;
    let over = false;
    const end = (ok) => { if (over) return; over = true; el.onended = el.onerror = null; URL.revokeObjectURL(url); if (live === end) live = null; done(ok); };
    live = end;
    el.onended = () => end(true); el.onerror = () => end(false);
    el.src = url;
    el.play().catch(() => end(false));
    setTimeout(() => { if (!over && !(el.currentTime > 0)) { el.pause(); end(false); } }, 1500);
    setTimeout(() => end(true), sec * 1000 + 2500);
  });
}
/* Ersatzweg: Tonkanal der Effekte */
async function playChannel(data) {
  unlock();
  if (!ctx) return false;
  const t = ctx.currentTime; await wait(200);
  if (!ctx || ctx.state !== 'running' || ctx.currentTime === t) return false;
  const b = ctx.createBuffer(1, data.length, RATE), n = ctx.createBufferSource();
  b.getChannelData(0).set(data); n.buffer = b; n.connect(ctx.destination); n.start();
  live = () => { try { n.stop(); } catch (e) { /* schon zu Ende */ } };
  await wait(data.length / RATE * 1000);
  return true;
}
function took(w) { way = w; if (S.racing) raceWay = w; }
async function playData(data) {
  const me = run;
  if (await playTrack(data)) { took('Tonspur'); return true; }
  if (me !== run) return true;
  if (await playChannel(data)) { took('Effektkanal'); return true; }
  took('gesperrt');
  return false;
}
const fromPcm = (pcm) => Float32Array.from(pcm, (v) => v / 32768);
async function fetchPart(p) {
  if (p.pcm) return fromPcm(p.pcm);
  if (!p.file) return null;
  try { return await Promise.race([Voice.load(p.file), new Promise((_, no) => setTimeout(no, 4000))]); } catch (e) { return null; }
}
function speak(text) {
  return new Promise((done) => {
    if (!window.speechSynthesis) { done(); return; }
    const u = new SpeechSynthesisUtterance(text), v = voice();
    u.lang = 'de-DE'; if (v) u.voice = v;
    u.rate = 1;
    u.onend = u.onerror = done;
    keep = u;                                // sonst räumt Safari die Ansage zu früh weg
    speechSynthesis.speak(u);
    setTimeout(done, 2500 + text.length * 110);
  });
}
/* parts: Kennungen aus clips.js oder '@Name'. Gibt es keinen der festen Sätze als Aufnahme, spricht die Computerstimme text. */
function plan(text, parts) {
  if (parts && S.natural) return Voice.plan(parts, S.clips);
  if (!parts || !S.clips || !parts.some((p) => !'@#'.includes(p[0]) && Clips.has(p))) return [{ text }];
  const out = [];
  for (const p of parts.filter((x) => x[0] !== '#')) {
    const clip = Clips.get(p[0] === '@' ? Clips.nameId(p.slice(1)) : p), t = p[0] === '@' ? p.slice(1) : Clips.TEXT.get(p);
    if (clip) out.push({ pcm: clip.pcm });
    else if (out.length && out[out.length - 1].text) out[out.length - 1].text += ' ' + t;
    else out.push({ text: t });
  }
  return out;
}
function stop() {
  run++; clearTimeout(say.timer); busy = 0; talking = false;
  if (live) { if (speaker) speaker.pause(); live(true); live = null; }
  if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}
/* wichtig = laufende Ansage abbrechen; sonst entfällt die Ansage, wenn gerade gesprochen wird */
function say(text, important, delay = 0, parts = null) {
  if (!S.speech) return false;
  if (!important && Date.now() < busy) return false;
  stop();
  const me = ++run, list = plan(text, parts), loads = list.map(fetchPart);   // alles sofort laden
  busy = Date.now() + delay + 20000;
  say.timer = setTimeout(async () => {
    talking = true;
    const got = await Promise.all(loads);
    if (me !== run) return;
    for (let i = 0; i < list.length;) {
      const from = i, items = [];
      while (i < list.length && got[i]) { items.push({ data: got[i], gap: list[i].gap }); i++; }
      let words = '';
      if (items.length && !(await playData(mix(items)))) {
        if (me !== run) return;
        if (S.onBlocked) S.onBlocked();
        words = list.slice(from, i).map((p) => p.text || '').join(' ');
      }
      if (me !== run) return;
      while (i < list.length && !got[i]) { words += ' ' + (list[i].text || ''); i++; }
      if (words.trim()) { if (!items.length) took('Computerstimme'); await speak(words.trim()); }
      if (me !== run) return;
    }
    busy = 0; talking = false;
  }, Math.max(60, delay));
  return true;
}
if (window.speechSynthesis) speechSynthesis.getVoices();
window.Sound = Object.assign(S, { play, say, hush: stop, voices, quality, playClip: (pcm) => { stop(); playData(fromPcm(pcm)); }, decode, context: () => { unlock(); return ctx; }, micMode, status: () => 'Sprecher: ' + way + (raceWay ? ' (im Rennen: ' + raceWay + ')' : '') + ' · Effekte: ' + (ctx ? ctx.state : 'aus') + ' · ' + (navigator.audioSession ? navigator.audioSession.type : 'ohne Tonmodus') + ' · ' + (carrier && !carrier.paused ? 'Tonspur an' : 'Tonspur aus') });
})();
