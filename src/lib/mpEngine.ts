import type {
  AnalyzedMaterial,
  MpChallengeItem,
  MultiplayerGameId,
} from '../types';

export const MP_GAME_SPECS: Record<
  MultiplayerGameId,
  {
    title: string;
    minPlayers: number;
    maxPlayers: number;
    minConcepts: number;
    minQuestions: number;
  }
> = {
  'escape-together': {
    title: 'Escape Together',
    minPlayers: 2,
    maxPlayers: 6,
    minConcepts: 3,
    minQuestions: 2,
  },
  'build-a-city': {
    title: 'Build a City',
    minPlayers: 2,
    maxPlayers: 6,
    minConcepts: 3,
    minQuestions: 3,
  },
  'detective-agency': {
    title: 'Detective Agency',
    minPlayers: 2,
    maxPlayers: 5,
    minConcepts: 3,
    minQuestions: 2,
  },
  kingdoms: {
    title: 'Kingdoms',
    minPlayers: 2,
    maxPlayers: 6,
    minConcepts: 3,
    minQuestions: 3,
  },
  'knowledge-league': {
    title: 'Knowledge League',
    minPlayers: 2,
    maxPlayers: 8,
    minConcepts: 4,
    minQuestions: 3,
  },
  'expedition-earth': {
    title: 'Expedition Earth',
    minPlayers: 2,
    maxPlayers: 6,
    minConcepts: 3,
    minQuestions: 3,
  },
  ecosystem: {
    title: 'Ecosystem',
    minPlayers: 2,
    maxPlayers: 6,
    minConcepts: 3,
    minQuestions: 3,
  },
  'ultimate-workshop': {
    title: 'The Ultimate Workshop',
    minPlayers: 2,
    maxPlayers: 5,
    minConcepts: 3,
    minQuestions: 3,
  },
  'learn-runners': {
    title: 'Learn Runners',
    minPlayers: 2,
    maxPlayers: 8,
    minConcepts: 3,
    minQuestions: 2,
  },
};

export interface StoredMpChallenge extends MpChallengeItem {
  correctIndex: number;
  answer: string;
  explanation: string;
}

