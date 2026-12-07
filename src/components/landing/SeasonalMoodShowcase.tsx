import { useState } from 'react';

type LandingSeason = 'spring' | 'summer' | 'autumn' | 'winter';

interface SeasonShowcaseMeta {
  id: LandingSeason;
  name: string;
  japanese: string;
  tagline: string;
  description: string;
  sectionBg: string;
  cardBg: string;
  pillBg: string;
  accentSwatch: string;
  detailChips: string[];
  motif: string;
}

const LANDING_SEASONS: Record<LandingSeason, SeasonShowcaseMeta> = {
  spring: {
    id: 'spring',
    name: 'Spring',
    japanese: 'Haru · 春',
    tagline: 'Sakura petals & warm blossom tea',
    description:
      'Soft pink coral petals drift lightly across warm blossom tones — gentle, airy, and bright without pulling focus off the video player.',
    sectionBg: 'from-[#FFF4E8] via-[#FDECE7] to-[#FFF4E8]',
    cardBg: 'bg-[#FFFAF4] border-[#F6C6B8]',
    pillBg: 'bg-[#F6C6B8]',
    accentSwatch: '#F6C6B8',
    detailChips: ['Cherry blossom drift', 'Blossom pink rim', 'Daydream cozy feel'],
    motif: '🌸',
  },
  summer: {
    id: 'summer',
    name: 'Summer',
    japanese: 'Natsu · 夏',
    tagline: 'Fūrin breeze & warm festival twilight',
    description:
      'Muted sage greens meet soft golden sunlight and firefly sparkle hints, pairing smoothly with the Edo wind-chime audio inside rooms.',
    sectionBg: 'from-[#FFF4E8] via-[#E8F2EC] to-[#FFF4E8]',
    cardBg: 'bg-[#F7FCF9] border-[#C9DCD2]',
    pillBg: 'bg-[#C9DCD2]',
    accentSwatch: '#C9DCD2',
    detailChips: ['Sage breeze palette', 'Firefly light hints', 'Fūrin chime pairing'],
    motif: '🎐',
  },
  autumn: {
    id: 'autumn',
    name: 'Autumn',
    japanese: 'Aki · 秋',
    tagline: 'Golden maple leaves & late tea evenings',
    description:
      'Buttery yellow warmth blends with toasted peach leaves for cozy rainy-afternoon binges and marathon weekends.',
    sectionBg: 'from-[#FFF4E8] via-[#FBF0D9] to-[#FFF4E8]',
    cardBg: 'bg-[#FFFCF4] border-[#F4D98D]',
    pillBg: 'bg-[#F4D98D]',
    accentSwatch: '#F4D98D',
    detailChips: ['Butter amber glow', 'Momiji maple accents', 'Warm sweater energy'],
    motif: '🍁',
  },
  winter: {
    id: 'winter',
    name: 'Winter',
    japanese: 'Fuyu · 冬',
    tagline: 'Quiet drifting snow & lavender frost',
    description:
      'Soft lavender twilight and frosted cream surfaces keep watch nights crisp, peaceful, and calm around a warm lamp.',
    sectionBg: 'from-[#FFF4E8] via-[#ECE7F8] to-[#FFF4E8]',
    cardBg: 'bg-[#FAF9FE] border-[#D9D0F0]',
    pillBg: 'bg-[#D9D0F0]',
    accentSwatch: '#D9D0F0',
    detailChips: ['Soft lavender mist', 'Quiet snow crystals', 'Warm indoor glow'],
    motif: '❄️',
  },
};

