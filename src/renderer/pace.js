'use strict';
/* One pace for everything of hers that moves (her CLAUDE.md, rule 10: smooth and light).
   - Nothing is drawn while her window can't be seen.
   - While he plays, and with Reduce motion on, she holds still: a picture is drawn when something really changes.
   - In a window he isn't using, 30 frames a second is plenty.
   NxPace.loop(draw) runs draw(now) at that pace; .poke() asks for one more picture; .stop() ends it. */
window.NxPace = (() => {
  const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const p = { shown: true, resting: false, still: false };
  const loops = new Set(), watchers = new Set();
  const seen = () => p.shown && !document.hidden;
  const still = () => p.resting || p.still || mq.matches;
  function wake() {
    document.documentElement.classList.toggle('still', still() || !seen());
    for (const l of loops) l.poke();
    for (const w of watchers) w();
  }
  function loop(draw) {
    let raf = 0, last = 0, stopped = false;
    const l = {
      poke() { if (!raf && !stopped && seen()) raf = requestAnimationFrame(tick); },
      stop() { stopped = true; if (raf) cancelAnimationFrame(raf); raf = 0; loops.delete(l); },
    };
    function tick(now) {
      raf = 0;
      if (stopped || !seen()) return;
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
  return { loop, set, seen, still, poke: () => { for (const l of loops) l.poke(); }, watch: (f) => { watchers.add(f); return () => watchers.delete(f); } };
})();
