'use strict';
// The Hearth network (the owner, Dec 11, 2026: "Everthing that uses tail scale needs to be replace with hearth network,
// Ithil ai command center ect, all need to just auto connect as well"). Hearth Link gives each of his own devices a
// private address in 10.77.0.0/16 on `hearth0` and a name `<device>.hearth`; `hearth-link call net.status` answers
// {on, running, address, host, peers: [{id, name, host, address, connected, relay}]} (hearth-os docs/TAILSCALE-MOVE.md).
// This is the one place Ithil asks who his devices are: the Hearth network first, Tailscale only as a fallback while a
// PC still has it (the Tailscale half is the one place to delete when Tailscale goes). Nothing here is ever saved, and
// nothing missing (no hearth-link, no Tailscale) ever throws: the answer is just empty, with what's missing said.
const { execFile } = require('child_process');

const v4 = (ip) => { const p = String(ip || '').split('.'); return p.length === 4 && p.every((x) => /^\d{1,3}$/.test(x) && Number(x) < 256) ? p.map(Number) : null; };
const isHearthV4 = (ip) => { const p = v4(ip); return Boolean(p && p[0] === 10 && p[1] === 77); };
const isTailscaleV4 = (ip) => { const p = v4(ip); return Boolean(p && p[0] === 100 && p[1] >= 64 && p[1] <= 127); };
const isHearthName = (h) => /^[a-z0-9]([a-z0-9-]{0,62})(\.[a-z0-9-]{1,63})*\.hearth$/i.test(String(h || ''));
const isTailscaleName = (h) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/i.test(String(h || ''));
// One of his own devices: the Hearth network (10.77.0.0/16, `<device>.hearth`), or Tailscale while a PC still has it.
const isMine = (h) => { const s = String(h || '').replace(/^\[|\]$/g, '').replace(/^::ffff:/i, ''); return isHearthV4(s) || isHearthName(s) || isTailscaleV4(s) || isTailscaleName(s); };
// How an address reached her, in his words.
const via = (addr) => {
  const a = String(addr || '').replace(/^::ffff:/i, '');
  if (/^(127\.|::1$)/.test(a)) return 'this PC';
  if (isHearthV4(a)) return 'Hearth network';
  if (isTailscaleV4(a)) return 'Tailscale';
  return 'home network';
};

const run = (execFileImpl, cmd, args, timeout) => new Promise((resolve) => {
  try {
    (execFileImpl || execFile)(cmd, args, { timeout: timeout || 4000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : String(out || '')));
  } catch (_) { resolve(null); }
});

// Where hearth-link is: the Hearth Store's copy (`hearth-part path hearth-link`), else whatever is on PATH.
async function hearthLinkPath(execFileImpl) {
  const p = await run(execFileImpl, 'hearth-part', ['path', 'hearth-link'], 3000);
  const line = p && p.split('\n').map((s) => s.trim()).find(Boolean);
  return line && line.startsWith('/') ? line : 'hearth-link';
}

// Hearth Link's answer, checked: { on, running, address, host, peers } or null when it isn't there or makes no sense.
function statusFrom(text) {
  let j;
  try { j = JSON.parse(text); } catch (_) { return null; }
  if (!j || typeof j !== 'object') return null;
  const address = isHearthV4(j.address) ? j.address : '';
  const peers = [];
  for (const p of (Array.isArray(j.peers) ? j.peers : [])) {
    if (!p || typeof p !== 'object' || !isHearthV4(p.address) || p.address === address) continue;
    if (peers.some((q) => q.address === p.address) || peers.length >= 32) continue;
    peers.push({
      id: String(p.id || '').slice(0, 80),
      name: String(p.name || p.host || p.address).slice(0, 63),
      host: isHearthName(p.host) ? String(p.host) : '',
      address: p.address,
      connected: p.connected === true,
      relay: p.relay === true,
    });
  }
  return { on: j.on === true, running: j.running === true, address, host: isHearthName(j.host) ? String(j.host) : '', peers };
}

async function netStatus(execFileImpl) {
  const bin = await hearthLinkPath(execFileImpl);
  const out = await run(execFileImpl, bin, ['call', 'net.status'], 4000);
  return out == null ? null : statusFrom(out);
}

// Tailscale's `status --json` (fallback while a PC still has it): this PC and his other online devices on the same
// account, [{ name, ip, self, via: 'tailscale' }].
function tailscaleFrom(text) {
  let j;
  try { j = JSON.parse(text); } catch (_) { return []; }
  if (!j || typeof j !== 'object' || !j.Self) return [];
  const me = j.Self.UserID;
  const out = [];
  const add = (p, self) => {
    if (!p || typeof p !== 'object') return;
    const ip = (Array.isArray(p.TailscaleIPs) ? p.TailscaleIPs : []).find(isTailscaleV4);
    if (!ip || out.some((q) => q.ip === ip)) return;
    if (!self && (p.Online !== true || me === undefined || p.UserID !== me)) return;
    out.push({ name: String(p.HostName || ip).slice(0, 63), ip, self: Boolean(self), via: 'tailscale' });
  };
  add(j.Self, true);
  for (const p of Object.values(j.Peer && typeof j.Peer === 'object' ? j.Peer : {})) { if (out.length >= 16) break; add(p, false); }
  return out;
}

// His devices, the Hearth network's first: [{ name, ip, host?, self, via: 'hearth' | 'tailscale' }]. A device on
// both is listed once, by its Hearth network address. Only connected Hearth peers are listed (directly or by relay).
function merge(net, ts) {
  const out = [];
  const key = (n) => String(n || '').toLowerCase().replace(/\.hearth$/, '').replace(/\..*$/, '');
  if (net) {
    if (net.address) out.push({ name: net.host ? net.host.replace(/\.hearth$/i, '') : 'this PC', ip: net.address, host: net.host, self: true, via: 'hearth' });
    for (const p of net.peers) if (p.connected) out.push({ name: p.name, ip: p.address, host: p.host, self: false, via: 'hearth' });
  }
  for (const p of ts || []) {
    if (p.self && out.some((q) => q.self)) continue;
    if (!p.self && out.some((q) => !q.self && key(q.host || q.name) === key(p.name))) continue;
    out.push(p);
  }
  return out;
}

// Everything at once: { list, net, tailscale, missing } — missing says in plain words what isn't there.
async function devices(execFileImpl) {
  const [net, tsText] = await Promise.all([netStatus(execFileImpl), run(execFileImpl, 'tailscale', ['status', '--json'], 4000)]);
  const ts = tsText == null ? [] : tailscaleFrom(tsText);
  const list = merge(net, ts);
  let missing = '';
  if (!net) missing = 'Hearth Link isn\'t installed or isn\'t answering, so the Hearth network can\'t be used';
  else if (!net.on || !net.running || !net.address) missing = 'the Hearth network is off on this PC';
  return { list, net, tailscale: ts.length > 0, missing };
}

module.exports = { devices, netStatus, statusFrom, tailscaleFrom, merge, hearthLinkPath, isHearthV4, isTailscaleV4, isHearthName, isMine, via };
