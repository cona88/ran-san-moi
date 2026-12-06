import type { CastleInteractionKind, ShelterKind } from '../core/types';
import {
  CAKE_BITE_SEC,
  CAKE_EAT_START,
  CAKE_SING_END,
  CRYSTAL_SPARKLE_START_SEC,
  FAIRY_SIT_HIP_MODEL_Y,
  FLOWER_BLOOM_START_SEC,
  LANTERN_LIFT_START_SEC,
  SPELLBOOK_PAGE_TURN_SEC,
  SWING_PIVOT_Y,
  SWING_SEAT_TOP_REST,
  seatTopYFor,
  swingAngle,
} from './castleActivityLayout';

export interface FairyPose {
  baseY: number;
  yawOffset: number;
  faceCamera: number;
  groupPitchX: number;
  offsetZ: number;
  bodyPitch: number;
  bodyRoll: number;
  bodyTwist: number;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  legFrontX: number;
  legFrontZ: number;
  kneeFrontX: number;
  legBackX: number;
  legBackZ: number;
  kneeBackX: number;
  leftArmX: number;
  leftArmZ: number;
  leftElbowX: number;
  leftElbowZ: number;
  rightArmX: number;
  rightArmZ: number;
  rightElbowX: number;
  rightElbowZ: number;
  wingRate: number;
  wingAmp: number;
  skirtFlare: number;
  skirtDrape: number;
  skirtSway: number;
  happy: number;
  mouthOpen: number;
  propPuff: number;
  propMirror: number;
  propFork: number;
}

export function createFairyPose(): FairyPose {
  return {
    baseY: 0,
    yawOffset: 0,
    faceCamera: 0,
    groupPitchX: 0,
    offsetZ: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    bodyTwist: 0,
    headYaw: 0,
    headPitch: 0,
    headRoll: 0,
    legFrontX: 0,
    legFrontZ: 0,
    kneeFrontX: 0,
    legBackX: 0,
    legBackZ: 0,
    kneeBackX: 0,
    leftArmX: 0,
    leftArmZ: 0,
    leftElbowX: 0,
    leftElbowZ: 0,
    rightArmX: 0,
    rightArmZ: 0,
    rightElbowX: 0,
    rightElbowZ: 0,
    wingRate: 12.8,
    wingAmp: 1,
    skirtFlare: 0,
    skirtDrape: 0,
    skirtSway: 0,
    happy: 0,
    mouthOpen: 0,
    propPuff: 0,
    propMirror: 0,
    propFork: 0,
  };
}

export function resetPose(p: FairyPose): void {
  p.baseY = 0;
  p.yawOffset = 0;
  p.faceCamera = 0;
  p.groupPitchX = 0;
  p.offsetZ = 0;
  p.bodyPitch = 0;
  p.bodyRoll = 0;
  p.bodyTwist = 0;
  p.headYaw = 0;
  p.headPitch = 0;
  p.headRoll = 0;
  p.legFrontX = 0;
  p.legFrontZ = 0;
  p.kneeFrontX = 0;
  p.legBackX = 0;
  p.legBackZ = 0;
  p.kneeBackX = 0;
  p.leftArmX = 0;
  p.leftArmZ = 0;
  p.leftElbowX = 0;
  p.leftElbowZ = 0;
  p.rightArmX = 0;
  p.rightArmZ = 0;
  p.rightElbowX = 0;
  p.rightElbowZ = 0;
  p.wingRate = 0;
  p.wingAmp = 0;
  p.skirtFlare = 0;
  p.skirtDrape = 0;
  p.skirtSway = 0;
  p.happy = 0;
  p.mouthOpen = 0;
  p.propPuff = 0;
  p.propMirror = 0;
  p.propFork = 0;
}

