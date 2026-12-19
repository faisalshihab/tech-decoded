export type GameId = 'orbital' | 'pendulum' | 'pinball' | 'lander' | 'ricochet';

export type ShellState = 'title' | 'playing' | 'paused' | 'gameover';

export interface GameMeta {
  id: GameId;
  index: number;
  title: string;
  physicsLabel: string;
  tagline: string;
  controlsHint: string;
  accent: string;
  surface: string;
  textOnSurface: string;
  objective: string;
  isLightCanvas: boolean;
}

export interface HudSnapshot {
  score: number;
  best: number;
  levelLabel: string;
  levelValue: number;
  /** Discrete pips (lives, balls, beacons remaining, etc.) */
  pipsCurrent: number;
  pipsMax: number;
  pipsKind: 'hull' | 'ball' | 'beacon' | 'heart' | 'crate';
  /** Optional secondary bar (0..1) e.g. Fuel, Charge, Tilt */
  meterLabel?: string;
  meterValue?: number;
  meterCritical?: boolean;
  /** Optional concise integer readout e.g. Combo x4, Speed 18 m/s */
  secondaryLabel?: string;
  secondaryValue?: string;
  /** Compact action cue shown briefly or contextually */
  hint?: string;
  /** If true, end screen is a victory */
  outcome?: 'victory' | 'defeat';
  outcomeSummary?: string;
  outcomeStatLabel?: string;
  outcomeStatValue?: string;
}

export const GAMES: GameMeta[] = [
  {
    id: 'orbital',
    index: 1,
    title: 'Orbital Slingshot',
    physicsLabel: 'Newtonian Gravity',
    tagline: 'Bend trajectories around brass planets to gather beacons and reach the relay.',
    controlsHint: 'A/D or Arrows Rotate · W/Up Thrust · Space Boost · Esc Pause',
    accent: '#E8B04B',
    surface: '#0E1626',
    textOnSurface: '#F3EFE4',
    objective: 'Collect every golden beacon, then fly through the open relay ring.',
    isLightCanvas: false,
  },
  {
    id: 'pendulum',
    index: 2,
    title: 'Timber Pendulum',
    physicsLabel: 'Momentum & Rigid Stacks',
    tagline: 'Pump the crane chain, adjust rope length, and release the iron ball to topple towers.',
    controlsHint: 'A/D or Arrows Swing · W/S Rope Length · Space Release · Esc Pause',
    accent: '#D95032',
    surface: '#EAEFE9',
    textOnSurface: '#1D2930',
    objective: 'Knock every crimson target crate off the plinth before running out of iron balls.',
    isLightCanvas: true,
  },
  {
    id: 'pinball',
    index: 3,
    title: 'Glacier Bounce',
    physicsLabel: 'Impulse & Restitution',
    tagline: 'Fast alpine pinball with angular flipper velocity, slingshots, drop targets, and tilt.',
    controlsHint: 'Z / Left & / / Right Flippers · Space / Down Launch · Shift Nudge',
    accent: '#EC5B3A',
    surface: '#D8EAEF',
    textOnSurface: '#0D2B36',
    objective: 'Light all three ice drop targets to boost your multiplier and chain bumper hits.',
    isLightCanvas: true,
  },
  {
    id: 'lander',
    index: 4,
    title: 'Canyon Hopper',
    physicsLabel: 'Torque & Thrust Vectoring',
    tagline: 'Counter gravity and canyon crosswinds to set your pod softly on survey mesas.',
    controlsHint: 'A/D or Arrows Tilt · W/Up/Space Thrust · S/Down Stabilize · Esc Pause',
    accent: '#38B2A6',
    surface: '#1F1824',
    textOnSurface: '#F6EDE1',
    objective: 'Touch down upright at safe vertical speed before fuel runs dry.',
    isLightCanvas: false,
  },
  {
    id: 'ricochet',
    index: 5,
    title: 'Ricochet Squash',
    physicsLabel: 'Angle Reflection & Spin',
    tagline: 'Deflect with paddle English, charge dash-smashes, and clear shifting barrier waves.',
    controlsHint: 'A/D or Arrows Move · Space / W / Up Launch & Smash · Esc Pause',
    accent: '#F0A83C',
    surface: '#1A332A',
    textOnSurface: '#F4F1E8',
    objective: 'Break all reinforced court tiles while deflecting patrolling hazards.',
    isLightCanvas: false,
  },
];

export function getGameMeta(id: GameId): GameMeta {
  return GAMES.find((g) => g.id === id) ?? GAMES[0];
}

export function isValidGameId(value: string | null): value is GameId {
  return GAMES.some((g) => g.id === value);
}
