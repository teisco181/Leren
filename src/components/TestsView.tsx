import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  Folder,
  StudyFlowStofPayload,
  StudyItem,
  StudySet,
  Summary,
} from '../types';
import {
  buildStofFromStudyItem,
  buildStofFromStudySet,
  buildStofFromSummary,
  combineStofPayloads,
  FORMULIERPRO_ORIGIN,
  FORMULIERPRO_URL,
  parseIncomingFormulierProMessage,
  sendStudyFlowStofToIframe,
} from '../lib/formulierPro';
import { htmlToPlainText } from '../lib/richDocUtils';

export interface PendingTestStof extends StudyFlowStofPayload {
  key: number;
}

export interface IncomingTestResultData {
  vak: string;
  titel: string;
  score: number;
  maxScore: number;
  percentage: number;
  datum: string;
  vragen: Array<Record<string, string | number | boolean>>;
}

interface TestsViewProps {
  pendingStof: PendingTestStof | null;
  onSelectStof: (stof: StudyFlowStofPayload) => void;
  onClearPendingStof: () => void;
  onSaveResult: (result: IncomingTestResultData) => Promise<void> | void;
  summaries: Summary[];
  items: StudyItem[];
  folders: Folder[];
  studySets: StudySet[];
}

type StofSourceTab = 'all' | 'summaries' | 'files' | 'sets' | 'custom';

interface StofCandidate {
  id: string;
  kind: 'summary' | 'file' | 'set';
  kindLabel: string;
  title: string;
  subject: string;
  subtitle: string;
  hasContent: boolean;
  payload: StudyFlowStofPayload;
}

const IFRAME_LOAD_TIMEOUT_MS = 12000;

