import type { BingoGame, Peer, PlayerScore, PredictionKind, PredictionOption } from './types';

export type RoomTab = 'chat' | 'list' | 'moments' | 'ema' | 'games' | 'room';

export const ROOM_TAB_ORDER: readonly RoomTab[] = ['chat', 'list', 'moments', 'ema', 'games', 'room'];

/**
 * Resolve keyboard navigation across a horizontal WAI-ARIA tablist.
 * Returns the next tab ID when the key triggers focus/selection change, otherwise null.
 */
export function getNextTabForKey(
  current: RoomTab,
  key: string,
  order: readonly RoomTab[] = ROOM_TAB_ORDER
): RoomTab | null {
  if (order.length === 0) return null;
  const idx = order.indexOf(current);
  const currentIdx = idx === -1 ? 0 : idx;

  switch (key) {
    case 'ArrowRight':
      return order[(currentIdx + 1) % order.length];
    case 'ArrowLeft':
      return order[(currentIdx - 1 + order.length) % order.length];
    case 'Home':
      return order[0];
    case 'End':
      return order[order.length - 1];
    default:
      return null;
  }
}

/**
 * Determine the next Stage/ControlBar viewMode across screen-share lifecycle changes.
 */
export function resolveNextViewMode(
  currentMode: 'video' | 'screen',
  wasScreenActive: boolean,
  isScreenActive: boolean
): 'video' | 'screen' {
  if (!wasScreenActive && isScreenActive) {
    return 'screen';
  }
  if (!isScreenActive && currentMode === 'screen') {
    return 'video';
  }
  return currentMode;
}

/**
 * Resolve effective ControlBar mode so UI never gets stuck showing LIVE Screen
 * when no screen stream is available.
 */
export function resolveEffectiveControlMode(
  viewMode: 'video' | 'screen',
  screenAvailable: boolean
): 'video' | 'screen' {
  return viewMode === 'screen' && screenAvailable ? 'screen' : 'video';
}

/**
 * Determine which screen-share action a participant can trigger.
 * Stopping a locally owned active screen share must never depend on host role.
 */
export function resolveScreenShareControl(
  isHost: boolean,
  isLocalSharing: boolean
): { visible: boolean; action: 'start' | 'stop' | null } {
  if (isLocalSharing) {
    return { visible: true, action: 'stop' };
  }
  if (isHost) {
    return { visible: true, action: 'start' };
  }
  return { visible: false, action: null };
}

/**
 * Map raw backend or Postgres error strings to concise, user-friendly feedback
 * without leaking internal policy or schema identifiers to ordinary users.
 */
export function formatUserFriendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = typeof err === 'string' ? err : err instanceof Error ? err.message : '';
  const msg = raw.trim();
  if (!msg) return fallback;

  if (/row-level security|\brls\b|\bpermission denied\b/i.test(msg)) {
    return 'You do not have permission to perform that action in this room.';
  }
  if (/only the host/i.test(msg)) {
    return 'Only the room host can perform this action.';
  }
  if (/not a member/i.test(msg)) {
    return 'Room session expired or membership could not be verified. Try rejoining the room.';
  }
  if (/\bjwt expired\b|\b(?:auth )?session(?: has)? expired\b|\btoken(?: has)? expired\b/i.test(msg)) {
    return 'Your session expired. Refresh or rejoin the room to continue.';
  }
  if (/\broom not found\b|\b(?:this )?room(?: or member)?(?: has)? expired\b/i.test(msg)) {
    return 'This room has expired or could not be found.';
  }
  if (/network|failed to fetch|fetcherror/i.test(msg)) {
    return 'Network error while reaching the server. Check your connection and try again.';
  }
  if (/notallowederror/i.test(msg)) {
    return 'Permission was denied. Allow access in your browser settings and try again.';
  }
  if (/duplicate key|unique constraint/i.test(msg)) {
    return 'That entry already exists or was already submitted.';
  }
  if (
    (/\bPGRST\d+\b|violates (?:check|foreign key|unique|not-null) constraint|null value in column|invalid input syntax|relation "[^"]+"|column "[^"]+"|\bsqlstate\b|failed to load .* from database|postgres|postgrest|\bsrc\/[a-z0-9_./-]+|\.(?:tsx?|jsx?|sql):\d+|(?:TypeError|ReferenceError|SyntaxError):|\n\s*at\s+/i.test(msg)) ||
    (/supabase/i.test(msg) && !/enable "anonymous sign-ins"/i.test(msg))
  ) {
    return fallback;
  }
  return msg;
}

