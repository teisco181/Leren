import React from 'react';

export type RunnerBiomeId = 0 | 1 | 2;

export interface RunnerCharacterProps {
  lean: -1 | 0 | 1;
  reaction: 'none' | 'correct' | 'wrong';
  paused: boolean;
  accentColor?: string;
}

export const RunnerCharacter: React.FC<RunnerCharacterProps> = ({
  lean,
  reaction,
  paused,
  accentColor = '#4F46E5',
}) => {
  const tiltDeg = lean === -1 ? -9 : lean === 1 ? 9 : 0;
  const reactionClass =
    reaction === 'correct'
      ? 'lr-hop'
      : reaction === 'wrong'
        ? 'game-shake'
        : '';

  return (
    <div
      className={`relative select-none pointer-events-none transition-transform duration-200 ease-out ${
        paused ? 'lr-paused' : ''
      } ${reactionClass}`}
      style={{
        transform: `rotate(${tiltDeg}deg)`,
      }}
      aria-hidden="true"
    >
      {/* Positive aura on correct answer */}
      {reaction === 'correct' && (
        <div className="absolute -inset-3 rounded-full bg-amber-300/40 blur-md animate-pulse pointer-events-none" />
      )}

      {/* Ground shadow */}
      <div className="mx-auto w-14 h-3.5 rounded-full bg-slate-950/30 blur-[2px] translate-y-[84px]" />

      <svg
        viewBox="0 0 120 120"
        className="w-20 h-20 sm:w-24 sm:h-24 drop-shadow-[0_6px_10px_rgba(15,23,42,0.28)]"
      >
        <g className="lr-bob">
          {/* Flowing Scarf */}
          <g className="lr-scarf">
            <path
              d="M48 45 C32 42, 20 50, 14 45 C22 57, 36 56, 52 50 Z"
              fill="#F59E0B"
              stroke="#B45309"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </g>

          {/* Left Arm */}
          <g className="lr-arm-left">
            <rect
              x="34"
              y="49"
              width="10"
              height="22"
              rx="5"
              fill="#38BDF8"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <circle cx="39" cy="72" r="4.5" fill="#FDE68A" stroke="#0F172A" strokeWidth="1.8" />
          </g>

          {/* Right Arm */}
          <g className="lr-arm-right">
            <rect
              x="76"
              y="49"
              width="10"
              height="22"
              rx="5"
              fill="#38BDF8"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <circle cx="81" cy="72" r="4.5" fill="#FDE68A" stroke="#0F172A" strokeWidth="1.8" />
          </g>

          {/* Left Leg & Sneaker */}
          <g className="lr-leg-left">
            <rect
              x="47"
              y="73"
              width="11"
              height="24"
              rx="5.5"
              fill="#1E293B"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <rect
              x="43"
              y="92"
              width="18"
              height="9"
              rx="4.5"
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <path d="M46 97 H58" stroke="#F43F5E" strokeWidth="2.4" strokeLinecap="round" />
          </g>

          {/* Right Leg & Sneaker */}
          <g className="lr-leg-right">
            <rect
              x="62"
              y="73"
              width="11"
              height="24"
              rx="5.5"
              fill="#1E293B"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <rect
              x="59"
              y="92"
              width="18"
              height="9"
              rx="4.5"
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <path d="M62 97 H74" stroke="#F43F5E" strokeWidth="2.4" strokeLinecap="round" />
          </g>

          {/* Backpack */}
          <rect
            x="40"
            y="46"
            width="40"
            height="32"
            rx="12"
            fill={accentColor}
            stroke="#0F172A"
            strokeWidth="2.2"
          />
          {/* Little book emblem on backpack */}
          <rect
            x="51"
            y="54"
            width="18"
            height="14"
            rx="3"
            fill="#FEF3C7"
            stroke="#0F172A"
            strokeWidth="1.6"
          />
          <line x1="60" y1="54" x2="60" y2="68" stroke="#0F172A" strokeWidth="1.4" />

          {/* Jacket Collar */}
          <ellipse
            cx="60"
            cy="46"
            rx="16"
            ry="6"
            fill="#F59E0B"
            stroke="#0F172A"
            strokeWidth="2"
          />

          {/* Head */}
          <circle
            cx="60"
            cy="30"
            r="16"
            fill="#FDE68A"
            stroke="#0F172A"
            strokeWidth="2.2"
          />
          {/* Rosy cheeks */}
          <circle cx="50" cy="33" r="2.4" fill="#FB7185" opacity="0.55" />
          <circle cx="70" cy="33" r="2.4" fill="#FB7185" opacity="0.55" />

          {/* Friendly Cap / Explorer Helmet */}
          <path
            d="M43 27 C44 13, 76 13, 77 27 Z"
            fill={accentColor}
            stroke="#0F172A"
            strokeWidth="2.2"
          />
          <rect
            x="41"
            y="24"
            width="38"
            height="5"
            rx="2.5"
            fill="#F59E0B"
            stroke="#0F172A"
            strokeWidth="1.8"
          />
          {/* Explorer Star Emblem */}
          <circle cx="60" cy="20" r="3.2" fill="#FEF08A" />
        </g>
      </svg>
    </div>
  );
};

