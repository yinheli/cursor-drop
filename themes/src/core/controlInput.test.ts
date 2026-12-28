import { describe, expect, it } from 'bun:test';

import {
  MAX_MOVE_DELTA,
  MAX_SCROLL_PIXELS,
  MAX_SCROLL_STEPS,
  MAX_ZOOM_DELTA,
  PAN_START_PX,
  PINCH_START_PX,
  SWIPE_START_PX,
  WHEEL_ACCEL_HALF,
  WHEEL_ACCEL_MAX,
  WHEEL_FRICTION_FAST,
  WHEEL_FRICTION_SLOW,
  WHEEL_MAX_VELOCITY,
  WHEEL_STEP_PX,
  ZOOM_DELTA_SCALE,
  acceleratedFlingVelocity,
  acceleratedScrollVelocity,
  clamp,
  createTwoFingerGestureClassifier,
  decayVelocity,
  momentumFriction,
  flingVelocity,
  panPhaseForEpoch,
  selectionGainForSpeed,
  pointerFollowAlpha,
  pointerGainForSpeed,
  scalePointerDelta,
  scaleSelectionDelta,
  scrollAcceleration,
  scrollFollowAlpha,
  scrollPixelsForPanDelta,
  scrollPixelsForWheelDelta,
  scrollStepsForWheelOffset,
  splitMoveDelta,
  splitMoveMotion,
  splitScrollMotion,
  splitScrollPixels,
  splitScrollSteps,
  splitScrollVector,
  splitZoomDelta,
  swipeDirectionForDelta,
  zoomDeltaForPinch,
  zoomFramesForDelta,
} from './controlInput';

