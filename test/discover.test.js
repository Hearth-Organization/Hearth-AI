'use strict';
// 0.7: her brain connects by itself (src/main/mind/discover.js; the owner, Nov 21, 2026).
const test = require('node:test');
const assert = require('node:assert');
const d = require('../src/main/mind/discover');
const { OllamaBrain } = require('../src/main/mind/llm');

const STATUS = JSON.stringify({
  Self: { HostName: 'chris-hearth-laptop', UserID: 7, TailscaleIPs: ['100.81.119.69'] },
  Peer: {
    a: { HostName: 'chris-hearth', UserID: 7, Online: true, TailscaleIPs: ['100.72.99.97'] },
    b: { HostName: 'rog-ally', UserID: 7, Online: true, TailscaleIPs: ['100.80.1.2'] },
    c: { HostName: 'tv', UserID: 7, Online: false, TailscaleIPs: ['100.82.247.1'] },
    x: { HostName: 'not-his', UserID: 9, Online: true, TailscaleIPs: ['100.90.1.1'] },
  },
});
const ok = (j) => ({ ok: true, text: async () => JSON.stringify(j) });
const PC = { device: 'chris-hearth', gpu: { vendor: 'nvidia' }, available: true, services: [{ kind: 'chat', engine: 'ollama', url: 'http://100.72.99.97:11434', models: ['qwen3:30b-a3b'], healthy: true }] };
const ALLY = { device: 'rog-ally', available: true, services: [{ kind: 'chat', engine: 'ollama', url: 'http://100.80.1.2:11434', models: ['llama3.2:3b'], healthy: true }] };

test('Tailscale fallback: only his own online Tailscale devices are asked', () => {
  assert.deepStrictEqual(d.peersFrom(STATUS).map((p) => p.ip), ['100.81.119.69', '100.72.99.97', '100.80.1.2']);
});

test('Ollama on this PC first; else his Nvidia PC\'s, found on Tailscale (fallback); nothing saved', async () => {
  const settings = { ollamaUrl: 'http://127.0.0.1:11434' };
  const local = await d.findOllama({ settings, fetchImpl: async (u) => (u.startsWith('http://127.0.0.1:11434') ? ok({ models: [] }) : null), list: d.peersFrom(STATUS) });
  assert.equal(local.source, 'this PC');
  const asked = [];
  const fetchImpl = async (u) => {
    asked.push(u);
    if (u.startsWith('http://127.0.0.1')) throw new Error('refused');
    if (u === 'http://100.72.99.97:8189/v1/hearth/ai') return ok(PC);
    if (u === 'http://100.80.1.2:8189/v1/hearth/ai') return ok(ALLY);
    throw new Error('refused');
  };
  const f = await d.findOllama({ settings, fetchImpl, list: d.peersFrom(STATUS) });
  assert.equal(f.url, 'http://100.72.99.97:11434', 'the Nvidia PC first');
  assert.match(f.source, /chris-hearth/);
  assert.ok(!asked.some((u) => u.includes('100.81.119.69:8189')), 'this PC isn\'t asked twice');
  assert.deepStrictEqual(settings, { ollamaUrl: 'http://127.0.0.1:11434' });
});

test('an address he set himself always wins, and a device that\'s playing or not sharing is never used', async () => {
  const mine = await d.findOllama({ settings: { ollamaUrl: 'http://100.72.99.97:11434/' }, fetchImpl: async () => { throw new Error('not asked'); } });
  assert.deepStrictEqual(mine, { url: 'http://100.72.99.97:11434', source: 'your setting' });
  assert.equal(d.chatOf({ ...PC, gaming: true }), null);
  assert.equal(d.chatOf({ ...PC, available: false }), null);
  assert.equal(d.chatOf({ ...PC, services: [{ ...PC.services[0], url: 'http://8.8.8.8:11434' }] }), null, 'only his own devices\' addresses');
});

test('her Ollama brain uses what she found, unless he set an address', () => {
  let s = { ollamaUrl: 'http://127.0.0.1:11434' };
  const b = new OllamaBrain(() => s);
  assert.equal(b.url, 'http://127.0.0.1:11434');
  b.found = { url: 'http://100.72.99.97:11434', source: 'your Hearth device chris-hearth' };
  assert.equal(b.url, 'http://100.72.99.97:11434');
  s = { ollamaUrl: 'http://10.0.0.5:11434' };
  assert.equal(b.url, 'http://10.0.0.5:11434');
});

