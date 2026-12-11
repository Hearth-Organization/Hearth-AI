# Ithil: what's planned

The owner picks every version number; items here wait for his.

## Next (waiting for the owner's version number)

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
  - Waiting: the Hearth AI Command Center (`electron/ithil.cjs`) finding her over the Hearth network with no host or
    key (keep the two in step, rule 6).

## Planned for 0.7 (the owner's number, Nov 21, 2026)

- [x] Her brain connects by itself (the owner, Nov 21, 2026: "All these connections need to be automatic and from now
  on i shouldnt need to connect any manuel setting or adresses or keys", and "Needs to be added to ithel as well"):
  she finds Colibri and Ollama on this PC and on your other Hearth devices by scanning your own devices (Tailscale then; the Hearth network from Dec 11, see below)
  (Hearth's AI list on port 8189, `/v1/hearth/ai`, then the engines directly), with no addresses or keys to type.
  `ollamaUrl` and `~/.config/nimbus/ai-engines.json`, when you set them, still win. Nothing found is saved over her
  settings (her rule 5). In step with the Hearth AI Command Center 3.14, which does the same.
