import {
  AnalyzedMaterial,
  MpChallengeItem,
  MpMyRoomSummary,
  MpRoomSnapshot,
  MpRoomStatus,
  MultiplayerGameId,
} from '../types';
import { apiGet, apiPost, getAuthToken } from './apiClient';
import {
  fsCreateRoom,
  fsEndRoom,
  fsGetMyRooms,
  fsGetRoomInfo,
  fsGetRoomState,
  fsJoinRoom,
  fsMarkOffline,
  fsPerformAction,
  fsSendHeartbeat,
  fsStartRoom,
  fsSubscribeRoom,
} from './mpFirestore';

export interface MpRoomInfoResult {
  roomCode: string;
  gameId?: string;
  title?: string;
  hostName?: string;
  status: MpRoomStatus | string;
  playerCount?: number;
  maxPlayers?: number;
  sourceTitles?: string[];
  fileTitles?: string[];
  error?: string;
}

type TransportMode = 'server' | 'firestore';

const STATIC_HOST_SUFFIXES = [
  '.github.io',
  '.pages.dev',
  '.netlify.app',
  '.vercel.app',
  '.web.app',
  '.firebaseapp.com',
];

function detectInitialBackendMode(): 'unknown' | TransportMode {
  if (typeof window === 'undefined') return 'unknown';
  const host = (window.location.hostname || '').toLowerCase();
  if (STATIC_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return 'firestore';
  }
  return 'unknown';
}

let backendMode: 'unknown' | TransportMode = detectInitialBackendMode();
const roomTransports = new Map<string, TransportMode>();

function setRoomTransport(roomCode: string, mode: TransportMode) {
  const clean = roomCode.replace(/\D/g, '').slice(0, 6);
  if (clean) roomTransports.set(clean, mode);
}

function getPreferredTransport(roomCode?: string): TransportMode | 'auto' {
  if (backendMode === 'firestore') return 'firestore';
  if (roomCode) {
    const clean = roomCode.replace(/\D/g, '').slice(0, 6);
    const known = roomTransports.get(clean);
    if (known) return known;
  }
  return backendMode === 'server' ? 'server' : 'auto';
}

function isStaticOrUnavailableError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('statische hosting') ||
    msg.includes('github pages') ||
    msg.includes('onverwachte serverreactie') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed')
  );
}

export async function mpCreateRoom(input: {
  hostName: string;
  hostAvatar?: string;
  gameId: MultiplayerGameId;
  title?: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  durationMinutes?: number;
  maxPlayers?: number;
  material: AnalyzedMaterial;
}): Promise<{ snapshot: MpRoomSnapshot; transport: TransportMode }> {
  if (backendMode === 'firestore') {
    const snapshot = await fsCreateRoom(input);
    setRoomTransport(snapshot.roomCode, 'firestore');
    return { snapshot, transport: 'firestore' };
  }

  try {
    const res = await apiPost<{ snapshot: MpRoomSnapshot }>('/api/mp/rooms', {
      gameId: input.gameId,
      title: input.title,
      difficulty: input.difficulty,
      durationMinutes: input.durationMinutes,
      maxPlayers: input.maxPlayers,
      material: input.material,
      hostAvatar: input.hostAvatar,
    });
    backendMode = 'server';
    setRoomTransport(res.snapshot.roomCode, 'server');
    return { snapshot: res.snapshot, transport: 'server' };
  } catch (err) {
    if (!isStaticOrUnavailableError(err)) {
      throw err;
    }
    backendMode = 'firestore';
    const snapshot = await fsCreateRoom(input);
    setRoomTransport(snapshot.roomCode, 'firestore');
    return { snapshot, transport: 'firestore' };
  }
}