export type BingoGameSortable = BingoGame & { createdAtRaw?: string | null };

function parseIsoTimestampMicros(iso?: string | null, fallbackMs = 0): number {
  if (iso) {
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) {
      const fracMatch = iso.match(/\.(\d+)/);
      const frac = fracMatch ? fracMatch[1] : '';
      const subMsMicros = Number((frac + '000000').slice(3, 6)) || 0;
      return ms * 1000 + subMsMicros;
    }
  }
  return (fallbackMs || 0) * 1000;
}

/**
 * Determine the current visible Bingo game from room records.
 * Preserves microsecond Postgres timestamp ordering (and original DB order on exact ties)
 * without re-ranking by status, so a newest reset row always suppresses older games.
 */
export function selectCurrentBingoGame(games: BingoGameSortable[]): BingoGame | null {
  if (!games || games.length === 0) return null;
  const ranked = games.map((game, idx) => ({
    game,
    idx,
    sortMicros: game.createdAtRaw
      ? parseIsoTimestampMicros(game.createdAtRaw, game.createdAt)
      : (game.createdAt || 0) * 1000
  }));
  ranked.sort((a, b) => {
    if (b.sortMicros !== a.sortMicros) return b.sortMicros - a.sortMicros;
    return a.idx - b.idx;
  });
  const top = ranked[0]?.game;
  if (!top || top.status === 'reset') return null;
  if ('createdAtRaw' in top) {
    const { createdAtRaw: _raw, ...cleanGame } = top;
    return cleanGame;
  }
  return top;
}

const SYNTHETIC_WINNER_NAMES = new Set(['Player', 'A participant']);

/** Returns true only when `name` is a real non-placeholder participant nickname. */
export function isRealWinnerNickname(name?: string | null): name is string {
  const trimmed = name?.trim() ?? '';
  return trimmed.length > 0 && !SYNTHETIC_WINNER_NAMES.has(trimmed);
}

/**
 * Resolve Bingo winner display name using persisted/broadcast nickname first,
 * then current user, persistent room leaderboard, active presence peers, and a
 * neutral UI fallback (without allowing synthetic placeholders to shadow real names).
 */
export function resolveBingoWinnerNickname(params: {
  winnerId?: string | null;
  winnerNickname?: string | null;
  currentUserId: string;
  currentUserNickname: string;
  peers?: Peer[];
  leaderboard?: PlayerScore[];
}): string {
  if (isRealWinnerNickname(params.winnerNickname)) {
    return params.winnerNickname!.trim();
  }

  const winnerId = params.winnerId;
  if (!winnerId) return 'A participant';

  if (winnerId === params.currentUserId && isRealWinnerNickname(params.currentUserNickname)) {
    return params.currentUserNickname.trim();
  }

  const fromBoard = params.leaderboard?.find((s) => s.userId === winnerId)?.nickname;
  if (isRealWinnerNickname(fromBoard)) {
    return fromBoard!.trim();
  }

  const fromPeer = params.peers?.find((p) => p.userId === winnerId)?.nickname;
  if (isRealWinnerNickname(fromPeer)) {
    return fromPeer!.trim();
  }

  return 'A participant';
}

/**
 * Determine whether a submitted prediction answer matches the resolved winning outcome
 * in exact parity with Postgres `resolve_prediction` (trimmed, case-sensitive equality
 * for text answers, plus option id/text cross-matching for choice predictions).
 */
export function doesPredictionAnswerMatch(
  answer: string,
  winningOption: string | null | undefined,
  kind: PredictionKind,
  options: PredictionOption[] = []
): boolean {
  const trimmedAns = answer.trim();
  const trimmedWin = winningOption?.trim() ?? '';
  if (!trimmedAns || !trimmedWin) return false;
  if (trimmedAns === trimmedWin) return true;
  if (kind === 'choice') {
    return options.some(
      (o) =>
        (o.id.trim() === trimmedWin && trimmedAns === o.text.trim()) ||
        (o.text.trim() === trimmedWin && trimmedAns === o.id.trim())
    );
  }
  return false;
}
