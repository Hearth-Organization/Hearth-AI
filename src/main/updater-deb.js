'use strict';
// In-app updates for the .deb, the only way she's installed (the owner, Nov 14, 2026: he only uses the .deb and wants no
// AppImage). In step with the AI Command Center's electron/updater-deb.cjs.
// Only the newest published GitHub release counts (never a draft or a pre-release, never an older one). Its .deb must
// match the release's SHA256SUMS.txt, and it's installed with pkexec: the system's own password window asks him; the app
// never sees the password. Nothing downloads or installs until he presses the button.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { plain } = require('./plain');

const REPO = 'Hearth-Organization/Hearth-AI';
const RELEASES_PAGE = 'https://github.com/' + REPO + '/releases';

// 'deb' (the package owns the running program), 'dev' (run from its source), or 'other' (an old AppImage, a copied folder).
async function detectInstall({ packaged = true, env = process.env, execPath = process.execPath, dpkgOwns } = {}) {
  if (!packaged) return 'dev';
  if (env.APPIMAGE || !/^\/(opt|usr\/lib)\//.test(String(execPath))) return 'other';
  const owns = dpkgOwns || ((f) => new Promise((res) => execFile('dpkg', ['-S', f], { timeout: 10000 }, (e) => res(!e))));
  return (await owns(execPath)) ? 'deb' : 'other';
}

const parseVer = (v) => String(v || '').replace(/^v/, '').split(/[.+-]/).slice(0, 3).map((n) => Number(n) || 0);
function newer(a, b) {
  const x = parseVer(a), y = parseVer(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
const debOf = (r) => (r.assets || []).find((a) => /^[\w.+-]+\.deb$/.test(a.name || ''));
function pickRelease(releases, current) {
  const ok = (Array.isArray(releases) ? releases : []).filter((r) => r && !r.draft && !r.prerelease && /^v?\d+\.\d+(\.\d+)?$/.test(r.tag_name || '') && debOf(r));
  ok.sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : newer(b.tag_name, a.tag_name) ? 1 : 0));
  return ok[0] && newer(ok[0].tag_name, current) ? ok[0] : null;
}
// "<sha256>  <file>" lines (sha256sum's own format).
function parseSums(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const m = line.trim().match(/^([0-9a-f]{64})\s+\*?(\S+)$/i);
    if (m) out[path.basename(m[2])] = m[1].toLowerCase();
  }
  return out;
}
function sha256(file) {
  return new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', rej).on('end', () => res(h.digest('hex'))); });
}
// The install command as an argument list (never through a shell). apt-get also brings in anything new she needs.
function installCommand(deb, { hasApt = true, elevate = ['pkexec'] } = {}) {
  const abs = path.resolve(deb);
  return elevate.concat(hasApt ? ['apt-get', 'install', '-y', abs] : ['dpkg', '-i', abs]);
}
function which(bin) {
  for (const d of ['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/usr/local/bin']) { const p = path.join(d, bin); try { fs.accessSync(p, fs.constants.X_OK); return p; } catch (_) {} }
  return null;
}
function runList(list) {
  return new Promise((resolve) => {
    const c = spawn(list[0], list.slice(1), { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    c.on('error', (e) => resolve({ ok: false, code: -1, err: e.message }));
    c.on('close', (code) => resolve({ ok: code === 0, code, err }));
  });
}

// emit(status): { state: 'checking'|'none'|'available'|'downloading'|'ready'|'installing'|'installed'|'error', … }.
// An error carries `retry` ('check' | 'download' | 'install'), so the screen's button does the right thing.
function createDebUpdater({ version, emit, dir, fetchFn, run, elevate, find }) {
  const f = fetchFn || ((...a) => fetch(...a));
  const look = find || which;
  let release = null, deb = null, sum = null, busy = false;
  const get = (url, accept) => f(url, { headers: { accept: accept || 'application/vnd.github+json', 'user-agent': 'hearth-ai' } });
  const fail = (message, retry) => { emit({ state: 'error', message, retry }); return { ok: false, message }; };
  const once = (fn) => async () => { if (busy) return { ok: false, message: 'Already working on it.' }; busy = true; try { return await fn(); } finally { busy = false; } };
  return {
    check: once(async () => {
      emit({ state: 'checking' });
      let list;
      try {
        const r = await get('https://api.github.com/repos/' + REPO + '/releases?per_page=30');
        if (!r.ok) return fail(r.status === 403 || r.status === 429 ? 'GitHub is busy right now. Try again in a while.' : 'GitHub didn’t answer the way it should. Try again in a while.', 'check');
        list = await r.json();
      } catch (e) { return fail(plain(e, 'GitHub'), 'check'); }
      release = pickRelease(list, version);
      if (!release) { emit({ state: 'none' }); return { ok: true }; }
      const v = release.tag_name.replace(/^v/, '');
      emit({ state: 'available', version: v });
      return { ok: true, version: v };
    }),
    download: once(async () => {
      if (!release) return fail('There’s no update to download yet. Check again.', 'check');
      const v = release.tag_name.replace(/^v/, ''), asset = debOf(release);
      const sums = (release.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
      if (!sums) return fail('This update has no checksum to check it against, so she won’t install it.', 'check');
      emit({ state: 'downloading', version: v, percent: 0 });
      const part = path.join(dir, asset.name + '.part');
      try {
        const sr = await get(sums.browser_download_url, 'application/octet-stream');
        if (!sr.ok) return fail('The update’s checksum couldn’t be downloaded.', 'download');
        const want = parseSums(await sr.text())[asset.name];
        if (!want) return fail('This update has no checksum to check it against, so she won’t install it.', 'check');
        const r = await get(asset.browser_download_url, 'application/octet-stream');
        if (!r.ok || !r.body) return fail('The update couldn’t be downloaded.', 'download');
        fs.rmSync(dir, { recursive: true, force: true });   // her own update folder: only an earlier download is in it
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const total = Number(asset.size) || Number(r.headers && r.headers.get && r.headers.get('content-length')) || 0;
        const h = crypto.createHash('sha256'), fd = fs.openSync(part, 'w', 0o600);
        let n = 0, shown = 0;
        try {
          for await (const c of r.body) {
            const b = Buffer.from(c);
            fs.writeSync(fd, b); h.update(b); n += b.length;
            const pct = total ? Math.min(99, Math.floor((n / total) * 100)) : 0;
            if (pct !== shown) { shown = pct; emit({ state: 'downloading', version: v, percent: pct }); }
          }
        } finally { fs.closeSync(fd); }
        if (h.digest('hex') !== want) { fs.rmSync(part, { force: true }); return fail('The download didn’t match its checksum, so she threw it away. Nothing was installed.', 'download'); }
        sum = want;
        deb = path.join(dir, asset.name);
        fs.renameSync(part, deb);
      } catch (e) { try { fs.rmSync(part, { force: true }); } catch (_) {} return fail(plain(e, 'The update'), 'download'); }
      emit({ state: 'ready', version: v });
      return { ok: true };
    }),
    install: once(async () => {
      if (!deb || !fs.existsSync(deb)) return fail('The download is gone. Download it again.', release ? 'download' : 'check');
      // Checked again right before it's installed: what was checked is what gets installed.
      if ((await sha256(deb)) !== sum) { fs.rmSync(deb, { force: true }); return fail('The download changed after it was checked, so she threw it away. Nothing was installed.', 'download'); }
      const el = elevate || ['pkexec'], bin = look(el[0]);
      if (!bin) return fail('This PC has no password window for installing (pkexec). Get the .deb from the download page and open it.', 'page');
      const v = release.tag_name.replace(/^v/, '');
      emit({ state: 'installing', version: v });
      const r = await (run || runList)(installCommand(deb, { hasApt: Boolean(look('apt-get')), elevate: [bin].concat(el.slice(1)) }));
      if (!r.ok) {
        if (r.code === 126 || r.code === 127) return fail('The install was cancelled at the password window. Nothing changed.', 'install');
        if (/could not get lock|dpkg frontend lock/i.test(r.err)) return fail('Something else is installing right now. Try again when it’s done.', 'install');
        console.error('[update]', r.err);
        return fail('The update couldn’t be installed. The version you have still works.', 'install');
      }
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
      deb = null;
      emit({ state: 'installed', version: v });
      return { ok: true };
    }),
  };
}

module.exports = { REPO, RELEASES_PAGE, detectInstall, newer, pickRelease, parseSums, installCommand, createDebUpdater, which };
