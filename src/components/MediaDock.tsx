import { Mic, MicOff, MonitorOff, MonitorUp, Sparkles, Video, VideoOff, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MediaManager, describeMediaError, type MediaKind } from '../media/mediaManager';
import { resolveScreenShareControl } from '../lib/roomUi';
import type { Peer } from '../lib/types';

export interface AudioElementLike {
  srcObject: MediaProvider | null;
  play?: () => Promise<void> | void;
  pause?: () => void;
}

/**
 * Attach a remote voice MediaStream to an <audio> element with addtrack/removetrack updates,
 * NotAllowedError autoplay blocking detection, and clean teardown on unmount/replacement.
 */
export function attachRemoteAudioStream(
  el: AudioElementLike,
  stream: MediaStream,
  onBlockedChange?: (blocked: boolean) => void
): () => void {
  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }

  const attemptPlay = () => {
    try {
      const result = el.play?.();
      if (result && typeof (result as Promise<void>).then === 'function') {
        (result as Promise<void>)
          .then(() => {
            onBlockedChange?.(false);
          })
          .catch((err: unknown) => {
            const name = (err as { name?: string } | null)?.name;
            if (name === 'NotAllowedError') {
              onBlockedChange?.(true);
            }
          });
      }
    } catch (err: unknown) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'NotAllowedError') {
        onBlockedChange?.(true);
      }
    }
  };

  attemptPlay();

  const handleAddTrack = () => {
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    attemptPlay();
  };

  const handleRemoveTrack = () => {
    const remainingAudio = typeof stream.getAudioTracks === 'function' ? stream.getAudioTracks().length : 1;
    if (remainingAudio === 0) {
      el.pause?.();
      onBlockedChange?.(false);
    } else {
      attemptPlay();
    }
  };

  stream.addEventListener?.('addtrack', handleAddTrack);
  stream.addEventListener?.('removetrack', handleRemoveTrack);

  return () => {
    stream.removeEventListener?.('addtrack', handleAddTrack);
    stream.removeEventListener?.('removetrack', handleRemoveTrack);
    el.pause?.();
    el.srcObject = null;
    onBlockedChange?.(false);
  };
}

function Tile({ stream, label }: { stream: MediaStream; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <figure className="relative w-28 shrink-0 overflow-hidden rounded-xl bg-black"><video ref={ref} autoPlay playsInline muted className="aspect-video w-full object-cover" /><figcaption className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] font-bold">{label}</figcaption></figure>;
}

function RemoteAudio({
  peerId,
  stream,
  onRegisterEl,
  onBlockedChange
}: {
  peerId: string;
  stream: MediaStream;
  onRegisterEl: (peerId: string, el: HTMLAudioElement | null) => void;
  onBlockedChange: (peerId: string, blocked: boolean) => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    onRegisterEl(peerId, el);
    const detach = attachRemoteAudioStream(el, stream, (blocked) => onBlockedChange(peerId, blocked));
    return () => {
      detach();
      onRegisterEl(peerId, null);
    };
  }, [peerId, stream, onRegisterEl, onBlockedChange]);

  return <audio ref={ref} autoPlay playsInline />;
}

/**
 * Persistent voice-chat audio layer rendered outside fullscreen-hidden UI
 * so entering or exiting fullscreen never unmounts remote audio elements.
 */
