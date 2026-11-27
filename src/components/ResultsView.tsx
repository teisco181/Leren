import React, { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Filter,
  Loader2,
  Lock,
  Search,
  Share2,
  ShieldOff,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { TestResult } from '../types';
import {
  buildSharedResultsUrl,
  createSharedResultsBundle,
  deleteSharedResultsBundle,
} from '../lib/studyStore';
import { ConfirmModal } from './ConfirmModal';
import { ListSkeleton } from './Skeletons';

interface ResultsViewProps {
  userId: string;
  userName: string;
  results: TestResult[];
  loading: boolean;
  onDeleteResult: (resultId: string) => Promise<void>;
  onGoToTests: () => void;
}

type ShareScope = 'all' | 'subject' | 'single';

function formatDutchDate(rawDate: string, fallbackMs?: number): string {
  const parsed = new Date(rawDate);
  if (!Number.isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('nl-NL', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: rawDate.includes('T') || rawDate.includes(':') ? '2-digit' : undefined,
      minute: rawDate.includes('T') || rawDate.includes(':') ? '2-digit' : undefined,
    }).format(parsed);
  }
  if (fallbackMs) {
    return new Intl.DateTimeFormat('nl-NL', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(fallbackMs));
  }
  return rawDate || 'Onbekende datum';
}

function scoreColorClasses(pct: number): {
  text: string;
  bg: string;
  bar: string;
} {
  if (pct >= 75) {
    return {
      text: 'text-emerald-700 dark:text-emerald-300',
      bg: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900',
      bar: 'bg-emerald-500',
    };
  }
  if (pct >= 55) {
    return {
      text: 'text-amber-700 dark:text-amber-300',
      bg: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900',
      bar: 'bg-amber-500',
    };
  }
  return {
    text: 'text-red-700 dark:text-red-300',
    bg: 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900',
    bar: 'bg-red-500',
  };
}

