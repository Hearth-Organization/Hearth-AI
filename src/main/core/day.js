'use strict';
// Her day in the cabin: what she's doing right now and why, picked by fixed rules (never by the language model) from
// the clock, her needs and what she is really doing.
// - What's real always wins: paused, asleep, stepping back while he plays, talking with him, a job, her free time.
// - "At her desk" is only for a job she's really working on. No job: she does something else, and the page says so.
// - Otherwise the day's plan offers something for each part of the day; with "Let her choose" on, her needs can win over it.
// Nothing here is a guess about the past: her day so far is only what this wrote down while she was running.

const MIN = 60000, HOUR = 3600000;
// Minutes after she gets up (the approved plan: up at 7:00 AM, asleep at 11:00 PM).
const PLAN = [
  [0, 'cook', 'Breakfast'], [75, 'window', 'Window'], [120, 'desk', 'Her desk'], [390, 'desk', 'Projects'], [600, 'window', 'Window'],
  [630, 'read', 'Reading'], [720, 'fire', 'By the fire'], [810, 'journal', 'Journal'], [900, 'read', 'Reading'],
];
const SHORT = { cook: 'Breakfast', window: 'Window', desk: 'Her desk', read: 'Reading', fire: 'By the fire', journal: 'Journal', sleep: 'Sleep', talk: 'Talking', greet: 'Good morning', rest: 'Resting', paused: 'Paused', make: 'Free time' };
const SPOT = { cook: 'cook', window: 'window', desk: 'desk', read: 'read', fire: 'fire', journal: 'read', sleep: 'sleep', talk: 'talk', greet: 'greet', rest: 'fire', make: 'read' };
const mins = (v, or) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : or; };
const minuteOf = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes(); };
// The wall clock `m` minutes into the day that `t` is in (right across a clock change too).
const wall = (t, m) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime(); };

// ---------- the sky ----------
// Sunrise and sunset for this date in the middle of the US, on his PC's own clock (she doesn't know where he lives).
function sun(t) {
  const d = new Date(t), y = d.getFullYear(), n = Math.round((new Date(y, d.getMonth(), d.getDate()) - new Date(y, 0, 1)) / 864e5) + 1;
  const tilt = -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365) * Math.PI / 180, lat = 38 * Math.PI / 180;
  const half = Math.acos(Math.max(-1, Math.min(1, (Math.sin(-0.0145) - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt))))) * 12 / Math.PI * 60;
  const winter = Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset()), noon = 12 * 60 + (winter - d.getTimezoneOffset());
  return { rise: noon - half, set: noon + half };
}
const KINDS = ['morning', 'day', 'evening', 'night'];
// { from, to, mix }: which light it is, or how far between two. outside: 'real', or one he picked.
function sky(t, outside) {
  if (KINDS.includes(outside)) return { from: outside, to: outside, mix: 0 };
  const m = minuteOf(t) + new Date(t).getSeconds() / 60, s = sun(t);
  const steps = [[s.rise - 40, s.rise + 5, 'night', 'morning'], [s.rise + 120, s.rise + 200, 'morning', 'day'], [s.set - 70, s.set - 10, 'day', 'evening'], [s.set + 70, s.set + 115, 'evening', 'night']];
  let now = 'night';
  for (const [a, b, from, to] of steps) { if (m >= b) now = to; else if (m > a) return { from, to, mix: Math.round((m - a) / (b - a) * 100) / 100 }; else break; }
  return { from: now, to: now, mix: 0 };
}
const light = (k) => (k.mix > 0.5 ? k.to : k.from);

