/* Protokoll der Carrera Control Unit (nach github.com/tkem/carreralib, MIT) und Rennlogik. */
(function (root) {
'use strict';
const nib = (c) => c.charCodeAt(0) & 15;
const sum = (s) => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) & 15;

/* Antwort auf '?' -> {type:'timer'|'status'} oder null. Über Bluetooth fehlt das '?' und am Ende steht '$'. */
function parse(msg) {
  if (msg.endsWith('$')) msg = msg.slice(0, -1);
  if (msg.startsWith('?')) msg = msg.slice(1);
  if (msg.startsWith(':')) {
    // ':' + 8x Tank, Ampel, Modus, Pit(2), Anzeige, (evtl. 2 Extrabytes), Prüfsumme
    if (msg.length < 15 || sum(msg.slice(0, -1)) !== nib(msg.slice(-1))) return null;
    return { type: 'status', start: nib(msg[9]) };
  }
  if (msg.length !== 11 || sum(msg.slice(0, 10)) !== nib(msg[10])) return null;
  const order = [24, 28, 16, 20, 8, 12, 0, 4];
  let ts = 0;
  order.forEach((shift, i) => { ts += nib(msg[1 + i]) * 2 ** shift; });
  const address = nib(msg[0]) - 1;
  if (address < 0 || address > 7) return null;
  return { type: 'timer', address, ts, sector: nib(msg[9]) };
}
/* Für den Demo-Modus und die Tests */
function encodeTimer(address, ts, sector = 1) {
  const ch = (v) => String.fromCharCode(48 + v);
  let s = ch(address + 1);
  for (const shift of [24, 28, 16, 20, 8, 12, 0, 4]) s += ch(Math.floor(ts / 2 ** shift) % 16);
  s += ch(sector);
  return s + ch(sum(s)) + '$';
}
function encodeStatus(start) {
  const ch = (v) => String.fromCharCode(48 + v);
  const s = ':' + '?'.repeat(8) + ch(start) + '0006';
  return s + ch(sum(s)) + '$';
}
/* Tastendruck auf der Control Unit (2 = START) */
function pressCommand(button) {
  const s = 'T' + String.fromCharCode(48 + button);
  return s + String.fromCharCode(48 + sum(s));
}

class Race {
  constructor({ mode, target, minLap = 2000, autoAdd = true }, entries, makeEntry) {
    Object.assign(this, { mode, target, minLap, autoAdd, makeEntry });
    this.drivers = [];
    this.flag = false;       // Zielflagge gezeigt
    this.best = null;        // {t, address, lap}
    this.lanes = [];         // Check Lanes in Fahrtrichtung; leer = keine in der Strecke
    this.secBest = [];       // schnellste Zeit je Sektor
    entries.forEach((e) => this.add(e));
  }
  add(e) {
    const d = Object.assign({ laps: 0, times: [], cross: [], last: null, best: null, finished: false, tainted: false, marks: {}, sec: [], secBest: [] }, e);
    this.drivers.push(d);
    return d;
  }
  driver(address) { return this.drivers.find((d) => d.address === address); }
  get sectors() { return this.lanes.length ? this.lanes.length + 1 : 0; }
  setSector(d, i, t) {
    d.sec[i] = t;
    if (t === null || d.tainted) return;
    if (d.secBest[i] == null || t < d.secBest[i]) d.secBest[i] = t;
    if (this.secBest[i] == null || t < this.secBest[i]) this.secBest[i] = t;
  }
  /* Überfahrt einer Check Lane (Sensor 2 oder 3). */
  sector(address, ts, lane) {
    const d = this.driver(address);
    if (!d || d.finished || !d.cross.length || d.marks[lane] != null) return null;
    if (!Object.keys(d.marks).length) d.sec = [];        // neue Runde: alte Sektoren weg
    if (!this.lanes.includes(lane)) this.lanes.push(lane);
    d.marks[lane] = ts;
    const i = this.lanes.indexOf(lane);
    if (this.lanes.slice(i + 1).some((l) => d.marks[l] != null)) {
      // Reihenfolge war falsch gelernt (Sensor in der ersten Runde verpasst): neu ordnen
      this.lanes.sort((a, b) => (d.marks[a] ?? Infinity) - (d.marks[b] ?? Infinity));
      this.secBest = [];
      this.drivers.forEach((x) => { x.sec = []; x.secBest = []; });
      return { type: 'sector', d };
    }
    const from = i === 0 ? d.cross[d.laps] : d.marks[this.lanes[i - 1]];
    this.setSector(d, i, from != null && ts > from ? ts - from : null);
    return { type: 'sector', d };
  }
  /* Überfahrt der Ziellinie. Liefert ein Ereignis oder null. */
  crossing(address, ts) {
    if (address > 5) return null;                      // Pace Car, Ghost Car
    let d = this.driver(address);
    if (!d) {
      if (!this.autoAdd || this.flag) return null;
      d = this.add(this.makeEntry(address));
    }
    if (d.finished) return null;
    if (!d.cross.length) {                              // erste Überfahrt: Uhr startet
      d.cross[0] = ts;
      return { type: 'start', d };
    }
    const t = ts - d.cross[d.laps];
    if (t >= 0 && t < this.minLap) return null;         // Doppelauslösung
    if (this.lanes.length) {
      const m = d.marks[this.lanes[this.lanes.length - 1]];
      if (!Object.keys(d.marks).length) d.sec = [];
      this.setSector(d, this.lanes.length, m != null && ts > m ? ts - m : null);
    }
    d.marks = {};
    d.laps += 1;
    d.cross[d.laps] = ts;
    const valid = !d.tainted && t > 0;
    d.tainted = false;
    d.times.push({ t, valid });
    d.last = valid ? t : null;            // unterbrochene Runde: keine Zeit
    const ev = { type: 'lap', d, t };
    if (valid) {
      if (d.best === null || t < d.best) { d.best = t; ev.personal = true; }
      if (!this.best || t < this.best.t) { this.best = { t, address, lap: d.laps }; ev.fastest = true; }
    }
    if (this.mode === 'laps' && d.laps >= this.target) this.flag = true;
    if (this.flag) { d.finished = true; ev.finished = true; }
    return ev;
  }
  timeUp() { this.flag = true; }
  pause() { this.drivers.forEach((d) => { d.tainted = true; }); }
  standings() {
    if (this.mode === 'free') {                          // Training: nach bester Runde
      return [...this.drivers].sort((a, b) => ((a.best ?? Infinity) - (b.best ?? Infinity) || 0) || (b.laps - a.laps) || (a.address - b.address));
    }
    return [...this.drivers].sort((a, b) =>
      (b.laps - a.laps) ||
      ((a.cross[a.laps] ?? Infinity) - (b.cross[b.laps] ?? Infinity)) ||
      (a.address - b.address));
  }
  gap(d, leader) {
    if (d === leader || !d.laps) return '';
    const behind = leader.laps - d.laps;
    if (behind >= 2) return '+' + behind + ' Rd';
    return '+' + ((d.cross[d.laps] - leader.cross[d.laps]) / 1000).toFixed(3);
  }
  done() {
    const active = this.drivers.filter((d) => d.cross.length);
    return this.flag && active.length > 0 && active.every((d) => d.finished);
  }
}
/* Bestenliste: je Fahrer, Fahrzeug und Strecke nur die schnellste Runde. */
function addToBoard(board, e) {
  const same = (x) => x.name === e.name && x.car === e.car && x.track === e.track;
  const old = board.find(same);
  if (old && old.best <= e.best) return board;
  return [...board.filter((x) => !same(x)), e].sort((a, b) => a.best - b.best);
}
const api = { addToBoard, parse, encodeTimer, encodeStatus, pressCommand, Race };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