test('Hearth OS 1.18: the AI picked for Ithil in Settings › AI is used when it answers', async () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { findOllama: find, hearthPick } = require('../src/main/mind/discover');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-pick-'));
  const f = path.join(dir, 'ai-uses.json');
  fs.writeFileSync(f, JSON.stringify({ uses: { ithil: { url: 'http://100.64.0.7:11434/v1', model: 'qwen3:30b-a3b', label: 'chris-hearth' } } }));
  const env = { HEARTH_AI_USES: f };
  assert.deepStrictEqual(hearthPick(env), { url: 'http://100.64.0.7:11434', model: 'qwen3:30b-a3b', label: 'chris-hearth' });
  const fetchImpl = async (u) => ({ ok: u.startsWith('http://100.64.0.7:11434/'), text: async () => '{"models":[]}' });
  const got = await find({ settings: {}, env, fetchImpl, list: [] });
  assert.strictEqual(got.url, 'http://100.64.0.7:11434');
  // Her own setting still wins; an online pick (no key here) is never used.
  assert.strictEqual((await find({ settings: { ollamaUrl: 'http://10.0.0.2:11434' }, env, fetchImpl, list: [] })).source, 'your setting');
  fs.writeFileSync(f, JSON.stringify({ uses: { ithil: { online: 'claude' } } }));
  assert.strictEqual(hearthPick(env), null);
});

// Dec 11, 2026: the Hearth network replaces Tailscale (the owner: "Everthing that uses tail scale needs to be replace
// with hearth network, Ithil ai command center ect, all need to just auto connect as well").
const NET = JSON.stringify({ on: true, running: true, address: '10.77.0.2', host: 'chris-hearth-laptop.hearth', peers: [
  { id: 'a', name: 'chris-hearth', host: 'chris-hearth.hearth', address: '10.77.0.5', connected: true, relay: false },
  { id: 'b', name: 'rog-ally', host: 'rog-ally.hearth', address: '10.77.0.9', connected: true, relay: true },
  { id: 'c', name: 'tv', host: 'tv.hearth', address: '10.77.0.12', connected: false, relay: false },
] });
// A fake PC: which programs are there and what they answer.
const exec = (have) => (cmd, args, opts, cb) => {
  const k = [cmd, ...args].join(' ');
  if (k in have) return setImmediate(() => cb(null, have[k]));
  const e = new Error('spawn ' + cmd + ' ENOENT'); e.code = 'ENOENT'; setImmediate(() => cb(e, ''));
};

test('Hearth network: she finds his Nvidia PC through Hearth Link with no setup, before Tailscale', async () => {
  const asked = [];
  const fetchImpl = async (u) => {
    asked.push(u);
    if (u === 'http://10.77.0.5:8189/v1/hearth/ai') return ok({ ...PC, services: [{ ...PC.services[0], url: 'http://10.77.0.5:11434' }] });
    if (u === 'http://10.77.0.9:8189/v1/hearth/ai') return ok({ ...ALLY, services: [{ ...ALLY.services[0], url: 'http://10.77.0.9:11434' }] });
    throw new Error('refused');
  };
  const settings = { ollamaUrl: 'http://127.0.0.1:11434' };
  const f = await d.findOllama({ settings, fetchImpl, env: { HEARTH_AI_USES: '/nonexistent' }, execFileImpl: exec({ 'hearth-part path hearth-link': '/home/chris/.local/share/hearth/parts/hearth-link/bin/hearth-link\n', '/home/chris/.local/share/hearth/parts/hearth-link/bin/hearth-link call net.status': NET }) });
  assert.equal(f.url, 'http://10.77.0.5:11434', 'the Nvidia PC, over the Hearth network');
  assert.match(f.source, /chris-hearth.*Hearth network/);
  assert.ok(!asked.some((u) => u.includes('10.77.0.12')), 'a device that isn\'t connected isn\'t asked');
  assert.ok(!asked.some((u) => u.includes('10.77.0.2:')), 'this PC isn\'t asked twice');
  assert.deepStrictEqual(settings, { ollamaUrl: 'http://127.0.0.1:11434' }, 'nothing saved');
});

test('Hearth network: a device that still shares its Tailscale address is used at its Hearth network address', () => {
  const peer = { name: 'chris-hearth', ip: '10.77.0.5', via: 'hearth' };
  assert.equal(d.chatOf(PC, peer).url, 'http://10.77.0.5:11434');
  assert.equal(d.chatOf({ ...PC, services: [{ ...PC.services[0], url: 'http://127.0.0.1:11434' }] }, peer).url, 'http://10.77.0.5:11434');
  assert.equal(d.chatOf({ ...PC, services: [{ ...PC.services[0], url: 'http://chris-hearth.hearth:11434' }] }).url, 'http://chris-hearth.hearth:11434', '.hearth names are his');
  assert.equal(d.chatOf({ ...PC, services: [{ ...PC.services[0], url: 'http://10.77.3.4:11434' }] }).url, 'http://10.77.3.4:11434');
  assert.equal(d.chatOf({ ...PC, services: [{ ...PC.services[0], url: 'http://10.78.0.1:11434' }] }), null, 'not the Hearth network');
});

test('nothing missing makes her fail: no Hearth Link and no Tailscale, she says so and uses this PC', async () => {
  const f = await d.findOllama({ settings: {}, env: { HEARTH_AI_USES: '/nonexistent' }, fetchImpl: async () => { throw new Error('refused'); }, execFileImpl: exec({}) });
  assert.equal(f.url, 'http://127.0.0.1:11434');
  assert.match(f.source, /Hearth Link isn't installed/);
  assert.doesNotMatch(f.source, /Tailscale/);
});
