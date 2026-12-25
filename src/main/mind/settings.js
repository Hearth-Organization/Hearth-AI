'use strict';
// The user's settings. Saved to disk on every change and never changed by
// Ithil herself: the mind only ever reads them.

const DEFAULTS = {
  // 0.6: her brain engine. 'colibri' = Colibri, with Ollama as the automatic fallback; 'ollama' = Ollama only.
  brainEngine: 'colibri',
  colibriUrl: '',            // empty: Hearth OS's ~/.config/nimbus/ai-engines.json, else http://127.0.0.1:8000/v1
  colibriModel: '',          // the Colibri model he picked (Colibri serves one at a time)
  colibriCli: '',            // empty: find `coli` on PATH or in ~/colibri
  preferGrownBrain: true,    // once she has grown her own brain, think with it (Ollama) unless Colibri serves it
  growForColibri: true,      // make each new generation ready for Colibri too (a merged GGUF + `coli import`)
  ollamaUrl: 'http://127.0.0.1:11434',
  chatModel: 'huihui_ai/qwen3-abliterated:8b-v2',
  uncensored: true,
  embedModel: 'nomic-embed-text',
  visionModel: 'huihui_ai/qwen3-vl-abliterated:8b',
  comfyUrl: 'http://127.0.0.1:8188',
  comfyCheckpoint: '',
  sleepTime: '06:10',
  freeTimeMinutes: 120,
  thinkEverySeconds: 45,
  autostart: true,
  startHidden: true,
  unloadWhenGaming: true,
  gpuBusyPercent: 85,
  notifyBeforeSwitchOff: false,
  allowCommandCenter: true,
  allowLanConnections: false,
  allowHearthNetwork: true,  // Dec 11, 2026: his devices on the Hearth network connect by themselves, no key
  growWhileSleeping: true,
  growEveryDays: 3,
  hfToken: '',
  // 0.6: signed settings (Settings › Sign & apply). Empty quiet hours = none.
  quietHours: '',
  messagesFirstPerDay: 3,
  pushBranch: '',
  protectedPaths: '',
  ownerVersion: '',
  // Her cabin (docs/mockups/ithil-cabin). wakeTime empty: she's up when her night's work is done, as before.
  cabin: { firstPage: true, look: 'ember', style: 'real', outside: 'real', wakeTime: '', choose: true, comeOver: true, sounds: false, fps: 30, motion: 'hearth', stopWhenPlaying: true },
  senses: { hardware: true, time: true, hearing: true, sight: false, presence: false, body: true },
  avatar: {
    bodyType: 'vrm',
    builtin: 'orb',          // 0.6: Moon orb, Crystal, Humanoid, Wisp, Lantern (bodyType 'builtin')
    glow: 0,                 // 0.6: glow colour (index)
    followMood: true,        // 0.6: motion and glow follow her needs
    modelId: null,
    camera: 'full',
    scene: 'moon',
    smooth: true,
    faces: {},
    buddyPose: 'stand',
    style: 'Anime',
    framing: 'full',
    roster: 'Moonlit',
    hair: 'Silver, long',
    eyes: 'Pale blue',
    outfit: 'Dark cloak, moon pin',
    nightOutfit: 'Same as day',
    accent: 'Hearth sage',
    letHerSuggest: true,
    voice: 'soft',
    places: { talk: true, buddy: true, mind: true, topbar: true, commandCenter: false }
  }
};

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(isMap(over) ? over : {})) {
    // A group of settings (senses, avatar, places) can't be replaced by something that isn't one.
    if (isMap(base[k]) && !isMap(over[k])) continue;
    if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && base[k] && typeof base[k] === 'object') out[k] = merge(base[k], over[k]);
    else out[k] = over[k];
  }
  return out;
}

// Numbers he typed stay inside what works (an emptied box keeps what was there).
const LIMITS = { thinkEverySeconds: [10, 600], growEveryDays: [1, 60], freeTimeMinutes: [0, 720], messagesFirstPerDay: [0, 5], gpuBusyPercent: [10, 100] };
function tidy(patch) {
  const out = Object.assign({}, patch);
  for (const k of Object.keys(LIMITS)) {
    if (!(k in out)) continue;
    const n = out[k] === '' || out[k] == null ? NaN : Number(out[k]);
    if (Number.isFinite(n)) out[k] = Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], Math.round(n))); else delete out[k];
  }
  if ('cabin' in out) {
    const c = isMap(out.cabin) ? Object.assign({}, out.cabin) : {}, one = { look: ['ember', 'moon'], style: ['real', 'anime'], outside: ['real', 'morning', 'day', 'evening', 'night'], fps: [15, 30, 60], motion: ['hearth', 'less'] };
    if ('fps' in c) c.fps = Number(c.fps);
    for (const k of Object.keys(c)) if (!(k in DEFAULTS.cabin) || (one[k] ? !one[k].includes(c[k]) : k === 'wakeTime' ? !/^(([01]?\d|2[0-3]):[0-5]\d)?$/.test(String(c[k])) : typeof c[k] !== 'boolean')) delete c[k];
    out.cabin = c;
  }
  if ('sleepTime' in out && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(out.sleepTime))) delete out.sleepTime;
  return out;
}

class Settings {
  constructor(store) {
    this.store = store;
    this.value = merge(DEFAULTS, store.readState('settings', {}));
    // Save immediately so the file always holds every setting.
    store.writeState('settings', this.value);
  }
  get() { return this.value; }
  // Only called from the user's UI.
  setByUser(patch) {
    patch = tidy(patch);
    this.value = merge(this.value, patch || {});
    // Twice: the second time brings the spare copy (.bak) up to this change too, so a damaged file never costs him one.
    this.saved = this.store.writeState('settings', this.value) && this.store.writeState('settings', this.value);
    return this.value;
  }
}

module.exports = { Settings, DEFAULTS, merge, tidy };