export const ResultsView: React.FC<ResultsViewProps> = ({
  userId,
  userName,
  results,
  loading,
  onDeleteResult,
  onGoToTests,
}) => {
  const [selectedSubject, setSelectedSubject] = useState<string>('Alle');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TestResult | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Share modal state
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareScope, setShareScope] = useState<ShareScope>('all');
  const [shareSingleResult, setShareSingleResult] = useState<TestResult | null>(null);
  const [includeQuestions, setIncludeQuestions] = useState(true);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [activeShareId, setActiveShareId] = useState<string | null>(null);
  const [activeShareUrl, setActiveShareUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [revokingShare, setRevokingShare] = useState(false);

  // Altijd nieuwste bovenaan sorteren
  const sortedResults = useMemo(() => {
    return [...results].sort((a, b) => {
      const diffMs = (b.createdAtMs || 0) - (a.createdAtMs || 0);
      if (diffMs !== 0) return diffMs;
      const aDate = Date.parse(a.datum || '') || 0;
      const bDate = Date.parse(b.datum || '') || 0;
      return bDate - aDate;
    });
  }, [results]);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    sortedResults.forEach((r) => set.add(r.vak || 'Algemeen'));
    return ['Alle', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'nl'))];
  }, [sortedResults]);

  const subjectAverages = useMemo(() => {
    const map = new Map<
      string,
      { vak: string; count: number; totalPct: number; totalScore: number; totalMax: number }
    >();
    for (const r of sortedResults) {
      const vak = r.vak || 'Algemeen';
      const current = map.get(vak) || {
        vak,
        count: 0,
        totalPct: 0,
        totalScore: 0,
        totalMax: 0,
      };
      current.count += 1;
      current.totalPct += r.percentage;
      current.totalScore += r.score;
      current.totalMax += r.maxScore;
      map.set(vak, current);
    }
    return Array.from(map.values())
      .map((entry) => ({
        vak: entry.vak,
        count: entry.count,
        avgPct: entry.count > 0 ? Math.round(entry.totalPct / entry.count) : 0,
        avgGrade:
          entry.count > 0
            ? (Math.round((entry.totalPct / entry.count / 10) * 10) / 10)
                .toFixed(1)
                .replace('.', ',')
            : '0,0',
      }))
      .sort((a, b) => a.vak.localeCompare(b.vak, 'nl'));
  }, [sortedResults]);

  const overallAverage = useMemo(() => {
    if (sortedResults.length === 0) return 0;
    const total = sortedResults.reduce((acc, r) => acc + r.percentage, 0);
    return Math.round(total / sortedResults.length);
  }, [sortedResults]);

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedResults.filter((r) => {
      if (selectedSubject !== 'Alle' && (r.vak || 'Algemeen') !== selectedSubject) {
        return false;
      }
      if (!q) return true;
      return (
        r.titel.toLowerCase().includes(q) ||
        r.vak.toLowerCase().includes(q)
      );
    });
  }, [sortedResults, selectedSubject, searchQuery]);

  const generateShareLink = async (params: {
    scope: ShareScope;
    singleResult?: TestResult | null;
    withQuestions: boolean;
  }) => {
    setShareLoading(true);
    setShareError(null);
    setCopiedLink(false);

    try {
      let targetResults: TestResult[] = sortedResults;
      let title = 'Toetsresultaten';
      let subjectFilter = 'Alle';

      if (params.scope === 'single' && params.singleResult) {
        targetResults = [params.singleResult];
        title = params.singleResult.titel || 'Toetsresultaat';
        subjectFilter = params.singleResult.vak || 'Algemeen';
      } else if (params.scope === 'subject' && selectedSubject !== 'Alle') {
        targetResults = sortedResults.filter(
          (r) => (r.vak || 'Algemeen') === selectedSubject
        );
        title = `Toetsresultaten — ${selectedSubject}`;
        subjectFilter = selectedSubject;
      }

      if (targetResults.length === 0) {
        setShareError('Er zijn geen resultaten om te delen voor deze selectie.');
        setShareLoading(false);
        return;
      }

      const created = await createSharedResultsBundle({
        ownerId: userId,
        sharedByName: userName || 'Leerling',
        title,
        subjectFilter,
        results: targetResults,
        includeQuestions: params.withQuestions,
      });

      setActiveShareId(created.shareId);
      setActiveShareUrl(buildSharedResultsUrl(created.shareId));
    } catch (err) {
      setShareError(
        err instanceof Error
          ? err.message
          : 'Kon de deellink niet aanmaken. Probeer het opnieuw.'
      );
    } finally {
      setShareLoading(false);
    }
  };

  const openShareModal = (opts: { scope: ShareScope; singleResult?: TestResult }) => {
    const resolvedScope: ShareScope =
      opts.scope === 'subject' && selectedSubject === 'Alle' ? 'all' : opts.scope;
    setShareScope(resolvedScope);
    setShareSingleResult(opts.singleResult || null);
    setActiveShareId(null);
    setActiveShareUrl(null);
    setShareError(null);
    setCopiedLink(false);
    setShareModalOpen(true);

    void generateShareLink({
      scope: resolvedScope,
      singleResult: opts.singleResult || null,
      withQuestions: includeQuestions,
    });
  };

  const handleCopyShareUrl = async () => {
    if (!activeShareUrl) return;
    try {
      await navigator.clipboard.writeText(activeShareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      const inputEl = document.getElementById('studyflow-share-url-input') as HTMLInputElement | null;
      if (inputEl) {
        inputEl.select();
        document.execCommand('copy');
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2500);
      }
    }
  };

  const handleRevokeShare = async () => {
    if (!activeShareId) return;
    setRevokingShare(true);
    try {
      await deleteSharedResultsBundle(activeShareId);
      setActiveShareId(null);
      setActiveShareUrl(null);
      setShareModalOpen(false);
    } catch (err) {
      setShareError(
        err instanceof Error ? err.message : 'Kon de deellink niet intrekken.'
      );
    } finally {
      setRevokingShare(false);
    }
  };

  if (loading) {
    return <ListSkeleton rows={5} />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Resultaten
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Overzicht van je afgeronde toetsen uit FormulierPro, inclusief gemiddelde per vak.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          {sortedResults.length > 0 && (
            <button
              type="button"
              onClick={() =>
                openShareModal({
                  scope: selectedSubject !== 'Alle' ? 'subject' : 'all',
                })
              }
              className="px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Delen</span>
            </button>
          )}

          <button
            type="button"
            onClick={onGoToTests}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Naar Toetsen</span>
          </button>
        </div>
      </div>

      {sortedResults.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <Award className="w-9 h-9 text-slate-400 mx-auto" />
          <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nog geen toetsresultaten opgeslagen
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Rond een toets af bij &ldquo;Toetsen&rdquo; (of klik op &ldquo;Maak toets hiervan&rdquo; bij een samenvatting). Je score wordt daarna automatisch hier opgeslagen.
          </p>
          <button
            type="button"
            onClick={onGoToTests}
            className="mt-2 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-2"
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Start een toets</span>
          </button>
        </div>
      ) : (
        <>
          {/* Gemiddelden per vak */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Gemiddelde per vak</span>
              </h2>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                Totaal: {sortedResults.length}{' '}
                {sortedResults.length === 1 ? 'toets' : 'toetsen'} · Algemeen gemiddelde:{' '}
                <strong className="text-slate-900 dark:text-slate-100">{overallAverage}%</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {subjectAverages.map((avg) => {
                const colors = scoreColorClasses(avg.avgPct);
                const isSelected = selectedSubject === avg.vak;
                return (
                  <button
                    key={avg.vak}
                    type="button"
                    onClick={() =>
                      setSelectedSubject(isSelected ? 'Alle' : avg.vak)
                    }
                    className={`text-left rounded-xl p-4 border transition-all ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-700 shadow-xs'
                        : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 truncate">
                        {avg.vak}
                      </span>
                      <span className={`text-sm font-bold tabular-nums ${colors.text}`}>
                        {avg.avgPct}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${colors.bar}`}
                        style={{ width: `${Math.min(100, Math.max(0, avg.avgPct))}%` }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {avg.count} {avg.count === 1 ? 'toets' : 'toetsen'} · Gem. cijfer ~{' '}
                      {avg.avgGrade}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Vakfilters & zoeken */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 w-fit max-w-full overflow-x-auto">
              <span className="px-2 text-slate-400 shrink-0" aria-hidden="true">
                <Filter className="w-3.5 h-3.5" />
              </span>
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

            <div className="relative sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Zoek op titel of vak..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          </div>

          {/* Overzicht van toetsresultaten (nieuwste bovenaan) */}
          {filteredResults.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Geen resultaten gevonden voor dit filter.
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {filteredResults.map((res) => {
                const colors = scoreColorClasses(res.percentage);
                const hasQuestions = Array.isArray(res.vragen) && res.vragen.length > 0;
                const isExpanded = expandedId === res.id;

                return (
                  <div key={res.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            {res.vak}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 tabular-nums">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>{formatDutchDate(res.datum, res.createdAtMs)}</span>
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                          {res.titel}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <div
                          className={`px-3 py-1.5 rounded-lg border text-xs font-bold tabular-nums ${colors.bg} ${colors.text}`}
                        >
                          {res.score}/{res.maxScore} ({res.percentage}%)
                        </div>

                        {hasQuestions && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedId(isExpanded ? null : res.id)
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                          >
                            <span>Vragen ({res.vragen.length})</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            openShareModal({ scope: 'single', singleResult: res })
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          aria-label="Dit resultaat delen"
                          title="Dit resultaat delen"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteTarget(res)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          aria-label="Resultaat verwijderen"
                          title="Verwijderen"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && hasQuestions && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        {res.vragen.map((qObj, idx) => {
                          const entries = Object.entries(qObj);
                          const titleVal =
                            qObj.vraag ||
                            qObj.question ||
                            qObj.titel ||
                            qObj.waarde ||
                            `Vraag ${idx + 1}`;
                          return (
                            <div
                              key={idx}
                              className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                            >
                              <p className="font-semibold text-slate-900 dark:text-slate-100">
                                {idx + 1}. {String(titleVal)}
                              </p>
                              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
                                {entries
                                  .filter(
                                    ([k]) =>
                                      k !== 'vraag' &&
                                      k !== 'question' &&
                                      k !== 'titel' &&
                                      k !== 'waarde'
                                  )
                                  .map(([k, v]) => (
                                    <span key={k}>
                                      <strong className="font-medium text-slate-700 dark:text-slate-300">
                                        {k}:
                                      </strong>{' '}
                                      {typeof v === 'boolean' ? (v ? 'Ja' : 'Nee') : String(v)}
                                    </span>
                                  ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Resultaat verwijderen?"
        description={`Weet je zeker dat je "${deleteTarget?.titel}" (${deleteTarget?.score}/${deleteTarget?.maxScore}) wilt verwijderen?`}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await onDeleteResult(deleteTarget.id);
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />

      {/* Share Read-Only Link Modal */}
      {shareModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="share-results-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    id="share-results-modal-title"
                    className="text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    Resultaten delen (alleen-lezen)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Deel een directe link, net als bij een multiplayer-uitnodiging.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Sluiten"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Scope options */}
              {shareScope !== 'single' ? (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Wat wil je delen?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={shareLoading}
                      onClick={() => {
                        setShareScope('all');
                        void generateShareLink({
                          scope: 'all',
                          withQuestions: includeQuestions,
                        });
                      }}
                      className={`px-3 py-2.5 rounded-xl border text-left text-xs transition-colors ${
                        shareScope === 'all'
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-100 font-semibold'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <p>Alle resultaten</p>
                      <p className="text-[11px] opacity-75 font-normal">
                        {sortedResults.length}{' '}
                        {sortedResults.length === 1 ? 'toets' : 'toetsen'}
                      </p>
                    </button>

                    {selectedSubject !== 'Alle' && (
                      <button
                        type="button"
                        disabled={shareLoading}
                        onClick={() => {
                          setShareScope('subject');
                          void generateShareLink({
                            scope: 'subject',
                            withQuestions: includeQuestions,
                          });
                        }}
                        className={`px-3 py-2.5 rounded-xl border text-left text-xs transition-colors ${
                          shareScope === 'subject'
                            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-100 font-semibold'
                            : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <p className="truncate">Alleen {selectedSubject}</p>
                        <p className="text-[11px] opacity-75 font-normal">
                          {
                            sortedResults.filter(
                              (r) => (r.vak || 'Algemeen') === selectedSubject
                            ).length
                          }{' '}
                          toets(en)
                        </p>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                shareSingleResult && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {shareSingleResult.vak}
                      </p>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {shareSingleResult.titel}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
                      {shareSingleResult.score}/{shareSingleResult.maxScore} (
                      {shareSingleResult.percentage}%)
                    </span>
                  </div>
                )
              )}

              {/* Include questions toggle */}
              <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Vraagdetails meesturen in gedeelde weergave
                </span>
                <input
                  type="checkbox"
                  checked={includeQuestions}
                  disabled={shareLoading}
                  onChange={(e) => {
                    const nextVal = e.target.checked;
                    setIncludeQuestions(nextVal);
                    void generateShareLink({
                      scope: shareScope,
                      singleResult: shareSingleResult,
                      withQuestions: nextVal,
                    });
                  }}
                  className="w-4 h-4 rounded accent-indigo-600"
                />
              </label>

              {shareError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {shareError}
                </div>
              )}

              {/* Generated Link */}
              {shareLoading ? (
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 flex items-center justify-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span>Lees-alleen deellink aanmaken...</span>
                </div>
              ) : (
                activeShareUrl && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="studyflow-share-url-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Deellink (alleen-lezen)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="studyflow-share-url-input"
                          type="text"
                          readOnly
                          value={activeShareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200"
                        />
                        <button
                          type="button"
                          onClick={handleCopyShareUrl}
                          className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          {copiedLink ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Link gekopieerd!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Kopieer link</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <a
                        href={activeShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>Open in nieuw tabblad</span>
                      </a>

                      <button
                        type="button"
                        disabled={revokingShare}
                        onClick={handleRevokeShare}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <ShieldOff className="w-3.5 h-3.5" />
                        <span>{revokingShare ? 'Intrekken...' : 'Link intrekken'}</span>
                      </button>
                    </div>
                  </div>
                )
              )}

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <span>
                  Iedereen met deze link kan deze resultaten bekijken in lees-alleen modus zonder account, en kan niets wijzigen of verwijderen.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
