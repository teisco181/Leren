import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calendar,
  ChevronDown,
  ChevronUp,
  Eye,
  Filter,
  Loader2,
  Lock,
  Search,
  TrendingUp,
} from 'lucide-react';
import type { SharedResultsBundle, ThemePreference } from '../types';
import { getSharedResultsBundle } from '../lib/studyStore';
import { ThemeSelector } from './ThemeSelector';

interface SharedResultsViewProps {
  shareId: string;
  themePreference: ThemePreference;
  onChangeTheme: (t: ThemePreference) => void;
  onExit: () => void;
}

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

export const SharedResultsView: React.FC<SharedResultsViewProps> = ({
  shareId,
  themePreference,
  onChangeTheme,
  onExit,
}) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bundle, setBundle] = useState<SharedResultsBundle | null>(null);

  const [selectedSubject, setSelectedSubject] = useState<string>('Alle');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setBundle(null);

    getSharedResultsBundle(shareId)
      .then((data) => {
        if (cancelled) return;
        if (!data) {
          setErrorMsg(
            'Deze gedeelde resultatenlink bestaat niet meer, is ongeldig of is ingetrokken door de eigenaar.'
          );
        } else {
          setBundle(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Kon de gedeelde toetsresultaten niet ophalen. Probeer het opnieuw.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const sortedResults = useMemo(() => {
    const raw = Array.isArray(bundle?.results) ? bundle.results : [];
    return [...raw].sort((a, b) => {
      const diffMs = (b.createdAtMs || 0) - (a.createdAtMs || 0);
      if (diffMs !== 0) return diffMs;
      const aDate = Date.parse(a.datum || '') || 0;
      const bDate = Date.parse(b.datum || '') || 0;
      return bDate - aDate;
    });
  }, [bundle]);

  const subjects = useMemo(() => {
    const set = new Set<string>();
    sortedResults.forEach((r) => set.add(r.vak || 'Algemeen'));
    return ['Alle', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'nl'))];
  }, [sortedResults]);

  const subjectAverages = useMemo(() => {
    const map = new Map<
      string,
      { vak: string; count: number; totalPct: number }
    >();
    for (const r of sortedResults) {
      const vak = r.vak || 'Algemeen';
      const current = map.get(vak) || { vak, count: 0, totalPct: 0 };
      current.count += 1;
      current.totalPct += r.percentage;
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

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#0B0F17]/85 backdrop-blur-sm flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
            SF
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-bold text-sm sm:text-base truncate">StudyFlow</span>
            <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
            <span className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 truncate hidden sm:inline">
              Gedeelde resultaten
            </span>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 shrink-0">
            <Eye className="w-3 h-3" />
            <span>Alleen-lezen</span>
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <ThemeSelector
            value={themePreference}
            onChange={onChangeTheme}
            compact
          />
          <button
            type="button"
            onClick={onExit}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Naar StudyFlow</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-8 space-y-6">
        {loading ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-indigo-600 dark:text-indigo-400 animate-spin" />
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Gedeelde toetsresultaten laden...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Een moment geduld.
            </p>
          </div>
        ) : errorMsg || !bundle ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-10 text-center space-y-4 max-w-lg mx-auto mt-8">
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Resultaten niet beschikbaar
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {errorMsg}
              </p>
            </div>
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Terug naar StudyFlow</span>
            </button>
          </div>
        ) : (
          <>
            {/* Shared Header Card */}
            <section className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-indigo-600 dark:text-indigo-400 font-semibold">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Gedeeld lees-alleen overzicht</span>
                  {bundle.subjectFilter && bundle.subjectFilter !== 'Alle' && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span>Vak: {bundle.subjectFilter}</span>
                    </>
                  )}
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                  {bundle.title}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  Gedeeld door <strong className="text-slate-900 dark:text-slate-200">{bundle.sharedByName}</strong> ·{' '}
                  {formatDutchDate('', bundle.createdAtMs)}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-4 py-3 text-left sm:text-right shrink-0">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Gemiddelde ({sortedResults.length}{' '}
                  {sortedResults.length === 1 ? 'toets' : 'toetsen'})
                </p>
                <p className="text-xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {overallAverage}%
                </p>
              </div>
            </section>

            {sortedResults.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
                <Award className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Geen resultaten in deze deellink
                </p>
              </div>
            ) : (
              <>
                {/* Gemiddelde per vak */}
                {subjectAverages.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>Gemiddelde per vak</span>
                      </h2>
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
                )}

                {/* Vakfilters & zoeken (alleen zichtbaar als er meerdere resultaten/vakken zijn) */}
                {(subjects.length > 2 || sortedResults.length > 1) && (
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
                )}

                {/* Results List (Read-Only) */}
                {filteredResults.length === 0 ? (
                  <div className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Geen resultaten gevonden voor dit filter.
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                    {filteredResults.map((res) => {
                      const colors = scoreColorClasses(res.percentage);
                      const hasQuestions = Array.isArray(res.vragen) && res.vragen.length > 0;
                      const isExpanded = expandedId === res.id || filteredResults.length === 1;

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

                              {hasQuestions && filteredResults.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedId(expandedId === res.id ? null : res.id)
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
          </>
        )}
      </main>
    </div>
  );
};
