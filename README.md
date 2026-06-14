# mindmitra-greta-bridge

> A browser-based **BML (Behavior Markup Language) realizer** that drives a Ready
> Player Me avatar — via the [`talkinghead`](https://github.com/met4citizen/TalkingHead)
> library — from SAIBA/BML behavior specs, including an **MPEG-4 FAP / FACS →
> ARKit-52 blendshape** mapping.

**Status:** work in progress — see [the build plan](#build-status). Full README
and `ARCHITECTURE.md` land in a later step.

This is a proof of concept showing that Catherine Pelachaud's **Greta** behavior
engine can drive a web-deployed companion avatar over the **BML standard**,
*without* using Greta's own LLM / ASR / dialogue layers. We do **not** run or
vendor Greta (GPL-3); we talk to it only over the BML wire protocol, so this
repo is **MIT**.

## Quick start

```bash
npm install
npm run dev      # client (Vite) + TTS server (Node) together
npm test         # parser + scheduler + FAP/AU→ARKit unit tests
```

Open the printed local URL and click **Empathic listening** to see the avatar
perform a BML-driven sequence (gaze to user, soft smile, periodic nods). Real
speech audio requires an Azure Speech key (see `.env.example`); without one the
demo runs fine with silent, phoneme-accurate mouth movement.

## Build status

See `docs/` and the in-repo plan. Core pieces: `src/bridge/` (BML parser,
scheduler, FAP→ARKit), `src/avatar/` (TalkingHead driver), `server/` (Azure TTS),
`data/bml-samples/` (canned BML).
