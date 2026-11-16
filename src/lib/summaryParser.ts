import {
  AnalyzedMaterial,
  GroundedConcept,
  GroundedPuzzle,
  GroundedQuestion,
  KeyTerm,
  QuizQuestion,
  Summary,
} from '../types';

export interface ParsedLineWarning {
  lineNumber: number;
  text: string;
  reason: string;
}

function cleanKeyword(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const words = ascii
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && /^[A-Z]+$/.test(w));
  if (words.length === 0) {
    return ascii.replace(/[^A-Z]/g, '').slice(0, 12);
  }
  const ideal = words.find((w) => w.length >= 4 && w.length <= 10);
  return (ideal || words.sort((a, b) => b.length - a.length)[0]).slice(0, 12);
}

function shuffleDeterministic<T>(items: T[], seedOffset = 0): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (i * 7 + seedOffset * 13 + 3) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Formaat per regel:
 * vraag (TAB) goed antwoord (TAB) fout antwoord 1 (TAB) fout antwoord 2 (, etc.)
 */
export function parseTabQuizLines(
  raw: string,
  sourceTitle = 'Meerkeuzevragenlijst'
): {
  questions: QuizQuestion[];
  invalidLines: ParsedLineWarning[];
} {
  const lines = raw.split(/\r?\n/);
  const questions: QuizQuestion[] = [];
  const invalidLines: ParsedLineWarning[] = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const parts = line
      .split('\t')
      .map((cell) => cell.trim())
      .filter((cell) => cell.length > 0);

    if (parts.length < 3) {
      invalidLines.push({
        lineNumber: idx + 1,
        text: trimmed.slice(0, 80),
        reason:
          parts.length < 2
            ? 'Geen TAB-scheiding gevonden. Gebruik: vraag [TAB] goed antwoord [TAB] fout antwoord.'
            : 'Voeg minstens één fout antwoord toe na een tweede TAB.',
      });
      return;
    }

    const [question, correctAnswer, ...rawWrongs] = parts;
    const seen = new Set<string>([correctAnswer.toLowerCase()]);
    const uniqueWrongs: string[] = [];

    for (const w of rawWrongs) {
      const key = w.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        uniqueWrongs.push(w);
      }
    }

    if (uniqueWrongs.length === 0) {
      invalidLines.push({
        lineNumber: idx + 1,
        text: trimmed.slice(0, 80),
        reason: 'Alle foute antwoorden zijn gelijk aan het juiste antwoord.',
      });
      return;
    }

    const options = shuffleDeterministic([correctAnswer, ...uniqueWrongs], questions.length + 1);
    const correctIndex = options.findIndex((o) => o === correctAnswer);

    questions.push({
      question: question.slice(0, 320),
      options: options.map((o) => o.slice(0, 200)),
      correctIndex: correctIndex >= 0 ? correctIndex : 0,
      explanation: `Juiste antwoord: ${correctAnswer}`,
      difficulty: 'normal',
      sourceTitle: sourceTitle.slice(0, 160),
      sourceSection: 'Meerkeuzevragenlijst',
    });
  });

  return { questions, invalidLines };
}

/**
 * Formaat per regel:
 * vraag/begrip (TAB) antwoord/definitie
 */
export function parseTabWordlistLines(raw: string): {
  keyTerms: KeyTerm[];
  invalidLines: ParsedLineWarning[];
} {
  const lines = raw.split(/\r?\n/);
  const keyTerms: KeyTerm[] = [];
  const invalidLines: ParsedLineWarning[] = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const parts = line
      .split('\t')
      .map((cell) => cell.trim())
      .filter((cell) => cell.length > 0);

    if (parts.length < 2) {
      invalidLines.push({
        lineNumber: idx + 1,
        text: trimmed.slice(0, 80),
        reason: 'Geen TAB-scheiding gevonden. Gebruik: begrip/vraag [TAB] antwoord.',
      });
      return;
    }

    const term = parts[0].slice(0, 200);
    const definition = parts.slice(1).join(' · ').slice(0, 400);
    keyTerms.push({ term, definition });
  });

  return { keyTerms, invalidLines };
}

