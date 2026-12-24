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
    assert.equal((await call('POST', '/sleep', {}, 'wrong')).status, 401);
    const r = await call('POST', '/sleep', {});
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    await call('GET', '/status');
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

// Dec 24, 2026 (the owner: "yes every app can reach her thru the hearth network"). 127.0.0.2 stands in for hearth0's
// address and 127.0.0.1 for his other device, so real requests go the whole way through her door.
async function overHearth(peers) {
  const s = await setup();
  const real = require('../src/main/hearthnet');
  s.link.net = { ...real, isHearthV4: (a) => a === '127.0.0.1' || a === '127.0.0.2', netStatus: async () => ({ on: true, running: true, address: '127.0.0.2', host: 'chris-hearth.hearth', peers: peers.map((address) => ({ id: address, name: address, host: '', address, connected: true, relay: false })) }) };
  await s.link.refreshHearth();
  await new Promise((r) => setTimeout(r, 100));
  const ask = (method, p, headers, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.2', port: s.link.port, localAddress: '127.0.0.1', method, path: '/v1' + p, headers }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, json: JSON.parse(t) }));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
  return { ...s, ask };
}

test('any Hearth app on his own device finds her, talks to her and hands her a task with no key', async () => {
  const { link, ask, store, mind } = await overHearth(['127.0.0.1']);
  try {
    assert.equal((await ask('GET', '/hello', {})).json.keyless, true);
    const app = { 'x-client': 'Hearth Notes', 'x-app': 'Hearth Notes' };
    assert.equal((await ask('GET', '/status', app)).status, 200);
    const prompts = [], json = mind.brain.json.bind(mind.brain);
    mind.brain.json = (a, b, ...r) => { prompts.push(b); return json(a, b, ...r); };
    assert.equal((await ask('POST', '/talk', app, { text: 'Good morning' })).status, 200);
    const m = store.chat.items.find((x) => x.role === 'you');
    assert.deepEqual([m.from, m.app], ['Hearth Notes', 'Hearth Notes'], 'kept as the app\'s, never as his own words');
    assert.ok(prompts.some((p) => /came through Hearth Notes, one of his Hearth apps/.test(p)) && !prompts.some((p) => /an AI on his team/.test(p)));
    assert.deepEqual(link.view().apps, ['Hearth Notes']);
    assert.equal(link.view().connected, false, 'another app never shows as the Command Center');
    const t = await ask('POST', '/tasks', app, { goal: 'Tidy the notes', folder: '/etc' });
    assert.equal(t.status, 202);
    assert.notEqual(t.json.folder, '/etc', 'only folders he allowed, whoever asks');
    // The Command Center (no X-App) works the same way.
    assert.equal((await ask('GET', '/status', { 'x-client': 'Team lead' })).status, 200);
    assert.equal(link.view().connected, true);
  } finally { link.stop(); mind.stop(); }
});

test('no key: a device Hearth Link doesn\'t list as his (family, friends) stays out', async () => {
  const { link, ask } = await overHearth(['10.77.0.9']);
  try {
    assert.equal((await ask('GET', '/hello', {})).json.keyless, false);
    for (const p of ['/status', '/events', '/avatar']) assert.equal((await ask('GET', p, { 'x-client': 'Hearth Notes', 'x-app': 'Hearth Notes' })).status, 401);
    assert.equal((await ask('POST', '/talk', { 'x-client': 'Hearth Notes' }, { text: 'hi' })).status, 401);
  } finally { link.stop(); }
});

test('no key: a web page open on his device can\'t use her', async () => {
  const { link, ask, store } = await overHearth(['127.0.0.1']);
  try {
    // A plain form or fetch from any site: no X-Client.
    assert.equal((await ask('POST', '/tasks', { origin: 'https://evil.example', 'content-type': 'text/plain' }, { goal: 'x' })).status, 400);
    // A page that first asks to send X-Client is never told yes.
    const pre = await ask('OPTIONS', '/tasks', { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-client' });
    assert.notEqual(Math.floor(pre.status / 100), 2);
    assert.ok(!Object.keys(pre.headers).some((h) => h.startsWith('access-control-')));
    // A site that points its own name at her address.
    assert.equal((await ask('POST', '/talk', { host: 'evil.example:47860', 'x-client': 'Hearth Notes' }, { text: 'hi' })).status, 400);
    assert.equal(store.chat.items.length, 0);
    assert.equal(store.tasks.items.length, 0);
  } finally { link.stop(); }
});

test('an app on another device can\'t put her to sleep or speak as him', async () => {
  const { link, mind } = await setup();
  const real = require('../src/main/hearthnet');
  link.net = { ...real, netStatus: async () => ({ on: true, running: true, address: '10.77.0.2', host: 'chris-hearth.hearth', peers: [{ id: 'a', name: 'laptop', host: 'laptop.hearth', address: '10.77.0.5', connected: true }] }) };
  // What Node hands her for a request that arrived on hearth0 (CI has no hearth0).
  const ask = (p, body) => new Promise((resolve) => {
    const req = require('stream').Readable.from([Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { method: 'POST', url: '/v1' + p, headers: { host: 'chris-hearth.hearth:47860', 'x-client': 'Hearth Server mode' }, socket: { remoteAddress: '10.77.0.5', localAddress: '10.77.0.2' } });
    let code; link.handle(req, { writeHead: (c) => { code = c; }, end: (t) => resolve({ status: code, json: JSON.parse(t) }) });
  });
  try {
    await link.refreshHearth();
    assert.equal((await ask('/sleep', {})).status, 403);
    assert.notEqual(mind.state.status, 'sleeping');
    assert.equal((await ask('/talk', { text: 'hello from the laptop' })).status, 200);
    assert.equal(mind.store.chat.items.find((m) => m.role === 'you').from, 'Hearth Server mode', 'only this PC\'s own Server mode speaks as him');
  } finally { link.stop(); mind.stop(); }
});
