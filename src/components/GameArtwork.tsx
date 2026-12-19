import type { GameId, HudSnapshot } from '../game/types';

export function KinetikaLockup({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 380 86"
      className={className}
      role="img"
      aria-label="Kinetika"
    >
      {/* Orbital emblem mark */}
      <g transform="translate(42, 43)">
        <circle cx="0" cy="0" r="30" fill="#17202B" stroke="#E8B04B" strokeWidth="2.5" />
        <ellipse
          cx="0"
          cy="0"
          rx="36"
          ry="13"
          transform="rotate(-26)"
          fill="none"
          stroke="#F3EFE4"
          strokeWidth="2"
          strokeDasharray="6 4"
        />
        <circle cx="0" cy="0" r="11" fill="#E8B04B" />
        <circle cx="-3.5" cy="-3.5" r="3.5" fill="#FFF4D2" opacity="0.8" />
        <circle cx="29" cy="-14" r="5" fill="#EC5B3A" stroke="#11151C" strokeWidth="1.5" />
      </g>
      <text
        x="96"
        y="56"
        fill="#F3EFE4"
        fontFamily="'Bricolage Grotesque', system-ui, sans-serif"
        fontWeight="800"
        fontSize="54"
        letterSpacing="-1.5"
      >
        Kinetika
      </text>
      <text
        x="98"
        y="76"
        fill="rgba(243,239,228,0.68)"
        fontFamily="'JetBrains Mono', monospace"
        fontWeight="500"
        fontSize="12"
        letterSpacing="2.2"
      >
        FIVE PHYSICS ARCADE GAMES
      </text>
    </svg>
  );
}

