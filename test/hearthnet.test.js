'use strict';
// The Hearth network (src/main/hearthnet.js; the owner, Dec 11, 2026: "Everthing that uses tail scale needs to be
// replace with hearth network ... all need to just auto connect as well"). Hearth Link first, Tailscale as a fallback.
const test = require('node:test');
const assert = require('node:assert');
const net = require('../src/main/hearthnet');

const NET = { on: true, running: true, address: '10.77.0.2', host: 'laptop.hearth', peers: [
  { id: 'a', name: 'chris-hearth', host: 'chris-hearth.hearth', address: '10.77.0.5', connected: true, relay: false },
  { id: 'b', name: 'tv', host: 'tv.hearth', address: '10.77.0.12', connected: false, relay: false },
  { id: 'x', name: 'odd', address: '192.168.1.4', connected: true },
  { id: 'me', name: 'me again', address: '10.77.0.2', connected: true },
] };
const TS = { Self: { HostName: 'laptop', UserID: 7, TailscaleIPs: ['100.81.0.1'] }, Peer: {
  a: { HostName: 'chris-hearth', UserID: 7, Online: true, TailscaleIPs: ['100.72.99.97'] },
  d: { HostName: 'old-pc', UserID: 7, Online: true, TailscaleIPs: ['100.72.1.1'] },
} };
const exec = (have) => (cmd, args, opts, cb) => {
  const k = [cmd, ...args].join(' ');
  if (k in have) return setImmediate(() => cb(null, have[k]));
  setImmediate(() => cb(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }), ''));
};

test('only Hearth network addresses and names are taken from Hearth Link', () => {
  const s = net.statusFrom(JSON.stringify(NET));
  assert.equal(s.address, '10.77.0.2');
  assert.deepStrictEqual(s.peers.map((p) => p.address), ['10.77.0.5', '10.77.0.12'], 'not a home address, not this PC');
  assert.equal(net.statusFrom('not json'), null);
  assert.equal(net.statusFrom(JSON.stringify({ on: true, address: '8.8.8.8', peers: 'x' })).address, '');
  assert.ok(net.isHearthV4('10.77.255.1') && !net.isHearthV4('10.78.0.1') && !net.isHearthV4('10.77.0'));
  assert.ok(net.isMine('chris-hearth.hearth') && net.isMine('10.77.0.5') && net.isMine('::ffff:10.77.0.5') && net.isMine('100.72.99.97'));
  assert.ok(!net.isMine('8.8.8.8') && !net.isMine('evil.com') && !net.isMine('hearth'));
  assert.equal(net.via('::ffff:10.77.0.5'), 'Hearth network');
  assert.equal(net.via('127.0.0.1'), 'this PC');
  assert.equal(net.via('100.72.99.97'), 'Tailscale');
  assert.equal(net.via('192.168.1.4'), 'home network');
});

test('Hearth network first; Tailscale only for devices not on it; only connected devices', () => {
  const list = net.merge(net.statusFrom(JSON.stringify(NET)), net.tailscaleFrom(JSON.stringify(TS)));
  assert.deepStrictEqual(list.map((p) => [p.name, p.ip, p.via, p.self]), [
    ['laptop', '10.77.0.2', 'hearth', true],
    ['chris-hearth', '10.77.0.5', 'hearth', false],
    ['old-pc', '100.72.1.1', 'tailscale', false],
  ]);
});

test('hearth-link is found through the Hearth Store (hearth-part), else on PATH; missing is said, never thrown', async () => {
  const store = await net.devices(exec({ 'hearth-part path hearth-link': '/opt/parts/hearth-link\n', '/opt/parts/hearth-link call net.status': JSON.stringify(NET) }));
  assert.equal(store.list.length, 2);
  assert.equal(store.missing, '');
  const onPath = await net.devices(exec({ 'hearth-link call net.status': JSON.stringify(NET), 'tailscale status --json': JSON.stringify(TS) }));
  assert.equal(onPath.list[1].ip, '10.77.0.5');
  assert.equal(onPath.tailscale, true);
  const off = await net.devices(exec({ 'hearth-link call net.status': JSON.stringify({ on: false, running: false, address: '', peers: [] }) }));
  assert.match(off.missing, /Hearth network is off/);
  const none = await net.devices(exec({}));
  assert.deepStrictEqual(none.list, []);
  assert.match(none.missing, /Hearth Link isn't installed/);
  const throws = await net.devices(() => { throw new Error('no spawn'); });
  assert.deepStrictEqual(throws.list, []);
});
