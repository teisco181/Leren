import React from 'react';
import { motion } from 'motion/react';
import {
  Award,
  Clock,
  Play,
  RotateCcw,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Gauge,
} from 'lucide-react';
import { useGameSkin } from '../../hooks/useGameSkin';
import { GameSkinSelector } from './GameSkinSelector';
import { CelebrationParticles } from './GameArenaFrame';

export type GameDifficulty = 'easy' | 'normal' | 'hard';

export interface GameTheme {
  accentText: string;
  accentBg: string;
  accentHover: string;
  accentSoftBg: string;
  accentBorder: string;
}

export const GAME_THEMES: Record<string, GameTheme> = {
  amber: {
    accentText: 'text-amber-600 dark:text-amber-400',
    accentBg: 'bg-amber-600',
    accentHover: 'hover:bg-amber-700',
    accentSoftBg: 'bg-amber-50 dark:bg-amber-950/30',
    accentBorder: 'border-amber-200 dark:border-amber-800',
  },
  emerald: {
    accentText: 'text-emerald-600 dark:text-emerald-400',
    accentBg: 'bg-emerald-600',
    accentHover: 'hover:bg-emerald-700',
    accentSoftBg: 'bg-emerald-50 dark:bg-emerald-950/30',
    accentBorder: 'border-emerald-200 dark:border-emerald-800',
  },
  violet: {
    accentText: 'text-violet-600 dark:text-violet-400',
    accentBg: 'bg-violet-600',
    accentHover: 'hover:bg-violet-700',
    accentSoftBg: 'bg-violet-50 dark:bg-violet-950/30',
    accentBorder: 'border-violet-200 dark:border-violet-800',
  },
  cyan: {
    accentText: 'text-cyan-600 dark:text-cyan-400',
    accentBg: 'bg-cyan-600',
    accentHover: 'hover:bg-cyan-700',
    accentSoftBg: 'bg-cyan-50 dark:bg-cyan-950/30',
    accentBorder: 'border-cyan-200 dark:border-cyan-800',
  },
  pink: {
    accentText: 'text-pink-600 dark:text-pink-400',
    accentBg: 'bg-pink-600',
    accentHover: 'hover:bg-pink-700',
    accentSoftBg: 'bg-pink-50 dark:bg-pink-950/30',
    accentBorder: 'border-pink-200 dark:border-pink-800',
  },
  rose: {
    accentText: 'text-rose-600 dark:text-rose-400',
    accentBg: 'bg-rose-600',
    accentHover: 'hover:bg-rose-700',
    accentSoftBg: 'bg-rose-50 dark:bg-rose-950/30',
    accentBorder: 'border-rose-200 dark:border-rose-800',
  },
  sky: {
    accentText: 'text-sky-600 dark:text-sky-400',
    accentBg: 'bg-sky-600',
    accentHover: 'hover:bg-sky-700',
    accentSoftBg: 'bg-sky-50 dark:bg-sky-950/30',
    accentBorder: 'border-sky-200 dark:border-sky-800',
  },
  lime: {
    accentText: 'text-lime-600 dark:text-lime-400',
    accentBg: 'bg-lime-600',
    accentHover: 'hover:bg-lime-700',
    accentSoftBg: 'bg-lime-50 dark:bg-lime-950/30',
    accentBorder: 'border-lime-200 dark:border-lime-800',
  },
  orange: {
    accentText: 'text-orange-600 dark:text-orange-400',
    accentBg: 'bg-orange-600',
    accentHover: 'hover:bg-orange-700',
    accentSoftBg: 'bg-orange-50 dark:bg-orange-950/30',
    accentBorder: 'border-orange-200 dark:border-orange-800',
  },
  indigo: {
    accentText: 'text-indigo-600 dark:text-indigo-400',
    accentBg: 'bg-indigo-600',
    accentHover: 'hover:bg-indigo-700',
    accentSoftBg: 'bg-indigo-50 dark:bg-indigo-950/30',
    accentBorder: 'border-indigo-200 dark:border-indigo-800',
  },
};

