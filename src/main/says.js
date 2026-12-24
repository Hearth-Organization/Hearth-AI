'use strict';
// What she says, for Hearth's Cooler Screen (hearth-os hosts/hearth-ui/apps/cooler-screen): $XDG_RUNTIME_DIR/hearth/
// ithil-says.json as {"text", "at"} (at in milliseconds). The Cooler Screen shows it while it's two minutes old or newer.
// Written whole or not at all, readable only by him, gone after a restart. No runtime folder, or one that can't be
// written: nothing happens and she talks as always.
const fs = require('fs');
const path = require('path');

function saysFile(env) {
  const run = (env || process.env).XDG_RUNTIME_DIR;
  return run && path.isAbsolute(run) ? path.join(run, 'hearth', 'ithil-says.json') : null;
}
function writeSays(text, at, env) {
  const t = String(text || '').trim(), file = saysFile(env);
  if (!t || !file) return false;
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify({ text: t, at: Math.round(at) }), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch (_) { try { fs.rmSync(tmp, { force: true }); } catch (__) {} return false; }
}
module.exports = { saysFile, writeSays };
