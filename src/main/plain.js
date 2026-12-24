'use strict';
// What went wrong, in plain words (her CLAUDE.md, rule 11): never "fetch failed", ENOENT or an HTTP number on its own.
// what: what she was trying to reach or do ("ComfyUI", "GitHub", "her voice's download").
function plain(err, what) {
  const code = String((err && err.cause && err.cause.code) || (err && err.code) || '');
  const msg = String((err && err.message) || err || '').trim();
  const all = code + ' ' + msg;
  const it = what || 'It';
  if (/ENOSPC|no space left/i.test(all)) return 'There’s no room left on the disk. Free some space, then try again.';
  if (/EACCES|EPERM|EROFS|permission denied/i.test(all)) return 'This PC wouldn’t let her open or save a file she needs.';
  if (/ECONNREFUSED/i.test(all)) return it + ' isn’t running.';
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|ERR_INTERNET_DISCONNECTED/i.test(all)) return it + ' can’t be reached. Is this PC online?';
  if (/abort|timed? ?out|ETIMEDOUT|stalled/i.test(all)) return it + ' took too long to answer.';
  if (/fetch failed|ECONNRESET|socket hang up|EPIPE|terminated/i.test(all)) return it + ' can’t be reached right now.';
  const h = msg.match(/\b(4\d\d|5\d\d)\b/);
  if (h && msg.length < 60) return it + ' answered with an error (' + h[1] + ').';
  return msg.slice(0, 200) || it + ' didn’t work.';
}
module.exports = { plain };
