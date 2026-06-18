# mindmitra-greta-bridge

A browser-based **BML (Behavior Markup Language) realizer** that drives a Ready
Player Me avatar — via the [`talkinghead`](https://github.com/met4citizen/TalkingHead)
library by met4citizen — from SAIBA/BML behavior specs, including an **MPEG-4 FAP
/ FACS → ARKit-52 blendshape** mapping.

It is a proof of concept that **Catherine Pelachaud's [Greta](https://github.com/isir/greta)
behavior engine can drive a web-deployed companion avatar over open standards**,
*without* using Greta's own LLM / ASR / dialogue layers. It realizes **both** of
Greta's output streams: discrete **BML** behaviors **and** the continuous
**MPEG-4 FAP frame stream** that carries Greta's fine-grained facial dynamics.

> **Licensing:** Greta is GPL-3 (Java 8). We **do not run, vendor, or link any
> Greta source** — we interoperate **only over the wire protocol** (BML + FAP
> frames). Because none of Greta's GPL code is included, this repository is
> **MIT**. See [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`LICENSE`](LICENSE).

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

The bridge proves the path: **Greta's BML + FAP → ARKit blendshapes → TalkingHead**.

## The pipeline

```
                    (text / dialogue decisions)
  MindMitra pipeline ───────────────► Greta behavior brain
  (LLM, safety, memory)               (Java-8 service, BML + FAP/BAP,
                                       its LLM/ASR/dialogue dropped)
                                                │  BML + FAP frames over the wire
                                                ▼
                                   ┌──────────────────────────┐
                                   │   mindmitra-greta-bridge  │   ◄── this repo
                                   │  BML:  parse → schedule    │
                                   │        → realize per-frame │
                                   │  FAP:  decode → normalize  │
                                   │  both: FAP/FACS → ARKit-52 │
                                   └──────────────────────────┘
                                                │  morph timeline + visemes
                                                ▼
                                   TalkingHead web renderer (Three.js, RPM GLB)
```

By default the "Greta behavior brain" is replaced by a **mock source** that
emits canned BML (`src/behavior-source/mock-greta.ts`). To drive the avatar from
a real Greta engine instead, set `VITE_GRETA_WS_URL` (see
[Connecting a real Greta](#connecting-a-real-greta)).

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
parsed BML → blendshape timeline. Click **FAP smile (stream)** to play a low-level
**MPEG-4 FAP frame stream** instead — the same kind of per-frame facial track
Greta emits, realized directly without BML. Paste your own `<face>/<head>/<gaze>`
BML into the **Custom BML** box and hit **Play BML**. The right-hand **inspector**
prints the resolved timeline (behavior → start/end ms → blendshape deltas) and the
live per-frame values.

```bash
npm test         # parser, scheduler, FAP frame, FAP/AU→ARKit, adapter, stream-player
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

## The FAP frame stream (Greta's facial dynamics)

Beyond discrete BML, Greta emits a continuous **MPEG-4 FAP frame stream** — a
per-frame vector of low-level facial parameters where its fine-grained dynamics
live. The bridge realizes it as a second path:

```
.fap frames → parseFapFrames → normalizeFapu (per-group FAPU) → fapFrameToArkit → FapStreamPlayer → avatar
```

`src/bridge/fap-frame.ts` decodes the canonical `.fap` ASCII format;
`fapFrameToArkit` (`fap-to-arkit.ts`) normalizes each FAP with the avatar's
`FapuTable` (`DEFAULT_FAPU`, a documented v1 calibration you tune per rig) and
maps it through the FAP table; `src/bridge/fap-stream-player.ts` commits each
frame to the avatar in time, holding between frames and stripping lower-face
morphs while speech plays. Try it with the **FAP smile (stream)** button or feed
a live stream from Greta (below). See [`data/fap-samples/`](data/fap-samples/).

## Connecting a real Greta

Greta publishes BML **and** an MPEG-4 FAP frame stream on a message bus
(ActiveMQ/JMS). A browser can't speak JMS, so `GretaWebSocketAdapter`
(`src/behavior-source/greta-adapter.ts`) connects over **STOMP-over-WebSocket**
and subscribes to both topics:

```
Greta (Java) → ActiveMQ topics → ActiveMQ↔WebSocket bridge → GretaWebSocketAdapter ┬→ realizer    (BML)
                                                                                   └→ FapStreamPlayer (FAP)
```

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Java 8 JDK | 1.8.x | Greta is Java-8 only. Portable install to `C:\Users\<you>\tools\java8` works fine — no admin needed. |
| Apache Ant | 1.10.x | Used to build Greta from source. Portable install works. |
| Greta | latest `master` | `git clone https://github.com/isir/greta` then `ant build` from the repo root. |

> ActiveMQ 5.15.14 is **bundled inside Greta** at
> `bin/Common/Lib/External/apache-activemq-5.15.14/`. The WebSocket connector
> on port 61614 is already enabled in the bundled `conf/activemq.xml` — no
> patching required.

### Setup steps

**1. Install Java 8 (portable, no admin):**
```powershell
$dest = "C:\Users\$env:USERNAME\tools\java8"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Invoke-WebRequest -Uri "https://github.com/adoptium/temurin8-binaries/releases/download/jdk8u412-b08/OpenJDK8U-jdk_x64_windows_hotspot_8u412b08.zip" -OutFile "$env:TEMP\jdk8.zip" -UseBasicParsing
Expand-Archive "$env:TEMP\jdk8.zip" -DestinationPath $dest -Force
```

**2. Install Apache Ant (portable):**
```powershell
$antDest = "C:\Users\$env:USERNAME\tools\ant"
New-Item -ItemType Directory -Force -Path $antDest | Out-Null
Invoke-WebRequest -Uri "https://archive.apache.org/dist/ant/binaries/apache-ant-1.10.14-bin.zip" -OutFile "$env:TEMP\ant.zip" -UseBasicParsing
Expand-Archive "$env:TEMP\ant.zip" -DestinationPath $antDest -Force
```

**3. Clone and build Greta:**
```powershell
git clone https://github.com/isir/greta C:\Users\$env:USERNAME\tools\greta
$env:JAVA_HOME = "C:\Users\$env:USERNAME\tools\java8\jdk8u412-b08"
$env:PATH = "$env:JAVA_HOME\bin;C:\Users\$env:USERNAME\tools\ant\apache-ant-1.10.14\bin;$env:PATH"
Set-Location "C:\Users\$env:USERNAME\tools\greta"
ant build    # ~5 minutes first run
```

**4. Create a launch script** — save as `tools/greta/start-activemq.bat`:
```bat
@echo off
set JAVA_HOME=C:\Users\%USERNAME%\tools\java8\jdk8u412-b08
set ACTIVEMQ_HOME=C:\Users\%USERNAME%\tools\greta\bin\Common\Lib\External\apache-activemq-5.15.14
cd /d %ACTIVEMQ_HOME%
"%JAVA_HOME%\bin\java" -jar bin\activemq.jar start
pause
```

And `tools/greta/start-greta.bat`:
```bat
@echo off
set JAVA_HOME=C:\Users\%USERNAME%\tools\java8\jdk8u412-b08
set PATH=%JAVA_HOME%\bin;%PATH%
cd /d %~dp0bin
"%JAVA_HOME%\bin\java" -jar Modular.jar Modular_main.xml
```

**5. Configure `.env`:**
```bash
VITE_GRETA_WS_URL="ws://localhost:61614"
VITE_GRETA_BML_TOPIC="greta.Realizer.BML"
VITE_GRETA_FAP_TOPIC="greta.Realizer.FAP"
```

### Running the full stack

Open **three terminals / windows**:

| Window | Command |
|---|---|
| 1 — ActiveMQ | Double-click `start-activemq.bat` — wait for `Connector ws started` |
| 2 — Greta | Double-click `start-greta.bat` — Modular GUI opens |
| 3 — Bridge | `npm run dev` in this repo |

Then open `http://localhost:5173`. The status bar shows **`Greta: connected`** once
the STOMP handshake completes. Any BML on the `greta.Realizer.BML` topic and any
FAP frame stream on the `greta.Realizer.FAP` topic will drive the avatar in real
time. The canned-behavior buttons still work as a fallback.

### Verify the connection

```powershell
# All three should show LISTENING
netstat -an | Select-String "61613|61614|61616"
```

### Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Status stays `loading avatar…` | `lipsync-en.mjs` 404 | Ensure `vite.config.ts` has `optimizeDeps: { exclude: ['@met4citizen/talkinghead'] }` and restart Vite. |
| Status shows `Greta unavailable … timed out` | ActiveMQ not running or wrong port | Start `start-activemq.bat` and confirm port 61614 is LISTENING. |
| Status shows `Greta: connected` but avatar doesn't move | No BML arriving on the topic | In the Greta GUI, load a scene and send an FML/BML file via **File → FML File Reader**. |
| `STOMP protocol error` | Wrong topic name | Confirm the topic in Greta's module config and update `VITE_GRETA_BML_TOPIC`. |
| BML moves the avatar but FAP frames don't | Wrong FAP topic, or a non-`.fap` serialization | Confirm the FAP topic and update `VITE_GRETA_FAP_TOPIC`; if frames aren't ASCII `.fap`, unwrap them in `extractFap`. |
| Port 61614 already in use | Old ActiveMQ instance | Kill all Java processes and restart `start-activemq.bat`. |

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
src/bridge/           BML parser, scheduler, FAP/FACS→ARKit, realizer,
                      FAP frame parser + FAP stream player
src/avatar/           TalkingHead driver (the only avatar-library coupling)
src/behavior-source/  mock-greta (canned BML) + mock-fap (canned FAP stream)
                      + greta-adapter (live STOMP/WS: BML + FAP topics)
src/services/         TTS client
src/ui/               inspector panel
server/               Node + Azure TTS backend
data/bml-samples/     greeting, empathic-listen, backchannel
data/fap-samples/     smile.fap (MPEG-4 FAP frame stream)
docs/                 FAP→ARKit mapping reference
tests/                parser, scheduler, FAP frame, FAP/AU→ARKit, adapter, stream-player
```

## License

MIT. The vendored avatar `public/avatars/brunette.glb` is a Ready Player Me
avatar included with the rights holder's permission. `talkinghead` (MIT) is an
npm dependency, not vendored. No Greta (GPL-3) source is included.