// ---------- the day's plan ----------
// When she gets up and goes to bed, in minutes. No wake time picked: she's up when her night's work is done, about 50 minutes.
function hours(st) {
  const bed = mins(st && st.sleepTime, 370), up = mins(st && st.cabin && st.cabin.wakeTime, null);
  return { bed, up: up == null ? (bed + 50) % 1440 : up, picked: up != null };
}
// Her sleep hours, when he picked both ends (Settings › Her cabin › She sleeps).
function inBed(t, st) {
  const h = hours(st); if (!h.picked || h.bed === h.up) return false;
  const m = minuteOf(t); return h.bed < h.up ? m >= h.bed && m < h.up : m >= h.bed || m < h.up;
}
// The start of the night that `t` belongs to: a night that began before midnight is still that night after it.
function nightOf(t, st) { const bed = hours(st).bed; return minuteOf(t) < bed ? wall(t, bed - 1440) : wall(t, bed); }
// The plan for the day `t` is in: [{ at, key, label }], from getting up to going to bed.
function plan(t, st) {
  const h = hours(st), up = minuteOf(t) < h.up ? wall(t, h.up - 1440) : wall(t, h.up);
  const span = ((h.bed - h.up + 1440) % 1440) || 1440, k = Math.min(1, span / 960), at = (o) => wall(up, h.up + (k < 1 ? Math.round(o * k / 15) * 15 : o));
  const out = PLAN.map(([o, key, label]) => ({ at: at(o), key, label }));
  for (const x of out) if (x.key === 'window' && light(sky(x.at + 10 * MIN, st && st.cabin && st.cabin.outside)) === 'evening') x.label = 'Sunset';
  out.push({ at: wall(up, h.up + span), key: 'sleep', label: 'Sleep' });
  return out.filter((x, i) => !i || x.at > out[i - 1].at);
}
function slot(t, st) { const p = plan(t, st); let i = 0; while (i < p.length - 1 && p[i + 1].at <= t) i++; return { plan: p, i, now: p[i], next: p[i + 1] ? p[i + 1].at : p[0].at + 24 * HOUR }; }

