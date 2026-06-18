# FAP / FACS → ARKit-52 blendshape mapping

This document specifies how `mindmitra-greta-bridge` converts facial-behavior
parameters into the 52 ARKit blendshapes that Ready Player Me / TalkingHead
avatars expose. Two source vocabularies are supported:

- **FACS Action Units (AUs)** — what BML `<face type="faceFacs">` carries, and
  the better-developed of the two tables here.
- **MPEG-4 Facial Animation Parameters (FAPs)** — what Greta emits natively; the
  Greta-style `<face>` variant in this bridge.

> **This is a representative v1 subset, not an exhaustive implementation of
> FACS or MPEG-4.** It deliberately covers the groups that matter for
> facial-expression dynamics and listener/backchannel behavior — eyebrows,
> eyelids, cheeks, jaw, lip corners/mouth, nose. It is meant to be legible and
> correct for the demo, and a clear starting point to extend.

Source of truth for the numbers: [`src/bridge/fap-arkit-map.ts`](../src/bridge/fap-arkit-map.ts).
Logic: [`src/bridge/fap-to-arkit.ts`](../src/bridge/fap-to-arkit.ts). Tests:
[`tests/fap-to-arkit.test.ts`](../tests/fap-to-arkit.test.ts).

## Conventions

| Concept | Meaning |
|---|---|
| **amount** | A *normalized* intensity. `[0,1]` for unipolar parameters (smile, jaw open). `[-1,1]` for bipolar parameters that define `negTargets` (e.g. lateral jaw shift: + = right, − = left). |
| **gain** | Scales a full-intensity parameter (amount = 1) onto a blendshape influence. Primary targets sit at 0.8–1.0; secondary/co-activated targets are smaller (0.2–0.4) so combined expressions stay natural. |
| **side** | Lets a unilateral unit (a wink, a one-sided brow raise) emit only the matching half. `center` targets are always emitted. |
| **merge** | Multiple units sum per blendshape, then clamp to `[0,1]`. Co-activations (AU6 + AU12 both nudge `cheekSquint`) add up *before* clamping — this is what produces a believable blended expression. |

### FAP unit normalization (FAPU)

Raw MPEG-4 FAP values are signed integers in **1/1024 of a FAPU** (Facial
Animation Parameter Unit). The FAPU magnitudes (MNS = mouth-nose separation,
MW = mouth width, ENS = eye-nose separation, ES = eye separation,
IRISD = iris diameter, AU = 1e-5 radian for rotations) are defined **per face
model** in the MPEG-4 FDP, so true normalization is model-specific.

`normalizeFapu(rawFap, fapuMagnitude, refMaxDeflection)` converts a raw FAP into
the `[0,1]`/`[-1,1]` intensity this bridge expects. It is driven by a per-group
**`FapuTable`** — the avatar's facial-definition parameters. The default,
`DEFAULT_FAPU`, says how many FAPU equal a *full* expression for each region
(bigger regions travel farther before they read as maxed out):

| Group | What it scales | `refDeflection` (FAPU) |
|---|---|---|
| MNS | jaw / lip vertical | 1.0 |
| MW | mouth width (corner stretch/shift) | 0.8 |
| ENS | brow / cheek raise | 0.6 |
| ES | brow knit, cheek puff | 0.6 |
| IRISD | eyelids | 0.5 |
| AU | angular (1e-5 rad) | 1.0 |

These are documented **v1 estimates**, not measured from a specific rig. Each FAP
entry records its `fapu` group, so `fapFrameToArkit(frame, fapu)` looks up the
right calibration per FAP; a real deployment passes a table tuned to its avatar's
FDP. This is the path the `normalizeFapu` hook was staged for — see below.

### The FAP frame stream

Beyond discrete BML `<face>` units, Greta emits a continuous **FAP frame stream**
(its fine-grained per-frame facial dynamics). The bridge realizes it as a second
path, distinct from the BML timeline:

```
.fap frames → parseFapFrames (fap-frame.ts)
            → fapFrameToArkit  (normalizeFapu per group → FAP table → mergeDeltas)
            → FapStreamPlayer  (commit each frame in time; hold between frames;
                                strip lower-face morphs while speech plays)
```

`parseFapFrames` reads the canonical `.fap` ASCII layout (header, then per frame a
68-bit mask line + a value line); see [`src/bridge/fap-frame.ts`](../src/bridge/fap-frame.ts)
and the sample in [`data/fap-samples/`](../data/fap-samples/). Unlike a BML
behavior, a FAP frame *is* the pose — no envelope is applied.

