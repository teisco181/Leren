import type { StudyFlowStofPayload, StudyItem, StudySet, Summary, TestResult } from '../types';
import { htmlToPlainText } from './richDocUtils';

export const FORMULIERPRO_URL = 'https://teisco181.github.io/FormulierPro/';
export const FORMULIERPRO_ORIGIN = 'https://teisco181.github.io';

export const STUDYFLOW_RESULTS_STORAGE_PREFIX = 'studyflow_test_results_';

export type IncomingFormulierProMessage =
  | { type: 'TOETS_READY' }
  | {
      type: 'TOETS_RESULTAAT';
      payload: {
        vak: string;
        titel: string;
        score: number;
        maxScore: number;
        percentage: number;
        datum: string;
        vragen: Array<Record<string, string | number | boolean>>;
      };
    };

function sanitizePrimitiveMap(
  raw: unknown
): Record<string, string | number | boolean> | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return { waarde: typeof raw === 'string' ? raw.slice(0, 500) : raw };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;

  const clean: Record<string, string | number | boolean> = {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 20);
  for (const [k, v] of entries) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const safeKey = k.replace(/[^a-zA-Z0-9_.\- ]/g, '').slice(0, 50);
    if (!safeKey) continue;
    if (typeof v === 'string') {
      clean[safeKey] = v.slice(0, 500);
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      clean[safeKey] = v;
    } else if (typeof v === 'boolean') {
      clean[safeKey] = v;
    } else if (v !== null && v !== undefined) {
      try {
        clean[safeKey] = JSON.stringify(v).slice(0, 500);
      } catch {
        // skip unserializable nested values
      }
    }
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

export function parseIncomingFormulierProMessage(
  event: MessageEvent,
  expectedSource?: Window | null
): IncomingFormulierProMessage | null {
  // Strikte origin-controle: negeer alles behalve https://teisco181.github.io
  if (event.origin !== FORMULIERPRO_ORIGIN) {
    return null;
  }

  if (expectedSource && event.source !== expectedSource) {
    return null;
  }

  const data = event.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const msgType = (data as { type?: unknown }).type;
  if (msgType === 'TOETS_READY') {
    return { type: 'TOETS_READY' };
  }

  if (msgType === 'TOETS_RESULTAAT') {
    const rawPayload = (data as { payload?: unknown }).payload;
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return null;
    }
    const p = rawPayload as Record<string, unknown>;
    const vak =
      typeof p.vak === 'string' && p.vak.trim()
        ? p.vak.trim().slice(0, 100)
        : 'Algemeen';
    const titel =
      typeof p.titel === 'string' && p.titel.trim()
        ? p.titel.trim().slice(0, 200)
        : 'Toets';

    const rawScore = Number(p.score);
    const rawMaxScore = Number(p.maxScore);
    const score = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(Math.round(rawScore * 100) / 100, 100000))
      : 0;
    const maxScore = Number.isFinite(rawMaxScore)
      ? Math.max(0, Math.min(Math.round(rawMaxScore * 100) / 100, 100000))
      : 0;
    const percentage =
      maxScore > 0
        ? Math.max(0, Math.min(100, Math.round((score / maxScore) * 100)))
        : 0;

    const datum =
      typeof p.datum === 'string' && p.datum.trim()
        ? p.datum.trim().slice(0, 64)
        : new Date().toISOString();

    const vragenRaw = Array.isArray(p.vragen) ? p.vragen.slice(0, 150) : [];
    const vragen: Array<Record<string, string | number | boolean>> = [];
    for (const item of vragenRaw) {
      const sanitized = sanitizePrimitiveMap(item);
      if (sanitized) vragen.push(sanitized);
    }

    return {
      type: 'TOETS_RESULTAAT',
      payload: {
        vak,
        titel,
        score,
        maxScore,
        percentage,
        datum,
        vragen,
      },
    };
  }

  // Onbekend berichttype negeren
  return null;
}

export function sendStudyFlowStofToIframe(
  iframe: HTMLIFrameElement | null,
  stof: StudyFlowStofPayload
): boolean {
  const targetWindow = iframe?.contentWindow;
  if (!targetWindow) return false;

  const message = {
    type: 'STUDYFLOW_STOF' as const,
    payload: {
      vak: (stof.vak || 'Algemeen').trim().slice(0, 100),
      titel: (stof.titel || 'Samenvatting').trim().slice(0, 200),
      tekst: (stof.tekst || '').trim().slice(0, 200000),
    },
  };

  targetWindow.postMessage(message, FORMULIERPRO_ORIGIN);
  return true;
}

