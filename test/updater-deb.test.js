'use strict';
// In-app updates for the .deb, the only way she's installed (the owner: he only uses the .deb and wants no AppImage).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const u = require('../src/main/updater-deb');

const root = path.join(__dirname, '..');
const deb = (v) => 'Hearth-AI-' + v + '-amd64.deb';
const rel = (tag, o = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: [{ name: deb(tag.slice(1)), size: 9, browser_download_url: 'https://github.com/x/deb' }, { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/x/sums' }], ...o });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function setup({ releases = [rel('v0.9.0')], file = Buffer.from('deb bytes'), sums, run, find, fetchFn } = {}) {
  const says = [], ran = [];
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ithil-upd-')), 'update');
  const up = u.createDebUpdater({
    version: '0.7.0', dir, emit: (s) => says.push(s),
    fetchFn: fetchFn || (async (url) => (/api\.github/.test(url) ? { ok: true, json: async () => releases } : /sums/.test(url) ? { ok: true, text: async () => sums == null ? sha(file) + '  ' + deb('0.9.0') + '\n' : sums } : { ok: true, body: [file.subarray(0, 4), file.subarray(4)] })),
    run: async (list) => { ran.push(list); return run ? run(list) : { ok: true, code: 0, err: '' }; },
    find: find || ((b) => '/usr/bin/' + b),
  });
  return { up, says, ran, dir, last: () => says[says.length - 1] };
}

test('only the .deb is built: no AppImage and no AppImage updater anywhere', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.linux.target, ['deb']);
  assert.ok(!/AppImage/i.test(JSON.stringify(pkg)));
  assert.ok(!('electron-updater' in pkg.dependencies));
  assert.ok(!JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages['node_modules/electron-updater']);
  for (const f of fs.readdirSync(path.join(root, '.github', 'workflows'))) assert.ok(!/AppImage/i.test(fs.readFileSync(path.join(root, '.github', 'workflows', f), 'utf8')), f);
});

test('how she was installed: the package owns the program, or it can\'t update itself', async () => {
  assert.equal(await u.detectInstall({ env: {}, execPath: '/opt/Hearth AI/hearth-ai', dpkgOwns: () => true }), 'deb');
  assert.equal(await u.detectInstall({ env: {}, execPath: '/opt/Hearth AI/hearth-ai', dpkgOwns: () => false }), 'other');
  assert.equal(await u.detectInstall({ env: { APPIMAGE: '/home/o/x.AppImage' }, execPath: '/opt/x', dpkgOwns: () => true }), 'other');
  assert.equal(await u.detectInstall({ env: {}, execPath: '/home/o/hearth-ai', dpkgOwns: () => true }), 'other');
  assert.equal(await u.detectInstall({ packaged: false }), 'dev');
});

test('the newest published release with a .deb; never a draft, a pre-release or an older one', () => {
  const list = [rel('v0.8.0'), rel('v2.0.0', { draft: true }), rel('v1.9.0', { prerelease: true }), rel('v0.10.0'), rel('v0.9.9'), rel('v3.0.0', { assets: [{ name: 'x.zip' }] })];
  assert.equal(u.pickRelease(list, '0.7.0').tag_name, 'v0.10.0');
  assert.equal(u.pickRelease(list, '0.10.0'), null);
  assert.equal(u.pickRelease([rel('v0.6.0')], '0.7.0'), null);
  assert.equal(u.pickRelease({ message: 'Not Found' }, '0.7.0'), null);
});

test('check, download, install: the checked .deb goes to apt-get through pkexec, as a list, and nothing is left behind', async () => {
  const s = setup();
  assert.equal((await s.up.check()).version, '0.9.0');
  assert.equal((await s.up.download()).ok, true);
  assert.equal(s.last().state, 'ready');
  assert.equal(s.ran.length, 0, 'nothing is installed before he says so');
  assert.equal((await s.up.install()).ok, true);
  assert.deepEqual(s.ran, [['/usr/bin/pkexec', 'apt-get', 'install', '-y', path.join(s.dir, deb('0.9.0'))]]);
  assert.equal(s.last().state, 'installed');
  assert.ok(!fs.existsSync(s.dir));
});

test('a download that doesn\'t match its checksum, or has none, is thrown away and never installed', async () => {
  for (const sums of ['a'.repeat(64) + '  ' + deb('0.9.0'), '', sha(Buffer.from('deb bytes')) + '  something-else.deb']) {
    const s = setup({ sums });
    await s.up.check();
    assert.equal((await s.up.download()).ok, false);
    assert.equal(s.last().state, 'error');
    assert.match(s.last().message, /checksum/);
    assert.equal((await s.up.install()).ok, false);
    assert.equal(s.ran.length, 0);
  }
});

test('a file swapped after it was checked is never installed', async () => {
  const s = setup();
  await s.up.check(); await s.up.download();
  fs.writeFileSync(path.join(s.dir, deb('0.9.0')), 'someone else\'s');
  assert.equal((await s.up.install()).ok, false);
  assert.equal(s.ran.length, 0);
});

test('every failure is said in plain words, with the right next try', async () => {
  const off = setup({ fetchFn: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }); } });
  await off.up.check();
  assert.deepEqual([off.last().state, off.last().retry], ['error', 'check']);
  assert.match(off.last().message, /online/);
  assert.ok(!/fetch failed|ENOTFOUND/.test(off.last().message));
  const no = setup({ run: () => ({ ok: false, code: 126, err: 'Request dismissed' }) });
  await no.up.check(); await no.up.download(); await no.up.install();
  assert.match(no.last().message, /cancelled.*Nothing changed/);
  assert.equal(no.last().retry, 'install');
  assert.equal((await no.up.install()).ok, false);
  assert.equal(no.ran.length, 2, 'the download is still there for another try');
  const nopk = setup({ find: () => null });
  await nopk.up.check(); await nopk.up.download(); await nopk.up.install();
  assert.equal(nopk.last().retry, 'page');
  const none = setup({ releases: [] });
  await none.up.check();
  assert.equal(none.last().state, 'none');
});

// Dec 24, 2026: her numbers now follow Hearth OS's (MAJOR.SMALL.N), so 0.7.0 goes to 1.18.1.
test('a PC on 0.7.0 or 0.6 is offered 1.18.1, and the numbers after it go in order', () => {
  assert.ok(u.newer('v1.18.1', '0.7.0') && !u.newer('0.7.0', '1.18.1'));
  const list = [rel('v0.7.0'), rel('v1.18.1'), rel('v0.6.0')];
  assert.equal(u.pickRelease(list, '0.7.0').tag_name, 'v1.18.1');
  assert.equal(u.pickRelease(list, '0.6.0').tag_name, 'v1.18.1');
  assert.equal(u.pickRelease(list, '1.18.1'), null);
  assert.equal(u.pickRelease([rel('v1.18.9'), rel('v1.18.10'), rel('v1.18.2')], '1.18.1').tag_name, 'v1.18.10');
  assert.ok(u.newer('1.19.1', '1.18.10'));
});
