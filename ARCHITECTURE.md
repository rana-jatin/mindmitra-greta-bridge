# Architecture

How `mindmitra-greta-bridge` turns Greta's output into avatar motion, where the
service boundaries are, and what is deliberately out of scope.

Greta emits **two** streams; the bridge realizes both onto one avatar:

```
behavior source ─BML──► parser ─► scheduler ─► realizer ──► TalkingHead driver ──► avatar
(mock / Greta)          (objects)  (ms timeline) (per-frame)   (realtime morphs)     (Three.js)
      │                                              │              ▲
      │                                    TTS client ─► /api/tts    │
      └─FAP frames──► FAP stream player ───────────────────────────►┘
                      (normalize → map → per-frame pose)
```

- **BML path** — discrete, timed behaviors (`<face>`, `<head>`, `<gaze>`,
  `<speech>`) shaped by attack/sustain/release envelopes.
- **FAP path** — a continuous MPEG-4 FAP frame stream (Greta's fine-grained
  per-frame facial dynamics): each frame is decoded, normalized, mapped to ARKit,
  and committed as-is (no envelope — the frame *is* the pose).

One module per stage, all under `src/bridge/` except the avatar coupling
(`src/avatar/`) and the sources (`src/behavior-source/`).

---

## 1. The BML message contract