export function formatQuizLinesForTabEditor(questions: QuizQuestion[]): string {
  return (questions || [])
    .map((q) => {
      const correct = q.options[q.correctIndex] ?? q.options[0] ?? '';
      const wrongs = q.options.filter((_, idx) => idx !== q.correctIndex);
      return [q.question, correct, ...wrongs].join('\t');
    })
    .join('\n');
}

export function formatWordlistLinesForTabEditor(keyTerms: KeyTerm[]): string {
  return (keyTerms || []).map((kt) => `${kt.term}\t${kt.definition}`).join('\n');
}

export function getSummaryPlayableCounts(summary: Summary): {
  termCount: number;
  mcCount: number;
  selfTestCount: number;
  totalPlayableItems: number;
  playable: boolean;
} {
  const termCount = (summary.keyTerms || []).length;
  const mcCount = (summary.quizQuestions || []).length;
  const selfTestCount = (summary.selfTest || []).length;
  const totalPlayableItems = termCount + mcCount + selfTestCount;
  const playable = termCount >= 2 || mcCount >= 2 || selfTestCount >= 2;
  return { termCount, mcCount, selfTestCount, totalPlayableItems, playable };
}

export function summaryToAnalyzedMaterial(summary: Summary): AnalyzedMaterial {
  const title = summary.title || 'Naamloze lijst';
  const subject = summary.subject || 'Algemeen';
  const rawTerms = summary.keyTerms || [];
  const rawQuiz = summary.quizQuestions || [];
  const rawSelf = summary.selfTest || [];

  // 1. Concepts: primary source = keyTerms; fallback from selfTest/quizQuestions so all games work
  let concepts: GroundedConcept[] = rawTerms
    .filter((kt) => kt.term?.trim() && kt.definition?.trim())
    .map((kt, idx) => ({
      id: `${summary.id}-c-${idx + 1}`,
      term: kt.term.trim(),
      definition: kt.definition.trim(),
      cleanWord: cleanKeyword(kt.term),
      sourceTitle: title,
      sourceSection: 'Woordenlijst',
    }));

  if (concepts.length === 0 && rawSelf.length > 0) {
    concepts = rawSelf
      .filter((qa) => qa.question?.trim() && qa.answer?.trim())
      .map((qa, idx) => ({
        id: `${summary.id}-st-${idx + 1}`,
        term: qa.answer.trim(),
        definition: qa.question.trim(),
        cleanWord: cleanKeyword(qa.answer),
        sourceTitle: title,
        sourceSection: 'Zelftest',
      }));
  }

  if (concepts.length === 0 && rawQuiz.length > 0) {
    concepts = rawQuiz
      .filter((q) => q.question?.trim() && Array.isArray(q.options) && q.options[q.correctIndex])
      .map((q, idx) => {
        const answerText = q.options[q.correctIndex].trim();
        return {
          id: `${summary.id}-qq-${idx + 1}`,
          term: answerText,
          definition: q.question.trim(),
          cleanWord: cleanKeyword(answerText),
          sourceTitle: title,
          sourceSection: 'Meerkeuzevragenlijst',
        };
      });
  }

  // 2. Questions: primary source = quizQuestions; fallback auto-MC from keyTerms or selfTest
  let questions: GroundedQuestion[] = rawQuiz
    .filter((q) => q.question?.trim() && Array.isArray(q.options) && q.options.length >= 2)
    .map((q) => ({
      question: q.question.trim(),
      options: q.options,
      correctIndex: Math.max(0, Math.min(q.correctIndex ?? 0, q.options.length - 1)),
      explanation: q.explanation || `Juiste antwoord: ${q.options[q.correctIndex] || q.options[0]}`,
      difficulty: q.difficulty || 'normal',
      sourceTitle: title,
      sourceSection: q.sourceSection || 'Meerkeuzevragenlijst',
    }));

  if (questions.length === 0 && rawTerms.length >= 2) {
    const validTerms = rawTerms.filter((kt) => kt.term?.trim() && kt.definition?.trim());
    questions = validTerms.map((kt, idx) => {
      const distractors: string[] = [];
      const seenDef = new Set<string>([kt.definition.trim().toLowerCase()]);
      for (let offset = 1; offset < validTerms.length && distractors.length < 3; offset++) {
        const cand = validTerms[(idx + offset) % validTerms.length].definition.trim();
        if (!seenDef.has(cand.toLowerCase())) {
          seenDef.add(cand.toLowerCase());
          distractors.push(cand);
        }
      }
      const options = shuffleDeterministic([kt.definition.trim(), ...distractors], idx + 1);
      return {
        question: `Wat hoort bij "${kt.term.trim()}"?`,
        options,
        correctIndex: options.indexOf(kt.definition.trim()),
        explanation: `${kt.term.trim()} → ${kt.definition.trim()}`,
        difficulty: 'normal',
        sourceTitle: title,
        sourceSection: 'Woordenlijst',
      };
    });
  } else if (questions.length === 0 && rawSelf.length >= 2) {
    const validSelf = rawSelf.filter((qa) => qa.question?.trim() && qa.answer?.trim());
    questions = validSelf.map((qa, idx) => {
      const distractors: string[] = [];
      const seenAns = new Set<string>([qa.answer.trim().toLowerCase()]);
      for (let offset = 1; offset < validSelf.length && distractors.length < 3; offset++) {
        const cand = validSelf[(idx + offset) % validSelf.length].answer.trim();
        if (!seenAns.has(cand.toLowerCase())) {
          seenAns.add(cand.toLowerCase());
          distractors.push(cand);
        }
      }
      const options = shuffleDeterministic([qa.answer.trim(), ...distractors], idx + 1);
      return {
        question: qa.question.trim(),
        options,
        correctIndex: options.indexOf(qa.answer.trim()),
        explanation: `Juiste antwoord: ${qa.answer.trim()}`,
        difficulty: 'normal',
        sourceTitle: title,
        sourceSection: 'Zelftest',
      };
    });
  }

  // 3. Puzzles synthesized directly from concepts or questions so puzzle games unlock cleanly
  const puzzles: GroundedPuzzle[] =
    concepts.length >= 3
      ? concepts.slice(0, 10).map((c, idx) => {
          const distractors: string[] = [];
          const seen = new Set<string>([c.term.toLowerCase()]);
          for (let offset = 1; offset < concepts.length && distractors.length < 3; offset++) {
            const cand = concepts[(idx + offset) % concepts.length].term;
            if (!seen.has(cand.toLowerCase())) {
              seen.add(cand.toLowerCase());
              distractors.push(cand);
            }
          }
          const options = shuffleDeterministic([c.term, ...distractors], idx + 5);
          return {
            id: `${summary.id}-pz-${idx + 1}`,
            kind: 'clue',
            prompt: `Welk begrip of antwoord hoort bij: "${c.definition}"?`,
            options,
            answer: c.term,
            hint: `Begint met "${c.term.slice(0, Math.min(2, c.term.length))}..."`,
            explanation: `${c.term}: ${c.definition}`,
            sourceTitle: title,
            sourceSection: c.sourceSection,
          };
        })
      : [];

  const sectionLabel =
    summary.summaryKind === 'quiz'
      ? 'Meerkeuzevragenlijst'
      : summary.summaryKind === 'wordlist'
        ? 'Woordenlijst'
        : 'Samenvatting';

  return {
    id: summary.id,
    title,
    subject,
    selectedFolderIds: [],
    selectedItemIds: [summary.id],
    fileStatuses: [
      {
        itemId: summary.id,
        title,
        type: 'note',
        readable: concepts.length > 0 || questions.length > 0,
        charCount: Math.max(
          200,
          (summary.content || '').length + concepts.length * 45 + questions.length * 80
        ),
        topics: [subject],
      },
    ],
    topics: [
      {
        name: subject || title,
        sourceTitle: title,
        sourceSection: sectionLabel,
        factCount: concepts.length + questions.length,
      },
    ],
    concepts,
    questions,
    sortRounds: [],
    puzzles,
    warnings: [],
    analyzedAt: Date.now(),
  };
}
