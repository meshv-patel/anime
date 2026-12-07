import { CheckCircle2, Film, MessagesSquare, MonitorUp, QrCode, ShieldCheck, Sparkles, Ticket } from 'lucide-react';
import { formatRoomCodeDisplay } from '../../lib/invite';
import { Avatar } from '../Avatar';

export interface RoomPassPreviewProps {
  tab: 'create' | 'join';
  nickname: string;
  avatarValue: string;
  detectedRoomId: string | null;
}

/**
 * Ticket-inspired Deep Plum room preview bridging the warm pastel Lobby
 * with the focused dark cinema Watch Room. Strictly decorative/live-preview only:
 * performs zero network, room, or media actions.
 */
export function RoomPassPreview({
  tab,
  nickname,
  avatarValue,
  detectedRoomId,
}: RoomPassPreviewProps) {
  const displayName = nickname.trim() || 'Your nickname';
  const isCreate = tab === 'create';

  return (
    <aside
      aria-label="Room pass preview"
      className="landing-plum relative overflow-hidden rounded-3xl border border-[#343044]/15 bg-[#343044] p-6 text-[#FFF4E8] shadow-[0_24px_60px_-24px_rgba(52,48,68,0.45)] sm:p-7"
    >
      {/* Subtle pastel lantern corner warmth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(360px 220px at 92% 8%, rgba(244, 217, 141, 0.16), transparent 70%), radial-gradient(320px 220px at 8% 95%, rgba(246, 198, 184, 0.14), transparent 70%)',
        }}
      />

      <div className="relative z-10">
        {/* Top Pass Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F4D98D]/35 bg-[#272336] px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#F4D98D]">
            <Ticket size={12} aria-hidden="true" />
            <span>{isCreate ? 'Host Room Pass' : 'Guest Entry Pass'}</span>
          </span>
          <span className="text-[11px] font-semibold text-[#FFF4E8]/65">
            Live Pass Preview
          </span>
        </div>

        {/* Live Avatar & Identity Card */}
        <div className="mt-5 flex items-center gap-4 rounded-2xl border border-white/12 bg-[#272336]/90 p-4">
          <Avatar value={avatarValue} size={58} title={`${displayName} avatar preview`} />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#F6C6B8]">
              {isCreate ? 'Starting private screening' : 'Joining friend’s room'}
            </p>
            <p className="mt-0.5 truncate font-display text-xl font-extrabold text-[#FFF4E8]">
              {displayName}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full bg-[#D9D0F0]/20 px-2 py-0.5 font-bold text-[#D9D0F0]">
                {isCreate ? 'Host controls' : 'Viewer access'}
              </span>
              {detectedRoomId ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#C9DCD2]/25 px-2.5 py-0.5 font-bold text-[#C9DCD2]">
                  <CheckCircle2 size={11} aria-hidden="true" />
                  <span>Code ready</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Perforated Ticket Divider with matching Cream notches */}
        <div className="relative -mx-6 my-5 flex items-center sm:-mx-7" aria-hidden="true">
          <span className="-ml-2.5 h-5 w-5 shrink-0 rounded-full bg-[#FFF4E8]" />
          <span className="mx-3 flex-1 border-t-2 border-dashed border-white/15" />
          <span className="-mr-2.5 h-5 w-5 shrink-0 rounded-full bg-[#FFF4E8]" />
        </div>

        {/* Dynamic Room Destination Details */}
        {isCreate ? (
          <div className="space-y-3">
            <p className="font-display text-base font-bold text-[#FFF4E8]">
              What opens inside your room
            </p>
            <ul className="space-y-2.5 text-xs text-[#FFF4E8]/80">
              <li className="flex items-start gap-2.5">
                <QrCode size={15} className="mt-0.5 shrink-0 text-[#F4D98D]" aria-hidden="true" />
                <span>Unguessable 20-character invite link and scannable QR card ready on entry.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <MonitorUp size={15} className="mt-0.5 shrink-0 text-[#F6C6B8]" aria-hidden="true" />
                <span>Share an anime browser tab or desktop window live with crisp audio.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <MessagesSquare size={15} className="mt-0.5 shrink-0 text-[#C9DCD2]" aria-hidden="true" />
                <span>Chat, fullscreen floating reactions, Bingo, Ema wishes, and saved moments.</span>
              </li>
            </ul>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="font-display text-base font-bold text-[#FFF4E8]">
              Ticket destination check
            </p>
            <div className="rounded-2xl border border-white/10 bg-[#272336]/80 p-3.5 text-xs">
              {detectedRoomId ? (
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#C9DCD2]">
                    Recognized Room ID
                  </span>
                  <span className="mt-1 block font-mono font-bold tracking-wide text-[#FFF4E8]">
                    {formatRoomCodeDisplay(detectedRoomId)}
                  </span>
                </div>
              ) : (
                <span className="text-[#FFF4E8]/70">
                  Paste your friend’s invitation link or 20-character room code to stamp this pass.
                </span>
              )}
            </div>
            <ul className="space-y-2 text-xs text-[#FFF4E8]/80">
              <li className="flex items-center gap-2">
                <Film size={14} className="shrink-0 text-[#F4D98D]" aria-hidden="true" />
                <span>Catches up automatically to the host’s stream or playback.</span>
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck size={14} className="shrink-0 text-[#C9DCD2]" aria-hidden="true" />
                <span>Private invite access — rooms never appear in any public directory.</span>
              </li>
            </ul>
          </div>
        )}

        <p className="mt-5 flex items-center gap-1.5 border-t border-white/10 pt-3.5 text-[11px] text-[#FFF4E8]/60">
          <Sparkles size={12} className="shrink-0 text-[#F4D98D]" aria-hidden="true" />
          <span>Dark theater theme inside the watch room keeps screen video sharp.</span>
        </p>
      </div>
    </aside>
  );
}
