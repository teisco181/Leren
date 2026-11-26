import { useCallback, useEffect, useState } from 'react';
import {
  GameSkin,
  GameSkinId,
  getGameSkin,
  loadStoredGameSkin,
  saveStoredGameSkin,
  SKIN_CHANGE_EVENT,
} from '../lib/gameSkins';

export function useGameSkin(): {
  skinId: GameSkinId;
  skin: GameSkin;
  setSkinId: (id: GameSkinId) => void;
} {
  const [skinId, setSkinState] = useState<GameSkinId>(() => loadStoredGameSkin());

  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<GameSkinId>;
      if (custom.detail) {
        setSkinState(custom.detail);
      }
    };
    window.addEventListener(SKIN_CHANGE_EVENT, handler);
    return () => window.removeEventListener(SKIN_CHANGE_EVENT, handler);
  }, []);

  const setSkinId = useCallback((id: GameSkinId) => {
    setSkinState(id);
    saveStoredGameSkin(id);
  }, []);

  return {
    skinId,
    skin: getGameSkin(skinId),
    setSkinId,
  };
}
