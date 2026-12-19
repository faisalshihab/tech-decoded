import type { EngineCallbacks, GameEngine } from './base';
import type { InputHub } from '../input';
import type { HudSnapshot } from '../types';
import { computeGravityAccel, clamp } from '../physics';
import { ParticlePool, JuiceController } from '../particles';
import { sound } from '../audio';
import { getBestScore, setBestScore } from '../storage';

const WORLD_W = 1200;
const WORLD_H = 720;

interface Planet {
  x: number;
  y: number;
  r: number;
  mu: number;
  baseX: number;
  baseY: number;
  orbitR: number;
  orbitSpeed: number;
  phase: number;
  color: string;
  ring: boolean;
  isHazard?: boolean;
}

interface Beacon {
  x: number;
  y: number;
  collected: boolean;
  pulse: number;
}

interface Mine {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  vx: number;
  vy: number;
  r: number;
  patrolAmp: number;
  patrolSpeed: number;
  phase: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

export class OrbitalEngine implements GameEngine {
  private readonly callbacks: EngineCallbacks;
  private readonly particles = new ParticlePool(220);
  private readonly juice = new JuiceController();
  private stars: Star[] = [];

  private score = 0;
  private best = 0;
  private sector = 1;
  private hull = 3;
  private maxHull = 3;
  private fuel = 100;
  private maxFuel = 100;
  private boostCooldown = 0;
  private invulnTimer = 0;
  private hitFlash = 0;
  private gameOverPending = 0;
  private hudTimer = 0;
  private time = 0;

  private ship = { x: 140, y: 360, vx: 0, vy: 0, angle: 0, r: 13 };
  private spawn = { x: 140, y: 360 };
  private relay = { x: 1060, y: 360, r: 34, open: false };
  private planets: Planet[] = [];
  private beacons: Beacon[] = [];
  private mines: Mine[] = [];
  private trail: { x: number; y: number }[] = [];
  private trailTimer = 0;
  private thrusterOn = false;

  constructor(callbacks: EngineCallbacks) {
    this.callbacks = callbacks;
    this.best = getBestScore('orbital');
    this.stars = Array.from({ length: 85 }, () => ({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      r: 0.9 + Math.random() * 1.9,
      alpha: 0.25 + Math.random() * 0.6,
    }));
  }

  public init(_w: number, _h: number): void {
    this.reset();
  }

  public resize(_w: number, _h: number): void {
    // Logical world scales cleanly inside render()
  }

  public reset(): void {
    this.score = 0;
    this.best = getBestScore('orbital');
    this.sector = 1;
    this.hull = this.maxHull;
    this.gameOverPending = 0;
    this.juice.reset();
    this.particles.clear();
    sound.stopLoops();
    this.loadSector(1);
    this.emitHud();
  }

