'use strict';
/* Her cabin: the app's first page, and Settings › Her cabin (the approved boards: docs/mockups/ithil-cabin).
   What she's doing comes from her mind (src/main/core/day.js); the room itself is src/stage/room.js. Nothing on this page
   is made up: a part that isn't built yet says so. */
window.NxCabin = (() => {
  const H = window.hearth;
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const st = { room: null, mode: '', follow: false, starting: false, failed: '', can: null, hold: null };
  const cab = (s) => s.settings.cabin || {};
  const now = (s) => (s.cabin && s.cabin.now) || {};
  const talking = (s) => now(s).key === 'talk' && !/^Talking with (?!you$)/.test(now(s).title || '');
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // ---------- pieces ----------
  const seg = (name, key, opts, on) => '<span class="seg" role="group" aria-label="' + name + '">' + opts.map(([v, l]) => '<button type="button" data-cab="set" data-k="' + key + '" data-v="' + v + '" aria-pressed="' + (String(on) === String(v)) + '">' + l + '</button>').join('') + '</span>';
  const LOOKS = [['ember', 'Ember'], ['moon', 'Moon']], STYLES = [['real', 'Realistic'], ['anime', 'Anime']];
  // His talk with her now: everything said without a break of ten minutes.
  function talkNow(s) { const out = []; let t = s.now; for (const m of s.talk.chat.slice().reverse()) { if (t - m.at > 10 * 60000) break; t = m.at; if (m.role === 'you' || m.role === 'ithil') out.unshift(m); } return out; }

  // ---------- the page ----------
  const shell = (s) => `<section class="screen cabin" id="cabin" aria-label="Her cabin">
  <h2 class="sr">Her cabin</h2>
  <div class="cb-row">
    <div class="cb-view" id="cb-view">
      <div class="cb-3d" id="cb-3d" role="img" aria-label="${e(s.name)}’s cabin"></div>
      <div class="cb-top"><div class="cb-ov cb-now" data-part="now" role="status"></div><span class="sp"></span><div class="cb-ov cb-sw" data-part="switches"></div></div>
      <div class="cb-bub" id="cb-bub" hidden></div>
      <div class="cb-low"><div class="cb-cap" data-part="caption" aria-live="polite"></div>
        <div class="cb-bot"><div class="cb-ov cb-note" data-part="standin"></div><span class="sp"></span><div class="cb-ov cb-ctl" data-part="controls"></div></div></div>
    </div>
    <aside class="card cb-talk" data-part="talk" aria-label="Talking now"></aside>
  </div>
  <div class="cb-day" data-part="day" role="list" aria-label="Her day"></div>
  <form class="cb-say" data-form="cabin">
    <label for="cabin-input" class="sr">Say something to ${e(s.name)}</label>
    <input id="cabin-input" autocomplete="off" placeholder="Say something to ${e(s.name)}…">
    <button type="button" class="btn" id="mic-btn" data-cab="hold"><span aria-hidden="true">🎙️</span> <span id="cb-mic">Hold to talk</span></button>
    <button type="submit" class="btn p">Send</button>
  </form>
</section>`;
  const parts = {
    now: (s) => { const n = now(s); return '<b>' + e(n.title || 'Waking up') + '</b><span>' + (n.since && n.key !== 'greet' && n.key !== 'talk' ? 'Since ' + clock(n.since) + ' · ' + e(n.why) : e(cap(n.why || ''))) + '</span>'; },
    switches: (s) => '<span class="cb-lab">Her look</span>' + seg('Her look', 'cabin.look', LOOKS, cab(s).look) + '<span class="cb-lab">Style</span>' + seg('Style', 'cabin.style', STYLES, cab(s).style),
    standin: (s) => { const b = body(s); return '<span title="' + e(b.kind === 'mesh' ? b.name + ' stands in for her. ' : b.kind === 'picture' ? 'Her picture stands in for her. ' : 'This is the body she has today. ') + 'Her look (' + (cab(s).look === 'moon' ? 'Moon' : 'Ember') + ') colors her light for now. Her new body will wear it.">' + 'Stand-in: her new body is still to come</span>'; },
    controls: () => '<button type="button" data-cab="follow" aria-pressed="' + st.follow + '"' + ((st.can && st.can !== 'yes') || st.failed ? ' disabled title="This is a still picture, so there’s nothing to follow"' : '') + '>Follow her</button><i aria-hidden="true">·</i><button type="button" data-cab="full">' + (document.fullscreenElement ? 'Leave full screen' : 'Full screen') + '</button>',
    caption: (s) => { if (!talking(s)) return ''; if (ui.waitingReply) return '<span>…</span>'; const m = talkNow(s).reverse().find((x) => x.role === 'ithil'); return m && !m.error ? '<span>“' + e(m.text) + '”</span>' : ''; },
    talk: (s) => !talking(s) ? '' : '<h3>Talking now</h3><div class="cb-msgs">' + talkNow(s).map((m) => '<div class="cb-m ' + (m.role === 'you' ? 'me' : 'her') + (m.error ? ' err' : '') + '">' + e(m.text) + (m.error ? '<div><button type="button" class="btn" data-act="retrytalk" data-id="' + e(m.id) + '"' + (ui.waitingReply ? ' disabled title="She’s answering"' : '') + '>Try again</button></div>' : '') + '</div>').join('') + (ui.waitingReply ? '<div class="cb-m her" aria-label="She’s thinking">…</div>' : '') +
      '</div><span class="cb-foot">Everything you say here is also on the Talk page. When you’re done, she goes back to what she was doing.</span>',
    day: (s) => { let ap = ''; return ((s.cabin && s.cabin.strip) || []).map((x) => { const t = clock(x.at), p = t.slice(-2), show = p === ap ? t.slice(0, -3) : t; ap = p; return '<div role="listitem" class="' + x.state + '"' + (x.state === 'now' ? ' aria-current="time"' : '') + (x.note ? ' title="' + e(x.note) + '"' : '') + '><b>' + show + '</b>' + e(x.label) + '</div>'; }).join(''); },
  };

  // ---------- Settings › Her cabin ----------
  const row = (t, sub, c, off) => '<div class="cs-r' + (off ? ' off' : '') + '"><div class="l"><b>' + t + '</b><span>' + sub + '</span></div>' + c + '</div>';
  const sw = (name, key, on, why) => '<button type="button" class="sw" role="switch" aria-label="' + name + '" aria-checked="' + !!on + '"' + (why ? ' disabled title="' + e(why) + '"' : ' data-cab="flip" data-k="' + key + '"') + '></button>';
  const drop = (name, key, opts, on) => '<select class="cs-d" aria-label="' + name + '" data-cabsel="' + key + '">' + opts.map(([v, l]) => '<option value="' + e(v) + '"' + (String(v) === String(on) ? ' selected' : '') + '>' + e(l) + '</option>').join('') + '</select>';
  const hm = (v) => { const [h, m] = String(v).split(':'); return clock(new Date(2026, 0, 1, +h, +m)); };
  const span = (v) => { const [a, b] = v.split('|'); return b ? hm(a) + ' – ' + hm(b) : hm(a) + ', until she’s done'; };
  function sleeps(s) { const cur = (s.settings.sleepTime || '06:10') + '|' + (cab(s).wakeTime || ''); const l = ['23:00|07:00', '22:00|06:00', '00:00|08:00', '07:00|15:00', '06:10|']; if (!l.includes(cur)) l.unshift(cur); return [l.map((v) => [v, span(v)]), cur]; }
  const setShell = () => `<section class="screen cabset" id="cabinset">
  <div class="cs-h"><h2 class="t"><button type="button" class="cs-back" data-act="go" data-to="settings">Settings</button> › Her cabin</h2><span class="dim">Only you change these. Ithil can’t.</span></div>
  <div class="cs-g"><div data-part="left"></div><div data-part="right"></div></div></section>`;
  const NOT = 'Not built yet';
  const setParts = {
    left: (s) => { const c = cab(s), [so, sv] = sleeps(s), nf = s.settings.messagesFirstPerDay == null ? 3 : s.settings.messagesFirstPerDay;
      return '<div class="card"><h3>How she looks</h3>' + row('Her look', 'Colors her light until her new body is built', seg('Her look', 'cabin.look', LOOKS, c.look)) + row('Style', 'Like real life, or like an anime show', seg('Style', 'cabin.style', STYLES, c.style)) +
        row('Outside her window', 'The light she sees over the lake', drop('Outside her window', 'cabin.outside', [['real', 'My real time'], ['morning', 'Always morning'], ['day', 'Always day'], ['evening', 'Always sunset'], ['night', 'Always night']], c.outside)) + '</div>' +
        '<div class="card"><h3>Her day</h3>' + row('She sleeps', 'She trains and dreams then, and stays quiet', drop('She sleeps', 'sleep', so, sv)) + row('Let her choose what to do', 'Off: she follows the daily plan', sw('Let her choose what to do', 'cabin.choose', c.choose)) +
        row('Come over when I talk', 'Off: she answers from where she is', sw('Come over when I talk', 'cabin.comeOver', c.comeOver)) + row('Speak first', 'Counts toward her daily limit', drop('Speak first', 'messagesFirstPerDay', [0, 1, 2, 3, 4, 5].map((n) => [n, n ? n === 1 ? 'Once a day' : 'Up to ' + n + ' a day' : 'Never']), nf)) +
        row('Cabin sounds', 'Crackling fire, pages, cooking', sw('Cabin sounds', 'cabin.sounds', c.sounds)) + '</div>' +
        '<div class="card"><h3>Smoothness</h3>' + row('Drawing speed', 'She slows down by herself when nothing moves', seg('Drawing speed', 'cabin.fps', [[15, '15'], [30, '30'], [60, '60']], c.fps)) + row('Reduce motion', 'No camera moves or walking', drop('Reduce motion', 'cabin.motion', [['hearth', 'Same as Hearth'], ['less', 'Always on']], c.motion)) + '</div>'; },
    right: (s) => { const c = cab(s), cam = 'Not built yet: the app has nothing that can open a camera';
      return '<div class="card cs-cam"><h3>Camera</h3>' + row('Let her see through the camera', 'Not built yet, so off. No camera is opened or looked for.', sw('Let her see through the camera', '', false, cam)) +
        '<div class="cs-r"><div class="l"><span>If you ever turn it on: you pick which camera, a red dot shows on every picture of her, pictures stay on this PC and are never saved, and it turns off when a game starts.</span></div></div>' +
        row('Which camera', 'Turn the switch on first', '<select class="cs-d" aria-label="Which camera" disabled title="' + cam + '"><option>None</option></select>', true) + '</div>' +
        '<div class="card"><h3>Where she shows</h3>' + row('Her cabin is the first page', 'What you see when Ithil opens', sw('Her cabin is the first page', 'cabin.firstPage', c.firstPage)) +
        row('Small window on the desktop', NOT + '. Her desktop buddy is in Avatar › Show in', sw('Small window on the desktop', '', false, NOT), true) + row('Cooler screen', NOT + '. The Cooler Screen app already shows her words', sw('Cooler screen', '', false, NOT), true) + '</div>' +
        '<div class="card"><h3>While you play</h3>' + row('Stop drawing her cabin', 'Frees the graphics card for your game', sw('Stop drawing her cabin', 'cabin.stopWhenPlaying', c.stopWhenPlaying)) + row('Hide the small window', NOT + '. Her desktop buddy already hides while you play', sw('Hide the small window', '', false, NOT), true) +
        row('Rest her brain too', 'She’s back when your game is done', sw('Rest her brain too', 'unloadWhenGaming', s.settings.unloadWhenGaming !== false)) + '</div>'; },
  };

  // ---------- the body she has today ----------
  function body(s) {
    const a = s.avatar.settings, cur = s.models && s.models.current;
    const built = (id) => { const v = NxAvatars.AV[NxAvatars.index(id)]; return { kind: 'mesh', id: v.id, name: v.name, mesh: v.mesh, build: v.build }; };
    if (a.bodyType === 'vrm' && cur) return { kind: 'model', id: cur.id, url: cur.url, instead: built('orb') };
    if (a.bodyType === 'live2d' && cur) { const m = (s.models.list || []).find((x) => x.id === cur.id); if (m && m.thumb) return { kind: 'picture', id: cur.id, url: m.thumb }; }
    if (a.bodyType === 'drawn' && s.avatar.portrait) return { kind: 'picture', id: 'drawn', url: s.avatar.portrait };
    return built(a.bodyType === 'builtin' ? a.builtin : 'orb');
  }

  // ---------- the room: drawn, a still picture, or let go while he plays ----------
  const reduce = () => NxPace.still() || (ui.snap && cab(ui.snap).motion === 'less');
  const want = (s) => { const n = now(s), t = talking(s); return { style: cab(s).style, look: cab(s).look, sky: (s.cabin && s.cabin.sky) || { from: 'day', to: 'day', mix: 0 }, spot: n.spot || 'read', asleep: n.key === 'sleep', follow: st.follow, close: t && n.spot === 'talk', needs: s.nx && s.nx.needs, wave: n.key === 'greet', speaking: !!ui.speaking, mood: s.avatar.expression }; };
  function close() { if (st.room) { st.room.dispose(); st.room = null; } }
  function panel(mode, html) { const el = document.getElementById('cb-3d'); if (!el || (el._mode === mode && !el.querySelector('canvas'))) return; el._mode = mode; el.innerHTML = html; }
  function still(s, why) {
    const f = document.querySelector('[data-cab="follow"]'); if (f && !f.disabled) { f.disabled = true; f.title = 'This is a still picture, so there’s nothing to follow'; }
    const k = (s.cabin && s.cabin.sky) || { from: 'day', to: 'day', mix: 0 }, pic = 'cabin/still-' + (k.mix > 0.5 ? k.to : k.from) + '-' + (cab(s).style === 'anime' ? 'anime' : 'real') + '.webp';
    panel('still ' + pic + why, '<img alt="" src="' + pic + '"><div class="cb-why cb-ov">' + e(why) + '</div>');
  }
  async function sync(s) {
    if (ui.screen !== 'cabin') { close(); sound(s, false); return; }
    const el = document.getElementById('cb-3d'), page = document.getElementById('cabin'); if (!el) return;
    if (st.room && !el.contains(st.room.cv)) close();
    page.classList.toggle('talking', talking(s)); page.classList.toggle('playing', NxPace.playing() && cab(s).stopWhenPlaying !== false);
    const msgs = page.querySelector('.cb-msgs'); if (msgs && msgs !== st.msgs) { st.msgs = msgs; msgs.scrollTop = msgs.scrollHeight; }   // the newest words are in view
    const day = page.querySelector('.cb-day'), nowTile = day && day.querySelector('.now'); if (nowTile && nowTile !== st.tile) { st.tile = nowTile; day.scrollLeft = nowTile.offsetLeft - day.offsetLeft - (day.clientWidth - nowTile.offsetWidth) / 2; }
    sound(s, NxPace.seen() && !NxPace.playing());
    if (NxPace.playing() && cab(s).stopWhenPlaying !== false) { close(); panel('playing', '<div class="cb-rest"><b>Resting until you’re done</b><span>Her cabin isn’t being drawn, so your game has the whole graphics card.</span></div>'); bubble(s); return; }
    if (!st.can) { st.can = window.AvatarStage && AvatarStage.can3d ? AvatarStage.can3d() : 'none'; if (st.can === 'software' && s.cabin3d === 'force') st.can = 'yes'; }
    if (st.can !== 'yes' || st.failed) { still(s, st.failed || 'This PC can’t draw 3D right now, so this is a still picture of her room'); bubble(s); return; }
    if (!st.room && !st.starting && NxPace.seen()) {
      st.starting = true;
      try {
        const raw = await H.cabinRoom(), buf = raw.buffer.byteLength === raw.byteLength ? raw.buffer : raw.slice().buffer;
        const at = document.getElementById('cb-3d'); if (!at || ui.screen !== 'cabin') return;
        at.innerHTML = ''; at._mode = 'room';
        st.room = AvatarStage.createRoom(at, { room: buf, loop: NxPace.loop, reduce, fps: () => (ui.snap && Number(cab(ui.snap).fps)) || 30, onFrame: () => place(), onLost: () => { st.room = null; st.lost = (st.lost || 0) + 1; if (st.lost > 2) st.failed = 'The graphics card stopped drawing her room, so this is a still picture'; setTimeout(() => ui.snap && sync(ui.snap), 1500); } });
      } catch (x) { console.warn('cabin', x && x.message); st.failed = 'Her room couldn’t be drawn in 3D, so this is a still picture'; } finally { st.starting = false; }
      s = ui.snap || s; if (!st.room) { if (ui.screen === 'cabin') sync(s); return; }
    }
    if (st.room) { st.room.setBody(body(s)); st.room.set(want(s)); }
    bubble(s);
  }
  // Her own words, near her: only something she really said to him in the last minutes.
  function bubble(s) {
    const b = document.getElementById('cb-bub'); if (!b) return;
    const m = talking(s) ? null : s.talk.chat.slice().reverse().find((x) => x.role === 'ithil' && !x.error);
    const show = !!m && s.now - m.at < 15 * 60000 && s.now >= m.at && !!st.room && !(s.talk.chat[s.talk.chat.length - 1] || {}).from;
    b.hidden = !show; if (show && b.textContent !== m.text) b.textContent = m.text.length > 160 ? m.text.slice(0, 159) + '…' : m.text;
    place();
  }
  function place() {
    const b = document.getElementById('cb-bub'); if (!b || b.hidden || !st.room) return;
    const h = st.room.head2d(), W = st.room.w, HH = st.room.h; if (!h) { b.style.visibility = 'hidden'; return; }
    const w = b.offsetWidth, bh = b.offsetHeight, side = h[1] - bh - 16 < 76;   // no room over her: beside her
    const x = side ? (h[0] + 40 + w < W - 12 ? h[0] + 40 : Math.max(12, h[0] - 40 - w)) : Math.max(12, Math.min(W - w - 12, h[0] - 40)), y = Math.max(76, Math.min(HH - bh - 60, side ? h[1] - bh / 2 + 10 : h[1] - bh - 16)), t = Math.round(x) + 'px,' + Math.round(y) + 'px';
    b.classList.toggle('beside', side);
    if (b._at !== t) { b._at = t; b.style.transform = 'translate(' + t + ')'; b.style.setProperty('--t', Math.max(12, Math.min(w - 34, h[0] - x - 10)) + 'px'); } b.style.visibility = '';
  }

  // ---------- sounds, made here (no recordings): a crackling fire, a simmering pot, a page now and then ----------
  const rnd = (n) => { let x = n; return () => { x = (x * 16807) % 2147483647; return x / 2147483647 * 2 - 1; }; };
  function noise(kind, rate) {
    const n = Math.round(rate * (kind === 'page' ? 0.5 : 7)), d = new Float32Array(n), r = rnd(kind.length * 977 + 5); let a = 0, b = 0;
    if (kind === 'page') { for (let i = 0; i < n; i++) { const t = i / n; a += (r() - a) * (0.25 + 0.5 * t); d[i] = a * Math.sin(Math.PI * t) ** 2 * 0.22; } return d; }
    for (let i = 0; i < n; i++) { a += (r() - a) * 0.02; b += (r() - b) * 0.15; d[i] = kind === 'fire' ? a * 0.55 + b * 0.02 : b * 0.05; }
    for (let k = 0; k < (kind === 'fire' ? 60 : 110); k++) { const at = Math.floor((r() + 1) / 2 * (n - rate * 0.06)), len = rate * (kind === 'fire' ? 0.004 + 0.012 * Math.abs(r()) : 0.02), v = kind === 'fire' ? 0.08 + 0.35 * Math.abs(r()) ** 3 : 0.03, f = 300 + 250 * Math.abs(r()); for (let i = 0; i < len * 4; i++) d[at + i] += (kind === 'fire' ? r() : Math.sin(2 * Math.PI * f * i / rate * (1 + i / len / 8))) * v * Math.exp(-i / len); }
    const f = Math.round(rate * 0.2); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }   // the end runs into the start
    return d.slice(0, n - f);
  }
  let snd = null;
  function sound(s, on) {
    if (!on || !cab(s).sounds) { if (snd) { clearInterval(snd.page); snd.ctx.close().catch(() => {}); snd = null; } return; }
    const n = now(s).key;
    if (!snd) {
      const ctx = new AudioContext(), play = (kind, loop) => { const d = noise(kind, ctx.sampleRate), b = ctx.createBuffer(1, d.length, ctx.sampleRate), x = ctx.createBufferSource(), g = ctx.createGain(); b.copyToChannel(d, 0); x.buffer = b; x.loop = loop; x.connect(g); g.connect(ctx.destination); x.start(); return g; };
      snd = { ctx, fire: play('fire', true), pot: play('pot', true), page: setInterval(() => { if (snd && ui.snap && now(ui.snap).key === 'read' && NxPace.seen()) play('page', false); }, 24000) };
    }
    snd.pot.gain.value = n === 'cook' ? 0.8 : 0; snd.fire.gain.value = n === 'sleep' ? 0.35 : 0.7;
  }

  // ---------- his hands ----------
  const nest = (k, v) => k.split('.').reverse().reduce((o, p) => ({ [p]: o }), v);
  async function save(k, v) { await H.setSettings(k === 'sleep' ? { sleepTime: v.split('|')[0], cabin: { wakeTime: v.split('|')[1] } } : nest(k, v)); await refresh(); }
  document.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-cab]'); if (!el || el.disabled) return;
    const a = el.getAttribute('data-cab'), k = el.getAttribute('data-k');
    try {
      if (a === 'set') { const v = el.getAttribute('data-v'); await save(k, k === 'cabin.fps' ? Number(v) : v); }
      else if (a === 'flip') await save(k, el.getAttribute('aria-checked') !== 'true');
      else if (a === 'follow') { st.follow = !st.follow; render(); }
      else if (a === 'full') { if (document.fullscreenElement) await document.exitFullscreen(); else await document.getElementById('cb-view').requestFullscreen(); }
    } catch (x) { toast('That didn’t work. ' + (x && x.message ? x.message : 'Try again.')); }
  });
  document.addEventListener('change', (ev) => { const k = ev.target.getAttribute && ev.target.getAttribute('data-cabsel'); if (!k) return; const v = ev.target.value; ev.target.blur(); save(k, k === 'messagesFirstPerDay' ? Number(v) : v).catch((x) => { toast('That couldn’t be saved. ' + x.message); refresh().catch(() => {}); }); });
  document.addEventListener('fullscreenchange', () => { if (ui.snap && ui.screen === 'cabin') render(); });
  // Hold to talk: with a finger, the mouse, or Space / Enter held down.
  const mic = (ev) => ev.target.closest && ev.target.closest('[data-cab="hold"]');
  function down() { if (st.hold || ui.recording) return; ui.holdMic = true; st.hold = toggleMic().catch(() => {}); label(); }
  async function up() { const h = st.hold; if (!h) return; await h; st.hold = null; if (ui.recording) { const p = toggleMic(); label(); await p.catch((x) => toast(x.message)); } ui.holdMic = false; label(); }
  function label() { const l = document.getElementById('cb-mic'); if (l) l.textContent = st.hold ? 'Listening…' : 'Hold to talk'; }
  document.addEventListener('pointerdown', (ev) => { const b = mic(ev); if (b && !b.disabled && ev.button === 0) down(); });
  for (const n of ['pointerup', 'pointercancel']) document.addEventListener(n, () => up());
  document.addEventListener('keydown', (ev) => { const b = mic(ev); if (b && !b.disabled && !ev.repeat && (ev.key === ' ' || ev.key === 'Enter')) { ev.preventDefault(); down(); } });
  document.addEventListener('keyup', (ev) => { if (st.hold && (ev.key === ' ' || ev.key === 'Enter')) up(); });
  window.addEventListener('blur', () => up());
  document.addEventListener('submit', (ev) => {
    if (!ev.target.matches('[data-form="cabin"]')) return; ev.preventDefault();
    const i = document.getElementById('cabin-input'), t = i.value; if (ui.waitingReply) { toast('She’s still answering.'); return; } if (!t.trim()) { i.focus(); return; } i.value = ''; sendTalk(t, false);
  });
  document.addEventListener('keydown', (ev) => { if (ev.target.id === 'cabin-input') ui.typingAt = Date.now(); });
  NxPace.watch(() => { if (typeof ui !== 'undefined' && ui.snap) sync(ui.snap); });

  return { shell, parts, setShell, setParts, sync, close, noise, st, clock, speak: (l, v) => { if (st.room) st.room.speak(l, v); }, cost: () => (st.room ? st.room.cost() : null) };
})();
