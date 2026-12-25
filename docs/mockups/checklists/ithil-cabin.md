# Ithil's living cabin

Release: none yet (the owner picks the number)
Approved by the owner on 2026-12-24 ("Looks great", about the 12 boards).
Pictures: `docs/mockups/ithil-cabin/01-…` to `12-…` (small copies; the full ones, and how they were made, are in
hearth-workspace `hearth-ai/mockups/2026-12-24-ithil-cabin`). `[ ]` is not built yet: the cabin isn't done until every line is ticked.

## 1 to 4 Her cabin, the first page
- [x] First in the side list and the first page when the app opens — src/renderer/index.html: "data-s=\"cabin\""; src/renderer/app.js: "firstPage === false ? 'talk' : 'cabin'"
- [x] Top bar: Awake · her mood, Camera off, the time — src/renderer/nx.js: "Camera off</span>"
- [x] What she's doing, since when and why, as her mind really has it — src/main/core/day.js: "function decide(t, o)"; src/renderer/cabin.js: "'Since ' + clock(n.since)"
- [x] The two switches: her look (Ember / Moon) and style (Realistic / Anime), kept until he changes them — src/renderer/cabin.js: "seg('Her look', 'cabin.look'"
- [ ] Her look changes her hair and clothes: needs her new 3D body. For now it colors her light.
- [x] The day strip; what's past is what she really did — src/main/core/day.js: "strip(t, st)"
- [x] Say something to Ithil, Hold to talk, Send — src/renderer/cabin.js: "data-form=\"cabin\""
- [x] Follow her, Full screen — src/renderer/cabin.js: "requestFullscreen()"
- [x] Her speech bubble, only for words she really said — src/renderer/cabin.js: "function bubble(s)"
- [x] "Saying good morning": she comes over when he opens the app in the first hours of her day — src/main/core/day.js: "heLooked(t, o)"
- [x] The room in 3D: fireplace, window with the lake, bed, kitchen, desk, chair, bookshelf, string lights — src/stage/room.js: "export class Room"; tools/cabin/bake.py: "GROUPS = ["
- [x] Realistic and anime, two ways of drawing the same room — src/stage/room.js: "vec3 finish(vec3 c)"
- [x] Morning, day, evening and night by the real clock, inside and outside — src/main/core/day.js: "function sky(t, outside)"
- [ ] Her new 3D body (the owner hasn't decided it). The body she has today stands in, and the page says so — src/renderer/cabin.js: "her new body is still to come"
- [ ] The book, the warm mug and the spoon in her hands: with her new body.

## 5 The two switches
- [x] On her cabin page and in her settings — src/renderer/cabin.js: "row('Her look'"
- [ ] Ember and Moon, close up, in both styles: needs her new 3D body
- [ ] In the small window's menu: needs the small window

## 6 and 7 Her day
- [x] Sleeping, cooking, at her desk, at the window, by the fire, reading: her place and the camera for each — src/stage/room.js: "export const SPOTS"
- [x] At her desk only when she's really working on a job — src/main/core/day.js: "if (o.task) return is('desk'"
- [x] Asleep: her covers, and the room dim — src/stage/room.js: "['quilt1', bed]"
- [ ] Each moment with her new body in its own pose

## 8 and 9 Talking
- [x] She comes over; the room beside "Talking now"; her words under her; the foot note — src/renderer/cabin.js: "Everything you say here is also on the Talk page."
- [ ] Close up with her new face, talking

## 10 Her small window on the desktop
- [ ] Small, medium and large, always on top or behind, right-click menu, hides while a game is full screen, Talk and Open

## 11 The cooler screen
- [ ] Her cabin live on the 640 x 480 screen, the wave when he sits down, dim while she sleeps, his game's numbers, warnings first

## 12 Settings › Her cabin
- [x] How she looks: her look, style, outside her window — src/renderer/cabin.js: "drop('Outside her window'"
- [ ] Weather outside her window (the board says "light and weather"): only the light follows the clock
- [x] Her day: she sleeps, let her choose, come over when I talk, speak first, cabin sounds — src/renderer/cabin.js: "drop('She sleeps'"; src/main/core/day.js: "function inBed(t, st)"
- [x] Smoothness: 15 / 30 / 60, reduce motion — src/renderer/cabin.js: "seg('Drawing speed'"
- [x] Camera card, off and greyed out with the reason; no code opens or looks for a camera — src/renderer/cabin.js: "No camera is opened or looked for."; test/day.test.js: "nothing in the app can open or look for a camera"
- [ ] The camera itself (which camera, the red dot)
- [x] Her cabin is the first page — src/renderer/cabin.js: "'cabin.firstPage'"
- [ ] Small window and Cooler screen switches: greyed out, "Not built yet"
- [x] While you play: stop drawing her cabin (the graphics memory is let go), rest her brain too — src/stage/room.js: "forceContextLoss()"
- [ ] Hide the small window: greyed out, "Not built yet"

## Not on the boards
- [x] A PC that can't draw 3D shows a still picture of the room and says so — src/renderer/cabin.js: "function still(s, why)"
