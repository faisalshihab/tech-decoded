export interface Vec2 {
  x: number;
  y: number;
}

export const MAX_DT = 0.05;

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return Math.min(rawDt, MAX_DT);
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function vecLength(x: number, y: number): number {
  return Math.hypot(x, y);
}

export function normalize(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len < 1e-8) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

export function dot(ax: number, ay: number, bx: number, by: number): number {
  return ax * bx + ay * by;
}

/**
 * Inverse-square gravitational acceleration with softening radius
 * so ships cannot shoot off to infinity at singularity centers.
 */
export function computeGravityAccel(
  px: number,
  py: number,
  bodyX: number,
  bodyY: number,
  mu: number,
  minRadius: number,
): Vec2 {
  const dx = bodyX - px;
  const dy = bodyY - py;
  const distSq = dx * dx + dy * dy;
  const softened = Math.max(distSq, minRadius * minRadius);
  const dist = Math.sqrt(softened);
  const accel = mu / softened;
  return {
    x: (dx / dist) * accel,
    y: (dy / dist) * accel,
  };
}

/**
 * Semi-implicit symplectic Euler pendulum step with angular damping
 * and external angular drive torque.
 */
export function stepPendulum(
  angle: number,
  omega: number,
  length: number,
  gravity: number,
  driveAccel: number,
  damping: number,
  dt: number,
): { angle: number; omega: number } {
  const safeLen = Math.max(40, length);
  const alpha = -(gravity / safeLen) * Math.sin(angle) + driveAccel;
  let nextOmega = omega + alpha * dt;
  nextOmega *= Math.exp(-damping * dt);
  nextOmega = clamp(nextOmega, -6.5, 6.5);
  let nextAngle = angle + nextOmega * dt;
  nextAngle = clamp(nextAngle, -Math.PI * 0.48, Math.PI * 0.48);
  if (Math.abs(nextAngle) >= Math.PI * 0.48 && Math.sign(nextOmega) === Math.sign(nextAngle)) {
    nextOmega *= -0.3;
  }
  return { angle: nextAngle, omega: nextOmega };
}

export function pendulumBobPosition(
  pivotX: number,
  pivotY: number,
  angle: number,
  omega: number,
  length: number,
): { x: number; y: number; vx: number; vy: number } {
  const x = pivotX + Math.sin(angle) * length;
  const y = pivotY + Math.cos(angle) * length;
  const vx = Math.cos(angle) * length * omega;
  const vy = -Math.sin(angle) * length * omega;
  return { x, y, vx, vy };
}

/**
 * Closest point on line segment AB to point P.
 */
export function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-8) return { x: ax, y: ay, t: 0 };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t, t };
}

/**
 * Elastic reflection of velocity (vx, vy) along unit normal (nx, ny)
 * with restitution e in [0, 1].
 */
export function reflectVelocity(
  vx: number,
  vy: number,
  nx: number,
  ny: number,
  restitution: number,
): Vec2 {
  const vn = vx * nx + vy * ny;
  if (vn >= 0) return { x: vx, y: vy };
  const impulse = -(1 + restitution) * vn;
  return {
    x: vx + impulse * nx,
    y: vy + impulse * ny,
  };
}

/**
 * Resolves a moving circle vs static/moving circle collision with
 * momentum exchange along the collision normal.
 */
export interface CircleBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  mass: number;
}

export function resolveCircleCircle(
  a: CircleBody,
  b: CircleBody,
  restitution: number,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distSq = dx * dx + dy * dy;
  const minDist = a.r + b.r;
  if (distSq >= minDist * minDist) return false;

  const dist = Math.sqrt(Math.max(distSq, 1e-6));
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;

  const invMassA = a.mass > 0 ? 1 / a.mass : 0;
  const invMassB = b.mass > 0 ? 1 / b.mass : 0;
  const invSum = invMassA + invMassB;
  if (invSum <= 0) return false;

  // Separate bodies proportionally to inverse mass
  a.x -= nx * overlap * (invMassA / invSum);
  a.y -= ny * overlap * (invMassA / invSum);
  b.x += nx * overlap * (invMassB / invSum);
  b.y += ny * overlap * (invMassB / invSum);

  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlongNormal = rvx * nx + rvy * ny;
  if (velAlongNormal > 0) return true;

  const j = (-(1 + restitution) * velAlongNormal) / invSum;
  a.vx -= j * invMassA * nx;
  a.vy -= j * invMassA * ny;
  b.vx += j * invMassB * nx;
  b.vy += j * invMassB * ny;
  return true;
}

