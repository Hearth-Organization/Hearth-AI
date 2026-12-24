'use strict';
// 0.7: her brain connects by itself (the owner, Nov 21, 2026: "All these connections need to be automatic and from now
// on i shouldnt need to connect any manuel setting or adresses or keys", and "Needs to be added to ithel as well").
//
// Ollama on this PC first. When it doesn't answer, she looks on his own devices on the Hearth network (Hearth Link's
// net.status peers, 10.77.0.0/16, `<device>.hearth`; src/main/hearthnet.js), and on Tailscale only as a fallback while
// a PC still has it, for a Hearth device that shares its chat (Hearth OS's AI list, docs/AI-SHARE.md in hearth-os:
// GET http://<its address>:8189/v1/hearth/ai, a chat service run by Ollama), the Nvidia PC first, never one that's
// playing or paused. What she finds is used while it answers and is never saved: an Ollama address he set himself
// (Settings › Her brain) always wins. Only his own devices' addresses are ever asked, with a timeout and a size cap,
// and redirects are refused. Dec 11, 2026: the Hearth network replaces Tailscale (the owner: "Everthing that uses tail
// scale needs to be replace with hearth network ... all need to just auto connect as well").
const net = require('../hearthnet');

const DEFAULT_OLLAMA = 'http://127.0.0.1:11434';
const PORT = 8189;
const MAX_ANSWER = 256 * 1024;

const { isTailscaleV4 } = net;
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^\[|\]$/g, ''); } catch (_) { return ''; } };

// Tailscale's list on its own (kept for the fallback and its tests): [{ name, ip, self, via }].
const peersFrom = (text) => net.tailscaleFrom(text);

async function getJson(url, fetchImpl, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await (fetchImpl || fetch)(url, { signal: ctl.signal, redirect: 'manual', headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length > MAX_ANSWER) return null;
    return JSON.parse(text);
  } catch (_) { return null; } finally { clearTimeout(t); }
}

// The chat a Hearth device shares, if it can be used now: { url, models, device, nvidia } or null. `peer` is the device
// as she reached it: a share that names its own loopback address, or (on the Hearth network) its Tailscale address,
// is asked at the address she reached it by instead, so a device found over the Hearth network is used over it.
function chatOf(dev, peer) {
  if (!dev || typeof dev !== 'object' || dev.available === false || dev.gaming === true) return null;
  const svc = (Array.isArray(dev.services) ? dev.services : []).find((s) => s && s.kind === 'chat' && s.engine === 'ollama' && s.healthy !== false && typeof s.url === 'string');
  if (!svc) return null;
  let url = svc.url.replace(/\/+$/, '');
  const h = hostOf(url);
  const local = /^(127\.|::1$|0\.0\.0\.0$|localhost$)/i.test(h);
  if (peer && peer.ip && (local || (peer.via === 'hearth' && !net.isHearthV4(h) && !net.isHearthName(h)))) {
    try { const u = new URL(url); u.hostname = peer.ip; url = u.toString().replace(/\/+$/, ''); } catch (_) { return null; }
  } else if (!net.isMine(h)) return null;
  return { url, models: Array.isArray(svc.models) ? svc.models.filter((m) => typeof m === 'string').slice(0, 200) : [], device: String(dev.device || (peer && peer.name) || '').slice(0, 63), nvidia: Boolean(dev.gpu && dev.gpu.vendor === 'nvidia'), via: peer && peer.via === 'hearth' ? 'Hearth network' : (net.isHearthV4(h) || net.isHearthName(h) ? 'Hearth network' : 'Tailscale') };
}

// Hearth OS 1.18: the AI picked for Ithil in Hearth OS's Settings › AI (~/.config/nimbus/ai-uses.json, uses.ithil:
// {url, model, label}; written by Hearth OS, only read here). An online pick is left out: she has no key of yours.
function hearthPick(env) {
  const e = env || process.env;
  const f = e.HEARTH_AI_USES || require('path').join(e.HOME || require('os').homedir(), '.config', 'nimbus', 'ai-uses.json');
  try {
    const j = JSON.parse(require('fs').readFileSync(f, 'utf8'));
    const u = j && j.uses && j.uses.ithil;
    if (!u || typeof u !== 'object' || typeof u.url !== 'string' || !/^https?:\/\//.test(u.url)) return null;
    return { url: u.url.replace(/\/+$/, '').replace(/\/v1$/, ''), model: typeof u.model === 'string' ? u.model : '', label: String(u.label || 'your pick') };
  } catch (_) { return null; }
}

// Where her Ollama is: { url, source, device? }. o: { settings, fetchImpl, execFileImpl, list, env }.
async function findOllama(o) {
  const s = (o && o.settings) || {};
  const mine = String(s.ollamaUrl || '').trim().replace(/\/+$/, '');
  if (mine && mine !== DEFAULT_OLLAMA) return { url: mine, source: 'your setting' };
  const pick = hearthPick(o && o.env);
  if (pick && await getJson(pick.url + '/api/tags', o && o.fetchImpl, 3000)) return { url: pick.url, source: 'Hearth OS Settings › AI (' + pick.label + ')', model: pick.model || undefined };
  if (await getJson(DEFAULT_OLLAMA + '/api/tags', o && o.fetchImpl, 2000)) return { url: DEFAULT_OLLAMA, source: 'this PC' };
  let ps = o && o.list, missing = '';
  if (!ps) { const d = await net.devices(o && o.execFileImpl); ps = d.list; missing = d.missing; }
  const others = ps.filter((p) => !p.self);
  const answers = await Promise.all(others.map((p) => getJson('http://' + (String(p.ip).includes(':') ? '[' + p.ip + ']' : p.ip) + ':' + PORT + '/v1/hearth/ai', o && o.fetchImpl, 3000)));
  const found = answers.map((a, i) => chatOf(a, others[i])).filter(Boolean)
    // The Nvidia PC first; then the Hearth network before Tailscale.
    .sort((a, b) => (Number(b.nvidia) - Number(a.nvidia)) || (Number(b.via === 'Hearth network') - Number(a.via === 'Hearth network')));
  if (found.length) return { url: found[0].url, source: 'your Hearth device ' + found[0].device + ' (over the ' + (found[0].via === 'Hearth network' ? 'Hearth network' : 'Tailscale fallback') + ')', device: found[0].device, models: found[0].models };
  return { url: DEFAULT_OLLAMA, source: others.length ? 'this PC (no Hearth device shares its chat)' : 'this PC (' + (missing || 'none of your other devices is on the Hearth network right now') + ')' };
}

module.exports = { findOllama, hearthPick, peersFrom, chatOf, isTailscaleV4, DEFAULT_OLLAMA, PORT };
