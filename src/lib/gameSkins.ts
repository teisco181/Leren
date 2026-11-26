export type GameSkinId =
  | 'classic'
  | 'arena'
  | 'kingdom'
  | 'forest'
  | 'cosmos'
  | 'arcade';

export interface GameSkin {
  id: GameSkinId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
  isDarkArena: boolean;
  frameClass: string;
  backdropClass: string;
  surfaceClass: string;
  subCardClass: string;
  titleTextClass: string;
  mutedTextClass: string;
  optionClass: string;
  primaryBtnClass: string;
  hudClass: string;
  accentHex: string;
}

export const GAME_SKINS: GameSkin[] = [
  {
    id: 'classic',
    name: 'StudyFlow',
    subtitle: 'Helder & strak',
    swatches: ['#4f46e5', '#f8fafc', '#1e293b'],
    isDarkArena: false,
    frameClass:
      'bg-gradient-to-br from-white via-slate-50 to-indigo-50/50 dark:from-[#111827] dark:via-[#111827] dark:to-indigo-950/30 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100',
    backdropClass: 'game-bg-dots-light dark:game-bg-dots-dark',
    surfaceClass:
      'bg-white/95 dark:bg-[#0f172a]/90 border border-slate-200/90 dark:border-slate-800 text-slate-900 dark:text-slate-100',
    subCardClass:
      'bg-slate-50/90 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100',
    titleTextClass: 'text-slate-900 dark:text-slate-50',
    mutedTextClass: 'text-slate-600 dark:text-slate-400',
    optionClass:
      'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-indigo-500 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/40 text-slate-900 dark:text-slate-100',
    primaryBtnClass:
      'bg-indigo-600 hover:bg-indigo-700 text-white shadow-[0_3px_0_0_#3730a3] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800',
    accentHex: '#4f46e5',
  },
  {
    id: 'arena',
    name: 'E-Sports Arena',
    subtitle: 'Donker & scherp',
    swatches: ['#06b6d4', '#0b1020', '#1e293b'],
    isDarkArena: true,
    frameClass:
      'bg-gradient-to-br from-[#080d1a] via-[#0d162b] to-[#0a1f36] border-cyan-500/35 text-slate-50 shadow-lg',
    backdropClass: 'game-bg-grid-arena',
    surfaceClass:
      'bg-[#111b33]/92 border border-cyan-500/25 text-slate-50',
    subCardClass:
      'bg-[#0b1326]/90 border border-slate-700/80 text-slate-100',
    titleTextClass: 'text-white',
    mutedTextClass: 'text-cyan-100/75',
    optionClass:
      'bg-[#13203d] border-cyan-500/30 hover:border-cyan-400 hover:bg-cyan-950/60 text-slate-50',
    primaryBtnClass:
      'bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold shadow-[0_3px_0_0_#0e7490] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-[#0b1326]/90 border border-cyan-500/30 text-slate-50',
    accentHex: '#06b6d4',
  },
  {
    id: 'forest',
    name: 'Smaragd Tafel',
    subtitle: 'Luxe speeltafel',
    swatches: ['#10b981', '#0f4c36', '#fef3c7'],
    isDarkArena: true,
    frameClass:
      'bg-gradient-to-br from-[#0b3b29] via-[#0f5138] to-[#082e20] border-emerald-400/35 text-emerald-50 shadow-lg',
    backdropClass: 'game-bg-felt',
    surfaceClass:
      'bg-[#0a3525]/92 border border-emerald-400/25 text-emerald-50',
    subCardClass:
      'bg-[#07291c]/90 border border-emerald-500/25 text-emerald-50',
    titleTextClass: 'text-emerald-50',
    mutedTextClass: 'text-emerald-100/80',
    optionClass:
      'bg-[#104632] border-emerald-400/30 hover:border-amber-300 hover:bg-[#14573e] text-white',
    primaryBtnClass:
      'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold shadow-[0_3px_0_0_#047857] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-[#07291c]/90 border border-emerald-400/30 text-emerald-50',
    accentHex: '#10b981',
  },
  {
    id: 'cosmos',
    name: 'Kosmos Missie',
    subtitle: 'Sterrenhemel',
    swatches: ['#8b5cf6', '#0f0a24', '#38bdf8'],
    isDarkArena: true,
    frameClass:
      'bg-gradient-to-br from-[#0b071e] via-[#17113b] to-[#0f172a] border-violet-400/35 text-slate-50 shadow-lg',
    backdropClass: 'game-bg-stars',
    surfaceClass:
      'bg-[#140f33]/92 border border-violet-400/25 text-slate-50',
    subCardClass:
      'bg-[#0e0a26]/90 border border-violet-500/25 text-slate-100',
    titleTextClass: 'text-white',
    mutedTextClass: 'text-violet-200/80',
    optionClass:
      'bg-[#1c1545] border-violet-400/30 hover:border-sky-400 hover:bg-violet-900/60 text-slate-50',
    primaryBtnClass:
      'bg-violet-500 hover:bg-violet-400 text-white font-bold shadow-[0_3px_0_0_#5b21b6] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-[#0e0a26]/90 border border-violet-400/30 text-slate-50',
    accentHex: '#8b5cf6',
  },
  {
    id: 'kingdom',
    name: 'Koninklijk Goud',
    subtitle: 'Perkament & brons',
    swatches: ['#d97706', '#291d14', '#fef3c7'],
    isDarkArena: true,
    frameClass:
      'bg-gradient-to-br from-[#231810] via-[#312116] to-[#1d140e] border-amber-500/40 text-amber-50 shadow-lg',
    backdropClass: 'game-bg-royal',
    surfaceClass:
      'bg-[#2b1d14]/92 border border-amber-500/30 text-amber-50',
    subCardClass:
      'bg-[#1f150e]/90 border border-amber-600/25 text-amber-50',
    titleTextClass: 'text-amber-50',
    mutedTextClass: 'text-amber-200/80',
    optionClass:
      'bg-[#38261a] border-amber-500/30 hover:border-amber-300 hover:bg-[#473021] text-amber-50',
    primaryBtnClass:
      'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-[0_3px_0_0_#b45309] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-[#1f150e]/90 border border-amber-500/30 text-amber-50',
    accentHex: '#f59e0b',
  },
  {
    id: 'arcade',
    name: 'Arcade Kabinet',
    subtitle: 'Kleurrijk & speels',
    swatches: ['#f43f5e', '#1a1025', '#fb923c'],
    isDarkArena: true,
    frameClass:
      'bg-gradient-to-br from-[#1b0f26] via-[#281336] to-[#2c1222] border-rose-500/40 text-white shadow-lg',
    backdropClass: 'game-bg-arcade',
    surfaceClass:
      'bg-[#231331]/92 border border-rose-400/25 text-white',
    subCardClass:
      'bg-[#190d24]/90 border border-rose-500/25 text-rose-50',
    titleTextClass: 'text-white',
    mutedTextClass: 'text-rose-100/80',
    optionClass:
      'bg-[#301942] border-rose-400/30 hover:border-orange-300 hover:bg-[#3f2054] text-white',
    primaryBtnClass:
      'bg-rose-500 hover:bg-rose-400 text-white font-bold shadow-[0_3px_0_0_#be123c] active:translate-y-0.5 active:shadow-none',
    hudClass:
      'bg-[#190d24]/90 border border-rose-400/30 text-white',
    accentHex: '#f43f5e',
  },
];

export const SKIN_STORAGE_KEY = 'studyflow_game_skin_v1';
export const SKIN_CHANGE_EVENT = 'studyflow:gameskin';

export function getGameSkin(id?: string | null): GameSkin {
  return GAME_SKINS.find((s) => s.id === id) || GAME_SKINS[0];
}

export function loadStoredGameSkin(): GameSkinId {
  try {
    const val = window.localStorage.getItem(SKIN_STORAGE_KEY);
    if (GAME_SKINS.some((s) => s.id === val)) {
      return val as GameSkinId;
    }
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

export function saveStoredGameSkin(id: GameSkinId): void {
  try {
    window.localStorage.setItem(SKIN_STORAGE_KEY, id);
    window.dispatchEvent(new CustomEvent<GameSkinId>(SKIN_CHANGE_EVENT, { detail: id }));
  } catch {
    // ignore storage errors
  }
}
