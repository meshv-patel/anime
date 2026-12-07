import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Shuffle, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { ModeBadge } from '../components/ModeBadge';
import { RoomPassPreview } from '../components/lobby/RoomPassPreview';
import { AVATAR_COLORS, AVATAR_EMOJI, makeAvatar, parseAvatar } from '../lib/avatar';
import { parseRoomInput } from '../lib/ids';
import { formatRoomCodeDisplay } from '../lib/invite';
import { formatUserFriendlyError } from '../lib/roomUi';
import { loadProfile, saveProfile } from '../lib/storage';
import { createRoom } from '../realtime/roomApi';

function LobbyBrandMark() {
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

export default function Lobby() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const saved = loadProfile();
  const prefill = params.get('join') ?? '';
  const [tab, setTab] = useState<'create' | 'join'>(prefill || params.get('mode') === 'join' ? 'join' : 'create');
  const [nick, setNick] = useState(saved?.nickname ?? '');
  const initial = parseAvatar(saved?.avatar ?? '');
  const [emoji, setEmoji] = useState(initial.emoji);
  const [color, setColor] = useState(initial.color);
  const [link, setLink] = useState(prefill);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const profile = () => { const p = { nickname: nick.trim().slice(0, 24), avatar: makeAvatar(emoji, color) }; saveProfile(p); return p; };
  const valid = nick.trim().length > 0;
  const detectedRoomId = tab === 'join' ? parseRoomInput(link) : null;
  const currentAvatarValue = makeAvatar(emoji, color);

  const handleSurpriseMe = () => {
    const emojiPool = AVATAR_EMOJI.filter((item) => item !== emoji);
    const colorPool = AVATAR_COLORS.filter((item) => item !== color);
    const nextEmoji = (emojiPool.length > 0 ? emojiPool : AVATAR_EMOJI)[
      Math.floor(Math.random() * (emojiPool.length > 0 ? emojiPool.length : AVATAR_EMOJI.length))
    ];
    const nextColor = (colorPool.length > 0 ? colorPool : AVATAR_COLORS)[
      Math.floor(Math.random() * (colorPool.length > 0 ? colorPool.length : AVATAR_COLORS.length))
    ];
    setEmoji(nextEmoji);
    setColor(nextColor);
  };

  const create = async () => {
    setBusy(true); setErr('');
    try { const p = profile(); const r = await createRoom(p.nickname); nav(`/room/${r.id}`, { state: { justCreated: true } }); }
    catch (e) { setErr(formatUserFriendlyError(e, 'Could not create the room. Please try again.')); setBusy(false); }
  };
  const join = () => {
    const id = parseRoomInput(link);
    if (!id) { setErr('That does not look like a room link or ID. Room IDs are 20 letters and digits.'); return; }
    profile(); nav(`/room/${id}`);
  };
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!valid) { setErr('Enter a nickname first.'); return; }
    if (tab === 'create') { void create(); return; }
    if (!link.trim()) { setErr('Paste an invitation link or room ID to join.'); return; }
    join();
  };

  return (
    <div className="landing-pastel relative min-h-screen overflow-x-hidden bg-[#FFF4E8] text-[#343044]">
      {/* Subtle pastel ambient washes matching Landing warm palette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(560px 360px at 90% 8%, rgba(217, 208, 240, 0.45), transparent 70%), radial-gradient(500px 340px at 8% 88%, rgba(246, 198, 184, 0.38), transparent 70%)',
        }}
      />

      {/* Compact Top Navigation with explicit Close / Back to Home control */}
      <header className="relative z-10 border-b border-[#343044]/10 bg-[#FFF4E8]/85 backdrop-blur-md">
        <nav
          aria-label="Lobby navigation"
          className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8"
        >
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-full py-1 pr-2 font-display text-lg font-extrabold tracking-tight text-[#343044] transition hover:opacity-85 sm:text-xl"
          >
            <LobbyBrandMark />
            <span>Anime Together</span>
          </Link>

          <div className="flex items-center gap-2.5">
            <div className="hidden rounded-full bg-[#343044] p-0.5 shadow-sm sm:inline-flex">
              <ModeBadge />
            </div>
            <Link
              to="/"
              aria-label="Close lobby and return home"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#343044]/20 bg-[#FFFAF4] px-3.5 py-1.5 text-xs font-extrabold text-[#343044] transition hover:border-[#343044]/50 hover:bg-[#F6C6B8]/40 active:scale-95"
            >
              <X size={14} aria-hidden="true" />
              <span>Close</span>
            </Link>
          </div>
        </nav>
      </header>

      {/* Main Two-Column Room-Entry Experience (Mobile: Form first, Pass preview second) */}
      <main className="relative z-10 mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 sm:hidden">
          <div className="inline-flex rounded-full bg-[#343044] p-0.5 shadow-sm">
            <ModeBadge />
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.12fr_0.88fr] lg:items-start">
          <form className="panel p-6 sm:p-8" onSubmit={handleSubmit}>
            {saved?.nickname && (
              <p className="mb-4 inline-flex items-center gap-2 rounded-2xl border border-[#343044]/10 bg-[#F6C6B8]/40 px-3.5 py-1.5 text-xs font-bold text-[#343044]">
                <span aria-hidden="true">🌸</span>
                <span>Welcome back, {saved.nickname}! (おかえり · Okaeri)</span>
              </p>
            )}

            <div className="mb-5">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#343044] sm:text-3xl">
                {tab === 'create' ? 'Prepare your watch room' : 'Step inside a friend’s room'}
              </h1>
              <p className="mt-1 text-xs text-[#56506B] sm:text-sm">
                Pick a nickname and avatar look — your private room awaits just past this door.
              </p>
            </div>

            <div role="group" aria-label="Room action" className="mb-6 inline-flex rounded-full border border-[#343044]/12 bg-[#FFF4E8] p-1">
              {(['create', 'join'] as const).map((t) => (
                <button key={t} type="button" aria-pressed={tab === t} onClick={() => { setTab(t); setErr(''); }}
                  className={`min-h-[38px] rounded-full px-5 py-2 text-sm font-extrabold transition ${tab === t ? 'bg-[#343044] text-[#FFF4E8] shadow-sm' : 'text-[#56506B] hover:text-[#343044]'}`}>
                  {t === 'create' ? 'Create a room' : 'Join a room'}
                </button>
              ))}
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <label className="block text-sm font-extrabold text-[#343044]" htmlFor="nick">
                Nickname
              </label>
              <span className="tabular-nums text-[11px] font-bold text-[#56506B]">
                {nick.trim().length}/24
              </span>
            </div>
            <input
              id="nick"
              className="field mt-2"
              maxLength={24}
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              placeholder="What should friends call you?"
            />

            <fieldset className="mt-6">
              <legend className="text-sm font-extrabold text-[#343044]">Avatar</legend>

              <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-center sm:gap-2.5">
                  <Avatar value={currentAvatarValue} size={64} title="Your avatar" />
                  <button
                    type="button"
                    onClick={handleSurpriseMe}
                    className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#343044]/20 bg-[#EAE4F7] px-3.5 py-1.5 text-xs font-extrabold text-[#343044] shadow-sm transition hover:border-[#343044]/35 hover:bg-[#D9D0F0] active:scale-95"
                  >
                    <Shuffle size={13} className="shrink-0" aria-hidden="true" />
                    <span>Surprise me</span>
                  </button>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  {AVATAR_EMOJI.map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setEmoji(e)}
                      aria-pressed={emoji === e}
                      aria-label={`Avatar ${e}`}
                      className={`grid h-10 w-10 place-items-center rounded-xl border text-xl transition active:scale-95 ${
                        emoji === e
                          ? 'border-[#343044] bg-[#F4D98D]/65 ring-2 ring-[#343044]/20'
                          : 'border-[#343044]/10 bg-[#FFF4E8] hover:border-[#343044]/30 hover:bg-[#F6C6B8]/30'
                      }`}
                    >
                      {e}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap gap-2.5" role="group" aria-label="Avatar colour">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    aria-pressed={color === c}
                    aria-label={`Colour ${c}`}
                    className={`h-8 w-8 rounded-full border border-[#343044]/20 transition hover:scale-105 active:scale-95 ${
                      color === c ? 'ring-2 ring-[#343044] ring-offset-2 ring-offset-[#FFFAF4]' : ''
                    }`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </fieldset>

            {tab === 'join' && (
              <div className="mt-6">
                <label className="block text-sm font-extrabold text-[#343044]" htmlFor="link">
                  Invitation link or room ID
                </label>
                <input
                  id="link"
                  className="field mt-2"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="Paste the link your friend sent"
                />
                {detectedRoomId && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-full border border-[#343044]/12 bg-[#C9DCD2]/55 px-3 py-1 text-xs font-bold text-[#343044]"
                  >
                    <CheckCircle2 size={13} aria-hidden="true" />
                    <span>Valid room code recognized:</span>
                    <span className="font-mono">{formatRoomCodeDisplay(detectedRoomId)}</span>
                  </p>
                )}
              </div>
            )}

            {err && (
              <div
                role="alert"
                className="mt-4 flex items-start justify-between gap-2 rounded-2xl border border-[#c95367]/30 bg-[#F6C6B8]/55 p-3.5 text-sm font-semibold text-[#5b1d2b]"
              >
                <span>{err}</span>
                <button
                  type="button"
                  onClick={() => setErr('')}
                  aria-label="Dismiss message"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-[#343044]/10"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="mt-7">
              {tab === 'create' ? (
                <button
                  type="submit"
                  disabled={!valid || busy}
                  className="inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-full bg-[#343044] px-6 py-3 text-base font-extrabold text-[#FFF4E8] shadow-[0_14px_30px_-14px_rgba(52,48,68,0.6)] transition hover:bg-[#433e57] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>{busy ? 'Creating…' : 'Create private room'}</span>
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F4D98D] text-[#343044]">
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!valid || !link.trim()}
                  className="inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-full bg-[#343044] px-6 py-3 text-base font-extrabold text-[#FFF4E8] shadow-[0_14px_30px_-14px_rgba(52,48,68,0.6)] transition hover:bg-[#433e57] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <span>Join room</span>
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-[#C9DCD2] text-[#343044]">
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </button>
              )}
            </div>
          </form>

          {/* Right on Desktop, Second on Mobile: Ticket Room Pass Preview */}
          <RoomPassPreview
            tab={tab}
            nickname={nick}
            avatarValue={currentAvatarValue}
            detectedRoomId={detectedRoomId}
          />
        </div>
      </main>
    </div>
  );
}
