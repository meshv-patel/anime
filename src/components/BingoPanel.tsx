import { useState } from 'react';
import { Award, Check, Dices, RefreshCw, Sparkles, Users } from 'lucide-react';
import { formatUserFriendlyError, resolveBingoWinnerNickname } from '../lib/roomUi';
import type { BingoBoard, BingoCategory, BingoGame, BingoMode, Peer } from '../lib/types';
import { useBingo } from '../hooks/useBingo';
import type { Session } from '../hooks/useRoomSession';

export interface BingoGameViewProps {
  game: BingoGame;
  board: BingoBoard | null;
  marks: number[];
  linesCount: number;
  hasBingo: boolean;
  celebrating: boolean;
  winnerDisplay: string;
  isHost: boolean;
  busy: boolean;
  onToggleSquare: (index: number) => void;
  onReset: () => void;
}

export function BingoGameView({
  game,
  board,
  marks,
  linesCount,
  hasBingo,
  celebrating,
  winnerDisplay,
  isHost,
  busy,
  onToggleSquare,
  onReset
}: BingoGameViewProps) {
  return (
    <div className="space-y-3">
      {/* Progress Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/5 px-3 py-2">
        {board ? (
          <span className="text-xs font-bold">
            Lines Completed: <span className="text-lantern-300 text-sm font-extrabold">{linesCount}</span> / 12
          </span>
        ) : (
          <span className="text-xs font-bold text-paper/70">
            {game.status === 'completed' ? 'Round Complete' : 'Preparing Card'}
          </span>
        )}
        {hasBingo && board && (
          <span className="flex items-center gap-1 rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-xs font-extrabold text-emerald-300">
            <Award size={13} /> BINGO!
          </span>
        )}
        {game.status === 'completed' && (
          <span className="text-xs text-sakura-300 font-bold">
            Winner: {winnerDisplay} 🎉
          </span>
        )}
      </div>

      {game.status === 'completed' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-lantern-400/30 bg-lantern-400/10 p-3 text-xs">
          <span className="font-semibold text-paper/90">
            {isHost ? 'Round finished! Ready for another card?' : 'Round finished! Waiting for the host to start a new round.'}
          </span>
          {isHost && (
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="btn-lantern !px-3.5 !py-1.5 text-xs font-bold"
            >
              <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {busy ? 'Resetting…' : 'Play Again'}
            </button>
          )}
        </div>
      )}

      {/* Celebration Animation Banner */}
      {celebrating && (
        <div className="animate-bounce rounded-2xl bg-gradient-to-r from-sakura-500/80 via-lantern-400/80 to-wisteria-500/80 p-3 text-center font-display font-extrabold text-ink-950 shadow-lg">
          🎉 BINGO ACHIEVED! YOU COMPLETED A LINE! 🎉
        </div>
      )}

      {/* 5x5 Interactive Board Grid (or late-join info when completed without a board) */}
      {board ? (
        <>
          <div className="grid grid-cols-5 gap-1.5 select-none" role="grid" aria-label="5x5 Anime Bingo Board">
            {board.tropes.map((trope, idx) => {
              const isMarked = marks.includes(idx);
              const isFree = idx === 12;

              return (
                <button
                  key={trope.id}
                  type="button"
                  onClick={() => onToggleSquare(idx)}
                  disabled={isFree || game.status !== 'active'}
                  aria-pressed={isMarked}
                  aria-label={`${trope.text}${isMarked ? ' (marked)' : ''}`}
                  className={`group relative flex aspect-square flex-col items-center justify-center rounded-xl p-1 text-center transition-all duration-150 ${
                    isFree
                      ? 'bg-lantern-400/30 text-lantern-200 ring-2 ring-lantern-400/50'
                      : isMarked
                      ? 'bg-sakura-500/80 text-white shadow-[0_0_12px_rgba(244,166,192,0.4)] ring-1 ring-sakura-300 scale-[0.98]'
                      : 'bg-white/5 hover:bg-white/10 text-paper/80 hover:text-paper hover:scale-[1.02]'
                  }`}
                >
                  {isMarked && (
                    <span className="absolute right-1 top-1 text-lantern-300">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                  <span className="line-clamp-3 text-[10px] leading-tight font-medium sm:text-[11px]">
                    {trope.text}
                  </span>
                  {isFree && (
                    <span className="mt-0.5 rounded bg-black/40 px-1 text-[8px] font-bold text-lantern-300 uppercase">
                      Free
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-center text-[11px] text-paper/50">
            Click squares as tropes occur in the anime. Form any row, column, or diagonal to score Bingo!
          </p>
        </>
      ) : (
        <div className="rounded-2xl bg-white/5 p-5 text-center text-xs text-paper/70">
          {game.status === 'completed'
            ? isHost
              ? 'This Bingo round has ended before a board was created for you. Click Play Again above to start a new round.'
              : 'This Bingo round has already ended. A new card will appear once the host starts the next round.'
            : 'Loading your Bingo board…'}
        </div>
      )}
    </div>
  );
}

interface BingoPanelProps {
  session: Session | null;
  roomId: string;
  userId: string;
  nickname: string;
  isHost: boolean;
  peers?: Peer[];
}

export function BingoPanel({ session, roomId, userId, nickname, isHost, peers }: BingoPanelProps) {
  const {
    game,
    board,
    marks,
    linesCount,
    hasBingo,
    celebrating,
    error,
    startNewGame,
    toggleSquare,
    resetGame
  } = useBingo(session, roomId, userId, nickname, isHost);

  const [mode, setMode] = useState<BingoMode>('cooperative');
  const [category, setCategory] = useState<BingoCategory>('all');
  const [busy, setBusy] = useState(false);

  const handleStart = async () => {
    if (!isHost || busy) return;
    setBusy(true);
    try {
      await startNewGame(mode, category);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!isHost || busy) return;
    setBusy(true);
    try {
      await resetGame();
    } finally {
      setBusy(false);
    }
  };

  const winnerDisplay = resolveBingoWinnerNickname({
    winnerId: game?.winnerId,
    winnerNickname: game?.winnerNickname,
    currentUserId: userId,
    currentUserNickname: nickname,
    peers
  });

  return (
    <div className="space-y-4 p-4 text-sm">
      {/* Game Header / Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <h3 className="font-display text-base font-bold text-lantern-300 flex items-center gap-2">
            <Sparkles size={18} className="text-sakura-400" /> Anime Bingo
          </h3>
          <p className="text-xs text-paper/60">
            {game
              ? `${game.mode === 'cooperative' ? '🤝 Co-op Mode' : '⚔️ Competitive Mode'} · ${game.category.toUpperCase()}`
              : 'Spot anime tropes as they happen on screen!'}
          </p>
        </div>

        {game && isHost && (
          <button
            onClick={() => void handleReset()}
            disabled={busy}
            className="icon-btn !h-8 !w-8 text-paper/50 hover:text-sakura-300 disabled:opacity-40"
            title="Reset Bingo Game"
            aria-label="Reset Bingo Game"
          >
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
          </button>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl bg-sakura-500/20 px-3 py-2 text-xs text-sakura-200">{formatUserFriendlyError(error)}</p>}

      {/* No Active Game State */}
      {!game && (
        isHost ? (
          <div className="space-y-4 py-4 text-center">
            <p className="text-4xl" aria-hidden>🌸</p>
            <div>
              <p className="font-bold">No active Bingo game</p>
              <p className="mt-1 text-xs text-paper/60">Choose a game mode and start a new 5x5 anime bingo card.</p>
            </div>

            <div className="space-y-3 rounded-2xl bg-white/5 p-4 text-left">
              <div>
                <label className="text-xs font-bold text-paper/70">Game Mode</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setMode('cooperative')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                      mode === 'cooperative' ? 'bg-lantern-400 text-ink-950' : 'bg-white/10 hover:bg-white/15'
                    }`}
                  >
                    <Users size={14} /> Cooperative
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setMode('competitive')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                      mode === 'competitive' ? 'bg-sakura-400 text-ink-950' : 'bg-white/10 hover:bg-white/15'
                    }`}
                  >
                    <Award size={14} /> Competitive
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="bingo-category" className="text-xs font-bold text-paper/70">Trope Category</label>
                <select
                  id="bingo-category"
                  value={category}
                  disabled={busy}
                  onChange={(e) => setCategory(e.target.value as BingoCategory)}
                  className="field mt-1.5 w-full py-2 text-xs"
                >
                  <option value="all">✨ All Genres Mixed</option>
                  <option value="shonen">⚡ Shonen Battles</option>
                  <option value="romance">🌸 Romance & Confessions</option>
                  <option value="slice-of-life">🏖️ Slice of Life</option>
                  <option value="isekai">🚚 Isekai Adventure</option>
                  <option value="fantasy">🧙 Fantasy & Magic</option>
                  <option value="mystery">🔍 Mystery & Suspense</option>
                  <option value="comedy">👃 Slapstick Comedy</option>
                </select>
              </div>

              <button
                onClick={() => void handleStart()}
                disabled={busy}
                className="btn-lantern w-full py-2.5 text-xs font-bold"
              >
                <Dices size={15} /> {busy ? 'Generating Card…' : 'Generate 5x5 Bingo Board'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 py-8 text-center">
            <p className="text-4xl" aria-hidden>🌸</p>
            <div>
              <p className="font-bold text-paper">Waiting for the host to start Bingo</p>
              <p className="mt-1 text-xs text-paper/60 max-w-xs mx-auto">
                The room host selects the game mode and trope category. Once started, your 5x5 card will appear automatically.
              </p>
            </div>
          </div>
        )
      )}

      {/* Active or Completed Game State */}
      {game && (
        <BingoGameView
          game={game}
          board={board}
          marks={marks}
          linesCount={linesCount}
          hasBingo={hasBingo}
          celebrating={celebrating}
          winnerDisplay={winnerDisplay}
          isHost={isHost}
          busy={busy}
          onToggleSquare={(idx) => void toggleSquare(idx)}
          onReset={() => void handleReset()}
        />
      )}
    </div>
  );
}
