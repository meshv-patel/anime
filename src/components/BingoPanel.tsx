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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] px-3.5 py-2.5">
        {board ? (
          <span className="text-xs font-bold text-[#343044]">
            Lines Completed: <span className="text-sm font-extrabold text-[#343044] tabular-nums">{linesCount}</span> / 12
          </span>
        ) : (
          <span className="text-xs font-bold text-[#56506B]">
            {game.status === 'completed' ? 'Round Complete' : 'Preparing Card'}
          </span>
        )}
        {hasBingo && board && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#C9DCD2] px-2.5 py-0.5 text-xs font-extrabold text-[#1F4B38]">
            <Award size={13} aria-hidden="true" /> BINGO!
          </span>
        )}
        {game.status === 'completed' && (
          <span className="text-xs font-bold text-[#9F3A38]">
            Winner: {winnerDisplay} 🎉
          </span>
        )}
      </div>

      {game.status === 'completed' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F4D98D] bg-[#F4D98D]/35 p-3 text-xs">
          <span className="font-semibold text-[#343044]">
            {isHost ? 'Round finished! Ready for another card?' : 'Round finished! Waiting for the host to start a new round.'}
          </span>
          {isHost && (
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="btn min-h-[34px] bg-[#343044] !px-3.5 !py-1.5 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              <RefreshCw size={13} className={busy ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
              <span>{busy ? 'Resetting…' : 'Play Again'}</span>
            </button>
          )}
        </div>
      )}

      {/* Celebration Banner */}
      {celebrating && (
        <div className="rounded-2xl border border-[#F4D98D] bg-[#F4D98D]/45 p-3 text-center font-display text-sm font-extrabold text-[#343044] shadow-sm">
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
                  className={`group relative flex aspect-square flex-col items-center justify-center rounded-xl border p-1 text-center transition-all duration-150 focus-visible:outline-2 focus-visible:outline-[#343044] motion-reduce:transition-none ${
                    isFree
                      ? 'border-[#343044]/20 bg-[#F4D98D]/55 text-[#343044]'
                      : isMarked
                        ? 'border-[#343044]/25 bg-[#F6C6B8]/60 text-[#343044]'
                        : 'border-[#343044]/12 bg-[#FFF4E8] text-[#343044] hover:border-[#343044]/35 hover:bg-[#D9D0F0]/30 disabled:opacity-55'
                  }`}
                >
                  {isMarked && (
                    <span className="absolute right-1 top-1 text-[#343044]">
                      <Check size={11} strokeWidth={3} aria-hidden="true" />
                    </span>
                  )}
                  <span className="line-clamp-3 text-[10px] leading-tight font-semibold sm:text-[11px]">
                    {trope.text}
                  </span>
                  {isFree && (
                    <span className="mt-0.5 rounded bg-[#343044] px-1 text-[8px] font-bold uppercase text-[#F4D98D]">
                      Free
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-center text-[11px] text-[#56506B]">
            Click squares as tropes occur in the anime. Form any row, column, or diagonal to score Bingo!
          </p>
        </>
      ) : (
        <div className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-5 text-center text-xs text-[#56506B]">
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#343044]/10 pb-3">
        <div>
          <h3 className="flex items-center gap-2 font-display text-base font-extrabold text-[#343044]">
            <Sparkles size={17} className="text-[#946200]" aria-hidden="true" /> Anime Bingo
          </h3>
          <p className="text-xs text-[#56506B]">
            {game
              ? `${game.mode === 'cooperative' ? '🤝 Co-op Mode' : '⚔️ Competitive Mode'} · ${game.category.toUpperCase()}`
              : 'Spot anime tropes as they happen on screen!'}
          </p>
        </div>

        {game && isHost && (
          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={busy}
            className="icon-btn !h-9 !w-9 border border-[#343044]/15 bg-[#FFF4E8] text-[#343044] hover:border-[#F6C6B8] hover:bg-[#F6C6B8]/35 disabled:opacity-40"
            title="Reset Bingo Game"
            aria-label="Reset Bingo Game"
          >
            <RefreshCw size={15} className={busy ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 px-3 py-2 text-xs font-medium text-[#9F3A38]">
          {formatUserFriendlyError(error)}
        </p>
      )}

      {/* No Active Game State */}
      {!game && (
        isHost ? (
          <div className="space-y-4 py-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#343044]/10 bg-[#F4D98D]/45 text-2xl" aria-hidden="true">
              🌸
            </div>
            <div>
              <p className="font-display text-base font-bold text-[#FFF4E8]">No active Bingo game</p>
              <p className="mt-1 text-xs text-[#FFF4E8]/60">Choose a game mode and start a new 5x5 anime bingo card.</p>
            </div>

            <div className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-4 text-left">
              <div>
                <label className="text-xs font-bold text-[#343044]">Game Mode</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setMode('cooperative')}
                    className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                      mode === 'cooperative'
                        ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                        : 'border-[#343044]/15 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/35'
                    }`}
                  >
                    <Users size={14} aria-hidden="true" /> Cooperative
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setMode('competitive')}
                    className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                      mode === 'competitive'
                        ? 'border-[#343044] bg-[#F6C6B8] text-[#343044]'
                        : 'border-[#343044]/15 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/35'
                    }`}
                  >
                    <Award size={14} aria-hidden="true" /> Competitive
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="bingo-category" className="text-xs font-bold text-[#343044]">Trope Category</label>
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
                type="button"
                onClick={() => void handleStart()}
                disabled={busy}
                className="btn min-h-[42px] w-full bg-[#343044] py-2.5 text-xs font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
              >
                <Dices size={15} className="text-[#F4D98D]" aria-hidden="true" /> {busy ? 'Generating Card…' : 'Generate 5x5 Bingo Board'}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-8 text-center">
            <p className="text-3xl" aria-hidden="true">🌸</p>
            <div>
              <p className="font-display font-bold text-[#343044]">Waiting for the host to start Bingo</p>
              <p className="mx-auto mt-1 max-w-xs text-xs text-[#56506B]">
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
