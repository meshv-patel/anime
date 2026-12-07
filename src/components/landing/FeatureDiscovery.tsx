import { useState } from 'react';
import {
  Bookmark,
  Check,
  Dices,
  Eye,
  EyeOff,
  ListVideo,
  Mic,
  MicOff,
  MonitorUp,
  Video,
} from 'lucide-react';

const WATCHLIST_DEMO = [
  { id: 'frieren', title: 'Frieren: Beyond Journey’s End', ep: 'Ep. 18' },
  { id: 'apothecary', title: 'The Apothecary Diaries', ep: 'Ep. 12' },
  { id: 'dandadan', title: 'DAN DA DAN', ep: 'Ep. 04' },
] as const;

const WATCH_STATUSES = ['Planned', 'Watching', 'Done'] as const;

const BINGO_TILES = [
  'Rooftop Confess',
  'Sakura Petal Shot',
  'OP Goes Hard',
  'Bento Lunch Scene',
  'FREE · Tea Time',
  'Plot Twist Gaze',
  'Beach / Festival',
  'Training Arc',
  'Cliffhanger Ending',
];

/**
 * Interactive Feature Discovery section with tailored micro-interactions
 * across all core Watch Room features (no live room or WebRTC initialization).
 */
export function FeatureDiscovery() {
  // 1. Screen share mode preview
  const [sourceMode, setSourceMode] = useState<'screen' | 'video'>('screen');
  // 2. Voice mic preview toggle
  const [micActive, setMicActive] = useState(true);
  // 3. Watchlist interactive status cycler
  const [statuses, setStatuses] = useState<Record<string, number>>({
    frieren: 1,
    apothecary: 0,
    dandadan: 2,
  });
  // 4. Saved moments bookmark demo
  const [savedBookmarked, setSavedBookmarked] = useState(false);
  // 5. Mini 3x3 Bingo interactive card (center tile 4 starts marked)
  const [bingoMarks, setBingoMarks] = useState<number[]>([0, 4]);
  // 6. Spoiler protection interactive toggle
  const [spoilerRevealed, setSpoilerRevealed] = useState(false);

  const cycleWatchStatus = (id: string) => {
    setStatuses((prev) => ({ ...prev, [id]: ((prev[id] ?? 0) + 1) % WATCH_STATUSES.length }));
  };

  const toggleBingoTile = (index: number) => {
    if (index === 4) return; // Center Free space stays marked
    setBingoMarks((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index]
    );
  };

  const hasMiniLine =
    ([0, 1, 2].every((i) => bingoMarks.includes(i)) ||
      [3, 4, 5].every((i) => bingoMarks.includes(i)) ||
      [6, 7, 8].every((i) => bingoMarks.includes(i)) ||
      [0, 3, 6].every((i) => bingoMarks.includes(i)) ||
      [1, 4, 7].every((i) => bingoMarks.includes(i)) ||
      [2, 5, 8].every((i) => bingoMarks.includes(i)) ||
      [0, 4, 8].every((i) => bingoMarks.includes(i)) ||
      [2, 4, 6].every((i) => bingoMarks.includes(i)));

  return (
    <section
      id="explore"
      aria-labelledby="discover-heading"
      className="border-y border-[#343044]/10 bg-gradient-to-b from-[#FFFAF4] via-[#F7F1FA] to-[#FFF4E8] py-16 text-[#343044] sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#D9D0F0]/70 px-3.5 py-1 text-xs font-extrabold text-[#343044]">
              Discover Anime Together
            </span>
            <h2
              id="discover-heading"
              className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#343044] sm:text-4xl"
            >
              Play with every tool your watch room unlocks.
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[#56506B]">
            Try the interactive cards below to preview screen sharing, voice room audio, watchlists,
            saved moments, bingo, and cozy cam chat.
          </p>
        </div>

        {/* Varied Interactive Bento Cards */}
        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-12">
          {/* Card 1: Screen Sharing + Video Source */}
          <article className="group flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#FFFAF4] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.28)] transition hover:-translate-y-1 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F6C6B8]/65 text-[#343044]">
                    <MonitorUp size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-bold">Watch Together via Screen Share</h3>
                </div>
                <div
                  role="group"
                  aria-label="Playback source example"
                  className="inline-flex rounded-full border border-[#343044]/12 bg-[#FFF4E8] p-1"
                >
                  {(['screen', 'video'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={sourceMode === mode}
                      onClick={() => setSourceMode(mode)}
                      className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-bold transition ${
                        sourceMode === mode
                          ? 'bg-[#343044] text-[#FFF4E8]'
                          : 'text-[#56506B] hover:text-[#343044]'
                      }`}
                    >
                      {mode === 'screen' ? 'Screen + Audio' : 'Direct MP4 / HLS'}
                    </button>
                  ))}
                </div>
              </div>

              <p className="mt-3 text-sm leading-relaxed text-[#56506B]">
                Share an anime browser tab or application window with live system audio directly inside
                the theater stage, or switch to synced MP4, HLS, and local video files.
              </p>
            </div>

            <div className="mt-5 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-4">
              {sourceMode === 'screen' ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#7b4337]">
                      Recommended Mode
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#343044]">
                      Zero file uploads — friends see what your browser plays cleanly.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#C9DCD2] px-3 py-1 text-xs font-extrabold text-[#343044]">
                    Host Controls Stage
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#534678]">
                      Synchronized Player
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-[#343044]">
                      Play, pause, seek, and late-join catch-up stay gently synchronized.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#D9D0F0] px-3 py-1 text-xs font-extrabold text-[#343044]">
                    3-2-1 Countdown
                  </span>
                </div>
              )}
            </div>
          </article>

          {/* Card 2: Voice Chat */}
          <article className="flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#EEF5F1] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.25)] transition hover:-translate-y-1 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#C9DCD2] text-[#343044]">
                    <Mic size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-bold">Cozy Voice Chat</h3>
                </div>
                <button
                  type="button"
                  aria-pressed={micActive}
                  onClick={() => setMicActive((v) => !v)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                    micActive
                      ? 'bg-[#343044] text-[#FFF4E8]'
                      : 'border border-[#343044]/20 bg-[#FFFAF4] text-[#343044]'
                  }`}
                >
                  {micActive ? <Mic size={13} aria-hidden="true" /> : <MicOff size={13} aria-hidden="true" />}
                  <span>{micActive ? 'Mic Live (Demo)' : 'Muted (Demo)'}</span>
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#45544d]">
                Hop on voice right inside your browser tab with persistent audio receivers that keep
                playing smoothly even when you expand into fullscreen.
              </p>
            </div>

            {/* Interactive mock voice bars */}
            <div className="mt-5 flex items-center justify-between rounded-2xl border border-[#343044]/10 bg-[#FFFAF4]/80 px-4 py-3">
              <span className="text-xs font-bold text-[#343044]">
                {micActive ? 'Hana & Ren listening…' : 'Voice paused quietly'}
              </span>
              <div className="flex items-end gap-1" aria-hidden="true">
                {[10, 18, 13, 22, 15, 9].map((h, i) => (
                  <span
                    key={i}
                    className={`w-1.5 rounded-full transition-all duration-300 ${
                      micActive ? 'bg-[#343044]' : 'bg-[#343044]/25'
                    }`}
                    style={{ height: micActive ? `${h}px` : '6px' }}
                  />
                ))}
              </div>
            </div>
          </article>

          {/* Card 3: Watchlist Queue Cycler */}
          <article className="flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#FFFAF4] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.25)] transition hover:-translate-y-1 lg:col-span-5">
            <div>
              <div className="inline-flex items-center gap-2.5">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F4D98D]/75 text-[#343044]">
                  <ListVideo size={20} aria-hidden="true" />
                </span>
                <h3 className="font-display text-xl font-bold">Shared Watchlist</h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#56506B]">
                Plan your next season together. Tap any show below to cycle its status cleanly.
              </p>
            </div>

            <ul className="mt-4 space-y-2">
              {WATCHLIST_DEMO.map((anime) => {
                const statusIdx = statuses[anime.id] ?? 0;
                const label = WATCH_STATUSES[statusIdx];
                const badgeCls =
                  statusIdx === 1
                    ? 'bg-[#F4D98D] text-[#343044]'
                    : statusIdx === 2
                      ? 'bg-[#C9DCD2] text-[#343044]'
                      : 'bg-[#D9D0F0]/70 text-[#343044]';
                return (
                  <li key={anime.id}>
                    <button
                      type="button"
                      onClick={() => cycleWatchStatus(anime.id)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-3.5 py-2 text-left transition hover:border-[#343044]/30 active:scale-[0.99]"
                    >
                      <span className="min-w-0 truncate text-xs font-bold text-[#343044]">
                        {anime.title} <span className="font-normal text-[#56506B]">· {anime.ep}</span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${badgeCls}`}>
                        {label}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </article>

          {/* Card 4: Interactive Mini Anime Bingo & Predictions */}
          <article className="flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#F2EFFB] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.25)] transition hover:-translate-y-1 lg:col-span-7">
            <div className="grid gap-5 sm:grid-cols-[1.1fr_1fr] sm:items-center">
              <div>
                <div className="inline-flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#D9D0F0] text-[#343044]">
                    <Dices size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-bold">Anime Bingo &amp; Predictions</h3>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#4f4868]">
                  Tap tropes as they happen on 5×5 co-op or competitive cards, and lock in spoiler-safe
                  episode predictions before the twist drops.
                </p>
                <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#343044]/12 bg-[#FFFAF4] px-3.5 py-1.5 text-xs font-extrabold text-[#343044]">
                  {hasMiniLine ? (
                    <>
                      <Check size={14} className="text-emerald-600" aria-hidden="true" />
                      <span>Bingo Line Completed!</span>
                    </>
                  ) : (
                    <span>Tap any square on the mini board →</span>
                  )}
                </div>
              </div>

              {/* Interactive Mini 3x3 Preview Board */}
              <div
                className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#343044]/12 bg-[#FFFAF4] p-2.5"
                role="group"
                aria-label="Mini anime bingo preview"
              >
                {BINGO_TILES.map((tile, idx) => {
                  const marked = bingoMarks.includes(idx);
                  return (
                    <button
                      key={tile}
                      type="button"
                      aria-pressed={marked}
                      onClick={() => toggleBingoTile(idx)}
                      className={`flex min-h-[54px] items-center justify-center rounded-xl border p-1.5 text-center text-[10px] font-bold leading-tight transition active:scale-95 ${
                        marked
                          ? 'border-[#343044]/25 bg-[#F6C6B8]/70 text-[#343044]'
                          : 'border-[#343044]/10 bg-[#FFF4E8] text-[#56506B] hover:border-[#343044]/25 hover:text-[#343044]'
                      }`}
                    >
                      <span>{tile}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </article>

          {/* Card 5: Saved Moments */}
          <article className="flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#FDF0EB] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.25)] transition hover:-translate-y-1 lg:col-span-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#F6C6B8] text-[#343044]">
                    <Bookmark size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-bold">Saved Moments</h3>
                </div>
                <button
                  type="button"
                  aria-pressed={savedBookmarked}
                  onClick={() => setSavedBookmarked((v) => !v)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                    savedBookmarked
                      ? 'bg-[#343044] text-[#FFF4E8]'
                      : 'border border-[#343044]/20 bg-[#FFFAF4] text-[#343044] hover:bg-[#FFF4E8]'
                  }`}
                >
                  <Bookmark size={13} aria-hidden="true" />
                  <span>{savedBookmarked ? 'Moment Saved · 14:22' : 'Bookmark 14:22'}</span>
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#5c4743]">
                Drop timestamped notes during great scenes so anyone can jump back to the exact moment
                after the credits roll.
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#343044]/10 bg-[#FFFAF4]/85 px-4 py-3 text-xs font-semibold text-[#343044]">
              <span>
                {savedBookmarked
                  ? '📌 Pinned: “Best sakuga cut of the arc”'
                  : 'Example: “Wait for that guitar solo…”'}
              </span>
              <span className="tabular-nums rounded-lg bg-[#F4D98D]/65 px-2 py-0.5 font-extrabold">
                14:22
              </span>
            </div>
          </article>

          {/* Card 6: Webcam, Chat & Spoiler Safety */}
          <article className="flex flex-col justify-between rounded-[1.75rem] border border-[#343044]/12 bg-[#FFFAF4] p-6 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.25)] transition hover:-translate-y-1 lg:col-span-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[#D9D0F0]/80 text-[#343044]">
                    <Video size={20} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-xl font-bold">Webcam &amp; Spoiler-Safe Social</h3>
                </div>
                <button
                  type="button"
                  aria-pressed={spoilerRevealed}
                  onClick={() => setSpoilerRevealed((v) => !v)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#343044]/15 bg-[#FFF4E8] px-3.5 py-1.5 text-xs font-extrabold text-[#343044] transition hover:bg-[#D9D0F0]/40 active:scale-95"
                >
                  {spoilerRevealed ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                  <span>{spoilerRevealed ? 'Hide Spoiler' : 'Reveal Spoiler'}</span>
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#56506B]">
                Toggle lightweight webcam tiles alongside optional chat toast overlays in fullscreen —
                and cloak manga spoilers with one tap.
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-[#C9DCD2]" aria-hidden="true">
                  🍡
                </span>
                <span className="font-bold text-[#343044]">Mina:</span>
                <span
                  className={`rounded-lg px-2 py-0.5 transition ${
                    spoilerRevealed
                      ? 'bg-[#D9D0F0]/45 font-medium text-[#343044]'
                      : 'bg-[#343044] font-semibold text-[#FFF4E8]/90'
                  }`}
                >
                  {spoilerRevealed ? 'Notice who walks through the gate!' : 'Spoiler hidden — tap Reveal'}
                </span>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