export function calculateDutchGrade(
  correct: number,
  wrong: number,
  bonusRatio = 0
): number {
  const total = correct + wrong;
  if (total === 0) {
    return Number(Math.min(10, Math.max(1, 5.5 + bonusRatio * 4.5)).toFixed(1));
  }
  const accuracy = correct / total;
  const raw = 1 + accuracy * 8.5 + Math.min(0.5, Math.max(0, bonusRatio * 0.5));
  return Number(Math.min(10, Math.max(1, raw)).toFixed(1));
}

export function getGradeEvaluation(grade: number): string {
  if (grade >= 9) return 'Uitmuntend! Je beheerst deze leerstof tot in de puntjes.';
  if (grade >= 7.5) return 'Erg sterk gespeeld! Je kent de begrippen en verbanden goed.';
  if (grade >= 6) return 'Voldoende! Je bent goed op weg, blijf de lastige begrippen herhalen.';
  if (grade >= 4.5) return 'Bijna daar! Speel nog een ronde om de definities scherper te krijgen.';
  return 'Goede start! Bekijk de uitleg bij foute antwoorden en probeer het nog een keer.';
}

interface GameStartScreenProps {
  title: string;
  description: string;
  durationLabel: string;
  theme: GameTheme;
  icon: React.ReactNode;
  difficulty: GameDifficulty;
  onChangeDifficulty: (d: GameDifficulty) => void;
  showDifficulty?: boolean;
  onStart: () => void;
  sourceLabel?: string;
  insufficientReason?: string;
}