export const BiomeRoadProp: React.FC<{ biome: RunnerBiomeId; variant: number }> = ({
  biome,
  variant,
}) => {
  if (biome === 0) {
    // Sunny Island: Palm tree or sunny beacon
    if (variant % 2 === 0) {
      return (
        <svg viewBox="0 0 64 80" className="w-12 h-16 drop-shadow-sm" aria-hidden="true">
          <path d="M30 76 Q33 50 28 30" stroke="#92400E" strokeWidth="7" strokeLinecap="round" fill="none" />
          <path d="M28 30 C14 22, 6 30, 8 36 C16 32, 22 32, 28 30 Z" fill="#10B981" />
          <path d="M28 30 C44 20, 54 28, 52 35 C44 31, 36 31, 28 30 Z" fill="#059669" />
          <path d="M28 29 C18 12, 34 8, 42 18 C36 22, 32 25, 28 29 Z" fill="#34D399" />
          <circle cx="26" cy="33" r="3" fill="#78350F" />
          <circle cx="32" cy="33" r="3" fill="#78350F" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 64 72" className="w-11 h-14 drop-shadow-sm" aria-hidden="true">
        <rect x="29" y="24" width="6" height="44" rx="3" fill="#F59E0B" />
        <path d="M35 26 L56 35 L35 44 Z" fill="#FB7185" />
        <circle cx="32" cy="22" r="5" fill="#FEF08A" />
      </svg>
    );
  }

  if (biome === 1) {
    // Green Valley: Round tree or floating study signpost
    if (variant % 2 === 0) {
      return (
        <svg viewBox="0 0 64 80" className="w-12 h-16 drop-shadow-sm" aria-hidden="true">
          <rect x="28" y="46" width="8" height="28" rx="3" fill="#78350F" />
          <circle cx="32" cy="36" r="19" fill="#16A34A" />
          <circle cx="22" cy="39" r="12" fill="#22C55E" />
          <circle cx="42" cy="39" r="12" fill="#15803D" />
          <circle cx="27" cy="28" r="3" fill="#FBBF24" />
          <circle cx="38" cy="33" r="2.5" fill="#FDE68A" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 64 72" className="w-11 h-14 drop-shadow-sm" aria-hidden="true">
        <rect x="29" y="28" width="6" height="40" rx="3" fill="#78350F" />
        <rect x="14" y="16" width="36" height="22" rx="6" fill="#FEF3C7" stroke="#D97706" strokeWidth="2.5" />
        <path d="M22 24 H42 M22 30 H36" stroke="#92400E" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  }

  // Future Learning City: glowing study lamp or cyber holo-book
  if (variant % 2 === 0) {
    return (
      <svg viewBox="0 0 64 80" className="w-12 h-16 drop-shadow-sm" aria-hidden="true">
        <rect x="29" y="22" width="6" height="54" rx="3" fill="#475569" />
        <path d="M20 22 Q32 10 44 22 Z" fill="#22D3EE" />
        <circle cx="32" cy="24" r="6" fill="#A5F3FC" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 72" className="w-11 h-14 drop-shadow-sm" aria-hidden="true">
      <polygon points="32,12 52,26 44,52 20,52 12,26" fill="#312E81" stroke="#38BDF8" strokeWidth="2.5" />
      <polygon points="32,20 42,30 32,42 22,30" fill="#38BDF8" opacity="0.85" />
    </svg>
  );
};

export const LEARN_RUNNERS_COVER_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38BDF8"/>
        <stop offset="60%" stop-color="#BAE6FD"/>
        <stop offset="100%" stop-color="#FEF3C7"/>
      </linearGradient>
      <linearGradient id="road" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#334155"/>
        <stop offset="100%" stop-color="#1E293B"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#sky)"/>
    <circle cx="520" cy="76" r="38" fill="#FDE047"/>
    <path d="M0 205 Q120 155 260 190 T520 175 L640 195 L640 360 L0 360 Z" fill="#10B981"/>
    <polygon points="210,188 430,188 600,360 40,360" fill="url(#road)"/>
    <line x1="285" y1="188" x2="225" y2="360" stroke="#F8FAFC" stroke-width="5" stroke-dasharray="16 14" opacity="0.75"/>
    <line x1="355" y1="188" x2="415" y2="360" stroke="#F8FAFC" stroke-width="5" stroke-dasharray="16 14" opacity="0.75"/>
    <rect x="135" y="196" width="110" height="44" rx="10" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
    <rect x="265" y="196" width="110" height="44" rx="10" fill="#DCFCE7" stroke="#16A34A" stroke-width="4"/>
    <rect x="395" y="196" width="110" height="44" rx="10" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
    <circle cx="320" cy="292" r="22" fill="#4F46E5" stroke="#0F172A" stroke-width="3"/>
    <circle cx="320" cy="264" r="14" fill="#FDE68A" stroke="#0F172A" stroke-width="3"/>
    <path d="M304 260 C306 246 334 246 336 260 Z" fill="#F59E0B" stroke="#0F172A" stroke-width="2.5"/>
  </svg>`
)}`;
