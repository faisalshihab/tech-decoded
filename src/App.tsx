import { useCallback, useEffect, useState } from 'react';
import { Volume2, VolumeX, Pause, Play, RotateCcw, Grid2X2 } from 'lucide-react';
import { GAMES, getGameMeta, isValidGameId, type GameId, type HudSnapshot, type ShellState } from './game/types';
import { getBestScore } from './game/storage';
import { sound } from './game/audio';
import { GameCanvas } from './components/GameCanvas';
import { CabinetThumb, HudPipIcon, KinetikaLockup } from './components/GameArtwork';

function readInitialParams(): { gameId: GameId; autostart: boolean } {
  if (typeof window === 'undefined') return { gameId: 'orbital', autostart: false };
  const params = new URLSearchParams(window.location.search);
  const g = params.get('game');
  return {
    gameId: isValidGameId(g) ? g : 'orbital',
    autostart: params.get('autostart') === '1',
  };
}

const DEFAULT_HUD: HudSnapshot = {
  score: 0,
  best: 0,
  levelLabel: 'STAGE',
  levelValue: 1,
  pipsCurrent: 3,
  pipsMax: 3,
  pipsKind: 'ball',
};

export default function App() {
  const initial = readInitialParams();
  const [shellState, setShellState] = useState<ShellState>(initial.autostart ? 'playing' : 'title');
  const [selectedId, setSelectedId] = useState<GameId>(initial.gameId);
  const [activeId, setActiveId] = useState<GameId>(initial.gameId);
  const [restartNonce, setRestartNonce] = useState(0);
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [hud, setHud] = useState<HudSnapshot>(DEFAULT_HUD);
  const [endSnapshot, setEndSnapshot] = useState<HudSnapshot | null>(null);
  const [bestMap, setBestMap] = useState<Record<GameId, number>>(() => ({
    orbital: getBestScore('orbital'),
    pendulum: getBestScore('pendulum'),
    pinball: getBestScore('pinball'),
    lander: getBestScore('lander'),
    ricochet: getBestScore('ricochet'),
  }));

  const refreshBestScores = useCallback(() => {
    setBestMap({
      orbital: getBestScore('orbital'),
      pendulum: getBestScore('pendulum'),
      pinball: getBestScore('pinball'),
      lander: getBestScore('lander'),
      ricochet: getBestScore('ricochet'),
    });
  }, []);

  // Mirror shell state onto document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = shellState;
    document.body.dataset.game = activeId;
  }, [shellState, activeId]);

  const startGame = useCallback((id: GameId) => {
    sound.unlock();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setSelectedId(id);
    setActiveId(id);
    setEndSnapshot(null);
    setHud({ ...DEFAULT_HUD, best: getBestScore(id) });
    setRestartNonce((n) => n + 1);
    setShellState('playing');
    document.body.dataset.state = 'playing';
  }, []);

  const restartCurrent = useCallback(() => {
    sound.unlock();
    sound.stopLoops();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setEndSnapshot(null);
    setHud({ ...DEFAULT_HUD, best: getBestScore(activeId) });
    setRestartNonce((n) => n + 1);
    setShellState('playing');
    document.body.dataset.state = 'playing';
  }, [activeId]);

  const returnToTitle = useCallback(() => {
    sound.stopLoops();
    refreshBestScores();
    setEndSnapshot(null);
    setShellState('title');
    document.body.dataset.state = 'title';
  }, [refreshBestScores]);

  const togglePause = useCallback(() => {
    setShellState((prev) => {
      if (prev === 'playing') {
        sound.stopLoops();
        return 'paused';
      }
      if (prev === 'paused') return 'playing';
      return prev;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(sound.toggleMute());
  }, []);

  const handleHudUpdate = useCallback((snap: HudSnapshot) => {
    setHud(snap);
  }, []);

  const handleGameOver = useCallback(
    (snap: HudSnapshot) => {
      sound.stopLoops();
      setEndSnapshot(snap);
      refreshBestScores();
      setShellState('gameover');
    },
    [refreshBestScores],
  );

  // Global keyboard shell shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && !e.repeat) {
        toggleMute();
        return;
      }

      if (shellState === 'title') {
        if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3' || e.code === 'Digit4' || e.code === 'Digit5') {
          const idx = Number(e.code.replace('Digit', '')) - 1;
          const target = GAMES[idx];
          if (target) setSelectedId(target.id);
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          setSelectedId((cur) => {
            const idx = GAMES.findIndex((g) => g.id === cur);
            return GAMES[(idx + 1) % GAMES.length].id;
          });
          return;
        }
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          setSelectedId((cur) => {
            const idx = GAMES.findIndex((g) => g.id === cur);
            return GAMES[(idx - 1 + GAMES.length) % GAMES.length].id;
          });
          return;
        }
        if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
          e.preventDefault();
          startGame(selectedId);
        }
        return;
      }

      if (shellState === 'playing') {
        if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
          e.preventDefault();
          togglePause();
        } else if (e.code === 'KeyR' && !e.repeat) {
          e.preventDefault();
          restartCurrent();
        }
        return;
      }

      if (shellState === 'paused') {
        if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
          e.preventDefault();
          togglePause();
        } else if (e.code === 'KeyR' && !e.repeat) {
          e.preventDefault();
          restartCurrent();
        }
        return;
      }

      if (shellState === 'gameover') {
        if ((e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyR') && !e.repeat) {
          e.preventDefault();
          restartCurrent();
        } else if (e.code === 'Escape' && !e.repeat) {
          e.preventDefault();
          returnToTitle();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shellState, selectedId, startGame, togglePause, toggleMute, restartCurrent, returnToTitle]);

  const selectedMeta = getGameMeta(selectedId);
  const activeMeta = getGameMeta(activeId);
  const isLightHud = shellState !== 'title' && activeMeta.isLightCanvas && activeId !== 'pinball';

  return (
    <div className="relative w-full h-full overflow-hidden">
      {/* Isolated Full-Viewport Physics Canvas */}
      <GameCanvas
        mode={shellState}
        activeGameId={shellState === 'title' ? selectedId : activeId}
        restartNonce={restartNonce}
        onHudUpdate={handleHudUpdate}
        onGameOver={handleGameOver}
      />

      {/* TITLE SCREEN: Full-Viewport Game Shell with 5 Selectable Arcade Cabinets */}
      {shellState === 'title' && (
        <div className="fixed inset-0 flex flex-col justify-between p-6 md:p-10 lg:p-12 pointer-events-none">
          {/* Top corner mute utility */}
          <div className="flex items-start justify-between gap-4">
            <div className="max-w-lg pointer-events-auto">
              <KinetikaLockup className="w-[270px] sm:w-[340px] h-auto" />
              <div className="mt-5 max-w-md">
                <h1
                  className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F3EFE4]"
                  style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
                >
                  {selectedMeta.title}
                </h1>
                <p className="mt-2 text-sm sm:text-base text-[#F3EFE4]/80 leading-relaxed">
                  {selectedMeta.tagline}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono text-[#F3EFE4]/65">
                  <span>{selectedMeta.physicsLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Best {bestMap[selectedId]}</span>
                </div>
                <div className="mt-6 flex items-center gap-3">
                  <button
                    type="button"
                    data-start="true"
                    onClick={() => startGame(selectedId)}
                    className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg font-semibold text-sm text-[#11151C] transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
                    style={{ backgroundColor: selectedMeta.accent }}
                  >
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span>Play Game</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? 'Unmute sound' : 'Mute sound'}
                    className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-[#1B222C]/90 text-[#F3EFE4] border border-[#F3EFE4]/15 hover:border-[#F3EFE4]/40 transition-colors cursor-pointer shrink-0"
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom 5-Cabinet Arcade Strip + Single Flat Control Hint */}
          <div className="w-full max-w-6xl pointer-events-auto">
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
              role="group"
              aria-label="Choose a physics game"
            >
              {GAMES.map((game) => {
                const isSelected = game.id === selectedId;
                return (
                  <button
                    key={game.id}
                    type="button"
                    onClick={() => {
                      if (selectedId === game.id) {
                        startGame(game.id);
                      } else {
                        sound.playTick(560 + game.index * 55);
                        setSelectedId(game.id);
                      }
                    }}
                    aria-pressed={isSelected}
                    aria-label={`Select ${game.title}`}
                    className={`group text-left rounded-xl overflow-hidden transition-transform duration-150 cursor-pointer border ${
                      isSelected
                        ? 'bg-[#1A222D]/95 border-[#F3EFE4]/85 -translate-y-1 shadow-xl'
                        : 'bg-[#121821]/88 border-[#F3EFE4]/14 hover:border-[#F3EFE4]/40 hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="relative h-20 sm:h-24 w-full overflow-hidden border-b border-black/30">
                      <CabinetThumb id={game.id} />
                      <span
                        className="absolute top-2 left-2 w-5 h-5 rounded flex items-center justify-center text-[11px] font-mono font-bold text-[#11151C]"
                        style={{ backgroundColor: game.accent }}
                      >
                        {game.index}
                      </span>
                    </div>
                    <div className="px-3 py-2.5">
                      <div
                        className="text-sm font-semibold text-[#F3EFE4] truncate"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {game.title}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#F3EFE4]/60 font-mono">
                        <span className="truncate">{game.physicsLabel.split(' ')[0]}</span>
                        <span className="tabular-nums shrink-0">{bestMap[game.id]}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 text-xs font-mono text-[#F3EFE4]/65 hud-text-shadow truncate">
              {selectedMeta.controlsHint} · 1–5 Switch Game · Enter Play
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE PLAYING HUD: Low-Occlusion Perimeter Clusters (No backdrop-blur) */}
      {shellState === 'playing' && (
        <div className="fixed inset-0 pointer-events-none p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-4">
            {/* Top-left Score & Level Readout */}
            <div
              className="flex items-center gap-5 px-4 py-2 rounded-xl"
              style={{
                backgroundColor: isLightHud ? 'rgba(255,255,255,0.82)' : 'rgba(12,17,24,0.78)',
                color: isLightHud ? '#1D2930' : '#F3EFE4',
                border: isLightHud ? '1px solid rgba(29,41,48,0.14)' : '1px solid rgba(243,239,228,0.14)',
              }}
            >
              <div>
                <div className="text-[10px] font-mono tracking-wider opacity-65">SCORE</div>
                <div
                  data-testid="hud-score"
                  className="text-2xl leading-none font-bold tabular-nums"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {hud.score}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono tracking-wider opacity-65">{hud.levelLabel}</div>
                <div
                  className="text-2xl leading-none font-bold tabular-nums"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {hud.levelValue}
                </div>
              </div>
              {hud.secondaryValue && (
                <div className="hidden sm:block">
                  <div className="text-[10px] font-mono tracking-wider opacity-65">{hud.secondaryLabel}</div>
                  <div className="text-sm font-mono font-semibold tabular-nums leading-tight mt-0.5">
                    {hud.secondaryValue}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-1" aria-label={`Remaining: ${hud.pipsCurrent} of ${hud.pipsMax}`}>
                {Array.from({ length: hud.pipsMax }).map((_, i) => (
                  <HudPipIcon
                    key={i}
                    kind={hud.pipsKind}
                    filled={i < hud.pipsCurrent}
                    accent={activeMeta.accent}
                  />
                ))}
              </div>
            </div>

            {/* Top-right Utility Icon Cluster */}
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  toggleMute();
                }}
                aria-label={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  backgroundColor: isLightHud ? 'rgba(255,255,255,0.84)' : 'rgba(12,17,24,0.8)',
                  color: isLightHud ? '#1D2930' : '#F3EFE4',
                  border: isLightHud ? '1px solid rgba(29,41,48,0.16)' : '1px solid rgba(243,239,228,0.16)',
                }}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  restartCurrent();
                }}
                aria-label="Restart game (R)"
                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  backgroundColor: isLightHud ? 'rgba(255,255,255,0.84)' : 'rgba(12,17,24,0.8)',
                  color: isLightHud ? '#1D2930' : '#F3EFE4',
                  border: isLightHud ? '1px solid rgba(29,41,48,0.16)' : '1px solid rgba(243,239,228,0.16)',
                }}
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  togglePause();
                }}
                aria-label="Pause game (P)"
                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  backgroundColor: isLightHud ? 'rgba(255,255,255,0.84)' : 'rgba(12,17,24,0.8)',
                  color: isLightHud ? '#1D2930' : '#F3EFE4',
                  border: isLightHud ? '1px solid rgba(29,41,48,0.16)' : '1px solid rgba(243,239,228,0.16)',
                }}
              >
                <Pause className="w-4 h-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  returnToTitle();
                }}
                aria-label="All games menu"
                className="w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer"
                style={{
                  backgroundColor: isLightHud ? 'rgba(255,255,255,0.84)' : 'rgba(12,17,24,0.8)',
                  color: isLightHud ? '#1D2930' : '#F3EFE4',
                  border: isLightHud ? '1px solid rgba(29,41,48,0.16)' : '1px solid rgba(243,239,228,0.16)',
                }}
              >
                <Grid2X2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Bottom minimal meter + flat control line */}
          <div className="flex items-end justify-between gap-4">
            {hud.meterLabel && hud.meterValue !== undefined ? (
              <div
                className="px-3.5 py-2 rounded-lg flex items-center gap-3"
                style={{
                  backgroundColor: isLightHud ? 'rgba(255,255,255,0.84)' : 'rgba(12,17,24,0.78)',
                  color: isLightHud ? '#1D2930' : '#F3EFE4',
                  border: isLightHud ? '1px solid rgba(29,41,48,0.14)' : '1px solid rgba(243,239,228,0.14)',
                }}
              >
                <span className="text-[11px] font-mono font-semibold tracking-wider">
                  {hud.meterLabel}
                </span>
                <div className="w-28 h-2.5 rounded-full bg-black/30 overflow-hidden">
                  <div
                    className="h-full transition-transform duration-75 origin-left rounded-full"
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(1, hud.meterValue))})`,
                      backgroundColor: hud.meterCritical ? '#E05A40' : activeMeta.accent,
                    }}
                  />
                </div>
              </div>
            ) : (
              <span />
            )}

            <div className="hidden md:block text-xs font-mono truncate text-[#F3EFE4]/78 hud-text-shadow">
              {activeMeta.controlsHint}
            </div>
          </div>
        </div>
      )}

      {/* PAUSED MODAL */}
      {shellState === 'paused' && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 14, 20, 0.72)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Game paused"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#161D27] border border-[#F3EFE4]/15 p-6 text-[#F3EFE4] shadow-2xl">
            <div className="text-xs font-mono text-[#F3EFE4]/55">{activeMeta.title}</div>
            <h2 className="mt-1 text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              Paused
            </h2>
            <p className="mt-2 text-sm text-[#F3EFE4]/75 leading-relaxed">{activeMeta.objective}</p>

            <div className="mt-4 py-3 border-y border-[#F3EFE4]/10 flex items-center justify-between text-sm font-mono tabular-nums">
              <span className="text-[#F3EFE4]/60">Score / Best</span>
              <span>
                {hud.score} / {hud.best}
              </span>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="w-full py-2.5 px-4 rounded-lg font-semibold text-sm text-[#11151C] cursor-pointer transition-opacity hover:opacity-90"
                style={{ backgroundColor: activeMeta.accent }}
              >
                Resume
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={restartCurrent}
                  className="py-2.5 px-3 rounded-lg font-medium text-sm bg-[#232D3B] text-[#F3EFE4] hover:bg-[#2C3849] cursor-pointer"
                >
                  Restart
                </button>
                <button
                  type="button"
                  onClick={returnToTitle}
                  className="py-2.5 px-3 rounded-lg font-medium text-sm bg-[#232D3B] text-[#F3EFE4] hover:bg-[#2C3849] cursor-pointer"
                >
                  All Games
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER / END SNAPSHOT MODAL */}
      {shellState === 'gameover' && endSnapshot && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 14, 20, 0.78)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Game over"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#161D27] border border-[#F3EFE4]/15 p-6 text-[#F3EFE4] shadow-2xl">
            <div className="text-xs font-mono text-[#F3EFE4]/55">{activeMeta.title}</div>
            <h2 className="mt-1 text-2xl font-bold" style={{ fontFamily: 'var(--font-display)' }}>
              {endSnapshot.outcome === 'victory' ? 'Run Complete' : 'Game Over'}
            </h2>
            {endSnapshot.outcomeSummary && (
              <p className="mt-1.5 text-sm text-[#F3EFE4]/75">{endSnapshot.outcomeSummary}</p>
            )}

            <div className="mt-5 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-xl bg-[#10161E] border border-[#F3EFE4]/10 py-3 px-2">
                <div className="text-[10px] font-mono text-[#F3EFE4]/55">SCORE</div>
                <div className="mt-1 text-lg font-bold tabular-nums">{endSnapshot.score}</div>
              </div>
              <div className="rounded-xl bg-[#10161E] border border-[#F3EFE4]/10 py-3 px-2">
                <div className="text-[10px] font-mono text-[#F3EFE4]/55">BEST</div>
                <div className="mt-1 text-lg font-bold tabular-nums">{endSnapshot.best}</div>
              </div>
              <div className="rounded-xl bg-[#10161E] border border-[#F3EFE4]/10 py-3 px-2">
                <div className="text-[10px] font-mono text-[#F3EFE4]/55 truncate">
                  {(endSnapshot.outcomeStatLabel ?? endSnapshot.levelLabel).toUpperCase()}
                </div>
                <div className="mt-1 text-lg font-bold tabular-nums">
                  {endSnapshot.outcomeStatValue ?? endSnapshot.levelValue}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                data-start="true"
                onClick={restartCurrent}
                className="w-full py-2.5 px-4 rounded-lg font-semibold text-sm text-[#11151C] cursor-pointer transition-opacity hover:opacity-90"
                style={{ backgroundColor: activeMeta.accent }}
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={returnToTitle}
                className="w-full py-2.5 px-4 rounded-lg font-medium text-sm bg-[#232D3B] text-[#F3EFE4] hover:bg-[#2C3849] cursor-pointer"
              >
                All Games
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
