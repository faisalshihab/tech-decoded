import type { GameId } from '../types';
import { damp, stepPendulum, pendulumBobPosition } from '../physics';

interface AmbientOrb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hue: string;
}

const PALETTES: Record<GameId, { bgTop: string; bgBot: string; accent: string; secondary: string; ink: string; grid: string }> = {
  orbital: { bgTop: '#0B1220', bgBot: '#132038', accent: '#E8B04B', secondary: '#C66A4B', ink: '#F3EFE4', grid: 'rgba(232,176,75,0.08)' },
  pendulum: { bgTop: '#162026', bgBot: '#213038', accent: '#E06044', secondary: '#C79A66', ink: '#EAEFE9', grid: 'rgba(234,239,233,0.06)' },
  pinball: { bgTop: '#0C2430', bgBot: '#14394A', accent: '#EC5B3A', secondary: '#7CC6D9', ink: '#EBF6F9', grid: 'rgba(124,198,217,0.09)' },
  lander: { bgTop: '#1A1320', bgBot: '#3A2324', accent: '#38B2A6', secondary: '#D98C59', ink: '#F6EDE1', grid: 'rgba(217,140,89,0.08)' },
  ricochet: { bgTop: '#12241D', bgBot: '#1E3A2F', accent: '#F0A83C', secondary: '#55B48E', ink: '#F4F1E8', grid: 'rgba(244,241,232,0.06)' },
};

/**
 * Interactive ambient physics backdrop for the Title Screen.
 * Adapts subtly to the currently highlighted cabinet and reacts to cursor position.
 */
export class AmbientBackdrop {
  private orbs: AmbientOrb[] = [];
  private time = 0;
  private width = 1280;
  private height = 720;
  private pointerX = 920;
  private pointerY = 360;
  private pointerActive = false;
  private angle = 0.72;
  private omega = 0;
  private activeId: GameId = 'orbital';
  private blendAccent = { x: 0.72, y: 0.42 };

  public init(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.pointerX = width * 0.72;
    this.pointerY = height * 0.45;
    this.orbs = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const dist = Math.min(width, height) * (0.14 + (i % 4) * 0.085);
      this.orbs.push({
        x: width * 0.72 + Math.cos(a) * dist,
        y: height * 0.48 + Math.sin(a) * dist,
        vx: -Math.sin(a) * (24 + (i % 5) * 9),
        vy: Math.cos(a) * (24 + (i % 5) * 9),
        r: 4 + (i % 5) * 3.2,
        hue: i % 3 === 0 ? 'accent' : 'secondary',
      });
    }
  }

  public setActiveGame(id: GameId): void {
    this.activeId = id;
  }

  public setPointer(x: number, y: number, active: boolean): void {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = active;
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    if (this.orbs.length === 0) {
      this.init(width, height);
    }
  }

  public update(dt: number): void {
    this.time += dt;
    const cxTarget = this.width * (this.width >= 900 ? 0.74 : 0.5);
    const cyTarget = this.height * 0.44;
    this.blendAccent.x = damp(this.blendAccent.x, cxTarget / Math.max(1, this.width), 3.5, dt);
    this.blendAccent.y = damp(this.blendAccent.y, cyTarget / Math.max(1, this.height), 3.5, dt);

    const cx = this.blendAccent.x * this.width;
    const cy = this.blendAccent.y * this.height;

    const pStep = stepPendulum(this.angle, this.omega, 190, 560, Math.sin(this.time * 1.1) * 0.55, 0.08, dt);
    this.angle = pStep.angle;
    this.omega = pStep.omega;

    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      const dx = cx - o.x;
      const dy = cy - o.y;
      const distSq = Math.max(4000, dx * dx + dy * dy);
      const dist = Math.sqrt(distSq);
      const force = 520000 / distSq;
      o.vx += (dx / dist) * force * dt;
      o.vy += (dy / dist) * force * dt;

      if (this.pointerActive) {
        const px = o.x - this.pointerX;
        const py = o.y - this.pointerY;
        const pdSq = Math.max(1200, px * px + py * py);
        if (pdSq < 32000) {
          const pd = Math.sqrt(pdSq);
          const rep = 420 * (1 - pd / 180);
          o.vx += (px / pd) * rep * dt;
          o.vy += (py / pd) * rep * dt;
        }
      }

      // Gentle speed cap
      const sp = Math.hypot(o.vx, o.vy);
      if (sp > 210) {
        o.vx = (o.vx / sp) * 210;
        o.vy = (o.vy / sp) * 210;
      }

      o.x += o.vx * dt;
      o.y += o.vy * dt;

      // Soft keep-in-frame bounce
      if (o.x < 24 || o.x > this.width - 24) {
        o.vx *= -0.82;
        o.x = Math.max(24, Math.min(this.width - 24, o.x));
      }
      if (o.y < 24 || o.y > this.height - 24) {
        o.vy *= -0.82;
        o.y = Math.max(24, Math.min(this.height - 24, o.y));
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const pal = PALETTES[this.activeId];
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, pal.bgTop);
    grad.addColorStop(1, pal.bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle drafting grid
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    const step = 64;
    ctx.beginPath();
    for (let x = 0; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 0; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    const cx = this.blendAccent.x * width;
    const cy = this.blendAccent.y * height;

    // Focal orbital/pendulum mechanical sculpture on right-third negative space
    ctx.save();
    ctx.strokeStyle = 'rgba(243, 239, 228, 0.12)';
    ctx.lineWidth = 1.25;
    for (let r = 90; r <= 270; r += 60) {
      ctx.beginPath();
      ctx.setLineDash(r === 150 ? [6, 8] : []);
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Rotating calibration ticks
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.time * 0.08);
    ctx.strokeStyle = 'rgba(243, 239, 228, 0.18)';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 142, Math.sin(a) * 142);
      ctx.lineTo(Math.cos(a) * 158, Math.sin(a) * 158);
      ctx.stroke();
    }
    ctx.restore();

    // Central brass planet / pivot core
    ctx.fillStyle = pal.secondary;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx - 5, cy - 5, 10, Math.PI * 1.1, Math.PI * 1.85);
    ctx.stroke();

    // Live swinging pendulum arm anchored to core
    const bob = pendulumBobPosition(cx, cy, this.angle, this.omega, 150);
    ctx.strokeStyle = 'rgba(243,239,228,0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(bob.x, bob.y);
    ctx.stroke();
    ctx.fillStyle = pal.ink;
    ctx.beginPath();
    ctx.arc(bob.x, bob.y, 7.5, 0, Math.PI * 2);
    ctx.fill();

    // Orbiting physics bodies
    for (let i = 0; i < this.orbs.length; i++) {
      const o = this.orbs[i];
      ctx.fillStyle = o.hue === 'accent' ? pal.accent : pal.secondary;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = o.hue === 'accent' ? pal.accent : pal.secondary;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.lineTo(o.x - o.vx * 0.14, o.y - o.vy * 0.14);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Left scrim for ultra-crisp title typography readability
    const scrim = ctx.createLinearGradient(0, 0, width * 0.72, 0);
    scrim.addColorStop(0, 'rgba(10, 14, 20, 0.72)');
    scrim.addColorStop(0.55, 'rgba(10, 14, 20, 0.34)');
    scrim.addColorStop(1, 'rgba(10, 14, 20, 0.05)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);
  }
}