  private loadSector(num: number): void {
    this.sector = num;
    this.fuel = this.maxFuel;
    this.boostCooldown = 0;
    this.invulnTimer = 1.4;
    this.trail = [];
    this.planets = [];
    this.beacons = [];
    this.mines = [];

    this.spawn = { x: 130, y: WORLD_H * 0.5 };
    this.ship = { x: this.spawn.x, y: this.spawn.y, vx: 0, vy: 0, angle: 0, r: 13 };
    this.relay = { x: WORLD_W - 130, y: WORLD_H * 0.5, r: 36, open: false };

    const layout = (num - 1) % 4;
    const scale = 1 + Math.floor((num - 1) / 4) * 0.14;

    if (layout === 0) {
      this.planets.push(
        { x: 600, y: 360, baseX: 600, baseY: 360, r: 62, mu: 1_900_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#C66A4B', ring: true },
      );
      this.beacons.push(
        { x: 380, y: 185, collected: false, pulse: 0 },
        { x: 600, y: 145, collected: false, pulse: 1.5 },
        { x: 600, y: 575, collected: false, pulse: 3.1 },
      );
    } else if (layout === 1) {
      this.planets.push(
        { x: 470, y: 245, baseX: 470, baseY: 245, r: 52, mu: 1_650_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#4A8996', ring: false },
        { x: 750, y: 475, baseX: 750, baseY: 475, r: 56, mu: 1_850_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#C66A4B', ring: true },
      );
      this.beacons.push(
        { x: 350, y: 500, collected: false, pulse: 0.4 },
        { x: 610, y: 360, collected: false, pulse: 1.2 },
        { x: 840, y: 195, collected: false, pulse: 2.3 },
      );
      this.mines.push(
        { x: 610, y: 190, baseX: 610, baseY: 190, vx: 0, vy: 0, r: 15, patrolAmp: 75, patrolSpeed: 1.4, phase: 0 },
      );
    } else if (layout === 2) {
      this.planets.push(
        { x: 590, y: 360, baseX: 590, baseY: 360, r: 46, mu: 2_300_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#222938', ring: true, isHazard: true },
        { x: 430, y: 360, baseX: 590, baseY: 360, r: 30, mu: 820_000 * scale, orbitR: 205, orbitSpeed: 0.55, phase: 0, color: '#7D925E', ring: false },
      );
      this.beacons.push(
        { x: 320, y: 200, collected: false, pulse: 0.2 },
        { x: 590, y: 120, collected: false, pulse: 1.0 },
        { x: 870, y: 520, collected: false, pulse: 2.1 },
        { x: 590, y: 600, collected: false, pulse: 2.9 },
      );
      this.mines.push(
        { x: 850, y: 210, baseX: 850, baseY: 210, vx: 0, vy: 0, r: 15, patrolAmp: 95, patrolSpeed: 1.7, phase: 0.7 },
      );
    } else {
      this.planets.push(
        { x: 410, y: 230, baseX: 410, baseY: 230, r: 44, mu: 1_500_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#D17A47', ring: false },
        { x: 600, y: 490, baseX: 600, baseY: 490, r: 52, mu: 1_900_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#4A8996', ring: true },
        { x: 810, y: 250, baseX: 810, baseY: 250, r: 48, mu: 1_700_000 * scale, orbitR: 0, orbitSpeed: 0, phase: 0, color: '#9D534D', ring: false },
      );
      this.beacons.push(
        { x: 270, y: 540, collected: false, pulse: 0.3 },
        { x: 600, y: 215, collected: false, pulse: 1.4 },
        { x: 920, y: 525, collected: false, pulse: 2.5 },
        { x: 600, y: 635, collected: false, pulse: 3.3 },
      );
      this.mines.push(
        { x: 420, y: 500, baseX: 420, baseY: 500, vx: 0, vy: 0, r: 15, patrolAmp: 80, patrolSpeed: 1.6, phase: 0 },
        { x: 810, y: 495, baseX: 810, baseY: 495, vx: 0, vy: 0, r: 15, patrolAmp: 85, patrolSpeed: 1.9, phase: 1.9 },
      );
    }
  }

  private damageShip(reason: string): void {
    if (this.invulnTimer > 0 || this.gameOverPending > 0) return;
    this.hull -= 1;
    this.hitFlash = 0.25;
    this.juice.addTrauma(0.8);
    this.juice.addHitstop(0.065);
    sound.playHeavyImpact(0.95);
    this.particles.emit(this.ship.x, this.ship.y, 26, '#E8B04B', {
      speedMin: 60, speedMax: 280, sizeMin: 2.5, sizeMax: 7, lifeMin: 0.35, lifeMax: 0.85,
    });
    this.particles.emit(this.ship.x, this.ship.y, 14, '#E05A40', {
      speedMin: 40, speedMax: 210, sizeMin: 3, sizeMax: 6, lifeMin: 0.3, lifeMax: 0.7,
    });

    if (this.hull <= 0) {
      sound.stopLoops();
      this.best = setBestScore('orbital', this.score);
      this.gameOverPending = 0.55;
      this.pendingEndSnapshot = {
        ...this.buildHud(),
        outcome: 'defeat',
        outcomeSummary: reason,
        outcomeStatLabel: 'Sector Reached',
        outcomeStatValue: String(this.sector),
      };
    } else {
      this.ship.x = this.spawn.x;
      this.ship.y = this.spawn.y;
      this.ship.vx = 0;
      this.ship.vy = 0;
      this.ship.angle = 0;
      this.fuel = Math.max(this.fuel, 70);
      this.invulnTimer = 1.6;
      this.trail = [];
    }
    this.emitHud();
  }

  private pendingEndSnapshot: HudSnapshot | null = null;

  public update(rawDt: number, input: InputHub, active: boolean): void {
    const { simDt } = this.juice.step(rawDt);
    this.time += rawDt;
    this.hitFlash = Math.max(0, this.hitFlash - rawDt);
    this.particles.update(rawDt);

    if (!active) {
      sound.setThruster(false);
      return;
    }

    if (this.gameOverPending > 0) {
      this.gameOverPending -= rawDt;
      if (this.gameOverPending <= 0 && this.pendingEndSnapshot) {
        sound.playDefeat();
        this.callbacks.onGameOver(this.pendingEndSnapshot);
        this.pendingEndSnapshot = null;
      }
      return;
    }

    if (simDt <= 0) return;

    // Move orbiting planets & patrolling mines
    for (const p of this.planets) {
      if (p.orbitR > 0) {
        p.phase += p.orbitSpeed * simDt;
        p.x = p.baseX + Math.cos(p.phase) * p.orbitR;
        p.y = p.baseY + Math.sin(p.phase) * p.orbitR;
      }
    }
    for (const m of this.mines) {
      m.phase += m.patrolSpeed * simDt;
      m.x = m.baseX + Math.sin(m.phase) * m.patrolAmp;
      m.y = m.baseY + Math.cos(m.phase * 0.7) * (m.patrolAmp * 0.32);
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - simDt);
    this.boostCooldown = Math.max(0, this.boostCooldown - simDt);

    // Rotation
    let turn = 0;
    if (input.isDown('ArrowLeft', 'KeyA')) turn -= 1;
    if (input.isDown('ArrowRight', 'KeyD')) turn += 1;
    this.ship.angle += turn * 3.8 * simDt;

    // Thrust
    const thrustInput = input.isDown('ArrowUp', 'KeyW');
    this.thrusterOn = thrustInput && this.fuel > 0;
    if (this.thrusterOn) {
      const accel = 265;
      this.ship.vx += Math.cos(this.ship.angle) * accel * simDt;
      this.ship.vy += Math.sin(this.ship.angle) * accel * simDt;
      this.fuel = Math.max(0, this.fuel - 10.5 * simDt);
      if (Math.random() < 0.75) {
        const backX = this.ship.x - Math.cos(this.ship.angle) * 15;
        const backY = this.ship.y - Math.sin(this.ship.angle) * 15;
        this.particles.emit(backX, backY, 1, '#F5C469', {
          angle: this.ship.angle + Math.PI,
          spread: 0.45,
          speedMin: 60,
          speedMax: 135,
          sizeMin: 2,
          sizeMax: 4.5,
          lifeMin: 0.16,
          lifeMax: 0.34,
        });
      }
    } else {
      // Gentle solar recharge when coasting
      this.fuel = Math.min(this.maxFuel, this.fuel + 3.5 * simDt);
    }
    sound.setThruster(this.thrusterOn, 0.85);

    // Slingshot Impulse Boost (edge-triggered)
    if (input.consumePressed('Space') && this.boostCooldown <= 0 && this.fuel >= 8) {
      this.ship.vx += Math.cos(this.ship.angle) * 165;
      this.ship.vy += Math.sin(this.ship.angle) * 165;
      this.fuel = Math.max(0, this.fuel - 8);
      this.boostCooldown = 0.75;
      this.juice.addTrauma(0.22);
      sound.playLaunch();
      this.particles.emit(
        this.ship.x - Math.cos(this.ship.angle) * 16,
        this.ship.y - Math.sin(this.ship.angle) * 16,
        12,
        '#72D6D1',
        { angle: this.ship.angle + Math.PI, spread: 0.75, speedMin: 70, speedMax: 210, lifeMin: 0.2, lifeMax: 0.45 },
      );
    }

    // Apply Newtonian gravity only when ship is moving away from safe spawn radius
    const fromSpawn = Math.hypot(this.ship.x - this.spawn.x, this.ship.y - this.spawn.y);
    const hasLeftSpawn = fromSpawn > 32 || Math.hypot(this.ship.vx, this.ship.vy) > 15;
    if (hasLeftSpawn) {
      for (const p of this.planets) {
        const g = computeGravityAccel(this.ship.x, this.ship.y, p.x, p.y, p.mu, p.r * 1.15);
        this.ship.vx += g.x * simDt;
        this.ship.vy += g.y * simDt;
      }
    }

    // Subtle speed cap & zero-drag space coasting
    const speed = Math.hypot(this.ship.vx, this.ship.vy);
    const maxSpeed = 480;
    if (speed > maxSpeed) {
      this.ship.vx = (this.ship.vx / speed) * maxSpeed;
      this.ship.vy = (this.ship.vy / speed) * maxSpeed;
    }

    this.ship.x += this.ship.vx * simDt;
    this.ship.y += this.ship.vy * simDt;

    // Soft elastic outer sector barrier
    const pad = 18;
    if (this.ship.x < pad) {
      this.ship.x = pad;
      this.ship.vx = Math.abs(this.ship.vx) * 0.78;
      sound.playBounce(0.35, 220);
    } else if (this.ship.x > WORLD_W - pad) {
      this.ship.x = WORLD_W - pad;
      this.ship.vx = -Math.abs(this.ship.vx) * 0.78;
      sound.playBounce(0.35, 220);
    }
    if (this.ship.y < pad) {
      this.ship.y = pad;
      this.ship.vy = Math.abs(this.ship.vy) * 0.78;
      sound.playBounce(0.35, 220);
    } else if (this.ship.y > WORLD_H - pad) {
      this.ship.y = WORLD_H - pad;
      this.ship.vy = -Math.abs(this.ship.vy) * 0.78;
      sound.playBounce(0.35, 220);
    }

    // Trail record
    this.trailTimer += simDt;
    if (this.trailTimer >= 0.035 && speed > 18) {
      this.trailTimer = 0;
      this.trail.push({ x: this.ship.x, y: this.ship.y });
      if (this.trail.length > 48) this.trail.shift();
    }

    // Collisions with planets
    for (const p of this.planets) {
      const dist = Math.hypot(this.ship.x - p.x, this.ship.y - p.y);
      if (dist < p.r + this.ship.r - 2) {
        this.damageShip(p.isHazard ? 'Pulled into gravity core' : 'Crashed into planet surface');
        return;
      }
    }

    // Collisions with patrolling mines
    for (const m of this.mines) {
      if (Math.hypot(this.ship.x - m.x, this.ship.y - m.y) < m.r + this.ship.r) {
        this.damageShip('Struck an orbital mine');
        return;
      }
    }

    // Beacon pickup
    let collectedCount = 0;
    for (const b of this.beacons) {
      b.pulse += simDt * 3.2;
      if (b.collected) {
        collectedCount++;
        continue;
      }
      if (Math.hypot(this.ship.x - b.x, this.ship.y - b.y) < this.ship.r + 22) {
        b.collected = true;
        collectedCount++;
        this.score += 250 * this.sector;
        this.fuel = Math.min(this.maxFuel, this.fuel + 25);
        this.best = setBestScore('orbital', this.score);
        sound.playPickup(collectedCount - 1);
        this.juice.addTrauma(0.18);
        this.particles.emit(b.x, b.y, 16, '#E8B04B', { speedMin: 40, speedMax: 170, shape: 'circle' });
        this.particles.emit(b.x, b.y, 1, '#F8DE9C', { speedMin: 0, speedMax: 1, sizeMin: 14, sizeMax: 16, lifeMin: 0.35, lifeMax: 0.4, shape: 'ring' });
        this.emitHud();
      }
    }

    const wasOpen = this.relay.open;
    this.relay.open = collectedCount === this.beacons.length;
    if (this.relay.open && !wasOpen) {
      sound.playPickup(5);
      this.particles.emit(this.relay.x, this.relay.y, 18, '#5AD1C4', { speedMin: 45, speedMax: 185 });
    }

    // Enter relay when open
    if (this.relay.open && Math.hypot(this.ship.x - this.relay.x, this.ship.y - this.relay.y) < this.relay.r + 8) {
      this.score += 500 * this.sector + Math.round(this.fuel * 5);
      this.best = setBestScore('orbital', this.score);
      sound.playVictory();
      this.juice.addTrauma(0.35);
      this.particles.emit(this.relay.x, this.relay.y, 28, '#5AD1C4', { speedMin: 60, speedMax: 240 });
      this.loadSector(this.sector + 1);
      this.emitHud();
    }

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private buildHud(): HudSnapshot {
    const remaining = this.beacons.filter((b) => !b.collected).length;
    return {
      score: Math.round(this.score),
      best: Math.round(this.best),
      levelLabel: 'SECTOR',
      levelValue: this.sector,
      pipsCurrent: this.hull,
      pipsMax: this.maxHull,
      pipsKind: 'hull',
      meterLabel: 'FUEL',
      meterValue: this.fuel / this.maxFuel,
      meterCritical: this.fuel < 22,
      secondaryLabel: remaining > 0 ? 'BEACONS' : 'RELAY',
      secondaryValue: remaining > 0 ? `${this.beacons.length - remaining}/${this.beacons.length}` : 'OPEN',
    };
  }

  private emitHud(): void {
    this.callbacks.onHudUpdate(this.buildHud());
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    // Full-bleed background
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 80, width * 0.5, height * 0.5, Math.max(width, height) * 0.72);
    bg.addColorStop(0, '#162238');
    bg.addColorStop(1, '#0A101C');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min(width / WORLD_W, height / WORLD_H);
    const offsetX = (width - WORLD_W * scale) * 0.5;
    const offsetY = (height - WORLD_H * scale) * 0.5;
    const { ox, oy } = this.juice;

    ctx.save();
    ctx.translate(offsetX + ox, offsetY + oy);
    ctx.scale(scale, scale);

    // Drafting frame border
    ctx.strokeStyle = 'rgba(232, 176, 75, 0.2)';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, WORLD_W - 20, WORLD_H - 20);

    // Star chart grid
    ctx.strokeStyle = 'rgba(243, 239, 228, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 100; x < WORLD_W; x += 100) {
      ctx.moveTo(x, 10);
      ctx.lineTo(x, WORLD_H - 10);
    }
    for (let y = 100; y < WORLD_H; y += 100) {
      ctx.moveTo(10, y);
      ctx.lineTo(WORLD_W - 10, y);
    }
    ctx.stroke();

    // Stars
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(243,239,228,${s.alpha * (0.75 + 0.25 * Math.sin(this.time * 1.4 + s.x))})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spawn cradle marker
    ctx.strokeStyle = 'rgba(114, 214, 209, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.arc(this.spawn.x, this.spawn.y, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Gravity well contours & planets
    for (const p of this.planets) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.strokeStyle = p.isHazard ? 'rgba(224,90,64,0.22)' : 'rgba(232,176,75,0.14)';
      ctx.lineWidth = 1;
      for (let g = 1.6; g <= 3.1; g += 0.7) {
        ctx.beginPath();
        ctx.arc(0, 0, p.r * g, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (p.ring) {
        ctx.save();
        ctx.rotate(-0.28);
        ctx.strokeStyle = p.isHazard ? 'rgba(224,90,64,0.55)' : 'rgba(232,176,75,0.45)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.r * 1.48, p.r * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Planet body
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.fill();

      // Lit crescent shading
      ctx.fillStyle = 'rgba(255,245,220,0.16)';
      ctx.beginPath();
      ctx.arc(-p.r * 0.22, -p.r * 0.22, p.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.isHazard ? '#E05A40' : 'rgba(243,239,228,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, p.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Patrolling mines
    for (const m of this.mines) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(this.time * 1.8);
      ctx.strokeStyle = '#E05A40';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (m.r - 2), Math.sin(a) * (m.r - 2));
        ctx.lineTo(Math.cos(a) * (m.r + 7), Math.sin(a) * (m.r + 7));
        ctx.stroke();
      }
      ctx.fillStyle = '#2B1618';
      ctx.beginPath();
      ctx.arc(0, 0, m.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E05A40';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Beacons
    for (const b of this.beacons) {
      if (b.collected) continue;
      const pulse = 1 + Math.sin(b.pulse) * 0.14;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.strokeStyle = 'rgba(232,176,75,0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 20 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(this.time * 1.4);
      ctx.fillStyle = '#E8B04B';
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(10, 0);
      ctx.lineTo(0, 11);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFF5D6';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Exit Relay Gate
    ctx.save();
    ctx.translate(this.relay.x, this.relay.y);
    ctx.rotate(this.relay.open ? this.time * 1.6 : this.time * 0.25);
    ctx.strokeStyle = this.relay.open ? '#5AD1C4' : 'rgba(243,239,228,0.28)';
    ctx.lineWidth = this.relay.open ? 4.5 : 2.5;
    ctx.setLineDash(this.relay.open ? [14, 6] : [8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, this.relay.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = this.relay.open ? 'rgba(90,209,196,0.22)' : 'rgba(243,239,228,0.05)';
    ctx.beginPath();
    ctx.arc(0, 0, this.relay.r - 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Relay label
    ctx.fillStyle = this.relay.open ? '#86EAE0' : 'rgba(243,239,228,0.45)';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.relay.open ? 'DOCK' : 'LOCKED', this.relay.x, this.relay.y + this.relay.r + 18);

    // Trajectory trail
    if (this.trail.length > 1) {
      ctx.lineWidth = 2;
      for (let i = 1; i < this.trail.length; i++) {
        const a = i / this.trail.length;
        ctx.strokeStyle = `rgba(232,176,75,${a * 0.5})`;
        ctx.beginPath();
        ctx.moveTo(this.trail[i - 1].x, this.trail[i - 1].y);
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
        ctx.stroke();
      }
    }

    // Predictive short gravity vector preview line from ship
    let px = this.ship.x;
    let py = this.ship.y;
    let pvx = this.ship.vx;
    let pvy = this.ship.vy;
    if (Math.hypot(pvx, pvy) > 12) {
      ctx.strokeStyle = 'rgba(243,239,228,0.22)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.moveTo(px, py);
      for (let step = 0; step < 18; step++) {
        const sdt = 0.06;
        for (const p of this.planets) {
          const g = computeGravityAccel(px, py, p.x, p.y, p.mu, p.r * 1.15);
          pvx += g.x * sdt;
          pvy += g.y * sdt;
        }
        px += pvx * sdt;
        py += pvy * sdt;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Particles
    this.particles.render(ctx);

    // Player capsule
    const blink = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 12) % 2 === 0;
    if (!blink && this.gameOverPending <= 0) {
      ctx.save();
      ctx.translate(this.ship.x, this.ship.y);
      ctx.rotate(this.ship.angle);

      if (this.thrusterOn) {
        const flame = 12 + Math.random() * 11;
        ctx.fillStyle = '#F5C469';
        ctx.beginPath();
        ctx.moveTo(-12, -5.5);
        ctx.lineTo(-12 - flame, 0);
        ctx.lineTo(-12, 5.5);
        ctx.closePath();
        ctx.fill();
      }

      // Hull silhouette
      ctx.fillStyle = this.hitFlash > 0 ? '#FFFFFF' : '#F3EFE4';
      ctx.strokeStyle = '#0B1220';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-11, -10.5);
      ctx.lineTo(-7, 0);
      ctx.lineTo(-11, 10.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Brass nose cone & cockpit glass
      ctx.fillStyle = '#E8B04B';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(5, -4.5);
      ctx.lineTo(5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#4BB8B2';
      ctx.beginPath();
      ctx.arc(-1, 0, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    ctx.restore();

    if (this.hitFlash > 0) {
      ctx.fillStyle = `rgba(224,90,64,${this.hitFlash * 0.6})`;
      ctx.fillRect(0, 0, width, height);
    }
  }

  public destroy(): void {
    sound.stopLoops();
    this.particles.clear();
  }
}