export function seededShuffle<T>(arr: T[], seedStr: string): T[] {
  const copy = [...arr];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const nextRand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildChallengesFromMaterial(material: AnalyzedMaterial): StoredMpChallenge[] {
  const challenges: StoredMpChallenge[] = [];
  const seenPrompts = new Set<string>();

  for (const q of material.questions || []) {
    const key = q.question.trim().toLowerCase();
    if (!key || seenPrompts.has(key) || !Array.isArray(q.options) || q.options.length < 2) {
      continue;
    }
    seenPrompts.add(key);
    const options = q.options.slice(0, 6).map((o) => String(o).slice(0, 180));
    const safeIdx = Math.max(0, Math.min(options.length - 1, Number(q.correctIndex) || 0));
    challenges.push({
      id: `ch-q-${challenges.length + 1}`,
      kind: 'mcq',
      prompt: q.question.trim().slice(0, 420),
      options,
      correctIndex: safeIdx,
      answer: options[safeIdx] || '',
      explanation: (q.explanation || '').slice(0, 420),
      hint: '',
      sourceTitle: (q.sourceTitle || material.title || 'Leerstof').slice(0, 140),
      sourceSection: (q.sourceSection || 'Brontekst').slice(0, 140),
    });
  }

  for (const p of material.puzzles || []) {
    const key = p.prompt.trim().toLowerCase();
    if (!key || seenPrompts.has(key) || !Array.isArray(p.options) || p.options.length < 2) {
      continue;
    }
    seenPrompts.add(key);
    const options = p.options.slice(0, 6).map((o) => String(o).slice(0, 180));
    const idx = options.findIndex(
      (o) => o.trim().toLowerCase() === p.answer.trim().toLowerCase()
    );
    const safeIdx = idx >= 0 ? idx : 0;
    challenges.push({
      id: `ch-p-${challenges.length + 1}`,
      kind: 'puzzle',
      prompt: p.prompt.trim().slice(0, 420),
      options,
      correctIndex: safeIdx,
      answer: options[safeIdx] || p.answer.slice(0, 180),
      explanation: (p.explanation || '').slice(0, 420),
      hint: (p.hint || '').slice(0, 220),
      sourceTitle: (p.sourceTitle || material.title || 'Leerstof').slice(0, 140),
      sourceSection: (p.sourceSection || 'Brontekst').slice(0, 140),
    });
  }

  const concepts = material.concepts || [];
  for (let i = 0; i < concepts.length; i++) {
    const c = concepts[i];
    if (concepts.length < 2) break;
    const prompt = `Welk begrip uit de leerstof hoort bij: "${c.definition}"?`.slice(0, 420);
    const key = prompt.toLowerCase();
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    const distractors = concepts
      .filter((_, j) => j !== i)
      .slice(0, 3)
      .map((d) => d.term.slice(0, 180));
    const cleanTerm = c.term.slice(0, 180);
    const options = seededShuffle([cleanTerm, ...distractors], `${c.id}-${i}`);
    challenges.push({
      id: `ch-c-${challenges.length + 1}`,
      kind: 'concept',
      prompt,
      options,
      correctIndex: options.indexOf(cleanTerm),
      answer: cleanTerm,
      explanation: `${c.term}: ${c.definition}`.slice(0, 420),
      hint: '',
      sourceTitle: (c.sourceTitle || material.title || 'Leerstof').slice(0, 140),
      sourceSection: (c.sourceSection || 'Brontekst').slice(0, 140),
    });
  }

  return challenges.slice(0, 50);
}

export function normalizeChallengesToThreeLanes(
  challenges: StoredMpChallenge[],
  material: AnalyzedMaterial,
  seedPrefix: string
): StoredMpChallenge[] {
  const answerPool: string[] = [];
  const seenPool = new Set<string>();
  const pushPool = (raw: string) => {
    const clean = (raw || '').trim().slice(0, 180);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seenPool.has(key)) {
      seenPool.add(key);
      answerPool.push(clean);
    }
  };

  for (const c of material.concepts || []) pushPool(c.term);
  for (const q of material.questions || []) {
    for (const o of q.options || []) pushPool(o);
  }
  for (const ch of challenges) {
    for (const o of ch.options) pushPool(o);
  }

  const threeLane: StoredMpChallenge[] = [];
  challenges.forEach((ch, idx) => {
    const correct = (ch.options[ch.correctIndex] || ch.answer || '').trim();
    if (!correct) return;
    const used = new Set<string>([correct.toLowerCase()]);
    const wrongs: string[] = [];

    for (let i = 0; i < ch.options.length && wrongs.length < 2; i++) {
      const candidate = (ch.options[i] || '').trim();
      if (!candidate) continue;
      const key = candidate.toLowerCase();
      if (!used.has(key)) {
        used.add(key);
        wrongs.push(candidate);
      }
    }

    if (wrongs.length < 2) {
      const shifted = [
        ...answerPool.slice((idx * 3) % Math.max(1, answerPool.length)),
        ...answerPool.slice(0, (idx * 3) % Math.max(1, answerPool.length)),
      ];
      for (const candidate of shifted) {
        if (wrongs.length >= 2) break;
        const key = candidate.toLowerCase();
        if (!used.has(key)) {
          used.add(key);
          wrongs.push(candidate);
        }
      }
    }

    if (wrongs.length < 2) return;
    const options = seededShuffle([correct, wrongs[0], wrongs[1]], `${seedPrefix}-${ch.id}-${idx}`);
    threeLane.push({
      ...ch,
      options,
      correctIndex: options.indexOf(correct),
      answer: correct,
    });
  });

  return threeLane.slice(0, 50);
}

export function createInitialWorldData(gameId: MultiplayerGameId): Record<string, unknown> {
  switch (gameId) {
    case 'escape-together':
      return { solvedStations: [], unlockedNotes: [], escaped: false };
    case 'build-a-city':
      return {
        coins: 120,
        energy: 2,
        citizens: 20,
        grid: Array(16).fill(null),
      };
    case 'detective-agency':
      return {
        investigatedSpots: [],
        unlockedClues: [],
        caseSolved: false,
      };
    case 'kingdoms':
      return {
        gold: 120,
        food: 100,
        knowledge: 40,
        population: 50,
        castleLevel: 1,
        techs: [],
      };
    case 'knowledge-league':
      return {
        roundIndex: 0,
        roundScores: [0, 0, 0, 0],
      };
    case 'expedition-earth':
      return {
        stage: 0,
        supplies: 100,
        discoveries: [],
      };
    case 'ecosystem':
      return {
        flora: 40,
        fauna: 35,
        water: 55,
        energy: 50,
        slots: Array(8).fill(null),
      };
    case 'ultimate-workshop':
      return {
        partsInventory: { gear: 1, battery: 1, sensor: 0, thruster: 0, shield: 0 },
        blueprint: Array(12).fill(null),
        machineName: 'Mijn Uitvinding',
        lastTestScore: 0,
        testPassed: false,
      };
    case 'learn-runners':
      return {
        distance: 0,
        lane: 1,
        biome: 0,
      };
  }
}

