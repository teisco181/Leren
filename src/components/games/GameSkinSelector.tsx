import React from 'react';
import { Palette } from 'lucide-react';
import { GAME_SKINS, GameSkinId } from '../../lib/gameSkins';

interface GameSkinSelectorProps {
  skinId: GameSkinId;
  onChange: (id: GameSkinId) => void;
  compact?: boolean;
  onDark?: boolean;
}

export const GameSkinSelector: React.FC<GameSkinSelectorProps> = ({
  skinId,
  onChange,
  compact = false,
  onDark = false,
}) => {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!compact && (
        <span
          className={`text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            onDark ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          <span>Spelskin:</span>
        </span>
      )}

      <div
        className={`flex flex-wrap items-center gap-1.5 p-1 rounded-xl border ${
          onDark
            ? 'bg-black/25 border-white/15'
            : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
        role="radiogroup"
        aria-label="Kies een spelskin"
      >
        {GAME_SKINS.map((s) => {
          const active = s.id === skinId;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(s.id)}
              title={`${s.name} — ${s.subtitle}`}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                active
                  ? onDark
                    ? 'bg-white text-slate-900 shadow-sm scale-[1.02]'
                    : 'bg-white dark:bg-[#1e293b] text-slate-900 dark:text-white shadow-sm ring-1 ring-indigo-500/40 scale-[1.02]'
                  : onDark
                    ? 'text-slate-200 hover:bg-white/10'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25 shrink-0 flex overflow-hidden"
                aria-hidden="true"
              >
                <span className="w-1/2 h-full" style={{ backgroundColor: s.swatches[0] }} />
                <span className="w-1/2 h-full" style={{ backgroundColor: s.swatches[1] }} />
              </span>
              <span>{s.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
