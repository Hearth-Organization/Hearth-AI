'use strict';
// Ithil's door for the Hearth AI Command Center and every other Hearth app. A small local HTTP API with
// a secret key. An app on the same PC reads the key from ~/HearthAI/connect.json; on another device
// it needs no key over the Hearth network, or you paste it in (your home network, only if you allow it).
// For app makers: docs/apps.md. Her rules (mind/rules.js, core/gate.js) hold whoever asks.
// Dec 11, 2026 (the owner: "Ithil ai command center ect, all need to just auto connect"): his own devices on the
// Hearth network (Hearth Link, 10.77.0.0/16 on hearth0, src/main/hearthnet.js) reach her with no key and no setup.
// She also listens on her Hearth network address (only his own paired devices can reach it), and a request that
// arrives there from one of the devices Hearth Link lists as his is let in without the key. Everyone else still
// needs the key. Dec 24, 2026 (the owner: "yes every app can reach her thru the hearth network"): not only the Command
// Center, any Hearth app on those devices. A keyless request must say who's asking (X-Client) and be made to her Hearth
// network name or address: a web page open in a browser on one of his devices can do neither. "Let my devices on the Hearth network connect" (allowHearthNetwork) turns this off.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = 47860;
const HEARTH_CHECK_MS = 60 * 1000;
const clean = (v) => String(v || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, 60);
const bare = (a) => String(a || '').replace(/^::ffff:/i, '');

class Link {
  constructor(mind, o) {
    this.mind = mind;
    this.store = mind.store;
    this.settings = mind.settings;
    this.o = o || {};
    this.server = null;
    this.clients = new Set(); // live event streams
    this.apps = new Map();    // other Hearth apps (X-App) -> when they last asked
    this.lastSeen = 0;
    this.lastClient = null;
    this.listening = false;
    this.error = '';
    this.fileError = '';
    this.file = this.store.p('connect.json');
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (_) {}
    this.token = saved && saved.token ? saved.token : crypto.randomBytes(24).toString('hex');
    this.port = this.o.port != null ? this.o.port : (saved && saved.port) || PORT;
    this.writeFile();
    this.onThought = (t) => this.broadcast('thought', { at: t.at, text: t.text });
    mind.on('thought', this.onThought);
    this._statusTimer = null;
    this.net = this.o.net || require('./hearthnet');
    // What Hearth Link says right now (never saved): this PC's Hearth network address and his devices' addresses.
    this.hearth = { address: '', host: '', peers: new Set(), missing: '', checkedAt: 0 };
    this.hearthServer = null;
    this._hearthTimer = null;
  }
  // Whole or not at all, private from its first byte. If it can't be written she still starts; the screen says why.
  writeFile() {
    const lan = !!this.settings.get().allowLanConnections, tmp = this.file + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify({ app: 'hearth-ai', version: this.o.version || '', name: this.mind.state.name, host: '127.0.0.1', port: this.port, token: this.token, lan, api: '/v1' }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
      this.fileError = '';
    } catch (e) { this.fileError = 'Her key file couldn’t be saved, so the Command Center can’t read the key'; try { fs.rmSync(tmp, { force: true }); } catch (_) {} }
  }
  newKey() { this.token = crypto.randomBytes(24).toString('hex'); this.writeFile(); return this.token; }
  // The Command Center's own state; other Hearth apps are in appsNow(), so one of them never shows as it.
  connected() { return Date.now() - this.lastSeen < 90000 || [...this.clients].some((c) => !c._app); }
  appsNow() {
    const now = Date.now(), out = new Set([...this.clients].map((c) => c._app).filter(Boolean));
    for (const [name, at] of this.apps) { if (now - at < 90000) out.add(name); else this.apps.delete(name); }
    return [...out];
  }
  view() {
    const st = this.settings.get();
    return {
      // Is her door really open? `error` says in plain words why not.
      open: this.listening, error: this.error || this.fileError || '',
      enabled: st.allowCommandCenter !== false, connected: this.connected(), client: this.lastClient, apps: this.appsNow(), port: this.port, lan: !!st.allowLanConnections, keyFile: this.file,
      // The Hearth network as it is now: { allowed, on, address, host, listening, missing }.
      hearth: { allowed: st.allowHearthNetwork !== false, on: Boolean(this.hearth.address), address: this.hearth.address, host: this.hearth.host, devices: this.hearth.peers.size, listening: Boolean(this.hearthServer) || Boolean(st.allowLanConnections && this.server && this.hearth.address), missing: this.hearth.missing },
    };
  }

