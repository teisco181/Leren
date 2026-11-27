import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Edit3,
  FileText,
  HelpCircle,
  ListChecks,
  Plus,
  Rocket,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  KeyTerm,
  QuizQuestion,
  SelfTestQuestion,
  StudyFlowStofPayload,
  StudyItem,
  Summary,
  SummaryKind,
} from '../types';
import { createSummary, deleteSummary, updateSummary } from '../lib/studyStore';
import { buildStofFromSummary } from '../lib/formulierPro';
import {
  formatQuizLinesForTabEditor,
  formatWordlistLinesForTabEditor,
  parseTabQuizLines,
  parseTabWordlistLines,
} from '../lib/summaryParser';
import { MarkdownView } from './MarkdownView';
import { ConfirmModal } from './ConfirmModal';
import { ListSkeleton } from './Skeletons';
import { postAiJson } from '../lib/apiClient';
import { htmlToPlainText } from '../lib/richDocUtils';

interface SummariesViewProps {
  userId: string;
  summaries: Summary[];
  items: StudyItem[];
  loading: boolean;
  aiEnabled?: boolean;
  embedded?: boolean;
  onStartTest?: (stof: StudyFlowStofPayload) => void;
  onStartLearnRunners?: (summaryId: string) => void;
}

type ManualCreateTab = 'quiz' | 'wordlist' | 'summary';
type EditSectionTab = 'wordlist' | 'quiz' | 'selftest' | 'content';

interface EditableQuizRow {
  question: string;
  correctAnswer: string;
  wrongAnswers: string[];
}

function quizQuestionsToEditableRows(questions: QuizQuestion[]): EditableQuizRow[] {
  return (questions || []).map((q) => {
    const correct = q.options[q.correctIndex] ?? q.options[0] ?? '';
    const wrongs = q.options.filter((_, idx) => idx !== q.correctIndex);
    return {
      question: q.question || '',
      correctAnswer: correct,
      wrongAnswers: wrongs.length > 0 ? wrongs : [''],
    };
  });
}

function editableRowsToQuizQuestions(
  rows: EditableQuizRow[],
  sourceTitle: string
): QuizQuestion[] {
  const result: QuizQuestion[] = [];
  rows.forEach((row, idx) => {
    const question = row.question.trim();
    const correct = row.correctAnswer.trim();
    const wrongs = row.wrongAnswers.map((w) => w.trim()).filter(Boolean);
    if (!question || !correct || wrongs.length === 0) return;

    const seen = new Set<string>([correct.toLowerCase()]);
    const uniqueWrongs: string[] = [];
    for (const w of wrongs) {
      if (!seen.has(w.toLowerCase())) {
        seen.add(w.toLowerCase());
        uniqueWrongs.push(w);
      }
    }
    if (uniqueWrongs.length === 0) return;

    const options = [correct, ...uniqueWrongs];
    // Deterministic spread so option A isn't always first
    const shift = (idx * 3 + 1) % options.length;
    const rotated = [...options.slice(shift), ...options.slice(0, shift)];
    result.push({
      question: question.slice(0, 320),
      options: rotated.map((o) => o.slice(0, 200)),
      correctIndex: rotated.indexOf(correct),
      explanation: `Juiste antwoord: ${correct}`,
      difficulty: 'normal',
      sourceTitle: sourceTitle.slice(0, 160),
      sourceSection: 'Meerkeuzevragenlijst',
    });
  });
  return result;
}

function insertTabAtSelection(
  el: HTMLTextAreaElement,
  currentValue: string,
  setter: (next: string) => void
) {
  const start = el.selectionStart ?? currentValue.length;
  const end = el.selectionEnd ?? currentValue.length;
  const next = currentValue.slice(0, start) + '\t' + currentValue.slice(end);
  setter(next);
  window.requestAnimationFrame(() => {
    el.focus();
    el.selectionStart = el.selectionEnd = start + 1;
  });
}

const AI_IMPORT_PROMPT_QUIZ = `Maak 15 meerkeuzevragen over [onderwerp of plak hier je leerstof] in exact dit formaat, zonder nummering, opsommingstekens of extra uitleg:
vraag\tjuiste antwoord\tfout antwoord 1\tfout antwoord 2\tfout antwoord 3

Regels:
- Scheid elke kolom met één echt TAB-teken (\\t).
- Zet elke vraag met alle antwoorden op één regel, en de volgende vraag op de volgende regel.
- Zet het volledige resultaat in één codeblok zodat ik het direct kan kopiëren en importeren.`;

const AI_IMPORT_PROMPT_WORDLIST = `Maak een woordenlijst of begrippenlijst van 20 items over [onderwerp of plak hier je leerstof] in exact dit formaat, zonder nummering, opsommingstekens of extra uitleg:
begrip of vraag\tantwoord of uitleg

Regels:
- Scheid begrip en antwoord met één echt TAB-teken (\\t).
- Zet elk paar op een eigen regel.
- Zet het volledige resultaat in één codeblok zodat ik het direct kan kopiëren en importeren.`;