export function RemoteAudioReceivers({
  media,
  suppressFloatingPrompt = false,
  onBlockedStateChange
}: {
  media: MediaManager;
  suppressFloatingPrompt?: boolean;
  onBlockedStateChange?: (blocked: boolean, retry: () => void) => void;
}) {
  useSyncExternalStore((cb) => media.subscribe(cb), () => media.version, () => media.version);
  const audioElsRef = useRef<Record<string, HTMLAudioElement | null>>({});
  const [blockedPeers, setBlockedPeers] = useState<Record<string, boolean>>({});

  const registerEl = useCallback((peerId: string, el: HTMLAudioElement | null) => {
    if (el) audioElsRef.current[peerId] = el;
    else delete audioElsRef.current[peerId];
  }, []);

  const handleBlockedChange = useCallback((peerId: string, blocked: boolean) => {
    setBlockedPeers((prev) => {
      if (Boolean(prev[peerId]) === blocked) return prev;
      const next = { ...prev };
      if (blocked) next[peerId] = true;
      else delete next[peerId];
      return next;
    });
  }, []);

  const remotes = [...media.remote.entries()];
  const remotesRef = useRef(remotes);
  remotesRef.current = remotes;
  const hasBlockedAudio = remotes.some(([id, r]) => r.mic && blockedPeers[id]);

  const handleRetryAudio = useCallback(() => {
    for (const [id, r] of remotesRef.current) {
      if (!r.mic) continue;
      const el = audioElsRef.current[id];
      if (!el) continue;
      if (el.srcObject !== r.mic) el.srcObject = r.mic;
      try {
        const res = el.play?.();
        if (res && typeof res.then === 'function') {
          res.then(() => handleBlockedChange(id, false)).catch(() => {});
        } else {
          handleBlockedChange(id, false);
        }
      } catch {
        // Still blocked; keep recovery prompt visible
      }
    }
  }, [handleBlockedChange]);

  useEffect(() => {
    onBlockedStateChange?.(hasBlockedAudio, handleRetryAudio);
  }, [hasBlockedAudio, handleRetryAudio, onBlockedStateChange]);

  useEffect(() => {
    return () => {
      onBlockedStateChange?.(false, () => {});
    };
  }, [onBlockedStateChange]);

  return (
    <>
      <div className="sr-only" aria-hidden="true" data-voice-audio-layer="true">
        {remotes.map(
          ([id, r]) =>
            r.mic && (
              <RemoteAudio
                key={id + 'a'}
                peerId={id}
                stream={r.mic}
                onRegisterEl={registerEl}
                onBlockedChange={handleBlockedChange}
              />
            )
        )}
      </div>
      {hasBlockedAudio && !suppressFloatingPrompt && (
        <div className="fixed bottom-20 right-4 z-[60]">
          <button
            type="button"
            onClick={handleRetryAudio}
            data-voice-recovery="external"
            className="btn-lantern flex items-center gap-2 px-4 py-2 text-xs font-extrabold shadow-xl"
          >
            <Volume2 size={15} />
            <span>Tap to enable voice audio</span>
          </button>
        </div>
      )}
    </>
  );
}

