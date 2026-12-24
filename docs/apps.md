# Using Ithil from another Hearth app

Any Hearth app on the owner's own devices can talk to Ithil (Hearth AI 1.18.1 and later) with nothing to type: no
address, no key. She answers a small JSON API on port **47860**, under `/v1`.

## Finding her

1. **On this PC:** read `~/HearthAI/connect.json` (`{port, token, …}`, readable only by its owner) and use
   `http://127.0.0.1:<port>/v1` with `Authorization: Bearer <token>`. Read it again when she answers 401: he may have made
   a new key. Never copy the key anywhere else.
2. **On his other devices:** ask Hearth Link who they are, `hearth-link call net.status`
   (`hearth_ui::net::peers()` in Rust, `hearth_net.peers()` in Python). For each connected peer, ask
   `GET http://<peer address>:47860/v1/hello` with a 2 to 3 second limit. She's there when the answer has
   `"app": "hearth-ai"`, and `"keyless": true` means this device needs no key.
3. Nobody answered: say she isn't running on any of his devices, and look again later. Don't save a found address as a
   setting; find her again instead.

Talk to the address Hearth Link gave (`10.77.x.y`) or its `<device>.hearth` name. A request made to any other name is
refused without a key.

## What to send

| Header | |
|---|---|
| `X-Client` | Who is asking, up to 60 characters. **Needed when there's no key.** |
| `X-App` | Your app's name, like `Hearth Notes`. She shows it beside the message and in her Settings, and answers knowing which app it came through. Only the Command Center leaves it out. |
| `Content-Type` | `application/json` for a POST |

| Call | |
|---|---|
| `GET /hello` | `{app, name, version, keyless, hearth}`, open to anyone who can reach her |
| `GET /status` | awake or asleep, mood, thought, drives, `busy`, which brain is answering |
| `GET /events` | live stream (server-sent events): `status` every 5 seconds, `thought` when she thinks |
| `POST /talk` | `{text, from?}` → `{reply, mood, error}`. Give it up to 150 seconds |
| `POST /tasks` | `{goal, from?, folder?}` → 202 `{taskId, branch, folder}`; 409 when she's already working |
| `GET /tasks/<id>` | `{status, summary, branch, …}` |
| `GET /avatar` | her picture as she is now (PNG) |

```
curl -H 'X-Client: Hearth Notes' -H 'X-App: Hearth Notes' -H 'Content-Type: application/json' \
  -d '{"text": "Good morning"}' http://chris-hearth.hearth:47860/v1/talk
```

Answers to handle: **400** no `X-Client`, or not her Hearth name or address; **401** this device isn't one of his, or he
turned the switch off; **403** he turned connections off; **409** busy; no answer: she isn't running.

## Who gets in

- **His own devices only:** the ones Hearth Link lists as his, arriving over `hearth0`. Family's and friends' devices are
  never on that list, and she has no way to share her with them yet. Anyone else needs the key, and only when he allows
  his home network.
- **He decides:** Settings › AI Command Center › "Let my devices on the Hearth network connect" (on unless he turns it
  off) and "Let the Command Center connect" (off closes the door for every app).
- **Not web pages:** a page in a browser can't send `X-Client` to her (she never allows it), and can't pose as her address.
- **Her limits don't change with who asks.** Every task goes through her rules (`src/main/mind/rules.js`) and gate
  (`src/main/core/gate.js`): she never merges, releases, picks version numbers, touches boot files, changes his settings
  or deletes his files, and works only in the folders he allowed. An app can't put her to sleep from another device.
- What an app sends is kept as coming from that app, never as his own words.
