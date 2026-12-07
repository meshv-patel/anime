import { Link } from 'react-router-dom';
import { ArrowRight, QrCode, Share2, Sparkles, Users } from 'lucide-react';
import { ModeBadge } from '../components/ModeBadge';
import { FeatureDiscovery } from '../components/landing/FeatureDiscovery';
import { HeroCozyDesk } from '../components/landing/HeroCozyDesk';
import { MemoriesScrapbook } from '../components/landing/MemoriesScrapbook';
import { SeasonalMoodShowcase } from '../components/landing/SeasonalMoodShowcase';
import { WatchPartyDemo } from '../components/landing/WatchPartyDemo';
import { loadHistory } from '../lib/storage';

const HOW_STEPS = [
  {
    num: '01',
    accent: 'bg-[#F6C6B8]',
    title: 'Create a cozy room',
    detail: 'Pick a nickname and avatar crest. Your room generates an unguessable 20-character invite ID.',
  },
  {
    num: '02',
    accent: 'bg-[#C9DCD2]',
    title: 'Share link or QR code',
    detail: 'Copy in one tap, open your phone share menu, or display a crisp QR code right inside the room.',
  },
  {
    num: '03',
    accent: 'bg-[#D9D0F0]',
    title: 'Press play together',
    detail: 'Stream a browser tab live with audio or load MP4, HLS, and local video files side by side.',
  },
];

