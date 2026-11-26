import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import {
  BiomeRoadProp,
  RunnerBiomeId,
  RunnerCharacter,
} from './RunnerCharacter';

export interface GateFeedbackState {
  pickedLane: 0 | 1 | 2;
  correctLane: 0 | 1 | 2;
  isCorrect: boolean;
  pointsDelta?: number;
}

export interface LearnRunnersWorldProps {
  biome: RunnerBiomeId;
  lane: 0 | 1 | 2;
  lean: -1 | 0 | 1;
  paused: boolean;
  isPlaying: boolean;
  reaction: 'none' | 'correct' | 'wrong';
  gates?: [string, string, string] | null;
  gateProgress?: number; // 0 (horizon) -> 1 (runner line)
  gateFeedback?: GateFeedbackState | null;
  onSelectLaneGate?: (laneIndex: 0 | 1 | 2) => void;
  topHud?: React.ReactNode;
  questionCard?: React.ReactNode;
  bottomControls?: React.ReactNode;
  overlay?: React.ReactNode;
  feedbackBanner?: React.ReactNode;
  accentColor?: string;
}

interface BiomeTheme {
  name: string;
  skyGradient: string;
  groundClass: string;
  hillBack: string;
  hillFront: string;
  roadFill: string;
  roadEdge: string;
  laneGlow: string;
  isNight: boolean;
}

