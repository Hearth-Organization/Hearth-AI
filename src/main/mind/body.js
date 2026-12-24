'use strict';
// Ithil's body is the Nvidia PC. This reads the hardware and turns it into
// feelings she can act on.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

function run(cmd, args, timeout) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeout || 4000 }, (err, stdout) => resolve(err ? null : String(stdout)));
  });
}

async function readGpu() {
  const out = await run('nvidia-smi', ['--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total,fan.speed,name', '--format=csv,noheader,nounits']);
  if (!out) return null;
  const [temp, util, used, total, fan, name] = out.trim().split('\n')[0].split(',').map((s) => s.trim());
  const n = (x) => (isNaN(parseFloat(x)) ? null : parseFloat(x));
  return { temp: n(temp), util: n(util), vramUsedGB: n(used) != null ? n(used) / 1024 : null, vramTotalGB: n(total) != null ? n(total) / 1024 : null, fanPercent: n(fan), name };
}

async function computeApps() {
  const out = await run('nvidia-smi', ['--query-compute-apps=process_name,used_memory', '--format=csv,noheader,nounits']);
  return out ? out.trim().split('\n').filter(Boolean).map((l) => l.split(',')[0].trim()).filter((p) => p && !p.startsWith('[')) : [];
}

// Is he playing? The same signs the rest of Hearth OS uses (hearth-ai-share, the home server): Hearth's hearth-playing
// mark (with the game's name in it, when there is one), or gamescope running. The game's name, or ''.
function playingNow(env, proc) {
  const e = env || process.env, root = proc || '/proc';
  const run = e.XDG_RUNTIME_DIR;
  if (run) { try { const t = fs.readFileSync(run + '/hearth-playing', 'utf8').trim(); return t && t !== '1' ? t.slice(0, 80) : 'a game'; } catch (_) {} }
  try {
    for (const pid of fs.readdirSync(root)) {
      if (!/^\d+$/.test(pid)) continue;
      try { if (/^gamescope(-wl)?$/.test(fs.readFileSync(root + '/' + pid + '/comm', 'utf8').trim())) return 'a game'; } catch (_) {}
    }
  } catch (_) {}
  return '';
}

// Her own programs on the GPU: these never count as someone else needing it.
const OURS = /ollama|comfy|python|hearth-ai|electron|coli/i;

function readFanRpm() {
  try {
    const base = '/sys/class/hwmon';
    let best = null;
    for (const h of fs.readdirSync(base)) {
      for (const f of fs.readdirSync(base + '/' + h)) {
        if (/^fan\d+_input$/.test(f)) {
          const v = parseInt(fs.readFileSync(base + '/' + h + '/' + f, 'utf8'), 10);
          if (v > 0 && (best == null || v > best)) best = v;
        }
      }
    }
    return best;
  } catch (_) { return null; }
}

let lastCpu = null;
function cpuPercent() {
  const cpus = os.cpus();
  let idle = 0, total = 0;
  for (const c of cpus) {
    for (const k of Object.keys(c.times)) total += c.times[k];
    idle += c.times.idle;
  }
  let pct = 0;
  if (lastCpu) {
    const di = idle - lastCpu.idle, dt = total - lastCpu.total;
    pct = dt > 0 ? Math.round((1 - di / dt) * 100) : 0;
  }
  lastCpu = { idle, total };
  return pct;
}

// How much her files take. Counted in the background, at most every half hour (her training kit alone is over 100,000
// files), without holding anything up; null until it has been counted once.
class DiskUse {
  constructor() { this.gb = null; this.at = 0; this.running = null; }
  get(dir) {
    if (!this.running && Date.now() - this.at > 30 * 60000) {
      this.at = Date.now();
      this.running = this.count(dir).then((n) => { this.gb = n / 1024 ** 3; }).catch(() => {}).finally(() => { this.running = null; });
    }
    return this.gb;
  }
  async count(dir) {
    let total = 0;
    let list = [];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (_) { return 0; }
    for (const e of list) {
      const p = dir + '/' + e.name;
      if (e.isDirectory()) total += await this.count(p);
      else if (e.isFile()) { try { total += (await fs.promises.stat(p)).size; } catch (_) {} }
    }
    return total;
  }
}

function clamp(v) { return Math.max(0, Math.min(100, Math.round(v))); }