function PastelBrandMark() {
  return (
    <span
      aria-hidden="true"
      className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl border-2 border-[#343044]/15 bg-gradient-to-br from-[#F6C6B8] via-[#F4D98D] to-[#D9D0F0] shadow-sm"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
        <path
          d="M12 4.5 C9.8 7 8 9 8 11.8 C8 14.3 9.7 16 12 16 C14.3 16 16 14.3 16 11.8 C16 9 14.2 7 12 4.5 Z"
          fill="#343044"
          fillOpacity="0.9"
        />
        <circle cx="12" cy="11.8" r="2.2" fill="#F4D98D" />
        <line x1="12" y1="16" x2="12" y2="20" stroke="#343044" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </span>
  );
}

export default function Landing() {
  const history = loadHistory();

  return (
    <div className="landing-pastel min-h-screen overflow-x-hidden bg-[#FFF4E8] text-[#343044]">
      {/* Warm Cream Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#343044]/10 bg-[#FFF4E8]/90 backdrop-blur-md">
        <nav
          aria-label="Primary navigation"
          className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8"
        >
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-full py-1 pr-2 font-display text-lg font-extrabold tracking-tight text-[#343044] transition hover:opacity-85 sm:text-xl"
          >
            <PastelBrandMark />
            <span>Anime Together</span>
          </Link>

          <div className="hidden items-center gap-6 text-xs font-extrabold text-[#56506B] md:flex">
            <a href="#explore" className="transition hover:text-[#343044]">
              Features
            </a>
            <a href="#preview" className="transition hover:text-[#343044]">
              Room Demo
            </a>
            <a href="#seasons" className="transition hover:text-[#343044]">
              Seasons
            </a>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Dark plum wrapper keeps ModeBadge legible cleanly without altering Lobby/Room styling */}
            <div className="hidden rounded-full bg-[#343044] p-0.5 sm:inline-flex">
              <ModeBadge />
            </div>
            <Link
              to="/start?mode=join"
              className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[#343044]/20 bg-[#FFFAF4] px-4 py-1.5 text-xs font-extrabold text-[#343044] transition hover:border-[#343044] hover:bg-[#F6C6B8]/40"
            >
              Join Room
            </Link>
          </div>
        </nav>
      </header>

      <main>
        {/* SECTION 1 — Hero (Warm Cream + Pastel Accents + Interactive Cozy Desk) */}
        <section
          aria-labelledby="hero-heading"
          className="relative overflow-hidden bg-gradient-to-br from-[#FFF4E8] via-[#FDF2E9] to-[#F9EAE3] pb-14 pt-10 sm:pb-20 sm:pt-14 lg:pt-16"
        >
          {/* Restrained pastel corner wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(540px 360px at 88% 12%, rgba(217, 208, 240, 0.45), transparent 70%), radial-gradient(460px 320px at 8% 85%, rgba(201, 220, 210, 0.42), transparent 70%)',
            }}
          />

          <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
              {/* Hero Editorial Column */}
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-[#343044]/12 bg-[#FFFAF4] px-3.5 py-1.5 text-xs font-extrabold text-[#343044] shadow-sm">
                  <span aria-hidden="true">🌸</span>
                  <span>Cozy anime watch parties with close friends</span>
                </div>

                <h1
                  id="hero-heading"
                  className="mt-5 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-[#343044] sm:text-5xl lg:text-[3.35rem]"
                >
                  Make movie night feel like sharing the same couch.
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-[#56506B] sm:text-lg">
                  Create a private screening room in one click. Share your screen live with tab audio,
                  talk over voice and webcams, play anime Bingo, and save favorite moments together.
                </p>

                {/* Primary Hero Actions */}
                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <Link
                    to="/start?mode=create"
                    className="inline-flex min-h-[50px] items-center justify-center gap-2.5 rounded-full bg-[#343044] px-7 py-3 text-base font-extrabold text-[#FFF4E8] shadow-[0_14px_30px_-14px_rgba(52,48,68,0.65)] transition hover:-translate-y-0.5 hover:bg-[#433e57] active:translate-y-0 active:scale-[0.98]"
                  >
                    <span>Create Room</span>
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F4D98D] text-[#343044]">
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </Link>

                  <Link
                    to="/start?mode=join"
                    className="inline-flex min-h-[50px] items-center justify-center rounded-full border-2 border-[#343044]/20 bg-[#FFFAF4] px-7 py-3 text-base font-extrabold text-[#343044] transition hover:border-[#343044]/50 hover:bg-[#F6C6B8]/40 active:scale-[0.98]"
                  >
                    Join Room
                  </Link>
                </div>

                {/* Mobile ModeBadge visibility & compact reassuring cues */}
                <div className="mt-6 flex flex-wrap items-center gap-3 text-xs font-bold text-[#56506B]">
                  <span className="inline-flex rounded-full bg-[#343044] p-0.5 sm:hidden">
                    <ModeBadge />
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Share2 size={14} className="text-[#8a5b51]" aria-hidden="true" />
                    Instant invite links
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <QrCode size={14} className="text-[#566d62]" aria-hidden="true" />
                    Local QR sharing
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <Users size={14} className="text-[#615685]" aria-hidden="true" />
                    Private room IDs
                  </span>
                </div>
              </div>

              {/* Interactive Cozy Watch Desk Preview */}
              <HeroCozyDesk />
            </div>

            {/* Integrated 3-Step Passage along Hero bottom */}
            <ol
              aria-label="How watching together works"
              className="mt-14 grid gap-4 sm:grid-cols-3"
            >
              {HOW_STEPS.map((step) => (
                <li
                  key={step.num}
                  className="flex items-start gap-3.5 rounded-3xl border border-[#343044]/10 bg-[#FFFAF4]/90 p-5 shadow-sm"
                >
                  <span
                    className={`tabular-nums grid h-9 w-9 shrink-0 place-items-center rounded-2xl text-xs font-extrabold text-[#343044] ${step.accent}`}
                  >
                    {step.num}
                  </span>
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#343044]">
                      {step.title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#56506B]">{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* SECTION 2 — Interactive Feature Discovery (Light Pastel Surface) */}
        <FeatureDiscovery />

        {/* SECTION 3 — Interactive Watch Party Experience (Deep Plum Cinematic Contrast) */}
        <WatchPartyDemo />

        {/* SECTION 4 — Interactive Seasonal Atmosphere (Light Dynamic Palette) */}
        <SeasonalMoodShowcase />

        {/* SECTION 5 — Memories, Polaroids, Ema & Real Watch History */}
        <MemoriesScrapbook history={history} />

        {/* SECTION 6 — Bright & Inviting Final CTA */}
        <section
          aria-labelledby="final-cta-heading"
          className="relative overflow-hidden bg-gradient-to-r from-[#FDF0EB] via-[#FFF4E8] to-[#F2EFFB] py-16 text-[#343044] sm:py-20"
        >
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#343044]/12 bg-[#FFFAF4] px-4 py-1 text-xs font-extrabold text-[#343044]">
              <Sparkles size={13} className="text-[#c87d32]" aria-hidden="true" />
              <span>Your lantern is waiting</span>
            </span>

            <h2
              id="final-cta-heading"
              className="mt-4 font-display text-3xl font-extrabold tracking-tight text-[#343044] sm:text-5xl"
            >
              Ready to start tonight’s watch party?
            </h2>

            <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-[#56506B] sm:text-base">
              Set up your private room in seconds, grab the share link or QR code, and bring everyone
              together around the screen.
            </p>

            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row sm:items-center">
              <Link
                to="/start?mode=create"
                className="inline-flex min-h-[50px] items-center justify-center gap-2.5 rounded-full bg-[#343044] px-8 py-3 text-base font-extrabold text-[#FFF4E8] shadow-[0_14px_30px_-14px_rgba(52,48,68,0.6)] transition hover:-translate-y-0.5 hover:bg-[#433e57] active:scale-[0.98]"
              >
                <span>Create Room</span>
                <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F4D98D] text-[#343044]">
                  <ArrowRight size={14} aria-hidden="true" />
                </span>
              </Link>

              <Link
                to="/start?mode=join"
                className="inline-flex min-h-[50px] items-center justify-center rounded-full border-2 border-[#343044]/20 bg-[#FFFAF4] px-8 py-3 text-base font-extrabold text-[#343044] transition hover:border-[#343044]/50 hover:bg-[#C9DCD2]/45 active:scale-[0.98]"
              >
                Join Room
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* Cozy Cream Footer */}
      <footer className="border-t border-[#343044]/10 bg-[#FFF4E8] text-[#343044]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-center text-xs text-[#56506B] sm:flex-row sm:px-6 sm:text-left lg:px-8">
          <div className="flex flex-col gap-1">
            <span className="font-display text-sm font-extrabold text-[#343044]">
              Anime Together
            </span>
            <span>
              Plays screen shares, local videos, and direct streams you supply. Does not bypass DRM
              or streaming-service restrictions.
            </span>
          </div>
          <div className="flex items-center gap-5 font-extrabold text-[#343044]">
            <Link to="/start?mode=create" className="transition hover:opacity-70">
              Create Room
            </Link>
            <Link to="/start?mode=join" className="transition hover:opacity-70">
              Join Room
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
