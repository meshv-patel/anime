import { useState } from 'react';
import { MonitorUp, Sparkles, Users, Volume2 } from 'lucide-react';

const DESK_MOODS = [
  {
    id: 'hype',
    emoji: '🔥',
    label: 'Boss fight night',
    caption: 'Live tab audio + group reactions',
    pillBg: 'bg-[#F6C6B8]/45 border-[#e8a896]',
  },
  {
    id: 'cozy',
    emoji: '🌸',
    label: 'Slice-of-life marathon',
    caption: 'Warm tea, soft chat & watchlist queue',
    pillBg: 'bg-[#D9D0F0]/55 border-[#beb0e8]',
  },
  {
    id: 'chaos',
    emoji: '😭',
    label: 'Season finale feels',
    caption: 'Fullscreen floating reactions & saved moments',
    pillBg: 'bg-[#F4D98D]/55 border-[#dfc06c]',
  },
] as const;

const FRIENDS = [
  { name: 'Hana', badge: 'Host', ring: 'bg-[#F6C6B8]', initial: '🦊' },
  { name: 'Ren', badge: 'Voice', ring: 'bg-[#C9DCD2]', initial: '🍵' },
  { name: 'Kai', badge: 'Ready', ring: 'bg-[#D9D0F0]', initial: '🍙' },
];

/**
 * Playful interactive focal centerpiece for Hero.
 * Lets visitors click episode moods and reaction stickers with zero network setup.
 */
export function HeroCozyDesk() {
  const [moodIdx, setMoodIdx] = useState(0);
  const [sparkCount, setSparkCount] = useState(3);
  const activeMood = DESK_MOODS[moodIdx];

  return (
    <div className="relative mx-auto w-full max-w-lg lg:max-w-none">
      {/* Subtle layered pastel shapes behind desk card */}
      <div
        aria-hidden="true"
        className="pastel-float-slow pointer-events-none absolute -right-4 -top-6 h-40 w-40 rounded-full bg-[#F4D98D]/45 sm:h-52 sm:w-52"
      />
      <div
        aria-hidden="true"
        className="pastel-float-alt pointer-events-none absolute -bottom-6 -left-4 h-36 w-36 rounded-[2.2rem] bg-[#C9DCD2]/55 sm:h-44 sm:w-44"
      />

      {/* Main Cozy Watch Card */}
      <div className="relative overflow-hidden rounded-[2rem] border-2 border-[#343044]/12 bg-[#FFFAF4] p-5 shadow-[0_24px_60px_-24px_rgba(52,48,68,0.22)] sm:p-6">
        {/* Top paper-tape accent + status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#343044]/10 bg-[#FFF4E8] px-3 py-1 text-xs font-bold text-[#343044]">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span>Private Watch Room Preview</span>
          </div>

          <button
            type="button"
            onClick={() => setSparkCount((c) => c + 1)}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#343044]/12 bg-[#D9D0F0]/55 px-3 py-1 text-xs font-extrabold text-[#343044] transition hover:-translate-y-0.5 hover:bg-[#D9D0F0]/85 active:scale-95"
            aria-label={`Send a cheer reaction (currently ${sparkCount})`}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>Cheer · {sparkCount}</span>
          </button>
        </div>

        {/* Mini Screen Frame */}
        <div className="relative mt-4 overflow-hidden rounded-2xl border border-[#343044]/15 bg-[#343044] p-4 text-[#FFF4E8]">
          {/* Subtle cozy interior gradient (sunset sky inside screen) */}
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-85"
            style={{
              background:
                'radial-gradient(circle at 78% 26%, rgba(244, 217, 141, 0.36), transparent 46%), radial-gradient(circle at 22% 85%, rgba(246, 198, 184, 0.25), transparent 52%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4D98D] px-2.5 py-0.5 font-extrabold text-[#343044]">
              <MonitorUp size={12} aria-hidden="true" />
              Screen Shared
            </span>
            <span className="inline-flex items-center gap-1 text-[#FFF4E8]/80">
              <Volume2 size={13} aria-hidden="true" />
              Tab Audio On
            </span>
          </div>

          {/* Minimal stylized sakura evening frame inside player */}
          <div className="relative z-10 my-4 flex h-32 items-end justify-between rounded-xl border border-white/10 bg-[#262235]/80 p-3.5 sm:h-36">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#F4D98D]">
                {activeMood.label}
              </p>
              <p className="mt-0.5 font-display text-lg font-bold text-[#FFF4E8] sm:text-xl">
                Friday Episode Club
              </p>
              <p className="mt-1 text-xs text-[#FFF4E8]/75">{activeMood.caption}</p>
            </div>
            <span
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-[#343044]/90 text-2xl shadow-inner"
              aria-hidden="true"
            >
              {activeMood.emoji}
            </span>
          </div>

          {/* Friend Presence Row */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {FRIENDS.map((friend) => (
                <div
                  key={friend.name}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 py-0.5 pl-1 pr-2.5"
                >
                  <span
                    className={`grid h-5 w-5 place-items-center rounded-full text-xs ${friend.ring}`}
                    aria-hidden="true"
                  >
                    {friend.initial}
                  </span>
                  <span className="font-semibold text-[#FFF4E8]">{friend.name}</span>
                </div>
              ))}
            </div>
            <span className="hidden items-center gap-1 text-[#FFF4E8]/70 sm:inline-flex">
              <Users size={13} aria-hidden="true" />
              Synced
            </span>
          </div>
        </div>

        {/* Interactive Mood Selector Bar */}
        <div className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#56506B]">
            Tap a night mood
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Preview night mood">
            {DESK_MOODS.map((mood, idx) => {
              const selected = idx === moodIdx;
              return (
                <button
                  key={mood.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setMoodIdx(idx)}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-2xl border px-2 py-2 text-center text-xs font-bold text-[#343044] transition active:scale-95 ${
                    selected
                      ? `${mood.pillBg} shadow-sm`
                      : 'border-[#343044]/10 bg-[#FFF4E8]/70 hover:border-[#343044]/25 hover:bg-[#FFF4E8]'
                  }`}
                >
                  <span className="text-base" aria-hidden="true">
                    {mood.emoji}
                  </span>
                  <span className="line-clamp-1 text-[11px]">{mood.label.split(' ')[0]}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
