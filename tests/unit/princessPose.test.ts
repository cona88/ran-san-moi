import { describe, expect, it } from 'vitest';
import { CASTLE_ACTIVITY_KINDS } from '../../src/core';
import {
  FAIRY_SIT_HIP_MODEL_Y,
  seatTopYFor,
  swingAngle,
} from '../../src/rendering/castleActivityLayout';
import {
  addWeighted,
  createFairyPose,
  poseCastleActivity,
  poseCastleGlide,
  poseCastleIdle,
  poseCastleWalk,
  poseFlight,
  resetPose,
  type FairyPose,
} from '../../src/rendering/princessPose';

function expectAllFinite(p: FairyPose): void {
  for (const [k, v] of Object.entries(p)) {
    expect(Number.isFinite(v), `${k} should be finite`).toBe(true);
  }
}

describe('Fairy Pose System (princessPose.ts)', () => {
  const S = 2.25 * 1.48;

  it('produces finite numbers for all activity kinds across all key performSec moments', () => {
    const pose = createFairyPose();
    const times = [0, 0.5, 1.3, 3.2, 5, 7];
    for (const kind of CASTLE_ACTIVITY_KINDS) {
      for (const pSec of times) {
        poseCastleActivity(pose, kind, pSec, 10 + pSec, S, 'castle');
        expectAllFinite(pose);
      }
    }
  });

  it('produces finite numbers for idle, walk, glide, and flight poses', () => {
    const pose = createFairyPose();
    poseCastleIdle(pose, 1.5, S);
    expectAllFinite(pose);
    poseCastleIdle(pose, 4.0, S);
    expectAllFinite(pose);

    poseCastleWalk(pose, 2.0, Math.PI / 2, 0.8, S);
    expectAllFinite(pose);

    poseCastleGlide(pose, 3.0, 1.0, S);
    expectAllFinite(pose);

    poseFlight(pose, 4.0, 0.7, 3.7, 12.8);
    expectAllFinite(pose);
  });

  it('places seated kinds with hips on seatTopYFor and knees bent forward', () => {
    const pose = createFairyPose();
    for (const kind of ['sit_throne', 'makeup', 'eat_cake', 'play_harp'] as const) {
      const seatY = seatTopYFor(kind, 'castle');
      expect(seatY).not.toBeNull();
      poseCastleActivity(pose, kind, 1.0, 5.0, S, 'castle');
      expect(pose.legFrontX).toBeLessThan(-1.2);
      expect(pose.legBackX).toBeLessThan(-1.2);
      expect(pose.baseY).toBeCloseTo(seatY! - FAIRY_SIT_HIP_MODEL_Y * S, 4);
    }

    // Mermaid shell throne uses higher seat
    poseCastleActivity(pose, 'sit_throne', 1.0, 5.0, S, 'mermaid');
    expect(pose.baseY).toBeCloseTo(
      seatTopYFor('sit_throne', 'mermaid')! - FAIRY_SIT_HIP_MODEL_Y * S,
      4,
    );
  });

  it('swaps walk leg swing signs between phase π/2 and 3π/2', () => {
    const p1 = createFairyPose();
    const p2 = createFairyPose();
    poseCastleWalk(p1, 0, Math.PI / 2, 1, S);
    poseCastleWalk(p2, 0, (3 * Math.PI) / 2, 1, S);
    expect(p1.legFrontX).toBeGreaterThan(0.3);
    expect(p2.legFrontX).toBeLessThan(-0.3);
    expect(p1.legBackX).toBeLessThan(-0.3);
    expect(p2.legBackX).toBeGreaterThan(0.3);
  });

  it('keeps swingAngle bounded within ±0.48 rad and supports weighted blending', () => {
    for (let t = 0; t <= 10; t += 0.25) {
      expect(Math.abs(swingAngle(t))).toBeLessThanOrEqual(0.48 + 1e-9);
    }

    const a = createFairyPose();
    const b = createFairyPose();
    const out = createFairyPose();
    poseCastleIdle(a, 0.5, S);
    poseCastleWalk(b, 0.5, Math.PI / 2, 1, S);
    resetPose(out);
    addWeighted(out, a, 0.4);
    addWeighted(out, b, 0.6);
    expectAllFinite(out);
    expect(out.baseY).toBeCloseTo(a.baseY * 0.4 + b.baseY * 0.6, 6);
  });
});