/**
 * Circle vs Axis-Aligned Bounding Box collision test & contact normal.
 */
export function circleVsAABB(
  cx: number,
  cy: number,
  cr: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): { hit: boolean; nx: number; ny: number; penetration: number } {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= cr * cr) {
    return { hit: false, nx: 0, ny: 0, penetration: 0 };
  }
  const dist = Math.sqrt(distSq);
  if (dist > 1e-6) {
    return {
      hit: true,
      nx: dx / dist,
      ny: dy / dist,
      penetration: cr - dist,
    };
  }
  // Center inside rect — pick shallowest exit axis
  const left = cx - rx;
  const right = rx + rw - cx;
  const top = cy - ry;
  const bottom = ry + rh - cy;
  const minPen = Math.min(left, right, top, bottom);
  if (minPen === left) return { hit: true, nx: -1, ny: 0, penetration: cr + left };
  if (minPen === right) return { hit: true, nx: 1, ny: 0, penetration: cr + right };
  if (minPen === top) return { hit: true, nx: 0, ny: -1, penetration: cr + top };
  return { hit: true, nx: 0, ny: 1, penetration: cr + bottom };
}

/**
 * Evaluates whether a lunar/canyon lander touchdown is safe, rough, or crashed.
 */
export interface TouchdownResult {
  status: 'safe' | 'rough' | 'crash';
  scoreMultiplier: number;
  reason: string;
}

export function evaluateLanding(
  vy: number,
  vx: number,
  angleRad: number,
  onPad: boolean,
  padMultiplier = 1,
): TouchdownResult {
  if (!onPad) {
    return { status: 'crash', scoreMultiplier: 0, reason: 'Missed landing pad' };
  }
  const absAngleDeg = Math.abs((angleRad * 180) / Math.PI);
  const speed = Math.hypot(vx, vy);
  if (vy <= 78 && Math.abs(vx) <= 50 && absAngleDeg <= 16) {
    const perfect = vy <= 42 && absAngleDeg <= 8 && speed <= 52;
    return {
      status: 'safe',
      scoreMultiplier: padMultiplier * (perfect ? 1.5 : 1),
      reason: perfect ? 'Textbook touchdown' : 'Safe touchdown',
    };
  }
  if (vy <= 108 && Math.abs(vx) <= 72 && absAngleDeg <= 24) {
    return {
      status: 'rough',
      scoreMultiplier: padMultiplier * 0.6,
      reason: 'Hard landing',
    };
  }
  const reason =
    absAngleDeg > 24
      ? 'Too tilted on impact'
      : vy > 108
        ? 'Vertical speed too high'
        : 'Lateral drift too fast';
  return { status: 'crash', scoreMultiplier: 0, reason };
}

/**
 * Computes ball reflection angle when hitting a paddle, combining
 * hit offset (-1..1) with paddle English (horizontal velocity).
 */
export function computePaddleBounce(
  ballSpeed: number,
  hitOffsetNorm: number,
  paddleVx: number,
  maxAngleRad = Math.PI * 0.36,
): Vec2 {
  const clampedOffset = clamp(hitOffsetNorm, -1, 1);
  const english = clamp(paddleVx / 720, -0.22, 0.22);
  const angle = clamp(clampedOffset * maxAngleRad + english * 0.65, -Math.PI * 0.41, Math.PI * 0.41);
  return {
    x: Math.sin(angle) * ballSpeed,
    y: -Math.cos(angle) * ballSpeed,
  };
}