// A small steady number (0 to 1) for this day, this part of it and this activity: the same all through it.
function whim(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

// Something to do in this part of the day: { key, why }.
function choose(t, o) {
  const st = o.settings || {}, s = slot(t, st), planned = s.now.key, n = o.needs || {}, free = st.cabin ? st.cabin.choose !== false : true;
  const evening = s.i >= 6;
  // At bedtime, but not asleep (her brain isn't there, or he's keeping her up): she waits by the fire.
  if (planned === 'sleep') return { key: 'fire', why: 'it’s her bedtime, but she isn’t asleep yet' };
  if (planned !== 'desk' && !free) return { key: planned, why: 'it’s in her daily plan' };
  if (planned === 'desk' && !free) return { key: 'read', why: 'no job right now, so she’s reading' };
  const cand = { read: [0.3, ''], window: [0.25, ''], fire: [0.2, ''] };
  if (planned !== 'desk') cand[planned] = [1, 'it’s in her daily plan'];
  const add = (k, v, why) => { if (cand[k]) { cand[k][0] += v; if (why) cand[k][1] = why; } };
  if (n.energy < 0.35) add('fire', 0.9, 'she’s low on energy');
  if (n.curiosity > 0.65) { add('read', 0.6, 'she’s curious today'); add('window', 0.3, 'she’s curious today'); }
  if (n.stability < 0.5) add('window', 0.9, 'she needed a quiet moment');
  if (o.boredom > 60) add(whim('b' + s.now.at) > 0.5 ? 'window' : 'fire', 0.7, 'she was bored and wanted a change');
  if (evening) add('fire', 0.2);
  let best = null;
  for (const k of Object.keys(cand)) { const v = cand[k][0] + 0.5 * whim(s.now.at + k); if (!best || v > best.v) best = { key: k, v, why: cand[k][1] }; }
  const why = best.why || (planned === 'desk' ? 'no job right now' : 'she felt like it');
  return { key: best.key, why: planned === 'desk' && best.why ? 'no job right now, and ' + best.why : why };
}

const TITLE = { cook: 'Making breakfast', read: 'Reading in her chair', fire: 'By the fire', journal: 'Writing in her journal', sleep: 'Asleep under her quilt', desk: 'At her desk' };
const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const FREE = { reading: 'read', story: 'journal', notes: 'journal', picture: 'make' };

// What she's doing at this moment: { key, spot, title, why }. o: { settings, status, detail, pausedByHim, growing, needs, boredom,
// task, free, talk: { until, from, error }, greetUntil, here (where she is now) }.
function decide(t, o) {
  const st = o.settings || {}, cab = st.cabin || {}, come = cab.comeOver !== false;
  const is = (key, title, why, spot) => ({ key, spot: spot || SPOT[key] || 'read', title, why });
  if (o.status === 'paused') return is('paused', 'Paused', 'you paused her mind', o.here || 'read');
  if (o.status === 'sleeping') return is('sleep', TITLE.sleep, /waiting while you play/.test(o.detail) ? 'her night waits while you play' : o.detail ? 'really asleep: ' + o.detail : 'really asleep');
  if (o.growing) return is('rest', 'Resting', 'her new brain is training');
  if (o.status === 'resting') return is('rest', 'Resting until you’re done', 'the PC is yours while you play');
  if (o.talk && o.talk.until > t) {
    const who = o.talk.from, spot = come && !who ? 'talk' : o.here && o.here !== 'talk' && o.here !== 'greet' ? o.here : 'read';
    if (o.talk.error) return is('talk', 'Trying to answer you', 'her brain isn’t reachable right now', spot);
    if (who) return is('talk', 'Talking with ' + short(who, 30), 'they wrote to her', spot);
    return is('talk', o.left === 'read' && come ? 'She put her book down' : 'Talking with you', come ? 'she came over when you started talking' : 'she’s answering from where she is', spot);
  }
  if (o.task) return is('desk', TITLE.desk, 'working on “' + short(o.task.title, 60) + '”' + (o.task.by === 'you' ? ', the job you gave her' : o.task.by === 'command-center' ? ', from ' + short(o.task.from || 'your AI team', 30) : ', her own idea'));
  if (o.greetUntil > t && come) return is('greet', 'Saying good morning', 'she came over when you opened the app');
  if (o.free) { const key = FREE[o.free.kind] || 'make'; return is(key, key === 'make' ? 'Making something' : TITLE[key], 'her free time: ' + short(o.free.activity, 70)); }
  const c = choose(t, o), now = light(sky(t, cab.outside));
  return is(c.key, c.key === 'window' ? (now === 'evening' ? 'Watching the sunset' : now === 'night' ? 'Looking out at the night' : 'At the window') : TITLE[c.key], c.why);
}

// What she's doing, since when, and what she did today. Saved inside her state (mind.state.day), so a restart keeps it.
class Day {
  constructor(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    this.now = null; this.greeted = Number(s.greeted) || 0; this.greetUntil = 0; this.left = '';
    this.log = Array.isArray(s.log) ? s.log.filter((x) => x && Number.isFinite(x.at) && Number.isFinite(x.to) && typeof x.key === 'string').slice(-200) : [];
  }
  save() { return { log: this.log, greeted: this.greeted }; }
  // Works out what she's doing now; true when it changed.
  update(t, o) {
    const was = this.now; if (was && !/^(talk|greet)$/.test(was.key)) this.left = was.key;
    const d = decide(t, { ...o, greetUntil: this.greetUntil, here: was && was.spot, left: this.left });
    const last = this.log[this.log.length - 1];
    if (was && was.key === d.key && was.spot === d.spot && last) {
      last.to = t; this.now = { ...d, since: was.since };
      return was.title !== d.title || was.why !== d.why;
    }
    // Started again within a couple of minutes, still at it: it's the same sitting.
    if (!was && last && last.key === d.key && t - last.to < 3 * MIN && t >= last.to) { this.now = { ...d, since: last.at }; last.to = t; return true; }
    if (was && last) last.to = t;
    this.log.push({ at: t, to: t, key: d.key }); if (this.log.length > 200) this.log = this.log.slice(-200);
    this.now = { ...d, since: t };
    return true;
  }
  // He opened the app: in the first hours of her day she comes over once to say good morning.
  heLooked(t, o) {
    const up = plan(t, o.settings)[0].at;
    if (o.status !== 'awake' || this.greeted >= up || t - up > 4 * HOUR || !o.settings.cabin || o.settings.cabin.comeOver === false) return false;
    this.greeted = t; this.greetUntil = t + 2 * MIN; return true;
  }
  // The strip under her room: what she really did so far, what she's doing, and what's planned next.
  strip(t, st) {
    const s = slot(t, st);
    return s.plan.map((p, i) => {
      const end = i + 1 < s.plan.length ? s.plan[i + 1].at : s.next;
      if (i > s.i) return { at: p.at, label: p.label, state: 'next', note: p.key === 'desk' ? 'Planned, if she has a job then' : 'Planned' };
      // Talking with him doesn't change what this part of her day is.
      const k = !this.now ? p.key : /^(talk|greet)$/.test(this.now.key) ? (SHORT[this.left] ? this.left : p.key) : this.now.key;
      if (i === s.i) return { at: p.at, label: k === p.key ? p.label : SHORT[k], state: 'now', note: k !== p.key ? 'The plan was: ' + p.label : '' };
      const did = {}; for (const x of this.log) { const ms = Math.min(end, x.to) - Math.max(p.at, x.at); if (ms > 0) did[x.key] = (did[x.key] || 0) + ms; }
      const top = Object.keys(did).sort((a, b) => did[b] - did[a])[0];
      return top ? { at: p.at, label: top === p.key ? p.label : SHORT[top], state: 'done', note: 'What she really did' } : { at: p.at, label: 'No record', state: 'none', note: 'She wasn’t running then' };
    });
  }
}

module.exports = { Day, decide, choose, plan, slot, hours, inBed, nightOf, sky, sun, light, PLAN, SHORT };
