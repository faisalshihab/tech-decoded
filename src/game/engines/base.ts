import type { HudSnapshot } from '../types';
import type { InputHub } from '../input';

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onGameOver: (snapshot: HudSnapshot) => void;
}

export interface GameEngine {
  init(width: number, height: number): void;
  resize(width: number, height: number): void;
  reset(): void;
  update(dt: number, input: InputHub, active: boolean): void;
  render(ctx: CanvasRenderingContext2D, width: number, height: number): void;
  destroy(): void;
}