export async function mpGetMyRooms(uid: string): Promise<MpMyRoomSummary[]> {
  if (backendMode === 'firestore') {
    const rooms = await fsGetMyRooms(uid);
    rooms.forEach((r) => setRoomTransport(r.roomCode, 'firestore'));
    return rooms;
  }

  let serverRooms: MpMyRoomSummary[] = [];
  try {
    const data = await apiGet<{ rooms: MpMyRoomSummary[] }>('/api/mp/my-rooms');
    backendMode = 'server';
    serverRooms = Array.isArray(data.rooms) ? data.rooms : [];
    serverRooms.forEach((r) => setRoomTransport(r.roomCode, 'server'));
  } catch (err) {
    if (isStaticOrUnavailableError(err)) {
      backendMode = 'firestore';
    }
  }

  let firestoreRooms: MpMyRoomSummary[] = [];
  try {
    firestoreRooms = await fsGetMyRooms(uid);
    firestoreRooms.forEach((r) => {
      if (!roomTransports.has(r.roomCode)) {
        setRoomTransport(r.roomCode, 'firestore');
      }
    });
  } catch {
    firestoreRooms = [];
  }

  const byCode = new Map<string, MpMyRoomSummary>();
  for (const r of firestoreRooms) byCode.set(r.roomCode, r);
  for (const r of serverRooms) byCode.set(r.roomCode, r);
  return Array.from(byCode.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export async function mpGetRoomInfo(roomCode: string): Promise<MpRoomInfoResult> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  const pref = getPreferredTransport(cleanCode);

  if (pref === 'firestore') {
    const info = await fsGetRoomInfo(cleanCode);
    if (!info.error) setRoomTransport(cleanCode, 'firestore');
    return info;
  }

  try {
    const infoRes = await fetch(`/api/mp/rooms/${cleanCode}/info`);
    const contentType = infoRes.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (infoRes.status === 404 || infoRes.status === 405) {
        backendMode = 'firestore';
        const fsInfo = await fsGetRoomInfo(cleanCode);
        if (!fsInfo.error) setRoomTransport(cleanCode, 'firestore');
        return fsInfo;
      }
      throw new Error(`Onverwachte serverreactie (status ${infoRes.status}).`);
    }

    const infoData = (await infoRes.json()) as MpRoomInfoResult;
    backendMode = 'server';

    if (infoRes.ok && !infoData.error) {
      setRoomTransport(cleanCode, 'server');
      return infoData;
    }

    if (infoRes.status === 410 || infoData.status === 'ended' || infoData.status === 'expired') {
      setRoomTransport(cleanCode, 'server');
      return infoData;
    }

    // Room wasn't on Express server; check Firestore too in case it was created from static hosting
    const fsInfo = await fsGetRoomInfo(cleanCode);
    if (!fsInfo.error || fsInfo.status === 'ended' || fsInfo.status === 'expired') {
      setRoomTransport(cleanCode, 'firestore');
      return fsInfo;
    }
    return infoData;
  } catch (err) {
    if (isStaticOrUnavailableError(err)) {
      backendMode = 'firestore';
    }
    const fsInfo = await fsGetRoomInfo(cleanCode);
    if (!fsInfo.error) setRoomTransport(cleanCode, 'firestore');
    return fsInfo;
  }
}

export async function mpGetRoomState(
  roomCode: string,
  uid?: string
): Promise<{
  snapshot: MpRoomSnapshot;
  challenges: MpChallengeItem[];
  answeredIds: string[];
}> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  const pref = getPreferredTransport(cleanCode);

  if (pref === 'firestore') {
    const state = await fsGetRoomState(cleanCode, uid);
    setRoomTransport(cleanCode, 'firestore');
    return state;
  }

  try {
    const state = await apiGet<{
      snapshot: MpRoomSnapshot;
      challenges: MpChallengeItem[];
      answeredIds: string[];
    }>(`/api/mp/rooms/${cleanCode}/state`);
    backendMode = 'server';
    setRoomTransport(cleanCode, 'server');
    return state;
  } catch (err) {
    if (isStaticOrUnavailableError(err)) {
      backendMode = 'firestore';
      const state = await fsGetRoomState(cleanCode, uid);
      setRoomTransport(cleanCode, 'firestore');
      return state;
    }
    // Check Firestore if server said not found
    const msg = (err instanceof Error ? err.message : '').toLowerCase();
    if (msg.includes('niet gevonden')) {
      const state = await fsGetRoomState(cleanCode, uid);
      setRoomTransport(cleanCode, 'firestore');
      return state;
    }
    throw err;
  }
}

export async function mpJoinRoom(
  roomCode: string,
  user: { nickname: string; avatar: string }
): Promise<{
  snapshot: MpRoomSnapshot;
  challenges: MpChallengeItem[];
  answeredIds: string[];
  transport: TransportMode;
}> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  const pref = getPreferredTransport(cleanCode);

  if (pref === 'firestore') {
    const res = await fsJoinRoom(cleanCode, user);
    setRoomTransport(cleanCode, 'firestore');
    return { ...res, transport: 'firestore' };
  }

  try {
    const res = await apiPost<{
      snapshot: MpRoomSnapshot;
      challenges: MpChallengeItem[];
      answeredIds: string[];
    }>(`/api/mp/rooms/${cleanCode}/join`, user);
    backendMode = 'server';
    setRoomTransport(cleanCode, 'server');
    return { ...res, transport: 'server' };
  } catch (err) {
    if (isStaticOrUnavailableError(err)) {
      backendMode = 'firestore';
      const fsRes = await fsJoinRoom(cleanCode, user);
      setRoomTransport(cleanCode, 'firestore');
      return { ...fsRes, transport: 'firestore' };
    }
    const msg = (err instanceof Error ? err.message : '').toLowerCase();
    if (msg.includes('niet gevonden')) {
      const fsRes = await fsJoinRoom(cleanCode, user);
      setRoomTransport(cleanCode, 'firestore');
      return { ...fsRes, transport: 'firestore' };
    }
    throw err;
  }
}