describe('control input math', () => {
  it('scales slow touches precisely and fast swipes further', () => {
    const slow = scalePointerDelta(2, 0);
    const fast = scalePointerDelta(24, 0);
    expect(slow.dx).toBeGreaterThan(2);
    expect(slow.dx).toBeLessThan(5);
    expect(fast.dx / 24).toBeGreaterThan(slow.dx / 2);
    expect(fast.dx).toBeLessThanOrEqual(24 * 4.8 + 0.001);
    expect(scalePointerDelta(0, 0)).toEqual({ dx: 0, dy: 0 });
    expect(scalePointerDelta(Number.NaN, 3)).toEqual({ dx: 0, dy: 0 });
  });

  it('follows fractional pointer motion with speed-adaptive gain and filtering', () => {
    expect(pointerFollowAlpha(0, 100)).toBe(1);
    expect(pointerFollowAlpha(Number.NaN, 100)).toBe(1);
    const slow = pointerFollowAlpha(1 / 60, 20);
    const fast = pointerFollowAlpha(1 / 60, 1200);
    expect(slow).toBeGreaterThan(0.5);
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeLessThanOrEqual(1);
    expect(pointerGainForSpeed(0)).toBeCloseTo(2, 5);
    expect(pointerGainForSpeed(100)).toBeGreaterThan(2);
    expect(pointerGainForSpeed(2000)).toBeGreaterThan(pointerGainForSpeed(100));
    expect(pointerGainForSpeed(10000)).toBeLessThanOrEqual(4.8);
    expect(selectionGainForSpeed(0)).toBeCloseTo(0.9, 5);
    expect(selectionGainForSpeed(120)).toBeGreaterThan(0.9);
    expect(selectionGainForSpeed(120)).toBeLessThan(pointerGainForSpeed(120));
    expect(selectionGainForSpeed(10000)).toBeLessThanOrEqual(2.5);
  });

  it('splits fractional move motions without losing precision', () => {
    expect(splitMoveMotion(0, 0)).toEqual([]);
    expect(splitMoveMotion(Number.NaN, 3.5)).toEqual([{ dx: 0, dy: 3.5 }]);
    expect(splitMoveMotion(1.25, -2.5)).toEqual([{ dx: 1.25, dy: -2.5 }]);
    const chunks = splitMoveMotion(-1100.5, 600.25);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.reduce((total, chunk) => total + chunk.dx, 0)).toBeCloseTo(-1100.5, 9);
    expect(chunks.reduce((total, chunk) => total + chunk.dy, 0)).toBeCloseTo(600.25, 9);
    for (const chunk of chunks) {
      expect(Math.abs(chunk.dx)).toBeLessThanOrEqual(MAX_MOVE_DELTA + 1e-6);
      expect(Math.abs(chunk.dy)).toBeLessThanOrEqual(MAX_MOVE_DELTA + 1e-6);
    }
  });

  it('scales selection drags more precisely than normal pointer movement', () => {
    const slow = scaleSelectionDelta(3, 0);
    const fast = scaleSelectionDelta(30, 0);
    expect(slow.dx / 3).toBeGreaterThan(0.95);
    expect(slow.dx / 3).toBeLessThan(1.5);
    expect(slow.dx / 3).toBeLessThan(scalePointerDelta(3, 0).dx / 3);
    expect(fast.dx / 30).toBeGreaterThan(slow.dx / 3);
    expect(fast.dx / 30).toBeLessThan(2.6);
    expect(fast.dx / 30).toBeLessThan(scalePointerDelta(30, 0).dx / 30);
    expect(scaleSelectionDelta(0, 0)).toEqual({ dx: 0, dy: 0 });
    expect(scaleSelectionDelta(Number.NaN, 5)).toEqual({ dx: 0, dy: 0 });
  });

  it('maps wheel offsets to signed scroll steps', () => {
    expect(scrollStepsForWheelOffset(0)).toBe(0);
    expect(scrollStepsForWheelOffset(WHEEL_STEP_PX)).toBe(-1);
    expect(scrollStepsForWheelOffset(-WHEEL_STEP_PX * 3)).toBe(3);
    expect(scrollStepsForWheelOffset(WHEEL_STEP_PX * 2 + 5)).toBe(-2);
  });

  it('splits large moves into server-sized chunks that sum exactly', () => {
    for (const [dx, dy] of [
      [0, 0],
      [12, -7],
      [600, 0],
      [-1025, 900],
      [512, 512],
      [1500, -1200],
    ] as Array<[number, number]>) {
      const chunks = splitMoveDelta(dx, dy);
      if (dx === 0 && dy === 0) {
        expect(chunks).toEqual([]);
        continue;
      }
      const sumX = chunks.reduce((total, chunk) => total + chunk.dx, 0);
      const sumY = chunks.reduce((total, chunk) => total + chunk.dy, 0);
      expect(sumX).toBe(Math.trunc(dx));
      expect(sumY).toBe(Math.trunc(dy));
      for (const chunk of chunks) {
        expect(Math.abs(chunk.dx)).toBeLessThanOrEqual(MAX_MOVE_DELTA);
        expect(Math.abs(chunk.dy)).toBeLessThanOrEqual(MAX_MOVE_DELTA);
        expect(chunk.dx !== 0 || chunk.dy !== 0).toBe(true);
      }
    }
  });

  it('splits scroll steps into server-sized chunks that sum exactly', () => {
    for (const steps of [0, 1, -1, 20, -20, 21, -45, 61]) {
      const chunks = splitScrollSteps(steps);
      expect(chunks.reduce((total, chunk) => total + chunk, 0)).toBe(steps);
      for (const chunk of chunks) {
        expect(chunk).not.toBe(0);
        expect(Math.abs(chunk)).toBeLessThanOrEqual(MAX_SCROLL_STEPS);
      }
    }
    expect(splitScrollSteps(0)).toEqual([]);
    expect(splitScrollSteps(2.9)).toEqual([2]);
  });

  it('accelerates faster scroll gestures while keeping slow drags precise', () => {
    expect(scrollAcceleration(Number.NaN)).toBe(1);
    expect(scrollAcceleration(-10)).toBe(1);
    expect(scrollAcceleration(0)).toBe(1);
    const slow = scrollAcceleration(80);
    const medium = scrollAcceleration(WHEEL_ACCEL_HALF);
    const fast = scrollAcceleration(1800);
    expect(slow).toBeGreaterThan(1);
    expect(slow).toBeLessThan(1.2);
    expect(medium).toBeGreaterThan(slow);
    expect(medium).toBeLessThan(WHEEL_ACCEL_MAX);
    expect(fast).toBeGreaterThan(medium);
    expect(fast).toBeLessThanOrEqual(WHEEL_ACCEL_MAX);
    expect(scrollAcceleration(10000)).toBeLessThanOrEqual(WHEEL_ACCEL_MAX);
    expect(acceleratedScrollVelocity(0)).toBe(0);
    expect(acceleratedScrollVelocity(Number.NaN)).toBe(0);
    expect(acceleratedScrollVelocity(-900)).toBeLessThan(-900);
    expect(acceleratedScrollVelocity(5000)).toBe(WHEEL_MAX_VELOCITY);
    const diagonal = acceleratedFlingVelocity(900, 1200);
    expect(diagonal.x).toBeGreaterThan(900);
    expect(diagonal.y).toBeGreaterThan(1200);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeLessThanOrEqual(WHEEL_MAX_VELOCITY + 1e-6);
    expect(Math.hypot(acceleratedFlingVelocity(4000, 4000).x, acceleratedFlingVelocity(4000, 4000).y)).toBeLessThanOrEqual(
      WHEEL_MAX_VELOCITY + 1e-6,
    );
    expect(acceleratedFlingVelocity(Number.NaN, 1)).toEqual({ x: 0, y: 0 });
  });

  it('follows fractional scroll targets with a speed-adaptive low-pass', () => {
    expect(scrollFollowAlpha(0, 100)).toBe(1);
    expect(scrollFollowAlpha(Number.NaN, 100)).toBe(1);
    const slow = scrollFollowAlpha(1 / 60, 20);
    const fast = scrollFollowAlpha(1 / 60, 1200);
    expect(slow).toBeGreaterThan(0.3);
    expect(slow).toBeLessThan(0.9);
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeLessThanOrEqual(1);
  });

  it('splits fractional scroll motions without losing precision', () => {
    expect(splitScrollMotion(0, 0)).toEqual([]);
    expect(splitScrollMotion(Number.NaN, 3.5)).toEqual([{ x: 0, y: 3.5 }]);
    expect(splitScrollMotion(12.25, -7.75)).toEqual([{ x: 12.25, y: -7.75 }]);
    const chunks = splitScrollMotion(-4200.5, 2100.25);
    expect(chunks.length).toBeGreaterThan(1);
    const sumX = chunks.reduce((total, chunk) => total + chunk.x, 0);
    const sumY = chunks.reduce((total, chunk) => total + chunk.y, 0);
    expect(sumX).toBeCloseTo(-4200.5, 9);
    expect(sumY).toBeCloseTo(2100.25, 9);
    for (const chunk of chunks) {
      expect(Math.abs(chunk.x)).toBeLessThanOrEqual(MAX_SCROLL_PIXELS + 1e-6);
      expect(Math.abs(chunk.y)).toBeLessThanOrEqual(MAX_SCROLL_PIXELS + 1e-6);
    }
  });

  it('maps wheel offset deltas to smooth scroll pixels and decays momentum', () => {
    expect(scrollPixelsForWheelDelta(0)).toBe(0);
    expect(scrollPixelsForWheelDelta(20)).toBeCloseTo(-27, 5);
    expect(scrollPixelsForWheelDelta(-20)).toBeCloseTo(27, 5);
    expect(scrollPixelsForWheelDelta(Number.NaN)).toBe(0);
    expect(scrollPixelsForWheelDelta(20, 900)).toBeLessThan(-27);
    expect(momentumFriction(0)).toBeCloseTo(WHEEL_FRICTION_SLOW, 5);
    expect(momentumFriction(1800)).toBeCloseTo(WHEEL_FRICTION_FAST, 5);
    expect(momentumFriction(5000)).toBeCloseTo(WHEEL_FRICTION_FAST, 5);
    const once = decayVelocity(1000, 0.1);
    expect(once).toBeCloseTo(1000 * Math.exp(-momentumFriction(1000) * 0.1), 5);
    expect(Math.abs(once)).toBeLessThan(1000);
    expect(Math.abs(decayVelocity(1800, 0.1))).toBeGreaterThan(
      Math.abs(decayVelocity(100, 0.1)),
    );
    expect(decayVelocity(500, 0)).toBe(500);
    expect(decayVelocity(500, -1)).toBe(500);
  });

  it('splits pixel scroll frames into server-sized chunks that sum exactly', () => {
    for (const pixels of [0, 3, -3, 2048, -2048, 2049, -5000, 4097]) {
      const chunks = splitScrollPixels(pixels);
      expect(chunks.reduce((total, chunk) => total + chunk, 0)).toBe(pixels);
      for (const chunk of chunks) {
        expect(chunk).not.toBe(0);
        expect(Math.abs(chunk)).toBeLessThanOrEqual(MAX_SCROLL_PIXELS);
      }
    }
    expect(splitScrollPixels(0)).toEqual([]);
    expect(splitScrollPixels(4.9)).toEqual([4]);
  });

  it('maps two-finger pan deltas to opposite-direction scroll pixels', () => {
    expect(scrollPixelsForPanDelta(0, 0)).toEqual({ x: 0, y: 0 });
    expect(scrollPixelsForPanDelta(20, 0)).toEqual({ x: -27, y: 0 });
    expect(scrollPixelsForPanDelta(0, -20)).toEqual({ x: 0, y: 27 });
    expect(scrollPixelsForPanDelta(12, -7)).toEqual({ x: -12 * 1.35, y: 7 * 1.35 });
    expect(scrollPixelsForPanDelta(Number.NaN, 5)).toEqual({ x: 0, y: -5 * 1.35 });
    const fast = scrollPixelsForPanDelta(20, 0, 900);
    expect(fast.x).toBeLessThan(-27);
  });

  it('classifies two-finger gestures without letting pinch and pan fight', () => {
    const classifier = createTwoFingerGestureClassifier();
    expect(classifier.update(0, 0)).toBeNull();
    expect(classifier.hasPendingZoom()).toBe(false);
    expect(classifier.update(3, 7)).toBeNull();
    expect(classifier.update(PINCH_START_PX, 2)).toBeNull();
    expect(classifier.hasPendingZoom()).toBe(true);
    expect(classifier.update(14, 2)).toBe('zoom');
    expect(classifier.hasPendingZoom()).toBe(false);
    expect(classifier.update(2, PAN_START_PX)).toBe('pan');
    const equal = createTwoFingerGestureClassifier();
    expect(equal.update(PINCH_START_PX, PAN_START_PX)).toBeNull();
    expect(equal.update(PINCH_START_PX, PAN_START_PX)).toBe('zoom');
    const nan = createTwoFingerGestureClassifier();
    expect(nan.update(4, Number.NaN)).toBeNull();
    expect(nan.hasPendingZoom()).toBe(false);
  });

  it('classifies three-finger swipe directions with a movement threshold', () => {
    expect(swipeDirectionForDelta(0, 0)).toBeNull();
    expect(swipeDirectionForDelta(SWIPE_START_PX - 1, -(SWIPE_START_PX - 1))).toBeNull();
    expect(swipeDirectionForDelta(SWIPE_START_PX, 0)).toBe('right');
    expect(swipeDirectionForDelta(-SWIPE_START_PX, 2)).toBe('left');
    expect(swipeDirectionForDelta(3, -SWIPE_START_PX)).toBe('up');
    expect(swipeDirectionForDelta(-2, SWIPE_START_PX)).toBe('down');
    expect(swipeDirectionForDelta(20, -19)).toBe('right');
    expect(swipeDirectionForDelta(19, -20)).toBe('up');
    expect(swipeDirectionForDelta(Number.NaN, 30)).toBeNull();
    expect(swipeDirectionForDelta(30, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('does not let a transient single-pointer distance change steal a fast pan', () => {
    const classifier = createTwoFingerGestureClassifier();
    expect(classifier.update(12, 6)).toBeNull();
    expect(classifier.hasPendingZoom()).toBe(true);
    expect(classifier.update(0, 12)).toBe('pan');
    expect(classifier.hasPendingZoom()).toBe(false);
    expect(classifier.update(PINCH_START_PX, 0)).toBeNull();
    expect(classifier.hasPendingZoom()).toBe(true);
  });

  it('confirms a real pinch across consecutive frames and resets when it fades', () => {
    const classifier = createTwoFingerGestureClassifier();
    expect(classifier.update(8, 2)).toBeNull();
    expect(classifier.hasPendingZoom()).toBe(true);
    expect(classifier.update(9, 2)).toBe('zoom');

    const fading = createTwoFingerGestureClassifier();
    expect(fading.update(8, 2)).toBeNull();
    expect(fading.update(3, 3)).toBeNull();
    expect(fading.hasPendingZoom()).toBe(false);
    expect(fading.update(8, 2)).toBeNull();
    expect(fading.hasPendingZoom()).toBe(true);
  });

  it('restarts the pan phase after a channel reconnect instead of sending change', () => {
    expect(panPhaseForEpoch(false, -1, 4)).toBe('drag_begin');
    expect(panPhaseForEpoch(true, 4, 4)).toBe('drag_change');
    expect(panPhaseForEpoch(true, 3, 4)).toBe('drag_begin');
  });

  it('computes clamped two-dimensional fling velocities from recent samples', () => {
    expect(flingVelocity([], 1000)).toEqual({ x: 0, y: 0 });
    expect(flingVelocity([{ t: 900, x: 0, y: 0 }], 1000)).toEqual({ x: 0, y: 0 });
    const fling = flingVelocity(
      [
        { t: 880, x: 0, y: 0 },
        { t: 960, x: -40, y: 30 },
      ],
      980,
    );
    expect(fling.x).toBeCloseTo(-500, 5);
    expect(fling.y).toBeCloseTo(375, 5);
    expect(flingVelocity([{ t: 800, x: 0, y: 0 }, { t: 860, x: 20, y: 0 }], 1000)).toEqual({
      x: 0,
      y: 0,
    });
    expect(flingVelocity([{ t: 900, x: 0, y: 0 }, { t: 960, x: 3, y: 0 }], 980)).toEqual({
      x: 0,
      y: 0,
    });
    const clamped = flingVelocity(
      [
        { t: 800, x: 0, y: 0 },
        { t: 900, x: 4000, y: 3000 },
      ],
      950,
    );
    expect(Math.hypot(clamped.x, clamped.y)).toBeCloseTo(5000, 5);
    expect(clamped.x / clamped.y).toBeCloseTo(4 / 3, 5);
  });

  it('splits two-dimensional pixel scroll frames into bounded chunks that sum exactly', () => {
    for (const [dx, dy] of [
      [0, 0],
      [3, -4],
      [2048, 0],
      [0, -2048],
      [2049, -4097],
      [-5000, 2000],
    ] as Array<[number, number]>) {
      const chunks = splitScrollVector(dx, dy);
      expect(chunks.reduce((total, chunk) => total + chunk.x, 0)).toBe(Math.trunc(dx));
      expect(chunks.reduce((total, chunk) => total + chunk.y, 0)).toBe(Math.trunc(dy));
      for (const chunk of chunks) {
        expect(Math.abs(chunk.x)).toBeLessThanOrEqual(MAX_SCROLL_PIXELS);
        expect(Math.abs(chunk.y)).toBeLessThanOrEqual(MAX_SCROLL_PIXELS);
        expect(chunk.x !== 0 || chunk.y !== 0).toBe(true);
      }
    }
    expect(splitScrollVector(0, 0)).toEqual([]);
    expect(splitScrollVector(Number.NaN, 4.9)).toEqual([{ x: 0, y: 4 }]);
  });

  it('converts pinch distances to logarithmic zoom deltas and splits them', () => {
    expect(zoomDeltaForPinch(100, 100)).toBe(0);
    expect(zoomDeltaForPinch(100, 200)).toBe(Math.round(Math.log(2) * ZOOM_DELTA_SCALE));
    expect(zoomDeltaForPinch(200, 100)).toBe(-Math.round(Math.log(2) * ZOOM_DELTA_SCALE));
    expect(zoomDeltaForPinch(0, 100)).toBe(0);
    expect(zoomDeltaForPinch(100, -1)).toBe(0);
    expect(zoomDeltaForPinch(Number.NaN, 100)).toBe(0);
    expect(zoomDeltaForPinch(100, Number.POSITIVE_INFINITY)).toBe(0);

    for (const delta of [0, 1, -1, 2000, -2000, 2001, -5000, 12345]) {
      const chunks = splitZoomDelta(delta);
      expect(chunks.reduce((total, chunk) => total + chunk, 0)).toBe(delta);
      for (const chunk of chunks) {
        expect(chunk).not.toBe(0);
        expect(Math.abs(chunk)).toBeLessThanOrEqual(MAX_ZOOM_DELTA);
      }
    }
    expect(splitZoomDelta(0)).toEqual([]);
    expect(splitZoomDelta(Number.NaN)).toEqual([]);

    expect(zoomFramesForDelta(0, 'begin')).toEqual([]);
    expect(zoomFramesForDelta(Number.NaN, 'change')).toEqual([]);
    expect(zoomFramesForDelta(42, 'end')).toEqual([{ delta: 0, phase: 'end' }]);
    expect(zoomFramesForDelta(5000, 'begin')).toEqual([
      { delta: 1667, phase: 'begin' },
      { delta: 1667, phase: 'change' },
      { delta: 1666, phase: 'change' },
    ]);
    expect(zoomFramesForDelta(-2001, 'change')).toEqual([
      { delta: -1001, phase: 'change' },
      { delta: -1000, phase: 'change' },
    ]);
    expect(zoomFramesForDelta(1500, 'begin')).toEqual([{ delta: 1500, phase: 'begin' }]);
  });

  it('clamps values', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-2, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
  });
});
