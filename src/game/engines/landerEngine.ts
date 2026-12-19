import type { EngineCallbacks, GameEngine } from './base';
import type { InputHub } from '../input';
import type { HudSnapshot } from '../types';
import { evaluateLanding, clamp } from '../physics';
import { ParticlePool, JuiceController } from '../particles';
import { sound } from '../audio';
import { getBestScore, setBestScore } from '../storage';

const WORLD_W = 1200;
const WORLD_H = 720;

interface Pad {
  x1: number;
  x2: number;
  y: number;
  multiplier: number;
  landed: boolean;
}

interface TerrainPt {
  x: number;
  y: number;
}

export class LanderEngine implements GameEngine {
  private readonly callbacks: EngineCallbacks;
  private readonly particles = new ParticlePool(200);
  private readonly juice = new JuiceController();

  private score = 0;
  private best = 0;
  private canyon = 1;
  private lives = 3;
  private maxLives = 3;
  private fuel = 100;
  private maxFuel = 100;
  private wind = 0;
  private gravity = 92;

  private pod = { x: 220, y: 150, vx: 12, vy: 0, angle: 0, omega: 0 };
  private thrusting = false;
  private braking = false;
  private statusBanner = '';
  private bannerTimer = 0;
  private nextDelay = 0;
  private pendingWin = false;
  private pendingEnd: HudSnapshot | null = null;
  private gameOverPending = 0;
  private hudTimer = 0;
  private time = 0;

