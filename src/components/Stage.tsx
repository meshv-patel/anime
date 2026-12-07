import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  AlertTriangle,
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
        <div
          className={`absolute inset-0 z-30 grid place-items-center bg-[#343044]/90 p-4 text-center ${
            muted ? '' : 'backdrop-blur-sm'
          }`}
        >
          <button
            type="button"
            onClick={handleUnblock}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#F4D98D] px-6 py-3 text-sm font-extrabold text-[#343044] shadow-2xl transition hover:bg-[#fae4a6] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D]"
          >
            <Volume2 size={18} aria-hidden="true" />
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
  canShareScreen?: boolean;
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
  isRoomOwner?: boolean;
  hostAuthPending?: boolean;
  hostKeyError?: string | null;
  connStatus?: 'connecting' | 'connected' | 'reconnecting' | 'offline';
  presenceSynced?: boolean;
  onRetryHostAuthority?: () => void;
}

interface HostPreviewSession {
  owner: 'me' | string | null;
  stream: MediaStream | null;
  visible: boolean;
}

export function Stage(p: Props) {
  const [screenVolume, setScreenVolume] = useState(1);
  const [screenMuted, setScreenMuted] = useState(false);
  const hostCanShare = p.canShareScreen ?? p.isHost;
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
        <span
          className={`inline-flex min-h-[28px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold shadow-lg ${
            isLocalScreenHost
              ? 'border-[#F6C6B8]/60 bg-[#343044]/95 text-[#FFF4E8]'
              : 'border-[#F6C6B8]/55 bg-[#343044]/90 text-[#FFF4E8]'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-[#F6C6B8] animate-pulse motion-reduce:animate-none" />
          {p.screenOwner === 'me' ? 'You are sharing' : `LIVE • ${p.sharerName}'s Screen`}
        </span>
        <span
          className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold shadow ${
            isLocalScreenHost
              ? p.hasScreenAudio
                ? 'border-[#C9DCD2]/60 bg-[#343044]/95 text-[#C9DCD2]'
                : 'border-[#F4D98D]/60 bg-[#343044]/95 text-[#F4D98D]'
              : `backdrop-blur-md ${
                  p.hasScreenAudio
                    ? 'border-[#C9DCD2]/50 bg-[#343044]/85 text-[#C9DCD2]'
                    : 'border-[#F4D98D]/50 bg-[#343044]/85 text-[#F4D98D]'
                }`
          }`}
        >
          {p.hasScreenAudio ? <Volume2 size={12} aria-hidden="true" /> : <VolumeX size={12} aria-hidden="true" />}
          {p.hasScreenAudio ? 'Stereo Audio' : 'No Audio'}
        </span>
        {p.screenOwner === 'me' && (
          <>
            <button
              type="button"
              onClick={p.onStopScreen}
              className="group/stop inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-[#F6C6B8]/70 bg-[#FFFAF4] px-3 py-1 text-xs font-bold text-[#343044] shadow transition hover:bg-[#F6C6B8] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D]"
              title="Stop sharing your screen"
            >
              <MonitorOff size={12} className="text-[#9F3A38]" aria-hidden="true" />
              <span>Stop Sharing</span>
            </button>
            {hostPreviewVisible && (
              <button
                ref={hidePreviewBtnRef}
                type="button"
                onClick={handleHideHostPreview}
                data-host-preview-toggle="hide"
                className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-[#343044]/20 bg-[#FFFAF4] px-3 py-1 text-xs font-bold text-[#343044] shadow transition hover:bg-[#F4D98D] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D]"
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
          <div className="flex items-start gap-2 rounded-2xl border border-[#F4D98D] bg-[#FFF4E8] p-2.5 text-xs text-[#343044] shadow-lg">
            <VolumeX size={14} className="mt-0.5 shrink-0 text-[#946200]" aria-hidden="true" />
            <p className="flex-1 font-medium text-[#343044]">{p.screenAudioWarning}</p>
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
          : `relative rounded-3xl isolate overflow-hidden ring-1 ring-[#343044]/12 shadow-[0_22px_50px_-24px_rgba(52,48,68,0.28)] ${p.theater ? 'aspect-video max-h-[78vh] w-full' : 'aspect-video w-full'}`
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
            className="absolute inset-0 overflow-hidden flex flex-col bg-gradient-to-br from-[#FFF4E8] via-[#FFFAF4] to-[#F7ECE1]"
          >
            {/* Host status, Stop Sharing, and audio warning stack in-flow above the paused card so they cannot overlap at any Stage width */}
            <div className="pointer-events-none z-20 shrink-0 px-3 pt-3">
              <div className="flex flex-col items-start gap-2 pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)]">
                {screenHeaderContent}
              </div>
            </div>

            <div className="z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-2 pb-12 text-center">
              <div className="my-auto mx-auto max-w-md space-y-2 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] px-5 py-4 shadow-[0_18px_40px_-24px_rgba(52,48,68,0.22)]">
                <div className="flex items-center justify-center gap-2 text-[#343044]">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4D98D]/45 text-[#343044]">
                    <MonitorUp size={16} aria-hidden="true" />
                  </span>
                  <h3 className="font-display text-base font-extrabold sm:text-lg">
                    Sharing your screen live
                  </h3>
                </div>
                <p className="text-xs text-[#56506B] sm:text-sm">
                  Self-preview is paused to keep your device smooth. Viewers still see your screen{p.hasScreenAudio ? ' and hear audio' : ''}.
                </p>
                <div className="flex justify-center pt-1">
                  <button
                    ref={showPreviewBtnRef}
                    type="button"
                    onClick={handleShowHostPreview}
                    data-host-preview-toggle="show"
                    title="Show local live self-preview"
                    className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-full bg-[#343044] px-4 py-1.5 text-xs font-bold text-[#FFF4E8] shadow transition hover:bg-[#46415c] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044] sm:px-5 sm:py-2"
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
              className={`flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#F4D98D]/60 px-3 py-1.5 text-xs font-bold text-[#F4D98D] shadow-lg transition hover:bg-[#F4D98D] hover:text-[#343044] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${
                isLocalScreenHost ? 'bg-[#343044]/95' : 'bg-[#343044]/85 backdrop-blur-md'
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
            className={`flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#FFF4E8]/25 px-3 py-1.5 text-xs font-bold text-[#FFF4E8] shadow-lg transition hover:bg-[#46415c] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${
              isLocalScreenHost ? 'bg-[#343044]/95' : 'bg-[#343044]/85 backdrop-blur-md'
            }`}
            aria-label={p.isFs ? 'Exit fullscreen' : 'Fullscreen'}
            title={p.isFs ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {p.isFs ? <Minimize size={15} aria-hidden="true" /> : <Maximize size={15} aria-hidden="true" />}
            <span className="text-[11px] font-bold">{p.isFs ? 'Exit' : 'Fullscreen'}</span>
          </button>
        </div>
      )}

      {/* 2. Screen Share Connecting State */}
      {!showScreen && p.screenStatus === 'connecting' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-br from-[#FFF4E8] via-[#FFFAF4] to-[#F7ECE1] p-4 sm:p-6 text-center">
          <div className="max-w-md space-y-3 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] px-6 py-5 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.22)]">
            <span className="mx-auto block h-10 w-10 animate-spin rounded-full border-4 border-[#343044]/15 border-t-[#343044] motion-reduce:animate-none" />
            <h3 className="font-display text-base font-extrabold text-[#343044] sm:text-lg">
              Connecting to {p.sharerName}&apos;s screen share…
            </h3>
            <p className="text-xs text-[#56506B] sm:text-sm">Establishing direct peer-to-peer stream.</p>
          </div>
        </div>
      )}

      {/* 3. Screen Share Ended State */}
      {!showScreen && p.screenStatus === 'ended' && !p.source && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-br from-[#FFF4E8] via-[#FFFAF4] to-[#F7ECE1] p-4 sm:p-6 text-center">
          <div className="max-w-md space-y-3 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] px-6 py-5 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.22)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D9D0F0]/40 text-[#343044]">
              <MonitorOff size={22} aria-hidden="true" />
            </div>
            <h3 className="font-display text-base font-extrabold text-[#343044] sm:text-lg">Screen share has ended</h3>
            <p className="text-xs text-[#56506B] sm:text-sm">
              {p.sharerName || 'The host'} stopped sharing their screen.
            </p>
            {(hostCanShare || p.isRoomOwner) && (
              <button
                type="button"
                disabled={!hostCanShare}
                onClick={p.onStartScreen}
                className="mt-1 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#343044] px-5 py-2 text-xs font-extrabold text-[#FFF4E8] shadow transition hover:bg-[#46415c] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <MonitorUp size={15} className="text-[#F4D98D]" aria-hidden="true" />
                <span>Share Screen &amp; Audio</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4. Screen Share Disconnected / Failed State */}
      {!showScreen && p.screenStatus === 'failed' && !p.source && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-br from-[#FFF4E8] via-[#FFFAF4] to-[#F7ECE1] p-4 sm:p-6 text-center">
          <div className="max-w-md space-y-3 rounded-3xl border border-[#F6C6B8] bg-[#FFFAF4] px-6 py-5 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.22)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F6C6B8]/40 text-[#9F3A38]">
              <AlertTriangle size={22} aria-hidden="true" />
            </div>
            <h3 className="font-display text-base font-extrabold text-[#343044] sm:text-lg">Screen share disconnected</h3>
            <p className="text-xs text-[#56506B] sm:text-sm">
              The peer connection failed or was interrupted. Check your connection and try again.
            </p>
            {(hostCanShare || p.isRoomOwner) && (
              <button
                type="button"
                disabled={!hostCanShare}
                onClick={p.onStartScreen}
                className="mt-1 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#343044] px-5 py-2 text-xs font-extrabold text-[#FFF4E8] shadow transition hover:bg-[#46415c] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044] disabled:cursor-not-allowed disabled:opacity-55"
              >
                <RefreshCw size={14} className="text-[#F4D98D]" aria-hidden="true" />
                <span>Retry Screen &amp; Audio</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 5. Primary Idle Experience: Screen Sharing Call to Action */}
      {!showScreen && !p.source && p.screenStatus === 'idle' && (
        hostCanShare ? (
          <div className="absolute inset-0 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top_right,_rgba(246,198,184,0.26),_transparent_56%),radial-gradient(ellipse_at_bottom_left,_rgba(217,208,240,0.28),_transparent_58%),linear-gradient(180deg,#FFF4E8_0%,#FFFAF4_55%,#F8EDE0_100%)] p-3.5 text-center sm:p-6">
            <div className="my-auto mx-auto w-full max-w-lg space-y-3 sm:space-y-4">
              <div className="mx-auto hidden h-14 w-14 items-center justify-center rounded-2xl border border-[#343044]/10 bg-[#F4D98D]/45 text-[#343044] shadow-sm sm:flex">
                <MonitorUp size={28} aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#343044] sm:text-2xl">
                  Start Watching Anime Together
                </h2>
                <p className="mx-auto mt-1 max-w-md text-xs text-[#56506B] sm:text-sm">
                  Open an episode in a browser tab or media player, then stream it live to the room.
                </p>
              </div>
              <div className="flex flex-col items-center justify-center gap-2 pt-0.5 sm:flex-row sm:gap-3 sm:pt-1">
                <button
                  type="button"
                  onClick={p.onStartScreen}
                  data-stage-share-btn="true"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#343044] px-6 py-2.5 text-xs font-extrabold text-[#FFF4E8] shadow-[0_12px_28px_-12px_rgba(52,48,68,0.5)] transition hover:bg-[#46415c] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044] sm:w-auto sm:text-sm"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-[#F4D98D] text-[#343044]">
                    <MonitorUp size={14} aria-hidden="true" />
                  </span>
                  <span>Share Screen &amp; Audio</span>
                </button>
                {p.onInvite && (p.peerCount ?? 1) <= 1 && (
                  <button
                    type="button"
                    onClick={p.onInvite}
                    data-idle-invite-btn="true"
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#343044]/15 bg-[#FFFAF4] px-5 py-2.5 text-xs font-bold text-[#343044] shadow-sm transition hover:border-[#343044]/30 hover:bg-[#F6C6B8]/25 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044] sm:w-auto sm:text-sm"
                  >
                    <UserPlus size={15} className="text-[#343044]" aria-hidden="true" />
                    <span>Invite Friends</span>
                  </button>
                )}
              </div>
              <p className="mx-auto hidden max-w-md items-center justify-center gap-1.5 rounded-full border border-[#343044]/12 bg-[#FFFAF4]/90 px-3.5 py-1.5 text-[11px] text-[#56506B] sm:inline-flex">
                <Sparkles size={12} className="shrink-0 text-[#946200]" aria-hidden="true" />
                <span>
                  Tip: pick <strong className="text-[#343044]">Browser Tab</strong> +{' '}
                  <strong className="text-[#343044]">&quot;Also share tab audio&quot;</strong> for stereo sound.
                </span>
              </p>
            </div>
          </div>
        ) : p.isRoomOwner ? (
          <div className="absolute inset-0 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,_rgba(244,217,141,0.28),_transparent_62%),linear-gradient(180deg,#FFF4E8_0%,#FFFAF4_55%,#F8EDE0_100%)] p-4 text-center sm:p-6">
            <div className="my-auto mx-auto max-w-md space-y-3 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] px-6 py-5 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.22)]">
              <div className="mx-auto hidden h-12 w-12 items-center justify-center rounded-2xl bg-[#F4D98D]/45 text-[#343044] sm:flex">
                <MonitorUp size={24} aria-hidden="true" />
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F4D98D] bg-[#F4D98D]/30 px-3 py-1 text-xs font-bold text-[#343044]">
                {p.hostKeyError
                  ? 'Host Verification Needed'
                  : p.connStatus === 'offline'
                  ? 'Realtime Offline'
                  : p.connStatus === 'connecting'
                  ? 'Connecting to Room…'
                  : p.connStatus === 'reconnecting'
                  ? 'Reconnecting Room…'
                  : p.hostAuthPending
                  ? 'Verifying Host Connection…'
                  : !p.presenceSynced
                  ? 'Syncing Host Presence…'
                  : 'Another Host Tab Active'}
              </span>
              <h2 className="font-display text-lg font-extrabold text-[#343044] sm:text-xl">
                {p.hostKeyError ? 'Screen Sharing Paused Until Verified' : 'Finishing Your Host Session Setup'}
              </h2>
              <p className="text-xs text-[#56506B] sm:text-sm">
                {p.hostKeyError
                  ? p.hostKeyError
                  : p.connStatus === 'connected' && !p.hostAuthPending && !p.presenceSynced
                  ? 'You are the room host — syncing live room presence before starting screen sharing.'
                  : p.connStatus === 'connected' && !p.hostAuthPending && p.presenceSynced
                  ? 'A newer host browser tab is currently active for screen sharing in this room.'
                  : 'You are the room host — waiting for the live connection and signing check to settle before starting screen sharing.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled
                  data-stage-share-btn="true"
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full bg-[#343044]/40 px-5 py-2 text-xs font-extrabold text-[#FFF4E8] cursor-not-allowed"
                >
                  <MonitorUp size={15} aria-hidden="true" />
                  <span>Share Screen &amp; Audio</span>
                </button>
                {p.onRetryHostAuthority && (p.hostKeyError || p.hostAuthPending) && (
                  <button
                    type="button"
                    onClick={p.onRetryHostAuthority}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-[#343044]/20 bg-[#FFF4E8] px-4 py-2 text-xs font-bold text-[#343044] transition hover:bg-[#F4D98D]/35 focus-visible:outline-2 focus-visible:outline-[#343044]"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Retry Verification</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,_rgba(201,220,210,0.32),_transparent_62%),linear-gradient(180deg,#FFF4E8_0%,#FFFAF4_55%,#F8EDE0_100%)] p-4 text-center sm:p-6">
            <div className="my-auto mx-auto max-w-md space-y-3 sm:space-y-4">
              <div className="mx-auto hidden h-14 w-14 items-center justify-center rounded-2xl border border-[#343044]/10 bg-[#D9D0F0]/45 text-[#343044] sm:flex">
                <Tv size={26} aria-hidden="true" />
              </div>
              <div>
                <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#343044]/12 bg-[#C9DCD2]/50 px-3 py-1 text-xs font-bold text-[#1F4B38]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1F4B38]" />
                  Room Connected &amp; Ready
                </span>
                <h2 className="font-display text-lg font-extrabold text-[#343044] sm:text-xl">
                  Waiting for Host&apos;s Screen Stream
                </h2>
                <p className="mt-1 text-xs text-[#56506B] sm:text-sm">
                  Grab a snack — when <strong className="text-[#343044]">{p.hostName || 'the host'}</strong> shares their tab or player, playback will appear right here.
                </p>
              </div>
              <p className="text-[11px] text-[#56506B] sm:text-xs">
                Voice chat and camera controls are ready below while you wait.
              </p>
            </div>
          </div>
        )
      )}

      {/* Optional fallback message if host selected a local file without screen sharing */}
      {!showScreen && p.source?.kind === 'local' && !p.localFile && p.viewMode === 'video' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-br from-[#FFF4E8] via-[#FFFAF4] to-[#F7ECE1] p-4 sm:p-6 text-center">
          <div className="max-w-md space-y-3 rounded-3xl border border-[#343044]/12 bg-[#FFFAF4] px-6 py-5 shadow-[0_20px_48px_-24px_rgba(52,48,68,0.22)]">
            <p className="font-bold text-[#343044]">
              Host loaded local file: <span className="underline decoration-[#F4D98D] decoration-2">{p.source?.fileName}</span>
            </p>
            <p className="text-xs text-[#56506B]">
              {hostCanShare || p.isRoomOwner
                ? 'For the smoothest experience without asking guests to match the file, share your screen instead.'
                : 'Ask the host to share their screen, or load your own matching copy of this file.'}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {hostCanShare || p.isRoomOwner ? (
                <button
                  type="button"
                  disabled={!hostCanShare}
                  onClick={p.onStartScreen}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#343044] px-4 py-2 text-xs font-extrabold text-[#FFF4E8] transition hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <MonitorUp size={14} className="text-[#F4D98D]" aria-hidden="true" />
                  <span>Share Screen &amp; Audio</span>
                </button>
              ) : (
                <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full border border-[#343044]/18 bg-[#FFF4E8] px-4 py-2 text-xs font-bold text-[#343044] transition hover:bg-[#F4D98D]/35">
                  <Upload size={14} aria-hidden="true" />
                  <span>Pick local copy (optional)</span>
                  <input type="file" accept="video/*" className="sr-only" onChange={(e) => e.target.files?.[0] && p.onPickLocal(e.target.files[0])} />
                </label>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Video playback error & buffering (direct MP4/HLS mode) */}
      {st.error && p.viewMode === 'video' && (
        <p role="alert" className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-2xl border border-[#F6C6B8] bg-[#FFFAF4] p-4 text-center text-sm font-semibold text-[#343044] shadow-xl">
          {st.error}
        </p>
      )}
      {st.buffering && p.viewMode === 'video' && !st.error && (
        <div className="absolute inset-0 grid place-items-center bg-black/55">
          <span className="h-10 w-10 animate-spin rounded-full border-4 border-[#FFF4E8]/25 border-t-[#F4D98D] motion-reduce:animate-none" aria-label="Buffering" />
        </div>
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
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-2xl border border-[#F6C6B8] px-4 py-2.5 text-sm text-[#343044] shadow-2xl ${
              isLocalScreenHost ? 'bg-[#FFFAF4]' : 'bg-[#FFFAF4]/95 backdrop-blur-md'
            }`}
          >
            <span className="font-medium">{p.screenError}</span>
            {p.onDismissScreenError && (
              <button
                type="button"
                onClick={p.onDismissScreenError}
                className="min-h-[32px] shrink-0 rounded-full bg-[#343044] px-3 text-xs font-bold text-[#FFF4E8] transition hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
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
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#F4D98D] px-4 py-2 text-xs font-extrabold text-[#343044] shadow-xl transition hover:bg-[#fae4a6] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044]"
          >
            <Volume2 size={15} aria-hidden="true" />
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
