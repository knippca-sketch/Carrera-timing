/* Soundeffekte (im Browser erzeugt, keine Dateien) und Sprachansagen. */
(function () {
'use strict';
const S = { sounds: true, speech: true, voice: '', clips: true, natural: true, hall: 'wenig' };
let ctx = null, keep = null, busy = 0;
/* iPad: Web-Töne laufen sonst wie Klingeltöne und sind im Stummmodus weg. Zwei Gegenmittel:
   Wiedergabe-Modus anfordern (neuere iPads) und eine stille Tonspur mitlaufen lassen (ältere). */
function silence() {
  const n = 4000, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer), w = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
let carrier = null, spare = null, mic = false;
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
/* Nur bei einer echten Berührung: hier darf der Browser Ton freischalten */
function gesture() {
  if (!S.sounds && !S.speech) return;
  if (!mic) session('playback');
  unlock();
  if (!carrier) { carrier = player(true); spare = player(false); spare.play().catch(() => {}); }
  if (carrier.paused && !mic) carrier.play().catch(() => {});
  if (ctx && ctx.state !== 'running') {                       // hängt der Ton, beim nächsten Tippen neu aufbauen
    const old = ctx;
    setTimeout(() => { if (ctx === old && old.state !== 'running') { ctx = null; old.close().catch(() => {}); } }, 1500);
  }
}
for (const e of ['touchend', 'pointerup', 'click', 'keydown']) document.addEventListener(e, gesture, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (carrier) carrier.pause(); } else if (ctx) { unlock(); if (carrier && !mic) carrier.play().catch(() => {}); }
});
/* Fürs Mikrofon braucht das iPad einen anderen Modus */
function micMode(on) { mic = on; if (on) { if (carrier) carrier.pause(); session('play-and-record'); } else { session('playback'); if (carrier) carrier.play().catch(() => {}); } }
/* Ersatzweg ohne Web Audio: die Datei als normale Tonspur abspielen */
function playSpare(file) {
  return new Promise((done) => {
    if (!spare) { done(false); return; }
    spare.onended = () => done(true); spare.onerror = () => done(false);
    spare.src = 'stimme/' + file + '.mp3';
    spare.play().catch(() => done(false));
    setTimeout(() => done(true), 7000);
  });
}
const running = () => !!ctx && ctx.state === 'running';
function tone(freq, at, len, type = 'square', vol = 0.16) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.setValueAtTime(vol, t + len * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(ctx.destination);
  o.start(t); o.stop(t + len + 0.02);
}
const FX = {
  light: () => tone(440, 0, 0.22),
  go: () => { tone(880, 0, 0.7); tone(1320, 0, 0.7, 'triangle'); },
  personal: () => { tone(880, 0, 0.1, 'triangle', 0.3); tone(1175, 0.1, 0.18, 'triangle', 0.3); },
  fastest: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.08, i === 3 ? 0.4 : 0.1, 'triangle', 0.35)),
  last: () => [0, 0.18, 0.36].forEach((t) => tone(1047, t, 0.12)),
  finish: () => [[523, 0, 0.14], [523, 0.16, 0.14], [523, 0.32, 0.14], [698, 0.48, 0.4], [880, 0.48, 0.4], [784, 0.92, 0.16], [1047, 1.1, 0.8], [698, 1.1, 0.8], [880, 1.1, 0.8]].forEach(([f, t, l]) => tone(f, t, l, 'square', 0.09)),
};
function play(name) {
  if (!S.sounds) return;
  unlock();
  if (ctx) try { FX[name](); } catch (e) { /* ohne Ton weiter */ }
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
let run = 0, live = [], bus = null;
/* Hall wie aus Streckenlautsprechern: drei kurze Echos, live gemischt und im Fahrerlager einstellbar */
const HALL = { aus: 0, wenig: 0.45, mittel: 1, viel: 1.8 };
function output() {
  if (!bus || bus.context !== ctx) {
    bus = ctx.createGain(); bus.connect(ctx.destination);
    bus.taps = [[0.07, 0.22], [0.145, 0.14], [0.23, 0.08]].map(([t, level]) => {
      const d = ctx.createDelay(0.5), g = ctx.createGain();
      d.delayTime.value = t; bus.connect(d); d.connect(g); g.connect(ctx.destination);
      return { g, level };
    });
  }
  bus.taps.forEach((x) => { x.g.gain.value = x.level * (HALL[S.hall] ?? HALL.wenig); });
  return bus;
}
/* Stille am Anfang und Ende (entsteht beim Komprimieren) überspringen */
function edges(b) {
  if (!b.cut) {
    const d = b.getChannelData(0); let a = 0, z = d.length - 1;
    while (a < z && Math.abs(d[a]) < 0.012) a++;
    while (z > a && Math.abs(d[z]) < 0.012) z--;
    const pad = Math.round(b.sampleRate * 0.008);
    a = Math.max(0, a - pad); z = Math.min(d.length, z + pad);
    b.cut = { from: a / b.sampleRate, len: Math.max(0.03, (z - a) / b.sampleRate) };
  }
  return b.cut;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/* Startet b genau zur Zeit at (Uhr des Audiosystems) und liefert, wann es endet */
function schedule(b, at) {
  const c = edges(b), t = Math.max(at, ctx.currentTime + 0.03), n = ctx.createBufferSource();
  n.buffer = b; n.connect(output()); n.start(t, c.from, c.len);
  live.push(n); n.onended = () => { live = live.filter((x) => x !== n); };
  return t + c.len;
}
function pcmBuffer(pcm) {
  const b = ctx.createBuffer(1, pcm.length, Clips.RATE), d = b.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
  return b;
}
async function fetchPart(p) {
  if (p.text && !p.file) return null;
  unlock();
  if (!ctx) return null;
  if (p.pcm) return pcmBuffer(p.pcm);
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
  run++; clearTimeout(say.timer); busy = 0;
  live.forEach((n) => { try { n.stop(); } catch (e) { /* schon zu Ende */ } }); live = [];
  if (spare) spare.pause();
  if (window.speechSynthesis) speechSynthesis.cancel();
}
/* wichtig = laufende Ansage abbrechen; sonst entfällt die Ansage, wenn gerade gesprochen wird */
function say(text, important, delay = 0, parts = null) {
  if (!S.speech) return false;
  if (!important && Date.now() < busy) return false;
  if (important) stop();
  const me = ++run, list = plan(text, parts), loads = list.map(fetchPart);   // alles sofort laden
  busy = Date.now() + delay + 20000;
  say.timer = setTimeout(async () => {
    let at = 0;                                                             // Ende des letzten Teils
    for (let i = 0; i < list.length; i++) {
      const b = await loads[i];
      if (me !== run) return;
      if (!running()) { unlock(); await wait(250); if (me !== run) return; }
      if (!running() && list[i].file && await playSpare(list[i].file)) { if (me !== run) return; continue; }
      if (me !== run) return;
      if (b && running()) { at = schedule(b, at) + (list[i].gap || 0.02); continue; }
      if (ctx && at > ctx.currentTime) await wait((at - ctx.currentTime) * 1000);
      if (me !== run) return;
      await speak(list[i].text || '');
      if (me !== run) return;
    }
    if (ctx && at > ctx.currentTime) await wait((at - ctx.currentTime) * 1000);
    if (me === run) busy = 0;
  }, Math.max(60, delay));
  return true;
}
if (window.speechSynthesis) speechSynthesis.getVoices();
window.Sound = Object.assign(S, { play, say, hush: stop, voices, quality, playClip: (pcm) => { stop(); unlock(); if (ctx) schedule(pcmBuffer(pcm), 0); }, context: () => { unlock(); return ctx; }, micMode, status: () => (ctx ? ctx.state : 'aus') + ' · ' + (navigator.audioSession ? navigator.audioSession.type : 'ohne Tonmodus') + ' · ' + (carrier && !carrier.paused ? 'Tonspur an' : 'Tonspur aus') });
})();
