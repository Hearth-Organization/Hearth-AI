'use strict';
// What's wrong right now, in plain words, with a button that fixes it or tries again (her CLAUDE.md, rules 9, 11 and 12).
// Shown at the top of every screen. Each: { id, tone: 'warn' | 'info', text, actions: [{ act, label, data?, primary? }] }.
// `act` is a click action in src/renderer/app.js. Built from what was just checked, never from something saved.
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

function notices(o) {
  const out = [], n = o.name || 'Ithil';
  const e = o.engine || {};
  const only = e.mode === 'ollama';
  if (o.pulling) {
    out.push({ id: 'pulling', tone: 'info', text: 'Downloading ' + (o.pulling.model || 'her brain') + ' · ' + (o.pulling.status || 'starting') + (o.pulling.pct != null ? ' · ' + o.pulling.pct + '%' : ''), actions: [] });
  } else if (e.now === null) {
    const actions = [{ act: 'brainretry', label: o.checking ? 'Looking…' : 'Try again', primary: true, disabled: !!o.checking }];
    if (o.hearthSettings) actions.push({ act: 'hearthai', label: 'Open Hearth’s AI settings' }); else actions.push({ act: 'external', data: 'ollama', label: 'Get Ollama' });
    actions.push({ act: 'go', data: 'settings', anchor: 'her-brain', label: 'Her brain' });
    out.push({ id: 'brain', tone: 'warn', text: n + '’s brain isn’t reachable: ' + (only ? 'Ollama isn’t answering' : 'neither Colibri nor Ollama is answering') + '. She keeps her memories and still opens, but she can’t think or talk until ' + (only ? 'it’s' : 'one of them is') + ' back.', actions });
  } else if ((o.modelsMissing || []).length) {
    const chat = o.modelsMissing.includes(o.chatModel);
    out.push({ id: 'models', tone: chat ? 'warn' : 'info', text: chat ? 'Her brain isn’t downloaded yet (' + o.modelsMissing.join(', ') + '). It’s about 5 GB.' : 'Her memory search isn’t downloaded yet (' + o.modelsMissing.join(', ') + ', about 0.3 GB). Until then she finds memories by their words.', actions: [{ act: 'pullbrain', label: chat ? 'Download her brain' : 'Download it', primary: true }] });
  }
  if (o.pullError && !o.pulling && e.now !== null) out.push({ id: 'pull', tone: 'warn', text: 'The download stopped. ' + o.pullError, actions: [{ act: 'pullbrain', label: 'Try again', primary: true }] });
  for (const p of o.problems || []) {
    out.push({ id: p.id, tone: 'warn', text: cap(p.what) + ' ' + p.text + (/[.!?]$/.test(p.text) ? '' : '.'), actions: [{ act: 'opendata', label: 'Open her files' }].concat(p.kind === 'recovered' ? [{ act: 'dismissproblem', data: p.id, label: 'OK' }] : []) });
  }
  if (o.journal && o.journal.ok === false) out.push({ id: 'journal', tone: 'warn', text: 'Her event log couldn’t open, so Memory, Needs & mood and Gate can’t show her history. Nothing in it was changed, and she talks and remembers as before.', actions: [{ act: 'restartapp', label: 'Start her again', primary: true }, { act: 'opendata', label: 'Open her files' }] });
  else if (o.journal && o.journal.note && !o.journalSeen) out.push({ id: 'journalnote', tone: 'warn', text: o.journal.note, actions: [{ act: 'opendata', label: 'Open her files' }, { act: 'dismissproblem', data: 'journal', label: 'OK' }] });
  if (o.backupProblem) out.push({ id: 'backup', tone: 'warn', text: 'Her nightly backup couldn’t be made. ' + o.backupProblem, actions: [{ act: 'backup', label: 'Back up now', primary: true }] });
  return out;
}

module.exports = { notices };