## FACS Action Unit → ARKit

| AU | Name | ARKit target(s) (gain) | Rationale |
|----|------|------------------------|-----------|
| 1  | Inner Brow Raiser | `browInnerUp` (1.0) | Dedicated inner-brow shape. |
| 2  | Outer Brow Raiser | `browOuterUpLeft/Right` (1.0) | Outer-brow lift. |
| 4  | Brow Lowerer | `browDownLeft/Right` (1.0) | Brow knit/lower. |
| 5  | Upper Lid Raiser | `eyeWideLeft/Right` (1.0) | Widened eyes (surprise/alertness). |
| 6  | Cheek Raiser | `cheekSquintLeft/Right` (1.0) + `eyeSquintLeft/Right` (0.35) | Duchenne marker; pairs with AU12 for a genuine smile. |
| 7  | Lid Tightener | `eyeSquintLeft/Right` (0.9) | Lid tightening without cheek raise. |
| 9  | Nose Wrinkler | `noseSneerLeft/Right` (1.0) + `mouthUpperUpLeft/Right` (0.25) | Disgust wrinkle co-raises the upper lip. |
| 10 | Upper Lip Raiser | `mouthUpperUpLeft/Right` (0.9) | Sneer/contempt component. |
| 12 | Lip Corner Puller | `mouthSmileLeft/Right` (1.0) + `cheekSquintLeft/Right` (0.25) | The smile, with light cheek co-activation. |
| 14 | Dimpler | `mouthDimpleLeft/Right` (0.9) | Corner tightening inward. |
| 15 | Lip Corner Depressor | `mouthFrownLeft/Right` (1.0) | The frown. |
| 16 | Lower Lip Depressor | `mouthLowerDownLeft/Right` (0.9) | Lower lip down, exposing teeth. |
| 17 | Chin Raiser | `mouthShrugLower` (0.9) | Chin boss pushes the lower lip up. |
| 18 | Lip Pucker | `mouthPucker` (0.9) | Pursed lips. |
| 20 | Lip Stretcher | `mouthStretchLeft/Right` (0.9) | Horizontal stretch (fear/grimace). |
| 22 | Lip Funneler | `mouthFunnel` (0.9) | Trumpet/funnel lips. |
| 23 | Lip Tightener | `mouthPressLeft/Right` (0.9) | Narrowed, tightened lips. |
| 24 | Lip Pressor | `mouthPressLeft/Right` (0.8) + `mouthClose` (0.3) | Lips pressed together. |
| 25 | Lips Part | `jawOpen` (0.2) | Lips part with little jaw drop → small open. |
| 26 | Jaw Drop | `jawOpen` (0.9) | Jaw lowers. |
| 27 | Mouth Stretch | `jawOpen` (1.0) | Maximal jaw stretch. |
| 28 | Lip Suck | `mouthRollLower/Upper` (0.8) | Lips rolled inward. |
| 43 | Eyes Closed | `eyeBlinkLeft/Right` (1.0) | Sustained closure. |
| 45 | Blink | `eyeBlinkLeft/Right` (1.0) | Transient closure (driven by the realizer envelope). |
| 46 | Wink | `eyeBlinkLeft/Right` (1.0), side-filtered | Unilateral; pass `side`. |

## MPEG-4 FAP → ARKit