export function MediaDock({ media, peers, myId, isHost }: { media: MediaManager; peers: Peer[]; myId: string; isHost?: boolean }) {
  useSyncExternalStore((cb) => media.subscribe(cb), () => media.version, () => media.version);
  const [err, setErr] = useState('');
  const [tipOpen, setTipOpen] = useState(false);
  const sup = MediaManager.support();
  const remoteSharer = media.remoteSharer();
  const nameOf = (id: string) => peers.find((p) => p.clientId === id)?.nickname ?? 'Someone';

  const isScreenLocal = media.isLocal('screen');
  const screenControl = resolveScreenShareControl(Boolean(isHost), isScreenLocal);

  const toggle = async (kind: MediaKind) => {
    setErr('');
    try {
      if (media.isLocal(kind)) media.stop(kind);
      else {
        if (kind === 'screen' && !isHost) {
          setErr('Only the room host can share screen.');
          return;
        }
        if (kind === 'screen' && remoteSharer) { setErr(`${nameOf(remoteSharer)} is already sharing. Only one screen can be shared at a time.`); return; }
        await media.start(kind);
      }
    } catch (e) { setErr(describeMediaError(e, kind).message); }
  };

  const hasLocalScreenAudio = media.hasScreenAudio();
  const hasRemoteScreenAudio = remoteSharer ? media.hasScreenAudio(remoteSharer) : false;
  const remotes = [...media.remote.entries()];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Show Stop button in dock only for non-host lingering local capture recovery; primary host CTA lives in Header & Stage */}
        {screenControl.visible && (!isHost || screenControl.action === 'stop') && screenControl.action === 'stop' && (
          <button
            type="button"
            className="btn min-h-[40px] border border-[#343044]/15 bg-[#F6C6B8] text-[#343044] hover:bg-[#f2b3a1]"
            aria-pressed={isScreenLocal}
            onClick={() => void toggle('screen')}
            disabled={!sup.webrtc}
          >
            <MonitorOff size={16} aria-hidden="true" />
            <span>Stop Sharing</span>
          </button>
        )}

        {/* Voice and Webcam toggles */}
        <button
          type="button"
          className={`btn min-h-[40px] ${
            media.isLocal('mic')
              ? 'border border-[#343044]/15 bg-[#C9DCD2] text-[#1F4B38] hover:bg-[#b8d2c4]'
              : 'border border-[#343044]/15 bg-[#FFF4E8] text-[#343044] hover:border-[#343044]/30 hover:bg-[#C9DCD2]/35'
          }`}
          aria-pressed={media.isLocal('mic')}
          onClick={() => void toggle('mic')}
          disabled={!sup.webrtc}
        >
          {media.isLocal('mic') ? <Mic size={16} /> : <MicOff size={16} />}
          <span>{media.isLocal('mic') ? 'Mic on' : 'Mic off'}</span>
        </button>

        <button
          type="button"
          className={`btn min-h-[40px] ${
            media.isLocal('cam')
              ? 'border border-[#343044]/15 bg-[#D9D0F0] text-[#343044] hover:bg-[#ccc0eb]'
              : 'border border-[#343044]/15 bg-[#FFF4E8] text-[#343044] hover:border-[#343044]/30 hover:bg-[#D9D0F0]/35'
          }`}
          aria-pressed={media.isLocal('cam')}
          onClick={() => void toggle('cam')}
          disabled={!sup.webrtc}
        >
          {media.isLocal('cam') ? <Video size={16} /> : <VideoOff size={16} />}
          <span>{media.isLocal('cam') ? 'Camera on' : 'Camera off'}</span>
        </button>

        <button
          type="button"
          aria-expanded={tipOpen}
          onClick={() => setTipOpen((v) => !v)}
          className="ml-auto inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#343044]/14 bg-[#FFF4E8] px-3 py-1 text-xs font-bold text-[#56506B] transition hover:border-[#343044]/30 hover:text-[#343044]"
        >
          <Sparkles size={12} className="text-[#946200]" aria-hidden="true" />
          <span>Audio tip</span>
        </button>
      </div>

      {tipOpen && (
        <div className="rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] p-3 text-xs text-[#56506B]">
          For stereo show audio, choose <strong className="text-[#343044]">Browser Tab</strong> (or Chrome Tab) when prompted and enable{' '}
          <strong className="text-[#343044]">&quot;Also share tab audio&quot;</strong>.
        </div>
      )}

      {/* Screen Sharing Status & Audio Warnings */}
      {isScreenLocal && (
        <div className="space-y-2 rounded-2xl border border-[#F6C6B8] bg-[#F6C6B8]/30 p-3 text-sm text-[#343044]">
          <div className="flex items-center justify-between gap-2 font-bold">
            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#9F3A38] animate-pulse" />
              You are sharing your screen
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${hasLocalScreenAudio ? 'bg-[#C9DCD2] text-[#1F4B38]' : 'bg-[#F4D98D] text-[#343044]'}`}>
              {hasLocalScreenAudio ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {hasLocalScreenAudio ? 'Audio active' : 'No audio track'}
            </span>
          </div>
          {media.screenAudioWarning && (
            <div className="space-y-1.5 rounded-xl border border-[#F4D98D] bg-[#FFFAF4] p-2.5 text-xs text-[#343044]">
              <p className="flex items-start gap-1.5 font-semibold">
                <span className="shrink-0 text-sm">💡</span>
                <span>{media.screenAudioWarning}</span>
              </p>
              {!hasLocalScreenAudio && (
                <p className="border-t border-[#343044]/10 pt-1.5 text-[11px] text-[#56506B]">
                  <strong>Voice chat note:</strong> You can use the separate <strong>Mic on</strong> button above to speak with everyone in the room while sharing, but microphone voice chat will not broadcast the show&apos;s internal tab or system audio.
                </p>
              )}
            </div>
          )}
          {!isHost && (
            <p className="border-t border-[#343044]/10 pt-1.5 text-xs font-medium text-[#343044]">
              Hosting role was transferred to another member. You can stop your local screen capture using the button above.
            </p>
          )}
        </div>
      )}

      {remoteSharer && (
        <div className="flex items-center justify-between rounded-2xl border border-[#D9D0F0] bg-[#D9D0F0]/35 px-3 py-2 text-sm font-bold text-[#343044]">
          <span className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#343044] animate-pulse" />
            {nameOf(remoteSharer)} is sharing their screen
          </span>
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${hasRemoteScreenAudio ? 'bg-[#C9DCD2] text-[#1F4B38]' : 'bg-[#FFFAF4] text-[#56506B]'}`}>
            {hasRemoteScreenAudio ? <Volume2 size={12} /> : <VolumeX size={12} />}
            {hasRemoteScreenAudio ? 'Stereo audio' : 'No audio'}
          </span>
        </div>
      )}

      {err && <p role="alert" className="text-sm font-medium text-[#9F3A38]">{err}</p>}
      {!sup.secure && <p className="text-xs font-medium text-[#946200]">Screen, voice and camera need HTTPS or localhost.</p>}

      {/* Webcams */}
      {(media.local.cam || remotes.some(([, r]) => r.cam)) && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {media.local.cam && <Tile stream={media.local.cam} label="You" />}
          {remotes.map(([id, r]) => r.cam && <Tile key={id} stream={r.cam} label={nameOf(id)} />)}
        </div>
      )}

      {/* Voice chat audio receivers are mounted persistently via <RemoteAudioReceivers /> in RoomPage */}
    </div>
  );
}