  // Ask Hearth Link who's on the Hearth network (at start, every minute, and when an address of the Hearth network she
  // doesn't know yet knocks). Never throws: no Hearth Link just means no Hearth network, said in plain words.
  async refreshHearth() {
    const n = this._hearthAsk = (this._hearthAsk || 0) + 1;
    let s = null;
    try { s = await this.net.netStatus(this.o.execFileImpl); } catch (_) { s = null; }
    if (n !== this._hearthAsk) return this.hearth; // a newer answer wins
    const up = s && s.on !== false && s.address;
    this.hearth = {
      address: up ? s.address : '',
      host: up ? s.host || '' : '',
      peers: new Set(up ? s.peers.map((p) => p.address) : []),
      missing: !s ? 'Hearth Link isn\'t installed or isn\'t answering' : !up ? 'The Hearth network is off on this PC' : '',
      checkedAt: Date.now(),
    };
    this.listenHearth();
    return this.hearth;
  }

  // The address to listen on for the Hearth network, or '' (Command Center off, Hearth network off or not allowed, or
  // already reachable because he allowed his home network, which listens everywhere).
  hearthWanted() {
    const st = this.settings.get();
    if (!this.server || st.allowCommandCenter === false || st.allowHearthNetwork === false || st.allowLanConnections) return '';
    return this.net.isHearthV4(this.hearth.address) ? this.hearth.address : '';
  }

  listenHearth() {
    const want = this.hearthWanted();
    const have = this.hearthServer && this.hearthServer._hearthAddress;
    if (want === (have || '')) return;
    if (this.hearthServer) { try { this.hearthServer.close(); } catch (_) {} this.hearthServer = null; }
    if (!want || !this.port) return;
    const srv = http.createServer((req, res) => this.handle(req, res).catch((e) => this.send(res, 500, { error: String(e.message || e) })));
    srv._hearthAddress = want;
    // hearth0 going away (Hearth Link stopped) is not her failing: the next check listens again.
    srv.on('error', () => { if (this.hearthServer === srv) this.hearthServer = null; try { srv.close(); } catch (_) {} });
    srv.listen(this.port, want);
    this.hearthServer = srv;
  }

  // A request that came in over the Hearth network from one of his own devices (Hearth Link's list).
  async fromHearthDevice(req) {
    if (this.settings.get().allowHearthNetwork === false) return false;
    const remote = bare(req.socket.remoteAddress), local = bare(req.socket.localAddress);
    if (!this.net.isHearthV4(remote) || !this.hearth.address || local !== this.hearth.address) return false;
    if (!this.hearth.peers.has(remote) && Date.now() - this.hearth.checkedAt > 10000) await this.refreshHearth();
    return this.hearth.peers.has(remote) && local === this.hearth.address;
  }

  // A web page can't set X-Client on a request to another address without asking first (and she never says yes), and
  // one that points its own name at her address still sends that name as the Host.
  saysWho(req) {
    let host = '';
    try { host = new URL('http://' + String(req.headers.host || '')).hostname; } catch (_) {}
    return Boolean(clean(req.headers['x-client'])) && (this.net.isHearthV4(host) || this.net.isHearthName(host));
  }

  start() {
    this.stop();
    const st = this.settings.get();
    if (st.allowCommandCenter === false) return;
    const host = st.allowLanConnections ? '0.0.0.0' : '127.0.0.1';
    this.writeFile();
    this.server = http.createServer((req, res) => this.handle(req, res).catch((e) => this.send(res, 500, { error: String(e.message || e) })));
    const srv = this.server;
    srv.on('error', (e) => {
      if (this.server !== srv) return;
      this.listening = false;
      this.error = e.code === 'EADDRINUSE' ? 'Something else on this PC is using port ' + this.port + ', so the Command Center can’t reach her' : 'Her door for the Command Center couldn’t open';
      this.mind.emit('error', e); this.mind.emit('update');
    });
    srv.listen(this.port, host, () => {
      if (this.server === srv) { this.listening = true; this.error = ''; this.mind.emit('update'); } if (!this.port) { this.port = this.server.address().port; this.writeFile(); } });
    this._statusTimer = setInterval(() => { if (this.clients.size) this.broadcast('status', this.status()); }, 5000);
    // The Hearth network: by itself, at start and every minute (one small call to Hearth Link, nothing busy at rest).
    this.refreshHearth().catch(() => {});
    this._hearthTimer = setInterval(() => this.refreshHearth().catch(() => {}), HEARTH_CHECK_MS);
    if (this._hearthTimer.unref) this._hearthTimer.unref();
  }
  stop() {
    if (this._statusTimer) clearInterval(this._statusTimer);
    if (this._hearthTimer) clearInterval(this._hearthTimer);
    this._statusTimer = this._hearthTimer = null;
    if (this.hearthServer) { try { this.hearthServer.close(); } catch (_) {} this.hearthServer = null; }
    for (const c of this.clients) { try { c.end(); } catch (_) {} }
    this.clients.clear();
    this.listening = false;
    this.error = '';
    if (this.server) { this.server.close(); this.server = null; }
  }
  address() { return this.server && this.server.address(); }

