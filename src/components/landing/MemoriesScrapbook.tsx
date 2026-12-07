import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Scroll, Sparkles } from 'lucide-react';
import type { HistoryItem } from '../../lib/storage';

const POLAROID_MEMORIES = [
  {
    id: 'm1',
    title: '“Opening theme sync hit at midnight”',
    time: '01:28',
    author: 'Hana · Saved Moment',
    surface: 'bg-[#FDF0EB]',
    tagBg: 'bg-[#F6C6B8]',
    tilt: '-rotate-2 hover:rotate-0',
    art: '🌙 ⛩️',
  },
  {
    id: 'm2',
    title: '“Everyone froze during the cliffhanger reveal”',
    time: '19:44',
    author: 'Ren · Bingo Winner',
    surface: 'bg-[#EEF5F1]',
    tagBg: 'bg-[#C9DCD2]',
    tilt: 'rotate-1 hover:rotate-0',
    art: '✨ 🍡',
  },
  {
    id: 'm3',
    title: '“Ending credits acoustic version”',
    time: '23:12',
    author: 'Kai · Shared Watchlist',
    surface: 'bg-[#F2EFFB]',
    tagBg: 'bg-[#D9D0F0]',
    tilt: '-rotate-1 hover:rotate-0',
    art: '🎧 🌸',
  },
];

const EMA_STYLES = [
  {
    id: 'hinoki',
    name: 'Hinoki (Cypress)',
    bg: 'bg-[#F4DFC2]',
    border: 'border-[#c79968]',
    cord: 'bg-[#df5a8b]',
    wish: 'May our weekly anime marathon never lose momentum!',
    from: 'Hana',
  },
  {
    id: 'sakura',
    name: 'Sakura (Rosewood)',
    bg: 'bg-[#FBE2E8]',
    border: 'border-[#de99af]',
    cord: 'bg-[#f59e3f]',
    wish: 'Saving Episode 12 for Friday snacks together.',
    from: 'Mina',
  },
  {
    id: 'matsu',
    name: 'Matsu (Pine)',
    bg: 'bg-[#DCECE3]',
    border: 'border-[#8ab49d]',
    cord: 'bg-[#e07a5f]',
    wish: 'Thank you for introducing us to this hidden gem!',
    from: 'Ren',
  },
  {
    id: 'kuro',
    name: 'Kuro (Lacquer)',
    bg: 'bg-[#343044]',
    border: 'border-[#F4D98D]',
    cord: 'bg-[#F6C6B8]',
    wish: 'Season 2 predictions locked in — zero regrets.',
    from: 'Kai',
    dark: true,
  },
] as const;

/**
 * Cozy scrapbook & Ema keepsakes section on Warm Cream/Coral pastel backdrop.
 * Displays real localStorage watch history when present.
 */
