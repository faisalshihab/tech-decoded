import { useEffect, useRef } from 'react';
import type { GameId, HudSnapshot } from '../game/types';
import { createGameEngine } from '../game/engines';
import { AmbientBackdrop } from '../game/engines/ambientEngine';
import { InputHub } from '../game/input';
import { clampDt } from '../game/physics';

interface GameCanvasProps {
  mode: 'title' | 'playing' | 'paused' | 'gameover';
  activeGameId: GameId;
  restartNonce: number;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onGameOver: (snapshot: HudSnapshot) => void;
}

/**
 * Isolated full-bleed canvas host so React HUD updates never tear down or
 * re-render the 60fps simulation loop.
 */
export function GameCanvas({
  mode,
  activeGameId,
  restartNonce,
  onHudUpdate,
  onGameOver,
}: GameCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef(mode);
  const gameIdRef = useRef(activeGameId);
  const callbacksRef = useRef({ onHudUpdate, onGameOver });
  const engineRef = useRef<ReturnType<typeof createGameEngine> | null>(null);
  const ambientRef = useRef<AmbientBackdrop | null>(null);
  const inputRef = useRef<InputHub | null>(null);

  callbacksRef.current = { onHudUpdate, onGameOver };
  modeRef.current = mode;

  // Keep ambient preview aligned with highlighted game on Title Screen
  useEffect(() => {
    ambientRef.current?.setActiveGame(activeGameId);
  }, [activeGameId]);

  // Mount/switch engine cleanly whenever activeGameId or restartNonce changes while not on title
  useEffect(() => {
    if (mode === 'title') {
      engineRef.current?.destroy();
      engineRef.current = null;
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    // Reuse engine on simple restart to keep zero-latency transition
    if (engineRef.current && gameIdRef.current === activeGameId) {
      inputRef.current?.clear();
      engineRef.current.reset();
      return;
    }

    engineRef.current?.destroy();
    const eng = createGameEngine(activeGameId, {
      onHudUpdate: (snap) => callbacksRef.current.onHudUpdate(snap),
      onGameOver: (snap) => callbacksRef.current.onGameOver(snap),
    });
    engineRef.current = eng;
    gameIdRef.current = activeGameId;
    inputRef.current?.clear();
    eng.init(Math.max(1, rect.width), Math.max(1, rect.height));
  }, [activeGameId, restartNonce, mode === 'title']);

  // Main isolated animation loop & ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const input = new InputHub();
    input.attach();
    inputRef.current = input;

    const ambient = new AmbientBackdrop();
    ambient.setActiveGame(activeGameId);
    ambientRef.current = ambient;

    let viewW = 1280;
    let viewH = 720;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      viewW = Math.max(1, Math.floor(rect.width));
      viewH = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(viewW * dpr);
      canvas.height = Math.floor(viewH * dpr);
      canvas.style.width = `${viewW}px`;
      canvas.style.height = `${viewH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ambient.resize(viewW, viewH);
      engineRef.current?.resize(viewW, viewH);
    };

    syncSize();
    ambient.init(viewW, viewH);

    const ro = new ResizeObserver(syncSize);
    ro.observe(container);

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      ambient.setPointer(e.clientX - rect.left, e.clientY - rect.top, true);
    };
    const onPointerLeave = () => {
      ambient.setPointer(0, 0, false);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerleave', onPointerLeave);

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = clampDt((now - lastTime) / 1000);
      lastTime = now;

      const curMode = modeRef.current;
      input.tick(dt);

      if (curMode === 'title') {
        ambient.update(dt);
        ambient.render(ctx, viewW, viewH);
      } else if (engineRef.current) {
        const active = curMode === 'playing';
        engineRef.current.update(dt, input, active);
        engineRef.current.render(ctx, viewW, viewH);
      }

      input.endFrame();
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
      input.detach();
      engineRef.current?.destroy();
      engineRef.current = null;
      ambientRef.current = null;
      inputRef.current = null;
    };
  }, []);

  return (
    <div ref={containerRef} className="fixed inset-0 w-full h-full overflow-hidden">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        tabIndex={0}
        className="block w-full h-full outline-none"
      />
    </div>
  );
}
