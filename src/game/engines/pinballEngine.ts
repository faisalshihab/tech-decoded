import type { EngineCallbacks, GameEngine } from './base';
import type { InputHub } from '../input';
import type { HudSnapshot } from '../types';
import { closestPointOnSegment, reflectVelocity, clamp } from '../physics';
import { ParticlePool, JuiceController } from '../particles';
import { sound } from '../audio';
import { getBestScore, setBestScore } from '../storage';

// Portrait pinball cabinet scaled cleanly into any viewport
const TABLE_W = 540;
const TABLE_H = 820;
const BALL_R = 13;
const GRAVITY = 720;

interface WallSeg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  restitution?: number;
  kicker?: number;
  color?: string;
}

interface Bumper {
  x: number;
  y: number;
  r: number;
  points: number;
  flash: number;
  scale: number;
  color: string;
}

interface DropTarget {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  hit: boolean;
  flash: number;
}

interface Flipper {
  px: number;
  py: number;
  len: number;
  restAngle: number;
  activeAngle: number;
  angle: number;
  omega: number;
  side: 'left' | 'right';
}

export class PinballEngine implements GameEngine {
  private readonly callbacks: EngineCallbacks;
  private readonly particles = new ParticlePool(200);
  private readonly juice = new JuiceController();

  private score = 0;
  private best = 0;
  private multiplier = 1;
  private ballsLeft = 3;
  private maxBalls = 3;
  private combo = 0;
  private comboTimer = 0;

  private ball = { x: 498, y: 720, vx: 0, vy: 0, inLane: true };
  private plungerCharge = 0;
  private plungerHeld = false;
  private tilt = 0;
  private tilted = false;
  private nudgeCooldown = 0;
  private hudTimer = 0;
  private ballSaveTimer = 0;
  private gameOverPending = 0;
  private pendingEnd: HudSnapshot | null = null;
  private prevLeftHeld = false;
  private prevRightHeld = false;

