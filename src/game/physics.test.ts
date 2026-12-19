import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampDt,
  computeGravityAccel,
  stepPendulum,
  pendulumBobPosition,
  closestPointOnSegment,
  reflectVelocity,
  resolveCircleCircle,
  circleVsAABB,
  evaluateLanding,
  computePaddleBounce,
} from './physics';

test('clampDt caps frame delta spikes to 0.05s and rejects negatives', () => {
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(0.5), 0.05);
  assert.equal(clampDt(-0.1), 0);
  assert.equal(clampDt(Number.NaN), 0);
});

test('computeGravityAccel pulls toward planet center and softens singularities', () => {
  const a = computeGravityAccel(0, 0, 100, 0, 10000, 20);
  assert.ok(a.x > 0.99 && a.x < 1.01, `expected ~1, got ${a.x}`);
  assert.ok(Math.abs(a.y) < 1e-6);

  const singular = computeGravityAccel(0, 0, 1, 0, 10000, 20);
  assert.ok(Number.isFinite(singular.x) && singular.x <= 25.01);
});

test('stepPendulum swings back toward vertical under gravity and updates bob velocity', () => {
  const res = stepPendulum(0.6, 0, 160, 900, 0, 0.1, 0.02);
  assert.ok(res.omega < 0, 'gravity should accelerate positive angle negatively');
  assert.ok(res.angle < 0.6);

  const bob = pendulumBobPosition(100, 50, 0, 2, 100);
  assert.equal(bob.x, 100);
  assert.equal(bob.y, 150);
  assert.equal(bob.vx, 200);
  assert.ok(Math.abs(bob.vy) < 1e-6);
});

test('closestPointOnSegment clamps endpoints and projects interior points', () => {
  const mid = closestPointOnSegment(5, 10, 0, 0, 10, 0);
  assert.equal(mid.x, 5);
  assert.equal(mid.y, 0);
  assert.equal(mid.t, 0.5);

  const before = closestPointOnSegment(-4, 3, 0, 0, 10, 0);
  assert.equal(before.x, 0);
  assert.equal(before.t, 0);

  const after = closestPointOnSegment(18, 2, 0, 0, 10, 0);
  assert.equal(after.x, 10);
  assert.equal(after.t, 1);
});

test('reflectVelocity mirrors approaching velocity and leaves separating velocity unchanged', () => {
  const bounced = reflectVelocity(10, -100, 0, 1, 0.8);
  assert.equal(bounced.x, 10);
  assert.equal(bounced.y, 80);

  const leaving = reflectVelocity(10, 50, 0, 1, 0.8);
  assert.equal(leaving.y, 50);
});

test('resolveCircleCircle transfers momentum elastically along contact normal', () => {
  const a = { x: 0, y: 0, vx: 100, vy: 0, r: 10, mass: 1 };
  const b = { x: 16, y: 0, vx: 0, vy: 0, r: 10, mass: 1 };
  const hit = resolveCircleCircle(a, b, 1.0);
  assert.equal(hit, true);
  assert.ok(Math.abs(a.vx) < 1e-4, `expected a.vx~0 got ${a.vx}`);
  assert.ok(Math.abs(b.vx - 100) < 1e-4, `expected b.vx~100 got ${b.vx}`);
  assert.ok(b.x - a.x >= 19.99, 'circles should be separated');
});

test('circleVsAABB detects hits and computes outward normal', () => {
  const miss = circleVsAABB(0, 0, 5, 20, 20, 10, 10);
  assert.equal(miss.hit, false);

  const topHit = circleVsAABB(25, 16, 6, 20, 20, 10, 10);
  assert.equal(topHit.hit, true);
  assert.ok(topHit.ny < -0.9);
  assert.ok(topHit.penetration > 1.9);
});

test('evaluateLanding distinguishes safe, rough, and crashed landings accurately', () => {
  const perfect = evaluateLanding(30, 10, 0.05, true, 2);
  assert.equal(perfect.status, 'safe');
  assert.equal(perfect.scoreMultiplier, 3);

  const rough = evaluateLanding(95, 20, 0.1, true, 1);
  assert.equal(rough.status, 'rough');

  const steepCrash = evaluateLanding(40, 0, 0.7, true, 1);
  assert.equal(steepCrash.status, 'crash');

  const offPad = evaluateLanding(10, 0, 0, false, 1);
  assert.equal(offPad.status, 'crash');
});

test('computePaddleBounce directs ball upward and responds to offset + paddle English', () => {
  const center = computePaddleBounce(500, 0, 0);
  assert.ok(Math.abs(center.x) < 1e-4);
  assert.ok(center.y < -499);

  const right = computePaddleBounce(500, 0.8, 250);
  assert.ok(right.x > 300);
  assert.ok(right.y < 0);
  const mag = Math.hypot(right.x, right.y);
  assert.ok(Math.abs(mag - 500) < 1e-4, 'speed magnitude should be preserved');
});
