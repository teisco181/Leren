import {
  AnalyzedMaterial,
  QuizQuestion,
  StudySet,
  Summary,
} from '../types';
import { summaryToAnalyzedMaterial } from './summaryParser';

function studySetToAnalyzedMaterial(set: StudySet): AnalyzedMaterial {
  const concepts = (set.pairs || []).map((p, idx) => ({
    id: p.id || `c-${idx + 1}`,
    term: p.term,
    definition: p.definition,
    cleanWord: p.term
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 12),
    sourceTitle: p.sourceTitle || set.sourceTitle || set.title,
    sourceSection: p.sourceSection || 'Opgeslagen oefenset',
  }));
  const questions = (set.questions || []).map((q) => ({
    question: q.question,
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    difficulty: q.difficulty || ('normal' as const),
    sourceTitle: q.sourceTitle || set.sourceTitle || set.title,
    sourceSection: q.sourceSection || 'Opgeslagen oefenset',
  }));

  return {
    id: set.id,
    title: set.title,
    subject: set.subject,
    selectedFolderIds: set.selectedFolderIds || [],
    selectedItemIds: set.selectedItemIds || [],
    fileStatuses: [
      {
        itemId: set.id,
        title: set.sourceTitle || set.title,
        type: 'note',
        readable: concepts.length > 0 || questions.length > 0,
        charCount: 500,
        topics: (set.topics || []).map((t) => t.name),
      },
    ],
    topics: set.topics || [],
    concepts,
    questions,
    sortRounds: set.sortRounds || [],
    puzzles: set.puzzles || [],
    warnings: [],
    analyzedAt: Date.now(),
  };
}

export interface LearnRunnerQuestion {
  id: string;
  prompt: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
  explanation: string;
  sourceTitle: string;
  sourceSection: string;
}

export interface LearnRunnerSource {
  key: string;
  kind: 'summary' | 'studySet' | 'material';
  sourceId: string;
  title: string;
  subject: string;
  kindLabel: string;
  questions: LearnRunnerQuestion[];
  material: AnalyzedMaterial;
  playable: boolean;
  reasonIfUnplayable?: string;
}