export function addWeighted(out: FairyPose, src: FairyPose, w: number): void {
  out.baseY += src.baseY * w;
  out.yawOffset += src.yawOffset * w;
  out.faceCamera += src.faceCamera * w;
  out.groupPitchX += src.groupPitchX * w;
  out.offsetZ += src.offsetZ * w;
  out.bodyPitch += src.bodyPitch * w;
  out.bodyRoll += src.bodyRoll * w;
  out.bodyTwist += src.bodyTwist * w;
  out.headYaw += src.headYaw * w;
  out.headPitch += src.headPitch * w;
  out.headRoll += src.headRoll * w;
  out.legFrontX += src.legFrontX * w;
  out.legFrontZ += src.legFrontZ * w;
  out.kneeFrontX += src.kneeFrontX * w;
  out.legBackX += src.legBackX * w;
  out.legBackZ += src.legBackZ * w;
  out.kneeBackX += src.kneeBackX * w;
  out.leftArmX += src.leftArmX * w;
  out.leftArmZ += src.leftArmZ * w;
  out.leftElbowX += src.leftElbowX * w;
  out.leftElbowZ += src.leftElbowZ * w;
  out.rightArmX += src.rightArmX * w;
  out.rightArmZ += src.rightArmZ * w;
  out.rightElbowX += src.rightElbowX * w;
  out.rightElbowZ += src.rightElbowZ * w;
  out.wingRate += src.wingRate * w;
  out.wingAmp += src.wingAmp * w;
  out.skirtFlare += src.skirtFlare * w;
  out.skirtDrape += src.skirtDrape * w;
  out.skirtSway += src.skirtSway * w;
  out.happy += src.happy * w;
  out.mouthOpen += src.mouthOpen * w;
  out.propPuff += src.propPuff * w;
  out.propMirror += src.propMirror * w;
  out.propFork += src.propFork * w;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function poseFlight(
  out: FairyPose,
  t: number,
  speedNorm: number,
  flightBaseY: number,
  wingRate: number,
): void {
  resetPose(out);
  const glide = smoothstep(0.12, 0.96, speedNorm);
  const drift = Math.sin(t * 1.65);
  const legSwing = Math.sin(t * 2.15);
  const kneeLag = Math.sin(t * 2.15 - 0.7);

  out.baseY = flightBaseY;
  out.bodyPitch = 0.1 + glide * 0.22 + Math.sin(t * 2.3 + 0.6) * 0.036;
  out.bodyRoll = 0.045 * drift * (1 - 0.5 * glide);
  out.bodyTwist = 0.045 + 0.04 * Math.sin(t * 1.65 - 0.55);
  out.headPitch = -0.025 + Math.sin(t * 2.3 - 0.55) * 0.027;
  out.headYaw = -0.03 + 0.075 * Math.sin(t * 1.25 + 0.75);
  out.headRoll = -out.bodyRoll * 0.75 + 0.035 * Math.sin(t * 1.25);

  out.leftArmZ = -0.57 + 0.15 * glide - drift * 0.075;
  out.leftArmX = 0.07 + 0.32 * glide + Math.sin(t * 1.9 + 0.5) * 0.065;
  out.leftElbowZ = 0.24 + Math.sin(t * 1.65 - 0.6) * 0.055;
  out.leftElbowX = -0.38 + 0.17 * glide;

  const cyc = ((t % 5.5) + 5.5) % 5.5;
  const flourish =
    smoothstep(0.0, 0.35, cyc) * (1 - smoothstep(1.15, 1.55, cyc)) * (1 - 0.8 * glide);
  out.rightArmZ = lerp(0.68 - 0.14 * glide - 0.06 * drift, 2.16, flourish);
  out.rightArmX = lerp(-0.1 + 0.37 * glide, -0.24, flourish);
  out.rightElbowZ = lerp(-0.14, 0.15 + Math.sin(cyc * 8 - 0.6) * 0.22, flourish);
  out.rightElbowX = lerp(-0.54 + 0.28 * glide, -0.27, flourish);

  out.legFrontX = 0.07 + legSwing * 0.1 + glide * 0.19;
  out.legFrontZ = -0.05 - 0.03 * drift;
  out.kneeFrontX = 0.21 + kneeLag * 0.07;
  out.legBackX = 0.36 - legSwing * 0.12 + glide * 0.17;
  out.legBackZ = 0.1 - 0.025 * drift;
  out.kneeBackX = 0.6 - kneeLag * 0.14 - glide * 0.13;

  out.skirtSway = Math.sin(t * 1.65 - 0.75) * 0.062;
  out.wingRate = wingRate;
  out.wingAmp = 1;
}

export function poseCastleIdle(out: FairyPose, t: number, scale: number): void {
  resetPose(out);
  const breath = Math.sin(t * 1.43);
  const shift = Math.sin(t * 0.67 + 0.65);
  const cycle = ((t % 11) + 11) % 11;
  const glance = gesture(cycle, 2.18, 3.26, 4.05, 5.28);
  out.baseY = scale * (0.012 + 0.002 * breath);

  // Rest over the back foot with the other foot angled gently toward the center.
  out.legFrontX = -0.16 + 0.013 * shift;
  out.legFrontZ = 0.025;
  out.kneeFrontX = 0.18 - 0.014 * shift;
  out.legBackX = 0.018 + 0.01 * shift;
  out.legBackZ = 0.026;
  out.kneeBackX = 0.055 + 0.012 * shift;
  out.bodyRoll = -0.038 + 0.024 * shift;
  out.bodyPitch = -0.012 + 0.014 * breath;
  out.bodyTwist = -0.076 + 0.03 * shift;

  out.leftArmZ = -0.25 - 0.023 * shift;
  out.leftArmX = -0.105 + 0.02 * breath;
  out.leftElbowX = -0.26;
  out.leftElbowZ = 0.08;
  out.rightArmZ = 0.31 - 0.022 * shift;
  out.rightArmX = 0.032 - 0.018 * breath - 0.04 * glance;
  out.rightElbowX = -0.19 - 0.1 * glance;
  out.rightElbowZ = -0.09;

  out.headPitch = -0.066 + 0.024 * Math.sin(t * 0.91 - 0.45) - 0.03 * glance;
  out.headYaw = 0.076 + 0.055 * Math.sin(t * 0.67 + 0.15) + 0.1 * glance;
  out.headRoll = 0.027 - out.bodyRoll * 0.62 + 0.043 * glance;
  out.happy = 0.08 + 0.15 * glance;
  out.skirtSway = -0.022 * Math.sin(t * 0.67 + 0.15);
  out.wingRate = 3.65;
  out.wingAmp = 0.19 + 0.025 * breath;
}

export function poseCastleWalk(
  out: FairyPose,
  t: number,
  phase: number,
  speedNorm: number,
  scale: number,
): void {
  resetPose(out);
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const stride = 0.38 + 0.14 * speedNorm;
  const legSwing = stride * s * (0.88 + 0.12 * s * s);
  const frontSwing = Math.max(0, -c);
  const backSwing = Math.max(0, c);

  out.legFrontX = legSwing;
  out.legBackX = -legSwing;
  out.kneeFrontX = 0.075 + 0.59 * frontSwing * frontSwing;
  out.kneeBackX = 0.075 + 0.59 * backSwing * backSwing;
  out.legFrontZ = -0.019 + 0.027 * frontSwing;
  out.legBackZ = 0.019 - 0.027 * backSwing;

  out.baseY = scale * (0.003 + 0.025 * c * c);

  const armSwing = Math.sin(phase - 0.28) * (0.16 + 0.075 * speedNorm);
  out.leftArmX = -0.056 - armSwing;
  out.rightArmX = -0.01 + armSwing;
  out.leftArmZ = -0.23 - 0.024 * c;
  out.rightArmZ = 0.25 - 0.024 * c;
  out.leftElbowX = -0.24 + 0.068 * s;
  out.rightElbowX = -0.22 - 0.068 * s;
  out.leftElbowZ = 0.08;
  out.rightElbowZ = -0.08;

  out.bodyPitch = 0.017 + 0.028 * speedNorm + 0.008 * Math.sin(t * 1.43);
  out.bodyRoll = 0.036 * c;
  out.bodyTwist = 0.062 * s;
  out.skirtSway = 0.047 * Math.cos(phase - 0.65);
  out.headPitch = -0.058 + 0.012 * Math.sin(phase * 2 - 0.45);
  out.headYaw = -out.bodyTwist * 0.64;
  out.headRoll = -out.bodyRoll * 0.8;

  out.wingRate = 5.6;
  out.wingAmp = 0.29;
}

export function poseCastleGlide(out: FairyPose, t: number, speedNorm: number, scale: number): void {
  const bob = Math.sin(t * 2.3) * 0.13 + Math.sin(t * 3.9 + 0.8) * 0.035;
  poseFlight(out, t, speedNorm, 0.35 * scale + bob * 0.55, 12.8);
}

/** Seated driving pose inside an outdoor Chicken Kart or Royal Flower Kart. */
export function poseKartDrive(
  out: FairyPose,
  t: number,
  speedNorm: number,
  steerTurn: number,
  seatWorldY: number,
  scale: number,
): void {
  resetPose(out);
  const engineBounce = Math.sin(t * (11 + speedNorm * 7)) * (0.016 + 0.022 * speedNorm);
  out.baseY = seatWorldY - FAIRY_SIT_HIP_MODEL_Y * scale + engineBounce;

  out.legFrontX = -1.32;
  out.legBackX = -1.32;
  out.kneeFrontX = 1.18;
  out.kneeBackX = 1.18;
  out.legFrontZ = -0.06;
  out.legBackZ = 0.06;

  // Both hands reach forward onto the steering wheel and turn with steering input.
  const wheelTurn = Math.max(-0.45, Math.min(0.45, steerTurn));
  out.leftArmX = -0.82 + wheelTurn * 0.18;
  out.rightArmX = -0.82 - wheelTurn * 0.18;
  out.leftArmZ = -0.18;
  out.rightArmZ = 0.18;
  out.leftElbowX = -0.62 - wheelTurn * 0.14;
  out.rightElbowX = -0.62 + wheelTurn * 0.14;
  out.leftElbowZ = 0.18;
  out.rightElbowZ = -0.18;

  out.bodyPitch = 0.06 + speedNorm * 0.07;
  out.bodyRoll = -wheelTurn * 0.28;
  out.bodyTwist = wheelTurn * 0.16;
  out.headPitch = -0.12;
  out.headYaw = -wheelTurn * 0.35 + Math.sin(t * 1.9) * 0.06;
  out.headRoll = -wheelTurn * 0.18;

  out.skirtDrape = 1;
  out.happy = 0.92;
  out.mouthOpen = speedNorm > 0.65 ? 0.32 : 0.1;
  out.wingRate = 6.2 + speedNorm * 4.5;
  out.wingAmp = 0.16 + speedNorm * 0.1;
}

/** Standing outdoor makeup pose with 3D hand mirror & powder puff on meadow grass. */
export function poseOutdoorMakeup(
  out: FairyPose,
  performSec: number,
  t: number,
  scale: number,
): void {
  resetPose(out);
  const p = Math.max(0, performSec);
  const activeEnv = 1 - smoothstep(1.35, 1.75, p);
  out.baseY = scale * (0.014 + 0.008 * Math.sin(t * 3.2));

  out.legFrontX = -0.12;
  out.legFrontZ = 0.03;
  out.kneeFrontX = 0.16;
  out.legBackX = 0.04;
  out.legBackZ = 0.03;
  out.kneeBackX = 0.07;

  out.rightArmX = lerp(-0.04, -0.92, activeEnv);
  out.rightArmZ = lerp(0.26, 0.16, activeEnv);
  out.rightElbowX = lerp(-0.26, -1.98 + 0.16 * Math.sin(10 * p), activeEnv);
  out.rightElbowZ = lerp(-0.1, -0.35, activeEnv);

  out.leftArmX = lerp(-0.06, -0.98, activeEnv);
  out.leftArmZ = lerp(-0.24, 0.2, activeEnv);
  out.leftElbowX = lerp(-0.26, -1.58, activeEnv);
  out.leftElbowZ = lerp(0.08, 0.22, activeEnv);

  out.bodyRoll = 0.04 * Math.sin(t * 2.6);
  out.headYaw = lerp(0, 0.22, activeEnv);
  out.headRoll = lerp(0, 0.14, activeEnv);
  out.headPitch = -0.13;
  out.happy = 0.95;
  out.wingRate = 5.2;
  out.wingAmp = 0.28;
  out.propPuff = p < 1.55 ? 1 : 0;
  out.propMirror = p < 1.55 ? 1 : 0;
}

function gesture(t: number, start: number, ready: number, release: number, end: number): number {
  return smoothstep(start, ready, t) * (1 - smoothstep(release, end, t));
}

/** Relaxed stance between gestures at the standing prop stations. */
function setStandingActivityStance(out: FairyPose, t: number): void {
  const breath = Math.sin(t * 1.8);
  out.legFrontX = -0.074;
  out.legFrontZ = -0.043;
  out.kneeFrontX = 0.1;
  out.legBackX = 0.051;
  out.legBackZ = 0.043;
  out.kneeBackX = 0.073;
  out.bodyPitch = 0.011 * breath;
  out.bodyRoll = -0.02 + 0.015 * breath;
  out.headRoll = 0.025 - 0.02 * breath;
  out.leftArmX = -0.037;
  out.leftArmZ = -0.24;
  out.leftElbowX = -0.29;
  out.leftElbowZ = 0.1;
  out.rightArmX = 0.028;
  out.rightArmZ = 0.29;
  out.rightElbowX = -0.32;
  out.rightElbowZ = -0.12;
}

export function poseCastleActivity(
  out: FairyPose,
  kind: CastleInteractionKind,
  performSec: number,
  t: number,
  scale: number,
  shelterKind: ShelterKind,
): void {
  resetPose(out);
  const p = Math.max(0, performSec);
  const seatY = seatTopYFor(kind, shelterKind);

  if (seatY !== null) {
    out.baseY = seatY - FAIRY_SIT_HIP_MODEL_Y * scale;
    out.legFrontX = -1.45;
    out.legBackX = -1.45;
    out.kneeFrontX = 1.35 + 0.08 * Math.sin(2.2 * t);
    out.kneeBackX = 1.35 + 0.08 * Math.sin(2.2 * t + Math.PI);
    out.legFrontZ = -0.04;
    out.legBackZ = 0.04;
    out.leftArmX = -0.55;
    out.rightArmX = -0.55;
    out.leftElbowX = -0.7;
    out.rightElbowX = -0.7;
    out.bodyPitch = -0.04;
    out.wingRate = 3;
    out.wingAmp = 0.15;
    out.skirtDrape = 1;
  } else {
    out.baseY = 0.015 * scale;
    out.wingRate = 4.5;
    out.wingAmp = 0.3;
  }

  switch (kind) {
    case 'sit_throne': {
      out.leftArmZ = -0.45;
      out.rightArmZ = 0.45;
      out.leftArmX = -0.35;
      out.rightArmX = -0.35;
      out.leftElbowX = -0.6;
      out.rightElbowX = -0.6;
      out.headPitch = -0.25;
      out.headYaw = 0.2 * Math.sin(0.6 * t);
      out.happy = 1 - smoothstep(1.2, 1.6, p);

      const waveCyc = p % 4.0;
      const waveEnv = smoothstep(0.5, 0.78, waveCyc) * (1 - smoothstep(1.45, 1.75, waveCyc));
      if (waveEnv > 0.001) {
        out.rightArmZ = lerp(out.rightArmZ, 2.25, waveEnv);
        out.rightArmX = lerp(out.rightArmX, -0.28, waveEnv);
        out.rightElbowZ = lerp(out.rightElbowZ, -0.2 + 0.35 * Math.sin(t * 9), waveEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.3, waveEnv);
      }
      break;
    }

    case 'makeup': {
      const activeEnv = 1 - smoothstep(2.85, 3.15, p);
      out.rightArmX = lerp(out.rightArmX, -0.9, activeEnv);
      out.rightArmZ = lerp(out.rightArmZ, 0.15, activeEnv);
      out.rightElbowX = lerp(out.rightElbowX, -2.0 + 0.15 * Math.sin(9 * p), activeEnv);
      out.rightElbowZ = lerp(out.rightElbowZ, -0.35, activeEnv);

      out.leftArmX = lerp(out.leftArmX, -1.0, activeEnv);
      out.leftArmZ = lerp(out.leftArmZ, 0.2, activeEnv);
      out.leftElbowX = lerp(out.leftElbowX, -1.6, activeEnv);
      out.leftElbowZ = lerp(out.leftElbowZ, 0.22, activeEnv);

      out.headYaw = lerp(0, 0.25, activeEnv);
      out.headRoll = lerp(0, 0.15, activeEnv);
      out.headPitch = -0.14;
      out.happy = smoothstep(1.9, 2.05, p) * (1 - smoothstep(2.75, 2.95, p));
      out.propPuff = p < 3.0 ? 1 : 0;
      out.propMirror = p < 3.0 ? 1 : 0;
      break;
    }

    case 'change_outfit': {
      const crouchEnv = smoothstep(0.0, 0.12, p) * (1 - smoothstep(0.32, 0.45, p));
      if (crouchEnv > 0.001) {
        out.kneeFrontX = lerp(0, 0.3, crouchEnv);
        out.kneeBackX = lerp(0, 0.3, crouchEnv);
        out.legFrontX = lerp(0, -0.15, crouchEnv);
        out.legBackX = lerp(0, -0.15, crouchEnv);
        out.leftArmZ = lerp(-0.22, -0.12, crouchEnv);
        out.rightArmZ = lerp(0.22, 0.12, crouchEnv);
        out.leftElbowX = lerp(-0.35, -0.85, crouchEnv);
        out.rightElbowX = lerp(-0.35, -0.85, crouchEnv);
      }

      const spinEnv = smoothstep(0.35, 0.5, p) * (1 - smoothstep(2.1, 2.28, p));
      if (p >= 0.35 && p <= 2.35) {
        const prog = clamp01((p - 0.4) / 1.8);
        const ease = prog * prog * (3 - 2 * prog);
        out.yawOffset = ease * Math.PI * 4;
        out.leftArmZ = lerp(out.leftArmZ, -1.35, spinEnv);
        out.rightArmZ = lerp(out.rightArmZ, 1.35, spinEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.1, spinEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.1, spinEnv);
        out.skirtFlare = Math.sin(Math.PI * prog);
        out.baseY += 0.25 * scale * Math.sin(Math.PI * prog);
        out.wingRate = lerp(4.5, 14, spinEnv);
        out.wingAmp = lerp(0.3, 0.8, spinEnv);
      }

      const tadaEnv = smoothstep(2.15, 2.32, p);
      if (tadaEnv > 0.001) {
        out.leftArmZ = lerp(out.leftArmZ, -2.4, tadaEnv);
        out.rightArmZ = lerp(out.rightArmZ, 2.4, tadaEnv);
        out.leftArmX = lerp(out.leftArmX, -0.2, tadaEnv);
        out.rightArmX = lerp(out.rightArmX, -0.2, tadaEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.2, tadaEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.2, tadaEnv);
        out.legBackX = lerp(out.legBackX, 0.3, tadaEnv);
        out.kneeBackX = lerp(out.kneeBackX, 0.6, tadaEnv);
        out.headPitch = lerp(0, -0.18, tadaEnv);
        out.happy = tadaEnv;
      }
      break;
    }

    case 'eat_cake': {
      const singEnv = 1 - smoothstep(CAKE_SING_END - 0.18, CAKE_SING_END + 0.08, p);
      const blowEnv =
        smoothstep(CAKE_SING_END - 0.08, CAKE_SING_END + 0.15, p) *
        (1 - smoothstep(CAKE_EAT_START - 0.12, CAKE_EAT_START + 0.08, p));
      const eatEnv =
        smoothstep(CAKE_EAT_START - 0.08, CAKE_EAT_START + 0.12, p) *
        (1 - smoothstep(6.42, 6.62, p));
      const cheerEnv = smoothstep(6.42, 6.62, p);

      if (singEnv > 0.001) {
        out.bodyRoll = lerp(out.bodyRoll, 0.12 * Math.sin(4.2 * p), singEnv);
        const clap = 0.35 + 0.12 * Math.sin(12 * p);
        out.leftArmX = lerp(out.leftArmX, -0.9, singEnv);
        out.rightArmX = lerp(out.rightArmX, -0.9, singEnv);
        out.leftArmZ = lerp(out.leftArmZ, clap, singEnv);
        out.rightArmZ = lerp(out.rightArmZ, -clap, singEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.9, singEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.9, singEnv);
        out.headPitch = -0.16;
        if (Math.sin(6 * p) > 0 && p < CAKE_SING_END) {
          out.mouthOpen = 1;
        }
      }

      if (blowEnv > 0.001) {
        out.bodyPitch = lerp(out.bodyPitch, 0.35, blowEnv);
        out.headPitch = lerp(out.headPitch, 0.1, blowEnv);
        out.mouthOpen = Math.max(out.mouthOpen, blowEnv);
      }

      if (eatEnv > 0.001) {
        const localEat = Math.max(0, p - CAKE_EAT_START);
        const bitePhase = (localEat % CAKE_BITE_SEC) / CAKE_BITE_SEC;
        const toMouth = smoothstep(0.18, 0.42, bitePhase) * (1 - smoothstep(0.68, 0.88, bitePhase));
        const reachArmX = -1.1;
        const reachElbowX = -0.5;
        const mouthArmX = -0.7;
        const mouthElbowX = -2.1;
        out.rightArmX = lerp(out.rightArmX, lerp(reachArmX, mouthArmX, toMouth), eatEnv);
        out.rightArmZ = lerp(out.rightArmZ, lerp(0.15, 0.05, toMouth), eatEnv);
        out.rightElbowX = lerp(out.rightElbowX, lerp(reachElbowX, mouthElbowX, toMouth), eatEnv);
        out.rightElbowZ = lerp(out.rightElbowZ, lerp(-0.1, -0.4, toMouth), eatEnv);
        out.headPitch = lerp(out.headPitch, -0.12 + 0.06 * Math.sin(p * 12), eatEnv);
        out.propFork = 1;
        if (toMouth > 0.65) {
          out.mouthOpen = 1;
        } else if (bitePhase > 0.72) {
          out.happy = Math.max(out.happy, eatEnv);
        }
      }

      if (cheerEnv > 0.001) {
        out.leftArmZ = lerp(out.leftArmZ, -2.25, cheerEnv);
        out.rightArmZ = lerp(out.rightArmZ, 2.25, cheerEnv);
        out.leftArmX = lerp(out.leftArmX, -0.35, cheerEnv);
        out.rightArmX = lerp(out.rightArmX, -0.35, cheerEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.3, cheerEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.3, cheerEnv);
        out.headPitch = lerp(out.headPitch, -0.22, cheerEnv);
        out.happy = Math.max(out.happy, cheerEnv);
      }
      break;
    }

    case 'play_harp': {
      out.leftArmX = -1.0;
      out.leftArmZ = 0.25;
      out.leftElbowX = -0.6 + 0.12 * Math.sin(8 * p - 1);
      out.rightArmX = -0.9;
      out.rightArmZ = -0.2;
      out.rightElbowX = -0.6 + 0.12 * Math.sin(8 * p + 1);
      out.bodyRoll = 0.08 * Math.sin(2.1 * p);
      out.headPitch = -0.14;
      out.headRoll = 0.08 * Math.sin(2.1 * p + 0.4);
      out.happy = Math.floor(p / 1.5) % 2 === 1 ? 1 : 0;
      break;
    }

    case 'open_chest': {
      const crouchEnv = smoothstep(0.0, 0.14, p) * (1 - smoothstep(0.45, 0.62, p));
      const liftEnv = smoothstep(0.48, 0.65, p) * (1 - smoothstep(1.12, 1.28, p));
      const cheerEnv = smoothstep(1.15, 1.32, p);

      if (crouchEnv > 0.001) {
        out.legFrontX = lerp(out.legFrontX, -0.6, crouchEnv);
        out.kneeFrontX = lerp(out.kneeFrontX, 1.1, crouchEnv);
        out.legBackX = lerp(out.legBackX, 0.2, crouchEnv);
        out.kneeBackX = lerp(out.kneeBackX, 1.3, crouchEnv);
        out.baseY -= 0.18 * scale * crouchEnv;
        out.bodyPitch = lerp(out.bodyPitch, 0.35, crouchEnv);
        out.leftArmX = lerp(out.leftArmX, -0.75, crouchEnv);
        out.rightArmX = lerp(out.rightArmX, -0.75, crouchEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.35, crouchEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.35, crouchEnv);
      }

      if (liftEnv > 0.001) {
        out.bodyPitch = lerp(out.bodyPitch, 0.14, liftEnv);
        out.leftArmX = lerp(out.leftArmX, -1.6, liftEnv);
        out.rightArmX = lerp(out.rightArmX, -1.6, liftEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.25, liftEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.25, liftEnv);
      }

      if (cheerEnv > 0.001) {
        const hop = p >= 1.2 && p <= 1.8 ? Math.max(0, Math.sin((Math.PI * (p - 1.2)) / 0.6)) : 0;
        out.baseY += 0.3 * scale * hop;
        out.leftArmZ = lerp(out.leftArmZ, -2.2, cheerEnv);
        out.rightArmZ = lerp(out.rightArmZ, 2.2, cheerEnv);
        out.leftArmX = lerp(out.leftArmX, -0.25, cheerEnv);
        out.rightArmX = lerp(out.rightArmX, -0.25, cheerEnv);
        out.leftElbowX = lerp(out.leftElbowX, -0.2, cheerEnv);
        out.rightElbowX = lerp(out.rightElbowX, -0.2, cheerEnv);
        out.headPitch = lerp(out.headPitch, -0.22, cheerEnv);
        out.happy = cheerEnv;
        out.faceCamera = cheerEnv;
      }
      break;
    }

    case 'swing': {
      const theta = swingAngle(p);
      out.bodyPitch = 0;
      out.groupPitchX = theta;
      const d = SWING_PIVOT_Y - SWING_SEAT_TOP_REST + FAIRY_SIT_HIP_MODEL_Y * scale;
      out.baseY = SWING_PIVOT_Y - d * Math.cos(theta);
      out.offsetZ = -d * Math.sin(theta);

      out.leftArmX = -0.3;
      out.rightArmX = -0.3;
      out.leftArmZ = -0.45;
      out.rightArmZ = 0.45;
      out.leftElbowX = -1.2;
      out.rightElbowX = -1.2;
      out.leftElbowZ = 0.2;
      out.rightElbowZ = -0.2;

      const pump = Math.max(0, -Math.sin((p * Math.PI * 2) / 2.4));
      out.kneeFrontX = 1.35 - 0.6 * pump;
      out.kneeBackX = 1.35 - 0.6 * pump;
      out.headPitch = -0.18;
      out.happy = Math.abs(theta) > 0.35 ? 1 : 0;
      break;
    }

    case 'read_spellbook': {
      setStandingActivityStance(out, t);
      const read = gesture(p, 0.08, 0.66, 2.93, 3.6);
      const open = gesture(p, 0.08, 0.43, 0.57, 0.9);
      const page = SPELLBOOK_PAGE_TURN_SEC;
      const turn = gesture(p, page - 0.27, page, page + 0.18, page + 0.48);
      const nod = gesture(p, 2.28, 2.51, 2.56, 2.84);

      out.bodyPitch += 0.095 * read;
      out.bodyTwist = -0.075 * turn;
      out.headPitch = (0.5 + 0.06 * nod) * read;
      out.headYaw = 0.085 * Math.sin((p - 0.65) * 3.8) * read;
      out.headRoll -= 0.07 * read;
      out.leftArmX = lerp(out.leftArmX, -0.39, read);
      out.leftArmZ = lerp(out.leftArmZ, -0.14, read);
      out.rightArmX = lerp(out.rightArmX, -0.48 - 0.34 * (open + turn), read);
      out.rightArmZ = lerp(out.rightArmZ, 0.17 - 0.29 * turn, read);
      out.rightElbowX = lerp(out.rightElbowX, -0.28 - 0.16 * turn, read);
      out.happy = 0.28 * gesture(p, 2.18, 2.55, 3.13, 3.6);
      break;
    }

    case 'gaze_crystal': {
      setStandingActivityStance(out, t);
      const study = gesture(p, 0.03, 0.51, 2.78, 3.55);
      const reach = gesture(p, 0.16, 0.65, 2.06, 2.96);
      const sparkle = CRYSTAL_SPARKLE_START_SEC;
      const surprise = gesture(p, sparkle, sparkle + 0.23, sparkle + 0.35, sparkle + 0.85);
      const sweep = Math.sin((p - sparkle) * 3.2) * reach;

      out.bodyPitch += 0.093 * study - 0.08 * surprise;
      out.bodyRoll += 0.04 * sweep;
      out.headPitch = 0.46 * study - 0.3 * surprise;
      out.headYaw = 0.1 * sweep;
      out.headRoll -= 0.105 * surprise;
      out.leftArmX = lerp(out.leftArmX, -0.61, reach);
      out.leftArmZ = lerp(out.leftArmZ, -0.17, reach);
      out.leftElbowX = lerp(out.leftElbowX, -0.56, reach);
      out.rightArmX = lerp(out.rightArmX, -0.81, reach) + 0.11 * sweep;
      out.rightArmZ = lerp(out.rightArmZ, 0.13, reach) + 0.11 * surprise;
      out.rightElbowX = lerp(out.rightElbowX, -0.39, reach) - 0.11 * sweep;
      out.mouthOpen = 0.54 * surprise;
      out.happy = 0.39 * gesture(p, sparkle + 0.44, 1.58, 2.77, 3.55);
      out.wingAmp += 0.16 * surprise;
      break;
    }

    case 'water_flowers': {
      setStandingActivityStance(out, t);
      const tend = gesture(p, 0.11, 0.81, 2.42, 3.44);
      const pour = gesture(p, 0.38, 1.03, FLOWER_BLOOM_START_SEC + 0.43, 2.29);
      const bloom = gesture(p, FLOWER_BLOOM_START_SEC, 1.93, 3.04, 3.8);

      out.baseY -= 0.073 * scale * tend;
      out.legFrontX -= 0.18 * tend;
      out.legBackX += 0.06 * tend;
      out.kneeFrontX += 0.43 * tend;
      out.kneeBackX += 0.29 * tend;
      out.bodyPitch += 0.16 * tend;
      out.bodyRoll += 0.085 * pour;
      out.bodyTwist = -0.06 * pour;
      out.headPitch = 0.62 * tend - 0.13 * bloom;
      out.headRoll += 0.065 * bloom;
      out.leftArmX = lerp(out.leftArmX, 0.14, tend);
      out.leftArmZ = lerp(out.leftArmZ, -0.5, tend);
      out.rightArmX = lerp(out.rightArmX, -0.77 + 0.05 * Math.sin(p * 7.5), pour);
      out.rightArmZ = lerp(out.rightArmZ, -0.13, pour);
      out.rightElbowX = lerp(out.rightElbowX, -0.26 + 0.08 * Math.sin(p * 7.5 - 0.7), pour);
      out.rightElbowZ = lerp(out.rightElbowZ, -0.23, pour);
      out.happy = 0.47 * bloom;
      out.skirtSway = 0.046 * tend;
      break;
    }

    case 'release_lantern': {
      setStandingActivityStance(out, t);
      const lift = LANTERN_LIFT_START_SEC;
      const cradle = gesture(p, 0.06, 0.69, lift, lift + 0.45);
      const release = gesture(p, lift - 0.19, lift + 0.3, lift + 0.58, lift + 1.33);
      const follow = smoothstep(lift, lift + 1.88, p);
      const look = smoothstep(0.05, 0.53, p);

      out.bodyPitch += 0.094 * cradle - 0.08 * follow;
      out.headPitch = lerp(0.53, -0.53, follow) * look;
      out.headRoll -= 0.09 * follow;
      out.leftArmX = lerp(lerp(out.leftArmX, -0.64, cradle), -1.33, release);
      out.rightArmX = lerp(lerp(out.rightArmX, -0.67, cradle), -1.42, release);
      out.leftArmZ = lerp(lerp(out.leftArmZ, 0.08, cradle), -0.59, release);
      out.rightArmZ = lerp(lerp(out.rightArmZ, -0.08, cradle), 0.63, release);
      out.leftElbowX = lerp(out.leftElbowX, -0.45, cradle);
      out.rightElbowX = lerp(out.rightElbowX, -0.45, cradle);
      out.leftElbowZ = lerp(out.leftElbowZ, 0.2, cradle);
      out.rightElbowZ = lerp(out.rightElbowZ, -0.2, cradle);
      out.mouthOpen = 0.33 * release;
      out.happy = 0.3 * follow;
      out.wingRate += 2.5 * release;
      out.wingAmp += 0.24 * release;
      break;
    }
  }
}