  send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
  }
  body(req) {
    return new Promise((resolve, reject) => {
      let n = 0; const parts = [];
      req.on('data', (c) => { n += c.length; if (n > 256 * 1024) { reject(new Error('Too big')); req.destroy(); } else parts.push(c); });
      req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString()) : {}); } catch (_) { reject(new Error('Bad JSON')); } });
    });
  }
  authed(req) {
    const h = req.headers.authorization || '';
    const t = h.startsWith('Bearer ') ? h.slice(7) : '';
    const a = Buffer.from(t), b = Buffer.from(this.token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  // Who reached her, for Hearth OS Server mode's "Reach her from" (~/HearthAI/link-clients.json; names and how, no keys).
  noteClient(name, addr) {
    const now = Date.now(), key = String(name).slice(0, 60);
    this.seen = this.seen || {};
    const a = String(addr || '').replace(/^::ffff:/, '');
    const via = this.net.via(a);
    const prev = this.seen[key];
    this.seen[key] = { at: now, via };
    if (prev && prev.via === via && now - prev.at < 60000) return;
    try {
      const file = this.mind.store.p('link-clients.json');
      const tmp = file + '.' + process.pid + '.tmp';
      require('fs').writeFileSync(tmp, JSON.stringify(this.seen));
      require('fs').renameSync(tmp, file);
    } catch (_) {}
  }

  status() {
    const s = this.mind.state, d = s.drives;
    return {
      name: s.name, status: s.status, detail: s.statusDetail, mood: s.current.mood, thought: s.current.thought, wants: s.current.wants,
      drives: { curiosity: d.curiosity, energy: d.energy, confidence: d.confidence, satisfaction: d.satisfaction, boredom: d.boredom, frustration: d.frustration },
      spotlight: s.spotlight ? s.spotlight.label : null,
      busy: !!s.activeTaskId,
      brain: Object.assign({ model: this.mind.growth ? this.mind.growth.activeModel() : null, generation: this.mind.growth ? this.mind.growth.active().gen : 0 },
        // 0.6 (added fields only): which engine is answering (colibri | ollama) and with which model.
        this.mind.brain && this.mind.brain.status ? (() => { const e = this.mind.brain.status(); return { engine: e.answering, engineReachable: e.now != null, engineModel: e.model || null, engineMode: e.mode, tokensPerSec: e.tokensPerSec }; })() : {}),
      expression: require('./mind/view').expression(this.mind),
      version: this.o.version || ''
    };
  }

  broadcast(type, data) {
    const line = 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const c of this.clients) { try { c.write(line); } catch (_) {} }
  }

  async handle(req, res) {
    const u = new URL(req.url, 'http://x');
    const mine = await this.fromHearthDevice(req);
    // keyless: true tells a Command Center on another of his devices that it can connect with no key (added field).
    if (u.pathname === '/v1/hello') return this.send(res, 200, { app: 'hearth-ai', name: this.mind.state.name, version: this.o.version || '', auth: mine ? 'none: your device on the Hearth network' : 'Bearer token from ~/HearthAI/connect.json', keyless: mine, hearth: this.hearth.address ? { address: this.hearth.address, host: this.hearth.host } : null });
    if (!mine && !this.authed(req)) return this.send(res, 401, { error: 'Missing or wrong key. Read it from ~/HearthAI/connect.json.' });
    if (mine && !this.authed(req) && !this.saysWho(req)) return this.send(res, 400, { error: 'Say which app is asking (the X-Client header), and ask at her Hearth network name or address.' });
    // Hearth OS Server mode (on this PC only) can put her to sleep: the owner's "Put her to sleep" on his dashboard.
    const local = /^(::1|127\.|::ffff:127\.)/.test(String(req.socket.remoteAddress || ''));
    if (req.method === 'POST' && u.pathname === '/v1/sleep') {
      if (!local) return this.send(res, 403, { error: 'Only Hearth on this PC can put her to sleep.' });
      if (this.mind.state.status === 'sleeping') return this.send(res, 200, { ok: true, already: true });
      this.mind.moment('He put me to sleep from Server mode.', 'self');
      this.mind.sleep();
      return this.send(res, 200, { ok: true });
    }
    const app = clean(req.headers['x-app']) || null; // another Hearth app; the Command Center doesn't send it
    this.noteClient(app || String(req.headers['x-client'] || 'AI Command Center'), req.socket.remoteAddress);
    const st = this.settings.get();
    if (st.allowCommandCenter === false) return this.send(res, 403, { error: 'He turned off connections from the Command Center and other Hearth apps.' });
    const from = String(req.headers['x-client'] || app || 'AI Command Center').slice(0, 60);
    if (app) { if (this.apps.size < 50 || this.apps.has(app)) this.apps.set(app, Date.now()); }
    else { this.lastSeen = Date.now(); this.lastClient = from; }

    if (req.method === 'GET' && u.pathname === '/v1/status') return this.send(res, 200, this.status());

    if (req.method === 'GET' && u.pathname === '/v1/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write('event: status\ndata: ' + JSON.stringify(this.status()) + '\n\n');
      res._app = app;
      this.clients.add(res);
      this.mind.emit('update');
      req.on('close', () => { this.clients.delete(res); this.mind.emit('update'); });
      return;
    }

    if (req.method === 'POST' && u.pathname === '/v1/talk') {
      const b = await this.body(req);
      if (!b.text) return this.send(res, 400, { error: 'text is required' });
      // Hearth OS Server mode on this PC talks for him (his own words), not as a teammate.
      const who = local && from === 'Hearth Server mode' ? null : (b.from || from);
      const msg = await this.mind.talk(b.text, { from: who, app, via: 'command-center' });
      return this.send(res, 200, { reply: msg.text, mood: this.mind.state.current.mood, error: !!msg.error });
    }

    if (req.method === 'POST' && u.pathname === '/v1/tasks') {
      const b = await this.body(req);
      if (!b.goal) return this.send(res, 400, { error: 'goal is required' });
      if (this.mind.state.activeTaskId) return this.send(res, 409, { error: 'She is already working on something.', taskId: this.mind.state.activeTaskId });
      const cwd = b.folder && this.mind.rules.inAllowedFolder(b.folder) ? b.folder : undefined;
      const t = await this.mind.startTask({ goal: String(b.goal).slice(0, 300), cwd, by: 'command-center', from: b.from || from });
      if (!t) return this.send(res, 400, { error: 'Could not start it.' });
      this.mind.emit('update');
      return this.send(res, 202, { taskId: t.id, branch: t.branch, folder: t.cwd });
    }

    const tm = u.pathname.match(/^\/v1\/tasks\/([\w-]+)$/);
    if (req.method === 'GET' && tm) {
      const t = this.mind.store.tasks.items.find((x) => x.id === tm[1]);
      if (!t) return this.send(res, 404, { error: 'No such task.' });
      return this.send(res, 200, { id: t.id, title: t.title, status: t.status, summary: t.summary || '', branch: t.branch, steps: (t.steps || []).length, startedAt: t.at, endedAt: t.endedAt || null });
    }

    if (req.method === 'GET' && u.pathname === '/v1/avatar') {
      const expr = require('./mind/view').expression(this.mind).toLowerCase();
      const av = this.settings.get().avatar;
      const live = path.join(this.store.p('avatar'), 'live.png');
      const file = (av.bodyType === 'vrm' || av.bodyType === 'live2d') && fs.existsSync(live) ? live : path.join(this.store.p('avatar'), expr + '.png');
      const alt = path.join(this.store.p('avatar'), 'calm.png');
      const f = fs.existsSync(file) ? file : fs.existsSync(alt) ? alt : null;
      if (!f) return this.send(res, 404, { error: 'She hasn’t been drawn yet.' });
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'x-expression': expr, 'x-framing': (av.bodyType === 'vrm' || av.bodyType === 'live2d' ? (av.camera || 'full') : (av.framing || 'full')) });
      return fs.createReadStream(f).pipe(res);
    }

    return this.send(res, 404, { error: 'Unknown endpoint.' });
  }
}

module.exports = { Link, PORT };
