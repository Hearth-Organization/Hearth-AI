'use strict';
/* One pace for everything of hers that moves (her CLAUDE.md, rule 10: smooth and light).
   - Nothing is drawn while her window can't be seen.
   - While he plays, and with Reduce motion on, she holds still: a picture is drawn when something really changes.
   - In a window he isn't using, 30 frames a second is plenty.
   NxPace.loop(draw) runs draw(now) at that pace; .poke() asks for one more picture; .stop() ends it.
   NxPace.loop(draw, gap): gap() is how many milliseconds to leave between pictures (her cabin: 30 a second, a few at rest). */
window.NxPace = (() => {
  const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const p = { shown: true, resting: false, still: false, playing: false };
  const loops = new Set(), watchers = new Set();
  const seen = () => p.shown && !document.hidden;
  const still = () => p.resting || p.still || mq.matches;
  function wake() {
    document.documentElement.classList.toggle('still', still() || !seen());
    for (const l of loops) l.poke();
    for (const w of watchers) w();
  }
  function loop(draw, gap) {
    let raf = 0, last = 0, stopped = false, timer = 0;
    const l = {
      poke() { if (!raf && !stopped && seen()) raf = requestAnimationFrame(tick); },
      stop() { stopped = true; clearTimeout(timer); if (raf) cancelAnimationFrame(raf); raf = 0; loops.delete(l); },
    };
    function tick(now) {
      raf = 0;
      if (stopped || !seen()) return;
      if (gap) {
        const left = last + gap() - now;
        if (left > 3) { clearTimeout(timer); timer = setTimeout(l.poke, left - 2); return; }
        last = now; draw(now);
        if (!still() && !stopped) { clearTimeout(timer); timer = setTimeout(l.poke, Math.max(0, gap() - (performance.now() - now) - 2)); }
        return;
      }
      if (still() || document.hasFocus() || now - last >= 32) { last = now; draw(now); }
      if (!still()) l.poke();
    }
    loops.add(l);
    l.poke();
    return l;
  }
  const set = (o) => { Object.assign(p, o); wake(); };
  document.addEventListener('visibilitychange', wake);
  if (mq.addEventListener) mq.addEventListener('change', wake);
  if (window.hearth && window.hearth.onPace) window.hearth.onPace(set);
  return { loop, set, seen, still, playing: () => p.playing, poke: () => { for (const l of loops) l.poke(); }, watch: (f) => { watchers.add(f); return () => watchers.delete(f); } };
})();
