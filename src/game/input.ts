/**
 * Unified keyboard input hub separating continuous `held` states from
 * edge-triggered `justPressed` actions with short input buffering.
 */
const GAME_PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Slash',
]);

export class InputHub {
  private readonly held = new Set<string>();
  private readonly justPressed = new Set<string>();
  private readonly buffers = new Map<string, number>();

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (GAME_PREVENT_DEFAULT_CODES.has(code)) {
      e.preventDefault();
    }
    if (!e.repeat && !this.held.has(code)) {
      this.justPressed.add(code);
      this.buffers.set(code, 0.12);
    }
    this.held.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private handleBlur = () => {
    this.clear();
  };

  private handleVisibility = () => {
    if (document.hidden) this.clear();
  };

  public attach(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.clear();
  }

  public clear(): void {
    this.held.clear();
    this.justPressed.clear();
    this.buffers.clear();
  }

  public tick(dt: number): void {
    for (const [code, ttl] of this.buffers.entries()) {
      const next = ttl - dt;
      if (next <= 0) this.buffers.delete(code);
      else this.buffers.set(code, next);
    }
  }

  public endFrame(): void {
    this.justPressed.clear();
  }

  public isDown(...codes: string[]): boolean {
    for (let i = 0; i < codes.length; i++) {
      if (this.held.has(codes[i])) return true;
    }
    return false;
  }

  public consumePressed(...codes: string[]): boolean {
    let hit = false;
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (this.justPressed.has(c) || (this.buffers.get(c) ?? 0) > 0) {
        this.justPressed.delete(c);
        this.buffers.delete(c);
        hit = true;
      }
    }
    return hit;
  }
}
