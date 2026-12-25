'use strict';
// Her own body in her cabin: every place she can be has a pose she can hold, and the page only treats her own model as hers.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), load = () => JSON.parse(read('src/stage/ithil-poses.js').replace(/^[^]*?export default /, '').replace(/;\s*$/, ''));

test('there is a pose for everything she does in the room, and each one is whole', () => {
  const P = load(), room = read('src/stage/room.js'), code = read('src/stage/ithil.js');
  const alias = Object.fromEntries([...code.match(/const ALIAS = \{([^}]*)\}/)[1].matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]));
  const used = [...room.match(/export const SPOTS = \{[^]*?\n\};/)[0].matchAll(/pose: '(\w+)'/g)].map((m) => m[1]).concat(['wave', 'talk', 'window']);
  for (const n of used) assert.ok(P.poses[alias[n] || n], n + ' has no pose');
  assert.strictEqual(P.bones[0], 'hips'); assert.ok(P.walk.length >= 8);
  for (const [n, p] of [...Object.entries(P.poses), ...P.walk.map((p, i) => ['walk ' + i, p])]) {
    assert.strictEqual(p.q.length, P.bones.length * 4, n);
    for (let i = 0; i < p.q.length; i += 4) assert.ok(Math.abs(Math.hypot(...p.q.slice(i, i + 4)) - 1) < 1e-3, n + ' ' + P.bones[i / 4]);
    assert.ok(p.hips_at.every(Number.isFinite) && p.at.flat().every(Number.isFinite), n);
  }
});

test('her feet stay on the floor when she stands and walks', () => {
  const P = load(); for (const p of [P.poses.stand, P.poses.talk, P.poses.wave, P.poses.window, ...P.walk]) assert.ok(p.hips_at[1] > 0.86 && p.hips_at[1] < 0.93, String(p.hips_at));
});

test('any other 3D body keeps the old way: her own is known by what the file says', () => {
  assert.match(read('src/stage/ithil.js'), /userData\.ithil/); assert.match(read('src/stage/ithil.js'), /if \(!parts\.length\) return null/); assert.match(read('src/stage/room.js'), /this\.model && this\.model\.ithil/);
});
