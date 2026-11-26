import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AnalyzedMaterial,
  AnalyzedTopic,
  MpChallengeItem,
  MpFeedEntry,
  MpMyRoomSummary,
  MpPlayerPublic,
  MpRoomSnapshot,
  MpRoomStatus,
  MpTradeOffer,
  MpWorkshopEntry,
  MultiplayerGameId,
} from '../types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInGuestAnonymously,
} from './firebase';
import {
  applyCorrectChallengeReward,
  buildChallengesFromMaterial,
  computePlayerProgressAndGrade,
  createInitialWorldData,
  MP_GAME_SPECS,
  normalizeChallengesToThreeLanes,
  seededShuffle,
  StoredMpChallenge,
} from './mpEngine';

const HEARTBEAT_OFFLINE_MS = 22 * 1000;
const FIVE_MINUTES_MS = 5 * 60 * 1000;

interface FirestoreMpRoomDoc {
  roomCode: string;
  gameId: MultiplayerGameId;
  title: string;
  hostId: string;
  hostName: string;
  status: MpRoomStatus;
  difficulty: 'easy' | 'normal' | 'hard';
  durationMinutes: number;
  maxPlayers: number;
  memberIds: string[];
  createdAtMs: number;
  startedAtMs: number;
  waitingSinceMs: number;
  waitingExpiresAtMs: number;
  endedAtMs: number;
  sourceSummary: {
    title: string;
    subject: string;
    fileTitles: string[];
    topics: AnalyzedTopic[];
    conceptCount: number;
    questionCount: number;
  };
  challenges: StoredMpChallenge[];
}

interface FirestoreMpPlayerDoc {
  uid: string;
  nickname: string;
  avatar: string;
  role: 'host' | 'player';
  online: boolean;
  lastSeenAtMs: number;
  hasOpenedGameTab: boolean;
  score: number;
  correct: number;
  wrong: number;
  streak: number;
  progressPct: number;
  completed: boolean;
  grade: number;
  taskOrder: number[];
  answeredIds: string[];
  claimedTradeIds: string[];
  worldData: Record<string, unknown>;
}

interface FirestoreMpFeedDoc {
  id: string;
  uid: string;
  nickname: string;
  avatar: string;
  text: string;
  kind: 'progress' | 'clue' | 'trade' | 'gallery' | 'rating' | 'system';
  createdAtMs: number;
}

interface FirestoreMpTradeDoc {
  id: string;
  fromUid: string;
  fromName: string;
  toUid: string;
  offerResource: 'gold' | 'food' | 'knowledge';
  offerAmount: number;
  requestResource: 'gold' | 'food' | 'knowledge';
  requestAmount: number;
  acceptedBy: string;
  acceptedByUid: string;
  createdAtMs: number;
}

interface FirestoreMpWorkshopDoc {
  uid: string;
  nickname: string;
  avatar: string;
  machineName: string;
  blueprint: Array<string | null>;
  efficiencyScore: number;
  testPassed: boolean;
  likes: string[];
  updatedAtMs: number;
}

interface FirestoreMpCityRatingDoc {
  targetUid: string;
  raterUid: string;
  stars: number;
}

