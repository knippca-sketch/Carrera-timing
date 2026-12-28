/* Soundeffekte (im Browser erzeugt, keine Dateien) und Sprachansagen. */
(function () {
'use strict';
const S = { sounds: true, speech: true, voice: '', };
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
/* wichtig = laufende Ansage abbrechen; sonst entfällt die Ansage, wenn gerade gesprochen wird */
function say(text, important, delay = 0) {
  if (!S.speech || !window.speechSynthesis) return false;
  if (!important && Date.now() < busy) return false;
  busy = Date.now() + delay + 900 + text.length * 75;
  if (important) speechSynthesis.cancel();
  clearTimeout(say.timer);
  say.timer = setTimeout(() => {
    const u = new SpeechSynthesisUtterance(text), v = voice();
    u.lang = 'de-DE'; if (v) u.voice = v;
    u.rate = 1;
    u.onend = () => { busy = 0; };
    keep = u;                              // sonst räumt Safari die Ansage zu früh weg
    speechSynthesis.speak(keep);
  }, Math.max(60, delay));
  return true;
}
function hush() { clearTimeout(say.timer); busy = 0; if (window.speechSynthesis) speechSynthesis.cancel(); }
if (window.speechSynthesis) speechSynthesis.getVoices();
window.Sound = Object.assign(S, { play, say, hush, voices, quality });
})();
