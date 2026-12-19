export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
  drag: number;
  shape: 'circle' | 'square' | 'ring';
}

/**
 * Zero-GC fixed-capacity particle ring buffer updated in-place each frame.
 */
export class ParticlePool {
  private readonly items: Particle[];
  private cursor = 0;

  constructor(capacity = 220) {
    this.items = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 3,
      color: '#ffffff',
      gravity: 0,
      drag: 1,
      shape: 'circle',
    }));
  }

  public clear(): void {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i].active = false;
    }
  }

  public emit(
    x: number,
    y: number,
    count: number,
    color: string,
    opts?: {
      speedMin?: number;
      speedMax?: number;
      angle?: number;
      spread?: number;
      sizeMin?: number;
      sizeMax?: number;
      lifeMin?: number;
      lifeMax?: number;
      gravity?: number;
      drag?: number;
      shape?: 'circle' | 'square' | 'ring';
    },
  ): void {
    const speedMin = opts?.speedMin ?? 40;
    const speedMax = opts?.speedMax ?? 180;
    const baseAngle = opts?.angle ?? 0;
    const spread = opts?.spread ?? Math.PI * 2;
    const sizeMin = opts?.sizeMin ?? 2;
    const sizeMax = opts?.sizeMax ?? 5.5;
    const lifeMin = opts?.lifeMin ?? 0.25;
    const lifeMax = opts?.lifeMax ?? 0.65;
    const gravity = opts?.gravity ?? 0;
    const drag = opts?.drag ?? 0.94;
    const shape = opts?.shape ?? 'circle';

    for (let i = 0; i < count; i++) {
      const p = this.items[this.cursor];
      this.cursor = (this.cursor + 1) % this.items.length;
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const sp = speedMin + Math.random() * (speedMax - speedMin);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * sp;
      p.vy = Math.sin(a) * sp;
      p.maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);
      p.life = p.maxLife;
      p.size = sizeMin + Math.random() * (sizeMax - sizeMin);
      p.color = color;
      p.gravity = gravity;
      p.drag = drag;
      p.shape = shape;
    }
  }

  public update(dt: number): void {
    const dragFactorBase = Math.pow(0.95, dt * 60);
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      const d = p.drag === 1 ? 1 : Math.pow(p.drag, dt * 60) * 0.5 + dragFactorBase * 0.5;
      p.vx *= d;
      p.vy *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = t * t;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.shape === 'square') {
        const s = p.size * (0.45 + 0.55 * t);
        ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
      } else if (p.shape === 'ring') {
        const r = p.size * (1 + (1 - t) * 2.8);
        ctx.lineWidth = Math.max(1, 2.5 * t);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const r = Math.max(0.8, p.size * (0.35 + 0.65 * t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

/**
 * Decaying trauma^2 camera shake + hitstop simulation freeze timer.
 */
export class JuiceController {
  public trauma = 0;
  public hitstop = 0;
  public ox = 0;
  public oy = 0;
  private shakeTime = 0;

  public reset(): void {
    this.trauma = 0;
    this.hitstop = 0;
    this.ox = 0;
    this.oy = 0;
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public addHitstop(seconds: number): void {
    this.hitstop = Math.max(this.hitstop, Math.min(0.09, seconds));
  }

  /**
   * Returns simDt (0 while hitstop freezes simulation physics).
   */
  public step(rawDt: number): { simDt: number; ox: number; oy: number } {
    this.shakeTime += rawDt * 42;
    this.trauma = Math.max(0, this.trauma - rawDt * 2.1);
    const amp = this.trauma * this.trauma * 12;
    this.ox = (Math.sin(this.shakeTime * 1.7) + Math.cos(this.shakeTime * 3.1) * 0.5) * amp;
    this.oy = (Math.cos(this.shakeTime * 2.3) + Math.sin(this.shakeTime * 2.9) * 0.5) * amp;

    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - rawDt);
      return { simDt: 0, ox: this.ox, oy: this.oy };
    }
    return { simDt: rawDt, ox: this.ox, oy: this.oy };
  }
}
