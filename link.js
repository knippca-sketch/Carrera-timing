/* Verbindung zur Bahn: echt (Bluetooth über AppConnect) oder simuliert. Beide liefern dieselben Nachrichten. */
(function () {
'use strict';
const SERVICE = '39df7777-b1b4-b90b-57f1-7144ae4e4a6a';
const OUTPUT = '39df8888-b1b4-b90b-57f1-7144ae4e4a6a';
const NOTIFY = '39df9999-b1b4-b90b-57f1-7144ae4e4a6a';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

class BleLink {
  constructor(onMessage, onState) {
    Object.assign(this, { onMessage, onState, queue: [], alive: false, demo: false, waiter: null });
  }
  static supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }
  async connect(all) {
    const search = all ? { acceptAllDevices: true } : { filters: [{ name: 'Control_Unit' }, { services: [SERVICE] }] };
    this.device = await navigator.bluetooth.requestDevice({ ...search, optionalServices: [SERVICE] });
    this.device.addEventListener('gattserverdisconnected', () => this.lost());
    this.alive = true;
    await this.open();
    this.loop();
  }
  async open() {
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    this.out = await service.getCharacteristic(OUTPUT);
    const notify = await service.getCharacteristic(NOTIFY);
    await notify.startNotifications();
    notify.addEventListener('characteristicvaluechanged', (e) => {
      const msg = String.fromCharCode(...new Uint8Array(e.target.value.buffer));
      this.onMessage(msg);
      if (this.waiter) this.waiter();
    });
    this.ready = true;
    this.onState('on');
  }
  async lost() {
    this.ready = false;
    if (!this.alive) return;
    this.onState('retry');
    while (this.alive && !this.ready) {
      try { await this.open(); } catch (e) { await sleep(1500); }
    }
  }
  /* Ununterbrochen abfragen; Befehle reihen sich dazwischen ein. */
  async loop() {
    while (this.alive) {
      if (!this.ready) { await sleep(200); continue; }
      try {
        const cmd = this.queue.shift() || '?';
        const answer = new Promise((r) => { this.waiter = r; });
        await (this.out.writeValueWithoutResponse ? this.out.writeValueWithoutResponse(bytes(cmd)) : this.out.writeValue(bytes(cmd)));
        await Promise.race([answer, sleep(500)]);
        await sleep(40);
      } catch (e) { await sleep(300); }
    }
  }
  press(button) { this.queue.push(Core.pressCommand(button)); }
  close() { this.alive = false; this.onState('off'); try { this.device.gatt.disconnect(); } catch (e) { /* egal */ } }
}

class DemoLink {
  constructor(onMessage, onState, cars) {
    Object.assign(this, { onMessage, onState, cars, demo: true, start: 0, next: new Map() });
  }
  async connect() {
    this.t0 = performance.now();
    this.timer = setInterval(() => this.tick(), 50);
    this.onState('demo');
  }
  now() { return Math.round(performance.now() - this.t0); }
  lapTime(a) { return 5200 + a * 130 + Math.random() * 900 + (Math.random() < 0.05 ? 2500 : 0); }
  tick() {
    this.onMessage(Core.encodeStatus(this.start));
    if (this.start !== 0 || !this.cars().length) { this.next.clear(); this.plan = []; return; }
    const now = this.now();
    this.plan = (this.plan || []).filter((p) => {
      if (p.t > now) return true;
      this.onMessage(Core.encodeTimer(p.a, p.t, p.lane));
      return false;
    });
    for (const a of this.cars()) {
      if (!this.next.has(a)) this.next.set(a, now + 400 + Math.random() * 500);
      else if (now >= this.next.get(a)) {
        this.onMessage(Core.encodeTimer(a, Math.round(this.next.get(a))));
        const t = this.next.get(a), lap = this.lapTime(a);
        if (this.lanes) this.plan.push({ a, lane: 2, t: Math.round(t + lap * (0.3 + Math.random() * 0.02)) }, { a, lane: 3, t: Math.round(t + lap * (0.66 + Math.random() * 0.02)) });
        this.next.set(a, t + lap);
      }
    }
  }
  press(button) {
    if (button !== 2) return;
    if (this.start === 0) { this.start = 1; return; }
    if (this.start === 1) {
      this.start = 2;
      const step = () => { if (this.start >= 2 && this.start < 7) { this.start += 1; setTimeout(step, 800); } else if (this.start === 7) this.start = 0; };
      setTimeout(step, 800);
    }
  }
  close() { clearInterval(this.timer); this.onState('off'); }
}
window.BleLink = BleLink;
window.DemoLink = DemoLink;
})();
