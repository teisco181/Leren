import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import type { StudyFlowStofPayload } from '../types';
import {
  FORMULIERPRO_ORIGIN,
  FORMULIERPRO_URL,
  parseIncomingFormulierProMessage,
  sendStudyFlowStofToIframe,
} from '../lib/formulierPro';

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
  onClearPendingStof: () => void;
  onSaveResult: (result: IncomingTestResultData) => Promise<void> | void;
}

const IFRAME_LOAD_TIMEOUT_MS = 12000;

export const TestsView: React.FC<TestsViewProps> = ({
  pendingStof,
  onClearPendingStof,
  onSaveResult,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const pendingStofRef = useRef<PendingTestStof | null>(pendingStof);
  const onSaveResultRef = useRef(onSaveResult);
  const sentKeyRef = useRef<number | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [iframeReady, setIframeReady] = useState(false);
  const [stofSentForKey, setStofSentForKey] = useState<number | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);

  pendingStofRef.current = pendingStof;
  onSaveResultRef.current = onSaveResult;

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

  return (
    <div className="relative flex flex-col w-full h-[calc(100vh-3.5rem)] bg-white dark:bg-[#0B0F17]">
      {/* Optionele statusbalk wanneer een samenvatting/lesstof is meegegeven */}
      {pendingStof && (
        <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/50 border-b border-indigo-200 dark:border-indigo-900/70 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {stofSentForKey === pendingStof.key ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            )}
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              Stof: {pendingStof.vak} — {pendingStof.titel}
            </span>
            <span className="text-slate-600 dark:text-slate-300 hidden sm:inline">
              {stofSentForKey === pendingStof.key
                ? '· Doorgestuurd naar FormulierPro'
                : '· Wachten op FormulierPro...'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              sentKeyRef.current = null;
              setStofSentForKey(null);
              onClearPendingStof();
            }}
            className="p-1 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            aria-label="Gekoppelde stof wissen"
            title="Sluiten"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Iframe container */}
      <div className="relative flex-1 w-full min-h-0">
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
