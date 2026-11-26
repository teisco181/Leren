import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Trophy,
  XCircle,
} from 'lucide-react';
import { MpChallengeItem, MpPlayerPublic, MpRoomSnapshot } from '../../../types';
import {
  GateFeedbackState,
  LearnRunnersWorld,
} from '../../games/learn-runners/LearnRunnersWorld';
import { RunnerBiomeId } from '../../games/learn-runners/RunnerCharacter';

interface ChallengeFeedback {
  correct: boolean;
  explanation: string;
  correctOption: string;
  sourceTitle: string;
  sourceSection: string;
}

interface LearnRunnersMpArenaProps {
  snapshot: MpRoomSnapshot;
  myPlayer: MpPlayerPublic;
  challenges: MpChallengeItem[];
  answeredIds: string[];
  busyAction: boolean;
  onAnswerChallenge: (
    challengeId: string,
    optionIndex: number,
    extra?: Record<string, unknown>
  ) => Promise<ChallengeFeedback | null>;
}

export const LearnRunnersMpArena: React.FC<LearnRunnersMpArenaProps> = ({
  snapshot,
  myPlayer,
  challenges,
  answeredIds,
  busyAction,
  onAnswerChallenge,
}) => {
  const unanswered = useMemo(
    () => challenges.filter((c) => !answeredIds.includes(c.id)),
    [challenges, answeredIds]
  );
  const [cursor, setCursor] = useState(0);
  const [lane, setLane] = useState<0 | 1 | 2>(1);
  const [lean, setLean] = useState<-1 | 0 | 1>(0);
  const [gateProgress, setGateProgress] = useState(0.08);
  const [gateFeedback, setGateFeedback] = useState<GateFeedbackState | null>(null);
  const [reaction, setReaction] = useState<'none' | 'correct' | 'wrong'>('none');
  const [notice, setNotice] = useState<{ correct: boolean; text: string } | null>(null);

  const laneRef = useRef<0 | 1 | 2>(1);
  const dashTargetRef = useRef<0 | 1 | 2 | null>(null);
  const resolvingRef = useRef(false);
  const leanTimerRef = useRef<number | null>(null);
  const advanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (leanTimerRef.current) window.clearTimeout(leanTimerRef.current);
      if (advanceTimerRef.current) window.clearTimeout(advanceTimerRef.current);
    };
  }, []);

  const pool = unanswered.length > 0 ? unanswered : challenges;
  const current = pool[cursor % Math.max(1, pool.length)] || null;
  const completedAll = challenges.length > 0 && unanswered.length === 0;
  const biome: RunnerBiomeId = (Math.floor(myPlayer.correct / 4) % 3) as RunnerBiomeId;

  const moveToLane = useCallback((nextLane: 0 | 1 | 2) => {
    if (nextLane === laneRef.current) return;
    const dir: -1 | 0 | 1 = nextLane < laneRef.current ? -1 : 1;
    laneRef.current = nextLane;
    setLane(nextLane);
    setLean(dir);
    if (leanTimerRef.current) window.clearTimeout(leanTimerRef.current);
    leanTimerRef.current = window.setTimeout(() => setLean(0), 210);
  }, []);

  const handleResolve = useCallback(
    async (pickedLane: 0 | 1 | 2) => {
      if (!current || resolvingRef.current || busyAction || completedAll) return;
      resolvingRef.current = true;
      dashTargetRef.current = null;

      const res = await onAnswerChallenge(current.id, pickedLane, { lane: pickedLane });
      if (!res) {
        resolvingRef.current = false;
        return;
      }
      const correctIdx = current.options.findIndex((o) => o === res.correctOption);
      const correctLane = (
        correctIdx >= 0 && correctIdx <= 2 ? correctIdx : pickedLane
      ) as 0 | 1 | 2;

      setGateFeedback({
        pickedLane,
        correctLane,
        isCorrect: res.correct,
        pointsDelta: res.correct ? 100 + Math.min(myPlayer.streak, 5) * 20 : 0,
      });
      setReaction(res.correct ? 'correct' : 'wrong');
      setNotice({
        correct: res.correct,
        text: res.correct ? res.explanation : `Juiste antwoord: ${res.correctOption}`,
      });

      advanceTimerRef.current = window.setTimeout(() => {
        setGateFeedback(null);
        setReaction('none');
        setNotice(null);
        setGateProgress(0.08);
        setCursor((c) => c + 1);
        resolvingRef.current = false;
      }, 950);
    },
    [busyAction, completedAll, current, myPlayer.streak, onAnswerChallenge]
  );

  const handleSelectGate = useCallback(
    (targetLane: 0 | 1 | 2) => {
      if (completedAll || resolvingRef.current || busyAction) return;
      moveToLane(targetLane);
      dashTargetRef.current = targetLane;
    },
    [busyAction, completedAll, moveToLane]
  );

  // Smooth gate approach loop
  useEffect(() => {
    if (completedAll || !current) return;
    let rafId: number | null = null;
    let lastTs = 0;

    const step = (ts: number) => {
      if (lastTs > 0 && !resolvingRef.current) {
        const dt = Math.min(0.05, (ts - lastTs) / 1000);
        const speed = dashTargetRef.current !== null ? 2.6 : 0.13;
        setGateProgress((prev) => {
          const next = prev + dt * speed;
          if (next >= 1) {
            const target = dashTargetRef.current ?? laneRef.current;
            void handleResolve(target);
            return 1;
          }
          return next;
        });
      }
      lastTs = ts;
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [completedAll, current, handleResolve]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (completedAll || resolvingRef.current) return;

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        moveToLane(Math.max(0, laneRef.current - 1) as 0 | 1 | 2);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        moveToLane(Math.min(2, laneRef.current + 1) as 0 | 1 | 2);
      } else if (e.key === '1') {
        e.preventDefault();
        handleSelectGate(0);
      } else if (e.key === '2') {
        e.preventDefault();
        handleSelectGate(1);
      } else if (e.key === '3') {
        e.preventDefault();
        handleSelectGate(2);
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        dashTargetRef.current = laneRef.current;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completedAll, handleSelectGate, moveToLane]);

  const gates: [string, string, string] | null =
    !completedAll && current && current.options.length >= 3
      ? [current.options[0], current.options[1], current.options[2]]
      : null;

  const topHud = (
    <div className="rounded-2xl bg-slate-950/75 border border-white/15 backdrop-blur-md px-3.5 py-2 text-white flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
      <span>
        Learn Runners · {answeredIds.length}/{challenges.length} opdrachten
      </span>
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1 text-amber-300">
          <Flame className="w-3.5 h-3.5" />
          {myPlayer.streak}x
        </span>
        <span className="font-mono text-emerald-300">{myPlayer.score} ptn</span>
      </div>
    </div>
  );

  const questionCard =
    !completedAll && current ? (
      <div className="rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-white/60 dark:border-slate-700 shadow-lg px-4 py-3 space-y-2 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <span>
            Bron: {current.sourceTitle} · {current.sourceSection}
          </span>
          {snapshot.players[0] && (
            <span className="text-indigo-600 dark:text-indigo-400">
              Koploper: {snapshot.players[0].nickname} ({snapshot.players[0].score} ptn)
            </span>
          )}
        </div>
        <h3 className="text-base font-extrabold leading-snug">{current.prompt}</h3>
        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-indigo-600 transition-[width] duration-75"
            style={{ width: `${Math.round(gateProgress * 100)}%` }}
          />
        </div>
      </div>
    ) : null;

  const overlay = completedAll ? (
    <div className="w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 border border-white/60 dark:border-slate-700 p-6 text-center space-y-4 text-slate-900 dark:text-slate-100 shadow-2xl">
      <Trophy className="w-10 h-10 text-amber-500 mx-auto game-float" />
      <h3 className="text-xl font-extrabold">Alle etappes voltooid!</h3>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Jouw score: <strong className="font-mono">{myPlayer.score}</strong> punten ({myPlayer.correct} goed). Bekijk rechts de live tussenstand met de andere spelers!
      </p>
    </div>
  ) : null;

  const bottomControls = !completedAll ? (
    <div className="grid grid-cols-3 gap-2">
      {([0, 1, 2] as const).map((laneIdx) => (
        <button
          key={laneIdx}
          type="button"
          disabled={busyAction || Boolean(gateFeedback)}
          onClick={() => handleSelectGate(laneIdx)}
          className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
            lane === laneIdx
              ? 'bg-indigo-600 border-indigo-400 text-white'
              : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
          }`}
        >
          {laneIdx === 0 && <ArrowLeft className="w-3.5 h-3.5" />}
          <span>{laneIdx === 0 ? 'Links (1)' : laneIdx === 1 ? 'Midden (2)' : 'Rechts (3)'}</span>
          {laneIdx === 2 && <ArrowRight className="w-3.5 h-3.5" />}
        </button>
      ))}
    </div>
  ) : null;

  const feedbackBanner = notice ? (
    <div
      className={`game-pop-in max-w-sm px-3.5 py-2.5 rounded-xl border shadow-lg text-xs font-semibold flex items-start gap-2 ${
        notice.correct
          ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-400 text-emerald-950 dark:text-emerald-100'
          : 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-400 text-amber-950 dark:text-amber-100'
      }`}
    >
      {notice.correct ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
      )}
      <span>{notice.text}</span>
    </div>
  ) : null;

  return (
    <LearnRunnersWorld
      biome={biome}
      lane={lane}
      lean={lean}
      paused={completedAll}
      isPlaying={!completedAll}
      reaction={reaction}
      gates={gates}
      gateProgress={gateProgress}
      gateFeedback={gateFeedback}
      onSelectLaneGate={handleSelectGate}
      topHud={topHud}
      questionCard={questionCard}
      bottomControls={bottomControls}
      feedbackBanner={feedbackBanner}
      overlay={overlay}
    />
  );
};