const BIOMES: Record<RunnerBiomeId, BiomeTheme> = {
  0: {
    name: 'Zonnig Eiland',
    skyGradient: 'from-sky-400 via-sky-200 to-amber-100',
    groundClass: 'bg-gradient-to-b from-emerald-400 via-emerald-500 to-teal-600',
    hillBack: '#38BDF8',
    hillFront: '#10B981',
    roadFill: '#334155',
    roadEdge: '#FDE68A',
    laneGlow: 'rgba(250, 204, 21, 0.25)',
    isNight: false,
  },
  1: {
    name: 'Groene Vallei',
    skyGradient: 'from-cyan-400 via-teal-100 to-lime-100',
    groundClass: 'bg-gradient-to-b from-lime-500 via-emerald-600 to-green-700',
    hillBack: '#34D399',
    hillFront: '#059669',
    roadFill: '#3F3F46',
    roadEdge: '#BEF264',
    laneGlow: 'rgba(52, 211, 153, 0.28)',
    isNight: false,
  },
  2: {
    name: 'Toekomststad',
    skyGradient: 'from-indigo-950 via-indigo-800 to-cyan-600',
    groundClass: 'bg-gradient-to-b from-slate-800 via-indigo-950 to-slate-950',
    hillBack: '#312E81',
    hillFront: '#1E1B4B',
    roadFill: '#0F172A',
    roadEdge: '#22D3EE',
    laneGlow: 'rgba(34, 211, 238, 0.28)',
    isNight: true,
  },
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

const LANE_FG_X = [18, 50, 82] as const;
const LANE_BG_X = [25, 50, 75] as const;

export const LearnRunnersWorld: React.FC<LearnRunnersWorldProps> = ({
  biome,
  lane,
  lean,
  paused,
  isPlaying,
  reaction,
  gates,
  gateProgress = 0.25,
  gateFeedback,
  onSelectLaneGate,
  topHud,
  questionCard,
  bottomControls,
  overlay,
  feedbackBanner,
  accentColor = '#4F46E5',
}) => {
  const reducedMotion = usePrefersReducedMotion();
  const [trackPhase, setTrackPhase] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);

  // Smooth roadside prop loop (freezes cleanly when paused or reduced motion)
  useEffect(() => {
    if (paused || reducedMotion) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTimeRef.current = 0;
      return;
    }

    const speed = isPlaying ? 0.34 : 0.16;
    const tick = (now: number) => {
      if (lastTimeRef.current > 0) {
        const dt = Math.min(0.05, (now - lastTimeRef.current) / 1000);
        setTrackPhase((prev) => (prev + dt * speed) % 1);
      }
      lastTimeRef.current = now;
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTimeRef.current = 0;
    };
  }, [paused, isPlaying, reducedMotion]);

  const theme = BIOMES[biome];
  const horizonShiftPx = lane === 0 ? 12 : lane === 2 ? -12 : 0;

  // 4 roadside prop slots staggered evenly 0..1
  const propSlots = [0, 0.25, 0.5, 0.75];

  // Gate interpolation along perspective track
  const clampedGateP = Math.max(0, Math.min(1, gateProgress));
  const gateTopPct = 14 + clampedGateP * 44; // stays cleanly visible above runner
  const gateScale = 0.8 + clampedGateP * 0.2;

  const lanePolygons: Record<0 | 1 | 2, string> = {
    0: '31,0 43.6,0 34,100 4,100',
    1: '43.6,0 56.4,0 66,100 34,100',
    2: '56.4,0 69,0 96,100 66,100',
  };

  return (
    <div
      className={`relative w-full rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col bg-gradient-to-b transition-colors duration-1000 ${theme.skyGradient} ${
        paused ? 'lr-paused' : ''
      }`}
    >
      {/* Top HUD & Question Area (never overlaps track gates or runner) */}
      {(topHud || questionCard) && (
        <div className="relative z-30 px-3 sm:px-5 pt-3 pb-2 space-y-2.5">
          {topHud}
          {questionCard}
        </div>
      )}

      {/* 3-Lane Perspective World Viewport */}
      <div className="relative w-full min-h-[360px] sm:min-h-[410px] flex-1 overflow-hidden select-none">
        {/* Sky Decorations: Sun / Crescent Moon + Clouds + Stars */}
        <div className="absolute inset-x-0 top-0 h-[40%] pointer-events-none overflow-hidden">
          {theme.isNight ? (
            <>
              {/* Stars */}
              <div className="absolute inset-0 opacity-75">
                <span className="absolute top-[16%] left-[12%] w-1.5 h-1.5 rounded-full bg-white" />
                <span className="absolute top-[28%] left-[26%] w-1 h-1 rounded-full bg-cyan-200" />
                <span className="absolute top-[12%] left-[44%] w-1.5 h-1.5 rounded-full bg-amber-200" />
                <span className="absolute top-[22%] left-[72%] w-1.5 h-1.5 rounded-full bg-white" />
                <span className="absolute top-[15%] left-[88%] w-1 h-1 rounded-full bg-cyan-200" />
              </div>
              {/* Crescent Moon */}
              <div className="absolute top-3 right-8 w-12 h-12 rounded-full bg-amber-200 shadow-[0_0_24px_rgba(253,230,138,0.55)]">
                <div className="w-10 h-10 rounded-full bg-indigo-900 -translate-x-2 -translate-y-0.5" />
              </div>
            </>
          ) : (
            <div className="absolute top-3 right-8 w-12 h-12 rounded-full bg-amber-300 shadow-[0_0_30px_rgba(253,224,71,0.75)]" />
          )}

          {/* Soft Drifting Clouds */}
          <svg
            viewBox="0 0 120 50"
            className="lr-cloud-drift absolute top-4 left-[8%] w-24 opacity-80"
            aria-hidden="true"
          >
            <path
              d="M22 40 H96 C106 40 112 32 108 24 C104 17 95 16 89 19 C84 8 66 5 55 13 C46 9 32 13 28 22 C18 22 13 31 22 40 Z"
              fill={theme.isNight ? '#4338CA' : '#FFFFFF'}
              opacity={theme.isNight ? 0.35 : 0.9}
            />
          </svg>
          <svg
            viewBox="0 0 120 50"
            className="lr-cloud-drift absolute top-7 left-[62%] w-20 opacity-75"
            style={{ animationDelay: '-4s' }}
            aria-hidden="true"
          >
            <path
              d="M22 40 H96 C106 40 112 32 108 24 C104 17 95 16 89 19 C84 8 66 5 55 13 C46 9 32 13 28 22 C18 22 13 31 22 40 Z"
              fill={theme.isNight ? '#312E81' : '#FFFFFF'}
              opacity={theme.isNight ? 0.35 : 0.85}
            />
          </svg>
        </div>

        {/* Far Horizon Parallax Hills / Future Skyline */}
        <div
          className="absolute inset-x-[-24px] top-[14%] h-[22%] pointer-events-none transition-transform duration-300 ease-out"
          style={{ transform: `translateX(${horizonShiftPx}px)` }}
          aria-hidden="true"
        >
          {biome === 2 ? (
            <svg viewBox="0 0 1000 160" preserveAspectRatio="none" className="w-full h-full">
              <path
                d="M0 160 L0 105 L55 105 L55 62 L110 62 L110 110 L175 110 L175 45 L230 45 L230 98 L295 98 L295 70 L360 70 L360 115 L440 115 L440 50 L500 50 L500 100 L585 100 L585 40 L645 40 L645 90 L725 90 L725 65 L790 65 L790 105 L865 105 L865 55 L925 55 L925 96 L1000 96 L1000 160 Z"
                fill={theme.hillBack}
                opacity="0.82"
              />
              <path
                d="M0 160 L0 124 Q180 96 360 122 T720 116 T1000 120 L1000 160 Z"
                fill={theme.hillFront}
              />
            </svg>
          ) : (
            <svg viewBox="0 0 1000 160" preserveAspectRatio="none" className="w-full h-full">
              <path
                d="M0 160 L0 110 Q140 52 290 102 T590 88 T880 98 L1000 80 L1000 160 Z"
                fill={theme.hillBack}
                opacity="0.6"
              />
              <path
                d="M0 160 L0 124 Q180 78 390 116 T780 104 L1000 116 L1000 160 Z"
                fill={theme.hillFront}
              />
            </svg>
          )}
        </div>

        {/* Ground Horizon Base + Biome Transition */}
        <div
          className={`absolute inset-x-0 top-[33%] bottom-0 transition-colors duration-1000 ${theme.groundClass}`}
        >
          {/* Sunny Island ocean shimmer strip */}
          {biome === 0 && (
            <div className="absolute inset-x-0 top-0 h-4 bg-cyan-300/60" aria-hidden="true" />
          )}

          {/* Perspective 3-Lane Road SVG */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            {/* Main Road Surface */}
            <polygon points="30,0 70,0 98,100 2,100" fill={theme.roadFill} />

            {/* Subtle Active Lane Highlight */}
            <polygon points={lanePolygons[lane]} fill={theme.laneGlow} />

            {/* Outer Curbs */}
            <line x1="30" y1="0" x2="2" y2="100" stroke={theme.roadEdge} strokeWidth="1.2" />
            <line x1="70" y1="0" x2="98" y2="100" stroke={theme.roadEdge} strokeWidth="1.2" />

            {/* Moving Lane Dividers */}
            <line
              x1="43.6"
              y1="0"
              x2="34"
              y2="100"
              stroke="#F8FAFC"
              strokeWidth="0.9"
              strokeDasharray="10 12"
              className="lr-road-scroll"
              opacity="0.82"
            />
            <line
              x1="56.4"
              y1="0"
              x2="66"
              y2="100"
              stroke="#F8FAFC"
              strokeWidth="0.9"
              strokeDasharray="10 12"
              className="lr-road-scroll"
              opacity="0.82"
            />
          </svg>
        </div>

        {/* Moving Roadside Parallax Props (Left & Right edges) */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          {propSlots.map((offset, idx) => {
            const p = (trackPhase + offset) % 1;
            const easedP = p * p * 0.6 + p * 0.4;
            const yPct = 25 + easedP * 68;
            const leftX = 24 - easedP * 23;
            const rightX = 76 + easedP * 23;
            const scale = 0.34 + easedP * 0.85;
            const opacity = p < 0.08 ? p / 0.08 : p > 0.88 ? (1 - p) / 0.12 : 1;

            return (
              <React.Fragment key={idx}>
                <div
                  className="absolute -translate-x-1/2 -translate-y-full will-change-transform"
                  style={{
                    left: `${leftX}%`,
                    top: `${yPct}%`,
                    transform: `translate(-50%, -100%) scale(${scale.toFixed(3)})`,
                    opacity: Math.max(0, Math.min(1, opacity)),
                  }}
                >
                  <BiomeRoadProp biome={biome} variant={idx} />
                </div>
                <div
                  className="absolute -translate-x-1/2 -translate-y-full will-change-transform"
                  style={{
                    left: `${rightX}%`,
                    top: `${yPct}%`,
                    transform: `translate(-50%, -100%) scale(${scale.toFixed(3)})`,
                    opacity: Math.max(0, Math.min(1, opacity)),
                  }}
                >
                  <BiomeRoadProp biome={biome} variant={idx + 1} />
                </div>
              </React.Fragment>
            );
          })}
        </div>

        {/* Approaching 3 Answer Gates */}
        {gates && (
          <div
            className="absolute inset-x-0 z-20 pointer-events-none"
            style={{ top: `${gateTopPct}%` }}
          >
            {([0, 1, 2] as const).map((laneIdx) => {
              const bgX = LANE_BG_X[laneIdx];
              const fgX = LANE_FG_X[laneIdx];
              const xPct = bgX + (fgX - bgX) * clampedGateP;
              const isSelectedLane = lane === laneIdx;

              const isPicked = gateFeedback?.pickedLane === laneIdx;
              const isTrueAnswer = gateFeedback?.correctLane === laneIdx;

              let cardClasses =
                'bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-700 hover:border-indigo-500';
              if (gateFeedback) {
                if (isTrueAnswer) {
                  cardClasses =
                    'bg-emerald-50 dark:bg-emerald-950/95 text-emerald-950 dark:text-emerald-100 border-emerald-500 ring-4 ring-emerald-400/40';
                } else if (isPicked && !gateFeedback.isCorrect) {
                  cardClasses =
                    'bg-rose-50 dark:bg-rose-950/95 text-rose-950 dark:text-rose-100 border-rose-500 ring-2 ring-rose-400/30';
                } else {
                  cardClasses =
                    'bg-white/75 dark:bg-slate-900/75 text-slate-500 dark:text-slate-400 border-slate-300/70 dark:border-slate-700/70';
                }
              } else if (isSelectedLane) {
                cardClasses =
                  'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-indigo-600 dark:border-indigo-400 ring-4 ring-indigo-500/35 shadow-lg';
              }

              return (
                <button
                  key={laneIdx}
                  type="button"
                  disabled={!isPlaying || paused || Boolean(gateFeedback)}
                  onClick={() => onSelectLaneGate?.(laneIdx)}
                  aria-label={`Baan ${laneIdx + 1}: ${gates[laneIdx]}`}
                  className={`pointer-events-auto absolute -translate-x-1/2 w-[31%] max-w-[235px] min-h-[68px] sm:min-h-[78px] rounded-2xl border-2 px-2.5 py-2 sm:px-3.5 sm:py-2.5 text-center shadow-md transition-[border-color,box-shadow,background-color] duration-150 flex flex-col items-center justify-center gap-1 focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-400 ${cardClasses}`}
                  style={{
                    left: `${xPct}%`,
                    transform: `translateX(-50%) scale(${gateScale.toFixed(3)})`,
                  }}
                >
                  <div className="w-full flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider opacity-75">
                    <span>Baan {laneIdx + 1}</span>
                    {gateFeedback && isTrueAnswer && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    {gateFeedback && isPicked && !gateFeedback.isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                  </div>
                  <span className="text-xs sm:text-sm font-bold leading-snug line-clamp-3 break-words">
                    {gates[laneIdx]}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Runner Character on the Foreground 3-Lane Track */}
        <div
          className="absolute bottom-3 sm:bottom-4 z-20 transition-[left] duration-200 ease-out pointer-events-none"
          style={{
            left: `${LANE_FG_X[lane]}%`,
            transform: 'translateX(-50%)',
          }}
        >
          {gateFeedback?.isCorrect && (
            <span className="game-score-popup absolute left-1/2 -translate-x-1/2 -top-6 font-mono text-sm font-extrabold text-amber-300 drop-shadow-[0_2px_4px_rgba(15,23,42,0.8)] whitespace-nowrap">
              +{gateFeedback.pointsDelta ?? 100}
            </span>
          )}
          <RunnerCharacter
            lean={lean}
            reaction={reaction}
            paused={paused}
            accentColor={accentColor}
          />
        </div>

        {/* Non-blocking feedback banner inside world */}
        {feedbackBanner && (
          <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-4 z-[25] pointer-events-none flex justify-end">
            {feedbackBanner}
          </div>
        )}

        {/* World Overlays: Start / Uitleg / Pause / End / Multiplayer Lobby */}
        {overlay && (
          <div className="absolute inset-0 z-40 overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-5 bg-slate-950/40 backdrop-blur-[3px]">
            {overlay}
          </div>
        )}
      </div>

      {/* Bottom Lane Controls Bar (Touch & Keyboard accessibility) */}
      {bottomControls && (
        <div className="relative z-30 px-3 sm:px-5 py-2.5 bg-slate-950/75 border-t border-white/10 backdrop-blur-sm">
          {bottomControls}
        </div>
      )}
    </div>
  );
};
