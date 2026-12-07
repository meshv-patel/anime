import { Bookmark, Check, Copy, Crown, Hash, Plus, QrCode, Share2, Timer, Trash2 } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import {
  canUseNativeShare,
  copyTextWithFallback,
  formatRoomCodeDisplay,
  formatRoomExpiry,
  triggerNativeShare
} from '../lib/invite';
import { formatUserFriendlyError } from '../lib/roomUi';
import type { Moment, Peer, WatchItem } from '../lib/types';
import type { Prefs } from '../lib/storage';
import { Avatar } from './Avatar';
import { isFurinMuted, setFurinMuted } from '../lib/furinAudio';
import {
  SEASONS,
  loadSeasonPreference,
  saveSeasonPreference,
  resolveActiveSeason,
  subscribeSeason,
  type SeasonPreference,
  type SeasonalTheme,
} from '../lib/season';

const fmt = (s: number) => { const t = Math.floor(s); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(x).padStart(2, '0')}`; };

const WATCH_STATUS_STYLES: Record<WatchItem['status'], { card: string; select: string }> = {
  planned: {
    card: 'border-[#343044]/12 bg-[#FFF4E8]',
    select: 'border-[#343044]/15 bg-[#D9D0F0]/55 text-[#343044]',
  },
  watching: {
    card: 'border-[#343044]/12 bg-[#FFF4E8]',
    select: 'border-[#343044]/15 bg-[#C9DCD2]/70 text-[#1F4B38]',
  },
  done: {
    card: 'border-[#343044]/12 bg-[#FFF4E8]',
    select: 'border-[#343044]/15 bg-[#F4D98D]/65 text-[#343044]',
  },
};

export function WatchlistPanel({ items, error, onAdd, onUpdate, onRemove }: { items: WatchItem[]; error: string; onAdd(t: string): Promise<void> | void; onUpdate(id: string, p: Partial<Pick<WatchItem, 'status' | 'progress'>>): Promise<void> | void; onRemove(id: string): Promise<void> | void }) {
  const [t, setT] = useState('');
  const [saving, setSaving] = useState(false);

  const add = async () => {
    const val = t.trim();
    if (!val || saving) return;
    setSaving(true);
    try {
      await onAdd(val);
      setT('');
    } catch {
      // Retain typed text on failure
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async (id: string, p: Partial<Pick<WatchItem, 'status' | 'progress'>>) => {
    try {
      await onUpdate(id, p);
    } catch {
      // Error captured in store.error and displayed via error prop
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await onRemove(id);
    } catch {
      // Error captured in store.error and displayed via error prop
    }
  };

  return (
    <div className="space-y-3.5 p-4">
      <div className="flex gap-2">
        <input
          className="field min-h-[42px] py-2 text-sm"
          placeholder="Add an anime to the queue…"
          aria-label="Anime title"
          value={t}
          maxLength={120}
          onChange={(e) => setT(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add()}
        />
        <button
          type="button"
          className="icon-btn min-h-[42px] min-w-[42px] shrink-0 bg-[#343044] text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
          disabled={!t.trim() || saving}
          onClick={() => void add()}
          aria-label="Add to watchlist"
          title="Add to watchlist"
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 px-3 py-2 text-xs font-medium text-[#9F3A38]">
          {formatUserFriendlyError(error)}
        </p>
      )}
      {items.length === 0 && (
        <div className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-8 text-center">
          <p className="text-sm font-bold text-[#343044]">Watchlist is empty</p>
          <p className="mt-1 text-xs text-[#56506B]">Nothing here yet. Add the first show you want to watch together.</p>
        </div>
      )}
      <ul className="space-y-2.5">
        {items.map((w) => {
          const st = WATCH_STATUS_STYLES[w.status] ?? WATCH_STATUS_STYLES.planned;
          return (
            <li key={w.id} className={`rounded-2xl border p-3.5 transition ${st.card}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="break-words font-display text-sm font-bold text-[#343044]">{w.title}</p>
                <button
                  type="button"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#56506B] transition hover:bg-[#F6C6B8]/45 hover:text-[#9F3A38] focus-visible:outline-2 focus-visible:outline-[#343044]"
                  onClick={() => void handleRemove(w.id)}
                  aria-label={`Remove ${w.title}`}
                  title={`Remove ${w.title}`}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                <select
                  className={`min-h-[32px] rounded-full border px-2.5 py-1 text-xs font-bold focus:outline-none focus-visible:outline-2 focus-visible:outline-[#343044] ${st.select}`}
                  value={w.status}
                  aria-label="Status"
                  onChange={(e) => void handleUpdate(w.id, { status: e.target.value as WatchItem['status'] })}
                >
                  <option value="planned" className="bg-[#FFFAF4] text-[#343044]">Planned</option>
                  <option value="watching" className="bg-[#FFFAF4] text-[#343044]">Watching</option>
                  <option value="done" className="bg-[#FFFAF4] text-[#343044]">Finished</option>
                </select>
                <span className="ml-auto text-[#56506B]">Ep</span>
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center rounded-full border border-[#343044]/15 bg-[#FFFAF4] text-sm font-bold text-[#343044] transition hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
                  aria-label="Previous episode"
                  onClick={() => void handleUpdate(w.id, { progress: Math.max(0, w.progress - 1) })}
                >
                  −
                </button>
                <span className="w-7 text-center font-bold tabular-nums text-[#343044]">{w.progress}</span>
                <button
                  type="button"
                  className="grid h-8 w-8 place-items-center rounded-full border border-[#343044]/15 bg-[#FFFAF4] text-sm font-bold text-[#343044] transition hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
                  aria-label="Next episode"
                  onClick={() => void handleUpdate(w.id, { progress: w.progress + 1 })}
                >
                  +
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function MomentsPanel({ items, error, canSeek, hasVideo, onSave, onSeek, onRemove }: { items: Moment[]; error?: string; canSeek: boolean; hasVideo?: boolean; onSave(note: string): Promise<boolean> | boolean | Promise<void> | void; onSeek(t: number): void; onRemove(id: string): Promise<void> | void }) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onSave(note);
      if (ok === true) {
        setNote('');
      }
    } catch {
      // Retain note in input on failure so user does not lose text
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await onRemove(id);
    } catch {
      // Error captured in store.error and displayed via error prop
    }
  };

  return (
    <div className="space-y-3.5 p-4">
      <div className="flex gap-2">
        <input
          className="field min-h-[42px] py-2 text-sm"
          placeholder="Note for this moment (optional)"
          aria-label="Moment note"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
        />
        <button
          type="button"
          className="btn min-h-[42px] shrink-0 bg-[#343044] !px-4 text-xs font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          <Bookmark size={15} className="text-[#F4D98D]" aria-hidden="true" />
          <span>{saving ? 'Saving…' : 'Save'}</span>
        </button>
      </div>
      {!hasVideo && (
        <p className="text-[11px] text-[#56506B]">
          Load a direct MP4/HLS video or local file to capture exact timestamps automatically.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 px-3 py-2 text-xs font-medium text-[#9F3A38]">
          {formatUserFriendlyError(error)}
        </p>
      )}
      {items.length === 0 && (
        <div className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-8 text-center">
          <Bookmark size={20} className="mx-auto mb-2 text-[#946200]" aria-hidden="true" />
          <p className="text-sm font-bold text-[#343044]">No saved moments yet</p>
          <p className="mt-1 text-xs text-[#56506B]">Save a timestamp when something unforgettable happens.</p>
        </div>
      )}
      <ul className="space-y-2.5">
        {items.map((m) => (
          <li key={m.id} className="flex items-center gap-2.5 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3 transition hover:border-[#343044]/25">
            <button
              type="button"
              className="min-h-[32px] shrink-0 rounded-full border border-[#343044]/15 bg-[#F4D98D]/65 px-3 py-1 font-mono text-xs font-bold tabular-nums text-[#343044] transition hover:bg-[#F4D98D] focus-visible:outline-2 focus-visible:outline-[#343044] disabled:opacity-45"
              disabled={!canSeek}
              title={canSeek ? 'Jump everyone to this moment' : 'Only the host can seek'}
              onClick={() => onSeek(m.position)}
            >
              {fmt(m.position)}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[#343044]">{m.note || 'Memorable moment'}</p>
              {m.sourceTitle && <p className="truncate text-xs text-[#56506B]">{m.sourceTitle}</p>}
            </div>
            <button
              type="button"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#56506B] transition hover:bg-[#F6C6B8]/45 hover:text-[#9F3A38] focus-visible:outline-2 focus-visible:outline-[#343044]"
              onClick={() => void handleRemove(m.id)}
              aria-label="Delete moment"
              title="Delete moment"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RoomPanelProps {
  inviteUrl: string; roomId?: string; peers: Peer[]; myClientId: string; hostId: string; isHost: boolean; hostOnly: boolean; prefs: Prefs; expiresAt: number; maxParticipants: number; demo: boolean;
  onHostOnly(v: boolean): void; onTransfer(p: Peer): Promise<void> | void; onPrefs(p: Prefs): void; onCountdown(): void; canCountdown: boolean; onOpenInvite?: () => void; onLeave(): void;
}
export function RoomPanel(p: RoomPanelProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [codeCopyState, setCodeCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [furinMuted, setFurinMutedState] = useState(isFurinMuted);
  const [seasonPref, setSeasonPref] = useState<SeasonPreference>(loadSeasonPreference);
  const [activeSeason, setActiveSeason] = useState<SeasonalTheme>(() => resolveActiveSeason(seasonPref));
  const copyTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const codeTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const linkInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const pendingCodeSelectRef = useRef(false);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    if (codeTimerRef.current) clearTimeout(codeTimerRef.current);
  }, []);

  useEffect(() => {
    if (!p.isHost) setConfirmTransferId(null);
  }, [p.isHost]);

  useEffect(() => {
    setActiveSeason(resolveActiveSeason(seasonPref));
    return subscribeSeason((pref, active) => {
      setSeasonPref(pref);
      setActiveSeason(active);
    });
  }, [seasonPref]);

  const handleSeasonChange = (next: SeasonPreference) => {
    setSeasonPref(next);
    setActiveSeason(resolveActiveSeason(next));
    saveSeasonPreference(next);
  };

  const resolvedRoomId = (p.roomId ?? p.inviteUrl.split('/').pop()?.split('?')[0] ?? '').trim();
  const expiry = formatRoomExpiry(p.expiresAt);
  const nativeShareSupported = canUseNativeShare(
    p.inviteUrl,
    'Join my Anime Together room',
    'Watch anime together with live screen share, voice, and chat.'
  );

  const selectReadonlyInput = (el: HTMLInputElement | null) => {
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
      el.select();
      el.setSelectionRange(0, el.value.length);
    } catch {
      // Ignore selection error in non-DOM test environments
    }
  };

  // Select conditionally mounted room-code fallback input only after React commits it to the DOM
  useEffect(() => {
    if (codeCopyState !== 'failed' || !pendingCodeSelectRef.current) return;
    if (codeInputRef.current) {
      pendingCodeSelectRef.current = false;
      selectReadonlyInput(codeInputRef.current);
    }
  }, [codeCopyState]);

  const copy = async () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    const result = await copyTextWithFallback(p.inviteUrl);
    if (result === 'blocked') {
      setCopyState('failed');
      selectReadonlyInput(linkInputRef.current);
      return;
    }
    setCopyState('copied');
    copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2400);
  };

  const copyRoomCode = async () => {
    if (!resolvedRoomId) return;
    if (codeTimerRef.current) clearTimeout(codeTimerRef.current);
    const result = await copyTextWithFallback(resolvedRoomId);
    if (result === 'blocked') {
      if (codeInputRef.current && codeCopyState === 'failed') {
        selectReadonlyInput(codeInputRef.current);
      } else {
        pendingCodeSelectRef.current = true;
        setCodeCopyState('failed');
      }
      return;
    }
    pendingCodeSelectRef.current = false;
    setCodeCopyState('copied');
    codeTimerRef.current = setTimeout(() => setCodeCopyState('idle'), 2400);
  };

  const shareFromPanel = () => {
    void triggerNativeShare({
      title: 'Join my Anime Together room',
      text: 'Watch anime together with live screen share, voice, and chat.',
      url: p.inviteUrl
    }).then((res) => {
      if (res === 'failed' || res === 'unsupported') {
        p.onOpenInvite?.();
      }
    });
  };

  const handleConfirmTransfer = async (peer: Peer) => {
    if (transferring) return;
    setTransferring(true);
    setTransferError('');
    try {
      await p.onTransfer(peer);
      setConfirmTransferId(null);
    } catch (e) {
      setTransferError(formatUserFriendlyError(e, 'Could not transfer host right now.'));
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div className="space-y-4 p-4 text-sm">
      <section className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display font-bold text-[#343044]">Invite &amp; Room Link</h3>
          {p.onOpenInvite && (
            <button
              type="button"
              onClick={p.onOpenInvite}
              data-roompanel-action="open-qr"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#343044]/15 bg-[#FFFAF4] px-3 py-1 text-xs font-bold text-[#343044] transition hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              <QrCode size={13} aria-hidden="true" />
              <span>QR &amp; Share</span>
            </button>
          )}
        </div>

        <div className="flex gap-2">
          <input
            ref={linkInputRef}
            readOnly
            className="field min-h-[42px] py-2 font-mono text-xs bg-[#FFFAF4]"
            value={p.inviteUrl}
            aria-label="Invitation link"
            onFocus={(e) => selectReadonlyInput(e.currentTarget)}
          />
          <button
            type="button"
            className="btn min-h-[42px] shrink-0 bg-[#343044] !px-4 text-xs font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
            onClick={() => void copy()}
            data-roompanel-action="copy-link"
          >
            {copyState === 'copied' ? <Check size={15} className="text-[#C9DCD2]" aria-hidden="true" /> : <Copy size={15} className="text-[#F4D98D]" aria-hidden="true" />}
            <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {copyState === 'failed' && (
          <p role="status" className="text-xs font-medium text-[#9F3A38]">
            Could not copy automatically. Select the highlighted link above to copy it manually.
          </p>
        )}

        {resolvedRoomId && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#343044]/10 bg-[#FFFAF4] px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#56506B]">
                <Hash size={11} className="text-[#343044]" aria-hidden="true" /> Room Code
              </span>
              {codeCopyState === 'failed' ? (
                <input
                  ref={codeInputRef}
                  readOnly
                  value={resolvedRoomId}
                  onFocus={(e) => selectReadonlyInput(e.currentTarget)}
                  aria-label="Room ID code"
                  className="field mt-1 min-h-[36px] py-1 font-mono text-[11px]"
                />
              ) : (
                <p data-roompanel-room-code="true" className="truncate font-mono text-xs font-bold text-[#343044]" title={resolvedRoomId}>
                  {formatRoomCodeDisplay(resolvedRoomId)}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void copyRoomCode()}
              data-roompanel-action="copy-code"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-[#343044]/15 bg-[#FFF4E8] px-3 py-1.5 text-xs font-bold text-[#343044] transition hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              {codeCopyState === 'copied' ? <Check size={13} className="text-[#1F4B38]" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{codeCopyState === 'copied' ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>
        )}

        {codeCopyState === 'failed' && (
          <p role="status" className="text-xs font-medium text-[#9F3A38]">
            Could not copy code automatically. Select the room code above manually.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {nativeShareSupported && (
            <button
              type="button"
              onClick={shareFromPanel}
              data-roompanel-action="native-share"
              className="btn min-h-[40px] flex-1 border border-[#343044]/15 bg-[#FFFAF4] !px-3 !py-2 text-xs font-bold text-[#343044] hover:bg-[#F6C6B8]/35 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              <Share2 size={14} className="text-[#9F3A38]" aria-hidden="true" />
              <span>Share via Apps</span>
            </button>
          )}
          {p.onOpenInvite && (
            <button
              type="button"
              onClick={p.onOpenInvite}
              data-roompanel-action="open-invite-modal"
              className="btn min-h-[40px] flex-1 border border-[#343044]/15 bg-[#FFFAF4] !px-3 !py-2 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              <QrCode size={14} className="text-[#946200]" aria-hidden="true" />
              <span>Show QR Code</span>
            </button>
          )}
        </div>

        <p className="text-xs text-[#56506B]">
          Up to {p.maxParticipants} people{expiry ? ` · ${expiry.label.toLowerCase()}` : ''}
          {p.demo ? ' · demo links only work in this browser' : ''}
        </p>
      </section>

      <section className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
        <h3 className="font-display font-bold text-[#343044]">In the room ({p.peers.length})</h3>
        {transferError && (
          <p role="alert" className="mt-2 rounded-xl border border-[#F6C6B8] bg-[#F6C6B8]/35 px-3 py-2 text-xs font-medium text-[#9F3A38]">
            {transferError}
          </p>
        )}
        <ul className="mt-2.5 space-y-2">
          {p.peers.map((x) => (
            <li key={x.clientId} className="flex flex-wrap items-center gap-2 rounded-xl border border-[#343044]/10 bg-[#FFFAF4] px-3 py-2">
              <Avatar value={x.avatar} size={30} />
              <span className="min-w-0 flex-1 truncate font-semibold text-[#343044]">
                {x.nickname}
                {x.clientId === p.myClientId && <span className="ml-1.5 text-xs font-semibold text-[#1F4B38]">(you)</span>}
              </span>
              {x.userId === p.hostId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F4D98D] px-2.5 py-0.5 text-xs font-bold text-[#343044]">
                  <Crown size={12} aria-hidden="true" /> Host
                </span>
              )}
              {p.isHost && x.userId !== p.hostId && (
                confirmTransferId === x.clientId ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={transferring}
                      className="rounded-full bg-[#343044] px-3 py-1 text-xs font-bold text-[#FFF4E8] hover:bg-[#46415c] disabled:opacity-50"
                      onClick={() => void handleConfirmTransfer(x)}
                    >
                      {transferring ? 'Transferring…' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={transferring}
                      className="rounded-full border border-[#343044]/15 bg-[#FFF4E8] px-2.5 py-1 text-xs text-[#343044] hover:bg-[#F6C6B8]/35"
                      onClick={() => setConfirmTransferId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="rounded-full border border-[#343044]/15 bg-[#FFF4E8] px-3 py-1 text-xs font-bold text-[#343044] transition hover:bg-[#F4D98D]/45"
                    onClick={() => { setTransferError(''); setConfirmTransferId(x.clientId); }}
                  >
                    Make host
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
        <h3 className="font-display font-bold text-[#343044]">Room settings</h3>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-[#343044]">
            Only the host controls playback
            {!p.isHost && <span className="block text-xs text-[#56506B]">Host can change this</span>}
          </span>
          <input type="checkbox" className="h-5 w-5 accent-[#343044]" checked={p.hostOnly} disabled={!p.isHost} onChange={(e) => p.onHostOnly(e.target.checked)} />
        </label>
        <div>
          <button
            type="button"
            className="btn w-full border border-[#343044]/15 bg-[#FFFAF4] text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
            onClick={p.onCountdown}
            disabled={!p.canCountdown}
            title={!p.canCountdown ? 'Requires a direct video link or local video file' : 'Count down 3-2-1 and start playback together'}
          >
            <Timer size={16} className="text-[#946200]" aria-hidden="true" />
            <span>Start 3-2-1 countdown</span>
          </button>
          {!p.canCountdown && <p className="mt-1.5 text-[11px] text-[#56506B]">Available when watching a synced MP4, HLS, or local video file.</p>}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
        <h3 className="font-display font-bold text-[#343044]">My notifications</h3>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-[#343044]">Message pop-ups over the video</span>
          <input type="checkbox" className="h-5 w-5 accent-[#343044]" checked={p.prefs.toasts} onChange={(e) => p.onPrefs({ ...p.prefs, toasts: e.target.checked })} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="text-[#343044]">Pop-up duration</span>
          <select className="rounded-lg border border-[#343044]/15 bg-[#FFFAF4] px-2.5 py-1 text-xs font-bold text-[#343044]" value={p.prefs.toastMs} onChange={(e) => p.onPrefs({ ...p.prefs, toastMs: Number(e.target.value) })}>
            {[3000, 5000, 8000, 12000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}
          </select>
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-[#343044]">Sound for new messages</span>
          <input type="checkbox" className="h-5 w-5 accent-[#343044]" checked={p.prefs.sound} onChange={(e) => p.onPrefs({ ...p.prefs, sound: e.target.checked })} />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="text-[#343044]">Wind chime sound (Fūrin)</span>
          <input
            type="checkbox"
            className="h-5 w-5 accent-[#343044]"
            checked={!furinMuted}
            onChange={(e) => {
              const nextMuted = !e.target.checked;
              setFurinMuted(nextMuted);
              setFurinMutedState(nextMuted);
            }}
          />
        </label>
      </section>

      <section className="space-y-3 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-[#343044]">Seasonal Atmosphere</h3>
          <span className="text-xs font-bold text-[#946200]">
            {seasonPref === 'auto'
              ? `Auto · ${SEASONS[activeSeason].kanji} ${SEASONS[activeSeason].romaji}`
              : `${SEASONS[activeSeason].kanji} ${SEASONS[activeSeason].romaji}`}
          </span>
        </div>

        <div className="space-y-2" role="radiogroup" aria-label="Select seasonal atmosphere">
          {/* Automatic Toggle Button */}
          <button
            type="button"
            onClick={() => handleSeasonChange('auto')}
            className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
              seasonPref === 'auto'
                ? 'border-[#343044] bg-[#343044] text-[#FFF4E8]'
                : 'border-[#343044]/12 bg-[#FFFAF4] text-[#343044] hover:border-[#343044]/30'
            }`}
            role="radio"
            aria-checked={seasonPref === 'auto'}
          >
            <span className="flex items-center gap-2.5">
              <span className="text-sm">🗓️</span>
              <span className="font-bold">Automatic (Tokyo Calendar)</span>
            </span>
            <span className="text-[11px] opacity-85">
              {seasonPref === 'auto' ? `Active: ${SEASONS[activeSeason].english} (${SEASONS[activeSeason].kanji})` : 'Follow Japan seasons'}
            </span>
          </button>

          {/* 4 Seasonal Atmosphere Cards */}
          <div className="grid grid-cols-2 gap-2">
            {(['spring', 'summer', 'autumn', 'winter'] as const).map((sKey) => {
              const s = SEASONS[sKey];
              const isSelected = seasonPref === sKey;
              const isCurrentlyActive = activeSeason === sKey;

              return (
                <button
                  key={sKey}
                  type="button"
                  onClick={() => handleSeasonChange(sKey)}
                  role="radio"
                  aria-checked={isSelected}
                  className={`group relative flex flex-col items-start rounded-2xl border p-2.5 text-left transition-all focus-visible:outline-2 focus-visible:outline-[#343044] ${
                    isSelected
                      ? 'border-[#343044] bg-[#F4D98D]/45 ring-1 ring-[#343044]/35'
                      : isCurrentlyActive && seasonPref === 'auto'
                        ? 'border-[#343044]/25 bg-[#FFFAF4]'
                        : 'border-[#343044]/10 bg-[#FFFAF4] hover:border-[#343044]/25'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-base">{s.motif}</span>
                    <span className="font-display text-sm font-bold text-[#343044]">
                      {s.kanji}
                    </span>
                  </div>
                  <div className="mt-1">
                    <p className="text-xs font-bold leading-tight text-[#343044]">{s.romaji}</p>
                    <p className="text-[10px] text-[#56506B]">{s.english}</p>
                  </div>
                  {/* Active indicator dot */}
                  {isSelected && (
                    <span
                      className="absolute bottom-2 right-2 h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: s.accent }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      <button
        type="button"
        className="btn w-full border border-[#F6C6B8] bg-[#F6C6B8]/40 text-xs font-bold text-[#9F3A38] hover:bg-[#F6C6B8]/65 focus-visible:outline-2 focus-visible:outline-[#343044]"
        onClick={p.onLeave}
      >
        Leave room · See you soon (またね)
      </button>
    </div>
  );
}
