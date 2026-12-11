'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Store } = require('../src/main/mind/store');
const { Settings } = require('../src/main/mind/settings');
const { Rules } = require('../src/main/mind/rules');
const { FakeBrain } = require('../src/main/mind/llm');
const { Mind } = require('../src/main/mind/engine');
const { Link } = require('../src/main/link');

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-link-'));
  const store = new Store(dir);
  const settings = new Settings(store);
  const mind = new Mind({ store, brain: new FakeBrain(), settings, rules: new Rules(store), body: null });
  const link = new Link(mind, { version: '0.3', port: 0 });
  link.start();
  await new Promise((r) => setTimeout(r, 100));
  const key = JSON.parse(fs.readFileSync(path.join(dir, 'connect.json'), 'utf8'));
  const base = 'http://127.0.0.1:' + link.port + '/v1';
  const call = async (method, p, body, token) => {
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (token == null ? key.token : token), 'x-client': 'Team lead' }, body: body ? JSON.stringify(body) : undefined });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, json: ct.includes('json') ? await r.json() : null };
  };
  return { mind, link, key, call, dir, store, settings, base };
}

test('the Command Center can find her, talk to her and hand her a task', async () => {
  const { mind, link, key, call, store } = await setup();
  try {
    assert.equal(key.port, link.port);
    assert.equal((fs.statSync(path.join(store.dir, 'connect.json')).mode & 0o777), 0o600, 'key file is private');
    assert.equal((await call('GET', '/hello', null, '')).json.name, 'Ithil');
    assert.equal((await call('GET', '/status', null, 'wrong')).status, 401);
    const st = await call('GET', '/status');
    assert.equal(st.status, 200);
    assert.equal(st.json.name, 'Ithil');
    assert.ok(st.json.drives.curiosity >= 0);
    const t = await call('POST', '/talk', { text: 'Hi Ithil, want to help with the castle walls?' });
    assert.equal(t.status, 200);
    assert.ok(t.json.reply.length > 0);
    const msg = store.chat.items.find((m) => m.role === 'you');
    assert.equal(msg.from, 'Team lead', 'she knows who it came from');
    const task = await call('POST', '/tasks', { goal: 'Write notes on the gate', from: 'Team lead' });
    assert.equal(task.status, 202);
    assert.equal((await call('POST', '/tasks', { goal: 'Another thing' })).status, 409, 'busy');
    const got = await call('GET', '/tasks/' + task.json.taskId);
    assert.equal(got.json.status, 'working');
    assert.equal(store.tasks.items[0].by, 'command-center');
    assert.equal((await call('GET', '/avatar')).status, 404);
    assert.ok(link.view().connected);
  } finally { link.stop(); }
});

test('her live stream sends status first', async () => {
  const { link, key, base } = await setup();
  try {
    const first = await new Promise((resolve, reject) => {
      const req = http.get(base + '/events', { headers: { authorization: 'Bearer ' + key.token } }, (res) => {
        res.once('data', (d) => { resolve(d.toString()); req.destroy(); });
      });
      req.on('error', () => {});
      setTimeout(() => reject(new Error('no event')), 3000);
    });
    assert.match(first, /^event: status/);
  } finally { link.stop(); }
});

test('he can switch Command Center connections off', async () => {
  const { link, call, settings } = await setup();
  try {
    settings.setByUser({ allowCommandCenter: false });
    assert.equal((await call('GET', '/status')).status, 403);
  } finally { link.stop(); }
});

test('a new key locks out the old one', async () => {
  const { link, call, key } = await setup();
  try {
    link.newKey();
    assert.equal((await call('GET', '/status', null, key.token)).status, 401);
    assert.equal((await call('GET', '/status', null, link.token)).status, 200);
  } finally { link.stop(); }
});

test('Server mode on this PC can put her to sleep, and who reached her is noted (no keys)', async () => {
  const { mind, link, call, store } = await setup();
  try {
    assert.equal((await call('POST', '/v1/sleep', {}, 'wrong')).status, 401);
    const r = await call('POST', '/v1/sleep', {});
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    await call('GET', '/v1/status');
    const seen = JSON.parse(fs.readFileSync(path.join(store.dir, 'link-clients.json'), 'utf8'));
    assert.equal(seen['Team lead'].via, 'this PC');
    assert.ok(!JSON.stringify(seen).includes(JSON.parse(fs.readFileSync(path.join(store.dir, 'connect.json'), 'utf8')).token));
  } finally { link.stop(); mind.stop(); }
});