export const SummariesView: React.FC<SummariesViewProps> = ({
  userId,
  summaries,
  items,
  loading,
  aiEnabled = false,
  embedded = false,
  onStartTest,
  onStartLearnRunners,
}) => {
  const [selectedSubject, setSelectedSubject] = useState<string>('Alle');
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(null);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<number, boolean>>({});
  const [previewChoices, setPreviewChoices] = useState<Record<number, number>>({});

  // Create Modal
  const [modalMode, setModalMode] = useState<'manual' | 'ai' | null>(null);
  const [manualTab, setManualTab] = useState<ManualCreateTab>('quiz');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [tabQuizRaw, setTabQuizRaw] = useState('');
  const [tabWordlistRaw, setTabWordlistRaw] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState<'quiz' | 'wordlist' | null>(null);
  const [showPromptHelper, setShowPromptHelper] = useState(true);

  const createQuizTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const createWordlistTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleCopyImportPrompt = async (kind: 'quiz' | 'wordlist') => {
    const text = kind === 'quiz' ? AI_IMPORT_PROMPT_QUIZ : AI_IMPORT_PROMPT_WORDLIST;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(kind);
      window.setTimeout(() => setCopiedPrompt(null), 2500);
    } catch {
      // Fallback: ignore if clipboard permission blocked
    }
  };

  // Edit Modal (existing summary / wordlist / quiz)
  const [editingSummary, setEditingSummary] = useState<Summary | null>(null);
  const [editTab, setEditTab] = useState<EditSectionTab>('wordlist');
  const [editTitle, setEditTitle] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editKeyTerms, setEditKeyTerms] = useState<KeyTerm[]>([]);
  const [editSelfTest, setEditSelfTest] = useState<SelfTestQuestion[]>([]);
  const [editQuizRows, setEditQuizRows] = useState<EditableQuizRow[]>([]);
  const [editWordlistBulkMode, setEditWordlistBulkMode] = useState(false);
  const [editWordlistBulkRaw, setEditWordlistBulkRaw] = useState('');
  const [editQuizBulkMode, setEditQuizBulkMode] = useState(false);
  const [editQuizBulkRaw, setEditQuizBulkRaw] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const editWordlistTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editQuizTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Summary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    summaries.forEach((s) => set.add(s.subject || 'Algemeen'));
    return ['Alle', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'nl'))];
  }, [summaries]);

  const filteredSummaries = useMemo(() => {
    if (selectedSubject === 'Alle') return summaries;
    return summaries.filter((s) => (s.subject || 'Algemeen') === selectedSubject);
  }, [summaries, selectedSubject]);

  const activeSummary = useMemo(
    () =>
      summaries.find((s) => s.id === activeSummaryId) || filteredSummaries[0] || null,
    [summaries, activeSummaryId, filteredSummaries]
  );

  const parsedCreateQuiz = useMemo(
    () => parseTabQuizLines(tabQuizRaw, title.trim() || 'Meerkeuzevragenlijst'),
    [tabQuizRaw, title]
  );

  const parsedCreateWordlist = useMemo(
    () => parseTabWordlistLines(tabWordlistRaw),
    [tabWordlistRaw]
  );

  const parsedEditWordlistBulk = useMemo(
    () => parseTabWordlistLines(editWordlistBulkRaw),
    [editWordlistBulkRaw]
  );

  const parsedEditQuizBulk = useMemo(
    () => parseTabQuizLines(editQuizBulkRaw, editTitle.trim() || 'Meerkeuzevragenlijst'),
    [editQuizBulkRaw, editTitle]
  );

  const openCreateManual = () => {
    setError(null);
    setTitle('');
    setSubject('');
    setManualContent('');
    setTabQuizRaw('');
    setTabWordlistRaw('');
    setModalMode('manual');
  };

  const openEditModal = (sum: Summary) => {
    const terms = sum.keyTerms || [];
    const quiz = sum.quizQuestions || [];
    const self = sum.selfTest || [];

    setEditingSummary(sum);
    setEditTitle(sum.title || '');
    setEditSubject(sum.subject || 'Algemeen');
    setEditContent(sum.content || '');
    setEditKeyTerms(terms.map((t) => ({ term: t.term, definition: t.definition })));
    setEditSelfTest(self.map((s) => ({ question: s.question, answer: s.answer })));
    setEditQuizRows(quizQuestionsToEditableRows(quiz));
    setEditWordlistBulkRaw(formatWordlistLinesForTabEditor(terms));
    setEditQuizBulkRaw(formatQuizLinesForTabEditor(quiz));
    setEditWordlistBulkMode(false);
    setEditQuizBulkMode(false);
    setEditError(null);

    if (quiz.length > 0 && terms.length === 0) {
      setEditTab('quiz');
    } else if (terms.length > 0) {
      setEditTab('wordlist');
    } else if (self.length > 0 && !sum.content.trim()) {
      setEditTab('selftest');
    } else {
      setEditTab('content');
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Vul een titel in.');
      return;
    }

    if (manualTab === 'quiz') {
      if (parsedCreateQuiz.questions.length === 0) {
        setError(
          'Voeg minstens 1 geldige regel toe in het formaat: vraag [TAB] goed antwoord [TAB] fout antwoord.'
        );
        return;
      }
      if (parsedCreateQuiz.invalidLines.length > 0) {
        setError(
          `Regel ${parsedCreateQuiz.invalidLines[0].lineNumber} is onvolledig: ${parsedCreateQuiz.invalidLines[0].reason}`
        );
        return;
      }
    } else if (manualTab === 'wordlist') {
      if (parsedCreateWordlist.keyTerms.length === 0) {
        setError(
          'Voeg minstens 1 geldige regel toe in het formaat: vraag/begrip [TAB] antwoord.'
        );
        return;
      }
      if (parsedCreateWordlist.invalidLines.length > 0) {
        setError(
          `Regel ${parsedCreateWordlist.invalidLines[0].lineNumber} is onvolledig: ${parsedCreateWordlist.invalidLines[0].reason}`
        );
        return;
      }
    } else if (!manualContent.trim()) {
      setError('Vul de inhoud van de samenvatting in.');
      return;
    }

    setBusy(true);
    try {
      const summaryKind: SummaryKind = manualTab;
      const id = await createSummary(userId, {
        title: cleanTitle,
        subject: subject.trim() || 'Algemeen',
        sourceItemId: '',
        sourceTitle:
          manualTab === 'quiz'
            ? 'Meerkeuzevragenlijst (Tab-invoer)'
            : manualTab === 'wordlist'
              ? 'Woordenlijst (Tab-invoer)'
              : 'Handmatig geschreven',
        summaryKind,
        content: manualTab === 'summary' ? manualContent : '',
        keyTerms: manualTab === 'wordlist' ? parsedCreateWordlist.keyTerms : [],
        selfTest: [],
        quizQuestions: manualTab === 'quiz' ? parsedCreateQuiz.questions : [],
      });
      setActiveSummaryId(id);
      setRevealedAnswers({});
      setPreviewChoices({});
      setModalMode(null);
      setTitle('');
      setSubject('');
      setManualContent('');
      setTabQuizRaw('');
      setTabWordlistRaw('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kon item niet opslaan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSummary) return;
    setEditError(null);

    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setEditError('Titel mag niet leeg zijn.');
      return;
    }

    let finalKeyTerms: KeyTerm[] = [];
    if (editWordlistBulkMode) {
      if (parsedEditWordlistBulk.invalidLines.length > 0) {
        setEditError(
          `Woordenlijst regel ${parsedEditWordlistBulk.invalidLines[0].lineNumber}: ${parsedEditWordlistBulk.invalidLines[0].reason}`
        );
        return;
      }
      finalKeyTerms = parsedEditWordlistBulk.keyTerms;
    } else {
      finalKeyTerms = editKeyTerms
        .map((kt) => ({ term: kt.term.trim(), definition: kt.definition.trim() }))
        .filter((kt) => kt.term && kt.definition);
    }

    let finalQuizQuestions: QuizQuestion[] = [];
    if (editQuizBulkMode) {
      if (parsedEditQuizBulk.invalidLines.length > 0) {
        setEditError(
          `Meerkeuze regel ${parsedEditQuizBulk.invalidLines[0].lineNumber}: ${parsedEditQuizBulk.invalidLines[0].reason}`
        );
        return;
      }
      finalQuizQuestions = parsedEditQuizBulk.questions;
    } else {
      finalQuizQuestions = editableRowsToQuizQuestions(editQuizRows, cleanTitle);
    }

    const finalSelfTest = editSelfTest
      .map((s) => ({ question: s.question.trim(), answer: s.answer.trim() }))
      .filter((s) => s.question && s.answer);

    if (
      !editContent.trim() &&
      finalKeyTerms.length === 0 &&
      finalQuizQuestions.length === 0 &&
      finalSelfTest.length === 0
    ) {
      setEditError(
        'Een samenvatting of lijst mag niet helemaal leeg zijn. Voeg tekst, begrippen of vragen toe.'
      );
      return;
    }

    const nextKind: SummaryKind =
      finalQuizQuestions.length > 0 && finalKeyTerms.length === 0 && !editContent.trim()
        ? 'quiz'
        : finalKeyTerms.length > 0 && !editContent.trim()
          ? 'wordlist'
          : 'summary';

    setSavingEdit(true);
    try {
      await updateSummary(userId, editingSummary.id, {
        title: cleanTitle,
        subject: editSubject.trim() || 'Algemeen',
        summaryKind: nextKind,
        content: editContent,
        keyTerms: finalKeyTerms,
        selfTest: finalSelfTest,
        quizQuestions: finalQuizQuestions,
      });
      setEditingSummary(null);
      setPreviewChoices({});
      setRevealedAnswers({});
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Kon wijzigingen niet opslaan.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const source = items.find((i) => i.id === selectedSourceId);
    if (!source) {
      setError('Selecteer eerst een notitie of PDF uit je mappen.');
      return;
    }
    setBusy(true);
    try {
      const data = await postAiJson<{
        summaryTitle?: string;
        content?: string;
        keyTerms?: Array<{ term: string; definition: string }>;
        selfTest?: Array<{ question: string; answer: string }>;
      }>('/api/ai/summary', {
        title: source.title,
        subject: subject || source.subject || 'Algemeen',
        content: htmlToPlainText(source.content || ''),
        sourceType: source.type,
      });

      const id = await createSummary(userId, {
        title: data.summaryTitle || `Samenvatting: ${source.title}`,
        subject: subject || source.subject || 'Algemeen',
        sourceItemId: source.id,
        sourceTitle: source.title,
        summaryKind: 'summary',
        content: data.content || '',
        keyTerms: Array.isArray(data.keyTerms) ? data.keyTerms : [],
        selfTest: Array.isArray(data.selfTest) ? data.selfTest : [],
        quizQuestions: [],
      });
      setActiveSummaryId(id);
      setRevealedAnswers({});
      setPreviewChoices({});
      setModalMode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fout bij genereren van samenvatting.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <ListSkeleton rows={5} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {embedded ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {aiEnabled
              ? 'Maak samenvattingen, plak tab-gescheiden woordenlijsten of meerkeuzevragen, bewerk ze altijd achteraf en speel er direct spellen mee.'
              : 'Maak samenvattingen, woordenlijsten (vraag + tab + antwoord) en meerkeuzevragenlijsten, pas ze altijd aan en gebruik ze bij de spellen.'}
          </p>
        ) : (
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Samenvattingen, Woordenlijsten &amp; Vragenlijsten
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              {aiEnabled
                ? 'Maak samenvattingen, plak tab-gescheiden woordenlijsten of meerkeuzevragen, bewerk ze altijd achteraf en speel er direct spellen mee.'
                : 'Maak samenvattingen, woordenlijsten (vraag + tab + antwoord) en meerkeuzevragenlijsten, pas ze altijd aan en gebruik ze bij de spellen.'}
            </p>
          </div>
        )}

        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {aiEnabled && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSelectedSourceId(items[0]?.id || '');
                setSubject(items[0]?.subject || '');
                setModalMode('ai');
              }}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>Genereer AI Samenvatting</span>
            </button>
          )}

          <button
            type="button"
            onClick={openCreateManual}
            className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 ${
              aiEnabled
                ? 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Nieuw invoegen</span>
          </button>
        </div>
      </div>

      {/* Subject Filter Tabs */}
      {subjects.length > 1 && (
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 w-fit max-w-full overflow-x-auto">
          {subjects.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSelectedSubject(sub)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedSubject === sub
                  ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>
      )}

      {filteredSummaries.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nog geen samenvattingen of lijsten opgeslagen
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Klik op &ldquo;Nieuw invoegen&rdquo; om een samenvatting, een woordenlijst (vraag ⇥ antwoord) of een meerkeuzevragenlijst (vraag ⇥ goed ⇥ fout) toe te voegen.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Summary List */}
          <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {filteredSummaries.map((sum) => {
              const isSelected = activeSummary?.id === sum.id;
              const quizCount = (sum.quizQuestions || []).length;
              const termCount = (sum.keyTerms || []).length;
              const parts: string[] = [sum.subject || 'Algemeen'];
              if (termCount > 0) parts.push(`${termCount} begrippen`);
              if (quizCount > 0) parts.push(`${quizCount} MC-vragen`);
              if (termCount === 0 && quizCount === 0) parts.push('Samenvatting');

              return (
                <div
                  key={sum.id}
                  className={`p-4 flex items-start justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSummaryId(sum.id);
                      setRevealedAnswers({});
                      setPreviewChoices({});
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {sum.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                      {parts.join(' · ')}
                    </p>
                  </button>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onStartTest && (
                      <button
                        type="button"
                        onClick={() => onStartTest(buildStofFromSummary(sum))}
                        className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                        aria-label="Maak toets hiervan"
                        title="Maak toets hiervan"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(sum)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                      aria-label="Lijst of samenvatting bewerken"
                      title="Bewerken"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(sum)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      aria-label="Samenvatting verwijderen"
                      title="Verwijderen"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Summary Reader */}
          {activeSummary && (
            <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-8">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {activeSummary.subject || 'Algemeen'} ·{' '}
                    {activeSummary.sourceTitle || 'Eigen invoer'}
                    {activeSummary.keyTerms.length > 0 &&
                      ` · ${activeSummary.keyTerms.length} begrippen`}
                    {(activeSummary.quizQuestions || []).length > 0 &&
                      ` · ${activeSummary.quizQuestions?.length} meerkeuzevragen`}
                  </p>
                  <h2 className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {activeSummary.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onStartLearnRunners && (
                    <button
                      type="button"
                      onClick={() => onStartLearnRunners(activeSummary.id)}
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Rocket className="w-3.5 h-3.5" />
                      <span>Learn Runners</span>
                    </button>
                  )}
                  {onStartTest && (
                    <button
                      type="button"
                      onClick={() => onStartTest(buildStofFromSummary(activeSummary))}
                      className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>Maak toets hiervan</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(activeSummary)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Bewerken</span>
                  </button>
                </div>
              </div>

              {activeSummary.content.trim() && <MarkdownView content={activeSummary.content} />}

              {activeSummary.keyTerms.length > 0 && (
                <div
                  className={`space-y-3 ${
                    activeSummary.content.trim()
                      ? 'pt-4 border-t border-slate-200 dark:border-slate-800'
                      : ''
                  }`}
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    Woordenlijst / Begrippen ({activeSummary.keyTerms.length})
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeSummary.keyTerms.map((kt, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800"
                      >
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {kt.term}
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {kt.definition}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(activeSummary.quizQuestions || []).length > 0 && (
                <div
                  className={`space-y-3 ${
                    activeSummary.content.trim() || activeSummary.keyTerms.length > 0
                      ? 'pt-4 border-t border-slate-200 dark:border-slate-800'
                      : ''
                  }`}
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    Meerkeuzevragenlijst ({activeSummary.quizQuestions?.length})
                  </h3>
                  <div className="space-y-3">
                    {(activeSummary.quizQuestions || []).map((q, qIdx) => {
                      const picked = previewChoices[qIdx];
                      const answered = picked !== undefined;
                      return (
                        <div
                          key={qIdx}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 space-y-2.5"
                        >
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {qIdx + 1}. {q.question}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, optIdx) => {
                              const isRight = optIdx === q.correctIndex;
                              const isPicked = picked === optIdx;
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={() =>
                                    setPreviewChoices((prev) => ({
                                      ...prev,
                                      [qIdx]: optIdx,
                                    }))
                                  }
                                  className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors flex items-center justify-between gap-2 ${
                                    !answered
                                      ? 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200'
                                      : isRight
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                                        : isPicked
                                          ? 'bg-red-50 dark:bg-red-950/40 border-red-500 text-red-800 dark:text-red-200'
                                          : 'bg-white/60 dark:bg-[#111827]/50 border-slate-200 dark:border-slate-800 text-slate-400'
                                  }`}
                                >
                                  <span>{opt}</span>
                                  {answered && isRight && (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeSummary.selfTest.length > 0 && (
                <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    Korte zelftest ({activeSummary.selfTest.length})
                  </h3>
                  <div className="space-y-2.5">
                    {activeSummary.selfTest.map((qa, idx) => {
                      const open = Boolean(revealedAnswers[idx]);
                      return (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedAnswers((prev) => ({ ...prev, [idx]: !open }))
                            }
                            className="w-full p-4 text-left flex items-center justify-between gap-3"
                          >
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                              {idx + 1}. {qa.question}
                            </span>
                            {open ? (
                              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </button>
                          {open && (
                            <div className="px-4 pb-4 pt-1 text-sm text-indigo-700 dark:text-indigo-300 border-t border-slate-200/70 dark:border-slate-800">
                              {qa.answer}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Create Manual (3 input types) or AI Summary */}
      {modalMode && (modalMode === 'manual' || aiEnabled) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {modalMode === 'ai'
                  ? 'Genereer AI Samenvatting'
                  : 'Nieuwe lijst of samenvatting invoegen'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {modalMode === 'ai' ? (
              <form onSubmit={handleGenerateAi} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Kies bronbestand uit je mappen
                  </label>
                  <select
                    required
                    value={selectedSourceId}
                    onChange={(e) => {
                      setSelectedSourceId(e.target.value);
                      const found = items.find((i) => i.id === e.target.value);
                      if (found?.subject) setSubject(found.subject);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                  >
                    {items.length === 0 ? (
                      <option value="">Geen bestanden gevonden</option>
                    ) : (
                      items.map((item) => {
                        const kindLabel = item.type === 'pdf' ? 'PDF' : 'Notitie';
                        return (
                          <option key={item.id} value={item.id}>
                            {item.title} ({kindLabel} · {item.subject || 'Algemeen'})
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vaknaam
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Bijv. Aardrijkskunde"
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                  />
                </div>

                <div className="pt-2 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    disabled={busy}
                    className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700"
                  >
                    Annuleren
                  </button>
                  <button
                    type="submit"
                    disabled={busy || items.length === 0}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60 flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{busy ? 'Samenvatten...' : 'Genereer Samenvatting'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSaveManual} className="mt-4 space-y-4">
                {/* 3 Invoegsoorten */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setManualTab('quiz');
                      setError(null);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      manualTab === 'quiz'
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <HelpCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>1. Meerkeuzevragen</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      vraag ⇥ goed ⇥ fout ⇥ fout
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setManualTab('wordlist');
                      setError(null);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      manualTab === 'wordlist'
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <ListChecks className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>2. Woordenlijst</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      vraag / begrip ⇥ antwoord
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setManualTab('summary');
                      setError(null);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      manualTab === 'summary'
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>3. Tekstsamenvatting</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Vrije tekst of Markdown
                    </p>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Titel
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        manualTab === 'quiz'
                          ? 'Bijv. Oefentoets Biologie H3'
                          : manualTab === 'wordlist'
                            ? 'Bijv. Engels Unit 4 Woordjes'
                            : 'Bijv. Samenvatting Hoofdstuk 5'
                      }
                      className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Vak
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Bijv. Geschiedenis"
                      className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                    />
                  </div>
                </div>

                {manualTab === 'quiz' && (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Formaat: vraag [TAB] goed antwoord [TAB] fout antwoord [TAB] fout antwoord...
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (createQuizTextareaRef.current) {
                              insertTabAtSelection(
                                createQuizTextareaRef.current,
                                tabQuizRaw,
                                setTabQuizRaw
                              );
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-[11px] font-semibold hover:border-indigo-500 whitespace-nowrap shrink-0"
                        >
                          + TAB invoegen
                        </button>
                      </div>
                      <p>
                        Alles voor één vraag staat op dezelfde regel. Elke volgende vraag op een nieuwe regel. Druk op TAB of plak direct vanuit Excel/Word/Kladblok.
                      </p>
                    </div>

                    {/* Copyable external AI Prompt helper */}
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPromptHelper((v) => !v)}
                          className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5"
                        >
                          <span>Prompt voor een AI (juiste importstructuur)</span>
                          {showPromptHelper ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyImportPrompt('quiz')}
                          className="px-2.5 py-1 rounded-md bg-white dark:bg-[#111827] border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 whitespace-nowrap shrink-0"
                        >
                          {copiedPrompt === 'quiz' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Gekopieerd!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Kopieer prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                      {showPromptHelper && (
                        <pre className="p-2.5 rounded-lg bg-white dark:bg-[#0d1320] border border-indigo-100 dark:border-indigo-900/50 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed select-all">
                          {AI_IMPORT_PROMPT_QUIZ}
                        </pre>
                      )}
                    </div>

                    <textarea
                      ref={createQuizTextareaRef}
                      rows={7}
                      value={tabQuizRaw}
                      onChange={(e) => setTabQuizRaw(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          insertTabAtSelection(e.currentTarget, tabQuizRaw, setTabQuizRaw);
                        }
                      }}
                      placeholder={`Wat is de hoofdstad van Frankrijk?\tParijs\tLyon\tMarseille\tNice\nWelk gas ademen planten in?\tKoolstofdioxide\tStikstof\tHelium`}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed"
                    />

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          Voorbeeld: {parsedCreateQuiz.questions.length} geldige vragen herkend
                        </span>
                        {parsedCreateQuiz.invalidLines.length > 0 && (
                          <span className="text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                            {parsedCreateQuiz.invalidLines.length} onvolledige regel(s)
                          </span>
                        )}
                      </div>
                      {parsedCreateQuiz.invalidLines.length > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          Regel {parsedCreateQuiz.invalidLines[0].lineNumber}:{' '}
                          {parsedCreateQuiz.invalidLines[0].reason}
                        </p>
                      )}
                      {parsedCreateQuiz.questions.slice(0, 3).map((q, i) => (
                        <div
                          key={i}
                          className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-800 pt-1.5"
                        >
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {i + 1}. {q.question}
                          </span>{' '}
                          · Goed: <span className="text-emerald-600 dark:text-emerald-400 font-medium">{q.options[q.correctIndex]}</span> · Fout:{' '}
                          {q.options.filter((_, idx) => idx !== q.correctIndex).join(', ')}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {manualTab === 'wordlist' && (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Formaat: vraag of begrip [TAB] antwoord
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            if (createWordlistTextareaRef.current) {
                              insertTabAtSelection(
                                createWordlistTextareaRef.current,
                                tabWordlistRaw,
                                setTabWordlistRaw
                              );
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-[11px] font-semibold hover:border-indigo-500 whitespace-nowrap shrink-0"
                        >
                          + TAB invoegen
                        </button>
                      </div>
                      <p>
                        Elk paar staat op één regel; het volgende begrip op de volgende regel. Druk op TAB of plak uit een spreadsheet.
                      </p>
                    </div>

                    {/* Copyable external AI Prompt helper */}
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/20 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setShowPromptHelper((v) => !v)}
                          className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5"
                        >
                          <span>Prompt voor een AI (juiste importstructuur)</span>
                          {showPromptHelper ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyImportPrompt('wordlist')}
                          className="px-2.5 py-1 rounded-md bg-white dark:bg-[#111827] border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 whitespace-nowrap shrink-0"
                        >
                          {copiedPrompt === 'wordlist' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Gekopieerd!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Kopieer prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                      {showPromptHelper && (
                        <pre className="p-2.5 rounded-lg bg-white dark:bg-[#0d1320] border border-indigo-100 dark:border-indigo-900/50 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed select-all">
                          {AI_IMPORT_PROMPT_WORDLIST}
                        </pre>
                      )}
                    </div>

                    <textarea
                      ref={createWordlistTextareaRef}
                      rows={7}
                      value={tabWordlistRaw}
                      onChange={(e) => setTabWordlistRaw(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          insertTabAtSelection(
                            e.currentTarget,
                            tabWordlistRaw,
                            setTabWordlistRaw
                          );
                        }
                      }}
                      placeholder={`fotosynthese\tproces waarbij planten glucose en zuurstof maken uit licht\nmitochondriën\tenergiefabrieken van de cel`}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed"
                    />

                    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          Voorbeeld: {parsedCreateWordlist.keyTerms.length} begrippen herkend
                        </span>
                        {parsedCreateWordlist.invalidLines.length > 0 && (
                          <span className="text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                            {parsedCreateWordlist.invalidLines.length} onvolledige regel(s)
                          </span>
                        )}
                      </div>
                      {parsedCreateWordlist.invalidLines.length > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300">
                          Regel {parsedCreateWordlist.invalidLines[0].lineNumber}:{' '}
                          {parsedCreateWordlist.invalidLines[0].reason}
                        </p>
                      )}
                      {parsedCreateWordlist.keyTerms.slice(0, 4).map((kt, i) => (
                        <div
                          key={i}
                          className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-800 pt-1.5"
                        >
                          <strong className="text-slate-800 dark:text-slate-200">{kt.term}</strong> →{' '}
                          {kt.definition}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {manualTab === 'summary' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Inhoud (Markdown ondersteund)
                    </label>
                    <textarea
                      rows={7}
                      value={manualContent}
                      onChange={(e) => setManualContent(e.target.value)}
                      placeholder="## Hoofdpunten&#10;- Begrip 1..."
                      className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                    />
                  </div>
                )}

                <div className="pt-2 flex justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setModalMode(null)}
                    className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700"
                  >
                    Annuleren
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60"
                  >
                    {busy ? 'Opslaan...' : 'Opslaan'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal: Edit Existing Summary / Woordenlijst / Vragenlijst */}
      {editingSummary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Samenvatting &amp; lijsten bewerken
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pas de titel, woordenlijst, meerkeuzevragen, zelftest of tekst direct aan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSummary(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Titel
                  </label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vak
                  </label>
                  <input
                    type="text"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                  />
                </div>
              </div>

              {/* Section Tabs */}
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setEditTab('wordlist')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    editTab === 'wordlist'
                      ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Woordenlijst ({editWordlistBulkMode ? parsedEditWordlistBulk.keyTerms.length : editKeyTerms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEditTab('quiz')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    editTab === 'quiz'
                      ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Meerkeuzevragen ({editQuizBulkMode ? parsedEditQuizBulk.questions.length : editQuizRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEditTab('selftest')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    editTab === 'selftest'
                      ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Zelftest ({editSelfTest.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEditTab('content')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    editTab === 'content'
                      ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Tekstsamenvatting
                </button>
              </div>

              {/* Tab 1: Edit Woordenlijst */}
              {editTab === 'wordlist' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Bewerk afzonderlijke begrippen of plak een volledige lijst via TAB-modus.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (!editWordlistBulkMode) {
                          setEditWordlistBulkRaw(formatWordlistLinesForTabEditor(editKeyTerms));
                          setEditWordlistBulkMode(true);
                        } else {
                          setEditKeyTerms(parsedEditWordlistBulk.keyTerms);
                          setEditWordlistBulkMode(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-indigo-500 whitespace-nowrap shrink-0"
                    >
                      {editWordlistBulkMode ? 'Terug naar losse rijen' : 'Bewerk met TAB-tekst'}
                    </button>
                  </div>

                  {editWordlistBulkMode ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Formaat: begrip/vraag [TAB] antwoord</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (editWordlistTextareaRef.current) {
                              insertTabAtSelection(
                                editWordlistTextareaRef.current,
                                editWordlistBulkRaw,
                                setEditWordlistBulkRaw
                              );
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          + TAB invoegen
                        </button>
                      </div>
                      <textarea
                        ref={editWordlistTextareaRef}
                        rows={8}
                        value={editWordlistBulkRaw}
                        onChange={(e) => setEditWordlistBulkRaw(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            insertTabAtSelection(
                              e.currentTarget,
                              editWordlistBulkRaw,
                              setEditWordlistBulkRaw
                            );
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {editKeyTerms.map((kt, idx) => (
                        <div
                          key={idx}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800"
                        >
                          <input
                            type="text"
                            value={kt.term}
                            onChange={(e) =>
                              setEditKeyTerms((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, term: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Begrip of vraag"
                            className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                          />
                          <input
                            type="text"
                            value={kt.definition}
                            onChange={(e) =>
                              setEditKeyTerms((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, definition: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Antwoord of uitleg"
                            className="sm:col-span-6 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditKeyTerms((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="sm:col-span-1 p-1.5 rounded-lg text-slate-400 hover:text-red-600 justify-self-end"
                            aria-label="Begrip verwijderen"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() =>
                          setEditKeyTerms((prev) => [...prev, { term: '', definition: '' }])
                        }
                        className="px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Begrip toevoegen</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Edit Meerkeuzevragen */}
              {editTab === 'quiz' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Bewerk meerkeuzevragen of gebruik TAB-tekst (vraag ⇥ goed ⇥ fout ⇥ fout).
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (!editQuizBulkMode) {
                          const converted = editableRowsToQuizQuestions(
                            editQuizRows,
                            editTitle || 'Meerkeuzevragenlijst'
                          );
                          setEditQuizBulkRaw(formatQuizLinesForTabEditor(converted));
                          setEditQuizBulkMode(true);
                        } else {
                          setEditQuizRows(
                            quizQuestionsToEditableRows(parsedEditQuizBulk.questions)
                          );
                          setEditQuizBulkMode(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-indigo-500 whitespace-nowrap shrink-0"
                    >
                      {editQuizBulkMode ? 'Terug naar losse vragen' : 'Bewerk met TAB-tekst'}
                    </button>
                  </div>

                  {editQuizBulkMode ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Formaat: vraag [TAB] goed antwoord [TAB] fout 1 [TAB] fout 2</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (editQuizTextareaRef.current) {
                              insertTabAtSelection(
                                editQuizTextareaRef.current,
                                editQuizBulkRaw,
                                setEditQuizBulkRaw
                              );
                            }
                          }}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          + TAB invoegen
                        </button>
                      </div>
                      <textarea
                        ref={editQuizTextareaRef}
                        rows={8}
                        value={editQuizBulkRaw}
                        onChange={(e) => setEditQuizBulkRaw(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            insertTabAtSelection(
                              e.currentTarget,
                              editQuizBulkRaw,
                              setEditQuizBulkRaw
                            );
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                      />
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                      {editQuizRows.map((row, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-500 tabular-nums">
                              {idx + 1}.
                            </span>
                            <input
                              type="text"
                              value={row.question}
                              onChange={(e) =>
                                setEditQuizRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, question: e.target.value } : r
                                  )
                                )
                              }
                              placeholder="Vraag"
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditQuizRows((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                              aria-label="Vraag verwijderen"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={row.correctAnswer}
                              onChange={(e) =>
                                setEditQuizRows((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, correctAnswer: e.target.value } : r
                                  )
                                )
                              }
                              placeholder="Juist antwoord"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-xs"
                            />
                            {row.wrongAnswers.map((wa, wIdx) => (
                              <div key={wIdx} className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={wa}
                                  onChange={(e) =>
                                    setEditQuizRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              wrongAnswers: r.wrongAnswers.map((old, wi) =>
                                                wi === wIdx ? e.target.value : old
                                              ),
                                            }
                                          : r
                                      )
                                    )
                                  }
                                  placeholder={`Fout antwoord ${wIdx + 1}`}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                                />
                                {row.wrongAnswers.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditQuizRows((prev) =>
                                        prev.map((r, i) =>
                                          i === idx
                                            ? {
                                                ...r,
                                                wrongAnswers: r.wrongAnswers.filter(
                                                  (_, wi) => wi !== wIdx
                                                ),
                                              }
                                            : r
                                        )
                                      )
                                    }
                                    className="p-1 text-slate-400 hover:text-red-500"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setEditQuizRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, wrongAnswers: [...r.wrongAnswers, ''] }
                                    : r
                                )
                              )
                            }
                            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            + Extra fout antwoord
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() =>
                          setEditQuizRows((prev) => [
                            ...prev,
                            { question: '', correctAnswer: '', wrongAnswers: ['', ''] },
                          ])
                        }
                        className="px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Meerkeuzevraag toevoegen</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Edit Zelftest */}
              {editTab === 'selftest' && (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {editSelfTest.map((qa, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800"
                    >
                      <input
                        type="text"
                        value={qa.question}
                        onChange={(e) =>
                          setEditSelfTest((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, question: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Vraag"
                        className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <input
                        type="text"
                        value={qa.answer}
                        onChange={(e) =>
                          setEditSelfTest((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, answer: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Antwoord"
                        className="sm:col-span-6 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditSelfTest((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="sm:col-span-1 p-1.5 rounded-lg text-slate-400 hover:text-red-600 justify-self-end"
                        aria-label="Zelftestvraag verwijderen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      setEditSelfTest((prev) => [...prev, { question: '', answer: '' }])
                    }
                    className="px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Zelftestvraag toevoegen</span>
                  </button>
                </div>
              )}

              {/* Tab 4: Edit Tekstsamenvatting */}
              {editTab === 'content' && (
                <div>
                  <textarea
                    rows={8}
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    placeholder="Schrijf of bewerk de tekst van je samenvatting (Markdown ondersteund)..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm"
                  />
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditingSummary(null)}
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60 inline-flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingEdit ? 'Opslaan...' : 'Wijzigingen opslaan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Samenvatting verwijderen?"
        description={`Weet je zeker dat je "${deleteTarget?.title}" wilt verwijderen?`}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await deleteSummary(userId, deleteTarget.id);
            if (activeSummaryId === deleteTarget.id) setActiveSummaryId(null);
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
