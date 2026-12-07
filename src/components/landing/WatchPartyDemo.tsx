import { useState, type FormEvent } from 'react';
import {
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Pause,
  Play,
  Send,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';

const MOCK_REACTIONS = ['😭', '👑', '🔥', '🎉', '💀', '❤️'] as const;

const INITIAL_CHAT = [
  { id: 'c1', user: 'Hana', badge: 'Host', text: 'Grabbing snacks — opening starts in 5s!', avatar: '🦊' },
  { id: 'c2', user: 'Ren', badge: 'Friend', text: 'Audio is super crisp today ✨', avatar: '🍵' },
];

/**
 * Self-contained interactive Watch Room demonstration in Section 3 (Deep Plum).
 * Does NOT initialize WebRTC, sockets, media devices, or Supabase rooms.
 */
export function WatchPartyDemo() {
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(42);
  const [expandedStage, setExpandedStage] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(false);
  const [floatingEmoji, setFloatingEmoji] = useState<{ key: number; emoji: string }>({
    key: 0,
    emoji: '🔥',
  });
  const [messages, setMessages] = useState(INITIAL_CHAT);
  const [draft, setDraft] = useState('');

  const formattedTime = (() => {
    const totalSec = Math.round((progress / 100) * 1420);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `${mins}:${secs} / 23:40`;
  })();

  const sendReaction = (emoji: string) => {
    setFloatingEmoji((prev) => ({ key: prev.key + 1, emoji }));
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    setMessages((prev) => [
      ...prev.slice(-3),
      { id: `you-${Date.now()}`, user: 'You (Demo)', badge: 'Guest', text: cleaned, avatar: '🍡' },
    ]);
    setDraft('');
  };

  return (
    <section
      id="preview"
      aria-labelledby="experience-heading"
      className="landing-plum relative overflow-hidden bg-[#343044] py-16 text-[#FFF4E8] sm:py-20"
    >
      {/* Restrained warm lantern glow accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(560px 300px at 85% 10%, rgba(244, 217, 141, 0.14), transparent 70%), radial-gradient(520px 320px at 10% 90%, rgba(246, 198, 184, 0.12), transparent 70%)',
        }}
      />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Header + Clear Non-Live Distinction */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F4D98D]/35 bg-[#272336] px-3.5 py-1 text-xs font-bold text-[#F4D98D]">
              <span className="h-2 w-2 rounded-full bg-[#F4D98D]" aria-hidden="true" />
              <span>Interactive Mock Preview · Not a Live Room</span>
            </div>
            <h2
              id="experience-heading"
              className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#FFF4E8] sm:text-4xl"
            >
              Take the controls before opening a real room.
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[#FFF4E8]/75">
            Play with the sample stage, fire floating reactions, test mic/cam presence badges, or type
            a test chat line — everything here runs locally as an interactive preview.
          </p>
        </div>

        {/* Interactive Mock Watch Room Shell */}
        <div className="mt-10 grid gap-5 rounded-[2rem] border border-white/15 bg-[#262235] p-4 shadow-[0_28px_70px_-24px_rgba(12,10,20,0.65)] sm:p-6 lg:grid-cols-12">
          {/* Mock Video Stage + Controls */}
          <div className={expandedStage ? 'lg:col-span-12' : 'lg:col-span-8'}>
            <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-[#1b1726]">
              {/* Top stage overlay HUD */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-black/25 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4D98D] px-2.5 py-0.5 font-extrabold text-[#343044]">
                    <MonitorUp size={12} aria-hidden="true" />
                    Demo Screen Share
                  </span>
                  <span className="font-semibold text-[#FFF4E8]/85">
                    Chronicles of Lantern Valley · Ep. 07
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedStage((e) => !e)}
                  aria-pressed={expandedStage}
                  aria-label={expandedStage ? 'Shrink preview stage' : 'Expand preview stage'}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-[#FFF4E8] transition hover:bg-white/20"
                >
                  {expandedStage ? (
                    <>
                      <Minimize2 size={12} aria-hidden="true" />
                      <span className="hidden sm:inline">Split View</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 size={12} aria-hidden="true" />
                      <span className="hidden sm:inline">Theater Preview</span>
                    </>
                  )}
                </button>
              </div>

              {/* Animated Scene Canvas inside Stage */}
              <div className="relative flex h-56 flex-col items-center justify-center overflow-hidden px-4 text-center sm:h-72">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 transition-opacity duration-500"
                  style={{
                    opacity: playing ? 1 : 0.65,
                    background:
                      'radial-gradient(circle at 66% 35%, rgba(244, 217, 141, 0.25), transparent 46%), radial-gradient(circle at 25% 75%, rgba(217, 208, 240, 0.20), transparent 55%)',
                  }}
                />

                {/* Minimal glowing lantern decorative motif inside screen */}
                <div className="relative z-10 flex flex-col items-center">
                  <span
                    className={`grid h-16 w-16 place-items-center rounded-full border border-[#F4D98D]/40 bg-[#343044]/85 text-3xl shadow-[0_0_32px_rgba(244,217,141,0.28)] transition ${
                      playing ? 'scale-100' : 'scale-95 opacity-80'
                    }`}
                    aria-hidden="true"
                  >
                    {playing ? '🏮' : '⏸️'}
                  </span>
                  <p className="mt-3 font-display text-lg font-bold text-[#FFF4E8]">
                    {playing ? 'Streaming Demo Episode Together' : 'Paused for Discussion'}
                  </p>
                  <p className="mt-1 text-xs text-[#FFF4E8]/75">
                    {muted ? 'Preview audio muted locally' : 'Tab audio simulated cleanly'}
                  </p>
                </div>

                {/* Live Floating Demo Reaction */}
                {floatingEmoji.key > 0 && (
                  <div
                    key={floatingEmoji.key}
                    aria-live="polite"
                    className="pastel-reaction-pop pointer-events-none absolute bottom-5 right-6 z-20 flex items-center gap-1.5 rounded-full border border-white/20 bg-[#343044]/95 px-3 py-1 text-sm font-bold text-[#FFF4E8] shadow-lg"
                  >
                    <span>{floatingEmoji.emoji}</span>
                    <span className="text-xs text-[#F4D98D]">Reacted!</span>
                  </div>
                )}
              </div>

              {/* Control Bar */}
              <div className="border-t border-white/10 bg-black/35 px-4 py-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    aria-label={playing ? 'Pause demo playback' : 'Play demo playback'}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F4D98D] text-[#343044] transition hover:brightness-105 active:scale-95"
                  >
                    {playing ? <Pause size={16} /> : <Play size={16} />}
                  </button>

                  <label className="sr-only" htmlFor="demo-scrub">
                    Demo timeline position
                  </label>
                  <input
                    id="demo-scrub"
                    type="range"
                    min={0}
                    max={100}
                    value={progress}
                    onChange={(e) => setProgress(Number(e.target.value))}
                    className="h-1.5 flex-1 cursor-pointer accent-[#F4D98D]"
                  />

                  <span className="tabular-nums text-xs font-bold text-[#FFF4E8]/85">
                    {formattedTime}
                  </span>

                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-pressed={muted}
                    aria-label={muted ? 'Unmute demo audio' : 'Mute demo audio'}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-[#FFF4E8] transition hover:bg-white/20"
                  >
                    {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                </div>
              </div>
            </div>

            {/* Reaction Bar & Participant Controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#343044]/75 p-3">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Demo reactions">
                {MOCK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => sendReaction(emoji)}
                    aria-label={`Send demo reaction ${emoji}`}
                    className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-lg transition hover:-translate-y-0.5 hover:bg-white/20 active:scale-90"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={micOn}
                  onClick={() => setMicOn((m) => !m)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    micOn
                      ? 'bg-[#C9DCD2] text-[#343044]'
                      : 'border border-white/15 bg-white/5 text-[#FFF4E8]'
                  }`}
                >
                  {micOn ? <Mic size={13} aria-hidden="true" /> : <MicOff size={13} aria-hidden="true" />}
                  <span>{micOn ? 'Mic Preview On' : 'Mic Off'}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={camOn}
                  onClick={() => setCamOn((c) => !c)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    camOn
                      ? 'bg-[#F6C6B8] text-[#343044]'
                      : 'border border-white/15 bg-white/5 text-[#FFF4E8]'
                  }`}
                >
                  {camOn ? <Video size={13} aria-hidden="true" /> : <VideoOff size={13} aria-hidden="true" />}
                  <span>{camOn ? 'Cam Tile On' : 'Cam Off'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel: Mock Friends & Chat */}
          <div
            className={`flex flex-col justify-between rounded-2xl border border-white/10 bg-[#1e1b2c] p-4 ${
              expandedStage ? 'lg:col-span-12' : 'lg:col-span-4'
            }`}
          >
            <div>
              {/* Simulated Presence Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#F6C6B8]">
                  Demo Room Chat
                </span>
                <div className="flex items-center gap-1.5 text-[11px] font-bold">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[#C9DCD2]">
                    3 present
                  </span>
                  {camOn && (
                    <span className="rounded-full bg-[#F6C6B8]/25 px-2 py-0.5 text-[#F6C6B8]">
                      Cam ready
                    </span>
                  )}
                </div>
              </div>

              {/* Message Feed */}
              <ul className="mt-3 space-y-2.5" aria-live="polite">
                {messages.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-start gap-2.5 rounded-xl bg-white/[0.05] px-3 py-2 text-xs"
                  >
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#343044] text-sm" aria-hidden="true">
                      {m.avatar}
                    </span>
                    <div className="min-w-0">
                      <span className="font-bold text-[#F4D98D]">{m.user}</span>
                      <p className="mt-0.5 break-words text-[#FFF4E8]/90">{m.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {/* Mock Chat Input */}
            <form onSubmit={handleChatSubmit} className="mt-4 flex gap-2 border-t border-white/10 pt-3">
              <label htmlFor="demo-chat-input" className="sr-only">
                Try a preview chat message
              </label>
              <input
                id="demo-chat-input"
                type="text"
                maxLength={120}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type a preview message…"
                className="min-h-[40px] flex-1 rounded-full border border-white/15 bg-[#343044] px-3.5 text-xs text-[#FFF4E8] placeholder:text-[#FFF4E8]/45 focus:border-[#F4D98D] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send preview message"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F6C6B8] text-[#343044] transition hover:brightness-105 active:scale-95"
              >
                <Send size={15} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
