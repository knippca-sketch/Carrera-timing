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
  mode: 'laps', laps: 10, minutes: 5, track: '', useCu: true,
  drivers: COLORS.map((color, i) => ({ address: i, name: '', car: '', color, photo: '', active: false })),
}, load('ct.cfg', {}));
const persist = () => save('ct.cfg', cfg);

let link = null, race = null, phase = 'idle'; // idle | grid | running | paused | over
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
  if (m.type === 'status') { cuStart = m.start; followLights(); return; }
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
      <input type="text" data-f="car" maxlength="36" placeholder="Fahrzeug, z. B. Porsche 911 GT3 R #91" value="${esc(d.car)}">
      <div class="row2"><input type="color" data-f="color" value="${esc(d.color)}" aria-label="Teamfarbe">
        <label class="photo">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : 'Foto'}<input type="file" accept="image/*" hidden></label></div>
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
      const k = Math.min(1, 240 / img.width), c = document.createElement('canvas');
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
$('#grid').addEventListener('change', async (e) => {
  if (e.target.type !== 'file' || !e.target.files[0]) return;
  cfg.drivers[e.target.closest('.card').dataset.i].photo = await shrink(e.target.files[0]);
  persist(); renderGrid();
});
$('#grid').addEventListener('click', (e) => {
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
    later(() => link.press(2), 2500);       // Countdown auslösen
    later(() => { if (!sawLights) lamps(0, 'Die Bahn antwortet nicht. START an der Control Unit drücken oder „Sofort los“.'); }, 7000);
  } else {
    for (let i = 1; i <= 5; i++) later(() => lamps(i), 1000 + i * 900);
    later(go, 6500 + Math.random() * 1500);
  }
}
/* Freies Training: ohne Ampel sofort los; eine angehaltene Bahn wird freigegeben */
function freeGo(resume) {
  clearTimers();
  phase = 'grid'; startSequence.resume = resume;
  if (link && cuStart === 1) link.press(2);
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
$('#btnStart').addEventListener('click', async () => {
  const active = cfg.drivers.filter((d) => d.active);
  if (!link) { alert('Bitte zuerst die Bahn verbinden oder den Demo-Modus wählen.'); return; }
  if (!active.length) { alert('Bitte mindestens einen Regler auf „Fährt mit“ stellen.'); return; }
  race = new Core.Race({ mode: cfg.mode, target: { laps: cfg.laps, time: cfg.minutes, free: 0 }[cfg.mode], minLap: 2000 },
    active.map((d) => entry(d.address)), entry);
  lastKey = '';
  $('#tower').innerHTML = '';
  $('#btnPause').textContent = 'Pause';
  show('race');
  render();
  try { wake = await navigator.wakeLock.request('screen'); } catch (e) { wake = null; }
  if (cfg.mode === 'free') freeGo(false); else startSequence(false);
});
$('#btnGo').addEventListener('click', go);
$('#btnCancel').addEventListener('click', () => {
  clearTimers(); $('#lights').hidden = true;
  if (startSequence.resume) { phase = 'paused'; return; }
  quit(); show('setup');
});
$('#btnPause').addEventListener('click', () => {
  if (phase === 'running') {
    phase = 'paused'; pausedAt = performance.now(); race.pause();
    if (link && cfg.useCu && cuStart === 0) link.press(2);
    $('#btnPause').textContent = 'Weiter';
    banner(race.mode === 'free' ? 'Training unterbrochen' : 'Rennen unterbrochen', true);
  } else if (phase === 'paused') {
    $('#banner').hidden = true; $('#btnPause').textContent = 'Pause';
    if (race.mode === 'free') freeGo(true); else startSequence(true);
  }
});
$('#btnStop').addEventListener('click', () => {
  if (race.mode === 'free') { if (race.drivers.some((d) => d.laps)) finish(); else { quit(); show('setup'); } return; }
  if (!race.drivers.some((d) => d.laps)) { if (confirm('Rennen abbrechen?')) { quit(); show('setup'); } return; }
  if (race.flag || confirm('Rennen jetzt beenden und speichern?')) finish();
});
function quit() {
  clearTimers(); phase = 'idle'; race = null;
  $('#banner').hidden = true; $('#lights').hidden = true;
  if (wake) wake.release().catch(() => {});
}

/* ---------- Rennen ---------- */
let bannerTimer;
function banner(text, stay) {
  const b = $('#banner');
  clearTimeout(bannerTimer);
  b.textContent = text; b.hidden = false;
  if (!stay) bannerTimer = setTimeout(() => { b.hidden = true; }, 2500);
}
function handle(ev) {
  if (!ev) return;
  render(ev.d.address);
  if (ev.personal && !(link && link.demo)) {
    save('ct.board', Core.addToBoard(board(), { name: ev.d.name, car: ev.d.car, track: cfg.track.trim(), best: ev.t, date: new Date().toISOString() }));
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
    if (left <= 0 && phase === 'running' && !race.flag) { race.timeUp(); banner('🏁 Zeit abgelaufen, letzte Runde zu Ende fahren'); }
  }
}
setInterval(() => { if (phase === 'running') head(); }, 200);
window.addEventListener('resize', () => render());

/* ---------- Ergebnis und Archiv ---------- */
function finish() {
  if (!race || phase === 'over') return;
  const record = {
    id: Date.now(), date: new Date().toISOString(), mode: race.mode, target: race.target, track: cfg.track, demo: !!(link && link.demo),
    results: race.standings().filter((d) => d.cross.length).map((d) => ({ name: d.name, car: d.car, color: d.color, laps: d.laps, best: d.best, sec: Array.from({ length: race.sectors }, (_, i) => d.secBest[i] ?? null), times: d.times.map((x) => (x.valid ? x.t : null)) })),
  };
  const all = load('ct.races', []);
  all.unshift(record);
  save('ct.races', all);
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
const title = (r) => `${when(r.date)} · ${r.mode === 'free' ? 'Freies Training' : r.mode === 'laps' ? r.target + ' Runden' : r.target + ' Minuten'}${r.track ? ' · ' + r.track : ''}${r.demo ? ' · Demo' : ''}`;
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
    <div class="actions"><button class="primary" data-act="new">Zurück ins Fahrerlager</button><button data-act="arch">Zum Archiv</button><button data-act="del">Eintrag löschen</button></div>`;
  $('#result').onclick = (e) => {
    const a = e.target.dataset.act;
    if (a === 'new') show('setup');
    if (a === 'arch') show('history');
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
    const url = URL.createObjectURL(new Blob([JSON.stringify({ races: load('ct.races', []), board: board() }, null, 1)], { type: 'application/json' }));
    const link_ = Object.assign(document.createElement('a'), { href: url, download: 'carrera-rennen.json' });
    link_.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
});
$('#history').addEventListener('change', async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    const ok = (Array.isArray(data) ? data : data.races).filter((r) => Number.isFinite(r.id) && Array.isArray(r.results) && r.results.every((d) => Array.isArray(d.times)));
    const map = new Map([...load('ct.races', []), ...ok].map((r) => [r.id, r]));
    save('ct.races', [...map.values()].sort((a, b) => b.id - a.id));
    let b = board();
    for (const x of data.board || []) if (Number.isFinite(x.best) && x.date) b = Core.addToBoard(b, { name: String(x.name), car: String(x.car || ''), track: String(x.track || ''), best: x.best, date: x.date });
    save('ct.board', b);
    renderHistory();
  } catch (err) { alert('Die Datei ließ sich nicht lesen.'); }
});
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
renderGrid();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