export function buildStofFromSummary(summary: Summary): StudyFlowStofPayload {
  const parts: string[] = [];

  if (summary.content?.trim()) {
    parts.push(summary.content.trim());
  }

  if (Array.isArray(summary.keyTerms) && summary.keyTerms.length > 0) {
    const termsText = summary.keyTerms
      .map((kt) => `- ${kt.term}: ${kt.definition}`)
      .join('\n');
    parts.push(`Woordenlijst / Begrippen:\n${termsText}`);
  }

  if (Array.isArray(summary.selfTest) && summary.selfTest.length > 0) {
    const selfText = summary.selfTest
      .map((qa, idx) => `${idx + 1}. Vraag: ${qa.question}\n   Antwoord: ${qa.answer}`)
      .join('\n');
    parts.push(`Oefenvragen:\n${selfText}`);
  }

  if (Array.isArray(summary.quizQuestions) && summary.quizQuestions.length > 0) {
    const quizText = summary.quizQuestions
      .map((q, idx) => {
        const correct = q.options[q.correctIndex] ?? '';
        const optionsText = q.options.join(' | ');
        return `${idx + 1}. ${q.question}\n   Opties: ${optionsText}\n   Juiste antwoord: ${correct}`;
      })
      .join('\n');
    parts.push(`Meerkeuzevragen:\n${quizText}`);
  }

  return {
    vak: (summary.subject || 'Algemeen').trim() || 'Algemeen',
    titel: (summary.title || 'Samenvatting').trim() || 'Samenvatting',
    tekst: parts.join('\n\n').trim() || summary.title,
  };
}

export function buildStofFromStudyItem(
  item: StudyItem,
  overrides?: { title?: string; subject?: string; content?: string }
): StudyFlowStofPayload {
  const vak = (overrides?.subject ?? item.subject ?? 'Algemeen').trim() || 'Algemeen';
  const titel = (overrides?.title ?? item.title ?? 'Lesstof').trim() || 'Lesstof';
  const rawContent = overrides?.content ?? item.content ?? '';
  const tekst = htmlToPlainText(rawContent).trim() || titel;
  return { vak, titel, tekst };
}

export function buildStofFromStudySet(set: StudySet): StudyFlowStofPayload {
  const parts: string[] = [];

  if (Array.isArray(set.pairs) && set.pairs.length > 0) {
    const pairsText = set.pairs
      .map((p) => `- ${p.term}: ${p.definition}`)
      .join('\n');
    parts.push(`Begrippen:\n${pairsText}`);
  } else if (Array.isArray(set.flashcards) && set.flashcards.length > 0) {
    const cardsText = set.flashcards
      .map((c) => `- ${c.front}: ${c.back}`)
      .join('\n');
    parts.push(`Begrippen:\n${cardsText}`);
  }

  if (Array.isArray(set.questions) && set.questions.length > 0) {
    const quizText = set.questions
      .map((q, idx) => {
        const correct = q.options[q.correctIndex] ?? '';
        const optionsText = q.options.join(' | ');
        return `${idx + 1}. ${q.question}\n   Opties: ${optionsText}\n   Juiste antwoord: ${correct}`;
      })
      .join('\n');
    parts.push(`Oefenvragen:\n${quizText}`);
  }

  return {
    vak: (set.subject || 'Algemeen').trim() || 'Algemeen',
    titel: (set.title || 'Oefenset').trim() || 'Oefenset',
    tekst: parts.join('\n\n').trim() || set.title,
  };
}

export function combineStofPayloads(items: StudyFlowStofPayload[]): StudyFlowStofPayload {
  if (items.length === 0) {
    return { vak: 'Algemeen', titel: 'Lesstof', tekst: '' };
  }
  if (items.length === 1) {
    return items[0];
  }
  const uniqueSubjects = Array.from(
    new Set(items.map((i) => i.vak.trim()).filter(Boolean))
  );
  const vak = uniqueSubjects.length === 1 ? uniqueSubjects[0] : uniqueSubjects.slice(0, 2).join(' / ') || 'Algemeen';
  const titel =
    items.length <= 2
      ? items.map((i) => i.titel).join(' + ')
      : `${items[0].titel} + ${items.length - 1} andere`;
  const tekst = items
    .map((item) => `=== ${item.titel} (${item.vak}) ===\n${item.tekst}`)
    .join('\n\n')
    .trim();
  return { vak, titel, tekst };
}

function storageKey(userId: string): string {
  return `${STUDYFLOW_RESULTS_STORAGE_PREFIX}${userId}`;
}

export function readLocalTestResults(userId: string): TestResult[] {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is TestResult => Boolean(r && typeof r === 'object' && typeof r.id === 'string'))
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  } catch {
    return [];
  }
}

export function syncLocalTestResults(userId: string, results: TestResult[]): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(results.slice(0, 250)));
  } catch {
    // negeer opslagfouten (bijv. privémodus of quota)
  }
}

export function saveLocalTestResult(userId: string, result: TestResult): TestResult[] {
  const existing = readLocalTestResults(userId).filter((r) => r.id !== result.id);
  const next = [result, ...existing].sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  syncLocalTestResults(userId, next);
  return next;
}

export function removeLocalTestResult(userId: string, resultId: string): TestResult[] {
  const next = readLocalTestResults(userId).filter((r) => r.id !== resultId);
  syncLocalTestResults(userId, next);
  return next;
}
