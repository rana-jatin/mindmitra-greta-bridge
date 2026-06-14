# mindmitra-greta-bridge

A browser-based **BML (Behavior Markup Language) realizer** that drives a Ready
Player Me avatar — via the [`talkinghead`](https://github.com/met4citizen/TalkingHead)
library by met4citizen — from SAIBA/BML behavior specs, including an **MPEG-4 FAP
/ FACS → ARKit-52 blendshape** mapping.

It is a proof of concept that **Catherine Pelachaud's [Greta](https://github.com/isir/greta)
behavior engine can drive a web-deployed companion avatar over the BML standard**,
*without* using Greta's own LLM / ASR / dialogue layers.

> **Licensing:** Greta is GPL-3 (Java 8). We **do not run, vendor, or link any
> Greta source** — we interoperate **only over the BML wire protocol**. Because
> none of Greta's GPL code is included, this repository is **MIT**. See
> [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`LICENSE`](LICENSE).

---

## Why

MindMitra is an AI mental-health companion. Its avatar (TalkingHead + RPM) makes
the interaction feel less transactional. Emotion/gesture there is bespoke. Greta
is a mature, research-grade **behavior brain** — it knows *how* an expressive,
empathic listener should move (facial dynamics, backchannels, gaze) and emits
that as **standard BML + MPEG-4 FAP**. The question this repo answers:

> Can a research behavior engine like Greta drive a **web** companion avatar,
> with real users, over open standards — reusing its expressivity but dropping
> its desktop LLM/ASR/dialogue stack?

The bridge proves the path: **BML in → ARKit blendshape timeline → TalkingHead**.

## The pipeline

```
                    (text / dialogue decisions)
  MindMitra pipeline ───────────────► Greta behavior brain
  (LLM, safety, memory)               (Java-8 service, BML + FAP/BAP,
                                       its LLM/ASR/dialogue dropped)
                                                │  BML over the wire
                                                ▼
                                   ┌──────────────────────────┐
                                   │   mindmitra-greta-bridge  │   ◄── this repo
                                   │  parse → schedule →       │
                                   │  FAP/FACS → ARKit-52 →     │
                                   │  realize per-frame        │
                                   └──────────────────────────┘
                                                │  morph timeline + visemes
                                                ▼
                                   TalkingHead web renderer (Three.js, RPM GLB)
```

In this demo the "Greta behavior brain" is replaced by a **mock source** that
emits canned BML (`src/behavior-source/mock-greta.ts`). A clearly-stubbed adapter
(`greta-adapter.ts`) documents how a real Greta engine plugs in later.

Speech is optional and runs through a small **Node TTS backend** (`server/`,
Azure Speech) so `<speech>` gets real audio with word-synced visemes; with no key
the demo falls back to silent, phoneme-accurate mouth movement.

## Run it

```bash
npm install
npm run dev      # client (Vite, :5173) + TTS server (Node, :3001) together
```

Open the printed URL and click **Empathic listening** — the avatar holds gaze on
you, shows a soft smile, and gives slow understanding nods, driven entirely by
parsed BML → blendshape timeline. Paste your own `<face>/<head>/<gaze>` BML into
the **Custom BML** box and hit **Play BML**. The right-hand **inspector** prints
the resolved timeline (behavior → start/end ms → blendshape deltas) and the live
per-frame values.

```bash
npm test         # parser + scheduler + FAP/AU→ARKit unit tests
npm run build    # production build
npm run typecheck
```

### Speech audio (optional)

Real spoken audio needs an Azure Speech key. Copy `.env.example` to `.env` and
set `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION`. Without it, everything works —
`<speech>` just animates the mouth silently. **Facial expression, head, and gaze
behavior never require a key.**

## The BML contract

The supported subset (parsed by `src/bridge/bml-parser.ts`):

| Element | Attributes | Effect |
|---|---|---|
| `<bml id>` | `id` | Behavior block. |
| `<speech>` | text content | Audio + word-synced visemes (TalkingHead lip-sync). |
| `<face>` | `type="faceFacs" au="6,12"` or `type="faceFap" fap="3,31"`, `amount`, optional `side` | Facial expression → ARKit blendshapes. |
| `<gaze>` | `target="user\|away\|up\|down"` | Eye + head orientation. |
| `<head>` | `type="nod\|shake\|tilt"`, `repeats`, `amount` | Head rotation. |

Every behavior may carry the seven **BML sync points** — `start`, `ready`,
`stroke-start`, `stroke`, `stroke-end`, `relax`, `end` — as seconds (`start="1.5"`),
references (`start="gaze1:end"`, `start="nod2:end+1.0"`), or omitted (filled from
per-kind defaults). The scheduler resolves them into an absolute millisecond
timeline. Full spec in [`ARCHITECTURE.md`](ARCHITECTURE.md); samples in
[`data/bml-samples/`](data/bml-samples/).

## FAP / FACS → ARKit (core)

`src/bridge/fap-to-arkit.ts` + `fap-arkit-map.ts` map FACS Action Units **and**
MPEG-4 FAPs onto the 52 ARKit blendshapes RPM/TalkingHead expose, with per-target
gains, laterality, and co-activation. It is a **representative v1 subset, not
exhaustive** — every mapping and its rationale is documented in
[`docs/fap-arkit-mapping.md`](docs/fap-arkit-mapping.md) and covered by tests.

## Connecting a real Greta

`src/behavior-source/greta-adapter.ts` is a documented **stub**. Greta publishes
BML on a message bus (ActiveMQ/JMS). A browser can't speak JMS, so the path is:

```
Greta (Java) → ActiveMQ topic → ActiveMQ↔WebSocket bridge → GretaWebSocketAdapter → realizer
```

Implement `connect()` to open the WebSocket, subscribe to Greta's BML/Realizer
topic, and forward each `<bml>` payload to the registered handler. We keep only
facial-expression + listener behavior in scope (body/BAP frames are ignored).

## Research context

This is a small **web / real-user testbed for Greta's expressivity**. Greta's
facial-dynamics and listener/backchannel models were built for desktop
(Ogre3D/Unity) research settings. By realizing Greta's BML in the browser on a
mainstream RPM avatar, this bridge lets that expressivity be evaluated with real
users on the web — and lets a product like MindMitra reuse a research behavior
engine as a drop-in "behavior brain" behind its own dialogue/safety pipeline,
over open standards rather than a proprietary integration.

## Project layout

```
src/bridge/      BML parser, scheduler, FAP/FACS→ARKit, realizer
src/avatar/      TalkingHead driver (the only avatar-library coupling)
src/behavior-source/  mock-greta (canned BML) + greta-adapter (stub)
src/services/    TTS client
src/ui/          inspector panel
server/          Node + Azure TTS backend
data/bml-samples/  greeting, empathic-listen, backchannel
docs/            FAP→ARKit mapping reference
tests/           parser, scheduler, FAP/AU→ARKit
```

## License

MIT. The vendored avatar `public/avatars/brunette.glb` is a Ready Player Me
avatar included with the rights holder's permission. `talkinghead` (MIT) is an
npm dependency, not vendored. No Greta (GPL-3) source is included.