export function computeDutchGrade(correct: number, wrong: number, progressPct: number): number {
  const total = correct + wrong;
  if (total === 0) return Number(Math.max(1, 5.5 * (progressPct / 100)).toFixed(1));
  const acc = correct / total;
  const raw = 1 + acc * 8.2 + (progressPct / 100) * 0.8;
  return Number(Math.min(10, Math.max(1, raw)).toFixed(1));
}

export function applyCorrectChallengeReward(
  gameId: MultiplayerGameId,
  worldData: Record<string, unknown>,
  answeredCount: number,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...worldData };
  if (gameId === 'escape-together') {
    const station = Number(payload.station || answeredCount);
    const solved = Array.isArray(next.solvedStations)
      ? [...(next.solvedStations as number[])]
      : [];
    if (!solved.includes(station)) solved.push(station);
    next.solvedStations = solved;
    if (solved.length >= 5) next.escaped = true;
  } else if (gameId === 'build-a-city') {
    next.coins = Number(next.coins ?? 120) + 65;
    next.energy = Number(next.energy ?? 2) + 2;
  } else if (gameId === 'detective-agency') {
    const spot = Number(payload.spot || answeredCount);
    const spots = Array.isArray(next.investigatedSpots)
      ? [...(next.investigatedSpots as number[])]
      : [];
    if (!spots.includes(spot)) spots.push(spot);
    next.investigatedSpots = spots;
    if (spots.length >= 5) next.caseSolved = true;
  } else if (gameId === 'kingdoms') {
    next.gold = Number(next.gold ?? 120) + 55;
    next.knowledge = Number(next.knowledge ?? 40) + 30;
    next.food = Number(next.food ?? 100) + 25;
  } else if (gameId === 'knowledge-league') {
    const curRound = Math.min(3, Math.floor((answeredCount - 1) / 3));
    next.roundIndex = curRound;
  } else if (gameId === 'expedition-earth') {
    const stage = Math.min(6, Number(next.stage ?? 0) + 1);
    next.stage = stage;
    next.supplies = Math.min(100, Number(next.supplies ?? 100) + 5);
  } else if (gameId === 'ecosystem') {
    next.energy = Number(next.energy ?? 50) + 25;
    next.water = Math.min(100, Number(next.water ?? 55) + 8);
  } else if (gameId === 'ultimate-workshop') {
    const inv: Record<string, number> = {
      gear: 1,
      battery: 1,
      sensor: 0,
      thruster: 0,
      shield: 0,
      ...((next.partsInventory as Record<string, number>) || {}),
    };
    const partPool = ['gear', 'battery', 'sensor', 'thruster', 'shield'];
    const earnedPart = partPool[answeredCount % partPool.length];
    inv[earnedPart] = (inv[earnedPart] || 0) + 1;
    next.partsInventory = inv;
  } else if (gameId === 'learn-runners') {
    next.distance = Number(next.distance ?? 0) + 120;
    next.biome = Math.floor(answeredCount / 4) % 3;
    if (typeof payload.lane === 'number') {
      next.lane = Math.max(0, Math.min(2, Math.round(payload.lane)));
    }
  }
  return next;
}

export function computePlayerProgressAndGrade(
  gameId: MultiplayerGameId,
  totalChallenges: number,
  answeredCount: number,
  correct: number,
  wrong: number,
  worldData: Record<string, unknown>
): { progressPct: number; completed: boolean; grade: number } {
  const targetTasks = Math.max(4, Math.min(totalChallenges, 8));
  let pct = Math.min(100, Math.round((answeredCount / targetTasks) * 100));

  if (gameId === 'build-a-city') {
    const built = Array.isArray(worldData.grid)
      ? (worldData.grid as Array<string | null>).filter(Boolean).length
      : 0;
    pct = Math.min(100, Math.round(((answeredCount + built) / (targetTasks + 5)) * 100));
  } else if (gameId === 'ecosystem') {
    const slots = Array.isArray(worldData.slots)
      ? (worldData.slots as Array<string | null>).filter(Boolean).length
      : 0;
    pct = Math.min(100, Math.round(((answeredCount + slots) / (targetTasks + 4)) * 100));
  } else if (gameId === 'ultimate-workshop' && worldData.testPassed) {
    pct = 100;
  } else if (gameId === 'escape-together' && worldData.escaped) {
    pct = 100;
  } else if (gameId === 'detective-agency' && worldData.caseSolved) {
    pct = 100;
  } else if (gameId === 'expedition-earth' && Number(worldData.stage ?? 0) >= 6) {
    pct = 100;
  }

  return {
    progressPct: pct,
    completed: pct >= 100,
    grade: computeDutchGrade(correct, wrong, pct),
  };
}