  private terrain: TerrainPt[] = [];
  private pads: Pad[] = [];
  private stars: { x: number; y: number; r: number }[] = [];

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.best = getBestScore('lander');
    this.stars = Array.from({ length: 70 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * 440,
      r: 0.9 + Math.random() * 1.6,
    }));
  }

  public init(_w: number, _h: number): void {
    this.reset();
  }

  public resize(_w: number, _h: number): void {
    // scaled inside render()
  }

  public reset(): void {
    this.score = 0;
    this.best = getBestScore('lander');
    this.canyon = 1;
    this.lives = this.maxLives;
    this.gameOverPending = 0;
    this.pendingEnd = null;
    this.nextDelay = 0;
    this.pendingWin = false;
    this.particles.clear();
    this.juice.reset();
    sound.stopLoops();
    this.loadCanyon(1);
    this.emitHud();
  }

  private loadCanyon(num: number): void {
    this.canyon = num;
    this.fuel = this.maxFuel;
    this.nextDelay = 0;
    this.pendingWin = false;
    this.statusBanner = '';
    this.bannerTimer = 0;
    this.gravity = 68 + Math.min(48, (num - 1) * 10);
    this.wind = num <= 1 ? 0 : (num % 2 === 0 ? 1 : -1) * Math.min(34, 10 + (num - 1) * 6);

    // Deterministic jagged canyon profile with 2 flat survey landing pads
    this.terrain = [];
    this.pads = [];

    const pad1Start = 320 + ((num * 97) % 160);
    const pad1Width = Math.max(92, 130 - (num - 1) * 8);
    const pad1Y = 520 + ((num * 53) % 70);

    const pad2Start = 760 + ((num * 67) % 170);
    const pad2Width = Math.max(76, 98 - (num - 1) * 6);
    const pad2Y = 440 + ((num * 83) % 130);

    this.pads.push(
      { x1: pad1Start, x2: pad1Start + pad1Width, y: pad1Y, multiplier: 1, landed: false },
      { x1: pad2Start, x2: pad2Start + pad2Width, y: pad2Y, multiplier: 2, landed: false },
    );

    const step = 48;
    for (let x = 0; x <= WORLD_W + step; x += step) {
      if (x >= pad1Start - 16 && x <= pad1Start + pad1Width + 16) continue;
      if (x >= pad2Start - 16 && x <= pad2Start + pad2Width + 16) continue;
      const ridge =
        Math.sin(x * 0.008 + num * 1.4) * 115 +
        Math.cos(x * 0.019 + num * 0.7) * 58 +
        (x < 140 || x > WORLD_W - 140 ? -85 : 0);
      const y = clamp(470 + ridge, 290, 650);
      this.terrain.push({ x, y });
    }
    this.terrain.push({ x: pad1Start, y: pad1Y }, { x: pad1Start + pad1Width, y: pad1Y });
    this.terrain.push({ x: pad2Start, y: pad2Y }, { x: pad2Start + pad2Width, y: pad2Y });
    this.terrain.sort((a, b) => a.x - b.x);

    this.spawnPod();
  }

  private spawnPod(): void {
    this.pod = {
      x: 200,
      y: 120,
      vx: 16,
      vy: 0,
      angle: 0,
      omega: 0,
    };
    this.thrusting = false;
    this.braking = false;
  }

  private sampleTerrainY(x: number): number {
    for (let i = 0; i < this.terrain.length - 1; i++) {
      const a = this.terrain[i];
      const b = this.terrain[i + 1];
      if (x >= a.x && x <= b.x) {
        const t = (x - a.x) / Math.max(1e-5, b.x - a.x);
        return a.y + (b.y - a.y) * t;
      }
    }
    return 620;
  }

  private findPadUnder(x: number): Pad | null {
    for (const p of this.pads) {
      if (x >= p.x1 + 10 && x <= p.x2 - 10) return p;
    }
    return null;
  }

  public update(rawDt: number, input: InputHub, active: boolean): void {
    const { simDt } = this.juice.step(rawDt);
    this.time += rawDt;
    this.particles.update(rawDt);
    this.bannerTimer = Math.max(0, this.bannerTimer - rawDt);

    if (!active) {
      sound.setThruster(false);
      return;
    }

    if (this.gameOverPending > 0) {
      this.gameOverPending -= rawDt;
      if (this.gameOverPending <= 0 && this.pendingEnd) {
        sound.playDefeat();
        this.callbacks.onGameOver(this.pendingEnd);
        this.pendingEnd = null;
      }
      return;
    }

    if (this.nextDelay > 0) {
      sound.setThruster(false);
      this.nextDelay -= rawDt;
      if (this.nextDelay <= 0) {
        if (this.pendingWin) {
          this.loadCanyon(this.canyon + 1);
        } else {
          this.fuel = this.maxFuel;
          this.spawnPod();
        }
        this.emitHud();
      }
      return;
    }

    if (simDt <= 0) return;

    // Torque / rotational control
    let turn = 0;
    if (input.isDown('ArrowLeft', 'KeyA')) turn -= 1;
    if (input.isDown('ArrowRight', 'KeyD')) turn += 1;

    this.pod.omega += turn * 4.4 * simDt;
    this.pod.omega *= Math.exp(-3.4 * simDt);
    this.pod.angle = clamp(this.pod.angle + this.pod.omega * simDt, -Math.PI * 0.48, Math.PI * 0.48);

    // Gentle retro-stabilizer brake
    this.braking = input.isDown('ArrowDown', 'KeyS') && this.fuel > 0;
    if (this.braking) {
      this.pod.angle *= Math.exp(-4.5 * simDt);
      this.pod.vx *= Math.exp(-1.5 * simDt);
      this.fuel = Math.max(0, this.fuel - 5.5 * simDt);
    }

    // Main thruster along pod local up axis
    const thrustInput = input.isDown('ArrowUp', 'KeyW', 'Space');
    this.thrusting = thrustInput && this.fuel > 0;
    if (this.thrusting) {
      const accel = 225;
      this.pod.vx += Math.sin(this.pod.angle) * accel * simDt;
      this.pod.vy -= Math.cos(this.pod.angle) * accel * simDt;
      this.fuel = Math.max(0, this.fuel - 13.5 * simDt);

      const ex = this.pod.x - Math.sin(this.pod.angle) * 20;
      const ey = this.pod.y + Math.cos(this.pod.angle) * 20;
      this.particles.emit(ex, ey, 2, '#38B2A6', {
        angle: this.pod.angle + Math.PI * 0.5,
        spread: 0.4,
        speedMin: 80,
        speedMax: 165,
        sizeMin: 2.5,
        sizeMax: 5.5,
        lifeMin: 0.14,
        lifeMax: 0.3,
      });
    }
    sound.setThruster(this.thrusting, 0.9);

    // Gravity & wind gust
    this.pod.vy += this.gravity * simDt;
    this.pod.vx += this.wind * simDt;

    this.pod.x += this.pod.vx * simDt;
    this.pod.y += this.pod.vy * simDt;

    // Soft side bounds
    if (this.pod.x < 32) {
      this.pod.x = 32;
      this.pod.vx = Math.abs(this.pod.vx) * 0.45;
    } else if (this.pod.x > WORLD_W - 32) {
      this.pod.x = WORLD_W - 32;
      this.pod.vx = -Math.abs(this.pod.vx) * 0.45;
    }
    if (this.pod.y < 36) {
      this.pod.y = 36;
      this.pod.vy = Math.max(0, this.pod.vy);
    }

    // Terrain & pad contact check
    const footY = this.pod.y + 18;
    const groundY = this.sampleTerrainY(this.pod.x);
    if (footY >= groundY) {
      const pad = this.findPadUnder(this.pod.x);
      const res = evaluateLanding(this.pod.vy, this.pod.vx, this.pod.angle, pad !== null, pad?.multiplier ?? 1);
      this.pod.y = groundY - 18;

      if (res.status === 'safe' || res.status === 'rough') {
        const gain = Math.round((450 + this.fuel * 6) * res.scoreMultiplier);
        this.score += gain;
        this.best = setBestScore('lander', this.score);
        if (pad) pad.landed = true;
        this.statusBanner = `${res.reason} +${gain}`;
        this.bannerTimer = 1.6;
        this.nextDelay = 1.35;
        this.pendingWin = true;
        sound.playVictory();
        this.juice.addTrauma(res.status === 'rough' ? 0.35 : 0.14);
        this.particles.emit(this.pod.x, groundY, 18, '#38B2A6', {
          angle: -Math.PI * 0.5, spread: 2.2, speedMin: 35, speedMax: 150, gravity: 120,
        });
      } else {
        this.lives -= 1;
        this.statusBanner = res.reason;
        this.bannerTimer = 1.5;
        this.juice.addTrauma(0.85);
        this.juice.addHitstop(0.07);
        sound.playHeavyImpact(1);
        this.particles.emit(this.pod.x, groundY - 4, 28, '#E06044', { speedMin: 50, speedMax: 260, gravity: 180 });
        this.particles.emit(this.pod.x, groundY - 4, 16, '#F2B749', { speedMin: 35, speedMax: 190, gravity: 120 });

        if (this.lives <= 0) {
          this.best = setBestScore('lander', this.score);
          this.gameOverPending = 0.55;
          this.pendingEnd = {
            ...this.buildHud(),
            outcome: 'defeat',
            outcomeSummary: res.reason,
            outcomeStatLabel: 'Canyon Reached',
            outcomeStatValue: String(this.canyon),
          };
        } else {
          this.nextDelay = 1.25;
          this.pendingWin = false;
        }
      }
      this.pod.vx = 0;
      this.pod.vy = 0;
      sound.setThruster(false);
      this.emitHud();
    }

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private buildHud(): HudSnapshot {
    const vSpeed = Math.round(this.pod.vy);
    const windStr = this.wind === 0 ? 'CALM' : `${Math.abs(Math.round(this.wind))} ${this.wind > 0 ? 'E' : 'W'}`;
    return {
      score: Math.round(this.score),
      best: Math.round(this.best),
      levelLabel: 'CANYON',
      levelValue: this.canyon,
      pipsCurrent: this.lives,
      pipsMax: this.maxLives,
      pipsKind: 'hull',
      meterLabel: 'FUEL',
      meterValue: this.fuel / this.maxFuel,
      meterCritical: this.fuel < 22,
      secondaryLabel: `V/S ${vSpeed}`,
      secondaryValue: windStr,
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.buildHud());
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Twilight desert sky
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#191421');
    sky.addColorStop(0.58, '#3B252E');
    sky.addColorStop(1, '#754132');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min(width / WORLD_W, height / WORLD_H);
    const offsetX = (width - WORLD_W * scale) * 0.5;
    const offsetY = (height - WORLD_H * scale) * 0.5;
    const { ox, oy } = this.juice;

    ctx.save();
    ctx.translate(offsetX + ox, offsetY + oy);
    ctx.scale(scale, scale);

    // Stars
    ctx.fillStyle = 'rgba(246,237,225,0.65)';
    for (const s of this.stars) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Setting desert sun silhouette
    ctx.fillStyle = 'rgba(229, 152, 92, 0.28)';
    ctx.beginPath();
    ctx.arc(600, 415, 118, 0, Math.PI * 2);
    ctx.fill();

    // Canyon silhouette layer
    ctx.fillStyle = '#2B1B1D';
    ctx.beginPath();
    ctx.moveTo(-120, WORLD_H + 120);
    ctx.lineTo(-120, this.terrain[0]?.y ?? 520);
    for (const pt of this.terrain) {
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.lineTo(WORLD_W + 120, this.terrain[this.terrain.length - 1]?.y ?? 520);
    ctx.lineTo(WORLD_W + 120, WORLD_H + 120);
    ctx.closePath();
    ctx.fill();

    // Rim highlight along mesa crest
    ctx.strokeStyle = '#C97B51';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < this.terrain.length; i++) {
      const pt = this.terrain[i];
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    // Illuminated landing pads
    for (const p of this.pads) {
      ctx.strokeStyle = p.landed ? '#68E3D6' : '#38B2A6';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(p.x1, p.y);
      ctx.lineTo(p.x2, p.y);
      ctx.stroke();

      // Approach beacons
      const glow = 0.6 + 0.4 * Math.sin(this.time * 4);
      ctx.fillStyle = `rgba(56,178,166,${glow})`;
      ctx.beginPath();
      ctx.arc(p.x1 + 4, p.y - 4, 4, 0, Math.PI * 2);
      ctx.arc(p.x2 - 4, p.y - 4, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#F6EDE1';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`x${p.multiplier}`, (p.x1 + p.x2) * 0.5, p.y + 22);
    }

    // Wind streaks when crosswind active
    if (this.wind !== 0) {
      ctx.strokeStyle = 'rgba(246, 237, 225, 0.22)';
      ctx.lineWidth = 1.5;
      const dir = Math.sign(this.wind);
      for (let i = 0; i < 6; i++) {
        const y = 130 + i * 62;
        const x = ((this.time * this.wind * 5 + i * 240) % WORLD_W + WORLD_W) % WORLD_W;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + dir * 48, y);
        ctx.stroke();
      }
    }

    // Rescue lander pod
    if (this.gameOverPending <= 0) {
      const safeVy = this.pod.vy <= 78;
      const safeAng = Math.abs(this.pod.angle) <= 0.28;
      ctx.save();
      ctx.translate(this.pod.x, this.pod.y);
      ctx.rotate(this.pod.angle);

      // Thruster flame cone
      if (this.thrusting) {
        const flameLen = 16 + Math.random() * 14;
        ctx.fillStyle = '#38B2A6';
        ctx.beginPath();
        ctx.moveTo(-7, 13);
        ctx.lineTo(0, 13 + flameLen);
        ctx.lineTo(7, 13);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#E8FAF8';
        ctx.beginPath();
        ctx.moveTo(-3.5, 13);
        ctx.lineTo(0, 13 + flameLen * 0.55);
        ctx.lineTo(3.5, 13);
        ctx.closePath();
        ctx.fill();
      }

      // Landing gear struts
      ctx.strokeStyle = safeVy && safeAng ? '#F6EDE1' : '#E06044';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(-17, 18);
      ctx.moveTo(10, 6);
      ctx.lineTo(17, 18);
      ctx.moveTo(-21, 18);
      ctx.lineTo(-12, 18);
      ctx.moveTo(12, 18);
      ctx.lineTo(21, 18);
      ctx.stroke();

      // Main capsule hull
      ctx.fillStyle = '#F6EDE1';
      ctx.strokeStyle = '#1B1418';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.lineTo(13, -4);
      ctx.lineTo(11, 11);
      ctx.lineTo(-11, 11);
      ctx.lineTo(-13, -4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Teal canopy visor
      ctx.fillStyle = '#38B2A6';
      ctx.beginPath();
      ctx.arc(0, -3, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // Touchdown / crash readout banner
    if (this.bannerTimer > 0 && this.statusBanner) {
      ctx.fillStyle = 'rgba(20, 16, 22, 0.85)';
      ctx.beginPath();
      ctx.roundRect(WORLD_W * 0.5 - 170, 92, 340, 44, 10);
      ctx.fill();
      ctx.fillStyle = '#F6EDE1';
      ctx.font = '700 18px "Bricolage Grotesque", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.statusBanner, WORLD_W * 0.5, 114);
    }

    this.particles.render(ctx);
    ctx.restore();
  }

  public destroy(): void {
    sound.stopLoops();
    this.particles.clear();
  }
}