function SeasonIllustration({ season }: { season: LandingSeason }) {
  if (season === 'spring') {
    return (
      <svg viewBox="0 0 220 150" className="h-36 w-full" aria-hidden="true">
        <rect width="220" height="150" rx="20" fill="#FDF0EB" />
        <path d="M0 118 Q60 95 120 112 T220 105 V150 H0 Z" fill="#F6C6B8" opacity="0.55" />
        <path d="M18 34 Q82 42 135 76" stroke="#7c5660" strokeWidth="4.5" strokeLinecap="round" fill="none" />
        {[
          [56, 39, 1],
          [94, 52, 0.9],
          [130, 74, 1.05],
          [165, 58, 0.72],
          [184, 88, 0.65],
        ].map(([x, y, s], i) => (
          <g key={i} transform={`translate(${x}, ${y}) scale(${s})`}>
            {[0, 72, 144, 216, 288].map((r) => (
              <ellipse key={r} rx="4" ry="7.5" cy="-7" transform={`rotate(${r})`} fill="#F6C6B8" />
            ))}
            <circle r="2.5" fill="#F4D98D" />
          </g>
        ))}
      </svg>
    );
  }
  if (season === 'summer') {
    return (
      <svg viewBox="0 0 220 150" className="h-36 w-full" aria-hidden="true">
        <rect width="220" height="150" rx="20" fill="#EAF4EE" />
        <circle cx="164" cy="46" r="24" fill="#F4D98D" opacity="0.82" />
        <path d="M0 114 Q70 98 140 114 T220 108 V150 H0 Z" fill="#C9DCD2" />
        {/* Fūrin glass bell */}
        <line x1="88" y1="12" x2="88" y2="28" stroke="#343044" strokeWidth="2" />
        <path d="M72 52 C72 34, 79 28, 88 28 C97 28, 104 34, 104 52 Z" fill="#FFFFFF" fillOpacity="0.7" stroke="#343044" strokeWidth="2" />
        <rect x="82" y="58" width="12" height="32" rx="2" fill="#F6C6B8" stroke="#343044" strokeWidth="1.5" />
        <circle cx="145" cy="78" r="3" fill="#F4D98D" />
        <circle cx="52" cy="88" r="2.5" fill="#F4D98D" />
      </svg>
    );
  }
  if (season === 'autumn') {
    return (
      <svg viewBox="0 0 220 150" className="h-36 w-full" aria-hidden="true">
        <rect width="220" height="150" rx="20" fill="#FDF3DD" />
        <circle cx="64" cy="52" r="28" fill="#F6C6B8" opacity="0.65" />
        <path d="M0 116 Q75 94 148 116 T220 104 V150 H0 Z" fill="#F4D98D" opacity="0.7" />
        {/* Momiji stylized maple leaves */}
        {[
          [135, 58, 1.1, '#e07a5f'],
          [172, 82, 0.85, '#f59e3f'],
          [92, 84, 0.8, '#e07a5f'],
        ].map(([x, y, s, col], i) => (
          <path
            key={i}
            transform={`translate(${x}, ${y}) scale(${s})`}
            d="M0 -14 L3 -5 L11 -9 L6 -1 L15 0 L7 5 L11 11 L2 9 L0 18 L-2 9 L-11 11 L-7 5 L-15 0 L-6 -1 L-11 -9 L-3 -5 Z"
            fill={String(col)}
          />
        ))}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 220 150" className="h-36 w-full" aria-hidden="true">
      <rect width="220" height="150" rx="20" fill="#EFEBF9" />
      <circle cx="166" cy="48" r="22" fill="#FFF4E8" />
      <path d="M0 118 Q68 96 140 116 T220 106 V150 H0 Z" fill="#D9D0F0" opacity="0.85" />
      {[
        [52, 42],
        [88, 72],
        [124, 38],
        [146, 86],
        [68, 95],
      ].map(([cx, cy], i) => (
        <g key={i} transform={`translate(${cx}, ${cy})`} stroke="#343044" strokeOpacity="0.45" strokeWidth="1.8" strokeLinecap="round">
          <line x1="-6" y1="0" x2="6" y2="0" />
          <line x1="0" y1="-6" x2="0" y2="6" />
          <line x1="-4" y1="-4" x2="4" y2="4" />
          <line x1="-4" y1="4" x2="4" y2="-4" />
        </g>
      ))}
    </svg>
  );
}

/**
 * Interactive 4-season selector strictly scoped to this Landing section.
 * Intentionally does NOT read or overwrite global lib/season preference state.
 */
export function SeasonalMoodShowcase() {
  const [selected, setSelected] = useState<LandingSeason>('spring');
  const active = LANDING_SEASONS[selected];

  return (
    <section
      id="seasons"
      aria-labelledby="seasonal-heading"
      className={`bg-gradient-to-b ${active.sectionBg} py-16 text-[#343044] transition-colors duration-500 sm:py-20`}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl">
            <span className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-extrabold text-[#343044] ${active.pillBg}`}>
              Seasonal Atmosphere
            </span>
            <h2
              id="seasonal-heading"
              className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#343044] sm:text-4xl"
            >
              A room mood that shifts with Japan’s four seasons.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#56506B]">
              Try each season below to see the palette shift. Inside actual watch rooms, atmospheres
              auto-adjust when screens aren’t being shared.
            </p>
          </div>

          {/* Local Landing Season Selector */}
          <div
            role="radiogroup"
            aria-label="Preview landing seasonal palette"
            className="inline-flex flex-wrap gap-1.5 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] p-1.5 shadow-sm"
          >
            {(['spring', 'summer', 'autumn', 'winter'] as const).map((seasonId) => {
              const item = LANDING_SEASONS[seasonId];
              const isChecked = selected === seasonId;
              return (
                <button
                  key={seasonId}
                  type="button"
                  role="radio"
                  aria-checked={isChecked}
                  onClick={() => setSelected(seasonId)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-4 py-1.5 text-xs font-extrabold transition active:scale-95 ${
                    isChecked
                      ? 'bg-[#343044] text-[#FFF4E8] shadow-sm'
                      : 'text-[#56506B] hover:bg-[#FFF4E8] hover:text-[#343044]'
                  }`}
                >
                  <span aria-hidden="true">{item.motif}</span>
                  <span>{item.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Season Display Card */}
        <div
          className={`mt-8 grid items-center gap-6 rounded-[2rem] border-2 p-6 shadow-[0_18px_44px_-24px_rgba(52,48,68,0.22)] transition-colors duration-300 sm:p-8 lg:grid-cols-[1fr_280px] ${active.cardBg}`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-2xl" aria-hidden="true">
                {active.motif}
              </span>
              <span className="font-display text-2xl font-extrabold text-[#343044]">
                {active.name} · {active.japanese}
              </span>
              <span
                className="h-4 w-4 rounded-full border border-[#343044]/20"
                style={{ backgroundColor: active.accentSwatch }}
                aria-hidden="true"
              />
            </div>

            <p className="mt-2 font-display text-lg font-bold text-[#343044]/90">
              {active.tagline}
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#56506B]">
              {active.description}
            </p>

            <div className="mt-5 flex flex-wrap gap-2">
              {active.detailChips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-[#343044]/12 bg-[#FFF4E8] px-3 py-1 text-xs font-bold text-[#343044]"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#343044]/10">
            <SeasonIllustration season={selected} />
          </div>
        </div>
      </div>
    </section>
  );
}
