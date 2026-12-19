import type { GameId } from '../types';
import type { EngineCallbacks, GameEngine } from './base';
import { OrbitalEngine } from './orbitalEngine';
import { PendulumEngine } from './pendulumEngine';
import { PinballEngine } from './pinballEngine';
import { LanderEngine } from './landerEngine';
import { RicochetEngine } from './ricochetEngine';

export function createGameEngine(id: GameId, callbacks: EngineCallbacks): GameEngine {
  switch (id) {
    case 'orbital':
      return new OrbitalEngine(callbacks);
    case 'pendulum':
      return new PendulumEngine(callbacks);
    case 'pinball':
      return new PinballEngine(callbacks);
    case 'lander':
      return new LanderEngine(callbacks);
    case 'ricochet':
      return new RicochetEngine(callbacks);
  }
}
