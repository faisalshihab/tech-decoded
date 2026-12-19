import type { EngineCallbacks, GameEngine } from './base';
import type { InputHub } from '../input';
import type { HudSnapshot } from '../types';
import { stepPendulum, pendulumBobPosition, circleVsAABB, clamp } from '../physics';
import { ParticlePool, JuiceController } from '../particles';
import { sound } from '../audio';
import { getBestScore, setBestScore } from '../storage';

const WORLD_W = 1200;
const WORLD_H = 720;
const FLOOR_Y = 635;
const PIVOT_X = 285;
const PIVOT_Y = 98;
const GRAVITY = 880;

interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  kind: 'timber' | 'stone' | 'target';
  mass: number;
  hp: number;
  alive: boolean;
  flash: number;
  knocked: boolean;
}

export class PendulumEngine implements GameEngine {
  private readonly callbacks: EngineCallbacks;
  private readonly particles = new ParticlePool(200);
  private readonly juice = new JuiceController();

  private score = 0;
  private best = 0;
  private stage = 1;
  private shotsLeft = 5;
  private maxShots = 5;
  private blocks: Block[] = [];

  private angle = -0.58;
  private omega = 0;
  private ropeLen = 290;
  private ballMode: 'attached' | 'flight' | 'settling' = 'attached';
  private ball = { x: 0, y: 0, vx: 0, vy: 0, r: 22 };
  private settleTimer = 0;
  private stageClearDelay = 0;
  private hudTimer = 0;
  private time = 0;
  private pendingEnd: HudSnapshot | null = null;
  private gameOverPending = 0;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.best = getBestScore('pendulum');
  }

  public init(_w: number, _h: number): void {
    this.reset();
  }

  public resize(_w: number, _h: number): void {
    // scaled inside render()
  }

  public reset(): void {
    this.score = 0;
    this.best = getBestScore('pendulum');
    this.stage = 1;
    this.gameOverPending = 0;
    this.pendingEnd = null;
    this.stageClearDelay = 0;
    this.particles.clear();
    this.juice.reset();
    this.loadStage(1);
    this.emitHud();
  }

  private reloadBall(): void {
    this.ballMode = 'attached';
    this.angle = -0.62;
    this.omega = 0;
    this.ropeLen = 290;
    const b = pendulumBobPosition(PIVOT_X, PIVOT_Y, this.angle, this.omega, this.ropeLen);
    this.ball.x = b.x;
    this.ball.y = b.y;
    this.ball.vx = 0;
    this.ball.vy = 0;
  }

  private addBlock(x: number, y: number, w: number, h: number, kind: Block['kind']): void {
    const mass = kind === 'stone' ? 3.2 : kind === 'target' ? 1.15 : 1.5;
    const hp = kind === 'stone' ? 3 : 1;
    this.blocks.push({ x, y, w, h, vx: 0, vy: 0, kind, mass, hp, alive: true, flash: 0, knocked: false });
  }

  private loadStage(num: number): void {
    this.stage = num;
    this.blocks = [];
    this.stageClearDelay = 0;
    const layout = (num - 1) % 4;
    this.maxShots = layout === 3 ? 6 : 5;
    this.shotsLeft = this.maxShots;

    const base = 710;
    if (layout === 0) {
      // Classic two-column timber gatehouse
      this.addBlock(base, FLOOR_Y - 110, 34, 110, 'timber');
      this.addBlock(base + 140, FLOOR_Y - 110, 34, 110, 'timber');
      this.addBlock(base - 8, FLOOR_Y - 138, 190, 28, 'timber');
      this.addBlock(base + 62, FLOOR_Y - 52, 50, 52, 'target');
      this.addBlock(base + 18, FLOOR_Y - 190, 48, 52, 'target');
      this.addBlock(base + 106, FLOOR_Y - 190, 48, 52, 'target');
      this.addBlock(base + 225, FLOOR_Y - 90, 38, 90, 'stone');
      this.addBlock(base + 275, FLOOR_Y - 52, 50, 52, 'target');
    } else if (layout === 1) {
      // Stepped pyramid with stone bunker
      this.addBlock(base - 20, FLOOR_Y - 80, 36, 80, 'stone');
      this.addBlock(base + 30, FLOOR_Y - 52, 52, 52, 'target');
      this.addBlock(base + 96, FLOOR_Y - 110, 32, 110, 'timber');
      this.addBlock(base + 210, FLOOR_Y - 110, 32, 110, 'timber');
      this.addBlock(base + 88, FLOOR_Y - 138, 162, 28, 'timber');
      this.addBlock(base + 140, FLOOR_Y - 52, 52, 52, 'target');
      this.addBlock(base + 140, FLOOR_Y - 190, 52, 52, 'target');
      this.addBlock(base + 275, FLOOR_Y - 125, 36, 125, 'timber');
      this.addBlock(base + 266, FLOOR_Y - 177, 54, 52, 'target');
    } else if (layout === 2) {
      // Twin towers linked by bridge
      this.addBlock(base - 10, FLOOR_Y - 120, 30, 120, 'timber');
      this.addBlock(base + 80, FLOOR_Y - 120, 30, 120, 'timber');
      this.addBlock(base - 16, FLOOR_Y - 146, 132, 26, 'stone');
      this.addBlock(base + 26, FLOOR_Y - 52, 48, 52, 'target');
      this.addBlock(base + 205, FLOOR_Y - 140, 32, 140, 'timber');
      this.addBlock(base + 300, FLOOR_Y - 140, 32, 140, 'timber');
      this.addBlock(base + 198, FLOOR_Y - 166, 142, 26, 'timber');
      this.addBlock(base + 245, FLOOR_Y - 52, 48, 52, 'target');
      this.addBlock(base + 245, FLOOR_Y - 218, 48, 52, 'target');
      this.addBlock(base + 130, FLOOR_Y - 200, 50, 52, 'target');
    } else {
      // Fortress wall
      this.addBlock(base - 30, FLOOR_Y - 95, 38, 95, 'stone');
      this.addBlock(base + 25, FLOOR_Y - 115, 32, 115, 'timber');
      this.addBlock(base + 135, FLOOR_Y - 115, 32, 115, 'timber');
      this.addBlock(base + 18, FLOOR_Y - 141, 156, 26, 'stone');
      this.addBlock(base + 70, FLOOR_Y - 52, 50, 52, 'target');
      this.addBlock(base + 35, FLOOR_Y - 210, 48, 52, 'target');
      this.addBlock(base + 110, FLOOR_Y - 210, 48, 52, 'target');
      this.addBlock(base + 215, FLOOR_Y - 125, 34, 125, 'stone');
      this.addBlock(base + 268, FLOOR_Y - 52, 50, 52, 'target');
      this.addBlock(base + 268, FLOOR_Y - 106, 50, 52, 'target');
    }

    this.reloadBall();
  }

  private remainingTargets(): number {
    let n = 0;
    for (const b of this.blocks) {
      if (b.kind === 'target' && b.alive) n++;
    }
    return n;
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

    // 1. Pendulum or ballistic ball motion
    if (this.ballMode === 'attached') {
      let drive = 0;
      if (input.isDown('ArrowRight', 'KeyD')) drive += 6.2;
      if (input.isDown('ArrowLeft', 'KeyA')) drive -= 6.2;

      if (input.isDown('ArrowUp', 'KeyW')) {
        this.ropeLen = clamp(this.ropeLen - 175 * simDt, 165, 395);
      }
      if (input.isDown('ArrowDown', 'KeyS')) {
        this.ropeLen = clamp(this.ropeLen + 175 * simDt, 165, 395);
      }

      const next = stepPendulum(this.angle, this.omega, this.ropeLen, GRAVITY, drive, 0.28, simDt);
      this.angle = next.angle;
      this.omega = next.omega;

      const bob = pendulumBobPosition(PIVOT_X, PIVOT_Y, this.angle, this.omega, this.ropeLen);
      this.ball.x = bob.x;
      this.ball.y = bob.y;
      this.ball.vx = bob.vx;
      this.ball.vy = bob.vy;

      if (input.consumePressed('Space') && this.shotsLeft > 0) {
        this.shotsLeft -= 1;
        this.ballMode = 'flight';
        // Give crisp release velocity assist so even modest swings feel punchy
        const boost = 1.24;
        this.ball.vx *= boost;
        this.ball.vy = this.ball.vy * boost - 55;
        sound.playLaunch();
        this.juice.addTrauma(0.2);
        this.particles.emit(this.ball.x, this.ball.y, 10, '#C79A66', { speedMin: 30, speedMax: 120 });
        this.emitHud();
      }
    } else if (this.ballMode === 'flight') {
      this.ball.vy += GRAVITY * simDt;
      this.ball.x += this.ball.vx * simDt;
      this.ball.y += this.ball.vy * simDt;

      // Floor bounce
      if (this.ball.y + this.ball.r > FLOOR_Y) {
        this.ball.y = FLOOR_Y - this.ball.r;
        const impact = Math.abs(this.ball.vy);
        if (impact > 90) {
          sound.playBounce(clamp(impact / 600, 0.2, 0.9), 120);
          this.juice.addTrauma(clamp(impact / 1400, 0.08, 0.32));
          this.particles.emit(this.ball.x, FLOOR_Y, 8, '#8E998D', { angle: -Math.PI * 0.5, spread: 1.8, speedMin: 30, speedMax: 120, gravity: 320 });
        }
        this.ball.vy *= -0.44;
        this.ball.vx *= 0.84;
      }

      // Walls
      if (this.ball.x - this.ball.r < 12) {
        this.ball.x = 12 + this.ball.r;
        this.ball.vx *= -0.5;
      }

      // Block collisions
      for (const blk of this.blocks) {
        if (!blk.alive) continue;
        const hit = circleVsAABB(this.ball.x, this.ball.y, this.ball.r, blk.x, blk.y, blk.w, blk.h);
        if (!hit.hit) continue;

        this.ball.x += hit.nx * hit.penetration;
        this.ball.y += hit.ny * hit.penetration;

        const relSpeed = Math.hypot(this.ball.vx - blk.vx, this.ball.vy - blk.vy);
        const impulseScale = clamp(relSpeed / 420, 0.4, 1.8);

        // Momentum exchange (heavy cast-iron ball knocks blocks decisively!)
        const pushX = -hit.nx * (this.ball.vx * 0.92 + 120 * Math.sign(this.ball.vx || 1)) / blk.mass;
        const pushY = -hit.ny * Math.max(0, relSpeed * 0.22) / blk.mass;
        blk.vx += pushX * 1.45;
        blk.vy += pushY - 45 * impulseScale;
        blk.flash = 0.14;
        blk.knocked = true;

        this.ball.vx *= 0.72;
        this.ball.vy *= 0.78;
        if (Math.abs(hit.ny) > 0.7) this.ball.vy += hit.ny * 95;

        if (blk.kind === 'target') {
          this.scoreBlockBreak(blk);
        } else {
          blk.hp -= relSpeed > 260 ? 2 : 1;
          sound.playHeavyImpact(clamp(impulseScale * 0.55, 0.25, 0.9));
          this.juice.addTrauma(clamp(impulseScale * 0.28, 0.1, 0.45));
          if (relSpeed > 320) this.juice.addHitstop(0.035);
          this.particles.emit(blk.x + blk.w * 0.5, blk.y + blk.h * 0.5, 9, blk.kind === 'stone' ? '#7E8C94' : '#B9834F', {
            speedMin: 40, speedMax: 185, gravity: 420, shape: 'square',
          });
          if (blk.hp <= 0) {
            blk.alive = false;
            this.score += blk.kind === 'stone' ? 120 : 60;
          }
        }
      }

      // Check settle / out of bounds
      if (this.ball.x > WORLD_W + 70 || (Math.hypot(this.ball.vx, this.ball.vy) < 42 && this.ball.y > FLOOR_Y - 38)) {
        this.ballMode = 'settling';
        this.settleTimer = 0.85;
      }
    } else {
      this.settleTimer -= simDt;
      if (this.settleTimer <= 0) {
        if (this.remainingTargets() > 0 && this.shotsLeft <= 0 && this.stageClearDelay <= 0) {
          this.best = setBestScore('pendulum', this.score);
          this.gameOverPending = 0.4;
          this.pendingEnd = {
            ...this.buildHud(),
            outcome: 'defeat',
            outcomeSummary: `${this.remainingTargets()} target crate${this.remainingTargets() === 1 ? '' : 's'} left standing`,
            outcomeStatLabel: 'Structure',
            outcomeStatValue: String(this.stage),
          };
        } else if (this.remainingTargets() > 0) {
          this.reloadBall();
        }
      }
    }

    // 2. Simple rigid block physics & domino collisions
    for (const blk of this.blocks) {
      if (!blk.alive) continue;
      blk.flash = Math.max(0, blk.flash - rawDt);

      // Apply gravity
      blk.vy += GRAVITY * 0.88 * simDt;
      blk.x += blk.vx * simDt;
      blk.y += blk.vy * simDt;
      blk.vx *= Math.exp(-2.6 * simDt);

      // Floor collision
      if (blk.y + blk.h > FLOOR_Y) {
        const impact = Math.abs(blk.vy);
        blk.y = FLOOR_Y - blk.h;
        blk.vy = 0;
        blk.vx *= Math.exp(-5.2 * simDt);
        if (blk.kind === 'target' && blk.knocked && impact > 210) {
          this.scoreBlockBreak(blk);
        }
      }

      // Off-screen target cleanup
      if (blk.x > WORLD_W + 40 || blk.x + blk.w < -40) {
        if (blk.kind === 'target') this.scoreBlockBreak(blk);
        else blk.alive = false;
      }
    }

    // Block vs Block stacking & horizontal domino transfer
    for (let i = 0; i < this.blocks.length; i++) {
      const a = this.blocks[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.blocks.length; j++) {
        const b = this.blocks[j];
        if (!b.alive) continue;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapX > 0 && overlapY > 0) {
          if (overlapY < overlapX) {
            // Vertical stacking
            if (a.y < b.y) {
              a.y -= overlapY;
              if (a.vy > 0) a.vy = 0;
              a.vx = a.vx * 0.9 + b.vx * 0.1;
            } else {
              b.y -= overlapY;
              if (b.vy > 0) b.vy = 0;
              b.vx = b.vx * 0.9 + a.vx * 0.1;
            }
          } else {
            // Horizontal domino knock
            const push = overlapX * 0.5;
            if (a.x < b.x) {
              a.x -= push;
              b.x += push;
            } else {
              a.x += push;
              b.x -= push;
            }
            const avgVx = (a.vx * a.mass + b.vx * b.mass) / (a.mass + b.mass);
            const diff = Math.abs(a.vx - b.vx);
            a.vx = avgVx * 0.9;
            b.vx = avgVx * 1.1;
            if (diff > 110) {
              a.knocked = true;
              b.knocked = true;
              if (a.kind === 'target' && diff > 210) this.scoreBlockBreak(a);
              if (b.kind === 'target' && diff > 210) this.scoreBlockBreak(b);
            }
          }
        }
      }
    }

    // Check stage clear
    if (this.remainingTargets() === 0) {
      if (this.stageClearDelay <= 0) {
        this.stageClearDelay = 1.05;
        this.score += this.shotsLeft * 350 + this.stage * 200;
        this.best = setBestScore('pendulum', this.score);
        sound.playVictory();
        this.emitHud();
      } else {
        this.stageClearDelay -= rawDt;
        if (this.stageClearDelay <= 0) {
          this.loadStage(this.stage + 1);
          this.emitHud();
        }
      }
    }

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.12) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private scoreBlockBreak(blk: Block): void {
    if (!blk.alive) return;
    blk.alive = false;
    this.score += 300;
    this.best = setBestScore('pendulum', this.score);
    sound.playHeavyImpact(0.8);
    this.juice.addTrauma(0.45);
    this.juice.addHitstop(0.045);
    this.particles.emit(blk.x + blk.w * 0.5, blk.y + blk.h * 0.5, 22, '#D95032', {
      speedMin: 60, speedMax: 240, gravity: 480, shape: 'square', sizeMin: 4, sizeMax: 8,
    });
    this.emitHud();
  }

  private buildHud(): HudSnapshot {
    const rem = this.remainingTargets();
    return {
      score: Math.round(this.score),
      best: Math.round(this.best),
      levelLabel: 'STAGE',
      levelValue: this.stage,
      pipsCurrent: this.shotsLeft,
      pipsMax: this.maxShots,
      pipsKind: 'ball',
      secondaryLabel: 'TARGETS',
      secondaryValue: String(rem),
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.buildHud());
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Sunlit drafting sky backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#DCE7E9');
    sky.addColorStop(1, '#F2F0E6');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min(width / WORLD_W, height / WORLD_H);
    const offsetX = (width - WORLD_W * scale) * 0.5;
    const offsetY = (height - WORLD_H * scale) * 0.5;
    const { ox, oy } = this.juice;

    ctx.save();
    ctx.translate(offsetX + ox, offsetY + oy);
    ctx.scale(scale, scale);

    // Subtle blueprint grid lines
    ctx.strokeStyle = 'rgba(29, 41, 48, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= WORLD_W; x += 60) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, FLOOR_Y);
    }
    for (let y = 0; y <= FLOOR_Y; y += 60) {
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
    }
    ctx.stroke();

    // Distant architectural hills
    ctx.fillStyle = '#CBD7D4';
    ctx.beginPath();
    ctx.moveTo(-40, FLOOR_Y);
    ctx.lineTo(240, 495);
    ctx.lineTo(520, 560);
    ctx.lineTo(860, 470);
    ctx.lineTo(1260, 540);
    ctx.lineTo(1260, FLOOR_Y);
    ctx.closePath();
    ctx.fill();

    // Crane steel gantry tower
    ctx.strokeStyle = '#33424B';
    ctx.lineWidth = 12;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.moveTo(64, FLOOR_Y);
    ctx.lineTo(64, PIVOT_Y - 12);
    ctx.lineTo(PIVOT_X + 26, PIVOT_Y - 12);
    ctx.stroke();

    ctx.strokeStyle = '#4B5E69';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(68, PIVOT_Y + 56);
    ctx.lineTo(146, PIVOT_Y - 9);
    ctx.stroke();

    // Ground plinth
    ctx.fillStyle = '#38464E';
    ctx.fillRect(-200, FLOOR_Y, WORLD_W + 400, 140);
    ctx.fillStyle = '#242F36';
    ctx.fillRect(-200, FLOOR_Y, WORLD_W + 400, 6);

    // Predicted ballistic arc when swinging
    if (this.ballMode === 'attached') {
      const boost = 1.24;
      let px = this.ball.x;
      let py = this.ball.y;
      let pvx = this.ball.vx * boost;
      let pvy = this.ball.vy * boost - 55;
      ctx.fillStyle = 'rgba(217, 80, 50, 0.38)';
      for (let i = 0; i < 12; i++) {
        const sdt = 0.065;
        pvy += GRAVITY * sdt;
        px += pvx * sdt;
        py += pvy * sdt;
        if (py > FLOOR_Y) break;
        ctx.beginPath();
        ctx.arc(px, py, 3.8 - i * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Blocks
    for (const blk of this.blocks) {
      if (!blk.alive) continue;
      if (blk.flash > 0) {
        ctx.fillStyle = '#FFFFFF';
      } else if (blk.kind === 'target') {
        ctx.fillStyle = '#D95032';
      } else if (blk.kind === 'stone') {
        ctx.fillStyle = '#6B7A82';
      } else {
        ctx.fillStyle = '#C48F55';
      }
      ctx.fillRect(blk.x, blk.y, blk.w, blk.h);

      ctx.strokeStyle = '#1E2A30';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(blk.x, blk.y, blk.w, blk.h);

      // Material detail lines
      if (blk.kind === 'target' && blk.flash <= 0) {
        ctx.strokeStyle = 'rgba(255,244,230,0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(blk.x + blk.w * 0.5, blk.y + blk.h * 0.5, Math.min(blk.w, blk.h) * 0.26, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#FFF5E8';
        ctx.beginPath();
        ctx.arc(blk.x + blk.w * 0.5, blk.y + blk.h * 0.5, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (blk.kind === 'timber' && blk.flash <= 0) {
        ctx.strokeStyle = 'rgba(56, 38, 22, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(blk.x + 6, blk.y + 8);
        ctx.lineTo(blk.x + blk.w - 6, blk.y + blk.h - 8);
        ctx.stroke();
      }
    }

    // Steel pendulum chain
    if (this.ballMode === 'attached') {
      ctx.strokeStyle = '#243038';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(PIVOT_X, PIVOT_Y);
      ctx.lineTo(this.ball.x, this.ball.y);
      ctx.stroke();
    }

    // Pivot pulley wheel
    ctx.fillStyle = '#D95032';
    ctx.strokeStyle = '#1E2A30';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(PIVOT_X, PIVOT_Y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cast-iron wrecking ball
    ctx.save();
    ctx.translate(this.ball.x, this.ball.y);
    ctx.fillStyle = '#212B32';
    ctx.strokeStyle = '#0F1518';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, this.ball.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(-6, -7, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.particles.render(ctx);
    ctx.restore();
  }

  public destroy(): void {
    this.particles.clear();
  }
}
