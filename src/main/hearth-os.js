'use strict';
// What she reads from (and opens in) Hearth OS. She never writes any of it.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// His Reduce motion (Hearth's Settings › Accessibility, desktop.json `reduceMotion`), the same one Hearth's own apps follow.
function reduceMotion(env) {
  const e = env || process.env;
  if (e.HEARTH_REDUCE_MOTION) return e.HEARTH_REDUCE_MOTION === '1' || e.HEARTH_REDUCE_MOTION === 'true';
  try { return JSON.parse(fs.readFileSync(e.HEARTH_DESKTOP_JSON || path.join(e.XDG_DATA_HOME || path.join(e.HOME || os.homedir(), '.local', 'share'), 'nimbus', 'desktop.json'), 'utf8')).reduceMotion === true; } catch (_) { return false; }
}
// Hearth's Settings app, if it's on this PC: the Hearth Store's copy first, then the one that came with Hearth OS.
function settingsApp(env) {
  const e = env || process.env;
  for (const d of [path.join(e.HOME || os.homedir(), '.local', 'bin')].concat(String(e.PATH || '').split(':').filter(Boolean))) {
    const p = path.join(d, 'hearth-settings-app');
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch (_) {}
  }
  return null;
}
function openSettings(page) {
  const app = settingsApp();
  if (!app) return Promise.resolve(false);
  return new Promise((resolve) => {
    const c = spawn(app, ['--page', page], { detached: true, stdio: 'ignore' });
    c.on('error', () => resolve(false));
    c.on('spawn', () => { c.unref(); resolve(true); });
  });
}
module.exports = { reduceMotion, settingsApp, openSettings };
