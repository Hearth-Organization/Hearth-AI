# Ithil: what's planned

The owner picks every version number; items here wait for his.

## Next (no number yet: the owner picks it)

- [ ] Ithil's living cabin (the owner, Dec 24, 2026, about the 12 boards: "Looks great"): the app's first page is her
  room, and she's really doing what it shows. Every part, built or not: `docs/mockups/checklists/ithil-cabin.md`.
  Built (needs testing on a device): the page, the 3D room in both styles, her day from the clock, her needs and her real
  jobs, talking to her there, Settings › Her cabin. Not built: her new body, the small desktop window, the cooler screen,
  the camera.

## 1.18.1 (the owner's number, Dec 24, 2026; not released yet)

- [x] Every Hearth app on his own devices can use her with no key, not only the Command Center (the owner, Dec 24, 2026:
  "yes every app can reach her thru the hearth network"): `docs/apps.md` says how an app finds and calls her. Only
  devices Hearth Link lists as his; never family or friends. A web page open on one of his devices can't use it. Her
  rules and gate are the same whoever asks. (needs testing on a device)

- [x] The Hearth network instead of Tailscale, and everything connects by itself (the owner, Dec 11, 2026: "Everthing
  that uses tail scale needs to be replace with hearth network, Ithil ai command center ect, all need to just auto
  connect as well") (needs testing on a device):
  - Her brain finds your Hearth devices' AI (Hearth's AI list on port 8189, then Ollama) through Hearth Link's list of
    your devices (`hearth-link call net.status`: 10.77.0.0/16, `<device>.hearth`), with no setup. Tailscale is only a
    fallback while a PC still has it. A device that still shares a Tailscale address is used at its Hearth network
    address. One place asks: `src/main/hearthnet.js` (the Tailscale half is the one place to delete later).
  - The AI Command Center on your other devices reaches her by itself: she listens on her Hearth network address too,
    and your own devices (the ones Hearth Link lists) need no key there. Everyone else still needs the key. Settings ›
    AI Command Center › "Let my devices on the Hearth network connect" (on unless you turn it off) shows the real
    state from Hearth Link. `/v1/hello` says `keyless: true` to such a device. Your saved settings are never changed.
  - No Hearth Link or no Tailscale never makes her fail: she says what's missing and uses this PC.
  - Fixed: her Command Center door (`Link.start`) reached for a request that wasn't there and couldn't open.
  - His listed devices get in without the key by default: the owner said yes on Dec 24, 2026 (the switch turns it off).
  - The Hearth AI Command Center's half (`electron/ithil.cjs`, finding her with no host or key) is on its branch
    `hearth/find-ithil` (keep the two in step, rule 6).

- [x] The .deb only, no AppImage (the owner: he only uses the .deb), with updates inside the app: checked against the
  release's SHA256SUMS.txt and installed with his password. CI installs the real .deb and updates it with the app's own
  updater. (needs testing on a device)
- [ ] Before this release: the Hearth Store's entry for Hearth AI (hearth-os, `store` branch) still asks for the
  AppImage and has to change to the .deb (hearth-os branch `hearth/store-deb-apps` teaches the Store to install one).
- [x] What she says shows on Hearth's Cooler Screen (`$XDG_RUNTIME_DIR/hearth/ithil-says.json`) (needs testing on a device)
- [x] The whole app against the quality red flags 7 to 13 (Dec 24, 2026), each fix with a test in `test/quality.test.js`,
  `test/files.test.js` or CI's look at every screen (needs testing on a device):
  - Broken memory, chat, settings and state files never lose anything, and a full disk is said instead of hidden.
  - No Colibri and no Ollama: she opens, says so on every screen, and every message says "Try again".
  - Fixed: switched off while asleep, she stayed asleep for good; Colibri on the GPU looked like a game to her; her voice
    worked once per start; the voice list was empty; "Top bar" and "Time sense" did nothing; nightly backups copied her
    training kit and models (tens of GB) 14 times; a sleep with no brain counted as a night.
  - While he plays: off the GPU, buddy hidden, nothing moving, a sleep waits.
  - Fits at 100 to 200 %, down to a 1280 x 800 handheld at 200 %.

## Planned for 0.7 (the owner's number, Nov 21, 2026)

- [x] Her brain connects by itself (the owner, Nov 21, 2026: "All these connections need to be automatic and from now
  on i shouldnt need to connect any manuel setting or adresses or keys", and "Needs to be added to ithel as well"):
  she finds Colibri and Ollama on this PC and on your other Hearth devices by scanning your own devices (Tailscale then; the Hearth network from Dec 11, see below)
  (Hearth's AI list on port 8189, `/v1/hearth/ai`, then the engines directly), with no addresses or keys to type.
  `ollamaUrl` and `~/.config/nimbus/ai-engines.json`, when you set them, still win. Nothing found is saved over her
  settings (her rule 5). In step with the Hearth AI Command Center 3.14, which does the same.