The bridge consumes a subset of [BML](https://www.mindmakers.org/projects/bml-1-0/wiki)
sufficient for facial-expression and listener behavior.

### Behaviors

```xml
<bml id="empathic-listen">
  <gaze id="gaze1" target="user" start="0" end="8.0"/>
  <face id="smile" type="faceFacs" au="6,12" amount="0.3,0.35"
        start="0.5" ready="1.5" relax="6.5" end="8.0"/>
  <head id="nod1" type="nod" repeats="1" amount="0.22" start="1.5" end="3.0"/>
  <head id="nod2" type="nod" repeats="1" amount="0.24" start="nod1:end+1.0" end="nod1:end+2.5"/>
  <speech id="sp1" start="0">I'm listening.</speech>
</bml>
```

| Element | Key attributes | Mapped to |
|---|---|---|
| `<face>` | `type` (`faceFacs` → `au`, or `faceFap`/`faceFAP` → `fap`), `amount` (single or per-code list), optional `side` (`left\|right`) | ARKit-52 blendshapes via the FAP/FACS map |
| `<gaze>` | `target` (`user\|away\|up\|down`) | `lookAtCamera` / `lookAt` / `lookAhead` |
| `<head>` | `type` (`nod\|shake\|tilt`), `repeats`, `amount` | `headRotateX/Y/Z` |
| `<speech>` | text content | TalkingHead lip-sync (audio + visemes) |

Unsupported behavior elements (e.g. `<gesture>`, `<posture>`) are **ignored**, so
the parser degrades gracefully on richer BML.

### Sync points and resolution

Each behavior may declare the seven BML sync points: `start`, `ready`,
`stroke-start`, `stroke`, `stroke-end`, `relax`, `end`. A value is:

- **seconds** — `start="1.5"`
- **a reference** — `start="gaze1:end"` or with an offset `start="nod2:end+1.0"`
- **omitted** — filled from per-kind defaults relative to the resolved `start`.

`bml-scheduler.ts` resolves these to **absolute milliseconds** with an iterative
fixpoint: each pass resolves references whose targets are now known and fills
defaults for behaviors whose `start` is known, so a derived value can satisfy a
downstream reference on the next pass. It enforces non-decreasing, non-negative
ordering and **throws** on cyclic, dangling, or unrecognized sync expressions.

`<speech>` duration is **dynamic**: the realizer pre-synthesizes speech to learn
the real audio duration and injects it into the scheduler, so `speech1:end`
references resolve correctly (word-count estimate when no TTS key).

### Output

A `ResolvedTimeline`: `{ blockId, behaviors[], durationMs }`, each behavior
carrying all seven sync points in ms plus its source payload.

---

## 2. Service boundary

**Client (browser, Vite + TS)** — parser, scheduler, FAP/FACS map, realizer,
FAP stream player, TalkingHead driver, inspector. The avatar library is touched
**only** by `src/avatar/talkinghead-driver.ts`.

**Behavior source** — implements `BehaviorSource { connect, onBml, onFap?, disconnect }`.
By default the demo uses `MockGretaSource` (canned BML) and `MockFapSource`
(a canned FAP frame track). `GretaWebSocketAdapter` connects to a real Greta
engine, which publishes on an ActiveMQ/JMS bus, over **STOMP-over-WebSocket**:
**Greta → ActiveMQ → ActiveMQ↔WebSocket bridge → adapter**. It subscribes to
**two** topics:

- the **BML topic** — `extractBml` slices each `<bml>` payload (dropping BAP/audio
  frames) and forwards it to the realizer;
- the **FAP topic** — `extractFap` + `parseFapFrames` decode each MPEG-4 FAP frame
  batch and forward it to the `FapStreamPlayer`, which drives the avatar's face
  directly. While a FAP stream is active it owns the blendshapes; BML head/gaze/
  speech keep flowing through the realizer.

It auto-reconnects on a broker drop. The source is selected by the
`VITE_GRETA_WS_URL` env var (empty → mock; topics via `VITE_GRETA_BML_TOPIC` /
`VITE_GRETA_FAP_TOPIC`; see [README](README.md)). We connect purely over the
wire protocol — **no Greta code is vendored or linked**, which is what keeps this
repo MIT while Greta is GPL-3.

**TTS backend (Node + Express + Azure, `server/`)** — `POST /api/tts { text }`
returns `{ audioBase64, words, wtimes, wdurations, durationMs }`. It collects
Azure word-boundary events and converts 100-ns ticks → ms (the same scheme
MindMitra uses in-browser). Keys live only server-side; the Vite dev proxy
forwards `/api`. No key → `503` and the client uses silent visemes. The browser
feeds the result to `head.speakAudio({ audio, words, wtimes, wdurations })`,
whose lip-sync engine produces the visemes.

---

## 3. FAP / AU → ARKit design decisions

Detail and the full tables live in [`docs/fap-arkit-mapping.md`](docs/fap-arkit-mapping.md);
the decisions:

- **Two source vocabularies.** FACS Action Units (`<face type="faceFacs">`, the
  common BML case) and MPEG-4 FAPs (`type="faceFap"`, Greta's native output) both
  map to the same 52 ARKit blendshapes. FACS is the better-developed table.
- **Normalized amounts.** The converter takes a normalized intensity (`[0,1]`
  unipolar, `[-1,1]` for bipolar params like jaw shift). Converting raw MPEG-4
  FAPU units (model-specific) into that intensity is `normalizeFapu(...)`, driven
  by a per-group `FapuTable` (`DEFAULT_FAPU`, the avatar's facial-definition
  parameters). The FAP path uses this for every frame via `fapFrameToArkit`; a
  real deployment passes a table calibrated to its avatar's FDP.
- **Gains + co-activation.** Each AU/FAP drives one or more ARKit targets with a
  gain; secondary targets are small (e.g. AU6 adds a Duchenne lid squint, AU12
  adds a little cheek raise). `mergeDeltas` sums overlapping contributions, then
  clamps to `[0,1]` — co-activations add up *before* clamping, which is what
  makes blended expressions look natural.
- **Laterality.** Bilateral AUs emit both halves; a `side` filter supports
  unilateral behavior (a wink, a one-sided brow raise).
- **Disentangled face.** While `<speech>` plays, TalkingHead's visemes own the
  mouth/jaw, so the realizer **strips lower-face morphs** (`LOWER_FACE_BLENDSHAPES`)
  from the expression pose. Upper face (brows, eyes, cheeks, nose) + head + gaze
  stay under bridge control. (Adopted from MindMitra's avatar bridge.)
- **Frame-accurate driving.** The driver writes TalkingHead's `realtime` morph
  channel (immediate, no easing) once per frame via the library's `update` hook,
  and releases a morph by setting it `null`. `headRotateX/Y/Z` *compose* with
  gaze-driven head pose, so a nod layers on top of eye contact. This internal
  coupling is isolated in `talkinghead-driver.ts` and pinned to the library
  version; `setFixedValue` (public, eased) is the documented fallback.
- **Envelopes.** The realizer shapes each face behavior over time with an
  attack (`start→ready`) / sustain (`→relax`) / release (`→end`) envelope; head
  motion is a windowed sinusoid (nod/shake oscillate over `repeats`; tilt is a
  single lean).

---

## 4. Non-goals (explicit)

- **No full body / BAP.** Only facial expression, head, and gaze. MPEG-4
  BAP/body and full-body gesture frames are out of scope and ignored. (The
  low-level **FAP** frame stream *is* in scope — see the FAP path above.)
- **No LLM / ASR / dialogue / turn-taking.** Those are Greta's (or MindMitra's)
  job. This bridge is *behavior realization only* — behavior in, motion out.
- **Not an exhaustive FACS/MPEG-4 implementation.** The mapping is a documented
  representative v1 subset, and `DEFAULT_FAPU` is a documented v1 calibration.
- **Eyeball-rotation and head-pose FAPs/AUs are not in the blendshape map** —
  gaze and head are handled by `<gaze>`/`<head>`, not by morph conversion.
- **The MPEG-4 high-level viseme/expression group (FAP group 1) is not used for
  the mouth** — visemes during speech come from TalkingHead's lip-sync engine,
  and the FAP player strips lower-face morphs while speech plays.
- **No simultaneous BML+FAP face arbitration.** When a FAP stream plays it owns
  the blendshapes; layering it *under* BML face behaviors is a noted follow-up.
- **No real Greta runtime in this repo.** Interop is over the wire (BML + FAP
  frames) — the adapter speaks STOMP-over-WebSocket to Greta's bus; Greta itself
  is run separately.
