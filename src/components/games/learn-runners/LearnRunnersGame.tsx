import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  Gamepad2,
  Heart,
  HelpCircle,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import {
  AnalyzedMaterial,
  MpChallengeItem,
  MpRoomSnapshot,
  StudySet,
  Summary,
} from '../../../types';
import {
  collectLearnRunnerSources,
  LearnRunnerQuestion,
  LearnRunnerSource,
  shuffleRunnerQuestions,
} from '../../../lib/learnRunnersData';
import { playGameSound } from '../../../lib/gameAudio';
import {
  mpCreateRoom,
  mpGetRoomState,
  mpJoinRoom,
  mpPerformAction,
  mpStartRoom,
  mpSubscribeRoom,
} from '../../../lib/mpClient';
import { createSoloGameSession } from '../../../lib/studyStore';
import {
  GateFeedbackState,
  LearnRunnersWorld,
} from './LearnRunnersWorld';
import { RunnerBiomeId } from './RunnerCharacter';

export interface LearnRunnersGameProps {
  userId: string;
  userName: string;
  summaries: Summary[];
  studySets: StudySet[];
  analyzedMaterial?: AnalyzedMaterial | null;
  initialSourceKey?: string | null;
  onNavigateToSource: (kind: 'summary' | 'studySet' | 'material', sourceId: string) => void;
  onOpenJoinModal?: () => void;
}

type ScreenMode =
  | 'start'
  | 'howto'
  | 'mp_setup'
  | 'playing'
  | 'paused'
  | 'ended';

interface EndSummaryStats {
  score: number;
  correctCount: number;
  answeredCount: number;
  elapsedSeconds: number;
  bestStreak: number;
  endReason: 'hearts' | 'timer' | 'completed';
  isMultiplayer: boolean;
}

function formatMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const LearnRunnersGame: React.FC<LearnRunnersGameProps> = ({
  userId,
  userName,
  summaries,
  studySets,
  analyzedMaterial,
  initialSourceKey,
  onNavigateToSource,
  onOpenJoinModal,
}) => {
  const sources = useMemo(
    () => collectLearnRunnerSources({ summaries, studySets, analyzedMaterial }),
    [summaries, studySets, analyzedMaterial]
  );

  const [selectedSourceKey, setSelectedSourceKey] = useState<string>('');
  const [sourceSearch, setSourceSearch] = useState('');
  const [heartMode, setHeartMode] = useState<'3' | '5' | 'custom'>('3');
  const [customHearts, setCustomHearts] = useState<number>(7);
  const maxHearts = heartMode === '3' ? 3 : heartMode === '5' ? 5 : customHearts;
  const [durationSeconds, setDurationSeconds] = useState<number>(120);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [screen, setScreen] = useState<ScreenMode>('start');

  // Ensure a valid default source is selected when sources load or initialSourceKey changes
  useEffect(() => {
    if (initialSourceKey && sources.some((s) => s.key === initialSourceKey)) {
      setSelectedSourceKey(initialSourceKey);
      return;
    }
    if (selectedSourceKey && sources.some((s) => s.key === selectedSourceKey)) {
      return;
    }
    const firstPlayable = sources.find((s) => s.playable) || sources[0];
    if (firstPlayable) {
      setSelectedSourceKey(firstPlayable.key);
    }
  }, [sources, initialSourceKey, selectedSourceKey]);

  const selectedSource: LearnRunnerSource | null = useMemo(
    () => sources.find((s) => s.key === selectedSourceKey) || null,
    [sources, selectedSourceKey]
  );

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.subject.toLowerCase().includes(q) ||
        s.kindLabel.toLowerCase().includes(q)
    );
  }, [sources, sourceSearch]);

  // Gameplay State
  const [queue, setQueue] = useState<LearnRunnerQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [lane, setLane] = useState<0 | 1 | 2>(1);
  const [lean, setLean] = useState<-1 | 0 | 1>(0);
  const [hearts, setHearts] = useState<number>(3);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [timeLeft, setTimeLeft] = useState(120);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [gateProgress, setGateProgress] = useState(0.06);
  const [gateFeedback, setGateFeedback] = useState<GateFeedbackState | null>(null);
  const [reaction, setReaction] = useState<'none' | 'correct' | 'wrong'>('none');
  const [feedbackNotice, setFeedbackNotice] = useState<{
    correct: boolean;
    text: string;
  } | null>(null);
  const [endStats, setEndStats] = useState<EndSummaryStats | null>(null);

  // Multiplayer Mode State (server-authoritative Express + WS)
  const [isMultiplayerRun, setIsMultiplayerRun] = useState(false);
  const [mpRoomCode, setMpRoomCode] = useState<string | null>(null);
  const [mpSnapshot, setMpSnapshot] = useState<MpRoomSnapshot | null>(null);
  const [mpChallenges, setMpChallenges] = useState<MpChallengeItem[]>([]);
  const [mpBusy, setMpBusy] = useState(false);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpJoinCodeInput, setMpJoinCodeInput] = useState('');
  const [mpNicknameInput, setMpNicknameInput] = useState(userName || 'Speler');
  const [copiedCode, setCopiedCode] = useState(false);

  // Refs for accurate rAF loop without stale closures
  const laneRef = useRef<0 | 1 | 2>(1);
  const dashTargetRef = useRef<0 | 1 | 2 | null>(null);
  const resolvingRef = useRef(false);
  const leanTimerRef = useRef<number | null>(null);
  const nextQuestionTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const statsSnapshotRef = useRef({
    score: 0,
    correctCount: 0,
    answeredCount: 0,
    elapsedSeconds: 0,
    bestStreak: 0,
    hearts: 3,
    isMultiplayerRun: false,
  });

  useEffect(() => {
    statsSnapshotRef.current = {
      score,
      correctCount,
      answeredCount,
      elapsedSeconds,
      bestStreak,
      hearts,
      isMultiplayerRun,
    };
  }, [
    score,
    correctCount,
    answeredCount,
    elapsedSeconds,
    bestStreak,
    hearts,
    isMultiplayerRun,
  ]);

  const clearPendingTimers = useCallback(() => {
    if (leanTimerRef.current) window.clearTimeout(leanTimerRef.current);
    if (nextQuestionTimerRef.current) window.clearTimeout(nextQuestionTimerRef.current);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
  }, []);

  useEffect(() => () => clearPendingTimers(), [clearPendingTimers]);

  const currentQuestion = queue[qIndex] || null;
  const currentChallenge = isMultiplayerRun ? mpChallenges[qIndex] || null : null;
  const biome: RunnerBiomeId = (Math.floor(correctCount / 4) % 3) as RunnerBiomeId;

  const finishRun = useCallback(
    (reason: 'hearts' | 'timer' | 'completed') => {
      clearPendingTimers();
      dashTargetRef.current = null;
      resolvingRef.current = false;

      const s = statsSnapshotRef.current;
      const summary: EndSummaryStats = {
        score: s.score,
        correctCount: s.correctCount,
        answeredCount: s.answeredCount,
        elapsedSeconds: s.elapsedSeconds,
        bestStreak: s.bestStreak,
        endReason: reason,
        isMultiplayer: s.isMultiplayerRun,
      };
      setEndStats(summary);
      setScreen('ended');
      playGameSound('win', soundEnabled);

      // Persist solo session cleanly using existing Firestore helper
      if (!s.isMultiplayerRun && selectedSource) {
        createSoloGameSession(userId, {
          gameId: 'learn-runners',
          gameTitle: `Learn Runners · ${selectedSource.title}`,
          difficulty: 'normal',
          material: JSON.stringify(selectedSource.material),
          progress: JSON.stringify({
            correctCount: s.correctCount,
            answeredCount: s.answeredCount,
            elapsedSeconds: s.elapsedSeconds,
            bestStreak: s.bestStreak,
          }),
          score: s.score,
          completed: true,
        }).catch(() => {});
      }
    },
    [clearPendingTimers, selectedSource, soundEnabled, userId]
  );

  // Switch lane with smooth lean tilt
  const moveToLane = useCallback(
    (nextLane: 0 | 1 | 2) => {
      if (nextLane === laneRef.current) return;
      const dir: -1 | 0 | 1 = nextLane < laneRef.current ? -1 : 1;
      laneRef.current = nextLane;
      setLane(nextLane);
      setLean(dir);
      if (leanTimerRef.current) window.clearTimeout(leanTimerRef.current);
      leanTimerRef.current = window.setTimeout(() => setLean(0), 210);
    },
    []
  );

  // Advance to next question smoothly
  const advanceQuestion = useCallback(
    (fromIndex: number) => {
      const totalAvailable = isMultiplayerRun ? mpChallenges.length : queue.length;
      if (totalAvailable === 0) {
        finishRun('completed');
        return;
      }

      if (isMultiplayerRun && fromIndex + 1 >= mpChallenges.length) {
        finishRun('completed');
        return;
      }

      const nextIdx = (fromIndex + 1) % totalAvailable;
      if (!isMultiplayerRun && nextIdx === 0) {
        // Endless runner loops gracefully with newly reshuffled question order
        setQueue((prev) => shuffleRunnerQuestions(prev));
      }
      setQIndex(nextIdx);
      setGateProgress(0.06);
      setGateFeedback(null);
      setReaction('none');
      dashTargetRef.current = null;
      resolvingRef.current = false;
    },
    [finishRun, isMultiplayerRun, mpChallenges.length, queue.length]
  );

  // Resolve lane impact (Solo or Server-Authoritative Multiplayer)
  const resolveGateImpact = useCallback(
    async (pickedLane: 0 | 1 | 2) => {
      if (resolvingRef.current) return;
      resolvingRef.current = true;
      dashTargetRef.current = null;

      if (isMultiplayerRun && mpRoomCode && currentChallenge) {
        try {
          const res = await mpPerformAction(mpRoomCode, {
            type: 'answer_challenge',
            payload: {
              challengeId: currentChallenge.id,
              optionIndex: pickedLane,
              lane: pickedLane,
            },
          });

          setMpSnapshot(res.snapshot);
          const isCorrect = Boolean(res.result?.correct);
          const correctOptionText = String(res.result?.correctOption || '');
          const explanationText = String(res.result?.explanation || '');
          const correctLaneRaw = currentChallenge.options.findIndex(
            (o) => o === correctOptionText
          );
          const correctLane = (
            correctLaneRaw >= 0 && correctLaneRaw <= 2 ? correctLaneRaw : pickedLane
          ) as 0 | 1 | 2;

          let pts = 0;
          setAnsweredCount((c) => c + 1);
          if (isCorrect) {
            const nextStreak = streak + 1;
            pts = 100 + Math.min(nextStreak - 1, 5) * 20;
            setStreak(nextStreak);
            setBestStreak((b) => Math.max(b, nextStreak));
            setCorrectCount((c) => c + 1);
            setScore((s) => s + pts);
            setReaction('correct');
            playGameSound('correct', soundEnabled);
            setFeedbackNotice({
              correct: true,
              text: explanationText || 'Goed gedaan!',
            });
          } else {
            setStreak(0);
            setReaction('wrong');
            playGameSound('wrong', soundEnabled);
            setFeedbackNotice({
              correct: false,
              text: `Juiste antwoord: ${correctOptionText}`,
            });
          }

          setGateFeedback({
            pickedLane,
            correctLane,
            isCorrect,
            pointsDelta: pts,
          });

          if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
          noticeTimerRef.current = window.setTimeout(() => setFeedbackNotice(null), 2600);

          nextQuestionTimerRef.current = window.setTimeout(() => {
            advanceQuestion(qIndex);
          }, 850);
          return;
        } catch {
          resolvingRef.current = false;
          return;
        }
      }

      // Singleplayer resolution
      if (!currentQuestion) {
        resolvingRef.current = false;
        return;
      }

      const correctLane = currentQuestion.correctIndex;
      const isCorrect = pickedLane === correctLane;
      let pts = 0;

      setAnsweredCount((c) => c + 1);
      if (isCorrect) {
        const nextStreak = streak + 1;
        pts = 100 + Math.min(nextStreak - 1, 5) * 25;
        setStreak(nextStreak);
        setBestStreak((b) => Math.max(b, nextStreak));
        setCorrectCount((c) => c + 1);
        setScore((s) => s + pts);
        setReaction('correct');
        playGameSound('correct', soundEnabled);
        setFeedbackNotice({
          correct: true,
          text: currentQuestion.explanation,
        });
      } else {
        setStreak(0);
        setReaction('wrong');
        playGameSound('wrong', soundEnabled);
        const nextHearts = Math.max(0, hearts - 1);
        setHearts(nextHearts);
        setFeedbackNotice({
          correct: false,
          text: `Bijna! Juiste antwoord: ${currentQuestion.options[correctLane]}`,
        });

        setGateFeedback({
          pickedLane,
          correctLane,
          isCorrect: false,
        });

        if (nextHearts <= 0) {
          nextQuestionTimerRef.current = window.setTimeout(() => {
            finishRun('hearts');
          }, 900);
          return;
        }
      }

      setGateFeedback({
        pickedLane,
        correctLane,
        isCorrect,
        pointsDelta: pts,
      });

      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setFeedbackNotice(null), 2600);

      nextQuestionTimerRef.current = window.setTimeout(() => {
        advanceQuestion(qIndex);
      }, isCorrect ? 720 : 1050);
    },
    [
      advanceQuestion,
      currentChallenge,
      currentQuestion,
      finishRun,
      hearts,
      isMultiplayerRun,
      mpRoomCode,
      qIndex,
      soundEnabled,
      streak,
    ]
  );

  // Triggered when clicking a gate, pressing 1/2/3, or dashing
  const handleSelectGate = useCallback(
    (targetLane: 0 | 1 | 2) => {
      if (screen !== 'playing' || resolvingRef.current) return;
      moveToLane(targetLane);
      dashTargetRef.current = targetLane;
      playGameSound('click', soundEnabled);
    },
    [moveToLane, screen, soundEnabled]
  );

  // Start Singleplayer Run
  const startSingleplayerRun = useCallback(() => {
    if (!selectedSource || !selectedSource.playable) return;
    clearPendingTimers();
    const shuffled = shuffleRunnerQuestions(selectedSource.questions);
    setQueue(shuffled);
    setIsMultiplayerRun(false);
    setQIndex(0);
    laneRef.current = 1;
    setLane(1);
    setLean(0);
    setHearts(maxHearts);
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setTimeLeft(durationSeconds);
    setElapsedSeconds(0);
    setGateProgress(0.06);
    setGateFeedback(null);
    setReaction('none');
    setFeedbackNotice(null);
    setEndStats(null);
    dashTargetRef.current = null;
    resolvingRef.current = false;
    setScreen('playing');
    playGameSound('click', soundEnabled);
  }, [clearPendingTimers, durationSeconds, maxHearts, selectedSource, soundEnabled]);

  // Countdown & elapsed time ticker (only runs during 'playing')
  useEffect(() => {
    if (screen !== 'playing') return;
    const id = window.setInterval(() => {
      setElapsedSeconds((e) => e + 1);
      setTimeLeft((prev) => {
        if (prev <= 1) {
          finishRun('timer');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [screen, finishRun]);

  // Gate Approach Animation Loop (runs when playing, pauses when paused)
  useEffect(() => {
    if (screen !== 'playing') return;
    let rafId: number | null = null;
    let lastTs = 0;

    // Gentle speed ramp capped so questions stay comfortable to read
    const baseSpeed = 0.135 + Math.min(0.06, Math.floor(correctCount / 5) * 0.015);

    const step = (ts: number) => {
      if (lastTs > 0 && !resolvingRef.current) {
        const dt = Math.min(0.05, (ts - lastTs) / 1000);
        const speed = dashTargetRef.current !== null ? 2.6 : baseSpeed;
        setGateProgress((prev) => {
          const next = prev + dt * speed;
          if (next >= 1) {
            const target = dashTargetRef.current ?? laneRef.current;
            void resolveGateImpact(target);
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
  }, [screen, correctCount, resolveGateImpact]);

  // Keyboard Controls: Arrows, A/D, 1/2/3, Space (Dash), P/Escape (Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (screen === 'playing') {
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          const next = Math.max(0, laneRef.current - 1) as 0 | 1 | 2;
          moveToLane(next);
        } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          const next = Math.min(2, laneRef.current + 1) as 0 | 1 | 2;
          moveToLane(next);
        } else if (e.key === '1') {
          e.preventDefault();
          handleSelectGate(0);
        } else if (e.key === '2') {
          e.preventDefault();
          handleSelectGate(1);
        } else if (e.key === '3') {
          e.preventDefault();
          handleSelectGate(2);
        } else if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!resolvingRef.current) {
            dashTargetRef.current = laneRef.current;
          }
        } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
          if (!isMultiplayerRun) {
            e.preventDefault();
            setScreen('paused');
          }
        }
      } else if (screen === 'paused') {
        if (e.key === 'p' || e.key === 'P' || e.key === 'Escape' || e.key === ' ') {
          e.preventDefault();
          setScreen('playing');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectGate, isMultiplayerRun, moveToLane, screen]);

  // Multiplayer real-time sync (WebSocket or Firestore onSnapshot) when a room is active inside Learn Runners
  useEffect(() => {
    if (!mpRoomCode || (screen !== 'mp_setup' && !(screen === 'playing' && isMultiplayerRun))) {
      return;
    }

    const unsubscribe = mpSubscribeRoom(
      mpRoomCode,
      isMultiplayerRun ? 'game' : 'lobby',
      {
        onSnapshot: (snap) => {
          setMpSnapshot(snap);
          // Automatically start playing when host starts the room if guest is waiting in lobby!
          if (
            snap.status === 'active' &&
            screen === 'mp_setup' &&
            mpChallenges.length > 0 &&
            snap.hostId !== userId
          ) {
            launchActiveMultiplayerRun(snap, mpChallenges);
          }
        },
        onTerminated: (msg) => {
          setMpError(msg || 'Deze spelkamer is beëindigd door de spelleider.');
          setMpSnapshot(null);
        },
      }
    );

    return () => {
      unsubscribe();
    };
  }, [mpRoomCode, screen, isMultiplayerRun, mpChallenges, userId]);

  const launchActiveMultiplayerRun = (
    snap: MpRoomSnapshot,
    challengesList: MpChallengeItem[]
  ) => {
    clearPendingTimers();
    setMpSnapshot(snap);
    setMpChallenges(challengesList);
    setIsMultiplayerRun(true);
    setQIndex(0);
    laneRef.current = 1;
    setLane(1);
    setLean(0);
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setTimeLeft((snap.durationMinutes || 5) * 60);
    setElapsedSeconds(0);
    setGateProgress(0.06);
    setGateFeedback(null);
    setReaction('none');
    setFeedbackNotice(null);
    setEndStats(null);
    dashTargetRef.current = null;
    resolvingRef.current = false;
    setScreen('playing');
  };

  const handleCreateMpRoom = async () => {
    if (!selectedSource || !selectedSource.playable) {
      setMpError('Kies eerst een leerlijst of samenvatting met minimaal 3 begrippen/antwoorden.');
      return;
    }
    setMpBusy(true);
    setMpError(null);
    try {
      const res = await mpCreateRoom({
        hostName: userName,
        gameId: 'learn-runners',
        title: `Learn Runners · ${selectedSource.title}`,
        difficulty: 'normal',
        durationMinutes: Math.max(5, Math.round(durationSeconds / 60)),
        maxPlayers: 8,
        material: selectedSource.material,
        hostAvatar: '🏃',
      });
      const code = res.snapshot.roomCode;
      setMpRoomCode(code);
      setMpSnapshot(res.snapshot);
      const stateRes = await mpGetRoomState(code, userId);
      setMpSnapshot(stateRes.snapshot);
      setMpChallenges(stateRes.challenges);
    } catch (err) {
      setMpError(
        err instanceof Error
          ? err.message
          : 'Kon de multiplayerkamer nu niet aanmaken. Probeer het opnieuw.'
      );
    } finally {
      setMpBusy(false);
    }
  };

  const handleStartMpRoomAndPlay = async () => {
    if (!mpRoomCode) return;
    setMpBusy(true);
    setMpError(null);
    try {
      const res = await mpStartRoom(mpRoomCode);
      let challengesList = mpChallenges;
      if (challengesList.length === 0) {
        const stateRes = await mpGetRoomState(mpRoomCode, userId);
        challengesList = stateRes.challenges;
      }
      launchActiveMultiplayerRun(res.snapshot, challengesList);
    } catch (err) {
      setMpError(err instanceof Error ? err.message : 'Kon multiplayer-race niet starten.');
    } finally {
      setMpBusy(false);
    }
  };

  const handleJoinMpRoomByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = mpJoinCodeInput.replace(/\D/g, '').slice(0, 6);
    if (clean.length !== 6) {
      setMpError('Vul een geldige 6-cijferige spelcode in.');
      return;
    }
    setMpBusy(true);
    setMpError(null);
    try {
      const joined = await mpJoinRoom(clean, {
        nickname: mpNicknameInput.trim() || userName || 'Speler',
        avatar: '🏃',
      });
      setMpRoomCode(clean);
      setMpSnapshot(joined.snapshot);
      setMpChallenges(joined.challenges);
      if (joined.snapshot.status === 'active') {
        launchActiveMultiplayerRun(joined.snapshot, joined.challenges);
      }
    } catch (err) {
      setMpError(
        err instanceof Error
          ? err.message
          : 'Kon niet deelnemen aan deze kamer. Controleer de spelcode of verbinding.'
      );
    } finally {
      setMpBusy(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    const url = `${window.location.origin}${window.location.pathname}?join=1&code=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2400);
    } catch {
      // ignore clipboard errors
    }
  };

  const activeGates: [string, string, string] | null = useMemo(() => {
    if (screen !== 'playing' && screen !== 'paused') return null;
    if (isMultiplayerRun && currentChallenge && currentChallenge.options.length >= 3) {
      return [
        currentChallenge.options[0],
        currentChallenge.options[1],
        currentChallenge.options[2],
      ];
    }
    if (!isMultiplayerRun && currentQuestion) {
      return currentQuestion.options;
    }
    return null;
  }, [currentChallenge, currentQuestion, isMultiplayerRun, screen]);

  const activePromptText = isMultiplayerRun
    ? currentChallenge?.prompt || ''
    : currentQuestion?.prompt || '';

  const activeTopicTitle = isMultiplayerRun
    ? mpSnapshot?.sourceSummary.title || 'Multiplayer Race'
    : selectedSource?.title || 'Leerlijst';

  const activeTopicSubject = isMultiplayerRun
    ? mpSnapshot?.sourceSummary.subject || 'Algemeen'
    : selectedSource?.subject || 'Algemeen';

  // Build Overlays based on Screen Mode
  let worldOverlay: React.ReactNode = null;

  if (screen === 'start') {
    worldOverlay = (
      <div className="w-full max-w-2xl rounded-3xl bg-white/95 dark:bg-[#0F172A]/95 border border-white/60 dark:border-slate-700 shadow-2xl p-5 sm:p-7 space-y-5 text-slate-900 dark:text-slate-100">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="text-xs font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              3-Banen Leerwereld
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-indigo-600 via-sky-500 to-emerald-500 bg-clip-text text-transparent">
              Learn Runners
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Ren over de drie banen, kies de juiste poort uit jouw eigen leerstof en ontdek nieuwe werelden.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label={soundEnabled ? 'Geluid dempen' : 'Geluid aanzetten'}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" />
            )}
            <span>{soundEnabled ? 'Geluid aan' : 'Gedempt'}</span>
          </button>
        </div>

        {/* Topic / Leerlijst Picker */}
        <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label
              htmlFor="lr-source-search"
              className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Kies jouw onderwerp of leerlijst ({sources.filter((s) => s.playable).length} beschikbaar)</span>
            </label>
            <div className="relative sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                id="lr-source-search"
                type="search"
                value={sourceSearch}
                onChange={(e) => setSourceSearch(e.target.value)}
                placeholder="Zoek lijst of vak..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
          </div>

          {sources.length === 0 ? (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
              <p className="font-semibold">Nog geen leerlijsten of samenvattingen gevonden.</p>
              <p>
                Maak eerst een samenvatting, woordenlijst of vragenlijst met minimaal 3 antwoorden aan.
              </p>
              <button
                type="button"
                onClick={() => onNavigateToSource('summary', '')}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              >
                Naar Samenvattingen
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
              {filteredSources.map((src) => {
                const active = src.key === selectedSourceKey;
                return (
                  <button
                    key={src.key}
                    type="button"
                    onClick={() => setSelectedSourceKey(src.key)}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-start justify-between gap-2 ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/90 dark:bg-indigo-950/50 ring-2 ring-indigo-500/25'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-indigo-300'
                    } ${!src.playable ? 'opacity-65' : ''}`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{src.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {src.subject} · {src.kindLabel}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold shrink-0 tabular-nums ${
                        src.playable
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {src.questions.length} vr
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedSource && !selectedSource.playable && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>{selectedSource.reasonIfUnplayable}</span>
              <button
                type="button"
                onClick={() => onNavigateToSource(selectedSource.kind, selectedSource.sourceId)}
                className="font-bold underline shrink-0"
              >
                Lijst aanpassen
              </button>
            </div>
          )}
        </div>

        {/* Singleplayer Settings: 3, 5 or Custom Hearts & Timer */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
              Hartjes (Singleplayer)
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(['3', '5', 'custom'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setHeartMode(mode)}
                  className={`py-2 px-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                    heartMode === mode
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500 shrink-0" />
                  <span>{mode === 'custom' ? 'Custom' : mode}</span>
                </button>
              ))}
            </div>
            {heartMode === 'custom' && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <label
                  htmlFor="lr-custom-hearts"
                  className="text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                >
                  Aantal (1–99):
                </label>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCustomHearts((h) => Math.max(1, h - 1))}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Minder hartjes"
                  >
                    -
                  </button>
                  <input
                    id="lr-custom-hearts"
                    type="number"
                    min={1}
                    max={99}
                    value={customHearts}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (Number.isNaN(val)) {
                        setCustomHearts(1);
                      } else {
                        setCustomHearts(Math.max(1, Math.min(99, val)));
                      }
                    }}
                    className="w-12 py-1 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setCustomHearts((h) => Math.min(99, h + 1))}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Meer hartjes"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
              Speeltijd per run
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: '90s', sec: 90 },
                { label: '2 min', sec: 120 },
                { label: '3 min', sec: 180 },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => setDurationSeconds(opt.sec)}
                  className={`py-2 px-2 rounded-xl border text-xs font-bold transition-colors ${
                    durationSeconds === opt.sec
                      ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Start Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          <button
            type="button"
            disabled={!selectedSource?.playable}
            onClick={startSingleplayerRun}
            className="sm:col-span-1 py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold shadow-[0_4px_0_0_#312E81] active:translate-y-0.5 inline-flex items-center justify-center gap-2 transition-all"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Singleplayer</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMpError(null);
              setScreen('mp_setup');
            }}
            className="py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-[0_4px_0_0_#065F46] active:translate-y-0.5 inline-flex items-center justify-center gap-2 transition-all"
          >
            <Users className="w-4 h-4" />
            <span>Multiplayer</span>
          </button>

          <button
            type="button"
            onClick={() => setScreen('howto')}
            className="py-3 px-4 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-sm font-bold shadow-[0_4px_0_0_#B45309] active:translate-y-0.5 inline-flex items-center justify-center gap-2 transition-all"
          >
            <HelpCircle className="w-4 h-4" />
            <span>Uitleg</span>
          </button>
        </div>
      </div>
    );
  } else if (screen === 'howto') {
    worldOverlay = (
      <div className="w-full max-w-lg rounded-3xl bg-white/95 dark:bg-[#0F172A]/95 border border-white/60 dark:border-slate-700 shadow-2xl p-6 space-y-5 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-extrabold flex items-center gap-2">
            <HelpCircle className="w-5 h-5 text-amber-500" />
            <span>Hoe werkt Learn Runners?</span>
          </h2>
          <button
            type="button"
            onClick={() => setScreen('start')}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Sluiten"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800">
            <p className="font-bold text-indigo-900 dark:text-indigo-200 mb-1">1. Kies het juiste pad</p>
            <p>
              Op elke splitsing komen drie poorten op je af. Eén antwoord is goed en twee zijn fout.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800">
            <p className="font-bold text-sky-900 dark:text-sky-200 mb-1">2. Besturing (Muis, Toetsenbord &amp; Touch)</p>
            <p>
              Tik of klik direct op een antwoordpoort, gebruik de baanknoppen onderaan, of stuur met{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono text-xs">←</kbd>{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono text-xs">→</kbd> of{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono text-xs">1</kbd>{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono text-xs">2</kbd>{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border font-mono text-xs">3</kbd>.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800">
            <p className="font-bold text-emerald-900 dark:text-emerald-200 mb-1">3. Hartjes, Reeksen &amp; Werelden</p>
            <p>
              Goede antwoorden geven punten, reeksbonussen en brengen je naar nieuwe landschappen. Een fout antwoord kost in Singleplayer één hartje.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setScreen('start')}
          className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold"
        >
          Begrepen, terug naar start
        </button>
      </div>
    );
  } else if (screen === 'mp_setup') {
    worldOverlay = (
      <div className="w-full max-w-xl rounded-3xl bg-white/95 dark:bg-[#0F172A]/95 border border-white/60 dark:border-slate-700 shadow-2xl p-5 sm:p-6 space-y-5 text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-extrabold flex items-center gap-2">
              <Users className="w-5 h-5 text-emerald-600" />
              <span>Learn Runners Multiplayer</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Speel met klasgenoten dezelfde vragen uit jouw leerlijst en vergelijk live scores.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setMpRoomCode(null);
              setMpSnapshot(null);
              setScreen('start');
            }}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Terug"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mpError && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{mpError}</span>
          </div>
        )}

        {mpSnapshot && mpRoomCode ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-300 dark:border-indigo-700 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    Spelkamer aangemaakt
                  </span>
                  <p className="font-mono text-2xl font-extrabold tracking-widest text-indigo-700 dark:text-indigo-200">
                    #{mpRoomCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyInvite(mpRoomCode)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Link gekopieerd!' : 'Kopieer uitnodiging'}</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-bold">
                  Verbonden spelers ({mpSnapshot.players.length}/{mpSnapshot.maxPlayers}):
                </p>
                <div className="flex flex-wrap gap-2">
                  {mpSnapshot.players.map((p) => (
                    <span
                      key={p.uid}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <span>{p.avatar}</span>
                      <span>{p.nickname}</span>
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {mpSnapshot.hostId === userId ? (
                <button
                  type="button"
                  disabled={mpBusy}
                  onClick={handleStartMpRoomAndPlay}
                  className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
                >
                  {mpBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />}
                  <span>Start Multiplayer Race</span>
                </button>
              ) : (
                <div className="flex-1 p-3 rounded-xl bg-slate-100 dark:bg-slate-900 text-xs text-center font-medium">
                  Wachten tot {mpSnapshot.hostName} de race start…
                </div>
              )}
              <a
                href={`${window.location.pathname}?mpRoom=${mpRoomCode}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-3 px-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Apart tabblad</span>
              </a>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 flex flex-col justify-between">
              <div className="space-y-1.5">
                <h3 className="text-sm font-bold">Nieuwe kamer openen</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Gebruikt: <strong>{selectedSource?.title || 'Geen lijst gekozen'}</strong>
                </p>
              </div>
              <button
                type="button"
                disabled={mpBusy || !selectedSource?.playable}
                onClick={handleCreateMpRoom}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {mpBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>Kamer aanmaken</span>
              </button>
            </div>

            <form
              onSubmit={handleJoinMpRoomByCode}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
            >
              <h3 className="text-sm font-bold">Meedoen met code</h3>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={mpJoinCodeInput}
                onChange={(e) => setMpJoinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6-cijferige code"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono tracking-widest"
              />
              <input
                type="text"
                maxLength={24}
                value={mpNicknameInput}
                onChange={(e) => setMpNicknameInput(e.target.value)}
                placeholder="Jouw naam"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={mpBusy}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  Deelnemen
                </button>
                {onOpenJoinModal && (
                  <button
                    type="button"
                    onClick={onOpenJoinModal}
                    className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    Scherm
                  </button>
                )}
              </div>
            </form>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setMpRoomCode(null);
            setMpSnapshot(null);
            setScreen('start');
          }}
          className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600 inline-flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Terug naar startmenu</span>
        </button>
      </div>
    );
  } else if (screen === 'paused') {
    worldOverlay = (
      <div className="w-full max-w-sm rounded-3xl bg-white/95 dark:bg-[#0F172A]/95 border border-white/60 dark:border-slate-700 shadow-2xl p-6 text-center space-y-5 text-slate-900 dark:text-slate-100">
        <div className="space-y-1">
          <Pause className="w-9 h-9 text-indigo-600 dark:text-indigo-400 mx-auto" />
          <h2 className="text-2xl font-extrabold">Gepauzeerd</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Score: {score} · Tijd over: {formatMMSS(timeLeft)}
          </p>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setScreen('playing')}
            className="w-full py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Verder spelen</span>
          </button>
          <button
            type="button"
            onClick={startSingleplayerRun}
            className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Opnieuw beginnen</span>
          </button>
          <button
            type="button"
            onClick={() => setScreen('start')}
            className="w-full py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Terug naar het menu
          </button>
        </div>
      </div>
    );
  } else if (screen === 'ended' && endStats) {
    const positiveMsg =
      endStats.correctCount >= 8
        ? 'Geweldige run! Je vloog door alle vragen heen.'
        : endStats.correctCount >= 4
          ? 'Knap geoefend! Je kent steeds meer antwoorden uit deze leerstof.'
          : 'Goede poging! Elke ronde helpt om de begrippen beter te onthouden.';

    worldOverlay = (
      <div className="w-full max-w-lg rounded-3xl bg-white/95 dark:bg-[#0F172A]/95 border border-white/60 dark:border-slate-700 shadow-2xl p-6 text-center space-y-5 text-slate-900 dark:text-slate-100">
        <div className="space-y-1.5">
          <Trophy className="w-11 h-11 text-amber-500 mx-auto game-float" />
          <h2 className="text-2xl font-extrabold">
            {endStats.isMultiplayer ? 'Multiplayer Race Voltooid!' : 'Run Afgerond!'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{positiveMsg}</p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800">
            <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">Score</p>
            <p className="text-xl font-extrabold font-mono tabular-nums">{endStats.score}</p>
          </div>
          <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800">
            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">Goed</p>
            <p className="text-xl font-extrabold font-mono tabular-nums">
              {endStats.correctCount}
              <span className="text-xs font-semibold opacity-70">/{endStats.answeredCount}</span>
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800">
            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Speeltijd</p>
            <p className="text-xl font-extrabold font-mono tabular-nums">
              {formatMMSS(endStats.elapsedSeconds)}
            </p>
          </div>
        </div>

        {endStats.isMultiplayer && mpSnapshot && mpSnapshot.players.length > 0 && (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 text-left space-y-2">
            <p className="text-xs font-bold flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-500" />
              <span>Live Multiplayer Scorebord (#{mpSnapshot.roomCode})</span>
            </p>
            <div className="space-y-1.5 max-h-32 overflow-y-auto">
              {mpSnapshot.players.map((p, idx) => (
                <div
                  key={p.uid}
                  className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                >
                  <span className="font-semibold">
                    #{idx + 1} {p.avatar} {p.nickname} {p.uid === userId ? '(jij)' : ''}
                  </span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {p.score} ptn · {p.correct} goed
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {!endStats.isMultiplayer && (
            <button
              type="button"
              onClick={startSingleplayerRun}
              className="flex-1 py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Opnieuw spelen</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsMultiplayerRun(false);
              setScreen('start');
            }}
            className="flex-1 py-3 px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <Gamepad2 className="w-4 h-4" />
            <span>Terug naar menu</span>
          </button>
          {selectedSource && (
            <button
              type="button"
              onClick={() => onNavigateToSource(selectedSource.kind, selectedSource.sourceId)}
              className="flex-1 py-3 px-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Naar leerlijst</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Playing HUD & Question Panel (docked strictly above the road, never covering gates/runner)
  const isPlayableScreen = screen === 'playing' || screen === 'paused';

  const topHudNode = isPlayableScreen ? (
    <div className="rounded-2xl bg-slate-950/75 border border-white/15 backdrop-blur-md px-3.5 py-2.5 text-white flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="text-xs sm:text-sm font-extrabold truncate max-w-[180px] sm:max-w-xs">
          {activeTopicTitle}
        </span>
        <span className="text-[11px] text-slate-300 hidden sm:inline">
          · {activeTopicSubject}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs font-bold tabular-nums">
        {/* Hearts in Singleplayer */}
        {!isMultiplayerRun ? (
          <div
            className="flex items-center gap-1"
            aria-label={`${hearts} van ${maxHearts} hartjes over`}
          >
            {maxHearts <= 6 ? (
              Array.from({ length: maxHearts }).map((_, i) => (
                <Heart
                  key={i}
                  className={`w-4 h-4 transition-transform ${
                    i < hearts
                      ? 'fill-rose-500 text-rose-500 scale-100'
                      : 'text-slate-500/70 scale-90'
                  }`}
                />
              ))
            ) : (
              <span className="inline-flex items-center gap-1 font-mono text-rose-300">
                <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
                {hearts}/{maxHearts}
              </span>
            )}
          </div>
        ) : (
          mpSnapshot && (
            <span className="text-[11px] text-emerald-300 font-semibold">
              #{mpSnapshot.roomCode} · {mpSnapshot.players.length} spelers
            </span>
          )
        )}

        {/* Timer */}
        <span className="inline-flex items-center gap-1 font-mono text-sky-200">
          <Clock className="w-3.5 h-3.5" />
          {formatMMSS(timeLeft)}
        </span>

        {/* Streak */}
        <span className="inline-flex items-center gap-1 text-amber-300">
          <Flame className="w-3.5 h-3.5" />
          {streak}x
        </span>

        {/* Score */}
        <span className="font-mono text-emerald-300 text-sm">
          {score} ptn
        </span>

        {/* Sound & Pause */}
        <button
          type="button"
          onClick={() => setSoundEnabled((s) => !s)}
          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          aria-label={soundEnabled ? 'Geluid dempen' : 'Geluid aanzetten'}
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-400" />}
        </button>

        {!isMultiplayerRun ? (
          <button
            type="button"
            onClick={() => setScreen(screen === 'paused' ? 'playing' : 'paused')}
            className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 inline-flex items-center gap-1 text-xs font-bold"
          >
            <Pause className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pauze</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => finishRun('completed')}
            className="px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold"
          >
            Stoppen
          </button>
        )}
      </div>
    </div>
  ) : null;

  const questionCardNode = isPlayableScreen ? (
    <div className="rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-white/60 dark:border-slate-700 shadow-lg px-4 py-3 space-y-2 text-slate-900 dark:text-slate-100">
      <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
        <span>Vraag {answeredCount + 1}</span>
        {isMultiplayerRun && mpSnapshot && (
          <span className="truncate text-indigo-600 dark:text-indigo-400">
            Koploper: {mpSnapshot.players[0]?.nickname} ({mpSnapshot.players[0]?.score} ptn)
          </span>
        )}
      </div>
      <h2 className="text-base sm:text-lg font-extrabold leading-snug">
        {activePromptText}
      </h2>
      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-indigo-600 dark:bg-indigo-400 transition-[width] duration-75"
          style={{ width: `${Math.round(gateProgress * 100)}%` }}
        />
      </div>
    </div>
  ) : null;

  const bottomControlsNode = isPlayableScreen ? (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {([0, 1, 2] as const).map((laneIdx) => {
        const selected = lane === laneIdx;
        return (
          <button
            key={laneIdx}
            type="button"
            disabled={screen !== 'playing' || Boolean(gateFeedback)}
            onClick={() => handleSelectGate(laneIdx)}
            className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
              selected
                ? 'bg-indigo-600 border-indigo-400 text-white shadow-md'
                : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
            }`}
          >
            {laneIdx === 0 && <ArrowLeft className="w-3.5 h-3.5 shrink-0" />}
            <span>
              {laneIdx === 0 ? 'Links (1)' : laneIdx === 1 ? 'Midden (2)' : 'Rechts (3)'}
            </span>
            {laneIdx === 2 && <ArrowRight className="w-3.5 h-3.5 shrink-0" />}
          </button>
        );
      })}
    </div>
  ) : null;

  const feedbackBannerNode = feedbackNotice ? (
    <div
      className={`game-pop-in max-w-sm px-3.5 py-2.5 rounded-xl border shadow-lg text-xs font-semibold flex items-start gap-2 ${
        feedbackNotice.correct
          ? 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-400 text-emerald-950 dark:text-emerald-100'
          : 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-400 text-amber-950 dark:text-amber-100'
      }`}
    >
      {feedbackNotice.correct ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
      ) : (
        <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
      )}
      <span className="leading-snug">{feedbackNotice.text}</span>
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      <LearnRunnersWorld
        biome={biome}
        lane={lane}
        lean={lean}
        paused={screen === 'paused' || screen === 'ended'}
        isPlaying={screen === 'playing'}
        reaction={reaction}
        gates={activeGates}
        gateProgress={gateProgress}
        gateFeedback={gateFeedback}
        onSelectLaneGate={handleSelectGate}
        topHud={topHudNode}
        questionCard={questionCardNode}
        bottomControls={bottomControlsNode}
        feedbackBanner={feedbackBannerNode}
        overlay={worldOverlay}
      />
    </div>
  );
};
