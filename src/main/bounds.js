'use strict';
// Windows that fit any screen at any scale (her CLAUDE.md, rule 7). area: the screen's free space in its own points, so a
// 1920 × 1080 laptop at 200 % is 960 × 540.
function mainBounds(area) {
  const width = Math.min(1440, area.width), height = Math.min(960, area.height);
  return { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), minWidth: Math.min(480, area.width), minHeight: Math.min(360, area.height) };
}
// Her on the desktop, bottom right, 20 in from the corner when there's room.
function buddyBounds(area) {
  const width = Math.min(220, area.width), height = Math.min(380, area.height);
  return { width, height, x: Math.max(area.x, area.x + area.width - width - 20), y: Math.max(area.y, area.y + area.height - height - 20) };
}
module.exports = { mainBounds, buddyBounds };
