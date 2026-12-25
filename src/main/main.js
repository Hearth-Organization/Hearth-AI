'use strict';
// Hearth AI app: Ithil's window, tray, desktop buddy and the bridge between
// her mind and the screens.
const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, nativeImage, powerMonitor, Notification, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

const { Store, homeDir } = require('./mind/store');
const { Settings } = require('./mind/settings');
const { Rules, real } = require('./mind/rules');
const { Journal } = require('./core/journal');
const { Live } = require('./core/live');
const { SignedSettings } = require('./core/owner');
const selftest = require('./core/selftest');
const { OllamaBrain, FakeBrain } = require('./mind/llm');
const { ColibriBrain, BrainRouter, catalog: colibriCatalog, findColi, runColi, findColibri, loadModelList, downloadModel } = require('./mind/engines');
// 0.6: Colibri's models folder: Hearth OS's (ai-engines.json modelsDir) or ~/colibri-models. Downloaded GGUFs go in
// <models>/gguf/<id>/ and `coli import` makes <models>/<id>/, the layout hearth-colibri adopts and removes.
const DEFAULT_USE = ['/usr/bin/python3', '/usr/share/nimbus/desktop/shell/hearth-colibri', 'use'];
function colibriEntry() { const w = findColibri(settings.get()); return w.managed ? w.entry : null; }
function modelsRoot() { const e = colibriEntry(); return (e && e.modelsDir) || path.join(os.homedir(), 'colibri-models'); }
function coliEnv() { const e = colibriEntry(); return e && e.setupHome ? { COLI_SETUP_HOME: e.setupHome } : {}; }
function installedUncensored() { const r = modelsRoot(); try { return fs.readdirSync(r).filter((d) => fs.existsSync(path.join(r, d, 'gguf.json'))); } catch (_) { return []; } }
const NO_COLI = 'Colibri isn’t installed on this PC yet. Get it with the button above the list, then press Refresh.';
const folderId = (f) => path.basename(f).replace(/\.colibri$/i, '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 64) || 'imported';
const { Body, playingNow } = require('./mind/body');
const { Mind } = require('./mind/engine');
const { snapshot } = require('./mind/view');
const { restore, listBackups } = require('./mind/sleep');
const { Comfy, ROSTER } = require('./comfy');
const { Voice, VOICES } = require('./voice');
const { Link } = require('./link');
const { Models, ARCH_CHAN_URL } = require('./models');
const { plain } = require('./plain');
const { writeSays } = require('./says');
const { notices } = require('./notices');
const { mainBounds, buddyBounds } = require('./bounds');
const hearthOs = require('./hearth-os');
const updater = require('./updater-deb');

// The version shown in the app and sent to the Command Center comes from package.json, so it can't lag a release
// again (0.5 first shipped still saying 0.4). "0.5.0" shows as "0.5".
const VERSION = require('../../package.json').version.replace(/\.0$/, '');
const RENDERER = path.join(__dirname, '..', 'renderer');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
protocol.registerSchemesAsPrivileged([{ scheme: 'ithil', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);

let win = null, buddy = null, tray = null, quitting = false;
let store, settings, rules, brain, body, comfy, mind, voice, link, models, journal, live, signed;
let bodyExpressions = [];
let lookForOllama = async () => {};
// He's playing (or the GPU is someone else's): she does as little as possible.
const resting = () => !!mind && mind.state.status === 'resting';
// Is he playing? Her mind's own check, and Hearth's mark looked at every few seconds while her window is in view.
let gameSeen = '';
const playing = () => !!gameSeen || (!!mind && ((resting() && !(mind.growth && mind.growth.running)) || (mind.state.status === 'sleeping' && /waiting while you play/.test(mind.state.statusDetail))));
const seen = (w) => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
let captureWaiters = [];
// null: not checked yet (the screens say "checking", never a guess).
const status = { brainOk: null, comfyOk: null, checking: false, pullError: '', journalSeen: false, install: '', drawing: false, listening: false, drawProgress: null, update: null };

function getSettings() { return settings.get(); }
// 0.6: a settings change from his screens, signed and checked by her gate (core/owner.js).
function signedSet(patch) { return signed ? signed.change('patch', patch, describePatch(patch)) : settings.setByUser(patch); }
const { setPathValue } = (() => ({ setPathValue: (p, v) => { const out = {}; let cur = out; const ks = String(p).split('.'); ks.slice(0, -1).forEach((k) => { cur[k] = {}; cur = cur[k]; }); cur[ks[ks.length - 1]] = v; return out; } }))();
// "avatar.places.talk → true, quietHours → 23:00-08:00"
function describePatch(patch, pre) {
  const out = [];
  for (const k of Object.keys(patch || {})) {
    const v = patch[k], key = pre ? pre + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) out.push(describePatch(v, key)); else out.push(key + ' \u2192 ' + (k === 'hfToken' ? '(hidden)' : String(v).slice(0, 60)));
  }
  return out.filter(Boolean).join(', ').slice(0, 200);
}
// The only place a signed change is applied (after her gate checked his signature).
function applySigned(key, value) {
  if (key === 'patch') return settings.setByUser(value);
  if (key === 'folders') { const r = rules.setFoldersByOwner(Array.isArray(value) ? value : String(value).split(',').map((x) => x.trim())); return r; }
  if (['quietHours', 'messagesFirstPerDay', 'pushBranch', 'protectedPaths', 'ownerVersion'].includes(key)) return settings.setByUser({ [key]: key === 'messagesFirstPerDay' ? Math.max(0, Math.min(5, Number(value) || 0)) : String(value).trim() });
  if (String(key).startsWith('avatar.')) return settings.setByUser(setPathValue(key, value));
  throw new Error('not a setting: ' + key);
}

const hours = (v) => /^\s*([01]?\d|2[0-3]):[0-5]\d\s*[-\u2013]\s*([01]?\d|2[0-3]):[0-5]\d\s*$/.test(String(v));

function setupMind() {
  store = new Store(homeDir());
  settings = new Settings(store);
  rules = new Rules(store);
  // 0.5: her event log. If it can't open she still starts, exactly as in 0.4 (journal.ok is false).
  try { journal = new Journal(store.dir); } catch (e) { journal = null; console.error('[journal]', e && e.message); }
  // 0.6: the team's core mind (needs, workspace, prediction) and his signed settings.
  live = new Live({ journal });
  rules.useSettings(getSettings);
  signed = new SignedSettings({ journal, dir: store.dir, apply: (key, value) => applySigned(key, value) });
  // 0.6: Colibri is her brain, Ollama the fallback (src/main/mind/engines.js).
  const grownModel = () => (mind && mind.growth && mind.growth.active().gen > 0 ? mind.growth.activeModel() : null);
  const ollama = process.env.HEARTH_AI_FAKE ? new FakeBrain() : new OllamaBrain(getSettings, () => (mind && mind.growth ? mind.growth.activeModel() : null));
  // 0.7: her brain connects by itself (mind/discover.js): at start and every 5 minutes; nothing found is saved.
  if (!process.env.HEARTH_AI_FAKE) {
    const { findOllama } = require('./mind/discover');
    const look = lookForOllama = () => findOllama({ settings: getSettings() }).then((f) => {
      const was = ollama.found && ollama.found.url;
      ollama.found = f;
      if (f.url !== was) console.log('[ithil] her Ollama: ' + f.url + ' (' + f.source + ')');
    }).catch(() => {});
    look();
    const t = setInterval(() => { if (!resting()) look(); }, 5 * 60 * 1000);
    if (t.unref) t.unref();
  }
  const colibri = process.env.HEARTH_AI_FAKE ? fakeColibri() : new ColibriBrain(getSettings);
  brain = new BrainRouter({
    getSettings, colibri, ollama, grownModel,
    // Colibri serves her grown brain when the model it serves is the generation she is now.
    colibriServes: () => { const g = mind && mind.growth ? mind.growth.active() : null; return !!(g && g.colibri && g.colibri.ok && colibri.info && colibri.info.model && colibri.info.model.includes(g.colibri.model)); },
    onSwitch: (en) => {
      console.log('[brain] ' + (en.from || 'start') + ' -> ' + en.to + (en.why ? ' (' + en.why + ')' : ''));
      try { store.engineLog.add(en); } catch (_) {}
      if (mind && en.from) mind.moment(en.to === 'ollama' ? 'My thoughts moved over to Ollama for a while (' + en.why + ').' : 'Colibri is thinking for me again.', 'body');
    }
  });
  body = new Body(store, getSettings);
  comfy = new Comfy(getSettings);
  voice = new Voice(store.p('models'));
  mind = new Mind({
    store, brain, settings, rules, body, comfy, journal, live,
    hooks: {
      idleSeconds: () => (settings.get().senses.presence ? powerMonitor.getSystemIdleTime() : 9999),
      bodyInfo: () => {
        const av = settings.get().avatar;
        const m = models && av.modelId ? models.get(av.modelId) : null;
        const movable = (av.bodyType === 'vrm' || av.bodyType === 'live2d') && !!m && m.kind === av.bodyType;
        const shown = (buddy && !buddy.isDestroyed() && buddy.isVisible()) || (win && !win.isDestroyed() && win.isVisible());
        return { kind: av.bodyType, name: m ? m.name : '', movable, visible: movable && !!shown, expressions: bodyExpressions };
      },
      seeBody: () => captureBody(),
      // Hearth's Cooler Screen shows her words (src/main/says.js); never the stand-in brain's.
      said: (text, at) => { if (!process.env.HEARTH_AI_FAKE) writeSays(text, at); },
      sight: async () => {
        if (!win) return null;
        const img = await win.webContents.capturePage();
        return img.resize({ width: 960 }).toPNG().toString('base64');
      },
      notify: (title, bodyText) => {
        if (win && win.isVisible() && win.isFocused()) return;
        if (Notification.isSupported()) new Notification({ title, body: String(bodyText).slice(0, 200), icon: iconPath() }).show();
      }
    }
  });
  mind.on('error', (e) => console.error('[mind]', e && e.stack || e));
  models = new Models(store, () => mind.state.name);
  link = new Link(mind, { version: VERSION, models });
  link.start();
  let pending = null;
  const push = () => {
    pending = null;
    updateTray();
    pace();
    // He just opened her window (or came back to it).
    const looked = seen(win); if (looked && !winSeen) { mind.heLooked(); gameSeen = playingNow(); } winSeen = looked;
    // Her screens are worked out only while one of them can be seen.
    const to = [win, buddy].filter(seen);
    if (!to.length) return;
    let snap;
    try { snap = view(); } catch (e) { console.error('[view]', e && e.stack || e); return; }
    for (const w of to) w.webContents.send('snapshot', snap);
  };
  pushUpdate = () => { if (!pending) pending = setTimeout(push, 400); };
  mind.on('update', pushUpdate);
  mind.on('thought', pushUpdate);
  setInterval(() => { if (!seen(win) && !seen(buddy)) return; if (seen(win)) { const g = playingNow(); if (g !== gameSeen) { gameSeen = g; pace(); } } pushUpdate(); }, 5000);
  // Are her brain and ComfyUI there? Every 30 seconds while he's looking, every 5 minutes when he isn't or he's playing.
  let checked = 0;
  setInterval(() => { if (Date.now() - checked < (seen(win) && !resting() ? 29000 : 299000)) return; checked = Date.now(); checkServices().then(pushUpdate); }, 30000);
  checkServices().then(pushUpdate);
  mind.start();
}

let pushUpdate = () => {}, winSeen = false;
// Tells her windows whether they can be seen, whether she's stepping back, and his Reduce motion (renderer/pace.js).
// The desktop buddy leaves the screen while he plays: it would sit on top of the game.
function pace() {
  const still = hearthOs.reduceMotion();
  for (const w of [win, buddy]) if (w && !w.isDestroyed()) {
    if (w === buddy && !process.env.HEARTH_AI_SHOTS) { if (resting() && w.isVisible()) w.hide(); else if (!resting() && !w.isVisible() && w._ready) w.showInactive(); }
    const p = { shown: seen(w), resting: resting(), still, playing: playing() };
    const key = JSON.stringify(p);
    if (w._pace !== key) { w._pace = key; w.webContents.send('pace', p); }
  }
}

// A stand-in Colibri for HEARTH_AI_FAKE (screenshots, npm run fake): answers like the fake brain, serving qwen36-35b.
function fakeColibri() {
  const f = new FakeBrain();
  f.info = { model: 'qwen36-35b', vision: false, chat: true, at: Date.now() };
  f.stats = { tokensPerSec: 11.4 };
  f.url = 'http://127.0.0.1:8000/v1';
  f.available = async () => ({ ok: true, url: f.url, source: 'Hearth OS (ai-engines.json)', managed: true, model: 'qwen36-35b', vision: false, models: ['qwen36-35b'] });
  return f;
}

async function checkServices() {
  let a;
  try { a = await brain.available(); } catch (e) { console.error('[check]', e && e.message); return; }
  const st = settings.get();
  const have = a.models || [];
  const ol = a.ollama || a;
  // Ollama's models matter when Ollama thinks for her, and its embed model always does (memory search).
  const colibriUp = !!(a.colibri && a.colibri.ok) && st.brainEngine !== 'ollama';
  status.modelsMissing = ol.ok ? (colibriUp ? [st.embedModel] : [st.chatModel, st.embedModel]).filter((m) => !have.some((h) => h === m || h === m + ':latest')) : [];
  status.brainOk = colibriUp || (!!ol.ok && !status.modelsMissing.includes(st.chatModel));
  status.comfyOk = await comfy.available();
}

function view() {
  return Object.assign(snapshot(mind, { version: VERSION, brainOk: status.brainOk, comfyOk: status.comfyOk !== false, drawing: status.drawing, listening: status.listening, link: link ? link.view() : null }), {
    journal: journal ? journal.status() : { ok: false, why: 'not started' },
    nx: Object.assign(live.view({ store, settings: settings.get(), mind }), {
      signedOk: signed.ok, signedWhy: signed.why, sleeps: store.sleeps.items.slice(-1),
      beliefs: store.selfChanges.items.slice(-6).reverse(), tests: store.readState('core-tests', {}),
      traits: mind.state.traits, folders: rules.folders }),
    engine: brain.status ? Object.assign(brain.status(), { test: status.brainTest || null, install: status.colibriInstall || null, catalog: status.colibriCatalog || null }) : null,
    hearthOs: { settings: !!hearthSettings }, notices: notices({ name: mind.state.name, engine: engineNow(), hearthSettings, checking: status.checking, pulling: status.pulling, pullError: status.pullError, modelsMissing: status.modelsMissing, chatModel: settings.get().chatModel, problems: store.problems, journal: journal ? journal.status() : { ok: false }, journalSeen: status.journalSeen, backupProblem: mind.state.backupProblem }),
    install: status.install, colibriCli: !!findColi(settings.get()),
    cabin3d: process.env.HEARTH_AI_CABIN_3D || '',   // CI has no graphics card: draw the room anyway
    drawProgress: status.drawProgress, update: status.update, link: link ? link.view() : null, models: modelsView(), pulling: status.pulling, modelsMissing: status.modelsMissing, ttsVoices: VOICES, roster: ROSTER
  });
}

const hearthSettings = hearthOs.settingsApp();
function engineNow() { return brain.status ? brain.status() : null; }

// Ask whichever window is showing her body for a fresh picture of it.
function captureBody() {
  const targets = [buddy, win].filter((w) => w && !w.isDestroyed() && w.isVisible());
  if (!targets.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const t = setTimeout(() => { captureWaiters = captureWaiters.filter((x) => x !== done); resolve(null); }, 4000);
    const done = (dataUrl) => { clearTimeout(t); resolve(dataUrl && dataUrl.split(',')[1] ? dataUrl.split(',')[1] : null); };
    captureWaiters.push(done);
    targets[0].webContents.send('avatar:capture');
  });
}

function modelsView() {
  if (!models) return null;
  const st = settings.get().avatar;
  const url = (m, f) => 'ithil://file/models/' + encodeURIComponent(m.id) + '/' + f.split('/').map(encodeURIComponent).join('/');
  const list = models.list.map((m) => ({ id: m.id, kind: m.kind, name: m.name, kindLabel: m.kindLabel, license: m.license, licenseText: m.licenseText || '', url: url(m, m.file), thumb: m.thumb ? url(m, m.thumb) + '?v=' + (m.at || 0) : null, using: (st.bodyType === m.kind) && st.modelId === m.id }));
  const hasArch = models.list.some((m) => m.source === 'arch-chan');
  const drawn = fs.existsSync(store.p('avatar', 'calm.png'));
  const current = models.get(st.modelId);
  return {
    list,
    archChan: hasArch ? null : { name: 'Arch-chan 3D', kindLabel: '3D \u00b7 converted from Blender', license: 'CC0 \u00b7 free for anything' },
    drawn: { name: 'Drawn ' + mind.state.name, kindLabel: 'Pictures from ComfyUI', license: 'Yours', ready: drawn, using: st.bodyType === 'drawn', thumb: drawn ? 'ithil://file/avatar/calm.png?v=' + Math.round(fs.statSync(store.p('avatar', 'calm.png')).mtimeMs) : null },
    current: current && current.kind === st.bodyType ? { id: current.id, kind: current.kind, name: current.name, url: url(current, current.file) } : null,
    coreUrl: fs.existsSync(models.coreFile()) ? 'ithil://file/vendor/live2dcubismcore.min.js' : null
  };
}

function iconPath() { return path.join(__dirname, '..', '..', 'build', 'icon.png'); }

function createWindow(show) {
  const { screen } = require('electron');
  const { minWidth, minHeight, ...at } = mainBounds(screen.getPrimaryDisplay().workArea);
  win = new BrowserWindow({
    ...at, minWidth, minHeight, show: !!show,
    backgroundColor: '#0b0e17', title: 'Hearth AI', icon: iconPath(), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  for (const ev of ['show', 'hide', 'minimize', 'restore']) win.on(ev, () => pushUpdate());
  win.webContents.on('did-finish-load', () => { win._pace = ''; pushUpdate(); });
  win.loadFile(path.join(RENDERER, 'index.html'));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

function createBuddy() {
  const st = settings.get();
  if (!st.avatar.places.buddy) { if (buddy && !buddy.isDestroyed()) buddy.destroy(); buddy = null; return; }
  if (buddy && !buddy.isDestroyed()) return;
  const { screen } = require('electron');
  buddy = new BrowserWindow({
    ...buddyBounds(screen.getPrimaryDisplay().workArea), show: !resting(),
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  buddy.loadFile(path.join(RENDERER, 'buddy.html'));
  buddy.webContents.on('did-finish-load', () => { if (buddy && !buddy.isDestroyed()) { buddy._ready = true; buddy._pace = ''; pushUpdate(); } });
}

function showMain(screen) {
  if (!win || win.isDestroyed()) createWindow(true);
  win.show(); win.focus();
  if (screen) win.webContents.send('navigate', screen);
}

let trayKey = '';
function updateTray() {
  if (!tray) return;
  // Only when something in it changed (a menu he has open isn't swapped under him).
  const key = mind.state.name + '|' + mind.state.status;
  if (key === trayKey) return;
  trayKey = key;
  const paused = mind.state.status === 'paused', asleep = mind.state.status === 'sleeping';
  tray.setToolTip('Hearth AI · ' + mind.state.name + ' is ' + (mind.state.status === 'awake' ? 'awake' : mind.state.status));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Hearth AI', click: () => showMain() },
    { label: 'Talk to ' + mind.state.name, click: () => showMain('talk') },
    { type: 'separator' },
    { label: paused ? 'Resume mind' : 'Pause mind', click: () => (paused ? mind.resumeByUser() : mind.pauseByUser()) },
    { label: asleep ? 'She’s asleep' : paused ? 'Sleep now (resume her first)' : 'Sleep now', enabled: !asleep && !paused, click: () => mind.sleep() },
    { type: 'separator' },
    { label: 'Quit (switch her off)', click: () => quitApp() }
  ]));
}

function quitApp() {
  if (settings.get().notifyBeforeSwitchOff) mind.plannedSwitchOff();
  quitting = true;
  mind.stop();
  app.quit();
}

function setAutostart(on) {
  if (process.platform !== 'linux') { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); return; }
  const dir = path.join(os.homedir(), '.config', 'autostart');
  const file = path.join(dir, 'hearth-ai.desktop');
  if (!on) { try { fs.unlinkSync(file); } catch (_) {} return; }
  const exec = process.execPath;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=Hearth AI', 'Comment=Ithil', 'Exec="' + exec + '" --hidden', 'X-GNOME-Autostart-enabled=true', 'Terminal=false', ''].join('\n'));
}

// In-app updates for the .deb (src/main/updater-deb.js). The screen's buttons always work: a copy that isn't the
// installed .deb can still look, and gets the download page instead of an install.
function setupUpdates() {
  const say = (u) => { status.update = u; pushUpdate(); };
  const up = updater.createDebUpdater({ version: app.getVersion(), dir: path.join(app.getPath('userData'), 'update'), emit: say });
  const kind = updater.detectInstall({ packaged: app.isPackaged }).then((k) => { status.install = k; pushUpdate(); return k; });
  handle('update:check', async () => { await up.check(); return status.update; });
  // One press: download, check it, and ask for his password.
  handle('update:get', async () => {
    if ((await kind) !== 'deb') { say({ state: 'page', version: status.update && status.update.version }); return status.update; }
    const d = await up.download();
    if (d.ok) await up.install();
    return status.update;
  });
  handle('update:install', async () => { await up.install(); return status.update; });
  handle('app:restart', () => restartApp());
  kind.then((k) => {
    if (k !== 'deb') return;
    const look = () => { if (!resting() && !(status.update && /downloading|ready|installing|installed/.test(status.update.state))) up.check(); };
    setTimeout(look, 20000);
    setInterval(look, 24 * 3600000);
  });
}
function restartApp() {
  quitting = true;
  mind.stop();
  app.relaunch();
  app.quit();
}

async function redrawAvatar() {
  if (status.drawing) return { ok: false, reason: 'Already drawing.' };
  status.drawing = true;
  mind.gpuBusy = true;
  try {
    while (mind.ticking) await new Promise((r) => setTimeout(r, 250));
    await brain.unload();
    await comfy.drawAvatar(settings.get().avatar, store.p('avatar'), (i, n, k) => { status.drawProgress = { i, n, k }; mind.emit('update'); });
    mind.moment('He redrew how I look.', 'self');
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: plain(e, 'ComfyUI') };
  } finally { mind.gpuBusy = false; status.drawing = false; status.drawProgress = null; mind.emit('update'); }
}

// Every answer to her screens goes through here: what fails comes back in plain words and is logged, never lost.
function handle(ch, fn) {
  ipcMain.handle(ch, async (...a) => {
    try { return await fn(...a); } catch (e) { console.error('[' + ch + ']', e && e.stack || e); throw new Error(plain(e, 'That')); }
  });
}
async function openFolder(p) { fs.mkdirSync(p, { recursive: true }); const err = await shell.openPath(p); if (err) throw new Error('This PC has no app to open folders with. Her files are in ' + p.replace(os.homedir(), '~') + '.'); }

function setupIpc() {
  handle('snapshot', () => view());
  handle('cabin:room', async () => { const z = await fs.promises.readFile(path.join(RENDERER, 'cabin', 'room.bin.gz')); return new Uint8Array(await new Promise((ok, no) => require('zlib').gunzip(z, (e, b) => (e ? no(e) : ok(b))))); });
  handle('talk', (_e, text, opts) => mind.talk(text, opts));
  handle('mind:pause', () => mind.pauseByUser());
  handle('mind:resume', () => mind.resumeByUser());
  handle('mind:sleep', () => {
    if (mind.state.status === 'sleeping') return { ok: false, reason: mind.state.name + ' is already asleep.' };
    if (mind.state.status === 'paused') return { ok: false, reason: 'Her mind is paused. Resume it first.' };
    mind.sleep().catch((e) => console.error('[sleep]', e));
    return { ok: true };
  });
  // Look for her brain again, now: his PC, his Hearth devices, both engines.
  handle('brain:retry', async () => {
    if (status.checking) return { ok: false };
    status.checking = true; pushUpdate();
    try { await lookForOllama(); if (brain.wakeUp) brain.wakeUp(); await checkServices(); } finally { status.checking = false; }
    if (status.brainOk) mind.tick().catch((e) => console.error('[mind]', e && e.message));
    mind.emit('update');
    return { ok: !!status.brainOk };
  });
  handle('problem:dismiss', (_e, id) => { if (id === 'journal') status.journalSeen = true; else store.dismissProblem(id); mind.emit('update'); return true; });
  handle('hearth:ai', async () => { if (!(await hearthOs.openSettings('ai'))) throw new Error('Hearth’s Settings app didn’t open.'); return true; });
  handle('link:retry', async () => { link.start(); await new Promise((r) => setTimeout(r, 300)); return link.view(); });
  handle('wish:answer', (_e, id, answer) => mind.answerWish(id, answer));
  handle('look:answer', async (_e, accept) => {
    const sug = mind.answerLook(accept);
    if (sug && sug.changes) {
      const ok = {};
      for (const k of ['hair', 'eyes', 'outfit', 'nightOutfit', 'buddyPose', 'scene', 'camera']) if (sug.changes[k]) ok[k] = String(sug.changes[k]).slice(0, 80);
      signedSet({ avatar: ok });
      if (settings.get().avatar.bodyType === 'drawn' && (ok.hair || ok.eyes || ok.outfit || ok.nightOutfit)) redrawAvatar();
      mind.emit('update');
    }
    return true;
  });
  // 0.6: every settings change from his screens is signed with his key and checked by her gate first.
  handle('settings:set', (_e, patch) => {
    const before = settings.get();
    const r = signed.change('patch', patch, describePatch(patch));
    if (!r.ok) return settings.get();
    const v = settings.get();
    if (patch && 'autostart' in patch) setAutostart(v.autostart);
    if (patch && patch.avatar && patch.avatar.places) createBuddy();
    if (patch && ('allowCommandCenter' in patch || 'allowLanConnections' in patch || 'allowHearthNetwork' in patch)) link.start();
    if (before.thinkEverySeconds !== v.thinkEverySeconds) mind.start();
    mind.emit('update');
    return v;
  });
  handle('identity:set', (_e, patch) => { mind.setIdentityByUser(patch); mind.emit('update'); return true; });
  // 0.6: Settings › Sign & apply (quiet hours, messages first, push branch, folders, boot files, version number).
  handle('signed:apply', (_e, key, value) => {
    if (key === 'quietHours' && String(value).trim() && !hours(value)) return { ok: false, why: 'Write quiet hours like 23:00 – 08:00, or leave the box empty for none.' };
    const r = signed.change(key, value, key + ' \u2192 ' + (Array.isArray(value) ? value.join(', ') : String(value)));
    // Folders she may never use are left out: say which.
    const refused = r.ok && key === 'folders' ? (Array.isArray(value) ? value : []).filter((p) => !rules.folders.includes(real(p))) : [];
    mind.emit('update');
    return Object.assign({}, r, { refused });
  });
  // 0.6: Memory screen (his actions, by event id).
  handle('memlog:act', async (_e, act, pinId) => {
    if (!journal || !journal.ok) return { ok: false };
    const memId = journal.memIdOf(pinId);
    if (act === 'mark') { journal.markDeletedByOwner(pinId); if (memId) mind.memory.setHiddenByOwner(memId, true); }
    else if (act === 'restore') { journal.restoreByOwner(pinId); if (memId) mind.memory.setHiddenByOwner(memId, false); }
    else if (act === 'erase') {
      if (memId) { mind.memory.forget(memId); } else journal.eraseByOwner(pinId);
      mind.moment('He erased something from my memory.', 'self');
    }
    mind.emit('update');
    return { ok: true };
  });
  // 0.6: Journal & sleep › Correct: he corrects a belief she has about herself.
  handle('belief:correct', async (_e, id, text) => {
    const b = store.selfChanges.items.find((x) => x.id === id);
    if (!b || !text) return { ok: false };
    store.selfChanges.update(id, { corrected: String(text).slice(0, 300), correctedAt: Date.now() });
    store.selfChanges.save();
    await mind.memory.remember({ kind: 'lesson', weight: 'high', text: 'He corrected how I see myself: "' + b.text + '" is really: ' + String(text).slice(0, 300), by: 'owner' });
    live.setback(1);
    mind.emit('update');
    return { ok: true };
  });
  // 0.6: the Mind screen's 3D / 4D brain.
  handle('brain:events', (_e, hours) => live.brainEvents(hours, { store, tests: store.readState('core-tests', {}) }));
  // 0.6: Tests screen.
  handle('tests:run', async (_e, name) => {
    const all = store.readState('core-tests', {});
    const r = /^s[1-4]$/.test(name) ? await selftest.runBehaviour(name, { mind, live, journal }) : selftest.runMechanism(name);
    if (!r) return null;
    all[name] = r;
    store.writeState('core-tests', all);
    mind.emit('update');
    return r;
  });
  handle('folder:add', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Pick a folder ' + mind.state.name + ' may use', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    const res = rules.addFolderByUser(r.filePaths[0]);
    if (!res.ok) await dialog.showMessageBox(win, { type: 'warning', message: res.reason });
    mind.emit('update');
    return res;
  });
  handle('folder:remove', (_e, p) => { const r = rules.removeFolderByUser(p); mind.emit('update'); return r; });
  handle('memories:search', async (_e, q, kind) => {
    const list = await mind.memory.search(q || '', q ? 200 : 300, kind || null);
    return list.map((m) => ({ id: m.id, at: m.at, kind: m.kind, text: m.text, weight: m.weight }));
  });
  handle('memories:forget', async (_e, id) => {
    const m = store.memories.items.find((x) => x.id === id);
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Forget it', 'Keep it'], defaultId: 1, cancelId: 1, message: 'Make ' + mind.state.name + ' forget this?', detail: m ? m.text : '' });
    if (r.response !== 0) return false;
    mind.moment('He made me forget something.', 'self');
    return mind.memory.forget(id);
  });
  handle('memories:edit', (_e, id, text) => { if (!String(text || '').trim()) return null; const was = store.memories.items.find((m) => m.id === id); if (was && was.text === text) return was; const r = mind.memory.edit(id, text); live.setback(1); return r; });
  handle('memories:export', async () => {
    const r = await dialog.showSaveDialog(win, { title: 'Export memories', defaultPath: path.join(os.homedir(), 'ithil-memories.json') });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, JSON.stringify(store.memories.items.map(({ vec, ...m }) => m), null, 2));
    return true;
  });
  handle('backup:now', async () => { await mind.backup(); mind.state.backupProblem = null; mind.emit('update'); return true; });
  handle('backup:restore', async () => {
    const list = listBackups(store);
    if (!list.length) { await dialog.showMessageBox(win, { message: 'There are no backups yet.' }); return false; }
    const pick = await dialog.showMessageBox(win, { type: 'question', message: 'Restore ' + mind.state.name + ' from which backup?', detail: 'She will lose everything since that backup. She will be told about the gap.', buttons: list.slice(0, 6).concat(['Cancel']), cancelId: Math.min(6, list.length) });
    if (pick.response >= Math.min(6, list.length)) return false;
    // The way she is now is backed up first, so this can be undone too.
    await mind.backup();
    mind.stop();
    if (journal) journal.close();
    restore(store, list[pick.response]);
    const st = store.readState('state', {});
    st.restoredFrom = list[pick.response];
    store.writeState('state', st);
    quitting = true;
    app.relaunch();
    app.exit(0);
    return true;
  });
  handle('avatar:redraw', () => redrawAvatar());
  handle('avatar:save', async () => { mind.moment('He saved how I look.', 'self'); return redrawAvatar(); });
  handle('voice:speak', async (_e, text, voiceKey) => {
    try {
      const r = await voice.speak(text, voiceKey || settings.get().avatar.voice, mind.state.drives);
      return { ok: true, wav: r.wav.toString('base64'), volume: r.volume };
    } catch (e) { console.error('[voice]', e && e.stack || e); return { ok: false, reason: plain(e, 'Her voice’s download') }; }
  });
  handle('voice:hear', async (_e, pcm) => {
    if (!settings.get().senses.hearing) return { ok: false, reason: 'Hearing is turned off.' };
    try { return { ok: true, text: await voice.hear(new Float32Array(pcm)) }; } catch (e) { console.error('[hearing]', e && e.stack || e); return { ok: false, reason: plain(e, 'Her hearing’s download') }; }
  });
  handle('voice:listening', (_e, on) => { status.listening = !!on; mind.emit('update'); });
  handle('brain:pull', async () => {
    if (status.pulling) return { ok: false };
    const st = settings.get();
    const want = [st.chatModel, st.embedModel];
    const have = (await brain.available()).models || [];
    status.pullError = '';
    status.pulling = { model: '', status: 'starting', pct: null };
    try {
      for (const m of want) {
        if (have.some((h) => h === m || h === m + ':latest')) continue;
        await brain.pull(m, (stt, pct) => { status.pulling = { model: m, status: stt, pct }; mind.emit('update'); });
      }
      await checkServices();
      return { ok: true };
    } catch (e) { status.pullError = plain(e, 'Ollama'); return { ok: false, reason: status.pullError }; }
    finally { status.pulling = null; mind.emit('update'); }
  });
  // 0.6: Settings › Her brain.
  handle('brain:test', async () => { status.brainTest = { running: true }; mind.emit('update'); const r = await brain.test(); status.brainTest = { at: Date.now(), results: r }; await checkServices(); mind.emit('update'); return r; });
  handle('colibri:catalog', async () => {
    const served = brain.colibri && brain.colibri.info ? brain.colibri.info.model : null;
    // Screenshots in CI can stand in for his PC's memory and disk (HEARTH_AI_FAKE only).
    const fakeGB = (k) => (process.env.HEARTH_AI_FAKE && process.env[k] ? Number(process.env[k]) * 1e9 : undefined);
    status.colibriCatalog = await colibriCatalog({ settings: settings.get(), served, grown: mind.growth ? mind.growth.colibriReady() : [], ramTotal: fakeGB('HEARTH_AI_RAM_GB'), diskFree: fakeGB('HEARTH_AI_DISK_GB'), installed: installedUncensored(), coliEnv: coliEnv() });
    mind.emit('update');
    return status.colibriCatalog;
  });
  // His button only: download and set up the Colibri model he picked (`coli setup`), or use a model folder
  // (her grown brain or an imported GGUF). When Hearth OS runs Colibri, it only downloads; Hearth OS switches it.
  handle('colibri:install', async (_e, id) => {
    if (status.colibriInstall && status.colibriInstall.running) return { ok: false, reason: 'Already busy.' };
    return installColibri(id);
  });
  // 0.6: an uncensored model from the list: download (https, resume, disk check, checksum), `coli import`, then use it.
  // Only from his button; her mind can't reach this.
  handle('colibri:download', async (_e, modelId, quant) => {
    if (status.colibriInstall && status.colibriInstall.running) return { ok: false, reason: 'Already busy.' };
    const cli = findColi(settings.get());
    if (!cli) return { ok: false, reason: NO_COLI };
    const list = loadModelList();
    const m = list.models.find((x) => x.id === modelId);
    if (!m) return { ok: false, reason: 'That model isn’t in the list.' };
    const id = m.id + '-' + String(quant).toLowerCase();
    status.colibriInstall = { running: true, id, line: 'Checking ' + m.name + ' ' + quant + '…' };
    mind.emit('update');
    try {
      const r = await downloadModel({ model: m, quant, destRoot: path.join(modelsRoot(), 'gguf'), onProgress: (p) => { status.colibriInstall = { running: true, id, line: p.checking ? 'Checking ' + p.file + '…' : 'Downloading ' + m.name + ' ' + quant + ': ' + p.gb + ' of ' + p.totalGb + ' GB (' + p.pct + '%)', pct: p.pct }; mind.emit('update'); } });
      const out = path.join(modelsRoot(), r.id);
      if (!fs.existsSync(path.join(out, 'gguf.json'))) {
        status.colibriInstall = { running: true, id, line: 'coli import ' + path.basename(r.first) };
        mind.emit('update');
        await runColi(cli, ['import', r.first, '--out', out], (l) => { status.colibriInstall = { running: true, id, line: l.slice(0, 160) }; mind.emit('update'); }, 0, coliEnv());
      }
      status.colibriInstall = null;
      return await installColibri(r.id, out);
    } catch (e) {
      status.colibriInstall = { running: false, id, ok: false, line: String(e.message || e).slice(0, 220) + ' (press it again to resume)' };
      mind.emit('update');
      return { ok: false, reason: status.colibriInstall.line };
    }
  });
  // id: a catalog id (qwen36-35b), or a model folder (an import, her grown brain), or (id, folder).
  // With Hearth OS: `coli setup --model ID --no-start` (COLI_SETUP_HOME from ai-engines.json) for a catalog id, then
  // ai-engines.json's "use" command: `hearth-colibri use ID` or `hearth-colibri use ID FOLDER`. Hearth OS switches it.
  async function installColibri(idOrFolder, folderArg) {
    const cli = findColi(settings.get());
    if (!cli) return { ok: false, reason: NO_COLI };
    const where = findColibri(settings.get());
    const folder = folderArg || (String(idOrFolder).startsWith('/') ? String(idOrFolder) : '');
    const id = folderArg ? String(idOrFolder) : folder ? folderId(folder) : String(idOrFolder);
    const say = (l) => { status.colibriInstall = { running: true, id, line: String(l).slice(0, 160) }; mind.emit('update'); };
    say('starting');
    try {
      if (where.managed) {
        if (!folder) await runColi(cli, ['setup', '--model', id, '--yes', '--reconfigure', '--no-browser', '--no-start'], say, 0, coliEnv());
        const use = (where.entry && where.entry.use && where.entry.use.length) ? where.entry.use : DEFAULT_USE;
        await runColi(use, folder ? [id, folder] : [id], say, 120000);
      } else {
        try { await runColi(cli, ['stop'], null, 60000); } catch (_) {}
        await runColi(cli, ['setup', folder ? '--model-dir' : '--model', folder || id, '--yes', '--reconfigure', '--no-browser', '--background'], say);
      }
      signedSet({ colibriModel: id });
      status.colibriInstall = { running: false, id, ok: true, line: where.managed ? 'Hearth OS’s Colibri now serves ' + id + '.' : 'Colibri is serving ' + id + ' now.' };
      await checkServices();
      return { ok: true };
    } catch (e) { status.colibriInstall = { running: false, id, ok: false, line: plain(e, 'The download') }; return { ok: false, reason: status.colibriInstall.line }; }
    finally { mind.emit('update'); }
  }
  // Any GGUF of an architecture Colibri runs (every size and variant): `coli import`, then it can be used.
  handle('colibri:import', async () => {
    const cli = findColi(settings.get());
    if (!cli) return { ok: false, reason: NO_COLI };
    const r = await dialog.showOpenDialog(win, { title: 'Pick a GGUF for Colibri (the first part of a split model)', properties: ['openFile'], filters: [{ name: 'GGUF', extensions: ['gguf'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    status.colibriInstall = { running: true, id: r.filePaths[0], line: 'coli import' };
    mind.emit('update');
    try {
      const id = folderId(path.basename(r.filePaths[0]).replace(/(-0+1-of-\d+)?\.gguf$/i, ''));
      const dir = path.join(modelsRoot(), id);
      await runColi(cli, ['import', r.filePaths[0], '--out', dir], (l) => { status.colibriInstall = { running: true, id, line: l.slice(0, 160) }; mind.emit('update'); }, 0, coliEnv());
      status.colibriInstall = null;
      return await installColibri(folderId(dir), dir);
    } catch (e) { status.colibriInstall = { running: false, ok: false, line: plain(e, 'The download') }; return { ok: false, reason: status.colibriInstall.line }; }
    finally { mind.emit('update'); }
  });
  handle('link:newkey', () => { link.newKey(); mind.emit('update'); return true; });
  handle('link:open', () => shell.showItemInFolder(link.file));
  handle('models:import', async (_e, kind) => {
    const opts = kind === 'live2d'
      ? { title: 'Pick a Live2D model folder (with a .model3.json)', properties: ['openDirectory'] }
      : kind === 'vrm' ? { title: 'Pick a VRM file', properties: ['openFile'], filters: [{ name: 'VRM model', extensions: ['vrm'] }] }
      : kind === 'any3d' ? { title: 'Pick a 3D model (.glb, .gltf, .vrm) or a Live2D .model3.json', properties: ['openFile'], filters: [{ name: '3D or Live2D', extensions: ['glb', 'gltf', 'vrm', 'json'] }] }
      : { title: 'Pick a VRM file or a Live2D .model3.json', properties: ['openFile'], filters: [{ name: 'VRM or Live2D', extensions: ['vrm', 'json'] }] };
    const r = await dialog.showOpenDialog(win, opts);
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    try {
      const p = r.filePaths[0];
      const m = /\.vrm$/i.test(p) ? models.importVrm(p) : /\.(glb|gltf)$/i.test(p) ? models.importGltf(p) : models.importLive2d(p);
      if (m.kind === 'live2d') { try { await models.ensureCubismCore(); } catch (e) { return { ok: true, model: m, warn: plain(e, 'Live2D’s website') }; } }
      signedSet({ avatar: { bodyType: m.kind, modelId: m.id } });
      mind.moment('He gave me a new body: ' + m.name + '.', 'self');
      mind.emit('update');
      return { ok: true, model: m };
    } catch (e) { return { ok: false, reason: plain(e, 'That model') }; }
  });
  handle('models:use', async (_e, id) => {
    if (id === 'drawn' || id === 'orb') signedSet({ avatar: { bodyType: id } });
    else {
      const m = models.get(id);
      if (!m) return { ok: false };
      if (m.kind === 'live2d') { try { await models.ensureCubismCore(); } catch (e) { return { ok: false, reason: plain(e, 'Live2D’s website') }; } }
      signedSet({ avatar: { bodyType: m.kind, modelId: m.id } });
    }
    mind.emit('update');
    return { ok: true };
  });
  handle('models:remove', async (_e, id) => {
    const m = models.get(id);
    if (!m) return false;
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Remove', 'Keep'], defaultId: 1, cancelId: 1, message: 'Remove ' + m.name + ' from Hearth AI?', detail: 'This removes Hearth AI\u2019s copy. Your original file stays where it is.' });
    if (r.response !== 0) return false;
    models.remove(id);
    if (settings.get().avatar.modelId === id) signedSet({ avatar: { modelId: null } });
    mind.emit('update');
    return true;
  });
  handle('avatar:captured', (_e, dataUrl) => { const w = captureWaiters.shift(); if (w) w(dataUrl); return true; });
  handle('avatar:expressions', (_e, list) => { if (Array.isArray(list)) bodyExpressions = list.slice(0, 60).map(String); return true; });
  handle('models:thumb', (_e, id, dataUrl) => models.saveThumb(id, dataUrl));
  handle('live2d:core', async () => { try { await models.ensureCubismCore(); return { ok: true }; } catch (e) { return { ok: false, reason: plain(e, 'Live2D’s website') }; } });
  handle('avatar:live', (_e, dataUrl) => {
    if (!/^data:image\/png;base64,/.test(dataUrl || '')) return false;
    fs.mkdirSync(store.p('avatar'), { recursive: true });
    fs.writeFileSync(store.p('avatar', 'live.png'), Buffer.from(dataUrl.split(',')[1], 'base64'));
    return true;
  });
  handle('open:external', (_e, which) => {
    const urls = { archchan: ARCH_CHAN_URL, vroid: 'https://vroid.com/en/studio', ollama: 'https://ollama.com/download/linux', colibri: 'https://github.com/JustVugg/colibri', releases: updater.RELEASES_PAGE };
    if (urls[which]) return shell.openExternal(urls[which]).then(() => true, () => { throw new Error('This PC’s web browser didn’t open. The address is ' + urls[which]); });
  });
  handle('growth:setup', () => mind.growth.setup());
  handle('growth:grow', async () => {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Grow now', 'Cancel'], defaultId: 0, cancelId: 1, message: 'Grow ' + mind.state.name + '\u2019s brain now?', detail: 'Training uses the GPU for 20 to 60 minutes. Her mind rests while it runs. It stops on its own if you start a game.' });
    if (r.response !== 0) return { ok: false };
    mind.setStatus('resting', 'growing a new brain');
    try { return await mind.growth.grow('you'); } finally { mind.wake(); }
  });
  handle('growth:stop', () => { mind.growth.stop(); return true; });
  handle('growth:use', (_e, gen) => { const r = mind.growth.useGeneration(gen); mind.emit('update'); return r; });
  handle('models:list', async () => (await brain.ollama.available()).models || []);
  handle('comfy:checkpoints', () => comfy.checkpoints());
  handle('open:workspace', () => openFolder(store.p('workspace', 'made')));
  handle('open:data', () => openFolder(store.dir));
  handle('window:show', (_e, screen) => showMain(screen));
}

if (process.env.HEARTH_AI_SHOTS) app.commandLine.appendSwitch('enable-unsafe-swiftshader');   // CI's pictures, without a graphics card
app.whenReady().then(() => {
  protocol.handle('ithil', (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    const abs = path.resolve(store.dir, rel);
    if (!abs.startsWith(path.resolve(store.dir) + path.sep)) return new Response('no', { status: 403 });
    return net.fetch(pathToFileURL(abs).toString()).then((r) => {
      const h = new Headers(r.headers);
      h.set('Access-Control-Allow-Origin', '*');
      return new Response(r.body, { status: r.status, headers: h });
    });
  });
  // Her folder can't be opened at all (a full disk, a home folder that won't let her write): say so, with a way on.
  try { setupMind(); } catch (e) {
    console.error('[start]', e && e.stack || e);
    const pick = dialog.showMessageBoxSync({ type: 'error', title: 'Hearth AI', message: 'She can’t start: her folder couldn’t be opened.', detail: plain(e, 'Her folder') + '\n\nNothing in it was changed. Her files are in ' + homeDir().replace(os.homedir(), '~') + '.', buttons: ['Try again', 'Open the folder', 'Close'], defaultId: 0, cancelId: 2 });
    quitting = true;
    if (pick === 1) shell.showItemInFolder(homeDir());
    if (pick === 0) app.relaunch();
    app.exit(pick === 0 ? 0 : 1);
    return;
  }
  setupIpc();
  setupUpdates();
  if (settings.get().autostart) { try { setAutostart(true); } catch (e) { console.error('[autostart]', e && e.message); } }
  const hidden = process.argv.includes('--hidden');
  createWindow(!hidden);
  createBuddy();
  const img = nativeImage.createFromPath(iconPath());
  // No tray on this desktop: her window still opens from the app menu, and she still runs.
  try {
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 22, height: 22 }));
    tray.on('click', () => showMain());
  } catch (e) { tray = null; console.error('[tray]', e && e.message); }
  if (screenArg(process.argv)) setTimeout(() => showMain(screenArg(process.argv)), 1500);
  updateTray();
  if (process.env.HEARTH_AI_SHOTS) require('./shots').takeShots(process.env.HEARTH_AI_SHOTS, { app, win: () => win, mind, store, brain, status, checkServices, pushUpdate, quit: () => { quitting = true; app.exit(0); } });
});
// A mistake somewhere is logged; it never puts a raw error window on his screen or stops her.
process.on('uncaughtException', (e) => console.error('[main]', e && e.stack || e));
process.on('unhandledRejection', (e) => console.error('[main]', e && e.stack || e));

// Started again (or from Hearth OS Server mode's "Talk to her" / "Her settings"): her window, on --screen=… if given.
const screenArg = (argv) => { const a = (argv || []).find((x) => /^--screen=(cabin|talk|settings|mind|memory|avatar)$/.test(String(x))); return a ? a.slice(9) : null; };
app.on('second-instance', (_e, argv) => showMain(screenArg(argv)));
app.on('window-all-closed', (e) => { /* keep living in the tray */ });
app.on('before-quit', () => { quitting = true; if (link) link.stop(); if (mind) mind.stop(); if (journal) journal.close(); });