export function MemoriesScrapbook({ history }: { history: HistoryItem[] }) {
  const [emaIdx, setEmaIdx] = useState(0);
  const currentEma = EMA_STYLES[emaIdx];

  return (
    <section
      aria-labelledby="memories-heading"
      className="border-t border-[#343044]/10 bg-gradient-to-b from-[#FFF4E8] via-[#FDF0EB] to-[#FFF4E8] py-16 text-[#343044] sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
          {/* Left: Polaroid Scrapbook Stack */}
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#F6C6B8]/70 px-3.5 py-1 text-xs font-extrabold text-[#343044]">
              Memories &amp; Social Keepsakes
            </span>
            <h2
              id="memories-heading"
              className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#343044] sm:text-4xl"
            >
              Hold onto the laughs, screams, and late-night wishes.
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#56506B]">
              Watch nights aren’t just the video stream. Bookmark favorite moments cleanly alongside
              a shared Ema wish board you can customize inside every room.
            </p>

            {/* Polaroid Cards Grid */}
            <div className="mt-7 grid gap-4 sm:grid-cols-3">
              {POLAROID_MEMORIES.map((mem) => (
                <div
                  key={mem.id}
                  className={`group rounded-2xl border-2 border-[#343044]/12 bg-[#FFFAF4] p-3 pb-4 shadow-[0_14px_30px_-18px_rgba(52,48,68,0.28)] transition duration-300 motion-reduce:rotate-0 motion-reduce:transform-none ${mem.tilt}`}
                >
                  {/* Simulated Polaroid Snapshot Window */}
                  <div className={`flex h-24 flex-col justify-between rounded-xl border border-[#343044]/10 p-2.5 ${mem.surface}`}>
                    <div className="flex items-center justify-between text-[10px] font-bold">
                      <span className={`tabular-nums rounded-full px-2 py-0.5 text-[#343044] ${mem.tagBg}`}>
                        {mem.time}
                      </span>
                      <Bookmark size={12} className="text-[#343044]/70" aria-hidden="true" />
                    </div>
                    <p className="text-center text-lg" aria-hidden="true">
                      {mem.art}
                    </p>
                  </div>
                  <p className="mt-2.5 font-display text-xs font-bold leading-snug text-[#343044]">
                    {mem.title}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-[#56506B]">{mem.author}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Interactive Wooden Ema Wish Board Preview */}
          <div className="lg:col-span-5">
            <div className="rounded-[2rem] border-2 border-[#343044]/12 bg-[#FFFAF4] p-6 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.25)]">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-sm font-extrabold text-[#343044]">
                  <Scroll size={17} className="text-[#a35c4b]" aria-hidden="true" />
                  <span>Ema Wish Plaque Demo</span>
                </div>
                <span className="rounded-full bg-[#F4D98D]/65 px-2.5 py-0.5 text-[11px] font-extrabold text-[#343044]">
                  Wood Finish
                </span>
              </div>

              {/* Stylized Pentagon Shrine Plaque Preview */}
              <div className="mt-5 flex flex-col items-center">
                <div className={`h-5 w-1.5 rounded-full ${currentEma.cord}`} aria-hidden="true" />
                <div
                  className={`w-full rounded-2xl border-2 px-5 py-6 text-center shadow-inner transition-colors duration-300 ${
                    currentEma.bg
                  } ${currentEma.border} ${'dark' in currentEma && currentEma.dark ? 'text-[#FFF4E8]' : 'text-[#343044]'}`}
                >
                  <p className="text-[11px] font-extrabold uppercase tracking-wider opacity-75">
                    {currentEma.name}
                  </p>
                  <p className="mt-2 font-display text-lg font-bold leading-snug">
                    “{currentEma.wish}”
                  </p>
                  <p className="mt-3 text-xs font-bold opacity-80">— {currentEma.from}</p>
                </div>
              </div>

              {/* Wood Theme Switcher */}
              <div
                className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4"
                role="group"
                aria-label="Preview Ema wood finish"
              >
                {EMA_STYLES.map((style, idx) => (
                  <button
                    key={style.id}
                    type="button"
                    aria-pressed={idx === emaIdx}
                    onClick={() => setEmaIdx(idx)}
                    className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-bold transition active:scale-95 ${
                      idx === emaIdx
                        ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                        : 'border-[#343044]/15 bg-[#FFF4E8] text-[#343044] hover:border-[#343044]/35'
                    }`}
                  >
                    {style.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Real Saved Watch History Shelf on This Device */}
        {history.length > 0 && (
          <div className="mt-12 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-[#c87d32]" aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-[#343044]">
                  Recently watched on this browser
                </h3>
              </div>
              <Link
                to="/start?mode=create"
                className="text-xs font-extrabold text-[#343044] underline decoration-[#F6C6B8] decoration-2 underline-offset-4 hover:text-[#6b3b34]"
              >
                Open another room
              </Link>
            </div>
            <ul className="mt-4 flex flex-wrap gap-2.5">
              {history.map((item) => (
                <li
                  key={item.title}
                  className="inline-flex items-center gap-2 rounded-full border border-[#343044]/12 bg-[#FFF4E8] px-3.5 py-1.5 text-xs font-bold text-[#343044]"
                >
                  <span>{item.title}</span>
                  <span className="tabular-nums font-medium text-[#56506B]">
                    {new Date(item.at).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
