'use strict';
// CI only: reads what src/main/shots.js found and fails the run on anything against rules 7 to 12.
const fs = require('fs');
const path = require('path');
const dir = process.argv[2], want = Number(process.argv[3] || 1);
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^findings.*\.json$/.test(f)) : [];
let bad = 0;
const say = (title, t) => { bad++; console.log('::error title=' + title + '::' + String(t).replace(/\r?\n/g, ' ').slice(0, 400)); };
if (files.length < want) say('Screens', 'only ' + files.length + ' of ' + want + ' looks finished (' + files.join(', ') + ')');
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  if (j.only) { if (!(j.scenes || []).length || j.console.length) say(j.name, 'her cabin’s scenes didn’t finish: ' + j.console.join(' | ')); for (const x of j.scenes || []) console.log('::notice title=Cabin::' + x.join(': ')); continue; }
  for (const [screen, list] of Object.entries(j.fit)) for (const x of list.slice(0, 5)) say(j.name + ' ' + screen, x);
  if (Object.keys(j.fit).length < 11) say(j.name, 'only ' + Object.keys(j.fit).length + ' of 11 screens were reached');
  for (const x of j.console.slice(0, 5)) say(j.name + ' page error', x);
  if (j.light && j.light.hidden != null) {
    console.log('::notice title=Light::processor use: ' + JSON.stringify(j.light));
    // Her cabin (measured by the processor doing a graphics card's work: only the counts mean anything for his PC).
    const c = j.light.cabin;
    if (!c || c.atRest == null) say('Cabin', 'her room wasn’t drawn'); else {
      if (c.atRest > 8) say('Cabin', c.atRest + ' pictures a second at rest'); if (c.moving > 33) say('Cabin', c.moving + ' pictures a second while something moves');
      if (c.hidden !== 0) say('Cabin', 'hidden, it still draws (' + c.hidden + ' a second)'); if (c.whilePlaying.drawn || c.whilePlaying.canvases) say('Cabin', 'while he plays, the room is still on the graphics card');
    }
    if (j.light.hidden > 2) say('Light', 'hidden, she uses ' + j.light.hidden + ' % of the processor');
    if (j.light.whilePlaying > 3) say('Light', 'while he plays, she uses ' + j.light.whilePlaying + ' % of the processor');
  }
}
if (!bad) console.log('::notice title=Screens::' + files.length + ' looks, all good');
process.exit(bad ? 1 : 0);