function deterministicShuffle<T>(arr: T[], seedStr: string): T[] {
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

function cleanText(raw: string, maxLen = 140): string {
  const normalized = (raw || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trim()}…`;
}

function pickTwoDistractors(
  correct: string,
  preferredWrongs: string[],
  fallbackPool: string[],
  seed: string
): [string, string] | null {
  const used = new Set<string>([correct.toLowerCase()]);
  const chosen: string[] = [];

  for (const w of preferredWrongs) {
    const c = cleanText(w, 120);
    if (!c) continue;
    const k = c.toLowerCase();
    if (!used.has(k)) {
      used.add(k);
      chosen.push(c);
      if (chosen.length === 2) return [chosen[0], chosen[1]];
    }
  }

  const rotatedPool = deterministicShuffle(fallbackPool, seed);
  for (const candidate of rotatedPool) {
    const c = cleanText(candidate, 120);
    if (!c) continue;
    const k = c.toLowerCase();
    if (!used.has(k)) {
      used.add(k);
      chosen.push(c);
      if (chosen.length === 2) return [chosen[0], chosen[1]];
    }
  }

  return null;
}

export function buildThreeLaneQuestionsFromMaterial(
  material: AnalyzedMaterial
): LearnRunnerQuestion[] {
  const result: LearnRunnerQuestion[] = [];
  const seenPrompts = new Set<string>();

  // Pool 1: all grounded terms
  const termPool: string[] = [];
  const seenTerm = new Set<string>();
  for (const c of material.concepts || []) {
    const t = cleanText(c.term, 110);
    if (t && !seenTerm.has(t.toLowerCase())) {
      seenTerm.add(t.toLowerCase());
      termPool.push(t);
    }
  }

  // Pool 2: all answers & options in material questions
  const questionAnswerPool: string[] = [];
  const seenQa = new Set<string>();
  for (const q of material.questions || []) {
    for (const opt of q.options || []) {
      const o = cleanText(opt, 110);
      if (o && !seenQa.has(o.toLowerCase())) {
        seenQa.add(o.toLowerCase());
        questionAnswerPool.push(o);
      }
    }
  }

  // 1. Authored/structured quiz questions first
  (material.questions || []).forEach((q, idx) => {
    const prompt = cleanText(q.question, 220);
    if (!prompt || seenPrompts.has(prompt.toLowerCase())) return;
    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const correctRaw = rawOpts[q.correctIndex] ?? rawOpts[0] ?? '';
    const correct = cleanText(correctRaw, 120);
    if (!correct) return;

    const preferredWrongs = rawOpts.filter((_, i) => i !== q.correctIndex);
    const distractors = pickTwoDistractors(
      correct,
      preferredWrongs,
      [...questionAnswerPool, ...termPool],
      `q-${idx}-${prompt}`
    );
    if (!distractors) return;

    seenPrompts.add(prompt.toLowerCase());
    const shuffled = deterministicShuffle(
      [correct, distractors[0], distractors[1]],
      `lr-q-${idx}-${correct}`
    ) as [string, string, string];
    const correctIndex = shuffled.indexOf(correct) as 0 | 1 | 2;

    result.push({
      id: `lr-q-${result.length + 1}`,
      prompt,
      options: shuffled,
      correctIndex,
      explanation: cleanText(q.explanation || `Juiste antwoord: ${correct}`, 180),
      sourceTitle: q.sourceTitle || material.title,
      sourceSection: q.sourceSection || 'Vragenlijst',
    });
  });

  // 2. Grounded concepts -> 3-lane term matching
  (material.concepts || []).forEach((c, idx) => {
    const term = cleanText(c.term, 110);
    const def = cleanText(c.definition, 170);
    if (!term || !def) return;

    const prompt = `Welk begrip hoort bij: "${def}"?`;
    if (seenPrompts.has(prompt.toLowerCase())) return;

    const distractors = pickTwoDistractors(
      term,
      [],
      [...termPool, ...questionAnswerPool],
      `c-${idx}-${term}`
    );
    if (!distractors) return;

    seenPrompts.add(prompt.toLowerCase());
    const shuffled = deterministicShuffle(
      [term, distractors[0], distractors[1]],
      `lr-c-${idx}-${term}`
    ) as [string, string, string];
    const correctIndex = shuffled.indexOf(term) as 0 | 1 | 2;

    result.push({
      id: `lr-c-${result.length + 1}`,
      prompt,
      options: shuffled,
      correctIndex,
      explanation: `${term}: ${def}`,
      sourceTitle: c.sourceTitle || material.title,
      sourceSection: c.sourceSection || 'Begrippen',
    });
  });

  return result;
}

export function buildThreeLaneQuestionsFromSummary(
  summary: Summary
): LearnRunnerQuestion[] {
  const result: LearnRunnerQuestion[] = [];
  const seenPrompts = new Set<string>();

  const quizQuestions: QuizQuestion[] = Array.isArray(summary.quizQuestions)
    ? summary.quizQuestions
    : [];
  const keyTerms = Array.isArray(summary.keyTerms) ? summary.keyTerms : [];
  const selfTest = Array.isArray(summary.selfTest) ? summary.selfTest : [];

  const termPool = keyTerms
    .map((kt) => cleanText(kt.term, 110))
    .filter(Boolean);
  const defPool = keyTerms
    .map((kt) => cleanText(kt.definition, 110))
    .filter(Boolean);
  const selfAnswerPool = selfTest
    .map((st) => cleanText(st.answer, 110))
    .filter(Boolean);
  const quizPool = quizQuestions
    .flatMap((q) => q.options || [])
    .map((o) => cleanText(o, 110))
    .filter(Boolean);

  // 1. Quiz questions authored on the summary
  quizQuestions.forEach((q, idx) => {
    const prompt = cleanText(q.question, 220);
    if (!prompt || seenPrompts.has(prompt.toLowerCase())) return;
    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const correct = cleanText(rawOpts[q.correctIndex] ?? rawOpts[0] ?? '', 120);
    if (!correct) return;

    const preferredWrongs = rawOpts.filter((_, i) => i !== q.correctIndex);
    const distractors = pickTwoDistractors(
      correct,
      preferredWrongs,
      [...quizPool, ...selfAnswerPool, ...termPool, ...defPool],
      `sum-q-${idx}-${prompt}`
    );
    if (!distractors) return;

    seenPrompts.add(prompt.toLowerCase());
    const shuffled = deterministicShuffle(
      [correct, distractors[0], distractors[1]],
      `lr-sq-${idx}-${correct}`
    ) as [string, string, string];

    result.push({
      id: `lr-sq-${result.length + 1}`,
      prompt,
      options: shuffled,
      correctIndex: shuffled.indexOf(correct) as 0 | 1 | 2,
      explanation: cleanText(q.explanation || `Juiste antwoord: ${correct}`, 180),
      sourceTitle: summary.title,
      sourceSection: 'Quizvragen',
    });
  });

  // 2. SelfTest Q&A
  selfTest.forEach((st, idx) => {
    const prompt = cleanText(st.question, 220);
    const correct = cleanText(st.answer, 120);
    if (!prompt || !correct || seenPrompts.has(prompt.toLowerCase())) return;

    const distractors = pickTwoDistractors(
      correct,
      [],
      [...selfAnswerPool, ...defPool, ...termPool, ...quizPool],
      `sum-st-${idx}-${prompt}`
    );
    if (!distractors) return;

    seenPrompts.add(prompt.toLowerCase());
    const shuffled = deterministicShuffle(
      [correct, distractors[0], distractors[1]],
      `lr-sst-${idx}-${correct}`
    ) as [string, string, string];

    result.push({
      id: `lr-sst-${result.length + 1}`,
      prompt,
      options: shuffled,
      correctIndex: shuffled.indexOf(correct) as 0 | 1 | 2,
      explanation: `${prompt} → ${correct}`,
      sourceTitle: summary.title,
      sourceSection: 'Zelftest',
    });
  });

  // 3. Key terms (both term->definition if wordlist and definition->term)
  keyTerms.forEach((kt, idx) => {
    const term = cleanText(kt.term, 110);
    const def = cleanText(kt.definition, 120);
    if (!term || !def) return;

    const isWordlist = summary.summaryKind === 'wordlist';
    const prompt = isWordlist
      ? `Wat betekent "${term}"?`
      : `Welk begrip hoort bij: "${def}"?`;
    const correct = isWordlist ? def : term;
    const pool = isWordlist ? [...defPool, ...selfAnswerPool] : [...termPool, ...quizPool];

    if (seenPrompts.has(prompt.toLowerCase())) return;
    const distractors = pickTwoDistractors(
      correct,
      [],
      pool,
      `sum-kt-${idx}-${term}`
    );
    if (!distractors) return;

    seenPrompts.add(prompt.toLowerCase());
    const shuffled = deterministicShuffle(
      [correct, distractors[0], distractors[1]],
      `lr-skt-${idx}-${correct}`
    ) as [string, string, string];

    result.push({
      id: `lr-skt-${result.length + 1}`,
      prompt,
      options: shuffled,
      correctIndex: shuffled.indexOf(correct) as 0 | 1 | 2,
      explanation: `${term}: ${def}`,
      sourceTitle: summary.title,
      sourceSection: isWordlist ? 'Woordenlijst' : 'Begrippen',
    });
  });

  return result;
}

export function collectLearnRunnerSources(params: {
  summaries: Summary[];
  studySets: StudySet[];
  analyzedMaterial?: AnalyzedMaterial | null;
}): LearnRunnerSource[] {
  const sources: LearnRunnerSource[] = [];

  if (params.analyzedMaterial) {
    const qs = buildThreeLaneQuestionsFromMaterial(params.analyzedMaterial);
    sources.push({
      key: `material:${params.analyzedMaterial.id}`,
      kind: 'material',
      sourceId: params.analyzedMaterial.id,
      title: params.analyzedMaterial.title || 'Geselecteerde bestanden',
      subject: params.analyzedMaterial.subject || 'Algemeen',
      kindLabel: 'Bestanden & Mappen',
      questions: qs,
      material: params.analyzedMaterial,
      playable: qs.length >= 1,
      reasonIfUnplayable:
        qs.length === 0
          ? 'Voeg minimaal 3 verschillende begrippen of antwoorden toe om 3 banen te vullen.'
          : undefined,
    });
  }

  for (const sum of params.summaries) {
    const qs = buildThreeLaneQuestionsFromSummary(sum);
    const mat = summaryToAnalyzedMaterial(sum);
    const kindLabel =
      sum.summaryKind === 'quiz'
        ? 'Vragenlijst'
        : sum.summaryKind === 'wordlist'
          ? 'Woordenlijst'
          : 'Samenvatting';

    sources.push({
      key: `summary:${sum.id}`,
      kind: 'summary',
      sourceId: sum.id,
      title: sum.title,
      subject: sum.subject || 'Algemeen',
      kindLabel,
      questions: qs,
      material: mat,
      playable: qs.length >= 1,
      reasonIfUnplayable:
        qs.length === 0
          ? 'Deze lijst heeft nog te weinig verschillende antwoorden (minimaal 3 nodig).'
          : undefined,
    });
  }

  for (const set of params.studySets) {
    const mat = studySetToAnalyzedMaterial(set);
    const qs = buildThreeLaneQuestionsFromMaterial(mat);
    sources.push({
      key: `studySet:${set.id}`,
      kind: 'studySet',
      sourceId: set.id,
      title: set.title,
      subject: set.subject || 'Algemeen',
      kindLabel: 'Oefenset',
      questions: qs,
      material: mat,
      playable: qs.length >= 1,
      reasonIfUnplayable:
        qs.length === 0
          ? 'Deze oefenset heeft nog minimaal 3 verschillende antwoorden of begrippen nodig.'
          : undefined,
    });
  }

  return sources;
}

export function shuffleRunnerQuestions(
  questions: LearnRunnerQuestion[]
): LearnRunnerQuestion[] {
  const copy = [...questions];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
