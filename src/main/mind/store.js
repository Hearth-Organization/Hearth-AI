'use strict';
// Ithil's long-term storage. Everything lives as plain files in ~/HearthAI
// (or HEARTH_AI_HOME), so it is easy to back up, inspect, and later use as
// training data for a model of her own.
const fs = require('fs');
const path = require('path');
const os = require('os');

function homeDir() {
  return process.env.HEARTH_AI_HOME || path.join(os.homedir(), 'HearthAI');
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

// Whole or not at all, and really on the disk before it takes the old file's place (a power cut can't leave half a file).
function writeAtomic(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (_) {} throw e; }
}

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

// Every good line of a .jsonl file, and how many lines couldn't be read. `error`: the file is there but wouldn't open.
function parseLines(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return { items: [], bad: 0, missing: e.code === 'ENOENT', error: e.code === 'ENOENT' ? null : e }; }
  const items = [];
  let bad = 0;
  for (const l of raw.split('\n')) {
    if (!l.trim()) continue;
    let x = null;
    try { x = JSON.parse(l); } catch (_) {}
    if (x && typeof x === 'object') items.push(x); else bad++;
  }
  // A last line without its end is a write that was cut off, even when it happens to read.
  return { items, bad, missing: false, error: null, open: raw.length > 0 && !raw.endsWith('\n') };
}
function readJSONL(file) { return parseLines(file).items; }

// Her files in his words, for what the app says when one can't be read.
const FILE_WORDS = {
  settings: 'your settings', state: 'her state of mind', memories: 'her memories', chat: 'your talks with her', thoughts: 'her thoughts', dreams: 'her dreams',
  decisions: 'her decisions', tasks: 'her tasks', wishes: 'her wishes', made: 'the list of things she made', moments: 'today’s moments', folders: 'the folders she may use',
  models: 'her list of bodies', 'brain-lineage': 'her brain lineage', 'self-changes': 'what she learned about herself', sleeps: 'her nights',
};
const wordsFor = (file) => FILE_WORDS[path.basename(file).replace(/\.jsonl?$/, '')] || 'one of her files (' + path.basename(file) + ')';

// Keep a file that can't be read, never deleted: renamed next to where it was. Returns the new name, or '' if even
// that isn't possible (then nothing may be written over it).
function setAside(file) {
  const aside = file + '.unreadable-' + Date.now();
  try { fs.renameSync(file, aside); return aside; } catch (_) {}
  try { fs.copyFileSync(file, aside); return aside; } catch (_) { return ''; }
}

let idCounter = 0;
function newId(prefix) {
  idCounter = (idCounter + 1) % 1e6;
  return prefix + '_' + Date.now().toString(36) + '_' + idCounter.toString(36) + Math.random().toString(36).slice(2, 6);
}