export async function mpStartRoom(roomCode: string): Promise<{ snapshot: MpRoomSnapshot }> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  if (getPreferredTransport(cleanCode) === 'firestore') {
    return { snapshot: await fsStartRoom(cleanCode) };
  }
  try {
    const res = await apiPost<{ snapshot: MpRoomSnapshot }>(`/api/mp/rooms/${cleanCode}/start`);
    setRoomTransport(cleanCode, 'server');
    return res;
  } catch (err) {
    if (!isStaticOrUnavailableError(err)) throw err;
    backendMode = 'firestore';
    setRoomTransport(cleanCode, 'firestore');
    return { snapshot: await fsStartRoom(cleanCode) };
  }
}

export async function mpEndRoom(roomCode: string): Promise<void> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  if (getPreferredTransport(cleanCode) === 'firestore') {
    await fsEndRoom(cleanCode);
    return;
  }
  try {
    await apiPost(`/api/mp/rooms/${cleanCode}/end`);
  } catch (err) {
    if (!isStaticOrUnavailableError(err)) throw err;
    backendMode = 'firestore';
    setRoomTransport(cleanCode, 'firestore');
    await fsEndRoom(cleanCode);
  }
}

export async function mpPerformAction(
  roomCode: string,
  body: { type: string; payload?: Record<string, unknown> }
): Promise<{
  snapshot: MpRoomSnapshot;
  result?: Record<string, unknown>;
}> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  if (getPreferredTransport(cleanCode) === 'firestore') {
    return fsPerformAction(cleanCode, body);
  }
  try {
    const res = await apiPost<{
      snapshot: MpRoomSnapshot;
      result?: Record<string, unknown>;
    }>(`/api/mp/rooms/${cleanCode}/action`, body);
    setRoomTransport(cleanCode, 'server');
    return res;
  } catch (err) {
    if (!isStaticOrUnavailableError(err)) throw err;
    backendMode = 'firestore';
    setRoomTransport(cleanCode, 'firestore');
    return fsPerformAction(cleanCode, body);
  }
}

export async function mpSendHeartbeat(
  roomCode: string,
  mode: 'lobby' | 'game'
): Promise<void> {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  if (getPreferredTransport(cleanCode) === 'firestore') {
    await fsSendHeartbeat(cleanCode, mode);
    return;
  }
  try {
    await apiPost(`/api/mp/rooms/${cleanCode}/heartbeat`, { mode });
  } catch (err) {
    if (isStaticOrUnavailableError(err)) {
      backendMode = 'firestore';
      setRoomTransport(cleanCode, 'firestore');
      await fsSendHeartbeat(cleanCode, mode);
    }
  }
}

export function mpSendLeaveBeacon(roomCode: string, token: string): void {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  if (getPreferredTransport(cleanCode) === 'firestore') {
    void fsMarkOffline(cleanCode);
    return;
  }
  if (!token) return;
  try {
    navigator.sendBeacon(
      `/api/mp/rooms/${cleanCode}/leave-beacon`,
      JSON.stringify({ token })
    );
  } catch {
    // ignore
  }
}

export function mpSubscribeRoom(
  roomCode: string,
  mode: 'lobby' | 'game',
  callbacks: {
    onSnapshot: (snapshot: MpRoomSnapshot) => void;
    onTerminated: (message: string) => void;
  }
): () => void {
  const cleanCode = roomCode.replace(/\D/g, '').slice(0, 6);
  const pref = getPreferredTransport(cleanCode);

  if (pref === 'firestore') {
    return fsSubscribeRoom(cleanCode, mode, callbacks);
  }

  let cancelled = false;
  let ws: WebSocket | null = null;
  let hbInterval: number | null = null;
  let fsFallbackUnsub: (() => void) | null = null;

  const connectWs = async () => {
    try {
      const token = await getAuthToken();
      if (cancelled || !token) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws?code=${cleanCode}&token=${encodeURIComponent(
        token
      )}&mode=${mode}`;
      ws = new WebSocket(wsUrl);

      let opened = false;
      ws.onopen = () => {
        opened = true;
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type: string;
            payload: unknown;
          };
          if (msg.type === 'room_snapshot') {
            callbacks.onSnapshot(msg.payload as MpRoomSnapshot);
          } else if (msg.type === 'room_terminated') {
            const p = msg.payload as { message?: string };
            callbacks.onTerminated(p.message || 'Deze spelkamer is beëindigd.');
          }
        } catch {
          // ignore malformed ws frame
        }
      };
      ws.onerror = () => {
        if (!opened && !cancelled && !fsFallbackUnsub && getPreferredTransport(cleanCode) === 'firestore') {
          fsFallbackUnsub = fsSubscribeRoom(cleanCode, mode, callbacks);
        }
      };

      hbInterval = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'heartbeat' }));
        } else if (mode === 'game') {
          void mpSendHeartbeat(cleanCode, 'game');
        }
      }, 4500);
    } catch {
      if (!cancelled && !fsFallbackUnsub) {
        fsFallbackUnsub = fsSubscribeRoom(cleanCode, mode, callbacks);
      }
    }
  };

  void connectWs();

  return () => {
    cancelled = true;
    if (hbInterval !== null) window.clearInterval(hbInterval);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    if (fsFallbackUnsub) {
      fsFallbackUnsub();
    }
  };
}
