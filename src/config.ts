/**
 * Demo-wide configuration constants.
 *
 * Centralizes the avatar source, the TTS endpoint, and the animation tuning the
 * realizer/driver use to turn normalized BML amounts into radians/influences.
 */

/**
 * Avatar GLB. Ships with a vendored Ready Player Me avatar (ARKit + Oculus
 * visemes baked in, so no rig preprocessing is needed). To use your own avatar,
 * drop a GLB in `public/avatars/` and point this at it, or use a public RPM URL
 * such as `PUBLIC_RPM_SAMPLE_URL` below.
 */
export const AVATAR_URL = '/avatars/brunette.glb';

/** Body type passed to TalkingHead's showAvatar (this avatar is feminine). */
export const AVATAR_BODY: 'M' | 'F' = 'F';

/**
 * met4citizen's public TalkingHead RPM sample. Requesting the ARKit + Oculus
 * morph targets is what exposes the 52 blendshapes this bridge drives. Kept here
 * as a config-constant alternative to the vendored GLB.
 */
export const PUBLIC_RPM_SAMPLE_URL =
  'https://models.readyplayer.me/64bfa15f0e72c63d7c3934a6.glb' +
  '?morphTargets=ARKit,Oculus+Visemes&textureSizeLimit=1024&textureFormat=png';

/** Backend TTS endpoint (proxied by Vite to the Node server in dev). */
export const TTS_ENDPOINT = '/api/tts';

/** Camera framing preset for TalkingHead. */
export const CAMERA_VIEW = 'upper';

/**
 * Head-motion amplitudes (radians) at a normalized BML amount of 1.0. Nods
 * pitch the head; shakes yaw it; tilts roll it. Kept deliberately gentle for a
 * calm companion feel.
 */
export const HEAD_MOTION = {
  nodMaxRad: 0.35, // pitch (look down/up)
  shakeMaxRad: 0.45, // yaw (left/right)
  tiltMaxRad: 0.3, // roll
} as const;

/** Default sustained gaze hold (ms) for a <gaze> behavior with no end. */
export const GAZE_HOLD_MS = 2500;

/**
 * Scheduler tuning passed through from the demo. Left empty here (the scheduler
 * has sensible built-in defaults); exposed so the UI/tests can override.
 */
export const SCHEDULER_OPTIONS = {} as const;
