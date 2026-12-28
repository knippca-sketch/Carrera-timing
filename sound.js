/* Soundeffekte (im Browser erzeugt, keine Dateien) und Sprachansagen. */
(function () {
'use strict';
const S = { sounds: true, speech: true, voice: '', clips: true, natural: true, hall: 'wenig' };
let ctx = null, keep = null, busy = 0;
function unlock() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') ctx.resume();
  } catch (e) { ctx = null; }
}
document.addEventListener('pointerdown', unlock);
document.addEventListener('click', unlock);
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
      if (b) { at = schedule(b, at) + (list[i].gap || 0.02); continue; }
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
window.Sound = Object.assign(S, { play, say, hush: stop, voices, quality, playClip: (pcm) => { stop(); unlock(); if (ctx) schedule(pcmBuffer(pcm), 0); }, context: () => { unlock(); return ctx; } });
})();
