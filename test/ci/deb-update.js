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
  // As if something had gone missing from the installed copy: the update has to put it back.
  execFileSync('sudo', ['rm', '-f', '/opt/Hearth AI/resources/app.asar']);
  const sum = createHash('sha256').update(fs.readFileSync(file)).digest('hex'), states = [];
  const up = createDebUpdater({
    version: '0.0.1', dir: path.join(os.tmpdir(), 'hearth-ai-ci-update'), elevate: ['sudo'], emit: (s) => { if (states.at(-1) !== s.state) states.push(s.state); if (s.message) console.log(s.message); },
    fetchFn: async (url) => (/api\.github/.test(url)
      ? { ok: true, json: async () => [{ tag_name: 'v99.0.0', draft: false, prerelease: false, assets: [{ name, size: fs.statSync(file).size, browser_download_url: 'deb' }, { name: 'SHA256SUMS.txt', browser_download_url: 'sums' }] }] }
      : url === 'sums' ? { ok: true, text: async () => sum + '  ' + name + '\n' } : { ok: true, body: fs.createReadStream(file) }),
  });
  await up.check(); await up.download();
  // The same version again: apt-get needs to be told that's fine; his updates are always newer.
  execFileSync('sudo', ['dpkg', '--remove', 'hearth-ai'], { stdio: 'ignore' });
  await up.install();
  if (states.join() !== 'checking,available,downloading,ready,installing,installed') die('the update went ' + states.join(', '));
  if (!fs.existsSync('/opt/Hearth AI/resources/app.asar')) die('the update didn\'t put the app back');
  console.log('::notice title=In-app update::check, download, checksum and install of the real .deb: ' + states.join(', '));
})().catch((e) => die(e.stack));
