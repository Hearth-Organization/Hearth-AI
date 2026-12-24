'use strict';
// CI only: the real updater (src/main/updater-deb.js) with the real .deb on a real Debian-family system. GitHub's answers
// are stood in for, and sudo stands in for pkexec's password window; everything else is what runs on his PC.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const { createDebUpdater, detectInstall } = require('../../src/main/updater-deb');

const file = process.argv[2], name = path.basename(file), exe = '/opt/Hearth AI/hearth-ai';
const die = (m) => { console.log('::error title=In-app update::' + m); process.exit(1); };
(async () => {
  if (!fs.existsSync(exe)) die('the app isn\'t at ' + exe);
  const kind = await detectInstall({ env: {}, execPath: exe });
  if (kind !== 'deb') die('the installed app doesn\'t see itself as the .deb (' + kind + ')');
  // An older version of her is installed first (the same .deb with a lower number), so this is a real update.
  const v = () => execFileSync('dpkg-query', ['-W', '-f', '${Version}', 'hearth-ai'], { encoding: 'utf8' });
  const now = v(), tree = path.join(os.tmpdir(), 'hearth-ai-old'), old = tree + '.deb', control = path.join(tree, 'DEBIAN', 'control');
  execFileSync('dpkg-deb', ['-R', file, tree]);
  fs.writeFileSync(control, fs.readFileSync(control, 'utf8').replace(/^Version:.*$/m, 'Version: 0.0.1'));
  execFileSync('dpkg-deb', ['-Znone', '--root-owner-group', '-b', tree, old], { stdio: 'ignore' });
  execFileSync('sudo', ['dpkg', '-i', old], { stdio: 'ignore' });
  fs.rmSync(tree, { recursive: true, force: true }); fs.rmSync(old);
  if (v() !== '0.0.1') die('the older version didn\'t install');
  const sum = createHash('sha256').update(fs.readFileSync(file)).digest('hex'), states = [];
  const up = createDebUpdater({
    version: '0.0.1', dir: path.join(os.tmpdir(), 'hearth-ai-ci-update'), elevate: ['sudo'], emit: (s) => { if (states.at(-1) !== s.state) states.push(s.state); if (s.message) console.log(s.message); },
    fetchFn: async (url) => (/api\.github/.test(url)
      ? { ok: true, json: async () => [{ tag_name: 'v99.0.0', draft: false, prerelease: false, assets: [{ name, size: fs.statSync(file).size, browser_download_url: 'deb' }, { name: 'SHA256SUMS.txt', browser_download_url: 'sums' }] }] }
      : url === 'sums' ? { ok: true, text: async () => sum + '  ' + name + '\n' } : { ok: true, body: fs.createReadStream(file) }),
  });
  await up.check(); await up.download();
  await up.install();
  if (states.join() !== 'checking,available,downloading,ready,installing,installed') die('the update went ' + states.join(', '));
  if (v() !== now || !fs.existsSync('/opt/Hearth AI/resources/app.asar')) die('after the update the installed version is ' + v() + ', not ' + now);
  console.log('::notice title=In-app update::check, download, checksum and install of the real .deb, 0.0.1 to ' + now + ': ' + states.join(', '));
})().catch((e) => die(e.stack));
