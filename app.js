(function () {
'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (ms) => (ms == null ? '–' : (ms / 1000).toFixed(3));
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const COLORS = ['#e10600', '#1e6bff', '#ffd000', '#19c37d', '#ff7a00', '#e8e8ee'];
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert('Speichern nicht möglich. Bitte im Archiv exportieren und alte Rennen löschen.'); return false; } };

const cfg = Object.assign({
  mode: 'laps', laps: 10, minutes: 5, track: '', useCu: true, sounds: true, speech: true, voice: '', clips: true, natural: true, hall: 'wenig',
  drivers: COLORS.map((color, i) => ({ address: i, name: '', car: '', color, photo: '', active: false })),
}, load('ct.cfg', {}));
/* Fahrzeuge: feste Vorlagen, eigene kommen dazu */
const CARS = [
  { id: 'audi-8', name: '#8 Audi R8 LMS GT3 evo II', photo: 'cars/audi-8.jpg?v=2', color: '#1e3cff' },
  { id: 'porsche-75', name: '#75 Porsche 911 GT3 R', photo: 'cars/porsche-75.jpg?v=2', color: '#b04dff' },
  { id: 'porsche-24', name: '#24 Porsche 911 GT3 R', photo: 'cars/porsche-24.jpg?v=2', color: '#12a05c' },
];
const guessCar = (t) => (/75/.test(t) ? 'porsche-75' : /24/.test(t) ? 'porsche-24' : /audi|r8|#\s*8\b/i.test(t) ? 'audi-8' : null);
if (!cfg.cars) { // einmalig: bisher frei eingetippte Fahrzeuge übernehmen
  cfg.cars = CARS.map((c) => ({ ...c }));
  for (const d of cfg.drivers) {
    const t = (d.car || '').trim();
    if (!t && !d.photo) continue;
    let c = cfg.cars.find((x) => x.id === guessCar(t)) || cfg.cars.find((x) => x.name === t);
    if (!c) { c = { id: 'c' + Date.now() + d.address, name: t || 'Fahrzeug ' + (d.address + 1), photo: d.photo || '', color: d.color }; cfg.cars.push(c); }
    d.carId = c.id;
  }
  const names = (x) => { const c = CARS.find((y) => y.id === guessCar(x.car || '')); return c ? { ...x, car: c.name } : x; };
  const old = load('ct.board', null);
  if (old) save('ct.board', old.map(names).reduce((b, e) => Core.addToBoard(b, e), []));
}
/* Startnummer nach vorn: "BMW M4 GT3 #31" -> "#31 BMW M4 GT3" */
const numFirst = (t) => String(t || '').replace(/^(.*\S)\s*(#\s*\d+)\s*(.*)$/, (_, a, n, z) => `${n.replace(/\s/g, '')} ${a} ${z}`.trim());
function renumber() { // Fahrzeuge, Bestenliste und Archiv einheitlich
  cfg.cars.forEach((c) => { c.name = numFirst(c.name); });
  const b = load('ct.board', null), r = load('ct.races', null);
  if (b) save('ct.board', b.reduce((l, e) => Core.addToBoard(l, { ...e, car: numFirst(e.car) }), []));
  if (r) save('ct.races', r.map((x) => ({ ...x, results: x.results.map((d) => ({ ...d, car: numFirst(d.car) })) })));
  cfg.numFirst = true;
  save('ct.cfg', cfg);
}
if (!cfg.numFirst) renumber();
if (cfg.photos !== 2) { // eigene Fotos der drei Autos vom 29.12. einmalig übernehmen
  for (const c of cfg.cars) { const s = CARS.find((x) => x.id === c.id); if (s) c.photo = s.photo; }
  cfg.photos = 2; save('ct.cfg', cfg);
}
const carOf = (d) => cfg.cars.find((c) => c.id === d.carId);
function syncCars() { for (const d of cfg.drivers) { const c = carOf(d); if (!c) d.carId = ''; d.car = c ? c.name : ''; d.photo = c ? c.photo : ''; } }
syncCars();
const persist = () => save('ct.cfg', cfg);

let link = null, race = null, phase = 'idle'; // idle | grid | running | paused | over
let halted = false; // Bahn von uns angehalten
let cuStart = 0, lastKey = '', startedAt = 0, pausedAt = 0, pausedSum = 0, timers = [], sawLights = false, wake = null;

const nameOf = (d) => d.name || 'Fahrer ' + (d.address + 1);
const entry = (address) => { const d = cfg.drivers[address]; return { address, name: nameOf(d), car: d.car, color: d.color, photo: d.photo }; };

function show(id) {
  for (const m of document.querySelectorAll('main')) m.hidden = m.id !== id;
  document.querySelector('header').hidden = id === 'race';
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.view === id);
  if (id === 'setup') renderGrid();
  if (id === 'history') renderHistory();
  if (id === 'board') renderBoard();
  if (id === 'cups') renderCups();
  if (id === 'studio') renderStudio(); else studioStop();
  window.scrollTo(0, 0);
}

/* ---------- Verbindung ---------- */
function onState(s) {
  const el = $('#state');
  el.className = 'pill ' + s;
  el.textContent = { on: 'Bahn verbunden', demo: 'Demo-Modus', retry: 'Verbinde neu …', off: 'Nicht verbunden' }[s];
  $('#demoLanesBox').hidden = s !== 'demo';
  $('#btnDemo').textContent = s === 'demo' ? 'Demo beenden' : 'Demo ohne Bahn';
  if (s === 'retry' && race && phase === 'running') banner('Verbindung weg, verbinde neu …');
}
function onMessage(msg) {
  const m = Core.parse(msg);
  if (!m) return;
  if (m.type === 'status') { cuStart = m.start; if (cuStart > 1) halted = false; followLights(); return; }
  const key = m.address + ':' + m.ts + ':' + m.sector;
  if (key === lastKey) return;
  lastKey = key;
  if (m.address > 5) return;
  if (m.sector !== 1) {
    if (race && phase === 'running' && race.sector(m.address, m.ts, m.sector)) render();
    return;
  }
  if (race && phase === 'running') handle(race.crossing(m.address, m.ts));
  else if (phase === 'idle' && !cfg.drivers[m.address].active) { cfg.drivers[m.address].active = true; persist(); renderGrid(); }
}
async function connect(demo, all) {
  if (link) link.close();
  link = demo ? new DemoLink(onMessage, onState, () => (race ? race.drivers.map((d) => d.address) : [])) : new BleLink(onMessage, onState);
  if (demo) link.lanes = $('#demoLanes').checked;
  try { await link.connect(all); } catch (e) {
    link.close(); link = null;
    if (e.name !== 'NotFoundError') $('#hint').textContent = 'Verbindung fehlgeschlagen: ' + e.message;
  }
}

/* ---------- Fahrerlager ---------- */
function renderGrid() {
  $('#grid').innerHTML = cfg.drivers.map((d, i) => `
    <div class="card ${d.active ? 'active' : ''}" style="--c:${esc(d.color)}" data-i="${i}">
      <div class="top"><b>REGLER ${i + 1}</b><button class="toggle ${d.active ? 'on' : ''}">${d.active ? 'Fährt mit' : 'Pause'}</button></div>
      <input type="text" data-f="name" maxlength="18" placeholder="Fahrername" value="${esc(d.name)}">
      <select data-car aria-label="Fahrzeug für Regler ${i + 1}"><option value="">Fahrzeug wählen …</option>${cfg.cars.map((c) => `<option value="${esc(c.id)}" ${c.id === d.carId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="+">+ Neues Fahrzeug …</option></select>
      <div class="row2"><input type="color" data-f="color" value="${esc(d.color)}" aria-label="Teamfarbe">
        <span class="photo">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : ''}</span>${carOf(d) ? '<button class="toggle" data-edit>Bearbeiten</button>' : ''}</div>
    </div>`).join('');
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === cfg.mode));
  const free = cfg.mode === 'free';
  $('#stepper').hidden = $('#useCuBox').hidden = free;
  $('#btnStart').textContent = free ? 'Training starten' : 'Rennen starten';
  $('#target').textContent = cfg.mode === 'laps' ? cfg.laps + ' Rd' : cfg.minutes + ' Min';
}
function shrink(file) {
  return new Promise((done, fail) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 360 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      done(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = fail;
    img.src = URL.createObjectURL(file);
  });
}
$('#grid').addEventListener('input', (e) => {
  const card = e.target.closest('.card'), f = e.target.dataset.f;
  if (!f) return;
  cfg.drivers[card.dataset.i][f] = e.target.value;
  if (f === 'color') card.style.setProperty('--c', e.target.value);
  persist();
});
$('#grid').addEventListener('change', (e) => {
  if (e.target.dataset.car == null) return;
  const d = cfg.drivers[e.target.closest('.card').dataset.i];
  if (e.target.value === '+') { editCar(null, d); return; }
  pickCar(d, e.target.value);
});
function pickCar(d, id) {
  d.carId = id;
  const c = carOf(d);
  if (c) d.color = c.color;
  syncCars(); persist(); renderGrid();
}
/* Fahrzeug anlegen oder bearbeiten; driver bekommt es danach zugewiesen */
let edit = null;
function editCar(car, driver) {
  edit = { car, driver, photo: car ? car.photo : '' };
  $('#carTitle').textContent = car ? 'Fahrzeug bearbeiten' : 'Neues Fahrzeug';
  $('#carName').value = car ? car.name : '';
  $('#carColor').value = car ? car.color : driver.color;
  $('#carDelete').hidden = !car;
  carPreview();
  $('#carEdit').hidden = false;
}
function carPreview() { $('#carPhoto').innerHTML = edit.photo ? `<img src="${esc(edit.photo)}" alt="">` : 'Kein Foto'; }
$('#carFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { edit.photo = await shrink(f); carPreview(); } catch (err) { alert('Das Bild ließ sich nicht laden.'); }
});
$('#carPick').addEventListener('click', () => $('#carFile').click());
$('#carCancel').addEventListener('click', () => { $('#carEdit').hidden = true; renderGrid(); });
$('#carSave').addEventListener('click', () => {
  const name = numFirst($('#carName').value.trim());
  if (!name) { alert('Bitte einen Namen eingeben.'); return; }
  if (cfg.cars.some((c) => c !== edit.car && c.name.toLowerCase() === name.toLowerCase())) { alert('Ein Fahrzeug mit diesem Namen gibt es schon.'); return; }
  let c = edit.car;
  if (!c) { c = { id: 'c' + Date.now() }; cfg.cars.push(c); }
  if (c.name && c.name !== name) save('ct.board', board().map((x) => (x.car === c.name ? { ...x, car: name } : x)));
  Object.assign(c, { name, color: $('#carColor').value, photo: edit.photo });
  $('#carEdit').hidden = true;
  pickCar(edit.driver, c.id);
});
$('#carDelete').addEventListener('click', () => {
  if (!confirm(`${edit.car.name} löschen? Die Zeiten in der Bestenliste bleiben.`)) return;
  cfg.cars = cfg.cars.filter((c) => c !== edit.car);
  $('#carEdit').hidden = true;
  syncCars(); persist(); renderGrid();
});
$('#grid').addEventListener('click', (e) => {
  if (e.target.dataset.edit != null) { const d = cfg.drivers[e.target.closest('.card').dataset.i]; editCar(carOf(d), d); return; }
  if (!e.target.classList.contains('toggle')) return;
  const d = cfg.drivers[e.target.closest('.card').dataset.i];
  d.active = !d.active; persist(); renderGrid();
});
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { cfg.mode = b.dataset.mode; persist(); renderGrid(); }));
document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
  const k = cfg.mode === 'laps' ? 'laps' : 'minutes';
  cfg[k] = Math.min(k === 'laps' ? 200 : 60, Math.max(1, cfg[k] + Number(b.dataset.step)));
  persist(); renderGrid();
}));
$('#track').value = cfg.track;
$('#track').addEventListener('input', (e) => { cfg.track = e.target.value; persist(); });
$('#demoLanes').addEventListener('change', (e) => { if (link && link.demo) link.lanes = e.target.checked; });
$('#useCu').checked = cfg.useCu;
$('#useCu').addEventListener('change', (e) => { cfg.useCu = e.target.checked; persist(); });
function syncSound() {
  Sound.hall = $('#hall').value = cfg.hall; Sound.natural = cfg.natural; Sound.clips = cfg.clips; Sound.voice = cfg.voice; Sound.sounds = cfg.sounds; Sound.speech = cfg.speech;
  $('#sounds').checked = cfg.sounds; $('#speech').checked = cfg.speech;
  $('#btnMute').textContent = cfg.sounds || cfg.speech ? '🔊' : '🔇';
}
const sample = (delay) => { const n = nameOf(cfg.drivers.find((d) => d.active) || cfg.drivers[0]); Sound.say(TEST, true, delay, ['fastest', '@' + n, '#4650']); };
const TEST = 'Schnellste Runde! Und jetzt geht es in die letzte Kurve.';
function fillVoices() {
  const all = Sound.voices(), el = $('#voice');
  el.hidden = false;
  el.innerHTML = '<option value="natural">Streckensprecher</option>' + all.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name.replace(/\s*\((premium|enhanced|erweitert)\)/i, ''))} · ${Sound.quality(v)}</option>`).join('');
  if (cfg.natural) el.value = 'natural';
  else el.value = all.some((v) => v.voiceURI === cfg.voice) ? cfg.voice : all[0] ? all[0].voiceURI : '';
}
fillVoices();
Voice.ready.then(() => { if (!$('#studio').hidden && !studio.rec) renderStudio(); });
if (window.speechSynthesis) {
  if (speechSynthesis.addEventListener) speechSynthesis.addEventListener('voiceschanged', fillVoices);
  setTimeout(fillVoices, 1200);
}
$('#hall').addEventListener('change', (e) => { cfg.hall = e.target.value; persist(); syncSound(); sample(0); });
$('#voice').addEventListener('change', (e) => {
  cfg.natural = e.target.value === 'natural';
  if (!cfg.natural) cfg.voice = e.target.value;
  persist(); syncSound(); sample(0);
});
for (const k of ['sounds', 'speech']) $('#' + k).addEventListener('change', (e) => { cfg[k] = e.target.checked; persist(); syncSound(); });
$('#btnMute').addEventListener('click', () => {
  const on = !(cfg.sounds || cfg.speech);
  cfg.sounds = cfg.speech = on; persist(); syncSound();
  if (!on) Sound.hush();
});
$('#btnSound').addEventListener('click', () => { Sound.play('fastest'); fillVoices(); sample(600);
  setTimeout(() => { $('#hint').textContent = 'Nichts zu hören? Lautstärke am iPad hochdrehen und Kopfhörer oder Bluetooth-Lautsprecher prüfen. Technik: ' + Sound.status(); }, 6000); });
syncSound();
$('#btnBle').addEventListener('click', () => connect(false));
$('#btnAll').addEventListener('click', () => connect(false, true));
$('#btnDemo').addEventListener('click', () => {
  if (link && link.demo) { link.close(); link = null; } else connect(true);
});
$('#hint').textContent = BleLink.supported()
  ? 'Jedes Auto, das über die Linie fährt, meldet sich hier selbst an.'
  : 'Dieser Browser kann kein Bluetooth. Auf dem iPad bitte im Browser „Bluefy“ öffnen.';

/* ---------- Start ---------- */
function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
function clearTimers() { timers.forEach(clearTimeout); timers = []; }
function lamps(n, text) {
  document.querySelectorAll('.lamps i').forEach((l, i) => l.classList.toggle('lit', i < n));
  if (text != null) $('#lightText').textContent = text;
}
/* Ampel: entweder die der Control Unit spiegeln oder eine eigene zeigen */
function startSequence(resume) {
  clearTimers();
  phase = 'grid'; sawLights = false;
  startSequence.resume = resume;
  $('#lights').hidden = false;
  lamps(0, resume ? 'Gleich geht es weiter' : 'Autos direkt vor die Ziellinie stellen');
  if (link && cfg.useCu) {
    if (cuStart === 0) link.press(2);       // Bahn anhalten, Ampel an
    halted = true;
    later(release, 2500);       // Countdown auslösen
    later(() => { if (!sawLights) lamps(0, 'Die Bahn antwortet nicht. START an der Control Unit drücken oder „Sofort los“.'); }, 7000);
  } else {
    for (let i = 1; i <= 5; i++) later(() => lamps(i), 1000 + i * 900);
    later(go, 6500 + Math.random() * 1500);
  }
}
/* Angehaltene Bahn wieder freigeben (löst an der Control Unit die Ampel aus) */
function release() { if (link && halted) link.press(2); halted = false; }
/* Freies Training: ohne Ampel sofort los; eine angehaltene Bahn wird freigegeben */
function freeGo(resume) {
  clearTimers();
  phase = 'grid'; startSequence.resume = resume;
  if (cuStart === 1) halted = true;
  release();
  go();
}
function followLights() {
  if (phase !== 'grid' || !link || !cfg.useCu) return;
  if (cuStart > 0) {
    sawLights = true;
    lamps(cuStart === 1 ? 5 : Math.min(5, cuStart - 1), cuStart === 1 ? 'Bereit machen' : '');
    if (cuStart === 7) go();
  } else if (sawLights) go();
}
function go() {
  if (phase !== 'grid') return;
  clearTimers();
  if (startSequence.resume) pausedSum += performance.now() - pausedAt;
  else { startedAt = performance.now(); pausedSum = 0; }
  phase = 'running';
  lamps(0, 'LOS!');
  later(() => { $('#lights').hidden = true; }, 500);
}
$('#btnStart').addEventListener('click', () => {
  const active = cfg.drivers.filter((d) => d.active);
  if (!link) { alert('Bitte zuerst die Bahn verbinden oder den Demo-Modus wählen.'); return; }
  if (!active.length) { alert('Bitte mindestens einen Regler auf „Fährt mit“ stellen.'); return; }
  startRace({ mode: cfg.mode, target: { laps: cfg.laps, time: cfg.minutes, free: 0 }[cfg.mode], minLap: 2000 }, active.map((d) => entry(d.address)));
});
/* cup: {id, key, first, second} bei Turnierrennen */
async function startRace(opts, entries, cup) {
  race = new Core.Race(opts, entries, entry);
  race.track = cfg.track.trim();
  race.cup = cup || null;
  race.said = {};
  Sound.racing = true;
  lastKey = '';
  Sound.hush();
  if (cfg.speech && cfg.natural) Voice.preload(entries.map((e) => e.name));
  $('#tower').innerHTML = '';
  $('#btnPause').textContent = 'Pause';
  show('race');
  render();
  if (race.mode === 'free') freeGo(false); else startSequence(false);
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }
}
/* Rennen verlassen: zurück ins Turnier oder ins Fahrerlager */
function leave() {
  const c = race && race.cup;
  quit();
  if (c) openCup(c.id); else show('setup');
}
$('#btnGo').addEventListener('click', () => { release(); go(); });
$('#btnCancel').addEventListener('click', () => {
  clearTimers(); $('#lights').hidden = true;
  if (startSequence.resume) { phase = 'paused'; return; }
  leave();
});
$('#btnPause').addEventListener('click', () => {
  if (phase === 'running') {
    phase = 'paused'; pausedAt = performance.now(); race.pause();
    if (link && cfg.useCu && cuStart === 0) { link.press(2); halted = true; }
    $('#btnPause').textContent = 'Weiter';
    banner(race.mode === 'free' ? 'Training unterbrochen' : 'Rennen unterbrochen', true);
  } else if (phase === 'paused') {
    $('#banner').hidden = true; $('#btnPause').textContent = 'Pause';
    if (race.mode === 'free') freeGo(true); else startSequence(true);
  }
});
$('#btnStop').addEventListener('click', () => {
  const driven = race.drivers.some((d) => d.laps);
  if (race.mode === 'free') { if (driven) finish(); else leave(); return; }
  if (race.flag && driven) { finish(); return; }
  if (race.cup) { if (confirm('Rennen abbrechen? Es zählt nicht und wird wiederholt.')) leave(); return; }
  if (!driven) { if (confirm('Rennen abbrechen?')) leave(); return; }
  if (confirm('Rennen jetzt beenden und speichern?')) finish();
});
function quit() {
  clearTimers(); release(); phase = 'idle'; race = null; Sound.racing = false;
  $('#banner').hidden = true; $('#lights').hidden = true;
  if (wake) wake.release().catch(() => {});
}

/* ---------- Rennen ---------- */
Sound.onBlocked = () => { if (race) banner('Ton gesperrt: bitte einmal aufs iPad tippen'); };
let bannerTimer;
function banner(text, stay) {
  const b = $('#banner');
  clearTimeout(bannerTimer);
  b.textContent = text; b.hidden = false;
  if (!stay) bannerTimer = setTimeout(() => { b.hidden = true; }, 2500);
}
/* Dezimalstellen einzeln: 4.65 -> "4 Komma 6, 5" */
const spoken = (ms) => { const [s, h] = (ms / 1000).toFixed(2).split('.'); return `${s} Komma ${h[0]}, ${h[1]}`; };
/* Höchstens ein Ton und eine Ansage je Überfahrt, das Wichtigste zuerst */
function announce(ev) {
  if (ev.type !== 'lap') return;
  const lead = race.standings()[0], said = race.said, before = said.lead;
  said.lead = lead.address;
  if (race.mode !== 'free') {
    if (race.flag && lead.finished && !said.win) {
      said.win = true;
      Sound.play('finish');
      Sound.say(race.drivers.length > 1 ? `${lead.name} gewinnt das Rennen!` : `${lead.name} ist im Ziel!`, true, 1900, ['@' + lead.name, race.drivers.length > 1 ? 'win' : 'goal']);
      return;
    }
    if (said.win) return;
    if (race.mode === 'laps' && race.target > 1 && ev.d === lead && ev.d.laps === race.target - 1 && !said.last) {
      said.last = true;
      Sound.play('last');
      Sound.say(race.drivers.length > 1 ? `Letzte Runde! ${lead.name} ist in Führung!` : 'Letzte Runde!', true, 500, race.drivers.length > 1 ? ['last', '@' + lead.name, 'ahead'] : ['last']);
      return;
    }
  }
  if (ev.fastest && ev.d.laps > 1) { Sound.play('fastest'); Sound.say(`Schnellste Runde, ${ev.d.name}: ${spoken(ev.t)}`, false, 450, ['fastest', '@' + ev.d.name, '#' + ev.t]); }
  else if (ev.personal && ev.d.laps > 1) Sound.play('personal');
  if (race.mode !== 'free' && before != null && before !== lead.address) Sound.say(`${lead.name} übernimmt die Führung!`, false, 200, ['@' + lead.name, 'lead']);
}
function handle(ev) {
  if (!ev) return;
  announce(ev);
  render(ev.d.address);
  if (ev.personal && !(link && link.demo)) {
    save('ct.board', Core.addToBoard(board(), { name: ev.d.name, car: ev.d.car, track: race.track, best: ev.t, date: new Date().toISOString() }));
  }
  if (ev.fastest && race.best.lap > 1) banner('Schnellste Runde: ' + ev.d.name + ' · ' + fmt(ev.t));
  if (ev.finished) banner('🏁 ' + ev.d.name + ' ist im Ziel');
  if (race.done()) { const r = race; later(() => { if (race === r) finish(); }, 2500); }
}
function render(flash) {
  if (!race) return;
  const free = race.mode === 'free', n = race.sectors;
  $('#race').classList.toggle('sec', n > 0);
  $('#race').style.setProperty('--cols', 'var(--p) var(--b) 1fr var(--l)' + ' var(--s)'.repeat(n) + ' var(--t) var(--t)' + (free ? '' : ' var(--g)'));
  $('#towerHead').innerHTML = `<span>POS</span><span></span><span>FAHRER</span><span class="r">${free ? 'RUNDEN' : 'RUNDE'}</span>`
    + Array.from({ length: n }, (_, i) => `<span class="r">S${i + 1}</span>`).join('')
    + `<span class="r">LETZTE</span><span class="r">BESTE</span>${free ? '' : '<span class="r">ABSTAND</span>'}`;
  const order = race.standings(), leader = order[0];
  const tower = $('#tower');
  const h = Math.max(62, Math.min(92, Math.floor((window.innerHeight - 160) / Math.max(1, order.length)) - 8));
  tower.style.height = order.length * (h + 8) + 'px';
  order.forEach((d, i) => {
    let el = tower.querySelector(`[data-a="${d.address}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = 'car row'; el.dataset.a = d.address;
      tower.appendChild(el);
    }
    el.style.setProperty('--h', h + 'px');
    el.style.setProperty('--c', d.color);
    el.style.transform = `translateY(${i * (h + 8)}px)`;
    el.classList.toggle('done', d.finished);
    const fl = race.best && race.best.address === d.address;
    el.innerHTML = `<div class="pos">${i + 1}</div>
      <div class="badge">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : d.address + 1}</div>
      <div class="who"><b>${esc(d.name)}</b><span>${esc(d.car)}</span></div>
      <div class="num laps">${d.finished ? '🏁' : ''}${d.laps}</div>
      ${Array.from({ length: n }, (_, k) => { const t = d.sec[k]; return `<div class="num sect ${t == null ? '' : t === race.secBest[k] ? 'fl' : t === d.secBest[k] ? 'pb' : ''}">${fmt(t)}</div>`; }).join('')}
      <div class="num ${d.last != null && d.last === d.best ? (fl && d.last === race.best.t ? 'fl' : 'pb') : ''}">${fmt(d.last)}</div>
      <div class="num ${fl ? 'fl' : ''}">${fmt(d.best)}</div>
      ${free ? '' : `<div class="num">${i === 0 ? '' : race.gap(d, leader)}</div>`}`;
    if (flash === d.address) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  });
  $('#flValue').textContent = race.best ? fmt(race.best.t) : '–';
  $('#flName').textContent = race.best ? race.driver(race.best.address).name : '';
  head();
}
function elapsed() {
  if (!startedAt || (phase === 'grid' && !startSequence.resume)) return 0;
  return (phase === 'running' ? performance.now() : pausedAt) - startedAt - pausedSum;
}
function head() {
  if (!race) return;
  if (race.mode === 'free') {
    $('#rcLabel').textContent = 'FREIES TRAINING';
    $('#rcValue').textContent = clock(elapsed());
  } else if (race.mode === 'laps') {
    const lead = race.standings()[0];
    $('#rcLabel').textContent = race.flag ? 'ZIELFLAGGE' : 'RUNDE';
    $('#rcValue').textContent = Math.min(race.target, (lead ? lead.laps : 0) + 1) + ' / ' + race.target;
  } else {
    const left = race.target * 60000 - elapsed();
    $('#rcLabel').textContent = race.flag ? 'ZIELFLAGGE' : 'RESTZEIT';
    $('#rcValue').textContent = clock(left);
    if (phase === 'running' && race.target > 1 && left <= 60000 && left > 55000 && !race.said.minute) { race.said.minute = true; Sound.say('Noch eine Minute!', true, 0, ['minute']); }
    if (left <= 0 && phase === 'running' && !race.flag) { race.timeUp(); Sound.play('last'); Sound.say('Die Zeit ist abgelaufen! Runde noch zu Ende fahren!', true, 500, ['timeup']); banner('🏁 Zeit abgelaufen, letzte Runde zu Ende fahren'); }
  }
}
setInterval(() => { if (phase === 'running') head(); }, 200);
window.addEventListener('resize', () => render());

/* ---------- Ergebnis und Archiv ---------- */
function finish() {
  if (!race || phase === 'over') return;
  const record = {
    id: Date.now(), date: new Date().toISOString(), mode: race.mode, target: race.target, track: race.track, cup: race.cup ? { id: race.cup.id, name: race.cup.name, label: race.cup.label } : null, demo: !!(link && link.demo),
    results: race.standings().filter((d) => d.cross.length).map((d) => ({ name: d.name, car: d.car, color: d.color, laps: d.laps, best: d.best, sec: Array.from({ length: race.sectors }, (_, i) => d.secBest[i] ?? null), times: d.times.map((x) => (x.valid ? x.t : null)) })),
  };
  const all = load('ct.races', []);
  all.unshift(record);
  save('ct.races', all);
  if (race.cup && race.standings()[0].laps) {
    const c = race.cup, best = {};
    race.drivers.forEach((d) => { best[d.name] = d.best; });
    cupResult(c.id, { key: c.key, winner: race.standings()[0].name, first: c.first, second: c.second, best });
  }
  quit();
  showResult(record);
}
const stats = (all) => {
  const times = all.filter((t) => t != null);
  if (times.length < 2) return { avg: times[0] ?? null, spread: null };
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const sorted = [...times].sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
  const clean = times.filter((t) => t < med * 1.3); // Abflüge zählen nicht zur Konstanz
  const m = clean.reduce((a, b) => a + b, 0) / clean.length;
  return { avg, spread: Math.sqrt(clean.reduce((a, t) => a + (t - m) ** 2, 0) / clean.length) };
};
const when = (iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const title = (r) => `${when(r.date)} · ${r.mode === 'free' ? 'Freies Training' : r.mode === 'laps' ? r.target + ' Runden' : r.target + ' Minuten'}${r.cup ? ' · ' + r.cup.name + ', ' + r.cup.label : ''}${r.track ? ' · ' + r.track : ''}${r.demo ? ' · Demo' : ''}`;
function showResult(r) {
  const top = r.results.slice(0, 3);
  const podium = [1, 0, 2].filter((i) => top[i]).map((i) => `<div class="step3" style="--c:${esc(top[i].color)};height:${[190, 160, 135][i]}px"><b>P${i + 1}</b><strong>${esc(top[i].name)}</strong><span>${top[i].laps} Rd · ${fmt(top[i].best)}</span></div>`).join('');
  const ns = Math.max(0, ...r.results.map((d) => (d.sec || []).length));
  const secs = Array.from({ length: ns }, (_, i) => i);
  const rows = r.results.map((d, i) => { const s = stats(d.times); return `<tr><td>${i + 1}</td><td><b style="color:${esc(d.color)}">▌</b> ${esc(d.name)} <small>${esc(d.car)}</small></td><td>${d.laps}</td><td>${fmt(d.best)}</td>${secs.map((i) => `<td>${fmt((d.sec || [])[i])}</td>`).join('')}<td>${fmt(s.avg)}</td><td>${s.spread == null ? '–' : '±' + fmt(s.spread)}</td></tr>`; }).join('');
  const n = Math.max(0, ...r.results.map((d) => d.times.length));
  const laps = Array.from({ length: n }, (_, l) => `<tr><td>${l + 1}</td><td></td>${r.results.map((d) => `<td class="${d.times[l] === d.best ? 'pb' : ''}">${fmt(d.times[l])}</td>`).join('')}</tr>`).join('');
  $('#result').innerHTML = `<h2>🏁 ${esc(title(r))}</h2>${r.mode === 'free' ? '' : `<div class="podium">${podium}</div>`}
    <div class="scroll"><table><tr><th>POS</th><th>FAHRER</th><th>RUNDEN</th><th>BESTE</th>${secs.map((i) => `<th>BEST S${i + 1}</th>`).join('')}<th>SCHNITT</th><th>KONSTANZ</th></tr>${rows}</table></div>
    <h2>Rundenzeiten</h2><div class="scroll"><table><tr><th>RUNDE</th><th></th>${r.results.map((d) => `<th>${esc(d.name)}</th>`).join('')}</tr>${laps}</table></div>
    <div class="actions">${r.cup && cups().some((c) => c.id === r.cup.id) ? '<button class="primary big" style="margin:0" data-act="cup">Weiter im Turnier</button>' : ''}<button data-act="new">Zurück ins Fahrerlager</button><button data-act="arch">Zum Archiv</button><button data-act="del">Eintrag löschen</button></div>`;
  $('#result').onclick = (e) => {
    const a = e.target.dataset.act;
    if (a === 'new') show('setup');
    if (a === 'arch') show('history');
    if (a === 'cup') openCup(r.cup.id);
    if (a === 'del' && confirm('Diesen Eintrag endgültig löschen? Die Bestenliste bleibt unverändert.')) { save('ct.races', load('ct.races', []).filter((x) => x.id !== r.id)); show('history'); }
  };
  show('result');
}
function board() {
  let b = load('ct.board', null);
  if (!b) { // einmalig aus bereits gespeicherten Rennen aufbauen
    b = [];
    for (const r of load('ct.races', []).filter((x) => !x.demo)) for (const d of r.results) {
      if (d.best != null) b = Core.addToBoard(b, { name: d.name, car: d.car, track: (r.track || '').trim(), best: d.best, date: r.date });
    }
    save('ct.board', b);
  }
  return b;
}
function renderBoard() {
  const b = board(), tracks = [...new Set(b.map((e) => e.track))].sort((a, c) => (a === cfg.track.trim() ? -1 : c === cfg.track.trim() ? 1 : a.localeCompare(c)));
  $('#board').innerHTML = b.length ? tracks.map((t) => `<h2>${esc(t || 'Strecke ohne Namen')}</h2><div class="scroll"><table>
    <tr><th>POS</th><th>FAHRER</th><th style="text-align:left">FAHRZEUG</th><th>BESTE RUNDE</th><th>DATUM</th><th></th></tr>
    ${b.filter((e) => e.track === t).map((e, i) => `<tr><td>${i + 1}</td><td><b>${esc(e.name)}</b></td><td style="text-align:left">${esc(e.car || '–')}</td><td class="${i ? '' : 'fl'}"><b>${fmt(e.best)}</b></td><td>${when(e.date)}</td><td><button class="x" data-del="${b.indexOf(e)}" aria-label="Eintrag löschen">✕</button></td></tr>`).join('')}</table></div>`).join('')
    : '<h2>Bestenliste</h2><p>Noch keine Zeiten. Jede persönliche Bestzeit aus Rennen und Training landet automatisch hier, Demo-Zeiten nicht.</p>';
}
$('#board').addEventListener('click', (e) => {
  if (e.target.dataset.del == null) return;
  const b = board(), x = b[e.target.dataset.del];
  if (confirm(`${x.name} mit ${fmt(x.best)} aus der Bestenliste löschen?`)) { save('ct.board', b.filter((y) => y !== x)); renderBoard(); }
});
function renderHistory() {
  const all = load('ct.races', []), real = all.filter((r) => !r.demo && r.mode !== 'free'), drivers = new Map();
  for (const r of real) r.results.forEach((d, i) => {
    const s = drivers.get(d.name) || { races: 0, wins: 0, laps: 0, best: null };
    s.races++; s.laps += d.laps; if (i === 0 && r.results.length > 1) s.wins++;
    drivers.set(d.name, s);
  });
  const table = [...drivers].sort((a, b) => b[1].wins - a[1].wins || b[1].races - a[1].races)
    .map(([n, s], i) => `<tr><td>${i + 1}</td><td>${esc(n)}</td><td>${s.wins}</td><td>${s.races}</td><td>${s.laps}</td></tr>`).join('');
  $('#history').innerHTML = `
    ${drivers.size ? `<h2>Gesamtwertung</h2><table><tr><th>POS</th><th>FAHRER</th><th>SIEGE</th><th>RENNEN</th><th>RUNDEN</th></tr>${table}</table>` : ''}
    <h2>Rennen und Training</h2>${all.length ? all.map((r) => `<button class="race-item" data-id="${Number(r.id)}">${esc(title(r))} · ${r.mode === 'free' ? 'Schnellster' : 'Sieger'}: ${esc(r.results[0]?.name)}</button>`).join('') : '<p>Noch nichts gespeichert.</p>'}
    <div class="actions"><button data-act="export">Sicherung exportieren</button><label><button data-act="import">Sicherung laden</button><input type="file" accept=".json,application/json" hidden></label></div>`;
}
$('#history').addEventListener('click', (e) => {
  const id = e.target.dataset.id, a = e.target.dataset.act;
  if (id) showResult(load('ct.races', []).find((r) => r.id === Number(id)));
  if (a === 'import') $('#history input[type=file]').click();
  if (a === 'export') {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ races: load('ct.races', []), board: board(), cups: cups(), cars: cfg.cars, clips: Clips.dump() }, null, 1)], { type: 'application/json' }));
    const link_ = Object.assign(document.createElement('a'), { href: url, download: 'carrera-rennen.json' });
    link_.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
});
$('#history').addEventListener('change', async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    const ok = (Array.isArray(data) ? data : data.races || []).filter((r) => Number.isFinite(r.id) && Array.isArray(r.results) && r.results.every((d) => Array.isArray(d.times)));
    const map = new Map([...load('ct.races', []), ...ok].map((r) => [r.id, r]));
    save('ct.races', [...map.values()].sort((a, b) => b.id - a.id));
    let b = board();
    for (const x of data.board || []) if (Number.isFinite(x.best) && x.date) b = Core.addToBoard(b, { name: String(x.name), car: String(x.car || ''), track: String(x.track || ''), best: x.best, date: x.date });
    save('ct.board', b);
    const known = new Map([...cups(), ...(data.cups || []).filter((c) => Number.isFinite(c.id) && Array.isArray(c.players) && Array.isArray(c.results))].map((c) => [c.id, c]));
    saveCups([...known.values()].sort((a, c) => c.id - a.id));
    for (const c of data.cars || []) {
      if (!c || !c.id || !c.name) continue;
      const n = { id: String(c.id), name: String(c.name), photo: String(c.photo || ''), color: String(c.color || '#e10600') }, old = cfg.cars.find((x) => x.id === n.id);
      if (old) { if (n.photo) old.photo = n.photo; } else cfg.cars.push(n);   // vorhandene Fahrzeuge: nur das Foto erneuern
    }
    persist();
    renumber(); syncCars(); persist();
    await Clips.restore(data.clips);
    renderHistory();
    alert('Geladen.');
  } catch (err) { alert('Die Datei ließ sich nicht lesen.'); }
});
/* ---------- Eigene Ansagen aufnehmen ---------- */
const studio = { cur: 'fastest', rec: null, note: '', extra: [] };
$('#btnStudio').addEventListener('click', () => show('studio'));
function studioNames() {
  const seen = new Map();
  for (const n of [...cfg.drivers.filter((d) => d.active || d.name.trim()).map((d) => nameOf(d).trim()), ...draft.players, ...cups().flatMap((c) => c.players), ...board().map((e) => e.name), ...Clips.names(), ...studio.extra]) {
    if (n && !seen.has(Clips.nameId(n))) seen.set(Clips.nameId(n), n);
  }
  return [...seen.values()];
}
function studioGroups() {
  const g = Clips.GROUPS.map(([title_, l]) => [title_, l.map(([id, text, hint]) => ({ id, text, hint }))]);
  g.splice(2, 0, ['Fahrernamen', studioNames().map((n) => ({ id: Clips.nameId(n), text: n, hint: Voice.knows(n) ? 'Für diesen Namen gibt es schon eine fertige Stimme. Aufnehmen ist freiwillig.' : 'Diesen Namen kennt der Streckensprecher noch nicht. Nur den Namen sprechen, fröhlich und mit Schwung.', miss: !Voice.knows(n) }))]);
  return g;
}
function renderStudio() {
  const groups = studioGroups(), all = groups.flatMap(([, l]) => l), main = groups.slice(0, 3).flatMap(([, l]) => l);
  const cur = all.find((x) => x.id === studio.cur) || all[0], has = Clips.has(cur.id), mic = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  studio.cur = cur.id;
  $('#studio').innerHTML = `<div class="row2 wrap"><button data-s="back">‹ Fahrerlager</button><h2 style="margin:0 12px">Eigene Ansagen</h2><span class="dim">${main.filter((x) => Clips.has(x.id)).length} von ${main.length} aufgenommen</span>
      <label class="check" style="margin-left:auto"><input type="checkbox" id="useClips" ${cfg.clips ? 'checked' : ''}> Aufnahmen verwenden</label></div>
    <div class="booth ${studio.rec ? 'live' : ''}"><small>${studio.rec ? 'AUFNAHME LÄUFT, JETZT SPRECHEN' : 'BITTE SPRECHEN'}</small><strong>„${esc(cur.text)}“</strong><p class="dim">${esc(cur.hint)}</p>
      <div class="actions">${mic ? `<button class="primary big" style="margin:0" data-s="rec">${studio.rec ? '■ Stopp' : has ? '● Neu aufnehmen' : '● Aufnehmen'}</button>` : ''}
      ${studio.rec ? '' : `<button data-s="play" ${has ? '' : 'disabled'}>▶ Anhören</button><button data-s="next">Weiter ›</button><button class="toggle" data-s="file">Datei laden</button>${has ? '<button class="toggle" data-s="del">Löschen</button>' : ''}`}</div>
      <input type="file" id="clipFile" accept="audio/*,.m4a,.mp3,.wav" hidden><p>${esc(studio.note || (mic ? '' : 'Dieser Browser gibt das Mikrofon nicht frei. Nehmt die Sätze mit „Sprachmemos“ auf, sichert sie in „Dateien“ und tippt auf „Datei laden“.'))}</p></div>
    ${groups.map(([t, l]) => `<small>${t.toUpperCase()}</small><div class="chips" style="margin-bottom:12px">${l.map((x) => `<button class="chip ${x.id === cur.id ? 'cur' : ''} ${Clips.has(x.id) ? 'has' : x.miss ? 'miss' : ''}" data-clip="${esc(x.id)}">${Clips.has(x.id) ? '✓ ' : ''}${esc(x.text)}</button>`).join('')}${t === 'Fahrernamen' ? '<button class="chip" data-s="name">+ Name</button>' : ''}</div>`).join('')}
    <p class="dim">Was ihr nicht aufnehmt, spricht die gewählte Stimme. Gelb umrandete Namen fehlen dort noch. Sichern könnt ihr die Aufnahmen im Archiv mit „Sicherung exportieren“.</p>`;
}
async function keepClip(id, label, blob) {
  const ctx = Sound.context();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const pcm = Clips.prepare(buf.getChannelData(0), buf.sampleRate);
  if (!pcm) { studio.note = 'Da war nichts zu hören. Bitte noch einmal, etwas näher am iPad.'; return; }
  await Clips.put(id, label, pcm);
  studio.note = 'Gespeichert.';
  Sound.playClip(pcm);
}
async function studioRec() {
  if (studio.rec) { studio.rec.stop(); return; }
  const id = studio.cur, label = studioGroups().flatMap(([, l]) => l).find((x) => x.id === id).text;
  Sound.hush(); studio.note = '';
  let stream;
  Sound.micMode(true);
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) {
    Sound.micMode(false);
    studio.note = 'Kein Zugriff aufs Mikrofon. Bitte in den iPad-Einstellungen bei Bluefy das Mikrofon erlauben, oder „Datei laden“ nutzen.';
    renderStudio(); return;
  }
  const rec = new MediaRecorder(stream), chunks = [];
  const limit = setTimeout(() => rec.state !== 'inactive' && rec.stop(), 9000);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    clearTimeout(limit);
    stream.getTracks().forEach((t) => t.stop());
    Sound.micMode(false);
    studio.rec = null;
    if (!rec.drop) try { await keepClip(id, label, new Blob(chunks, { type: rec.mimeType })); } catch (e) { studio.note = 'Die Aufnahme ließ sich nicht verarbeiten: ' + e.message; }
    if (!$('#studio').hidden) renderStudio();
  };
  studio.rec = rec;
  rec.start();
  renderStudio();
}
function studioStop() { if (studio.rec) { studio.rec.drop = true; studio.rec.stop(); } }
$('#studio').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const s = b.dataset.s;
  if (s === 'back') { show('setup'); return; }
  if (s === 'rec') { studioRec(); return; }
  if (studio.rec) return;
  if (b.dataset.clip) { studio.cur = b.dataset.clip; studio.note = ''; renderStudio(); window.scrollTo(0, 0); }
  if (s === 'play') Sound.playClip(Clips.get(studio.cur).pcm);
  if (s === 'file') $('#clipFile').click();
  if (s === 'del' && confirm('Diese Aufnahme löschen?')) { await Clips.remove(studio.cur); studio.note = ''; renderStudio(); }
  if (s === 'next') {
    const l = studioGroups().flatMap(([, x]) => x), i = l.findIndex((x) => x.id === studio.cur), rest = [...l.slice(i + 1), ...l.slice(0, i)];
    studio.cur = (rest.find((x) => !Clips.has(x.id)) || rest[0]).id; studio.note = ''; renderStudio();
  }
  if (s === 'name') { const n = (prompt('Welcher Name?') || '').trim().slice(0, 18); if (n) { studio.extra.push(n); studio.cur = Clips.nameId(n); studio.note = ''; renderStudio(); } }
});
$('#studio').addEventListener('change', async (e) => {
  if (e.target.id === 'useClips') { cfg.clips = e.target.checked; persist(); syncSound(); }
  if (e.target.id === 'clipFile' && e.target.files[0]) {
    const x = studioGroups().flatMap(([, l]) => l).find((y) => y.id === studio.cur);
    try { await keepClip(x.id, x.text, e.target.files[0]); } catch (err) { studio.note = 'Diese Datei ließ sich nicht lesen. Bitte M4A, MP3 oder WAV nehmen.'; }
    renderStudio();
  }
});

/* ---------- Turniere ---------- */
const MODES = { ko: 'K.o.-System', league: 'Liga', final: 'Liga + Finale' };
const cups = () => load('ct.cups', []);
const saveCups = (c) => save('ct.cups', c);
const draft = { name: '', players: [], mode: 'ko', double: false, unit: 'laps', target: 5, regs: null };
let cupId = null;
function editCup(id, fn) { const all = cups(), c = all.find((x) => x.id === id); if (c) { fn(c); saveCups(all); } return c; }
function cupResult(id, result) { editCup(id, (c) => { c.results.push(result); c.flip = null; }); }
const regInfo = (a) => ({ car: cfg.drivers[a].car, color: cfg.drivers[a].color });
function openCup(id) { cupId = id; show('cups'); callNext(); }
function callNext() {
  const c = cups().find((x) => x.id === cupId);
  if (!c) return;
  const d = Cup.derive(c);
  if (d.ranking) {
    if (!c.celebrated) { editCup(c.id, (x) => { x.celebrated = true; }); Sound.play('finish'); Sound.say(`${d.ranking[0]} gewinnt das Turnier! Herzlichen Glückwunsch!`, true, 1900, ['@' + d.ranking[0], 'cupwin']); }
  } else if (d.next) {
    const [p, q] = Cup.lineup(c, d.next);
    Sound.say(`${d.next.label}: ${p} gegen ${q}. Regler ${c.regs[0] + 1} geht an ${p}. Regler ${c.regs[1] + 1} geht an ${q}.`, true, 200,
      [{ Achtelfinale: 'r16', Viertelfinale: 'r8', Halbfinale: 'r4', Finale: 'final', 'Rennen um Platz 3': 'third' }[d.next.label] || 'next', '@' + p, 'vs', '@' + q, 'reg' + (c.regs[0] + 1), '@' + p, 'reg' + (c.regs[1] + 1), '@' + q]);
  }
}
function renderCups() {
  const c = cups().find((x) => x.id === cupId);
  if (c) renderCup(c); else renderCupList();
}
function renderCupList() {
  if (!draft.regs) { const on = cfg.drivers.filter((d) => d.active).map((d) => d.address); draft.regs = on.length >= 2 ? on.slice(0, 2) : [0, 1]; }
  const known = [...new Set([...cfg.drivers.map((d) => d.name.trim()), ...board().map((e) => e.name), ...cups().flatMap((c) => c.players)])]
    .filter((n) => n && !/^Fahrer \d$/.test(n) && !draft.players.some((p) => p.toLowerCase() === n.toLowerCase())).slice(0, 14);
  const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-set="${k}" data-v="${v}" class="${String(draft[k]) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const reg = (i) => `<select data-reg="${i}" aria-label="Regler ${i + 1} im Turnier">${cfg.drivers.map((d, a) => `<option value="${a}" ${draft.regs[i] === a ? 'selected' : ''}>Regler ${a + 1}${d.car ? ' · ' + esc(d.car) : ''}</option>`).join('')}</select>`;
  const n = draft.players.length, pairs = n * (n - 1) / 2 * (draft.double ? 2 : 1);
  const races = n < 2 ? 0 : draft.mode === 'ko' ? n - 1 + (n >= 4 ? 1 : 0) : pairs + (draft.mode === 'final' ? (n >= 5 ? 4 : 1) : 0);
  const help = { ko: 'Wer verliert, ist raus. Ab vier Fahrern gibt es ein Rennen um Platz 3.', league: 'Jeder fährt gegen jeden, die meisten Siege gewinnen.', final: 'Erst jeder gegen jeden, dann Finale der besten zwei. Ab fünf Fahrern mit Halbfinale.' }[draft.mode];
  $('#cups').innerHTML = `<h2>Neues Turnier</h2><div class="form">
    <div><small>FAHRER (${n})</small><div class="row2"><input id="cupName" class="field" maxlength="18" placeholder="Name eingeben" enterkeyhint="done"><button data-c="add">Hinzufügen</button></div>
      <div class="chips">${draft.players.map((p, i) => `<button class="chip on" data-rm="${i}">${esc(p)} ✕</button>`).join('')}</div>
      ${known.length ? `<div class="chips">${known.map((p) => `<button class="chip" data-known="${esc(p)}">+ ${esc(p)}</button>`).join('')}</div>` : ''}</div>
    <div><small>MODUS</small>${seg('mode', Object.entries(MODES))}<p class="dim">${help}</p>
      ${draft.mode === 'ko' ? '' : seg('double', [[false, 'Nur Hinrunde'], [true, 'Hin- und Rückrunde']])}</div>
    <div><small>JE RENNEN</small><div class="row2">${seg('unit', [['laps', 'Runden'], ['time', 'Minuten']])}<div class="step"><button data-t="-1">−</button><output>${draft.target}</output><button data-t="1">+</button></div></div></div>
    <div><small>REGLER</small><div class="row2 wrap">${reg(0)}${reg(1)}</div></div>
    <div><small>TURNIERNAME</small><input id="cupTitle" class="field" maxlength="30" placeholder="z. B. Weihnachts-Cup" value="${esc(draft.name)}"></div>
    <button class="primary big" data-c="create" ${n < 2 || draft.regs[0] === draft.regs[1] ? 'disabled' : ''}>Auslosen${races ? ` · ${races} Rennen` : ''}</button></div>
    ${cups().length ? '<h2>Gespeicherte Turniere</h2>' + cups().map((c) => { const d = Cup.derive(c); return `<button class="race-item" data-open="${Number(c.id)}">${esc(c.name)} · ${MODES[c.mode]} · ${when(c.date)} · ${d.ranking ? '🏆 ' + esc(d.ranking[0]) : 'noch ' + d.left + ' Rennen'}</button>`; }).join('') : ''}`;
}
function renderCup(c) {
  const d = Cup.derive(c);
  let top = '';
  if (d.ranking) {
    top = `<div class="podium">${[1, 0, 2].filter((i) => d.ranking[i]).map((i) => `<div class="step3" style="--c:${['#ffd000', '#c8c8d4', '#cd7f32'][i]};height:${[170, 140, 118][i]}px"><b>${i ? 'P' + (i + 1) : '🏆'}</b><strong>${esc(d.ranking[i])}</strong></div>`).join('')}</div>`;
  } else if (d.next) {
    const line = Cup.lineup(c, d.next);
    top = `<div class="next"><small>NÄCHSTES RENNEN · ${esc(d.next.label).toUpperCase()} · NOCH ${d.left}</small><div class="duel">
      ${line.map((p, i) => { const r = regInfo(c.regs[i]); return `<div style="--c:${esc(r.color)}"><span>REGLER ${c.regs[i] + 1}</span><strong>${esc(p)}</strong><em>${esc(r.car)}</em></div>`; }).join('<i>VS</i>')}</div>
      <div class="actions"><button class="primary big" style="margin:0" data-c="race">Rennen starten</button><button data-c="call">Ansagen</button><button data-c="flip">Regler tauschen</button>
      ${line.map((p) => `<button class="toggle" data-walk="${esc(p)}">${esc(p)} gewinnt kampflos</button>`).join('')}</div></div>`;
  }
  const box = (m) => `<div class="match ${d.next && m.key === d.next.key ? 'cur' : ''}">${[m.a, m.b].map((p) => `<div class="${m.winner && p === m.winner ? 'win' : m.winner ? 'lose' : ''}">${m.bye && !p ? '<i>Freilos</i>' : esc(p || '…')}</div>`).join('')}</div>`;
  const bracket = d.rounds.length ? `<div class="scroll"><div class="bracket">${d.rounds.map((r, i) => `<div><small>${r.label.toUpperCase()}</small><div class="col">${r.matches.map(box).join('')}</div>${i === d.rounds.length - 1 && d.third ? `<small>PLATZ 3</small>${box(d.third)}` : ''}</div>`).join('')}</div></div>` : '';
  const table = d.table ? `<h2>Tabelle</h2><table><tr><th>POS</th><th>FAHRER</th><th>RENNEN</th><th>SIEGE</th><th>NIEDERLAGEN</th><th>BESTE RUNDE</th></tr>${d.table.map((x, i) => `<tr><td>${i + 1}</td><td><b>${esc(x.name)}</b></td><td>${x.races}</td><td>${x.wins}</td><td>${x.losses}</td><td>${fmt(x.best)}</td></tr>`).join('')}</table>
    <h2>Begegnungen</h2><div class="list">${d.matches.filter((m) => m.key[0] === 'l').map(box).join('')}</div>` : '';
  $('#cups').innerHTML = `<div class="row2 wrap"><button data-c="list">‹ Alle Turniere</button><h2 style="margin:0 12px">${esc(c.name)}</h2><span class="dim">${MODES[c.mode]} · ${c.target} ${c.unit === 'laps' ? 'Runden' : 'Minuten'} je Rennen</span></div>
    ${top}${bracket}${table}
    <div class="actions">${c.results.length ? '<button data-c="undo">Letztes Ergebnis zurücknehmen</button>' : ''}<button data-c="del">Turnier löschen</button></div>`;
}
function addPlayer(raw) {
  const n = raw.trim().replace(/\s+/g, ' ');
  if (!n || draft.players.length >= 32) return;
  if (draft.players.some((p) => p.toLowerCase() === n.toLowerCase())) { alert(`„${n}“ ist schon dabei. Bitte einen eindeutigen Namen nehmen.`); return; }
  draft.players.push(n);
  renderCupList();
}
$('#cups').addEventListener('keydown', (e) => { if (e.target.id === 'cupName' && e.key === 'Enter') { e.preventDefault(); addPlayer(e.target.value); $('#cupName').focus(); } });
$('#cups').addEventListener('input', (e) => { if (e.target.id === 'cupTitle') draft.name = e.target.value; });
$('#cups').addEventListener('change', (e) => { if (e.target.dataset.reg) { draft.regs[e.target.dataset.reg] = Number(e.target.value); renderCupList(); } });
$('#cups').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const s = b.dataset, c = cups().find((x) => x.id === cupId);
  if (s.rm) { draft.players.splice(s.rm, 1); renderCupList(); }
  if (s.known) addPlayer(s.known);
  if (s.set) { draft[s.set] = s.set === 'double' ? s.v === 'true' : s.v; renderCupList(); }
  if (s.t) { draft.target = Math.min(100, Math.max(1, draft.target + Number(s.t))); renderCupList(); }
  if (s.open) { cupId = Number(s.open); renderCups(); }
  if (s.walk && confirm(`${s.walk} gewinnt ohne Rennen?`)) { cupResult(c.id, { key: Cup.derive(c).next.key, winner: s.walk }); renderCups(); callNext(); }
  if (s.c === 'add') { addPlayer($('#cupName').value); $('#cupName').focus(); }
  if (s.c === 'create') {
    const id = Date.now(), all = cups();
    all.unshift({ id, date: new Date().toISOString(), name: draft.name.trim() || 'Turnier vom ' + new Date().toLocaleDateString('de-DE'), mode: draft.mode, double: draft.mode !== 'ko' && draft.double,
      unit: draft.unit, target: draft.target, regs: [...draft.regs], players: Cup.shuffle(draft.players), results: [], flip: null });
    if (saveCups(all)) { draft.players = []; draft.name = ''; openCup(id); }
  }
  if (s.c === 'list') { cupId = null; Sound.hush(); renderCups(); }
  if (s.c === 'call') callNext();
  if (s.c === 'flip') { const k = Cup.derive(c).next.key; editCup(c.id, (x) => { x.flip = x.flip === k ? null : k; }); renderCups(); callNext(); }
  if (s.c === 'undo' && confirm('Letztes Ergebnis zurücknehmen und das Rennen wiederholen?')) { editCup(c.id, (x) => { x.results.pop(); x.celebrated = false; x.flip = null; }); renderCups(); }
  if (s.c === 'del' && confirm(`Turnier „${c.name}“ endgültig löschen?`)) { saveCups(cups().filter((x) => x.id !== c.id)); cupId = null; renderCups(); }
  if (s.c === 'race') {
    if (!link) { alert('Bitte zuerst im Fahrerlager die Bahn verbinden oder den Demo-Modus wählen.'); return; }
    const m = Cup.derive(c).next, [first, second] = Cup.lineup(c, m);
    startRace({ mode: c.unit, target: c.target, minLap: 2000, autoAdd: false },
      [first, second].map((name, i) => Object.assign(entry(c.regs[i]), { name })), { id: c.id, name: c.name, label: m.label, key: m.key, first, second });
  }
});
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
renderGrid();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