// A collection kept fully in memory and written to disk as JSON lines. A file with lines that can't be read never loses
// anything: the broken file is kept beside it, what the .bak still has is put back, and only then is it written again.
class Collection {
  constructor(file, limit, store) {
    this.file = file;
    this.limit = limit || 0;
    this.store = store || null;
    this.locked = false;       // the file is there but can't be read or moved: never written over
    this._dirty = false;
    this._whole = false;       // the next write must be the whole file, not one more line
    this._removed = false;
    this.items = this.load();
  }
  load() {
    const r = parseLines(this.file);
    if (r.missing) {
      // The file is gone but its last good copy isn't.
      const b = parseLines(this.file + '.bak');
      if (b.items.length) { this._dirty = this._whole = true; this.say('recovered', 'was missing, so its last good copy is used'); }
      return b.items;
    }
    if (!r.error && !r.bad) { if (r.open) this._dirty = this._whole = true; return r.items; }
    const aside = setAside(this.file);
    const seen = new Set(r.items.map((x) => x.id || JSON.stringify(x)));
    let back = parseLines(this.file + '.bak').items;
    if (!back.length && !r.items.length && this.store) back = this.store.fromBackup(path.basename(this.file), (f) => { const x = parseLines(f).items; return x.length ? x : undefined; }) || [];
    const extra = back.filter((x) => !seen.has(x.id || JSON.stringify(x)));
    let items = r.items.concat(extra);
    if (extra.length && items.every((x) => typeof x.at === 'number')) items = items.map((x, i) => [x, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map((x) => x[0]);
    if (!aside) this.locked = true; else this._dirty = this._whole = true;
    this.say(aside ? 'recovered' : 'locked', aside
      ? (r.bad ? (r.bad === 1 ? 'had 1 line' : 'had ' + r.bad + ' lines') + ' that couldn’t be read' : 'couldn’t be opened') + (extra.length ? '; ' + extra.length + ' came back from the last good copy' : '') + '. The broken file is kept as ' + path.basename(aside)
      : 'can’t be opened, so nothing is written over it');
    return items;
  }
  say(kind, text) { if (this.store) this.store.problem(this.file, kind, text); }
  add(item) {
    this.items.push(item);
    // Trimmed a batch at a time, so a full list isn't rewritten for every new line.
    if (this.limit && this.items.length > this.limit + Math.max(1, Math.floor(this.limit / 10))) {
      this.items.splice(0, this.items.length - this.limit);
      this._dirty = true;
      this.save();
    } else if (this.locked) { /* kept in memory */ } else if (this._whole) this.save();   // the file on disk isn't a clean list: write all of it
    else {
      try {
        ensureDir(path.dirname(this.file));
        fs.appendFileSync(this.file, JSON.stringify(item) + '\n');
      } catch (e) { this._dirty = this._whole = true; this.say('cannot-save', whyNotSaved(e)); }
    }
    return item;
  }
  update(id, patch) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return null;
    Object.assign(it, patch);
    this._dirty = true;
    return it;
  }
  remove(id) {
    const n = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length !== n) { this._dirty = true; this._removed = true; }
    return this.items.length !== n;
  }
  replaceAll(items) {
    this.items = items;
    this._dirty = true;
    this._removed = true;
  }
  save() {
    if (!this._dirty || this.locked) return !this.locked;
    const text = this.items.map((x) => JSON.stringify(x)).join('\n') + (this.items.length ? '\n' : '');
    try {
      // The last good file stays as .bak. What he made her forget must not come back from it.
      if (!this._removed && fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak');
      writeAtomic(this.file, text);
      if (this._removed) writeAtomic(this.file + '.bak', text);
    } catch (e) { this.say('cannot-save', whyNotSaved(e)); return false; }
    this._dirty = this._whole = this._removed = false;
    if (this.store) this.store.saved(this.file);
    return true;
  }
  last(n) {
    return this.items.slice(-n);
  }
}
const whyNotSaved = (e) => 'can’t be saved right now (' + (e && e.code === 'ENOSPC' ? 'the disk is full' : e && /EACCES|EPERM|EROFS/.test(e.code || '') ? 'this PC won’t let her write there' : 'the disk said no') + '). She keeps it in mind and tries again';

class Store {
  constructor(dir) {
    this.dir = ensureDir(dir || homeDir());
    this.problems = [];        // files that couldn't be read or saved, in plain words, shown at the top of every screen
    this.lockedStates = new Set();
    ensureDir(this.p('dreams'));
    ensureDir(this.p('avatar'));
    ensureDir(this.p('backups'));
    ensureDir(this.p('workspace'));
    ensureDir(this.p('workspace', 'made'));
    this.memories = new Collection(this.p('memories.jsonl'), 0, this);
    this.thoughts = new Collection(this.p('thoughts.jsonl'), 5000, this);
    this.chat = new Collection(this.p('chat.jsonl'), 0, this);
    this.moments = new Collection(this.p('moments.jsonl'), 0, this); // today's raw experiences, cleared by sleep
    this.decisions = new Collection(this.p('decisions.jsonl'), 500, this);
    this.dreams = new Collection(this.p('dreams.jsonl'), 0, this);
    this.tasks = new Collection(this.p('tasks.jsonl'), 300, this);
    this.wishes = new Collection(this.p('wishes.jsonl'), 200, this);
    this.made = new Collection(this.p('made.jsonl'), 500, this);
    this.pushbacks = new Collection(this.p('pushbacks.jsonl'), 200, this);
    this.bodyEvents = new Collection(this.p('body-events.jsonl'), 300, this);
    this.surprises = new Collection(this.p('surprises.jsonl'), 300, this);
    this.selfChanges = new Collection(this.p('self-changes.jsonl'), 300, this);
    this.predictions = new Collection(this.p('predictions.jsonl'), 1000, this);
    this.sleeps = new Collection(this.p('sleeps.jsonl'), 400, this);
    this.checkins = new Collection(this.p('checkins.jsonl'), 200, this);
    this.selfTests = new Collection(this.p('self-tests.jsonl'), 400, this);
    this.attentionLog = new Collection(this.p('attention.jsonl'), 5000, this);
    this.freeTime = new Collection(this.p('free-time.jsonl'), 500, this);
    this.engineLog = new Collection(this.p('brain-engine.jsonl'), 500, this); // 0.6: every switch between Colibri and Ollama
  }
  p(...parts) {
    return path.join(this.dir, ...parts);
  }
  problem(file, kind, text) {
    const at = Date.now(), what = wordsFor(file);
    const old = this.problems.find((p) => p.file === file && p.kind === kind);
    if (old) { old.at = at; old.text = text; } else this.problems.push({ id: newId('pr'), file, kind, what, text, at });
    console.error('[files] ' + path.basename(file) + ' ' + text);
  }
  saved(file) { this.problems = this.problems.filter((p) => !(p.file === file && p.kind === 'cannot-save')); }
  dismissProblem(id) { this.problems = this.problems.filter((p) => p.id !== id); }
  // The newest nightly backup that has a good copy of this file.
  fromBackup(name, read) {
    let dirs = [];
    try { dirs = fs.readdirSync(this.p('backups')).sort().reverse(); } catch (_) {}
    for (const d of dirs) { const v = read(this.p('backups', d, name)); if (v !== undefined) return v; }
    return undefined;
  }
  // 0.5: a file that exists but can't be read is never replaced by defaults. Its last good copy (.bak) is used instead,
  // then the newest nightly backup's; the broken file is kept aside (never deleted). Only when none of them has it is
  // the fallback used. Every write keeps the previous good file as .bak.
  readState(name, fallback) {
    const file = this.p(name + '.json');
    const good = (f) => { const v = readJSON(f, undefined); return v === null ? undefined : v; };
    if (!fs.existsSync(file)) {
      const bak = good(file + '.bak');
      return bak === undefined ? fallback : bak;
    }
    const now = good(file);
    if (now !== undefined) return now;
    if (this.lockedStates.has(file)) return fallback;
    const aside = setAside(file);
    let v = good(file + '.bak'), from = 'its last good copy is used';
    if (v === undefined) { v = this.fromBackup(name + '.json', good); from = 'last night’s backup of it is used'; }
    if (!aside) {
      this.lockedStates.add(file);
      this.problem(file, 'locked', 'can’t be opened, so nothing is written over it' + (v !== undefined ? '; ' + from : ''));
      return v === undefined ? fallback : v;
    }
    this.problem(file, 'recovered', 'couldn’t be read, so ' + (v !== undefined ? from : 'it starts fresh') + '. The broken file is kept as ' + path.basename(aside));
    if (v !== undefined) { try { writeAtomic(file, JSON.stringify(v, null, 2)); } catch (_) {} return v; }
    return fallback;
  }
  // Was there ever a file like this (a good one, its .bak, or one that was set aside)?
  everHad(name) {
    try { return fs.readdirSync(this.dir).some((f) => f === name + '.json' || f.startsWith(name + '.json.')); } catch (_) { return true; }
  }
  // Returns false (and says why at the top of the app) when it couldn't be saved; never throws.
  writeState(name, value) {
    const file = this.p(name + '.json');
    if (this.lockedStates.has(file)) return false;
    try {
      let old = null;
      try { old = fs.readFileSync(file, 'utf8'); JSON.parse(old); } catch (_) { old = null; /* no good file to keep */ }
      const text = JSON.stringify(value, null, 2);
      if (old === text) {   // nothing new: make sure the spare copy is this one too
        let bak = null;
        try { bak = fs.readFileSync(file + '.bak', 'utf8'); } catch (_) {}
        if (bak !== text) writeAtomic(file + '.bak', text);
        return true;
      }
      if (old !== null) writeAtomic(file + '.bak', old);
      writeAtomic(file, text);
    } catch (e) { this.problem(file, 'cannot-save', whyNotSaved(e)); return false; }
    this.saved(file);
    return true;
  }
  saveAll() {
    for (const k of Object.keys(this)) {
      if (this[k] instanceof Collection) this[k].save();
    }
  }
}

module.exports = { Store, Collection, homeDir, writeAtomic, readJSON, readJSONL, parseLines, FILE_WORDS, ensureDir, newId };