| FAP | Name | FAPU | ARKit target(s) (gain) | Rationale |
|-----|------|------|------------------------|-----------|
| 3  | open_jaw | MNS | `jawOpen` (1.0) | Vertical jaw opening. |
| 5  | raise_b_midlip | MNS | `mouthShrugLower` (0.8) | Bottom mid-lip up. |
| 6  | stretch_l_cornerlip | MW | `mouthStretchLeft` (0.9) | Left corner outward. |
| 7  | stretch_r_cornerlip | MW | `mouthStretchRight` (0.9) | Right corner outward. |
| 8  | lower_t_lip_lm | MNS | `mouthUpperUpLeft` (0.7) | Top-left lip vertical. |
| 9  | lower_t_lip_rm | MNS | `mouthUpperUpRight` (0.7) | Top-right lip vertical. |
| 10 | raise_b_lip_lm | MNS | `mouthLowerDownLeft` (0.8) | Bottom-left lip, exposes teeth. |
| 11 | raise_b_lip_rm | MNS | `mouthLowerDownRight` (0.8) | Bottom-right lip. |
| 12 | raise_l_cornerlip | MNS | `mouthSmileLeft` (1.0) | Left smile half. |
| 13 | raise_r_cornerlip | MNS | `mouthSmileRight` (1.0) | Right smile half. |
| 14 | thrust_jaw | MNS | `jawForward` (0.9) | Jaw thrust forward. |
| 15 | shift_jaw | MW | `jawRight` (0.9) / `jawLeft` (0.9) | **Bipolar** lateral shift. |
| 16 | push_b_lip | MNS | `mouthRollLower` (0.7) | Bottom-lip protrusion. |
| 17 | push_t_lip | MNS | `mouthRollUpper` (0.7) | Top-lip protrusion. |
| 18 | depress_chin | MNS | `mouthShrugLower` (0.7) | Chin depression. |
| 19 | close_t_l_eyelid | IRISD | `eyeBlinkLeft` (1.0) | Top-left lid (dominant). |
| 20 | close_t_r_eyelid | IRISD | `eyeBlinkRight` (1.0) | Top-right lid. |
| 21 | close_b_l_eyelid | IRISD | `eyeSquintLeft` (0.8) | Bottom-left lid raise. |
| 22 | close_b_r_eyelid | IRISD | `eyeSquintRight` (0.8) | Bottom-right lid raise. |
| 31 | raise_l_i_eyebrow | ENS | `browInnerUp` (0.6, left) | Inner-up shared; half per side. |
| 32 | raise_r_i_eyebrow | ENS | `browInnerUp` (0.6, right) | Inner-up shared; half per side. |
| 33 | raise_l_m_eyebrow | ENS | `browOuterUpLeft` (0.7) | Mid brow routed to outer-up. |
| 34 | raise_r_m_eyebrow | ENS | `browOuterUpRight` (0.7) | Mid brow routed to outer-up. |
| 35 | raise_l_o_eyebrow | ENS | `browOuterUpLeft` (1.0) | Outer-up left. |
| 36 | raise_r_o_eyebrow | ENS | `browOuterUpRight` (1.0) | Outer-up right. |
| 37 | squeeze_l_eyebrow | ES | `browDownLeft` (1.0) | Brow knit/down. |
| 38 | squeeze_r_eyebrow | ES | `browDownRight` (1.0) | Brow knit/down. |
| 39 | puff_l_cheek | ES | `cheekPuff` (0.9, left) | Cheek puff (bilateral shape, side-filtered). |
| 40 | puff_r_cheek | ES | `cheekPuff` (0.9, right) | Cheek puff. |
| 41 | lift_l_cheek | ENS | `cheekSquintLeft` (0.9) | Smile cheek lift. |
| 42 | lift_r_cheek | ENS | `cheekSquintRight` (0.9) | Smile cheek lift. |
| 53 | stretch_l_cornerlip_o | MW | `mouthStretchLeft` (0.6) | Outer reinforcement of FAP6. |
| 54 | stretch_r_cornerlip_o | MW | `mouthStretchRight` (0.6) | Outer reinforcement of FAP7. |
| 55 | raise_l_cornerlip_o | MNS | `mouthSmileLeft` (0.6) | Outer reinforcement of the smile. |
| 56 | raise_r_cornerlip_o | MNS | `mouthSmileRight` (0.6) | Outer reinforcement of the smile. |
| 61 | stretch_l_nose | ENS | `noseSneerLeft` (0.8) | Left nostril/nose stretch. |
| 62 | stretch_r_nose | ENS | `noseSneerRight` (0.8) | Right nose stretch. |

## Out of scope (v1)

Deliberately **not** mapped here, because they are not blendshape expressions or
are handled elsewhere in the pipeline:

- **Eyeball rotation** (FAP 23–26; FACS AU 61–64) → handled by `<gaze>` in the
  realizer via TalkingHead's `lookAt` / `lookAtCamera`, not by morph targets.
- **Head pose** (FAP 48–50; FACS AU 51–58) → handled by `<head>` (nod/shake/tilt)
  as head-bone rotation.
- **The MPEG-4 high-level viseme/expression group (FAP group 1)** and **full
  body/BAP** → out of project scope (see `ARCHITECTURE.md` non-goals). Visemes
  during `<speech>` are produced by TalkingHead's lip-sync engine, not this map.
- **Tongue** (`tongueOut`) → no common AU/FAP driver in the listener-behavior
  subset; left unmapped.