export const GameStartScreen: React.FC<GameStartScreenProps> = ({
  title,
  description,
  durationLabel,
  theme,
  icon,
  difficulty,
  onChangeDifficulty,
  showDifficulty = true,
  onStart,
  sourceLabel,
  insufficientReason,
}) => {
  const { skinId, skin, setSkinId } = useGameSkin();

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-2xl mx-auto py-2 space-y-5"
    >
      <div className={`rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm ${skin.surfaceClass}`}>
        <div className="flex items-start gap-4">
          <div
            className={`game-float w-14 h-14 rounded-2xl ${theme.accentBg} text-white flex items-center justify-center shrink-0 shadow-md`}
          >
            {icon}
          </div>
          <div className="space-y-1.5">
            <div className={`flex flex-wrap items-center gap-2 text-xs ${skin.mutedTextClass}`}>
              <span className="inline-flex items-center gap-1 font-medium">
                <Clock className="w-3.5 h-3.5" />
                {durationLabel}
              </span>
              {sourceLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium">Leerstof: {sourceLabel}</span>
                </>
              )}
            </div>
            <h3 className={`text-xl font-bold ${skin.titleTextClass}`}>{title}</h3>
            <p className={`text-sm leading-relaxed ${skin.mutedTextClass}`}>{description}</p>
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-slate-200/40 dark:border-slate-700/50">
          <GameSkinSelector
            skinId={skinId}
            onChange={setSkinId}
            onDark={skin.isDarkArena}
          />
        </div>

        {showDifficulty && (
          <div className="space-y-2 pt-3 border-t border-slate-200/40 dark:border-slate-700/50">
            <p className={`text-xs font-semibold flex items-center gap-1.5 ${skin.titleTextClass}`}>
              <Gauge className="w-3.5 h-3.5" />
              <span>Moeilijkheidsgraad</span>
            </p>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { id: 'easy' as const, label: 'Makkelijk' },
                { id: 'normal' as const, label: 'Normaal' },
                { id: 'hard' as const, label: 'Moeilijk' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeDifficulty(opt.id)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition-all ${
                    difficulty === opt.id
                      ? `${theme.accentBg} text-white border-transparent shadow-sm scale-[1.01]`
                      : `${skin.optionClass}`
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {insufficientReason && (
          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-800 text-xs font-medium text-red-700 dark:text-red-200">
            {insufficientReason}
          </div>
        )}

        <div className="pt-1">
          <button
            type="button"
            disabled={Boolean(insufficientReason)}
            onClick={onStart}
            className={`w-full sm:w-auto px-7 py-3 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-45 disabled:cursor-not-allowed ${skin.primaryBtnClass}`}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Start spel</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
};

interface GameResultScreenProps {
  title: string;
  score: number;
  correct: number;
  wrong: number;
  grade?: number;
  evaluation?: string;
  extraStats?: Array<{ label: string; value: string }>;
  sourceSummary?: string;
  theme: GameTheme;
  onReplay: () => void;
  onExit: () => void;
}

export const GameResultScreen: React.FC<GameResultScreenProps> = ({
  title,
  score,
  correct,
  wrong,
  grade,
  evaluation,
  extraStats,
  sourceSummary,
  theme,
  onReplay,
  onExit,
}) => {
  const { skin } = useGameSkin();
  const finalGrade = grade ?? calculateDutchGrade(correct, wrong);
  const evalText = evaluation ?? getGradeEvaluation(finalGrade);
  const gradeFormatted = finalGrade.toFixed(1).replace('.', ',');
  const passed = finalGrade >= 5.5;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-xl mx-auto py-4"
    >
      <div className={`relative overflow-hidden rounded-2xl p-6 sm:p-8 text-center space-y-6 ${skin.surfaceClass}`}>
        <CelebrationParticles active={passed} />

        <div className="relative z-10 space-y-2">
          <div className="game-float inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-400/30 mx-auto">
            <Award className={`w-9 h-9 ${passed ? 'text-emerald-500' : 'text-amber-500'}`} />
          </div>
          <p className={`text-xs font-semibold ${skin.mutedTextClass}`}>
            Resultaat · {title}
          </p>
          <motion.div
            initial={{ scale: 0.72, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.08, type: 'spring', stiffness: 260, damping: 18 }}
            className="flex items-baseline justify-center gap-2"
          >
            <span
              className={`text-5xl font-bold font-mono tabular-nums ${
                passed ? 'text-emerald-500 dark:text-emerald-400' : 'text-amber-500 dark:text-amber-400'
              }`}
            >
              {gradeFormatted}
            </span>
            <span className={`text-sm font-medium ${skin.mutedTextClass}`}>/ 10</span>
          </motion.div>
          <p className={`text-sm font-medium max-w-md mx-auto ${skin.titleTextClass}`}>
            {evalText}
          </p>
        </div>

        <div className="relative z-10 grid grid-cols-3 gap-3 text-center">
          <div className={`rounded-xl p-3 ${skin.subCardClass}`}>
            <p className={`text-[11px] ${skin.mutedTextClass}`}>Score</p>
            <p className={`text-lg font-bold font-mono tabular-nums ${skin.titleTextClass}`}>
              {score}
            </p>
          </div>
          <div className={`rounded-xl p-3 ${skin.subCardClass}`}>
            <p className="text-[11px] text-emerald-500 dark:text-emerald-400 flex items-center justify-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              Goed
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-emerald-500 dark:text-emerald-400">
              {correct}
            </p>
          </div>
          <div className={`rounded-xl p-3 ${skin.subCardClass}`}>
            <p className="text-[11px] text-red-500 dark:text-red-400 flex items-center justify-center gap-1">
              <XCircle className="w-3 h-3" />
              Fout
            </p>
            <p className="text-lg font-bold font-mono tabular-nums text-red-500 dark:text-red-400">
              {wrong}
            </p>
          </div>
        </div>

        {extraStats && extraStats.length > 0 && (
          <div className={`relative z-10 flex flex-wrap justify-center gap-x-6 gap-y-1 text-xs tabular-nums ${skin.mutedTextClass}`}>
            {extraStats.map((st) => (
              <span key={st.label}>
                {st.label}: <strong className={skin.titleTextClass}>{st.value}</strong>
              </span>
            ))}
          </div>
        )}

        {sourceSummary && (
          <p className={`relative z-10 text-[11px] ${skin.mutedTextClass}`}>
            Gebaseerd op geselecteerde leerstof: <strong>{sourceSummary}</strong>
          </p>
        )}

        <div className="relative z-10 flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onReplay}
            className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 ${theme.accentBg} ${theme.accentHover} text-white shadow-sm`}
          >
            <RotateCcw className="w-4 h-4" />
            <span>Opnieuw spelen</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className={`w-full sm:w-auto px-5 py-2.5 rounded-xl border text-sm font-semibold inline-flex items-center justify-center gap-2 ${skin.optionClass}`}
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Terug naar spellenoverzicht</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
};
