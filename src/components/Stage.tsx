import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  Eye,
  EyeOff,
  Maximize,
  Minimize,
  MonitorOff,
  MonitorUp,
  RefreshCw,
  Sparkles,
  Tv,
  Upload,
  UserPlus,
  Volume2,
  VolumeX
} from 'lucide-react';
import type { MediaSource } from '../lib/types';
import type { SyncService, SyncStatus } from '../services/syncService';
import { useVideoElement } from '../hooks/useVideoElement';
import { ControlBar } from './ControlBar';
import { CountdownOverlay, FloatLayer, FxLayer, ToastLayer } from './Overlays';
import type { FloatReaction, Fx } from '../hooks/useReactions';
import type { Toast } from '../hooks/useChat';

export interface LocalFile { url: string; name: string; size: number }

function StreamVideo({
  stream,
  muted,
  volume = 1,
  className
}: {
  stream: MediaStream | null;
  muted?: boolean;
  volume?: number;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    el.srcObject = stream;
    el.volume = volume;
    el.muted = muted ?? false;
    const play = () => {
      const p = el.play();
      if (p !== undefined) {
        p.catch((err) => {
          if (err.name === 'NotAllowedError') {
            setAutoplayBlocked(true);
          }
        });
      }
    };
    play();

    const handleTrackChange = () => {
      if (el.srcObject !== stream) el.srcObject = stream;
      play();
    };
    stream.addEventListener('addtrack', handleTrackChange);
    stream.addEventListener('removetrack', handleTrackChange);
    return () => {
      stream.removeEventListener('addtrack', handleTrackChange);
      stream.removeEventListener('removetrack', handleTrackChange);
      // Detach video consumer immediately on unmount without stopping or mutating stream tracks.
      try {
        el.pause?.();
      } catch {
        // Ignore if DOM environment lacks pause implementation
      }
      el.srcObject = null;
    };
  }, [stream]);

  useEffect(() => {
    if (ref.current) {
      ref.current.volume = volume;
      ref.current.muted = muted ?? false;
    }
  }, [volume, muted]);

  const handleUnblock = () => {
    if (ref.current) {
      ref.current.play().then(() => setAutoplayBlocked(false)).catch(() => {});
    }
  };

  return (
    <div className="relative h-full w-full">
      <video ref={ref} autoPlay playsInline muted={muted} data-screen-preview-video="true" className={`${className ?? ''} transform-gpu`} />
      {autoplayBlocked && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/70 backdrop-blur-sm p-4 text-center">
          <button
            onClick={handleUnblock}
            className="btn-lantern flex items-center gap-2 px-6 py-3 text-sm font-extrabold shadow-2xl"
          >
            <Volume2 size={20} />
            <span>Click to enable stream audio</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface Props {
  stageRef: RefObject<HTMLDivElement>;
  sync: SyncService | null;
  source: MediaSource | null;
  localFile: LocalFile | null;
  canControl: boolean;
  syncStatus: SyncStatus;
  isFs: boolean;
  fsSupported: boolean;
  onFs(): void;
  viewMode: 'video' | 'screen';
  onViewMode(m: 'video' | 'screen'): void;
  screenStream: MediaStream | null;
  screenOwner: 'me' | string | null;
  sharerName: string;
  isHost: boolean;
  hostName: string;
  screenStatus: 'idle' | 'sharing' | 'connecting' | 'ended' | 'failed';
  hasScreenAudio: boolean;
  screenAudioWarning: string | null;
  onStartScreen(): void;
  onStopScreen(): void;
  floats: FloatReaction[];
  fx: Fx[];
  toasts: Toast[];
  unread: number;
  countdown: number | null;
  theater: boolean;
  onPickLocal(f: File): void;
  voiceAudioBlocked?: boolean;
  onRetryVoiceAudio?: () => void;
  screenError?: string;
  onDismissScreenError?: () => void;
  onInvite?: () => void;
  peerCount?: number;
}

interface HostPreviewSession {
  owner: 'me' | string | null;
  stream: MediaStream | null;
  visible: boolean;
}

export function Stage(p: Props) {
  const [screenVolume, setScreenVolume] = useState(1);
  const [screenMuted, setScreenMuted] = useState(false);
  const [previewSession, setPreviewSession] = useState<HostPreviewSession>({
    owner: null,
    stream: null,
    visible: false
  });
  const showPreviewBtnRef = useRef<HTMLButtonElement>(null);
  const hidePreviewBtnRef = useRef<HTMLButtonElement>(null);
  const pendingPreviewFocusRef = useRef<'show' | 'hide' | null>(null);

  const url = p.source ? (p.source.kind === 'local' ? p.localFile?.url ?? null : p.source.url) : null;
  const { ref, st, adapter } = useVideoElement(url, p.source?.kind ?? null, () => p.sync?.onReady());
  const { sync } = p;
  useEffect(() => { sync?.attach(adapter); return () => sync?.attach(null); }, [sync, adapter]);

  const showScreen = p.viewMode === 'screen' && !!p.screenStream;
  const hasContent = showScreen || !!p.source;
  const isLocalScreenHost = p.screenOwner === 'me';
  const hostPreviewVisible =
    isLocalScreenHost &&
    p.screenStream !== null &&
    previewSession.owner === 'me' &&
    previewSession.stream === p.screenStream &&
    previewSession.visible;
  const showHostLiveVideo = !isLocalScreenHost || hostPreviewVisible;

  // Clear saved preview visibility whenever sharing stops or stream/ownership changes so restarted shares start hidden.
  useEffect(() => {
    if (!isLocalScreenHost || !p.screenStream || (previewSession.stream !== null && previewSession.stream !== p.screenStream)) {
      setPreviewSession((prev) =>
        prev.visible || prev.stream !== null || prev.owner !== null
          ? { owner: null, stream: null, visible: false }
          : prev
      );
    }
  }, [isLocalScreenHost, p.screenStream, previewSession.stream]);

  // Restore keyboard focus across Show/Hide button unmount cleanly without focus-stealing on initial mount or share transitions.
  useEffect(() => {
    if (!showScreen || !isLocalScreenHost) {
      pendingPreviewFocusRef.current = null;
      return;
    }
    const target = pendingPreviewFocusRef.current;
    if (!target) return;
    if (target === 'hide' && hostPreviewVisible && hidePreviewBtnRef.current) {
      pendingPreviewFocusRef.current = null;
      hidePreviewBtnRef.current.focus();
    } else if (target === 'show' && !hostPreviewVisible && showPreviewBtnRef.current) {
      pendingPreviewFocusRef.current = null;
      showPreviewBtnRef.current.focus();
    }
  }, [showScreen, isLocalScreenHost, hostPreviewVisible]);

  const handleShowHostPreview = () => {
    pendingPreviewFocusRef.current = 'hide';
    setPreviewSession({ owner: 'me', stream: p.screenStream, visible: true });
  };

  const handleHideHostPreview = () => {
    pendingPreviewFocusRef.current = 'show';
    setPreviewSession({ owner: 'me', stream: p.screenStream, visible: false });
  };

  const screenHeaderContent = (
    <>
      <div className={`pointer-events-auto flex flex-wrap items-center gap-2 ${p.isFs && p.onInvite ? 'pr-44 sm:pr-48' : 'pr-24 sm:pr-28'}`}>
        <span className="flex items-center gap-1.5 rounded-full bg-sakura-500 px-3 py-1 text-xs font-extrabold text-white shadow-lg">
          <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
          {p.screenOwner === 'me' ? 'You are sharing' : `LIVE • ${p.sharerName}'s Screen`}
        </span>
        <span className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold shadow ${
          isLocalScreenHost
            ? p.hasScreenAudio
              ? 'bg-black/90 text-emerald-300 border border-emerald-500/40'
              : 'bg-black/90 text-amber-300 border border-amber-500/40'
            : `backdrop-blur-md ${p.hasScreenAudio ? 'bg-black/70 text-emerald-300 border border-emerald-500/30' : 'bg-black/70 text-amber-300 border border-amber-500/30'}`
        }`}>
          {p.hasScreenAudio ? <Volume2 size={12} /> : <VolumeX size={12} />}
          {p.hasScreenAudio ? 'Stereo Audio' : 'No Audio'}
        </span>
        {p.screenOwner === 'me' && (
          <>
            <button
              type="button"
              onClick={p.onStopScreen}
              className="flex items-center gap-1.5 rounded-full bg-black/90 hover:bg-sakura-600 text-white border border-white/25 px-3 py-1 text-xs font-bold shadow transition active:scale-95"
              title="Stop sharing your screen"
            >
              <MonitorOff size={12} />
              <span>Stop Sharing</span>
            </button>
            {hostPreviewVisible && (
              <button
                ref={hidePreviewBtnRef}
                type="button"
                onClick={handleHideHostPreview}
                data-host-preview-toggle="hide"
                className="flex items-center gap-1.5 rounded-full bg-black/90 hover:bg-white/15 text-white border border-white/25 px-3 py-1 text-xs font-bold shadow transition active:scale-95"
                title="Hide local live self-preview"
              >
                <EyeOff size={12} aria-hidden="true" />
                <span>Hide live preview</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Host Audio Warning Notice (if no audio captured) */}
      {p.screenOwner === 'me' && p.screenAudioWarning && (
        <div className="max-w-md pointer-events-auto">
          <div className="text-xs text-amber-200/95 bg-ink-950/95 border border-amber-500/40 rounded-xl p-2.5 shadow-xl flex items-start gap-2">
            <span className="shrink-0 text-sm">💡</span>
            <p className="flex-1">{p.screenAudioWarning}</p>
          </div>
        </div>
      )}
    </>
  );

  // Silence the background direct video player while shared screen is in front
  useEffect(() => {
    const v = ref.current;
    if (!v || !showScreen) return;
    const prev = v.muted;
    v.muted = true;
    return () => { v.muted = prev; };
  }, [showScreen, ref]);

  return (
    <div
      ref={p.stageRef}
      className={`group bg-black ${
        p.isFs
          ? 'fixed inset-0 z-50 rounded-none'
          : `relative rounded-3xl isolate overflow-hidden shadow-[0_30px_80px_-30px_rgba(255,184,107,.35)] ring-1 ring-white/10 ${p.theater ? 'aspect-video max-h-[78vh] w-full' : 'aspect-video w-full'}`
      }`}
    >
      {/* Background Direct Video Player (Secondary) */}
      <video
        ref={ref}
        playsInline
        className={`h-full w-full bg-black object-contain transform-gpu ${showScreen ? 'invisible' : ''}`}
        onClick={() => (st.paused ? sync?.play() : sync?.pause())}
      />

      {/* 1. Active Screen Share (Primary Watch Experience) */}
      {showScreen && (
        showHostLiveVideo ? (
          <div className="absolute inset-0 overflow-hidden bg-black">
            <StreamVideo
              stream={p.screenStream}
              volume={p.screenOwner === 'me' ? 0 : screenVolume}
              muted={p.screenOwner === 'me' ? true : screenMuted}
              className="h-full w-full object-contain"
            />

            {/* Screen Status Badges, Host Controls & Audio Warning */}
            <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col items-start gap-2 pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)]">
              {screenHeaderContent}
            </div>
          </div>
        ) : (
          <div
            data-host-preview-paused="true"
            data-host-preview-layout="stacked"
            className="absolute inset-0 overflow-hidden flex flex-col bg-gradient-to-b from-ink-950 via-ink-900 to-black"
          >
            {/* Host status, Stop Sharing, and audio warning stack in-flow above the paused card so they cannot overlap at any Stage width */}
            <div className="pointer-events-none z-20 shrink-0 px-3 pt-3">
              <div className="flex flex-col items-start gap-2 pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)]">
                {screenHeaderContent}
              </div>
            </div>

            <div className="z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-2 pb-12 text-center">
              <div className="my-auto mx-auto max-w-md space-y-2">
                <div className="flex items-center justify-center gap-2 text-white">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sakura-500/15 text-sakura-300 ring-1 ring-sakura-400/30">
                    <MonitorUp size={16} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-base font-bold sm:text-lg">
                    Sharing your screen live
                  </h3>
                </div>
                <p className="text-xs text-paper/75 sm:text-sm">
                  Self-preview is off to keep your device smooth. Viewers still see your screen{p.hasScreenAudio ? ' and hear audio' : ''}.
                </p>
                <div className="flex justify-center pt-1">
                  <button
                    ref={showPreviewBtnRef}
                    type="button"
                    onClick={handleShowHostPreview}
                    data-host-preview-toggle="show"
                    title="Show local live self-preview"
                    className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-xs font-bold text-white shadow transition hover:bg-white/15 active:scale-95 focus-visible:outline-2 focus-visible:outline-lantern-400 sm:px-5 sm:py-2"
                  >
                    <Eye size={15} aria-hidden="true" />
                    <span>Show live preview</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* Top Right Controls: Accessible Fullscreen + In-Fullscreen Invite (Mobile & Desktop) */}
      {(hasContent || p.isFs) && (
        <div className="absolute right-3 top-3 z-30 flex items-center gap-2 pt-[env(safe-area-inset-top,0px)] pr-[env(safe-area-inset-right,0px)]">
          {p.isFs && p.onInvite && (
            <button
              type="button"
              onClick={p.onInvite}
              data-stage-invite-btn="true"
              className={`flex min-h-[36px] items-center gap-1.5 rounded-full border border-lantern-400/45 px-3 py-1.5 text-xs font-bold text-lantern-200 shadow-lg transition hover:bg-lantern-400 hover:text-ink-950 active:scale-95 ${
                isLocalScreenHost ? 'bg-ink-950/90' : 'bg-ink-950/80 backdrop-blur-md'
              }`}
              aria-label="Invite friends to room"
              title="Invite friends (link & QR)"
            >
              <UserPlus size={14} aria-hidden="true" />
              <span className="text-[11px] font-bold">Invite</span>
            </button>
          )}
          <button
            type="button"
            onClick={p.onFs}
            className={`flex items-center gap-1.5 rounded-full hover:bg-black text-white border border-white/25 px-3 py-1.5 text-xs font-bold shadow-lg transition active:scale-95 ${
              isLocalScreenHost ? 'bg-black/90' : 'bg-black/75 backdrop-blur-md'
            }`}
            aria-label={p.isFs ? 'Exit fullscreen' : 'Fullscreen'}
            title={p.isFs ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {p.isFs ? <Minimize size={15} /> : <Maximize size={15} />}
            <span className="text-[11px] font-bold">{p.isFs ? 'Exit' : 'Fullscreen'}</span>
          </button>
        </div>
      )}

      {/* 2. Screen Share Connecting State */}
      {!showScreen && p.screenStatus === 'connecting' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-ink-950 p-6 text-center">
          <div className="max-w-md space-y-3">
            <span className="h-12 w-12 animate-spin rounded-full border-4 border-white/20 border-t-lantern-400 mx-auto block" />
            <h3 className="font-display text-lg font-bold text-white">Connecting to {p.sharerName}'s screen share…</h3>
            <p className="text-sm text-paper/60">Establishing peer-to-peer WebRTC stream.</p>
          </div>
        </div>
      )}

      {/* 3. Screen Share Ended State */}
      {!showScreen && p.screenStatus === 'ended' && !p.source && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-ink-950/95 p-6 text-center">
          <div className="max-w-md space-y-3">
            <p className="text-4xl" aria-hidden>🎬</p>
            <h3 className="font-display text-lg font-bold text-white">Screen share has ended</h3>
            <p className="text-sm text-paper/60">{p.sharerName || 'The host'} stopped sharing their screen.</p>
            {p.isHost && (
              <button onClick={p.onStartScreen} className="btn-lantern text-xs font-bold mt-2 inline-flex items-center gap-1.5 px-4 py-2">
                <MonitorUp size={14} /> Share Screen Again
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4. Screen Share Disconnected / Failed State */}
      {!showScreen && p.screenStatus === 'failed' && !p.source && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-ink-950/95 p-6 text-center">
          <div className="max-w-md space-y-3">
            <p className="text-4xl" aria-hidden>⚠️</p>
            <h3 className="font-display text-lg font-bold text-rose-300">Screen share disconnected</h3>
            <p className="text-sm text-paper/70">The peer connection failed or was interrupted.</p>
            {p.isHost && (
              <button onClick={p.onStartScreen} className="btn-ghost text-xs font-bold mt-2 inline-flex items-center gap-1.5 px-4 py-2">
                <RefreshCw size={14} /> Retry Screen Share
              </button>
            )}
          </div>
        </div>
      )}

      {/* 5. Primary Idle Experience: Screen Sharing Call to Action */}
      {!showScreen && !p.source && p.screenStatus === 'idle' && (
        p.isHost ? (
          <div className="absolute inset-0 grid place-items-center bg-gradient-to-b from-ink-950 via-ink-900 to-black p-6 text-center">
            <div className="max-w-lg space-y-4">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-lantern-400/10 text-lantern-400 ring-1 ring-lantern-400/30 shadow-[0_0_50px_rgba(255,184,107,0.15)]">
                <MonitorUp size={40} />
              </div>
              <div>
                <h2 className="font-display text-2xl font-bold text-white">Start Watching Anime Together</h2>
                <p className="mt-1 text-sm text-paper/70">
                  Open your video in any player or browser tab, then stream it live to everyone in this room.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <button
                  onClick={p.onStartScreen}
                  className="btn-lantern flex items-center justify-center gap-2 px-6 py-3 text-sm font-extrabold shadow-xl w-full sm:w-auto"
                >
                  <MonitorUp size={18} />
                  <span>Share Screen &amp; Audio</span>
                </button>
                {p.onInvite && (p.peerCount ?? 1) <= 1 && (
                  <button
                    type="button"
                    onClick={p.onInvite}
                    data-idle-invite-btn="true"
                    className="btn-ghost flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold w-full sm:w-auto"
                  >
                    <UserPlus size={16} className="text-lantern-300" aria-hidden="true" />
                    <span>Invite Friends</span>
                  </button>
                )}
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-xs text-paper/70 text-left space-y-1">
                <p className="font-bold text-paper/90 flex items-center gap-1.5">
                  <Sparkles size={13} className="text-lantern-300" />
                  How to get high-quality sound:
                </p>
                <p>
                  Choose <strong>Browser Tab</strong> (or Chrome Tab) and check <strong>&quot;Also share tab audio&quot;</strong>. Everyone will hear high-fidelity stereo audio with no speech filters!
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center bg-gradient-to-b from-ink-950 via-ink-900 to-black p-6 text-center">
            <div className="max-w-md space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-sakura-500/10 text-sakura-400 ring-1 ring-sakura-500/20">
                <Tv size={32} className="animate-pulse" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300 mb-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-ping" />
                  Room Connected &amp; Ready
                </span>
                <h2 className="font-display text-xl font-bold text-white">Waiting for Host&apos;s Screen Stream</h2>
                <p className="mt-1 text-sm text-paper/70">
                  Grab your snacks! When <strong className="text-lantern-300">{p.hostName || 'the host'}</strong> shares their screen or anime tab, it will stream here live.
                </p>
              </div>
              <p className="text-xs text-paper/50 pt-2">
                🎙️ Voice chat and webcam are active while you wait — say hello below!
              </p>
            </div>
          </div>
        )
      )}

      {/* Optional fallback message if host selected a local file without screen sharing */}
      {!showScreen && p.source?.kind === 'local' && !p.localFile && p.viewMode === 'video' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-ink-950/90 p-6 text-center">
          <div className="max-w-md space-y-3">
            <p className="font-bold text-white">Host loaded local file: <span className="text-lantern-300">{p.source?.fileName}</span></p>
            <p className="text-xs text-paper/70">
              {p.isHost
                ? 'For the smoothest experience without asking guests to have the same file, share your screen instead!'
                : 'The host loaded a local video file. You can ask them to share their screen to watch together directly, or select a matching copy if you have one.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {p.isHost ? (
                <button onClick={p.onStartScreen} className="btn-lantern text-xs font-bold">
                  <MonitorUp size={14} /> Stream via Screen Share
                </button>
              ) : (
                <label className="btn-ghost text-xs cursor-pointer">
                  <Upload size={14} /> Pick local copy (optional)
                  <input type="file" accept="video/*" className="sr-only" onChange={(e) => e.target.files?.[0] && p.onPickLocal(e.target.files[0])} />
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Video playback error & buffering (direct MP4/HLS mode) */}
      {st.error && p.viewMode === 'video' && (
        <p role="alert" className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-2xl bg-ink-950/90 p-4 text-center text-sm">{st.error}</p>
      )}
      {st.buffering && p.viewMode === 'video' && !st.error && (
        <div className="absolute inset-0 grid place-items-center"><span className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-lantern-400" aria-label="Buffering" /></div>
      )}

      {/* Overlays */}
      <FloatLayer items={p.floats} />
      <FxLayer fx={p.fx} />
      <ToastLayer toasts={p.toasts} unread={p.unread} />
      <CountdownOverlay n={p.countdown} />

      {/* Fullscreen Top-Layer Recovery UI (voice autoplay & screen-share errors) */}
      {p.isFs && p.screenError && (
        <div className="pointer-events-none absolute inset-x-4 top-14 z-40 pt-[env(safe-area-inset-top,0px)] px-[env(safe-area-inset-left,0px)] sm:inset-x-auto sm:left-1/2 sm:w-full sm:max-w-lg sm:-translate-x-1/2">
          <div
            role="alert"
            data-stage-screen-error="true"
            className="pointer-events-auto flex items-center justify-between gap-3 rounded-2xl border border-sakura-400/35 bg-ink-950/95 px-4 py-2.5 text-sm text-sakura-200 shadow-2xl backdrop-blur-md"
          >
            <span>{p.screenError}</span>
            {p.onDismissScreenError && (
              <button
                type="button"
                onClick={p.onDismissScreenError}
                className="shrink-0 text-xs font-bold text-paper/80 hover:text-paper"
                aria-label="Dismiss screen share error"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      )}

      {p.isFs && p.voiceAudioBlocked && p.onRetryVoiceAudio && (
        <div className="absolute bottom-24 right-4 z-40 pb-[env(safe-area-inset-bottom,0px)] pr-[env(safe-area-inset-right,0px)]">
          <button
            type="button"
            onClick={p.onRetryVoiceAudio}
            data-voice-recovery="stage"
            className="btn-lantern flex items-center gap-2 px-4 py-2 text-xs font-extrabold shadow-xl"
          >
            <Volume2 size={15} />
            <span>Tap to enable voice audio</span>
          </button>
        </div>
      )}

      {/* Control Bar */}
      <ControlBar
        st={st}
        canControl={p.canControl}
        syncStatus={p.syncStatus}
        isFs={p.isFs}
        fsSupported={p.fsSupported}
        viewMode={p.viewMode}
        screenAvailable={!!p.screenStream}
        screenVolume={screenVolume}
        screenMuted={screenMuted}
        hasScreenAudio={p.hasScreenAudio}
        onScreenVolume={(v) => { setScreenVolume(v); if (v > 0) setScreenMuted(false); }}
        onScreenMute={() => setScreenMuted(!screenMuted)}
        onPlayPause={() => (st.paused ? sync?.play() : sync?.pause())}
        onSeek={(t) => sync?.seek(t)}
        onVolume={(v) => { if (ref.current) { ref.current.volume = v; ref.current.muted = v === 0; } }}
        onMute={() => { if (ref.current) ref.current.muted = !ref.current.muted; }}
        onFs={p.onFs}
        onViewMode={p.onViewMode}
        onResume={() => sync?.resume()}
      />
    </div>
  );
}