  private walls: WallSeg[] = [];
  private bumpers: Bumper[] = [];
  private targets: DropTarget[] = [];
  private flippers: Flipper[] = [];

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.best = getBestScore('pinball');
    this.buildTable();
  }

  private buildTable(): void {
    this.walls = [
      // Outer cabinet frame (meets arch seamlessly at y=190)
      { ax: 28, ay: 190, bx: 28, by: 670, restitution: 0.55 },
      { ax: 516, ay: 190, bx: 516, by: 790, restitution: 0.55 },
      // Curved top arch (approximated with smooth segments)
      ...this.makeArc(272, 190, 244, 174, 0, Math.PI, 20, 0.5),
      // Shooter lane inner divider
      { ax: 472, ay: 220, bx: 472, by: 790, restitution: 0.5 },
      // Floor of shooter lane
      { ax: 472, ay: 790, bx: 516, by: 790, restitution: 0.25 },
      // Left & right drain funnels
      { ax: 28, ay: 670, bx: 158, by: 725, restitution: 0.55 },
      { ax: 472, ay: 670, bx: 342, by: 725, restitution: 0.55 },
      // Slingshot kickers
      { ax: 82, ay: 525, bx: 82, by: 615, restitution: 0.7 },
      { ax: 82, ay: 615, bx: 142, by: 650, restitution: 0.7 },
      { ax: 82, ay: 525, bx: 142, by: 650, restitution: 1.05, kicker: 360, color: '#EC5B3A' },
      { ax: 418, ay: 525, bx: 418, by: 615, restitution: 0.7 },
      { ax: 418, ay: 615, bx: 358, by: 650, restitution: 0.7 },
      { ax: 418, ay: 525, bx: 358, by: 650, restitution: 1.05, kicker: 360, color: '#EC5B3A' },
      // Upper guide rails
      { ax: 64, ay: 250, bx: 120, by: 318, restitution: 0.65 },
      { ax: 436, ay: 250, bx: 380, by: 318, restitution: 0.65 },
    ];

    this.bumpers = [
      { x: 250, y: 235, r: 30, points: 150, flash: 0, scale: 1, color: '#EC5B3A' },
      { x: 165, y: 315, r: 27, points: 120, flash: 0, scale: 1, color: '#0E5B6B' },
      { x: 335, y: 315, r: 27, points: 120, flash: 0, scale: 1, color: '#0E5B6B' },
      { x: 250, y: 395, r: 25, points: 180, flash: 0, scale: 1, color: '#E8A83E' },
    ];

    this.targets = [
      { ax: 195, ay: 128, bx: 235, by: 128, hit: false, flash: 0 },
      { ax: 248, ay: 122, bx: 288, by: 122, hit: false, flash: 0 },
      { ax: 301, ay: 128, bx: 341, by: 128, hit: false, flash: 0 },
    ];

    this.flippers = [
      { px: 152, py: 725, len: 82, restAngle: 0.44, activeAngle: -0.56, angle: 0.44, omega: 0, side: 'left' },
      { px: 348, py: 725, len: 82, restAngle: Math.PI - 0.44, activeAngle: Math.PI + 0.56, angle: Math.PI - 0.44, omega: 0, side: 'right' },
    ];
  }

  private makeArc(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    startA: number,
    endA: number,
    steps: number,
    restitution: number,
  ): WallSeg[] {
    const segs: WallSeg[] = [];
    for (let i = 0; i < steps; i++) {
      const a0 = startA + ((endA - startA) * i) / steps;
      const a1 = startA + ((endA - startA) * (i + 1)) / steps;
      segs.push({
        ax: cx + Math.cos(a0) * rx,
        ay: cy - Math.sin(a0) * ry,
        bx: cx + Math.cos(a1) * rx,
        by: cy - Math.sin(a1) * ry,
        restitution,
      });
    }
    return segs;
  }

  public init(_w: number, _h: number): void {
    this.reset();
  }

  public resize(_w: number, _h: number): void {
    // scaled inside render
  }

  public reset(): void {
    this.score = 0;
    this.best = getBestScore('pinball');
    this.multiplier = 1;
    this.ballsLeft = this.maxBalls;
    this.combo = 0;
    this.comboTimer = 0;
    this.tilt = 0;
    this.tilted = false;
    this.gameOverPending = 0;
    this.pendingEnd = null;
    this.particles.clear();
    this.juice.reset();
    this.targets.forEach((t) => {
      t.hit = false;
      t.flash = 0;
    });
    this.spawnBall();
    this.emitHud();
  }

  private spawnBall(): void {
    this.ball = { x: 494, y: 740, vx: 0, vy: 0, inLane: true };
    this.plungerCharge = 0;
    this.ballSaveTimer = 0;
    this.tilt = 0;
    this.tilted = false;
  }

  public update(rawDt: number, input: InputHub, active: boolean): void {
    const { simDt } = this.juice.step(rawDt);
    this.particles.update(rawDt);

    if (!active) return;

    if (this.gameOverPending > 0) {
      this.gameOverPending -= rawDt;
      if (this.gameOverPending <= 0 && this.pendingEnd) {
        sound.playDefeat();
        this.callbacks.onGameOver(this.pendingEnd);
        this.pendingEnd = null;
      }
      return;
    }

    if (simDt <= 0) return;

    // Decay timers
    this.comboTimer = Math.max(0, this.comboTimer - simDt);
    if (this.comboTimer <= 0) this.combo = 0;
    this.nudgeCooldown = Math.max(0, this.nudgeCooldown - simDt);
    this.tilt = Math.max(0, this.tilt - 0.14 * simDt);
    if (this.tilt < 0.35) this.tilted = false;
    this.ballSaveTimer = Math.max(0, this.ballSaveTimer - simDt);

    for (const b of this.bumpers) {
      b.flash = Math.max(0, b.flash - rawDt);
      b.scale += (1 - b.scale) * Math.min(1, rawDt * 18);
    }
    for (const t of this.targets) {
      t.flash = Math.max(0, t.flash - rawDt);
    }

    // Flipper controls
    const leftHeld = !this.tilted && input.isDown('KeyZ', 'ArrowLeft', 'KeyA');
    const rightHeld = !this.tilted && input.isDown('Slash', 'ArrowRight', 'KeyD');
    if (leftHeld && !this.prevLeftHeld) sound.playFlipper();
    if (rightHeld && !this.prevRightHeld) sound.playFlipper();
    this.prevLeftHeld = leftHeld;
    this.prevRightHeld = rightHeld;

    // Plunger controls
    const launchHeld = input.isDown('Space', 'ArrowDown', 'KeyS');
    if (this.ball.inLane && this.ball.y > 700) {
      if (launchHeld) {
        this.plungerHeld = true;
        this.plungerCharge = clamp(this.plungerCharge + 1.25 * simDt, 0, 1);
      } else if (this.plungerHeld) {
        this.plungerHeld = false;
        const speed = 780 + this.plungerCharge * 480;
        this.ball.vy = -speed;
        this.ball.vx = -6 - Math.random() * 14;
        this.plungerCharge = 0;
        this.ballSaveTimer = 7.0;
        sound.playLaunch();
        this.juice.addTrauma(0.2);
      }
    }

    // Table nudge (Shift)
    if (input.consumePressed('ShiftLeft', 'ShiftRight') && !this.ball.inLane && this.nudgeCooldown <= 0 && !this.tilted) {
      this.nudgeCooldown = 0.45;
      this.tilt = Math.min(1, this.tilt + 0.38);
      const dir = leftHeld ? 1 : rightHeld ? -1 : Math.random() < 0.5 ? 1 : -1;
      this.ball.vx += dir * 135;
      this.ball.vy -= 95;
      this.juice.addTrauma(0.28);
      sound.playHeavyImpact(0.35);
      if (this.tilt >= 0.99) {
        this.tilted = true;
        sound.playDefeat();
      }
    }

    // Sub-step physics for rock-solid flipper & wall collisions (no tunneling!)
    const subSteps = 6;
    const sdt = simDt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      // Update flippers
      for (const f of this.flippers) {
        const target = f.side === 'left' ? (leftHeld ? f.activeAngle : f.restAngle) : rightHeld ? f.activeAngle : f.restAngle;
        const speed = (f.side === 'left' ? leftHeld : rightHeld) ? 18.5 : 12.5;
        const prev = f.angle;
        const diff = target - f.angle;
        const maxStep = speed * sdt;
        if (Math.abs(diff) <= maxStep) f.angle = target;
        else f.angle += Math.sign(diff) * maxStep;
        f.omega = (f.angle - prev) / sdt;
      }

      // Gravity & velocity integration
      if (!(this.ball.inLane && this.ball.y >= 740 && Math.abs(this.ball.vy) < 4)) {
        this.ball.vy += GRAVITY * sdt;
      }
      this.ball.x += this.ball.vx * sdt;
      this.ball.y += this.ball.vy * sdt;

      // Track shooter lane exit
      if (this.ball.inLane && this.ball.x < 462) {
        this.ball.inLane = false;
      }

      // Prevent re-entering shooter lane at the top gate
      if (!this.ball.inLane && this.ball.x + BALL_R > 472 && this.ball.y < 230) {
        this.ball.x = 472 - BALL_R;
        this.ball.vx = -Math.abs(this.ball.vx) * 0.65;
      }

      // Static walls & slingshots
      for (const w of this.walls) {
        const cp = closestPointOnSegment(this.ball.x, this.ball.y, w.ax, w.ay, w.bx, w.by);
        const dx = this.ball.x - cp.x;
        const dy = this.ball.y - cp.y;
        const dist = Math.hypot(dx, dy);
        if (dist < BALL_R) {
          const nx = dist > 1e-5 ? dx / dist : 0;
          const ny = dist > 1e-5 ? dy / dist : -1;
          this.ball.x = cp.x + nx * BALL_R;
          this.ball.y = cp.y + ny * BALL_R;
          const refl = reflectVelocity(this.ball.vx, this.ball.vy, nx, ny, w.restitution ?? 0.6);
          this.ball.vx = refl.x;
          this.ball.vy = refl.y;
          if (w.kicker) {
            this.ball.vx += nx * w.kicker;
            this.ball.vy += ny * w.kicker;
            this.addScore(80);
            sound.playBumper(this.combo);
            this.juice.addTrauma(0.22);
            this.particles.emit(cp.x, cp.y, 10, '#EC5B3A', { speedMin: 50, speedMax: 180 });
          }
        }
      }

      // Flippers (with rotational tangential impulse!)
      for (const f of this.flippers) {
        const bx = f.px + Math.cos(f.angle) * f.len;
        const by = f.py + Math.sin(f.angle) * f.len;
        const cp = closestPointOnSegment(this.ball.x, this.ball.y, f.px, f.py, bx, by);
        const dx = this.ball.x - cp.x;
        const dy = this.ball.y - cp.y;
        const dist = Math.hypot(dx, dy);
        const flipperR = 9;
        if (dist < BALL_R + flipperR) {
          const nx = dist > 1e-5 ? dx / dist : 0;
          const ny = dist > 1e-5 ? dy / dist : -1;
          this.ball.x = cp.x + nx * (BALL_R + flipperR);
          this.ball.y = cp.y + ny * (BALL_R + flipperR);

          // Tangential velocity of flipper at hit point
          const rx = cp.x - f.px;
          const ry = cp.y - f.py;
          const fvx = -f.omega * ry;
          const fvy = f.omega * rx;

          const relVx = this.ball.vx - fvx;
          const relVy = this.ball.vy - fvy;
          const vn = relVx * nx + relVy * ny;
          if (vn < 0) {
            const e = Math.abs(f.omega) > 2 ? 0.85 : 0.45;
            this.ball.vx = fvx + (relVx - (1 + e) * vn * nx);
            this.ball.vy = fvy + (relVy - (1 + e) * vn * ny);
            // Extra crisp snap upward on active swing
            if (Math.abs(f.omega) > 5 && fvy < -40) {
              this.ball.vy = Math.min(this.ball.vy, -640 - cp.t * 280);
              sound.playBounce(0.7, 340);
              this.particles.emit(cp.x, cp.y, 7, '#F6F9FA', { speedMin: 40, speedMax: 140 });
            }
          }
        }
      }

      // Bumpers
      for (const b of this.bumpers) {
        const dx = this.ball.x - b.x;
        const dy = this.ball.y - b.y;
        const dist = Math.hypot(dx, dy);
        if (dist < BALL_R + b.r) {
          const nx = dist > 1e-5 ? dx / dist : 0;
          const ny = dist > 1e-5 ? dy / dist : -1;
          this.ball.x = b.x + nx * (BALL_R + b.r);
          this.ball.y = b.y + ny * (BALL_R + b.r);
          const launchSpd = Math.max(540, Math.hypot(this.ball.vx, this.ball.vy) * 1.05);
          this.ball.vx = nx * launchSpd;
          this.ball.vy = ny * launchSpd;

          b.flash = 0.16;
          b.scale = 1.24;
          this.combo = Math.min(12, this.combo + 1);
          this.comboTimer = 3.2;
          this.addScore(b.points);
          sound.playBumper(this.combo);
          this.juice.addTrauma(0.24);
          this.juice.addHitstop(0.025);
          this.particles.emit(b.x + nx * b.r, b.y + ny * b.r, 12, b.color, { speedMin: 60, speedMax: 220 });
          this.particles.emit(b.x, b.y, 1, '#FFFFFF', { speedMin: 0, speedMax: 1, sizeMin: b.r * 0.9, sizeMax: b.r, lifeMin: 0.25, lifeMax: 0.3, shape: 'ring' });
        }
      }

      // Drop targets
      for (const t of this.targets) {
        if (t.hit) continue;
        const cp = closestPointOnSegment(this.ball.x, this.ball.y, t.ax, t.ay, t.bx, t.by);
        const dx = this.ball.x - cp.x;
        const dy = this.ball.y - cp.y;
        const dist = Math.hypot(dx, dy);
        if (dist < BALL_R + 5) {
          const nx = dist > 1e-5 ? dx / dist : 0;
          const ny = dist > 1e-5 ? dy / dist : 1;
          const refl = reflectVelocity(this.ball.vx, this.ball.vy, nx, ny, 0.8);
          this.ball.vx = refl.x;
          this.ball.vy = refl.y;
          t.hit = true;
          t.flash = 0.25;
          this.addScore(350);
          sound.playPickup(this.targets.filter((x) => x.hit).length);
          this.particles.emit(cp.x, cp.y, 12, '#EC5B3A', { speedMin: 40, speedMax: 160 });

          if (this.targets.every((x) => x.hit)) {
            this.multiplier = Math.min(6, this.multiplier + 1);
            this.addScore(1000);
            sound.playVictory();
            setTimeout(() => {
              this.targets.forEach((x) => {
                x.hit = false;
              });
            }, 900);
          }
        }
      }

      // Gentle max speed cap
      const sp = Math.hypot(this.ball.vx, this.ball.vy);
      if (sp > 1250) {
        this.ball.vx = (this.ball.vx / sp) * 1250;
        this.ball.vy = (this.ball.vy / sp) * 1250;
      }
    }

    // Check drain
    if (!this.ball.inLane && this.ball.y > TABLE_H + 34) {
      if (this.ballSaveTimer > 0) {
        // Free ball save!
        this.spawnBall();
        this.ball.vy = -1020;
        this.ball.vx = -10;
        sound.playPickup(4);
      } else {
        this.ballsLeft -= 1;
        sound.playHeavyImpact(0.6);
        this.juice.addTrauma(0.4);
        if (this.ballsLeft <= 0) {
          this.best = setBestScore('pinball', this.score);
          this.gameOverPending = 0.45;
          this.pendingEnd = {
            ...this.buildHud(),
            outcome: 'defeat',
            outcomeSummary: 'All three alpine balls drained',
            outcomeStatLabel: 'Peak Mult',
            outcomeStatValue: `x${this.multiplier}`,
          };
        } else {
          this.spawnBall();
        }
      }
      this.emitHud();
    }

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private addScore(base: number): void {
    this.score += base * this.multiplier;
    this.best = setBestScore('pinball', this.score);
  }

  private buildHud(): HudSnapshot {
    return {
      score: Math.round(this.score),
      best: Math.round(this.best),
      levelLabel: 'MULT',
      levelValue: this.multiplier,
      pipsCurrent: this.ballsLeft,
      pipsMax: this.maxBalls,
      pipsKind: 'ball',
      meterLabel: this.tilted ? 'TILT!' : this.ball.inLane ? 'LAUNCH' : 'TILT',
      meterValue: this.ball.inLane ? this.plungerCharge : this.tilt,
      meterCritical: this.tilted || this.tilt > 0.72,
      secondaryLabel: this.ballSaveTimer > 0 ? 'SAVE' : 'COMBO',
      secondaryValue: this.ballSaveTimer > 0 ? `${Math.ceil(this.ballSaveTimer)}s` : `x${Math.max(1, this.combo)}`,
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.buildHud());
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Deep fjord backdrop framing the upright alpine table
    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, '#0C2531');
    bg.addColorStop(1, '#143B4D');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min((width * 0.90) / TABLE_W, (height * 0.89) / TABLE_H);
    const offsetX = (width - TABLE_W * scale) * 0.5;
    const offsetY = (height - TABLE_H * scale) * 0.5 - 12;
    const { ox, oy } = this.juice;

    ctx.save();
    ctx.translate(offsetX + ox, offsetY + oy);
    ctx.scale(scale, scale);

    // Table cabinet body
    ctx.fillStyle = '#0D3442';
    ctx.beginPath();
    ctx.roundRect(10, -2, TABLE_W - 20, TABLE_H + 4, 24);
    ctx.fill();

    // Inner alpine ice surface
    const playGrad = ctx.createLinearGradient(0, 20, 0, TABLE_H);
    playGrad.addColorStop(0, '#C7E2EA');
    playGrad.addColorStop(1, '#E6F2F5');
    ctx.fillStyle = playGrad;
    ctx.beginPath();
    ctx.roundRect(24, 14, TABLE_W - 48, TABLE_H - 22, 18);
    ctx.fill();

    // Decorative glacier chevrons etched onto table surface
    ctx.strokeStyle = 'rgba(13, 52, 66, 0.1)';
    ctx.lineWidth = 4;
    for (let y = 440; y <= 620; y += 60) {
      ctx.beginPath();
      ctx.moveTo(185, y + 26);
      ctx.lineTo(250, y);
      ctx.lineTo(315, y + 26);
      ctx.stroke();
    }

    // Center alpine ring emblem
    ctx.strokeStyle = 'rgba(14, 91, 107, 0.2)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(250, 520, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#0E5B6B';
    ctx.font = '700 22px "Bricolage Grotesque", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`x${this.multiplier}`, 250, 520);

    // Slingshot filled triangles
    ctx.fillStyle = 'rgba(13, 52, 66, 0.14)';
    ctx.beginPath();
    ctx.moveTo(82, 525);
    ctx.lineTo(82, 615);
    ctx.lineTo(142, 650);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(418, 525);
    ctx.lineTo(418, 615);
    ctx.lineTo(358, 650);
    ctx.closePath();
    ctx.fill();

    // Walls & kickers
    for (const w of this.walls) {
      ctx.strokeStyle = w.color ?? '#0D3442';
      ctx.lineWidth = w.kicker ? 8 : 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(w.ax, w.ay);
      ctx.lineTo(w.bx, w.by);
      ctx.stroke();
    }

    // Drop targets
    for (const t of this.targets) {
      ctx.strokeStyle = t.hit ? 'rgba(13,52,66,0.2)' : '#EC5B3A';
      ctx.lineWidth = t.hit ? 4 : 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(t.ax, t.ay);
      ctx.lineTo(t.bx, t.by);
      ctx.stroke();
    }

    // Bumpers with crisp inner crosshair detail
    for (const b of this.bumpers) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(b.scale, b.scale);
      ctx.fillStyle = b.flash > 0 ? '#FFFFFF' : b.color;
      ctx.strokeStyle = '#0B232C';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F6F9FA';
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(0, 0, b.r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Plunger spring in shooter lane
    const springTop = 754 + this.plungerCharge * 30;
    ctx.fillStyle = '#EC5B3A';
    ctx.fillRect(480, springTop, 28, 12);
    ctx.strokeStyle = '#0D3442';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(494, springTop + 12);
    ctx.lineTo(494, 790);
    ctx.stroke();

    // Prompt in lane
    if (this.ball.inLane && this.ball.y > 680) {
      ctx.fillStyle = '#0D3442';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HOLD SPACE', 250, 620);
    }

    // Flippers
    for (const f of this.flippers) {
      const bx = f.px + Math.cos(f.angle) * f.len;
      const by = f.py + Math.sin(f.angle) * f.len;
      ctx.strokeStyle = '#0B232C';
      ctx.lineWidth = 22;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(f.px, f.py);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.strokeStyle = '#EC5B3A';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(f.px, f.py);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.fillStyle = '#F6F9FA';
      ctx.beginPath();
      ctx.arc(f.px, f.py, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Chrome ball
    ctx.save();
    ctx.translate(this.ball.x, this.ball.y);
    ctx.fillStyle = '#1E2C36';
    ctx.beginPath();
    ctx.arc(2, 3, BALL_R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13,52,66,0.22)';
    ctx.fill();

    const bGrad = ctx.createRadialGradient(-4, -5, 2, 0, 0, BALL_R);
    bGrad.addColorStop(0, '#FFFFFF');
    bGrad.addColorStop(0.4, '#C8D6DC');
    bGrad.addColorStop(1, '#3D525E');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.arc(0, 0, BALL_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0B232C';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    this.particles.render(ctx);
    ctx.restore();
  }

  public destroy(): void {
    this.particles.clear();
  }
}