function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'id';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}-${Date.now()}-${rand}`.slice(0, 120);
}

function sanitizeRoomCode(code: string): string {
  return String(code || '').replace(/\D/g, '').slice(0, 6);
}

function sanitizeSourceSummary(material: AnalyzedMaterial) {
  const fileTitles = (material.fileStatuses || [])
    .filter((f) => f.readable)
    .map((f) => String(f.title || '').slice(0, 140))
    .filter(Boolean)
    .slice(0, 30);

  const topics: AnalyzedTopic[] = (material.topics || []).slice(0, 30).map((t) => ({
    name: String(t.name || '').slice(0, 120),
    sourceTitle: String(t.sourceTitle || material.title || '').slice(0, 140),
    sourceSection: String(t.sourceSection || '').slice(0, 140),
    factCount: Math.max(0, Number(t.factCount) || 0),
  }));

  return {
    title: String(material.title || 'Leerstof').slice(0, 160),
    subject: String(material.subject || 'Algemeen').slice(0, 80),
    fileTitles,
    topics,
    conceptCount: Math.max(0, (material.concepts || []).length),
    questionCount: Math.max(0, (material.questions || []).length),
  };
}

function toPublicSnapshot(
  room: FirestoreMpRoomDoc,
  playerDocs: FirestoreMpPlayerDoc[],
  feedDocs: FirestoreMpFeedDoc[],
  tradeDocs: FirestoreMpTradeDoc[],
  workshopDocs: FirestoreMpWorkshopDoc[],
  ratingDocs: FirestoreMpCityRatingDoc[]
): MpRoomSnapshot {
  const now = Date.now();
  const players: MpPlayerPublic[] = playerDocs
    .map((p) => ({
      uid: p.uid,
      nickname: p.nickname,
      avatar: p.avatar,
      role: p.role,
      online: Boolean(p.online) && now - (p.lastSeenAtMs || 0) <= HEARTBEAT_OFFLINE_MS,
      lastSeenAt: p.lastSeenAtMs || 0,
      score: p.score || 0,
      correct: p.correct || 0,
      wrong: p.wrong || 0,
      streak: p.streak || 0,
      progressPct: p.progressPct || 0,
      completed: Boolean(p.completed),
      grade: p.grade || 1,
      worldData: p.worldData || {},
    }))
    .sort((a, b) => b.score - a.score);

  const feed: MpFeedEntry[] = [...feedDocs]
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 40)
    .map((f) => ({
      id: f.id,
      uid: f.uid,
      nickname: f.nickname,
      avatar: f.avatar,
      text: f.text,
      kind: f.kind,
      createdAt: f.createdAtMs || 0,
    }));

  const trades: MpTradeOffer[] = [...tradeDocs]
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    .slice(0, 15)
    .map((t) => ({
      id: t.id,
      fromUid: t.fromUid,
      fromName: t.fromName,
      toUid: t.toUid || '',
      offerResource: t.offerResource,
      offerAmount: t.offerAmount,
      requestResource: t.requestResource,
      requestAmount: t.requestAmount,
      acceptedBy: t.acceptedBy || undefined,
      createdAt: t.createdAtMs || 0,
    }));

  const workshopGallery: MpWorkshopEntry[] = [...workshopDocs]
    .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
    .slice(0, 12)
    .map((w) => ({
      uid: w.uid,
      nickname: w.nickname,
      avatar: w.avatar,
      machineName: w.machineName,
      blueprint: Array.isArray(w.blueprint) ? w.blueprint : Array(12).fill(null),
      efficiencyScore: w.efficiencyScore || 0,
      testPassed: Boolean(w.testPassed),
      likes: Array.isArray(w.likes) ? w.likes : [],
      updatedAt: w.updatedAtMs || 0,
    }));

  const cityRatings: Record<string, Record<string, number>> = {};
  for (const r of ratingDocs) {
    if (!cityRatings[r.targetUid]) cityRatings[r.targetUid] = {};
    cityRatings[r.targetUid][r.raterUid] = r.stars;
  }

  return {
    roomCode: room.roomCode,
    gameId: room.gameId,
    title: room.title,
    hostId: room.hostId,
    hostName: room.hostName,
    status: room.status,
    difficulty: room.difficulty,
    durationMinutes: room.durationMinutes,
    maxPlayers: room.maxPlayers,
    createdAt: room.createdAtMs || 0,
    startedAt: room.startedAtMs > 0 ? room.startedAtMs : null,
    waitingSince: room.waitingSinceMs > 0 ? room.waitingSinceMs : null,
    waitingExpiresAt: room.waitingExpiresAtMs > 0 ? room.waitingExpiresAtMs : null,
    endedAt: room.endedAtMs > 0 ? room.endedAtMs : null,
    sourceSummary: room.sourceSummary,
    players,
    feed,
    trades,
    workshopGallery,
    cityRatings,
  };
}

function buildOrderedPublicChallenges(
  room: FirestoreMpRoomDoc,
  player: FirestoreMpPlayerDoc
): MpChallengeItem[] {
  const order = Array.isArray(player.taskOrder) && player.taskOrder.length > 0
    ? player.taskOrder
    : room.challenges.map((_, idx) => idx);

  return order
    .map((idx) => room.challenges[idx])
    .filter(Boolean)
    .map(({ id, kind, prompt, options, hint, sourceTitle, sourceSection }) => ({
      id,
      kind,
      prompt,
      options,
      ...(hint ? { hint } : {}),
      sourceTitle,
      sourceSection,
    }));
}

async function ensureSignedInUser(allowAnonymous: boolean) {
  await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  if (!allowAnonymous) {
    throw new Error('Je moet ingelogd zijn om een multiplayerkamer aan te maken.');
  }
  return signInGuestAnonymously();
}

async function loadRoomBundle(roomCode: string) {
  const roomPath = `mpRooms/${roomCode}`;
  try {
    const [roomSnap, playersSnap, feedSnap, tradesSnap, workshopSnap, ratingsSnap] =
      await Promise.all([
        getDoc(doc(db, 'mpRooms', roomCode)),
        getDocs(collection(db, 'mpRooms', roomCode, 'players')),
        getDocs(collection(db, 'mpRooms', roomCode, 'feed')),
        getDocs(collection(db, 'mpRooms', roomCode, 'trades')),
        getDocs(collection(db, 'mpRooms', roomCode, 'workshop')),
        getDocs(collection(db, 'mpRooms', roomCode, 'cityRatings')),
      ]);

    if (!roomSnap.exists()) {
      return null;
    }

    const room = roomSnap.data() as FirestoreMpRoomDoc;
    const players = playersSnap.docs.map((d) => d.data() as FirestoreMpPlayerDoc);
    const feed = feedSnap.docs.map((d) => d.data() as FirestoreMpFeedDoc);
    const trades = tradesSnap.docs.map((d) => d.data() as FirestoreMpTradeDoc);
    const workshop = workshopSnap.docs.map((d) => d.data() as FirestoreMpWorkshopDoc);
    const ratings = ratingsSnap.docs.map((d) => d.data() as FirestoreMpCityRatingDoc);

    return { room, players, feed, trades, workshop, ratings };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }
}

async function addFeedEntry(
  roomCode: string,
  entry: Omit<FirestoreMpFeedDoc, 'id' | 'createdAtMs'>
) {
  const entryId = makeSafeId(entry.kind);
  const path = `mpRooms/${roomCode}/feed/${entryId}`;
  try {
    await setDoc(doc(db, 'mpRooms', roomCode, 'feed', entryId), {
      id: entryId,
      uid: entry.uid,
      nickname: entry.nickname.slice(0, 24),
      avatar: entry.avatar.slice(0, 20),
      text: entry.text.slice(0, 280),
      kind: entry.kind,
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function generateAvailableRoomCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    try {
      const snap = await getDoc(doc(db, 'mpRooms', code));
      if (!snap.exists()) return code;
    } catch {
      // On collision or permission quirk try next random code
    }
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function fsCreateRoom(input: {
  hostName: string;
  hostAvatar?: string;
  gameId: MultiplayerGameId;
  title?: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  durationMinutes?: number;
  maxPlayers?: number;
  material: AnalyzedMaterial;
}): Promise<MpRoomSnapshot> {
  const user = await ensureSignedInUser(false);
  if (user.isAnonymous) {
    throw new Error('Log in met je StudyFlow-account om een multiplayerkamer aan te maken.');
  }

  const spec = MP_GAME_SPECS[input.gameId];
  if (!spec) {
    throw new Error('Onbekend multiplayerspel gekozen.');
  }

  const rawChallenges = buildChallengesFromMaterial(input.material);
  const challenges =
    input.gameId === 'learn-runners'
      ? normalizeChallengesToThreeLanes(rawChallenges, input.material, user.uid)
      : rawChallenges;

  if (
    (input.material.concepts?.length || 0) < spec.minConcepts &&
    challenges.length < (input.gameId === 'learn-runners' ? 2 : 4)
  ) {
    throw new Error(
      `Onvoldoende bruikbare leerstof voor ${spec.title}. Selecteer leerstof met minimaal 3 verschillende antwoorden of begrippen.`
    );
  }

  const roomCode = await generateAvailableRoomCode();
  const now = Date.now();
  const clampedMax = Math.max(
    spec.minPlayers,
    Math.min(spec.maxPlayers, Number(input.maxPlayers) || spec.maxPlayers)
  );
  const clampedDuration = Math.max(5, Math.min(60, Number(input.durationMinutes) || 20));
  const difficulty: 'easy' | 'normal' | 'hard' =
    input.difficulty === 'easy' || input.difficulty === 'hard'
      ? input.difficulty
      : 'normal';

  const hostNickname = (input.hostName || user.displayName || 'Spelleider').trim().slice(0, 24) || 'Spelleider';
  const hostAvatar = (input.hostAvatar || '👑').slice(0, 20);
  const sourceSummary = sanitizeSourceSummary(input.material);

  const roomDoc: FirestoreMpRoomDoc = {
    roomCode,
    gameId: input.gameId,
    title: (input.title || `${spec.title} · ${sourceSummary.title}`).trim().slice(0, 160),
    hostId: user.uid,
    hostName: hostNickname,
    status: 'lobby',
    difficulty,
    durationMinutes: clampedDuration,
    maxPlayers: clampedMax,
    memberIds: [user.uid],
    createdAtMs: now,
    startedAtMs: 0,
    waitingSinceMs: 0,
    waitingExpiresAtMs: 0,
    endedAtMs: 0,
    sourceSummary,
    challenges,
  };

  const roomPath = `mpRooms/${roomCode}`;
  try {
    await setDoc(doc(db, 'mpRooms', roomCode), {
      ...roomDoc,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, roomPath);
  }

  const taskOrder = seededShuffle(
    challenges.map((_, idx) => idx),
    `${roomCode}-${user.uid}`
  );

  const hostPlayer: FirestoreMpPlayerDoc = {
    uid: user.uid,
    nickname: hostNickname,
    avatar: hostAvatar,
    role: 'host',
    online: true,
    lastSeenAtMs: now,
    hasOpenedGameTab: false,
    score: 0,
    correct: 0,
    wrong: 0,
    streak: 0,
    progressPct: 0,
    completed: false,
    grade: 1,
    taskOrder,
    answeredIds: [],
    claimedTradeIds: [],
    worldData: createInitialWorldData(input.gameId),
  };

  const playerPath = `mpRooms/${roomCode}/players/${user.uid}`;
  try {
    await setDoc(doc(db, 'mpRooms', roomCode, 'players', user.uid), {
      ...hostPlayer,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, playerPath);
  }

  const initFeedText = `${hostNickname} heeft spelkamer ${roomCode} geopend op basis van ${Math.max(1, sourceSummary.fileTitles.length)} geselecteerde bron(nen).`;
  const initFeedId = makeSafeId('sys');
  const feedDoc: FirestoreMpFeedDoc = {
    id: initFeedId,
    uid: user.uid,
    nickname: hostNickname,
    avatar: '🎮',
    text: initFeedText.slice(0, 280),
    kind: 'system',
    createdAtMs: now,
  };

  try {
    await setDoc(doc(db, 'mpRooms', roomCode, 'feed', initFeedId), {
      ...feedDoc,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if feed insert fails
  }

  return toPublicSnapshot(roomDoc, [hostPlayer], [feedDoc], [], [], []);
}

export async function fsGetMyRooms(uid: string): Promise<MpMyRoomSummary[]> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || user.isAnonymous || user.uid !== uid) {
    return [];
  }

  const q = query(collection(db, 'mpRooms'), where('memberIds', 'array-contains', uid));
  let snap;
  try {
    snap = await getDocs(q);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'mpRooms');
  }

  const now = Date.now();
  const activeDocs = snap.docs
    .map((d) => d.data() as FirestoreMpRoomDoc)
    .filter((r) => r.status !== 'ended' && r.status !== 'expired');

  const summaries: MpMyRoomSummary[] = await Promise.all(
    activeDocs.map(async (room) => {
      let players: FirestoreMpPlayerDoc[] = [];
      try {
        const pSnap = await getDocs(collection(db, 'mpRooms', room.roomCode, 'players'));
        players = pSnap.docs.map((p) => p.data() as FirestoreMpPlayerDoc);
      } catch {
        players = [];
      }
      const me = players.find((p) => p.uid === uid);
      const onlineCount = players.filter(
        (p) => p.online && now - (p.lastSeenAtMs || 0) <= HEARTBEAT_OFFLINE_MS
      ).length;

      return {
        roomCode: room.roomCode,
        gameId: room.gameId,
        title: room.title,
        hostId: room.hostId,
        hostName: room.hostName,
        isHost: room.hostId === uid,
        status: room.status,
        playerCount: players.length || room.memberIds?.length || 1,
        onlineCount,
        maxPlayers: room.maxPlayers,
        waitingExpiresAt: room.waitingExpiresAtMs > 0 ? room.waitingExpiresAtMs : null,
        myScore: me?.score || 0,
        myProgressPct: me?.progressPct || 0,
        myCompleted: Boolean(me?.completed),
        fileTitles: room.sourceSummary?.fileTitles || [],
        createdAt: room.createdAtMs || 0,
      };
    })
  );

  return summaries.sort((a, b) => b.createdAt - a.createdAt);
}

export async function fsGetRoomInfo(roomCode: string): Promise<{
  roomCode: string;
  gameId?: MultiplayerGameId;
  title?: string;
  hostName?: string;
  status: MpRoomStatus;
  playerCount?: number;
  maxPlayers?: number;
  sourceTitles?: string[];
  error?: string;
}> {
  const cleanCode = sanitizeRoomCode(roomCode);
  if (cleanCode.length !== 6) {
    return {
      roomCode: cleanCode,
      status: 'expired',
      error: 'Ongeldige 6-cijferige spelcode.',
    };
  }

  await ensureSignedInUser(true);
  const path = `mpRooms/${cleanCode}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'mpRooms', cleanCode));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    return {
      roomCode: cleanCode,
      status: 'expired',
      error: `Geen actieve spelkamer gevonden met code ${cleanCode}.`,
    };
  }

  const room = snap.data() as FirestoreMpRoomDoc;
  if (room.status === 'ended') {
    return {
      roomCode: cleanCode,
      status: 'ended',
      error: 'Dit spel is beëindigd door de spelleider. De spelcode is niet meer geldig.',
    };
  }
  if (room.status === 'expired') {
    return {
      roomCode: cleanCode,
      status: 'expired',
      error: 'Deze spelkamer is verlopen omdat alle spelers langer dan 5 minuten afwezig waren.',
    };
  }

  return {
    roomCode: room.roomCode,
    gameId: room.gameId,
    title: room.title,
    hostName: room.hostName,
    status: room.status,
    playerCount: Array.isArray(room.memberIds) ? room.memberIds.length : 1,
    maxPlayers: room.maxPlayers,
    sourceTitles: room.sourceSummary?.fileTitles || [],
  };
}