export function CabinetThumb({ id }: { id: GameId }) {
  switch (id) {
    case 'orbital':
      return (
        <svg viewBox="0 0 180 96" className="w-full h-full block" aria-hidden="true">
          <rect width="180" height="96" fill="#0E1626" />
          <circle cx="94" cy="48" r="34" fill="none" stroke="rgba(232,176,75,0.22)" strokeWidth="1.5" />
          <circle cx="94" cy="48" r="50" fill="none" stroke="rgba(232,176,75,0.12)" strokeWidth="1.2" />
          <ellipse cx="94" cy="48" rx="34" ry="8" transform="rotate(-18 94 48)" fill="none" stroke="rgba(232,176,75,0.55)" strokeWidth="2.5" />
          <circle cx="94" cy="48" r="18" fill="#C66A4B" />
          <circle cx="88" cy="42" r="9" fill="rgba(255,240,210,0.2)" />
          <path d="M26 70 Q58 14 128 24" fill="none" stroke="#E8B04B" strokeWidth="1.8" strokeDasharray="4 4" />
          <polygon points="48,46 34,39 38,47 34,53" fill="#F3EFE4" stroke="#0B1220" strokeWidth="1.5" transform="rotate(-24 41 46)" />
          <polygon points="142,22 148,28 142,34 136,28" fill="#E8B04B" />
          <circle cx="152" cy="70" r="9" fill="none" stroke="#5AD1C4" strokeWidth="2.5" strokeDasharray="5 3" />
        </svg>
      );
    case 'pendulum':
      return (
        <svg viewBox="0 0 180 96" className="w-full h-full block" aria-hidden="true">
          <rect width="180" height="96" fill="#DCE7E9" />
          <rect x="0" y="78" width="180" height="18" fill="#38464E" />
          <polyline points="18,78 18,14 58,14" fill="none" stroke="#33424B" strokeWidth="4.5" />
          <line x1="56" y1="14" x2="36" y2="54" stroke="#1E2A30" strokeWidth="2" />
          <circle cx="56" cy="14" r="4.5" fill="#D95032" stroke="#1E2A30" strokeWidth="1.5" />
          <circle cx="36" cy="54" r="9.5" fill="#212B32" stroke="#0F1518" strokeWidth="1.5" />
          <circle cx="33" cy="51" r="2.5" fill="rgba(255,255,255,0.4)" />
          <rect x="108" y="42" width="10" height="36" fill="#C48F55" stroke="#1E2A30" strokeWidth="1.5" />
          <rect x="148" y="42" width="10" height="36" fill="#C48F55" stroke="#1E2A30" strokeWidth="1.5" />
          <rect x="104" y="32" width="58" height="10" fill="#C48F55" stroke="#1E2A30" strokeWidth="1.5" />
          <rect x="124" y="59" width="18" height="19" fill="#D95032" stroke="#1E2A30" strokeWidth="1.5" />
          <rect x="124" y="13" width="18" height="19" fill="#D95032" stroke="#1E2A30" strokeWidth="1.5" />
          <path d="M46 54 Q76 42 104 48" fill="none" stroke="#D95032" strokeWidth="1.6" strokeDasharray="3 3" />
        </svg>
      );
    case 'pinball':
      return (
        <svg viewBox="0 0 180 96" className="w-full h-full block" aria-hidden="true">
          <rect width="180" height="96" fill="#0D3442" />
          <rect x="28" y="6" width="124" height="84" rx="14" fill="#D8EAEF" stroke="#082029" strokeWidth="3" />
          <circle cx="72" cy="30" r="10" fill="#EC5B3A" stroke="#0D3442" strokeWidth="2" />
          <circle cx="108" cy="30" r="10" fill="#0E5B6B" stroke="#0D3442" strokeWidth="2" />
          <circle cx="90" cy="48" r="8.5" fill="#E8A83E" stroke="#0D3442" strokeWidth="2" />
          <line x1="56" y1="70" x2="83" y2="79" stroke="#0D3442" strokeWidth="9" strokeLinecap="round" />
          <line x1="56" y1="70" x2="83" y2="79" stroke="#EC5B3A" strokeWidth="5" strokeLinecap="round" />
          <line x1="124" y1="70" x2="97" y2="79" stroke="#0D3442" strokeWidth="9" strokeLinecap="round" />
          <line x1="124" y1="70" x2="97" y2="79" stroke="#EC5B3A" strokeWidth="5" strokeLinecap="round" />
          <circle cx="96" cy="64" r="5" fill="#FFFFFF" stroke="#0D3442" strokeWidth="1.5" />
        </svg>
      );
    case 'lander':
      return (
        <svg viewBox="0 0 180 96" className="w-full h-full block" aria-hidden="true">
          <rect width="180" height="96" fill="#2A1B26" />
          <circle cx="92" cy="46" r="24" fill="rgba(229,152,92,0.28)" />
          <polygon points="0,96 0,58 32,68 62,74 106,74 128,54 156,64 180,48 180,96" fill="#1C1216" />
          <line x1="62" y1="74" x2="106" y2="74" stroke="#38B2A6" strokeWidth="4" />
          <polyline points="0,58 32,68 62,74 106,74 128,54 156,64 180,48" fill="none" stroke="#C97B51" strokeWidth="1.8" />
          <g transform="translate(84,38) rotate(-10)">
            <polygon points="-4,9 0,21 4,9" fill="#38B2A6" />
            <line x1="-6" y1="5" x2="-10" y2="12" stroke="#F6EDE1" strokeWidth="2" />
            <line x1="6" y1="5" x2="10" y2="12" stroke="#F6EDE1" strokeWidth="2" />
            <polygon points="0,-10 8,-2 7,7 -7,7 -8,-2" fill="#F6EDE1" stroke="#1B1418" strokeWidth="1.5" />
            <circle cx="0" cy="-1" r="3" fill="#38B2A6" />
          </g>
        </svg>
      );
    case 'ricochet':
      return (
        <svg viewBox="0 0 180 96" className="w-full h-full block" aria-hidden="true">
          <rect width="180" height="96" fill="#1A332A" />
          <rect x="12" y="10" width="156" height="76" fill="none" stroke="rgba(244,241,232,0.22)" strokeWidth="2" />
          <rect x="24" y="18" width="28" height="10" rx="2" fill="#C5D3CD" stroke="#10211A" strokeWidth="1.5" />
          <rect x="57" y="18" width="28" height="10" rx="2" fill="#E6B24C" stroke="#10211A" strokeWidth="1.5" />
          <rect x="90" y="18" width="28" height="10" rx="2" fill="#D95436" stroke="#10211A" strokeWidth="1.5" />
          <rect x="123" y="18" width="28" height="10" rx="2" fill="#E6B24C" stroke="#10211A" strokeWidth="1.5" />
          <rect x="40" y="32" width="28" height="10" rx="2" fill="#E6B24C" stroke="#10211A" strokeWidth="1.5" />
          <rect x="73" y="32" width="28" height="10" rx="2" fill="#E6B24C" stroke="#10211A" strokeWidth="1.5" />
          <rect x="106" y="32" width="28" height="10" rx="2" fill="#C5D3CD" stroke="#10211A" strokeWidth="1.5" />
          <path d="M90 73 L114 48" stroke="rgba(240,168,60,0.65)" strokeWidth="2" strokeDasharray="4 3" />
          <circle cx="114" cy="48" r="5" fill="#F0A83C" stroke="#0E1C17" strokeWidth="1.5" />
          <rect x="64" y="74" width="52" height="9" rx="4" fill="#F4F1E8" stroke="#0E1C17" strokeWidth="1.8" />
          <rect x="83" y="75.5" width="14" height="6" fill="#D95436" />
        </svg>
      );
  }
}

export function HudPipIcon({ kind, filled, accent }: { kind: HudSnapshot['pipsKind']; filled: boolean; accent: string }) {
  const fill = filled ? accent : 'rgba(255,255,255,0.08)';
  const stroke = filled ? '#0D1318' : 'rgba(255,255,255,0.34)';
  if (kind === 'hull') {
    return (
      <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
        <path d="M12 2.5L20 18.5L12 15.5L4 18.5L12 2.5Z" fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        {filled && <circle cx="12" cy="10.5" r="1.8" fill="#FFFFFF" opacity="0.7" />}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" fill={fill} stroke={stroke} strokeWidth="2" />
      {filled && <circle cx="9.5" cy="9.5" r="2.2" fill="#FFFFFF" opacity="0.7" />}
    </svg>
  );
}
