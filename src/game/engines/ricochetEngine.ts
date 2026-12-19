import type { EngineCallbacks, GameEngine } from './base';
import type { InputHub } from '../input';
import type { HudSnapshot } from '../types';
import { circleVsAABB, computePaddleBounce, reflectVelocity, clamp } from '../physics';
import { ParticlePool, JuiceController } from '../particles';
import { sound } from '../audio';
import { getBestScore, setBestScore } from '../storage';

const WORLD_W = 1200;
const WORLD_H = 720;
const PADDLE_Y = 650;

interface Brick {
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  kind: 'normal' | 'armor' | 'blast';
  flash: number;
  alive: boolean;
}

interface HazardOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  kind: 'drifter' | 'chaser' | 'shield';
  hp: number;
  flash: number;
}

export class RicochetEngine implements GameEngine {
  private readonly callbacks: EngineCallbacks;
  private readonly particles = new ParticlePool(220);
  private readonly juice = new JuiceController();

  private score = 0;
  private best = 0;
  private wave = 1;
  private ballsLeft = 3;
  private maxBalls = 3;
  private combo = 0;

  private paddle = { x: 600, w: 148, h: 18, vx: 0, smashTimer: 0, smashCooldown: 0 };
  private ball = { x: 600, y: 620, vx: 0, vy: 0, r: 11, stuck: true, smashGlow: 0 };
  private bricks: Brick[] = [];
  private hazards: HazardOrb[] = [];
  private hudTimer = 0;
  private time = 0;
  private gameOverPending = 0;
  private pendingEnd: HudSnapshot | null = null;
  private trail: { x: number; y: number }[] = [];

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.best = getBestScore('ricochet');
  }

  public init(_w: number, _h: number): void {
    this.reset();
  }

  public resize(_w: number, _h: number): void {
    // scaled inside render()
  }

  public reset(): void {
    this.score = 0;
    this.best = getBestScore('ricochet');
    this.wave = 1;
    this.ballsLeft = this.maxBalls;
    this.combo = 0;
    this.gameOverPending = 0;
    this.pendingEnd = null;
    this.particles.clear();
    this.juice.reset();
    this.loadWave(1);
    this.emitHud();
  }

  private loadWave(num: number): void {
    this.wave = num;
    this.bricks = [];
    this.hazards = [];
    this.trail = [];
    this.ball.stuck = true;
    this.ball.smashGlow = 0;
    this.paddle.x = WORLD_W * 0.5;
    this.paddle.vx = 0;
    this.paddle.smashTimer = 0;

    const cols = 10;
    const rows = Math.min(6, 3 + Math.floor((num + 1) / 2));
    const bw = 96;
    const bh = 30;
    const gap = 10;
    const startX = (WORLD_W - (cols * bw + (cols - 1) * gap)) * 0.5;
    const startY = 102;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Leave clean architectural gaps in higher waves
        if (num >= 2 && r === 1 && (c === 3 || c === 6)) continue;
        let kind: Brick['kind'] = 'normal';
        let hp = 1;
        if (r === 0 && num >= 1 && c % 2 === 0) {
          kind = 'armor';
          hp = 2;
        } else if ((r === 2 && (c === 2 || c === 7)) || (num >= 3 && r === 1 && c === 4)) {
          kind = 'blast';
          hp = 1;
        }
        this.bricks.push({
          x: startX + c * (bw + gap),
          y: startY + r * (bh + gap),
          w: bw,
          h: bh,
          hp,
          maxHp: hp,
          kind,
          flash: 0,
          alive: true,
        });
      }
    }

    // Spawn distinct physics hazards starting wave 2
    if (num >= 2) {
      this.hazards.push({
        x: 340,
        y: 350,
        vx: 110 + num * 12,
        vy: 0,
        r: 16,
        kind: 'shield',
        hp: 3,
        flash: 0,
      });
    }
    if (num >= 3) {
      this.hazards.push({
        x: 860,
        y: 390,
        vx: -85,
        vy: 60,
        r: 14,
        kind: 'drifter',
        hp: 2,
        flash: 0,
      });
    }
    if (num >= 4) {
      this.hazards.push({
        x: 600,
        y: 310,
        vx: 95,
        vy: -55,
        r: 15,
        kind: 'chaser',
        hp: 2,
        flash: 0,
      });
    }
  }

  public update(rawDt: number, input: InputHub, active: boolean): void {
    const { simDt } = this.juice.step(rawDt);
    this.time += rawDt;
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

    // Paddle movement with crisp acceleration & momentum English
    let move = 0;
    if (input.isDown('ArrowLeft', 'KeyA')) move -= 1;
    if (input.isDown('ArrowRight', 'KeyD')) move += 1;

    const targetVx = move * 640;
    this.paddle.vx += (targetVx - this.paddle.vx) * Math.min(1, simDt * 18);
    this.paddle.x = clamp(
      this.paddle.x + this.paddle.vx * simDt,
      24 + this.paddle.w * 0.5,
      WORLD_W - 24 - this.paddle.w * 0.5,
    );

    this.paddle.smashTimer = Math.max(0, this.paddle.smashTimer - simDt);
    this.paddle.smashCooldown = Math.max(0, this.paddle.smashCooldown - simDt);
    this.ball.smashGlow = Math.max(0, this.ball.smashGlow - rawDt);

    // Launch or dash-smash
    const actionPressed = input.consumePressed('Space', 'ArrowUp', 'KeyW');
    if (this.ball.stuck) {
      this.ball.x = this.paddle.x;
      this.ball.y = PADDLE_Y - this.paddle.h * 0.5 - this.ball.r - 2;
      if (actionPressed) {
        this.ball.stuck = false;
        const speed = 470 + Math.min(140, (this.wave - 1) * 28);
        const launchAngle = clamp(this.paddle.vx / 900, -0.4, 0.4);
        this.ball.vx = Math.sin(launchAngle) * speed;
        this.ball.vy = -Math.cos(launchAngle) * speed;
        sound.playLaunch();
        this.particles.emit(this.ball.x, this.ball.y, 10, '#F0A83C', { speedMin: 40, speedMax: 150 });
      }
      return;
    }

    if (actionPressed && this.paddle.smashCooldown <= 0) {
      this.paddle.smashTimer = 0.22;
      this.paddle.smashCooldown = 0.48;
      sound.playTick(540);
    }

    // Update hazards
    for (const h of this.hazards) {
      h.flash = Math.max(0, h.flash - rawDt);
      if (h.kind === 'chaser') {
        const dx = this.ball.x - h.x;
        const dy = this.ball.y - h.y;
        const d = Math.hypot(dx, dy) || 1;
        h.vx += (dx / d) * 60 * simDt;
        h.vy += (dy / d) * 45 * simDt;
        const sp = Math.hypot(h.vx, h.vy);
        if (sp > 165) {
          h.vx = (h.vx / sp) * 165;
          h.vy = (h.vy / sp) * 165;
        }
      }
      h.x += h.vx * simDt;
      h.y += h.vy * simDt;
      if (h.x < 50 || h.x > WORLD_W - 50) h.vx *= -1;
      if (h.y < 290 || h.y > 510) h.vy *= -1;
    }

    // Ball motion with 3 sub-steps to prevent high-speed tunneling
    const subSteps = 3;
    const sdt = simDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this.ball.x += this.ball.vx * sdt;
      this.ball.y += this.ball.vy * sdt;

      // Court side/top rails
      if (this.ball.x - this.ball.r < 20) {
        this.ball.x = 20 + this.ball.r;
        this.ball.vx = Math.abs(this.ball.vx);
        sound.playBounce(0.35, 310);
      } else if (this.ball.x + this.ball.r > WORLD_W - 20) {
        this.ball.x = WORLD_W - 20 - this.ball.r;
        this.ball.vx = -Math.abs(this.ball.vx);
        sound.playBounce(0.35, 310);
      }
      if (this.ball.y - this.ball.r < 20) {
        this.ball.y = 20 + this.ball.r;
        this.ball.vy = Math.abs(this.ball.vy);
        sound.playBounce(0.35, 350);
      }

      // Paddle bounce with angle reflection & English + optional Smash!
      const pLeft = this.paddle.x - this.paddle.w * 0.5;
      const pTop = PADDLE_Y - this.paddle.h * 0.5;
      const pHit = circleVsAABB(this.ball.x, this.ball.y, this.ball.r, pLeft, pTop, this.paddle.w, this.paddle.h);
      if (pHit.hit && this.ball.vy > 0) {
        this.ball.y = pTop - this.ball.r;
        const offsetNorm = (this.ball.x - this.paddle.x) / (this.paddle.w * 0.5);
        const baseSpeed = 485 + Math.min(180, (this.wave - 1) * 30);
        const isSmash = this.paddle.smashTimer > 0;
        const outSpeed = isSmash ? baseSpeed * 1.28 : baseSpeed;
        const vel = computePaddleBounce(outSpeed, offsetNorm, this.paddle.vx);
        this.ball.vx = vel.x;
        this.ball.vy = vel.y;
        this.combo = 0;

        if (isSmash) {
          this.ball.smashGlow = 1.1;
          this.paddle.smashTimer = 0;
          sound.playSmash();
          this.juice.addTrauma(0.34);
          this.juice.addHitstop(0.04);
          this.particles.emit(this.ball.x, pTop, 16, '#F0A83C', { angle: -Math.PI * 0.5, spread: 2, speedMin: 60, speedMax: 220 });
        } else {
          sound.playBounce(0.55, 250);
          this.particles.emit(this.ball.x, pTop, 6, '#F4F1E8', { angle: -Math.PI * 0.5, spread: 1.4, speedMin: 30, speedMax: 110 });
        }
      }

      // Bricks
      for (const b of this.bricks) {
        if (!b.alive) continue;
        b.flash = Math.max(0, b.flash - rawDt);
        const hit = circleVsAABB(this.ball.x, this.ball.y, this.ball.r, b.x, b.y, b.w, b.h);
        if (!hit.hit) continue;

        this.ball.x += hit.nx * hit.penetration;
        this.ball.y += hit.ny * hit.penetration;

        const smashPierce = this.ball.smashGlow > 0.25;
        if (!smashPierce || b.kind === 'armor') {
          const refl = reflectVelocity(this.ball.vx, this.ball.vy, hit.nx, hit.ny, 1);
          this.ball.vx = refl.x;
          this.ball.vy = refl.y;
        }

        b.hp -= smashPierce ? 2 : 1;
        b.flash = 0.14;
        this.combo += 1;

        if (b.hp <= 0) {
          b.alive = false;
          this.score += (b.kind === 'armor' ? 180 : 100) * Math.min(4, 1 + Math.floor(this.combo / 4));
          this.best = setBestScore('ricochet', this.score);
          sound.playBumper(this.combo);
          this.juice.addTrauma(b.kind === 'blast' ? 0.5 : 0.16);
          if (b.kind === 'blast') {
            this.juice.addHitstop(0.055);
            this.detonateBlast(b.x + b.w * 0.5, b.y + b.h * 0.5);
          }
          this.particles.emit(b.x + b.w * 0.5, b.y + b.h * 0.5, 14, b.kind === 'blast' ? '#E06044' : '#F0A83C', {
            speedMin: 40, speedMax: 210, shape: 'square',
          });
        } else {
          sound.playBounce(0.6, 420);
          this.particles.emit(b.x + b.w * 0.5, b.y + b.h * 0.5, 6, '#DCE6E2', { speedMin: 30, speedMax: 120 });
        }
        break;
      }

      // Hazards
      for (const h of this.hazards) {
        const dx = this.ball.x - h.x;
        const dy = this.ball.y - h.y;
        const dist = Math.hypot(dx, dy);
        if (dist < this.ball.r + h.r) {
          const nx = dist > 1e-5 ? dx / dist : 0;
          const ny = dist > 1e-5 ? dy / dist : 1;
          this.ball.x = h.x + nx * (this.ball.r + h.r);
          this.ball.y = h.y + ny * (this.ball.r + h.r);
          const refl = reflectVelocity(this.ball.vx, this.ball.vy, nx, ny, 1.05);
          this.ball.vx = refl.x;
          this.ball.vy = refl.y;
          h.flash = 0.15;
          h.hp -= this.ball.smashGlow > 0.25 ? 2 : 1;
          this.score += 120;
          sound.playHeavyImpact(0.45);
          this.particles.emit(h.x, h.y, 10, '#E06044', { speedMin: 40, speedMax: 170 });
        }
      }
      this.hazards = this.hazards.filter((h) => h.hp > 0);
    }

    // Trail
    this.trail.push({ x: this.ball.x, y: this.ball.y });
    if (this.trail.length > 14) this.trail.shift();

    // Check ball drop
    if (this.ball.y > WORLD_H + 30) {
      this.ballsLeft -= 1;
      this.combo = 0;
      sound.playHeavyImpact(0.65);
      this.juice.addTrauma(0.45);
      if (this.ballsLeft <= 0) {
        this.best = setBestScore('ricochet', this.score);
        this.gameOverPending = 0.45;
        this.pendingEnd = {
          ...this.buildHud(),
          outcome: 'defeat',
          outcomeSummary: 'All three court balls lost',
          outcomeStatLabel: 'Wave Reached',
          outcomeStatValue: String(this.wave),
        };
      } else {
        this.ball.stuck = true;
        this.ball.smashGlow = 0;
        this.trail = [];
      }
      this.emitHud();
    }

    // Wave clear
    if (this.bricks.every((b) => !b.alive)) {
      this.score += 600 * this.wave;
      this.best = setBestScore('ricochet', this.score);
      sound.playVictory();
      this.loadWave(this.wave + 1);
      this.emitHud();
    }

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private detonateBlast(cx: number, cy: number): void {
    this.particles.emit(cx, cy, 1, '#E06044', { speedMin: 0, speedMax: 1, sizeMin: 40, sizeMax: 44, lifeMin: 0.35, lifeMax: 0.4, shape: 'ring' });
    for (const b of this.bricks) {
      if (!b.alive) continue;
      if (Math.hypot(b.x + b.w * 0.5 - cx, b.y + b.h * 0.5 - cy) < 145) {
        b.alive = false;
        this.score += 120;
        this.particles.emit(b.x + b.w * 0.5, b.y + b.h * 0.5, 10, '#F0A83C', { speedMin: 40, speedMax: 180, shape: 'square' });
      }
    }
  }

  private buildHud(): HudSnapshot {
    const bricksLeft = this.bricks.filter((b) => b.alive).length;
    return {
      score: Math.round(this.score),
      best: Math.round(this.best),
      levelLabel: 'WAVE',
      levelValue: this.wave,
      pipsCurrent: this.ballsLeft,
      pipsMax: this.maxBalls,
      pipsKind: 'ball',
      secondaryLabel: 'TILES',
      secondaryValue: String(bricksLeft),
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.buildHud());
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Rich tournament olive-felt backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#142820');
    bg.addColorStop(1, '#1E3D31');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min((width * 0.94) / WORLD_W, (height * 0.85) / WORLD_H);
    const offsetX = (width - WORLD_W * scale) * 0.5;
    const offsetY = (height - WORLD_H * scale) * 0.5 + 14;
    const { ox, oy } = this.juice;

    ctx.save();
    ctx.translate(offsetX + ox, offsetY + oy);
    ctx.scale(scale, scale);

    // Court boundary lines
    ctx.strokeStyle = 'rgba(244, 241, 232, 0.25)';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, WORLD_W - 40, WORLD_H + 10);

    // Center court markings
    ctx.strokeStyle = 'rgba(244, 241, 232, 0.1)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 480);
    ctx.lineTo(WORLD_W - 20, 480);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(WORLD_W * 0.5, 480, 68, 0, Math.PI * 2);
    ctx.stroke();

    // Bricks
    for (const b of this.bricks) {
      if (!b.alive) continue;
      if (b.flash > 0) {
        ctx.fillStyle = '#FFFFFF';
      } else if (b.kind === 'blast') {
        ctx.fillStyle = '#D95436';
      } else if (b.kind === 'armor') {
        ctx.fillStyle = b.hp === 2 ? '#C5D3CD' : '#859C93';
      } else {
        ctx.fillStyle = '#E6B24C';
      }
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 5);
      ctx.fill();
      ctx.strokeStyle = '#10211A';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (b.kind === 'blast' && b.flash <= 0) {
        ctx.fillStyle = '#FFF3E4';
        ctx.beginPath();
        ctx.arc(b.x + b.w * 0.5, b.y + b.h * 0.5, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'armor' && b.hp === 2 && b.flash <= 0) {
        ctx.strokeStyle = 'rgba(16,33,26,0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x + 6, b.y + 6, b.w - 12, b.h - 12);
      }
    }

    // Hazards
    for (const h of this.hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.fillStyle = h.flash > 0 ? '#FFFFFF' : h.kind === 'chaser' ? '#D95436' : h.kind === 'drifter' ? '#5AB8A8' : '#3C5460';
      ctx.strokeStyle = '#0E1C17';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, h.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F4F1E8';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Ball motion trail
    for (let i = 0; i < this.trail.length; i++) {
      const t = i / this.trail.length;
      ctx.fillStyle = this.ball.smashGlow > 0.2 ? `rgba(240,168,60,${t * 0.55})` : `rgba(244,241,232,${t * 0.3})`;
      ctx.beginPath();
      ctx.arc(this.trail[i].x, this.trail[i].y, this.ball.r * (0.35 + t * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }

    // Launch prompt on court when ball is held
    if (this.ball.stuck) {
      ctx.fillStyle = 'rgba(244,241,232,0.72)';
      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('PRESS SPACE TO SERVE', this.ball.x, this.ball.y - 34);
    }

    // Paddle (walnut & cream striker with smash snap offset!)
    const snapY = this.paddle.smashTimer > 0 ? -9 : 0;
    ctx.save();
    ctx.translate(this.paddle.x, PADDLE_Y + snapY);
    ctx.fillStyle = this.paddle.smashTimer > 0 ? '#F0A83C' : '#F4F1E8';
    ctx.strokeStyle = '#0E1C17';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-this.paddle.w * 0.5, -this.paddle.h * 0.5, this.paddle.w, this.paddle.h, 8);
    ctx.fill();
    ctx.stroke();

    // Brass center sweet-spot stripe
    ctx.fillStyle = '#D95436';
    ctx.fillRect(-16, -this.paddle.h * 0.5 + 3, 32, this.paddle.h - 6);
    ctx.restore();

    // Ball
    ctx.fillStyle = this.ball.smashGlow > 0.2 ? '#F0A83C' : '#FFFFFF';
    ctx.strokeStyle = '#0E1C17';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(this.ball.x, this.ball.y, this.ball.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    this.particles.render(ctx);
    ctx.restore();
  }

  public destroy(): void {
    this.particles.clear();
  }
}