export async function fsJoinRoom(
  roomCode: string,
  userInput: { nickname: string; avatar: string }
): Promise<{
  snapshot: MpRoomSnapshot;
  challenges: MpChallengeItem[];
  answeredIds: string[];
}> {
  const cleanCode = sanitizeRoomCode(roomCode);
  if (cleanCode.length !== 6) {
    throw new Error('Vul een geldige 6-cijferige spelcode in.');
  }

  const user = await ensureSignedInUser(true);
  const roomRef = doc(db, 'mpRooms', cleanCode);
  const roomPath = `mpRooms/${cleanCode}`;
  let roomSnap;
  try {
    roomSnap = await getDoc(roomRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }

  if (!roomSnap.exists()) {
    throw new Error(`Geen spelkamer gevonden met code ${cleanCode}.`);
  }

  const room = roomSnap.data() as FirestoreMpRoomDoc;
  if (room.status === 'ended') {
    throw new Error('Dit spel is beëindigd door de spelleider. De spelcode is niet meer geldig.');
  }
  if (room.status === 'expired') {
    throw new Error('Deze spelkamer is verlopen omdat iedereen langer dan 5 minuten afwezig was.');
  }

  const playerRef = doc(db, 'mpRooms', cleanCode, 'players', user.uid);
  const playerPath = `mpRooms/${cleanCode}/players/${user.uid}`;
  let existingPlayerSnap;
  try {
    existingPlayerSnap = await getDoc(playerRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, playerPath);
  }

  const now = Date.now();
  const nickname = (userInput.nickname || user.displayName || 'Speler').trim().slice(0, 24) || 'Speler';
  const avatar = (userInput.avatar || '🦊').slice(0, 20);

  if (existingPlayerSnap.exists()) {
    try {
      await updateDoc(playerRef, {
        online: true,
        lastSeenAtMs: now,
        nickname,
        avatar,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, playerPath);
    }

    if (room.status === 'waiting') {
      try {
        await updateDoc(roomRef, {
          status: 'active',
          waitingSinceMs: 0,
          waitingExpiresAtMs: 0,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, roomPath);
      }
    }
  } else {
    const memberIds = Array.isArray(room.memberIds) ? room.memberIds : [];
    if (memberIds.length >= room.maxPlayers && !memberIds.includes(user.uid)) {
      throw new Error(
        `Deze spelkamer zit vol (maximaal ${room.maxPlayers} spelers voor dit spel).`
      );
    }

    try {
      await updateDoc(roomRef, {
        memberIds: arrayUnion(user.uid),
        ...(room.status === 'waiting'
          ? { status: 'active', waitingSinceMs: 0, waitingExpiresAtMs: 0 }
          : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }

    const taskOrder = seededShuffle(
      (room.challenges || []).map((_, idx) => idx),
      `${cleanCode}-${user.uid}`
    );

    const newPlayer: FirestoreMpPlayerDoc = {
      uid: user.uid,
      nickname,
      avatar,
      role: room.hostId === user.uid ? 'host' : 'player',
      online: true,
      lastSeenAtMs: now,
      hasOpenedGameTab: false,
      score: 0,
      correct: 0,
      wrong: 0,
      streak: 0,
      progressPct: 0,
      completed: false,
      grade: 1,
      taskOrder,
      answeredIds: [],
      claimedTradeIds: [],
      worldData: createInitialWorldData(room.gameId),
    };

    try {
      await setDoc(playerRef, {
        ...newPlayer,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, playerPath);
    }

    await addFeedEntry(cleanCode, {
      uid: user.uid,
      nickname,
      avatar,
      text: `${nickname} doet mee aan ${MP_GAME_SPECS[room.gameId].title}!`,
      kind: 'system',
    }).catch(() => {});
  }

  return fsGetRoomState(cleanCode, user.uid);
}

export async function fsGetRoomState(
  roomCode: string,
  uid?: string
): Promise<{
  snapshot: MpRoomSnapshot;
  challenges: MpChallengeItem[];
  answeredIds: string[];
}> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const activeUid = uid || auth.currentUser?.uid;
  if (!activeUid) {
    throw new Error('Je bent nog niet ingelogd.');
  }

  const bundle = await loadRoomBundle(cleanCode);
  if (!bundle) {
    throw new Error('Spelkamer niet gevonden.');
  }
  if (bundle.room.status === 'ended') {
    throw new Error('Dit spel is beëindigd door de spelleider.');
  }
  if (bundle.room.status === 'expired') {
    throw new Error('Deze spelkamer is verlopen omdat alle spelers langer dan 5 minuten afwezig waren.');
  }

  const me = bundle.players.find((p) => p.uid === activeUid);
  if (!me) {
    throw new Error('Je bent nog geen deelnemer in deze spelkamer.');
  }

  return {
    snapshot: toPublicSnapshot(
      bundle.room,
      bundle.players,
      bundle.feed,
      bundle.trades,
      bundle.workshop,
      bundle.ratings
    ),
    challenges: buildOrderedPublicChallenges(bundle.room, me),
    answeredIds: me.answeredIds || [],
  };
}

export async function fsStartRoom(roomCode: string): Promise<MpRoomSnapshot> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const user = await ensureSignedInUser(false);
  const roomRef = doc(db, 'mpRooms', cleanCode);
  const roomPath = `mpRooms/${cleanCode}`;

  const bundle = await loadRoomBundle(cleanCode);
  if (!bundle) throw new Error('Spelkamer niet gevonden.');
  if (bundle.room.hostId !== user.uid) {
    throw new Error('Alleen de maker van het spel kan de kamer starten.');
  }

  const now = Date.now();
  if (bundle.room.status === 'lobby') {
    try {
      await updateDoc(roomRef, {
        status: 'active',
        startedAtMs: now,
        waitingSinceMs: 0,
        waitingExpiresAtMs: 0,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, roomPath);
    }

    await addFeedEntry(cleanCode, {
      uid: user.uid,
      nickname: bundle.room.hostName,
      avatar: '🚀',
      text: 'Het spel is gestart! Iedereen kan op zijn eigen tempo spelen.',
      kind: 'system',
    }).catch(() => {});

    bundle.room.status = 'active';
    bundle.room.startedAtMs = now;
  }

  return toPublicSnapshot(
    bundle.room,
    bundle.players,
    bundle.feed,
    bundle.trades,
    bundle.workshop,
    bundle.ratings
  );
}

export async function fsEndRoom(roomCode: string): Promise<void> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const user = await ensureSignedInUser(false);
  const roomRef = doc(db, 'mpRooms', cleanCode);
  const roomPath = `mpRooms/${cleanCode}`;

  let snap;
  try {
    snap = await getDoc(roomRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }
  if (!snap.exists()) throw new Error('Spelkamer niet gevonden.');
  const room = snap.data() as FirestoreMpRoomDoc;
  if (room.hostId !== user.uid) {
    throw new Error('Alleen de maker kan dit spel definitief beëindigen.');
  }

  try {
    await updateDoc(roomRef, {
      status: 'ended',
      endedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, roomPath);
  }
}

export async function fsSendHeartbeat(
  roomCode: string,
  mode: 'lobby' | 'game'
): Promise<void> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const user = auth.currentUser;
  if (!user || cleanCode.length !== 6) return;

  const playerRef = doc(db, 'mpRooms', cleanCode, 'players', user.uid);
  try {
    await updateDoc(playerRef, {
      online: true,
      lastSeenAtMs: Date.now(),
      ...(mode === 'game' ? { hasOpenedGameTab: true } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient heartbeat errors
  }
}

export async function fsMarkOffline(roomCode: string): Promise<void> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const user = auth.currentUser;
  if (!user || cleanCode.length !== 6) return;
  try {
    await updateDoc(doc(db, 'mpRooms', cleanCode, 'players', user.uid), {
      online: false,
      lastSeenAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore unload write failures
  }
}

export async function fsPerformAction(
  roomCode: string,
  body: { type: string; payload?: Record<string, unknown> }
): Promise<{
  snapshot: MpRoomSnapshot;
  result?: Record<string, unknown>;
}> {
  const cleanCode = sanitizeRoomCode(roomCode);
  const user = await ensureSignedInUser(true);
  const bundle = await loadRoomBundle(cleanCode);
  if (!bundle) throw new Error('Spelkamer niet gevonden.');

  const { room } = bundle;
  if (room.status === 'ended') {
    throw new Error('Dit spel is beëindigd door de spelleider.');
  }
  if (room.status === 'expired') {
    throw new Error('Deze spelkamer is verlopen.');
  }

  const playerIndex = bundle.players.findIndex((p) => p.uid === user.uid);
  if (playerIndex < 0) {
    throw new Error('Speler niet gevonden in deze kamer.');
  }

  const player = { ...bundle.players[playerIndex], worldData: { ...(bundle.players[playerIndex].worldData || {}) } };
  const now = Date.now();
  player.online = true;
  player.lastSeenAtMs = now;
  player.hasOpenedGameTab = true;

  if (room.status === 'waiting') {
    try {
      await updateDoc(doc(db, 'mpRooms', cleanCode), {
        status: 'active',
        waitingSinceMs: 0,
        waitingExpiresAtMs: 0,
        updatedAt: serverTimestamp(),
      });
      room.status = 'active';
      room.waitingSinceMs = 0;
      room.waitingExpiresAtMs = 0;
    } catch {
      // non-fatal
    }
  }

  const payload = body.payload || {};
  let result: Record<string, unknown> = {};
  let playerDirty = true;

  if (body.type === 'answer_challenge') {
    const challengeId = String(payload.challengeId || '');
    const optionIndex = Number(payload.optionIndex);
    const ch = (room.challenges || []).find((c) => c.id === challengeId);
    if (!ch) throw new Error('Opdracht niet gevonden.');

    const isCorrect = optionIndex === ch.correctIndex;
    const answeredIds = [...(player.answeredIds || [])];
    const alreadyAnswered = answeredIds.includes(challengeId);

    if (isCorrect) {
      if (!alreadyAnswered) {
        answeredIds.push(challengeId);
        player.answeredIds = answeredIds;
        player.correct = (player.correct || 0) + 1;
        player.streak = (player.streak || 0) + 1;
        const pts = 100 + Math.min(player.streak - 1, 5) * 20;
        player.score = (player.score || 0) + pts;
        player.worldData = applyCorrectChallengeReward(
          room.gameId,
          player.worldData,
          answeredIds.length,
          payload
        );
      }
    } else {
      player.wrong = (player.wrong || 0) + 1;
      player.streak = 0;
      if (room.gameId === 'expedition-earth') {
        const curSup = Number(player.worldData.supplies ?? 100);
        player.worldData.supplies = Math.max(20, curSup - 10);
      } else if (room.gameId === 'ecosystem') {
        const curWater = Number(player.worldData.water ?? 50);
        player.worldData.water = Math.max(15, curWater - 6);
      }
    }

    const stats = computePlayerProgressAndGrade(
      room.gameId,
      room.challenges.length,
      (player.answeredIds || []).length,
      player.correct,
      player.wrong,
      player.worldData
    );
    player.progressPct = stats.progressPct;
    player.completed = stats.completed;
    player.grade = stats.grade;

    result = {
      correct: isCorrect,
      explanation: ch.explanation,
      correctOption: ch.options[ch.correctIndex],
      sourceTitle: ch.sourceTitle,
      sourceSection: ch.sourceSection,
      answeredIds: player.answeredIds,
    };
  } else if (body.type === 'build_city_tile') {
    if (room.gameId !== 'build-a-city') throw new Error('Ongeldige actie voor dit spel.');
    const slotIndex = Number(payload.slotIndex);
    const buildingId = String(payload.buildingId || '');
    const COSTS: Record<string, { cost: number; pop: number; energyDelta: number }> = {
      huis: { cost: 40, pop: 15, energyDelta: -1 },
      school: { cost: 80, pop: 25, energyDelta: -1 },
      park: { cost: 50, pop: 12, energyDelta: 0 },
      zonnepaneel: { cost: 60, pop: 5, energyDelta: 3 },
      bieb: { cost: 90, pop: 30, energyDelta: -1 },
      metro: { cost: 110, pop: 40, energyDelta: -1 },
    };
    const spec = COSTS[buildingId];
    if (!spec || slotIndex < 0 || slotIndex >= 16) {
      throw new Error('Ongeldig gebouw of vakje.');
    }
    const coins = Number(player.worldData.coins ?? 0);
    if (coins < spec.cost) {
      throw new Error(`Je hebt ${spec.cost} bouwmunten nodig.`);
    }
    const grid = Array.isArray(player.worldData.grid)
      ? [...(player.worldData.grid as Array<string | null>)]
      : Array(16).fill(null);
    grid[slotIndex] = buildingId;
    player.worldData.grid = grid;
    player.worldData.coins = coins - spec.cost;
    player.worldData.citizens = Number(player.worldData.citizens ?? 20) + spec.pop;
    player.worldData.energy = Math.max(0, Number(player.worldData.energy ?? 2) + spec.energyDelta);
    player.score = (player.score || 0) + 60;

    const stats = computePlayerProgressAndGrade(
      room.gameId,
      room.challenges.length,
      (player.answeredIds || []).length,
      player.correct,
      player.wrong,
      player.worldData
    );
    player.progressPct = stats.progressPct;
    player.completed = stats.completed;
    player.grade = stats.grade;
  } else if (body.type === 'rate_city') {
    if (room.gameId !== 'build-a-city') throw new Error('Ongeldige actie.');
    const targetUid = String(payload.targetUid || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const stars = Math.max(1, Math.min(5, Math.round(Number(payload.stars) || 5)));
    const targetPlayer = bundle.players.find((p) => p.uid === targetUid);
    if (!targetPlayer || targetUid === user.uid) {
      throw new Error('Ongeldige stad om te beoordelen.');
    }
    const ratingId = `${targetUid}_${user.uid}`;
    const ratingRef = doc(db, 'mpRooms', cleanCode, 'cityRatings', ratingId);
    const existingRating = bundle.ratings.find((r) => r.targetUid === targetUid && r.raterUid === user.uid);
    try {
      if (existingRating) {
        await updateDoc(ratingRef, { stars, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ratingRef, {
          targetUid,
          raterUid: user.uid,
          stars,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `mpRooms/${cleanCode}/cityRatings/${ratingId}`);
    }

    await addFeedEntry(cleanCode, {
      uid: user.uid,
      nickname: player.nickname,
      avatar: player.avatar,
      text: `gaf de stad van ${targetPlayer.nickname} ${stars} sterren!`,
      kind: 'rating',
    }).catch(() => {});
    playerDirty = false;
  } else if (body.type === 'share_clue') {
    const text = String(payload.text || '').trim().slice(0, 220);
    if (!text) throw new Error('Typ eerst een aanwijzing.');
    await addFeedEntry(cleanCode, {
      uid: user.uid,
      nickname: player.nickname,
      avatar: player.avatar,
      text,
      kind: 'clue',
    });
    playerDirty = false;
  } else if (body.type === 'kingdom_upgrade') {
    if (room.gameId !== 'kingdoms') throw new Error('Ongeldige actie.');
    const upgradeKind = String(payload.upgradeKind || '');
    if (upgradeKind === 'castle') {
      const lvl = Number(player.worldData.castleLevel ?? 1);
      if (lvl >= 5) throw new Error('Kasteel staat al op maximaal niveau (5).');
      const goldCost = 80 * lvl;
      const knowCost = 30 * lvl;
      const gold = Number(player.worldData.gold ?? 0);
      const knowledge = Number(player.worldData.knowledge ?? 0);
      if (gold < goldCost || knowledge < knowCost) {
        throw new Error(`Nodig: ${goldCost} goud en ${knowCost} kennis.`);
      }
      player.worldData.gold = gold - goldCost;
      player.worldData.knowledge = knowledge - knowCost;
      player.worldData.castleLevel = lvl + 1;
      player.worldData.population = Number(player.worldData.population ?? 50) + 40;
      player.score = (player.score || 0) + 180;
    } else {
      const techId = String(payload.techId || '');
      const techs = Array.isArray(player.worldData.techs)
        ? [...(player.worldData.techs as string[])]
        : [];
      if (techs.includes(techId)) throw new Error('Technologie is al onderzocht.');
      const know = Number(player.worldData.knowledge ?? 0);
      if (know < 50) throw new Error('Minimaal 50 kennis nodig voor onderzoek.');
      player.worldData.knowledge = know - 50;
      techs.push(techId);
      player.worldData.techs = techs;
      player.worldData.food = Number(player.worldData.food ?? 100) + 35;
      player.score = (player.score || 0) + 140;
    }
    const stats = computePlayerProgressAndGrade(
      room.gameId,
      room.challenges.length,
      (player.answeredIds || []).length,
      player.correct,
      player.wrong,
      player.worldData
    );
    player.progressPct = stats.progressPct;
    player.completed = stats.completed;
    player.grade = stats.grade;
  } else if (body.type === 'trade_offer') {
    if (room.gameId !== 'kingdoms') throw new Error('Ongeldige actie.');
    const offerRes = String(payload.offerResource) as 'gold' | 'food' | 'knowledge';
    const reqRes = String(payload.requestResource) as 'gold' | 'food' | 'knowledge';
    const offerAmt = Math.max(10, Math.min(200, Math.round(Number(payload.offerAmount) || 30)));
    const reqAmt = Math.max(10, Math.min(200, Math.round(Number(payload.requestAmount) || 30)));
    if (!['gold', 'food', 'knowledge'].includes(offerRes) || !['gold', 'food', 'knowledge'].includes(reqRes)) {
      throw new Error('Ongeldige grondstof.');
    }
    const curAmt = Number(player.worldData[offerRes] ?? 0);
    if (curAmt < offerAmt) throw new Error('Onvoldoende grondstoffen voor dit aanbod.');
    player.worldData[offerRes] = curAmt - offerAmt;

    const tradeId = makeSafeId('tr');
    const tradeDoc: FirestoreMpTradeDoc = {
      id: tradeId,
      fromUid: user.uid,
      fromName: player.nickname,
      toUid: '',
      offerResource: offerRes,
      offerAmount: offerAmt,
      requestResource: reqRes,
      requestAmount: reqAmt,
      acceptedBy: '',
      acceptedByUid: '',
      createdAtMs: now,
    };
    try {
      await setDoc(doc(db, 'mpRooms', cleanCode, 'trades', tradeId), {
        ...tradeDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `mpRooms/${cleanCode}/trades/${tradeId}`);
    }
  } else if (body.type === 'trade_accept') {
    const tradeId = String(payload.tradeId || '');
    const offer = bundle.trades.find((t) => t.id === tradeId && !t.acceptedByUid);
    if (!offer) throw new Error('Handelsaanbod is al geaccepteerd of bestaat niet meer.');
    if (offer.fromUid === user.uid) throw new Error('Je kunt niet met jezelf ruilen.');
    const myReqAmt = Number(player.worldData[offer.requestResource] ?? 0);
    if (myReqAmt < offer.requestAmount) {
      throw new Error('Je hebt niet genoeg grondstoffen om te ruilen.');
    }
    player.worldData[offer.requestResource] = myReqAmt - offer.requestAmount;
    player.worldData[offer.offerResource] =
      Number(player.worldData[offer.offerResource] ?? 0) + offer.offerAmount;

    try {
      await updateDoc(doc(db, 'mpRooms', cleanCode, 'trades', tradeId), {
        acceptedBy: player.nickname,
        acceptedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `mpRooms/${cleanCode}/trades/${tradeId}`);
    }

    await addFeedEntry(cleanCode, {
      uid: user.uid,
      nickname: player.nickname,
      avatar: player.avatar,
      text: `ruilde grondstoffen met ${offer.fromName}!`,
      kind: 'trade',
    }).catch(() => {});
  } else if (body.type === 'ecosystem_place') {
    if (room.gameId !== 'ecosystem') throw new Error('Ongeldige actie.');
    const slotIdx = Number(payload.slotIndex);
    const itemKind = String(payload.itemKind || '');
    const SPECS: Record<string, { costE: number; flora: number; fauna: number; water: number }> = {
      boom: { costE: 15, flora: 18, fauna: 4, water: -4 },
      meer: { costE: 15, flora: 6, fauna: 4, water: 22 },
      vogel: { costE: 20, flora: -4, fauna: 20, water: -3 },
      bijen: { costE: 15, flora: 14, fauna: 12, water: 0 },
    };
    const sp = SPECS[itemKind];
    if (!sp || slotIdx < 0 || slotIdx >= 8) throw new Error('Ongeldig ecosysteem-vak.');
    const e = Number(player.worldData.energy ?? 0);
    if (e < sp.costE) throw new Error('Niet genoeg bio-energie. Beantwoord een bronvraag!');
    const slots = Array.isArray(player.worldData.slots)
      ? [...(player.worldData.slots as Array<string | null>)]
      : Array(8).fill(null);
    slots[slotIdx] = itemKind;
    player.worldData.slots = slots;
    player.worldData.energy = Math.max(0, e - sp.costE);
    player.worldData.flora = Math.max(0, Math.min(100, Number(player.worldData.flora ?? 40) + sp.flora));
    player.worldData.fauna = Math.max(0, Math.min(100, Number(player.worldData.fauna ?? 35) + sp.fauna));
    player.worldData.water = Math.max(0, Math.min(100, Number(player.worldData.water ?? 55) + sp.water));
    player.score = (player.score || 0) + 80;

    const stats = computePlayerProgressAndGrade(
      room.gameId,
      room.challenges.length,
      (player.answeredIds || []).length,
      player.correct,
      player.wrong,
      player.worldData
    );
    player.progressPct = stats.progressPct;
    player.completed = stats.completed;
    player.grade = stats.grade;
  } else if (body.type === 'workshop_update') {
    if (room.gameId !== 'ultimate-workshop') throw new Error('Ongeldige actie.');
    const blueprint = Array.isArray(payload.blueprint)
      ? payload.blueprint.slice(0, 12).map((x) => (x ? String(x).slice(0, 32) : null))
      : Array(12).fill(null);
    const machineName = String(payload.machineName || 'Mijn Uitvinding').trim().slice(0, 40) || 'Mijn Uitvinding';
    player.worldData.blueprint = blueprint;
    player.worldData.machineName = machineName;

    if (payload.runTest) {
      const filled = blueprint.filter(Boolean);
      const hasPower = filled.includes('battery') || filled.includes('thruster');
      const hasControl = filled.includes('gear') || filled.includes('sensor');
      const efficiency = Math.min(
        100,
        filled.length * 14 + (hasPower ? 20 : 0) + (hasControl ? 20 : 0)
      );
      const passed = filled.length >= 4 && hasPower && hasControl;
      player.worldData.lastTestScore = efficiency;
      player.worldData.testPassed = passed;
      if (passed) player.score = (player.score || 0) + 150;

      const existingWs = bundle.workshop.find((w) => w.uid === user.uid);
      const wsRef = doc(db, 'mpRooms', cleanCode, 'workshop', user.uid);
      try {
        if (existingWs) {
          await updateDoc(wsRef, {
            nickname: player.nickname,
            avatar: player.avatar,
            machineName,
            blueprint,
            efficiencyScore: efficiency,
            testPassed: passed,
            updatedAtMs: now,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(wsRef, {
            uid: user.uid,
            nickname: player.nickname,
            avatar: player.avatar,
            machineName,
            blueprint,
            efficiencyScore: efficiency,
            testPassed: passed,
            likes: [],
            updatedAtMs: now,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `mpRooms/${cleanCode}/workshop/${user.uid}`);
      }

      await addFeedEntry(cleanCode, {
        uid: user.uid,
        nickname: player.nickname,
        avatar: player.avatar,
        text: `testte "${machineName}" (${efficiency}% efficiëntie)!`,
        kind: 'gallery',
      }).catch(() => {});
    }

    const stats = computePlayerProgressAndGrade(
      room.gameId,
      room.challenges.length,
      (player.answeredIds || []).length,
      player.correct,
      player.wrong,
      player.worldData
    );
    player.progressPct = stats.progressPct;
    player.completed = stats.completed;
    player.grade = stats.grade;
  } else if (body.type === 'workshop_like') {
    const targetUid = String(payload.targetUid || '');
    const entry = bundle.workshop.find((w) => w.uid === targetUid);
    if (entry && targetUid !== user.uid && !entry.likes.includes(user.uid)) {
      try {
        await updateDoc(doc(db, 'mpRooms', cleanCode, 'workshop', targetUid), {
          likes: arrayUnion(user.uid),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `mpRooms/${cleanCode}/workshop/${targetUid}`);
      }
    }
    playerDirty = false;
  }

  if (playerDirty) {
    const playerPath = `mpRooms/${cleanCode}/players/${user.uid}`;
    try {
      await updateDoc(doc(db, 'mpRooms', cleanCode, 'players', user.uid), {
        online: player.online,
        lastSeenAtMs: player.lastSeenAtMs,
        hasOpenedGameTab: player.hasOpenedGameTab,
        score: player.score,
        correct: player.correct,
        wrong: player.wrong,
        streak: player.streak,
        progressPct: player.progressPct,
        completed: player.completed,
        grade: player.grade,
        answeredIds: player.answeredIds,
        claimedTradeIds: player.claimedTradeIds || [],
        worldData: player.worldData,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, playerPath);
    }
  }

  const updatedBundle = await loadRoomBundle(cleanCode);
  if (!updatedBundle) {
    throw new Error('Spelkamer niet gevonden.');
  }

  return {
    snapshot: toPublicSnapshot(
      updatedBundle.room,
      updatedBundle.players,
      updatedBundle.feed,
      updatedBundle.trades,
      updatedBundle.workshop,
      updatedBundle.ratings
    ),
    result,
  };
}

export function fsSubscribeRoom(
  roomCode: string,
  mode: 'lobby' | 'game',
  callbacks: {
    onSnapshot: (snapshot: MpRoomSnapshot) => void;
    onTerminated: (message: string) => void;
  }
): () => void {
  const cleanCode = sanitizeRoomCode(roomCode);
  let roomDoc: FirestoreMpRoomDoc | null = null;
  let playerDocs: FirestoreMpPlayerDoc[] = [];
  let feedDocs: FirestoreMpFeedDoc[] = [];
  let tradeDocs: FirestoreMpTradeDoc[] = [];
  let workshopDocs: FirestoreMpWorkshopDoc[] = [];
  let ratingDocs: FirestoreMpCityRatingDoc[] = [];
  let terminated = false;
  const claimingTrades = new Set<string>();

  const emitSnapshot = () => {
    if (terminated || !roomDoc) return;
    if (roomDoc.status === 'ended') {
      terminated = true;
      callbacks.onTerminated('Deze spelkamer is beëindigd door de spelleider.');
      return;
    }
    if (roomDoc.status === 'expired') {
      terminated = true;
      callbacks.onTerminated(
        'Deze spelkamer is verlopen omdat alle spelers langer dan 5 minuten afwezig waren.'
      );
      return;
    }
    callbacks.onSnapshot(
      toPublicSnapshot(roomDoc, playerDocs, feedDocs, tradeDocs, workshopDocs, ratingDocs)
    );
  };

  const settleIncomingTrades = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || terminated || !roomDoc || roomDoc.gameId !== 'kingdoms') return;
    const me = playerDocs.find((p) => p.uid === uid);
    if (!me) return;
    const claimed = new Set(me.claimedTradeIds || []);
    const pending = tradeDocs.filter(
      (t) => t.fromUid === uid && Boolean(t.acceptedByUid) && !claimed.has(t.id) && !claimingTrades.has(t.id)
    );
    if (pending.length === 0) return;

    const nextWorld = { ...(me.worldData || {}) };
    const newlyClaimed: string[] = [];
    for (const tr of pending) {
      claimingTrades.add(tr.id);
      newlyClaimed.push(tr.id);
      nextWorld[tr.requestResource] =
        Number(nextWorld[tr.requestResource] ?? 0) + tr.requestAmount;
    }

    try {
      await updateDoc(doc(db, 'mpRooms', cleanCode, 'players', uid), {
        worldData: nextWorld,
        claimedTradeIds: arrayUnion(...newlyClaimed),
        updatedAt: serverTimestamp(),
      });
    } catch {
      for (const id of newlyClaimed) claimingTrades.delete(id);
    }
  };

  const unsubRoom = onSnapshot(
    doc(db, 'mpRooms', cleanCode),
    (snap) => {
      if (!snap.exists()) {
        if (!terminated) {
          terminated = true;
          callbacks.onTerminated('Deze spelkamer bestaat niet meer of is beëindigd.');
        }
        return;
      }
      roomDoc = snap.data() as FirestoreMpRoomDoc;
      emitSnapshot();
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `mpRooms/${cleanCode}`);
    }
  );

  const unsubPlayers = onSnapshot(
    collection(db, 'mpRooms', cleanCode, 'players'),
    (snap) => {
      playerDocs = snap.docs.map((d) => d.data() as FirestoreMpPlayerDoc);
      emitSnapshot();
      void settleIncomingTrades();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `mpRooms/${cleanCode}/players`);
    }
  );

  const unsubFeed = onSnapshot(
    collection(db, 'mpRooms', cleanCode, 'feed'),
    (snap) => {
      feedDocs = snap.docs.map((d) => d.data() as FirestoreMpFeedDoc);
      emitSnapshot();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `mpRooms/${cleanCode}/feed`);
    }
  );

  const unsubTrades = onSnapshot(
    collection(db, 'mpRooms', cleanCode, 'trades'),
    (snap) => {
      tradeDocs = snap.docs.map((d) => d.data() as FirestoreMpTradeDoc);
      emitSnapshot();
      void settleIncomingTrades();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `mpRooms/${cleanCode}/trades`);
    }
  );

  const unsubWorkshop = onSnapshot(
    collection(db, 'mpRooms', cleanCode, 'workshop'),
    (snap) => {
      workshopDocs = snap.docs.map((d) => d.data() as FirestoreMpWorkshopDoc);
      emitSnapshot();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `mpRooms/${cleanCode}/workshop`);
    }
  );

  const unsubRatings = onSnapshot(
    collection(db, 'mpRooms', cleanCode, 'cityRatings'),
    (snap) => {
      ratingDocs = snap.docs.map((d) => d.data() as FirestoreMpCityRatingDoc);
      emitSnapshot();
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `mpRooms/${cleanCode}/cityRatings`);
    }
  );

  // Send immediate heartbeat & keep online presence fresh
  void fsSendHeartbeat(cleanCode, mode);
  const hbId = window.setInterval(() => {
    void fsSendHeartbeat(cleanCode, mode);
    // Check waiting/expiry locally for active host when all game tabs appear offline
    if (
      mode === 'game' &&
      roomDoc &&
      roomDoc.hostId === auth.currentUser?.uid &&
      roomDoc.status === 'waiting' &&
      roomDoc.waitingExpiresAtMs > 0 &&
      Date.now() >= roomDoc.waitingExpiresAtMs
    ) {
      void updateDoc(doc(db, 'mpRooms', cleanCode), {
        status: 'expired',
        endedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, 10000);

  const handlePageLeave = () => {
    if (mode === 'game') {
      void fsMarkOffline(cleanCode);
    }
  };
  window.addEventListener('pagehide', handlePageLeave);
  window.addEventListener('beforeunload', handlePageLeave);

  // Host presence-check helper when game tab closes -> set waiting timer if 0 online
  const checkWaitingOnCleanup = () => {
    const uid = auth.currentUser?.uid;
    if (mode === 'game' && uid && roomDoc && roomDoc.status === 'active') {
      const now = Date.now();
      const othersOnline = playerDocs.some(
        (p) => p.uid !== uid && p.online && p.hasOpenedGameTab && now - p.lastSeenAtMs <= HEARTBEAT_OFFLINE_MS
      );
      if (!othersOnline) {
        void updateDoc(doc(db, 'mpRooms', cleanCode), {
          status: 'waiting',
          waitingSinceMs: now,
          waitingExpiresAtMs: now + FIVE_MINUTES_MS,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  return () => {
    window.clearInterval(hbId);
    window.removeEventListener('pagehide', handlePageLeave);
    window.removeEventListener('beforeunload', handlePageLeave);
    checkWaitingOnCleanup();
    unsubRoom();
    unsubPlayers();
    unsubFeed();
    unsubTrades();
    unsubWorkshop();
    unsubRatings();
  };
}