export const TestsView: React.FC<TestsViewProps> = ({
  pendingStof,
  onSelectStof,
  onClearPendingStof,
  onSaveResult,
  summaries,
  items,
  folders,
  studySets,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const pendingStofRef = useRef<PendingTestStof | null>(pendingStof);
  const onSaveResultRef = useRef(onSaveResult);
  const sentKeyRef = useRef<number | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [iframeReady, setIframeReady] = useState(false);
  const [stofSentForKey, setStofSentForKey] = useState<number | null>(null);
  const [resentFlash, setResentFlash] = useState(false);
  const [reloadCounter, setReloadCounter] = useState(0);

  // Stof selector state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<StofSourceTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [customVak, setCustomVak] = useState('Algemeen');
  const [customTitel, setCustomTitel] = useState('');
  const [customTekst, setCustomTekst] = useState('');

  pendingStofRef.current = pendingStof;
  onSaveResultRef.current = onSaveResult;

  const folderNameMap = useMemo(() => {
    const map = new Map<string, string>();
    folders.forEach((f) => map.set(f.id, f.name));
    return map;
  }, [folders]);

  const allCandidates = useMemo<StofCandidate[]>(() => {
    const list: StofCandidate[] = [];

    summaries.forEach((sum) => {
      const payload = buildStofFromSummary(sum);
      const countParts: string[] = [];
      if (sum.keyTerms?.length) countParts.push(`${sum.keyTerms.length} begrippen`);
      if (sum.quizQuestions?.length) countParts.push(`${sum.quizQuestions.length} vragen`);
      if (sum.selfTest?.length) countParts.push(`${sum.selfTest.length} zelftest`);
      const kindLabel =
        sum.summaryKind === 'wordlist'
          ? 'Woordenlijst'
          : sum.summaryKind === 'quiz'
            ? 'Vragenlijst'
            : 'Samenvatting';

      list.push({
        id: `summary:${sum.id}`,
        kind: 'summary',
        kindLabel,
        title: sum.title,
        subject: sum.subject || 'Algemeen',
        subtitle:
          countParts.length > 0
            ? countParts.join(' · ')
            : `${payload.tekst.length} tekens`,
        hasContent: payload.tekst.trim().length > 0,
        payload,
      });
    });

    items.forEach((item) => {
      const payload = buildStofFromStudyItem(item);
      const folderName = item.folderId ? folderNameMap.get(item.folderId) : undefined;
      const plainText = htmlToPlainText(item.content || '').trim();
      const hasText = plainText.length > 0;
      list.push({
        id: `file:${item.id}`,
        kind: 'file',
        kindLabel: item.type === 'note' ? 'Notitie' : item.type.toUpperCase(),
        title: item.title,
        subject: item.subject || 'Algemeen',
        subtitle: [
          folderName ? `Map: ${folderName}` : null,
          hasText
            ? `${plainText.length} tekens`
            : 'Alleen titel beschikbaar (geen tekst)',
        ]
          .filter(Boolean)
          .join(' · '),
        hasContent: hasText,
        payload,
      });
    });

    studySets.forEach((set) => {
      const payload = buildStofFromStudySet(set);
      list.push({
        id: `set:${set.id}`,
        kind: 'set',
        kindLabel: 'Oefenset',
        title: set.title,
        subject: set.subject || 'Algemeen',
        subtitle: `${set.pairs?.length || 0} begrippen · ${set.questions?.length || 0} vragen`,
        hasContent: payload.tekst.trim().length > 0,
        payload,
      });
    });

    return list;
  }, [summaries, items, studySets, folderNameMap]);

  const filteredCandidates = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return allCandidates.filter((cand) => {
      if (sourceTab === 'summaries' && cand.kind !== 'summary') return false;
      if (sourceTab === 'files' && cand.kind !== 'file') return false;
      if (sourceTab === 'sets' && cand.kind !== 'set') return false;
      if (!needle) return true;
      return (
        cand.title.toLowerCase().includes(needle) ||
        cand.subject.toLowerCase().includes(needle) ||
        cand.subtitle.toLowerCase().includes(needle) ||
        cand.kindLabel.toLowerCase().includes(needle)
      );
    });
  }, [allCandidates, sourceTab, searchQuery]);

  // Reset laadstatus bij opnieuw laden van de iframe
  useEffect(() => {
    setIsLoading(true);
    setHasError(false);
    setIframeReady(false);

    const timer = window.setTimeout(() => {
      setIsLoading((stillLoading) => {
        if (stillLoading) {
          setHasError(true);
          return false;
        }
        return stillLoading;
      });
    }, IFRAME_LOAD_TIMEOUT_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [reloadCounter]);

  // Als de gebruiker nieuwe stof kiest terwijl de toetssite al klaar is, stuur direct door
  useEffect(() => {
    if (!pendingStof || !iframeReady) return;
    if (sentKeyRef.current === pendingStof.key) return;

    const ok = sendStudyFlowStofToIframe(iframeRef.current, pendingStof);
    if (ok) {
      sentKeyRef.current = pendingStof.key;
      setStofSentForKey(pendingStof.key);
    }
  }, [pendingStof, iframeReady]);

  // Veilige window.postMessage listener met strikte origin-controle en opschoning bij verlaten
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Controleer ALTIJD event.origin === "https://teisco181.github.io"
      if (event.origin !== FORMULIERPRO_ORIGIN) {
        return;
      }

      const parsed = parseIncomingFormulierProMessage(
        event,
        iframeRef.current?.contentWindow || null
      );
      if (!parsed) {
        return;
      }

      if (parsed.type === 'TOETS_READY') {
        setIsLoading(false);
        setHasError(false);
        setIframeReady(true);

        const activeStof = pendingStofRef.current;
        if (activeStof && sentKeyRef.current !== activeStof.key) {
          const ok = sendStudyFlowStofToIframe(iframeRef.current, activeStof);
          if (ok) {
            sentKeyRef.current = activeStof.key;
            setStofSentForKey(activeStof.key);
          }
        }
        return;
      }

      if (parsed.type === 'TOETS_RESULTAAT') {
        void onSaveResultRef.current(parsed.payload);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, []);

  const handleRetry = useCallback(() => {
    sentKeyRef.current = null;
    setStofSentForKey(null);
    setReloadCounter((c) => c + 1);
  }, []);

  const handleApplyStof = useCallback(
    (payload: StudyFlowStofPayload) => {
      onSelectStof(payload);
      setPickerOpen(false);
      setCheckedIds([]);
    },
    [onSelectStof]
  );

  const handleManualResend = useCallback(() => {
    if (!pendingStof) return;
    const ok = sendStudyFlowStofToIframe(iframeRef.current, pendingStof);
    if (ok) {
      sentKeyRef.current = pendingStof.key;
      setStofSentForKey(pendingStof.key);
      setResentFlash(true);
      window.setTimeout(() => setResentFlash(false), 2500);
    }
  }, [pendingStof]);

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendChecked = () => {
    const selected = allCandidates.filter((c) => checkedIds.includes(c.id));
    if (selected.length === 0) return;
    const combined = combineStofPayloads(selected.map((s) => s.payload));
    handleApplyStof(combined);
  };

  const handleSendCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTekst.trim()) return;
    handleApplyStof({
      vak: customVak.trim() || 'Algemeen',
      titel: customTitel.trim() || 'Eigen lesstof',
      tekst: customTekst.trim(),
    });
    setCustomTitel('');
    setCustomTekst('');
  };

  return (
    <div className="relative flex flex-col w-full h-[calc(100vh-3.5rem)] bg-white dark:bg-[#0B0F17]">
      {/* Vaste werkbalk voor verbinding + stof selecteren / doorsturen */}
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
              hasError
                ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                : iframeReady
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                hasError
                  ? 'bg-red-500'
                  : iframeReady
                    ? 'bg-emerald-500'
                    : 'bg-amber-500 animate-pulse'
              }`}
            />
            {hasError
              ? 'Verbinding mislukt'
              : iframeReady
                ? 'FormulierPro verbonden'
                : 'Verbinden...'}
          </span>

          {pendingStof ? (
            <div className="flex items-center gap-2 min-w-0">
              {stofSentForKey === pendingStof.key ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              )}
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                Stof: {pendingStof.vak} — {pendingStof.titel}
              </span>
              <span className="text-slate-600 dark:text-slate-400 hidden md:inline">
                {resentFlash
                  ? '· Opnieuw verstuurd!'
                  : stofSentForKey === pendingStof.key
                    ? '· Doorgestuurd naar FormulierPro'
                    : '· Wordt doorgestuurd zodra FormulierPro klaar is...'}
              </span>
            </div>
          ) : (
            <span className="text-slate-600 dark:text-slate-400 truncate hidden sm:inline">
              Selecteer een samenvatting, bestand of oefenset om een toets te laten genereren.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPickerOpen((o) => !o)}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>
              {pickerOpen
                ? 'Kiezer sluiten'
                : pendingStof
                  ? 'Andere stof kiezen'
                  : 'Stof selecteren'}
            </span>
          </button>

          {pendingStof && (
            <>
              <button
                type="button"
                onClick={handleManualResend}
                disabled={hasError}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
                title="Stof opnieuw naar FormulierPro sturen"
              >
                <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline">Opnieuw sturen</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  sentKeyRef.current = null;
                  setStofSentForKey(null);
                  onClearPendingStof();
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                aria-label="Gekoppelde stof wissen"
                title="Stof wissen"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Iframe container + Stof Selectie Drawer */}
      <div className="relative flex-1 w-full min-h-0">
        {pickerOpen && (
          <div className="absolute inset-0 z-30 bg-slate-950/35 backdrop-blur-[2px] flex justify-center items-start p-3 sm:p-5 overflow-y-auto">
            <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-full">
              {/* Picker Header */}
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Stof kiezen voor toetsgeneratie</span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Klik direct op &ldquo;Gebruiken&rdquo; of vink meerdere onderdelen aan om te combineren en door te sturen naar FormulierPro.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Sluiten"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tabs & Zoekbalk */}
              <div className="px-5 py-3 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  {(
                    [
                      { id: 'all', label: `Alles (${allCandidates.length})` },
                      { id: 'summaries', label: `Samenvattingen (${summaries.length})` },
                      { id: 'files', label: `Bestanden (${items.length})` },
                      { id: 'sets', label: `Oefensets (${studySets.length})` },
                      { id: 'custom', label: 'Eigen tekst' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSourceTab(t.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        sourceTab === t.id
                          ? 'bg-white dark:bg-[#161D2B] text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {sourceTab !== 'custom' && (
                  <div className="relative md:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Zoek op titel, vak of map..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-3 flex-1 max-h-[55vh]">
                {sourceTab === 'custom' ? (
                  <form onSubmit={handleSendCustom} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Vak
                        </label>
                        <input
                          type="text"
                          value={customVak}
                          onChange={(e) => setCustomVak(e.target.value)}
                          placeholder="Bijv. Biologie"
                          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Titel
                        </label>
                        <input
                          type="text"
                          value={customTitel}
                          onChange={(e) => setCustomTitel(e.target.value)}
                          placeholder="Bijv. Hoofdstuk 3 Samenvatting"
                          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Lesstof / Tekst
                      </label>
                      <textarea
                        rows={7}
                        required
                        value={customTekst}
                        onChange={(e) => setCustomTekst(e.target.value)}
                        placeholder="Plak of typ hier de leerstof waarover FormulierPro een toets moet maken..."
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!customTekst.trim()}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Verstuur naar FormulierPro</span>
                      </button>
                    </div>
                  </form>
                ) : filteredCandidates.length === 0 ? (
                  <div className="p-8 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-center space-y-1.5">
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      Geen lesstof gevonden
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Voeg eerst een samenvatting, notitie of bestand toe, of gebruik het tabblad &ldquo;Eigen tekst&rdquo;.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {filteredCandidates.map((cand) => {
                      const checked = checkedIds.includes(cand.id);
                      const KindIcon =
                        cand.kind === 'summary'
                          ? BookOpen
                          : cand.kind === 'set'
                            ? Layers
                            : cand.kindLabel === 'Notitie'
                              ? FileText
                              : FolderOpen;

                      return (
                        <div
                          key={cand.id}
                          className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 transition-colors ${
                            checked
                              ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30 ring-1 ring-indigo-500/30'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleChecked(cand.id)}
                              aria-label={`Selecteer ${cand.title}`}
                              className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </button>

                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                                  <KindIcon className="w-3 h-3" />
                                  {cand.kindLabel}
                                </span>
                                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                  · {cand.subject}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
                                {cand.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                                {cand.subtitle}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleApplyStof(cand.payload)}
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                          >
                            Gebruiken →
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Sticky Footer for Multi-select */}
              {sourceTab !== 'custom' && checkedIds.length > 0 && (
                <div className="px-5 py-3 bg-indigo-50 dark:bg-indigo-950/50 border-t border-indigo-200 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                    {checkedIds.length}{' '}
                    {checkedIds.length === 1 ? 'bron' : 'bronnen'} geselecteerd
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCheckedIds([])}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800"
                    >
                      Selectie wissen
                    </button>
                    <button
                      type="button"
                      onClick={handleSendChecked}
                      className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Verstuur naar FormulierPro</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {isLoading && !hasError && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-[#0B0F17] p-6 text-center"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                FormulierPro wordt geladen...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                De toetsomgeving wordt klaargemaakt.
              </p>
            </div>
          </div>
        )}

        {hasError ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-slate-50 dark:bg-[#0B0F17]">
            <div className="max-w-md w-full rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4 shadow-sm">
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  De toetssite kon niet worden geladen
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Mogelijk blokkeert je browser of netwerk het laden van FormulierPro in dit venster, of duurt de verbinding te lang.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Opnieuw proberen</span>
                </button>
                <a
                  href={FORMULIERPRO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open toetssite in nieuw tabblad</span>
                </a>
              </div>
            </div>
          </div>
        ) : (
          <iframe
            key={reloadCounter}
            ref={iframeRef}
            src={FORMULIERPRO_URL}
            title="FormulierPro Toetsen"
            className="w-full h-full border-0 block"
            allow="clipboard-read; clipboard-write"
            onLoad={() => {
              setIsLoading(false);
              setHasError(false);
            }}
            onError={() => {
              setIsLoading(false);
              setHasError(true);
            }}
          />
        )}
      </div>
    </div>
  );
};
