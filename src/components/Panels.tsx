import { Bookmark, Check, Copy, Crown, Plus, Timer, Trash2 } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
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
    <div className="space-y-3 p-4">
      <div className="flex gap-2">
        <input className="field py-2.5" placeholder="Add an anime" aria-label="Anime title" value={t} maxLength={120} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
        <button className="icon-btn" disabled={!t.trim() || saving} onClick={() => void add()} aria-label="Add to watchlist"><Plus size={18} /></button>
      </div>
      {error && <p role="alert" className="text-xs text-sakura-300">{formatUserFriendlyError(error)}</p>}
      {items.length === 0 && <p className="py-6 text-center text-sm text-paper/50">Nothing here yet. Add the first show you want to watch together.</p>}
      <ul className="space-y-2">
        {items.map((w) => (
          <li key={w.id} className="rounded-2xl bg-white/5 p-3">
            <div className="flex items-start justify-between gap-2"><p className="break-words text-sm font-bold">{w.title}</p><button className="text-paper/40 hover:text-sakura-300" onClick={() => void handleRemove(w.id)} aria-label={`Remove ${w.title}`}><Trash2 size={15} /></button></div>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <select className="rounded-lg bg-ink-900 px-2 py-1" value={w.status} aria-label="Status" onChange={(e) => void handleUpdate(w.id, { status: e.target.value as WatchItem['status'] })}><option value="planned">Planned</option><option value="watching">Watching</option><option value="done">Finished</option></select>
              <span className="ml-auto text-paper/60">Episode</span>
              <button className="icon-btn !h-7 !w-7" aria-label="Previous episode" onClick={() => void handleUpdate(w.id, { progress: Math.max(0, w.progress - 1) })}>−</button>
              <span className="w-6 text-center font-bold tabular-nums">{w.progress}</span>
              <button className="icon-btn !h-7 !w-7" aria-label="Next episode" onClick={() => void handleUpdate(w.id, { progress: w.progress + 1 })}>+</button>
            </div>
          </li>
        ))}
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
    <div className="space-y-3 p-4">
      <div className="flex gap-2"><input className="field py-2.5" placeholder="Note for this moment (optional)" aria-label="Moment note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void handleSave()} />
        <button className="btn-lantern !px-4" disabled={saving} onClick={() => void handleSave()}><Bookmark size={16} /> {saving ? 'Saving…' : 'Save'}</button></div>
      {error && <p role="alert" className="text-xs text-sakura-300">{formatUserFriendlyError(error)}</p>}
      {items.length === 0 && <p className="py-6 text-center text-sm text-paper/50">Save a timestamp when something unforgettable happens.</p>}
      <ul className="space-y-2">
        {items.map((m) => (
          <li key={m.id} className="flex items-center gap-2 rounded-2xl bg-white/5 p-3">
            <button className="rounded-full bg-lantern-400/20 px-3 py-1 text-xs font-bold tabular-nums text-lantern-300 disabled:opacity-40" disabled={!canSeek} title={canSeek ? 'Jump everyone to this moment' : 'Only the host can seek'} onClick={() => onSeek(m.position)}>{fmt(m.position)}</button>
            <div className="min-w-0 flex-1"><p className="truncate text-sm">{m.note || 'Memorable moment'}</p><p className="truncate text-xs text-paper/50">{m.sourceTitle}</p></div>
            <button className="text-paper/40 hover:text-sakura-300" onClick={() => void handleRemove(m.id)} aria-label="Delete moment"><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RoomPanelProps {
  inviteUrl: string; peers: Peer[]; myClientId: string; hostId: string; isHost: boolean; hostOnly: boolean; prefs: Prefs; expiresAt: number; maxParticipants: number; demo: boolean;
  onHostOnly(v: boolean): void; onTransfer(p: Peer): Promise<void> | void; onPrefs(p: Prefs): void; onCountdown(): void; canCountdown: boolean; onLeave(): void;
}
export function RoomPanel(p: RoomPanelProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [confirmTransferId, setConfirmTransferId] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [furinMuted, setFurinMutedState] = useState(isFurinMuted);
  const [seasonPref, setSeasonPref] = useState<SeasonPreference>(loadSeasonPreference);
  const [activeSeason, setActiveSeason] = useState<SeasonalTheme>(() => resolveActiveSeason(seasonPref));
  const copyTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => { if (copyTimerRef.current) clearTimeout(copyTimerRef.current); }, []);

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

  const copy = async () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(p.inviteUrl);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    copyTimerRef.current = setTimeout(() => setCopyState('idle'), 2400);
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

  const hoursLeft = Math.max(0, Math.round((p.expiresAt - Date.now()) / 3_600_000));
  return (
    <div className="space-y-5 p-4 text-sm">
      <section>
        <h3 className="font-bold">Invitation link</h3>
        <div className="mt-2 flex gap-2">
          <input readOnly className="field py-2 text-xs" value={p.inviteUrl} aria-label="Invitation link" onFocus={(e) => e.target.select()} />
          <button className="btn-lantern !px-4" onClick={() => void copy()}>
            {copyState === 'copied' ? <Check size={16} /> : <Copy size={16} />}
            <span>{copyState === 'copied' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
        {copyState === 'failed' && (
          <p role="status" className="mt-1.5 text-xs text-sakura-300">Could not copy automatically. Select the link above and copy it manually.</p>
        )}
        <p className="mt-1 text-xs text-paper/50">Up to {p.maxParticipants} people · expires in about {hoursLeft}h{p.demo ? ' · demo links only work in this browser' : ''}</p>
      </section>
      <section>
        <h3 className="font-bold">In the room ({p.peers.length})</h3>
        {transferError && <p role="alert" className="mt-2 rounded-xl bg-sakura-500/20 px-3 py-2 text-xs text-sakura-200">{transferError}</p>}
        <ul className="mt-2 space-y-2">
          {p.peers.map((x) => (
            <li key={x.clientId} className="flex flex-wrap items-center gap-2"><Avatar value={x.avatar} size={32} /><span className="flex-1 truncate">{x.nickname}{x.clientId === p.myClientId && ' (you)'}</span>
              {x.userId === p.hostId && <span className="flex items-center gap-1 rounded-full bg-lantern-400/20 px-2 py-0.5 text-xs font-bold text-lantern-300"><Crown size={12} /> Host</span>}
              {p.isHost && x.userId !== p.hostId && (
                confirmTransferId === x.clientId ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      disabled={transferring}
                      className="rounded-full bg-lantern-400 px-3 py-1 text-xs font-bold text-ink-950 hover:bg-lantern-300 disabled:opacity-50"
                      onClick={() => void handleConfirmTransfer(x)}
                    >
                      {transferring ? 'Transferring…' : 'Confirm'}
                    </button>
                    <button
                      disabled={transferring}
                      className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-paper/80 hover:bg-white/20"
                      onClick={() => setConfirmTransferId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold hover:bg-white/20"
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
      <section className="space-y-3">
        <h3 className="font-bold">Room settings</h3>
        <label className="flex items-center justify-between gap-3"><span>Only the host controls playback{!p.isHost && <span className="block text-xs text-paper/50">Host can change this</span>}</span>
          <input type="checkbox" className="h-5 w-5" checked={p.hostOnly} disabled={!p.isHost} onChange={(e) => p.onHostOnly(e.target.checked)} /></label>
        <div>
          <button className="btn-ghost w-full" onClick={p.onCountdown} disabled={!p.canCountdown} title={!p.canCountdown ? 'Requires a direct video link or local video file' : 'Count down 3-2-1 and start playback together'}><Timer size={16} /> Start 3-2-1 countdown</button>
          {!p.canCountdown && <p className="mt-1 text-[11px] text-paper/50">Available when watching a synced MP4, HLS, or local video file.</p>}
        </div>
      </section>
      <section className="space-y-3">
        <h3 className="font-bold">My notifications</h3>
        <label className="flex items-center justify-between"><span>Message pop-ups over the video</span><input type="checkbox" className="h-5 w-5" checked={p.prefs.toasts} onChange={(e) => p.onPrefs({ ...p.prefs, toasts: e.target.checked })} /></label>
        <label className="flex items-center justify-between gap-3"><span>Pop-up duration</span><select className="rounded-lg bg-ink-900 px-2 py-1" value={p.prefs.toastMs} onChange={(e) => p.onPrefs({ ...p.prefs, toastMs: Number(e.target.value) })}>{[3000, 5000, 8000, 12000].map((v) => <option key={v} value={v}>{v / 1000}s</option>)}</select></label>
        <label className="flex items-center justify-between"><span>Sound for new messages</span><input type="checkbox" className="h-5 w-5" checked={p.prefs.sound} onChange={(e) => p.onPrefs({ ...p.prefs, sound: e.target.checked })} /></label>
        <label className="flex items-center justify-between">
          <span>Wind chime sound (Fūrin)</span>
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={!furinMuted}
            onChange={(e) => {
              const nextMuted = !e.target.checked;
              setFurinMuted(nextMuted);
              setFurinMutedState(nextMuted);
            }}
          />
        </label>
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold">Seasonal Atmosphere</h3>
          <span className="text-xs text-lantern-300 font-medium">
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
            className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs transition ${
              seasonPref === 'auto'
                ? 'bg-lantern-400/20 text-lantern-300 ring-1 ring-lantern-400/50'
                : 'bg-white/5 text-paper/70 hover:bg-white/10'
            }`}
            role="radio"
            aria-checked={seasonPref === 'auto'}
          >
            <span className="flex items-center gap-2.5">
              <span className="text-sm">🗓️</span>
              <span className="font-bold">Automatic (Tokyo Calendar)</span>
            </span>
            <span className="text-[11px] opacity-80">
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
                  className={`group relative flex flex-col items-start rounded-2xl border p-2.5 text-left transition-all ${
                    isSelected
                      ? 'border-lantern-400/60 bg-white/10 shadow-[0_0_12px_rgba(255,184,107,0.15)] ring-1 ring-lantern-400/50'
                      : isCurrentlyActive && seasonPref === 'auto'
                      ? 'border-white/20 bg-white/5 ring-1 ring-white/15'
                      : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="text-base">{s.motif}</span>
                    <span className="font-display text-sm font-bold opacity-90" style={{ color: s.accent }}>
                      {s.kanji}
                    </span>
                  </div>
                  <div className="mt-1">
                    <p className="text-xs font-bold leading-tight text-paper">{s.romaji}</p>
                    <p className="text-[10px] text-paper/50">{s.english}</p>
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
      <button className="btn-ghost w-full text-sakura-300" onClick={p.onLeave}>Leave room · See you soon (またね)</button>
    </div>
  );
}