// Dec 11, 2026: his devices on the Hearth network connect by themselves (the owner: "Ithil ai command center ect, all
// need to just auto connect as well"). Hearth Link is faked: CI has no hearth0.
test('start() opens her door (it used to reach for a request that wasn\'t there)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-link-start-'));
  const store = new Store(dir);
  const settings = new Settings(store);
  const mind = new Mind({ store, brain: new FakeBrain(), settings, rules: new Rules(store), body: null });
  const link = new Link(mind, { port: 0, net: { ...require('../src/main/hearthnet'), netStatus: async () => null } });
  try {
    assert.doesNotThrow(() => link.start());
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(link.address(), 'listening');
    assert.equal(link.view().hearth.on, false);
    assert.match(link.view().hearth.missing, /Hearth Link isn't installed/);
  } finally { link.stop(); }
});

test('Hearth network: only his own devices, arriving over hearth0, are let in without the key', async () => {
  const { link, call, settings, base } = await setup();
  const net = require('../src/main/hearthnet');
  const NET = { on: true, running: true, address: '10.77.0.2', host: 'chris-hearth.hearth', peers: [{ id: 'a', name: 'laptop', host: 'laptop.hearth', address: '10.77.0.5', connected: true, relay: false }] };
  let calls = 0;
  link.net = { ...net, netStatus: async () => { calls++; return NET; } };
  try {
    await link.refreshHearth();
    const sock = (remote, local) => ({ socket: { remoteAddress: remote, localAddress: local } });
    assert.equal(await link.fromHearthDevice(sock('::ffff:10.77.0.5', '::ffff:10.77.0.2')), true, 'his laptop over the Hearth network');
    assert.equal(await link.fromHearthDevice(sock('10.77.0.5', '127.0.0.1')), false, 'not arriving on hearth0');
    assert.equal(await link.fromHearthDevice(sock('192.168.1.5', '10.77.0.2')), false, 'not the Hearth network');
    const before = calls;
    assert.equal(await link.fromHearthDevice(sock('10.77.0.66', '10.77.0.2')), false, 'a Hearth address Hearth Link doesn\'t list');
    assert.ok(calls <= before + 1, 'asks Hearth Link again at most once');
    assert.equal(link.hearthWanted(), '10.77.0.2', 'she listens on her Hearth network address by herself');
    assert.equal(link.view().hearth.on, true);
    // Over 127.0.0.1 the key is still needed.
    assert.equal((await call('GET', '/status', null, 'wrong')).status, 401);
    const hello = await (await fetch(base + '/hello')).json();
    assert.equal(hello.keyless, false);
    assert.equal(hello.hearth.host, 'chris-hearth.hearth');
    // He can turn it off; his saved settings are never changed by her.
    const was = JSON.stringify(settings.get());
    await link.refreshHearth();
    assert.equal(JSON.stringify(settings.get()), was, 'nothing saved over his settings');
    settings.setByUser({ allowHearthNetwork: false });
    assert.equal(link.hearthWanted(), '');
    assert.equal(await link.fromHearthDevice(sock('10.77.0.5', '10.77.0.2')), false);
    settings.setByUser({ allowHearthNetwork: true, allowLanConnections: true });
    assert.equal(link.hearthWanted(), '', 'his home network setting already listens everywhere');
  } finally { link.stop(); }
});

test('Hearth network: a new setting, on by default, and his saved settings stay as they were', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-set-'));
  const store = new Store(dir);
  store.writeState('settings', { allowLanConnections: true, allowHearthNetwork: false });
  const s = new Settings(store);
  assert.equal(s.get().allowHearthNetwork, false);
  assert.equal(s.get().allowLanConnections, true);
  const fresh = new Settings(new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-set2-'))));
  assert.equal(fresh.get().allowHearthNetwork, true);
});