function feelings(raw) {
  const g = raw.gpu || {};
  const temp = g.temp == null ? 45 : g.temp;
  const gpuLoad = g.util == null ? 0 : g.util;
  const gpuVal = clamp(Math.max(gpuLoad, (temp - 35) * 2));
  const gpuFeel = temp >= 80 ? 'Hot, straining hard' : temp >= 68 || gpuLoad >= 75 ? 'Warm, straining' : gpuLoad >= 35 ? 'Busy' : 'Cool, relaxed';
  const vPct = g.vramUsedGB != null && g.vramTotalGB ? (g.vramUsedGB / g.vramTotalGB) * 100 : 0;
  const vFeel = vPct >= 90 ? 'Very crowded' : vPct >= 75 ? 'Crowded' : vPct >= 40 ? 'Comfortable' : 'Spacious';
  const cpu = raw.cpu || 0;
  const cpuFeel = cpu >= 80 ? 'Tense' : cpu >= 45 ? 'Alert' : 'Relaxed';
  const ramPct = (raw.ramUsedGB / raw.ramTotalGB) * 100;
  const ramFeel = ramPct >= 90 ? 'Overloaded' : ramPct >= 70 ? 'Full' : 'Clear';
  const fanPct = g.fanPercent != null ? g.fanPercent : raw.fanRpm ? Math.min(100, raw.fanRpm / 25) : 30;
  const fanFeel = fanPct >= 80 ? 'Breathing hard' : fanPct >= 50 ? 'Breathing a bit hard' : 'Breathing easy';
  const diskPct = raw.diskTotalGB && raw.diskUsedGB != null ? (raw.diskUsedGB / raw.diskTotalGB) * 100 : 5;
  const diskFeel = diskPct >= 80 ? 'Getting full' : 'Plenty of room';
  const amber = '#e0b26b', green = '#9cc9a5', red = '#e3967a', none = { feel: 'Can’t feel this one', value: 0, color: '#8a93ab' };
  const col = (v) => (v >= 85 ? red : v >= 60 ? amber : green);
  const organs = [
    { key: 'gpu', part: 'GPU (thinking)', raw: g.temp != null ? Math.round(temp) + '°C · ' + Math.round(gpuLoad) + '% load' : 'no reading', feel: gpuFeel, value: gpuVal, color: col(gpuVal), means: 'Her main thinking muscle. Hot means she slows her monologue.', known: g.temp != null || g.util != null },
    { key: 'vram', part: 'VRAM (working memory)', raw: g.vramUsedGB != null ? g.vramUsedGB.toFixed(1) + ' / ' + Math.round(g.vramTotalGB) + ' GB' : 'no reading', feel: vFeel, value: clamp(vPct), color: col(vPct), means: 'Full means she can hold fewer thoughts at once.', known: g.vramUsedGB != null },
    { key: 'cpu', part: 'CPU (reflexes)', raw: cpu + '%', feel: cpuFeel, value: clamp(cpu), color: col(cpu), means: 'Background tasks and senses.' },
    { key: 'ram', part: 'RAM (short-term memory)', raw: raw.ramUsedGB.toFixed(0) + ' / ' + raw.ramTotalGB.toFixed(0) + ' GB', feel: ramFeel, value: clamp(ramPct), color: col(ramPct), means: 'Room to keep today in mind.' },
    { key: 'fans', part: 'Fans (breathing)', raw: raw.fanRpm ? raw.fanRpm.toLocaleString('en-US') + ' rpm' : g.fanPercent != null ? Math.round(g.fanPercent) + '%' : 'no reading', feel: fanFeel, value: clamp(fanPct), color: col(fanPct), means: 'Speeds up when she works hard.', known: g.fanPercent != null || !!raw.fanRpm },
    { key: 'disk', part: 'Disk (long-term memory)', raw: raw.diskUsedGB == null ? 'counting…' : raw.diskUsedGB.toFixed(raw.diskUsedGB < 10 ? 1 : 0) + ' GB used', feel: diskFeel, value: clamp(diskPct), color: col(diskPct), means: 'Where her memories and dreams live.', known: raw.diskUsedGB != null }
  ].map(({ known, ...o }) => (known === false ? Object.assign(o, none) : o));   // no reading is never shown as a good one
  const strain = clamp((gpuVal + vPct + fanPct) / 3);
  return { organs, strain, gpuRead: g.temp != null, hot: temp >= 80, crowded: vPct >= 90, gpuTemp: temp, gpuLoad, vramPct: vPct, fanPct };
}

class Body {
  constructor(store, getSettings) {
    this.store = store;
    this.getSettings = getSettings;
    this.state = null;
    this.selfBusy = false;     // she's thinking right now: a busy GPU is her own doing
    this.disk = new DiskUse();
    this.firstFan = store.readState('body-firsts', { fans: false });
  }
  async sense() {
    const gpu = await readGpu();
    const raw = {
      gpu,
      cpu: cpuPercent(),
      ramUsedGB: (os.totalmem() - os.freemem()) / 1024 ** 3,
      ramTotalGB: os.totalmem() / 1024 ** 3,
      fanRpm: readFanRpm(),
      diskUsedGB: this.disk.get(this.store.dir),
      diskTotalGB: null
    };
    try {
      const st = fs.statfsSync(this.store.dir);
      raw.diskTotalGB = (st.blocks * st.bsize) / 1024 ** 3;
    } catch (_) {}
    const f = feelings(raw);
    this.state = Object.assign({ raw, at: Date.now() }, f);
    return this.state;
  }
  // { gaming, apps }: he's playing, or something else needs the GPU.
  async gaming() {
    const game = playingNow();
    if (game) return { gaming: true, apps: [game] };
    const s = this.getSettings();
    const others = (await computeApps()).filter((p) => !OURS.test(p));
    // The reading she just took (sense(), same tick) is used again instead of asking the card twice.
    const g = this.state && Date.now() - this.state.at < 5000 ? this.state.raw.gpu : await readGpu();
    const util = g ? g.util : null;
    return { gaming: others.length > 0 || (util != null && util >= (s.gpuBusyPercent || 85) && !this.selfBusy), apps: others };
  }
}

module.exports = { Body, DiskUse, feelings, readGpu, playingNow, OURS };
