import { Maximize, Minimize, Pause, Play, Volume2, VolumeX, MonitorUp, Film } from 'lucide-react';
import { useState } from 'react';
import { resolveEffectiveControlMode } from '../lib/roomUi';
import type { SyncStatus } from '../services/syncService';
import type { VideoState } from '../hooks/useVideoElement';

const fmt = (s: number) => { const t = Math.max(0, Math.floor(s)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(x).padStart(2, '0')}`; };
const STATUS: Record<SyncStatus, { t: string; c: string }> = {
  idle: { t: 'No video yet', c: 'border border-[#FFF4E8]/20 bg-[#343044]/90 text-[#FFF4E8]/85' },
  synced: { t: 'In sync', c: 'border border-[#C9DCD2]/50 bg-[#343044]/90 text-[#C9DCD2]' },
  correcting: { t: 'Catching up…', c: 'border border-[#F4D98D]/55 bg-[#343044]/90 text-[#F4D98D]' },
  'waiting-source': { t: 'Waiting for video', c: 'border border-[#D9D0F0]/55 bg-[#343044]/90 text-[#D9D0F0]' },
  'needs-interaction': { t: 'Tap to join playback', c: 'bg-[#F4D98D] text-[#343044] hover:bg-[#fae4a6] shadow-md' }
};

interface Props {
  st: VideoState; canControl: boolean; syncStatus: SyncStatus; isFs: boolean; fsSupported: boolean;
  viewMode: 'video' | 'screen'; screenAvailable: boolean;
  screenVolume?: number; screenMuted?: boolean; hasScreenAudio?: boolean;
  onPlayPause(): void; onSeek(t: number): void; onVolume(v: number): void; onMute(): void;
  onScreenVolume?(v: number): void; onScreenMute?(): void;
  onFs(): void; onViewMode(m: 'video' | 'screen'): void; onResume(): void;
}

export function ControlBar(p: Props) {
  const [drag, setDrag] = useState<number | null>(null);
  const { st } = p;
  const s = STATUS[p.syncStatus];
  const effectiveMode = resolveEffectiveControlMode(p.viewMode, p.screenAvailable);
  const disabledMsg = p.canControl ? undefined : 'Only the host can control playback in this room';
  const playable = effectiveMode === 'video' && st.ready;
  const playbackTitle = !p.canControl ? disabledMsg : !st.ready ? 'Load a video first' : st.paused ? 'Play' : 'Pause';

  const isMuted = effectiveMode === 'screen' ? (p.screenMuted ?? false) : st.muted;
  const currentVolume = effectiveMode === 'screen' ? (p.screenVolume ?? 1) : st.volume;
  const noScreenAudioTrack = effectiveMode === 'screen' && p.hasScreenAudio === false;
  const handleMute = effectiveMode === 'screen' ? (p.onScreenMute ?? p.onMute) : p.onMute;
  const handleVolume = effectiveMode === 'screen' ? (p.onScreenVolume ?? p.onVolume) : p.onVolume;
  const audioTitle = noScreenAudioTrack
    ? 'Shared screen has no audio track'
    : isMuted || currentVolume === 0
      ? 'Unmute audio'
      : 'Mute audio';

  return (
    <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/88 via-[#343044]/70 to-transparent pt-10 opacity-100 transition-opacity duration-200 motion-reduce:transition-none pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:opacity-0 sm:focus-within:opacity-100 sm:group-hover:opacity-100">
      {effectiveMode === 'video' && (
        <input
          type="range"
          aria-label="Seek"
          className="mb-1.5 w-full cursor-pointer accent-[#F4D98D] focus-visible:outline-2 focus-visible:outline-[#F4D98D] disabled:cursor-not-allowed disabled:opacity-35"
          min={0}
          max={st.duration || 0}
          step={0.5}
          disabled={!p.canControl || !playable}
          value={drag ?? st.time}
          title={!p.canControl ? disabledMsg : !playable ? 'Waiting for video to load' : 'Seek timeline'}
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={() => { if (drag !== null) p.onSeek(drag); setDrag(null); }}
          onKeyUp={() => { if (drag !== null) p.onSeek(drag); setDrag(null); }}
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {effectiveMode === 'video' && (
          <button
            type="button"
            className={`icon-btn border transition focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${
              !p.canControl || !playable
                ? 'border-[#FFF4E8]/15 bg-[#343044]/75 text-[#FFF4E8]/45'
                : !st.paused
                  ? 'border-[#F4D98D]/65 bg-[#343044]/95 text-[#F4D98D] hover:bg-[#46415c]'
                  : 'border-[#FFF4E8]/25 bg-[#343044]/95 text-[#FFF4E8] hover:border-[#F4D98D] hover:bg-[#46415c]'
            }`}
            onClick={p.onPlayPause}
            disabled={!p.canControl || !playable}
            title={playbackTitle}
            aria-label={st.paused ? 'Play' : 'Pause'}
          >
            {st.paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
          </button>
        )}
        {effectiveMode === 'video' && (
          <span className="text-xs font-medium tabular-nums text-[#FFF4E8]/85">
            {fmt(drag ?? st.time)} / {fmt(st.duration)}
          </span>
        )}
        <button
          type="button"
          className={`icon-btn border transition focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${
            isMuted || currentVolume === 0
              ? 'border-[#F6C6B8]/60 bg-[#343044]/95 text-[#F6C6B8] hover:bg-[#46415c]'
              : 'border-[#FFF4E8]/25 bg-[#343044]/95 text-[#FFF4E8] hover:border-[#FFF4E8]/50 hover:bg-[#46415c]'
          }`}
          onClick={handleMute}
          aria-label={isMuted || currentVolume === 0 ? 'Unmute' : 'Mute'}
          title={audioTitle}
        >
          {isMuted || currentVolume === 0 ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
        </button>
        <input
          type="range"
          aria-label="Volume"
          title={audioTitle}
          className={`hidden w-20 cursor-pointer accent-[#F4D98D] focus-visible:outline-2 focus-visible:outline-[#F4D98D] sm:block ${
            noScreenAudioTrack ? 'opacity-40' : ''
          }`}
          min={0}
          max={1}
          step={0.05}
          value={isMuted ? 0 : currentVolume}
          onChange={(e) => handleVolume(Number(e.target.value))}
        />
        <div className="ml-auto flex items-center gap-2">
          {effectiveMode === 'screen' ? (
            <span
              className="inline-flex min-h-[30px] items-center gap-1.5 rounded-full border border-[#F6C6B8]/55 bg-[#343044]/92 px-3 py-1 text-xs font-bold text-[#FFF4E8]"
              role="status"
              title={noScreenAudioTrack ? 'Shared screen active without audio track' : 'Live screen share active'}
            >
              <span className="h-2 w-2 rounded-full bg-[#F6C6B8] animate-pulse motion-reduce:animate-none" />
              <span>LIVE Screen</span>
              {noScreenAudioTrack && <span className="text-[10px] font-semibold text-[#F4D98D]">• No audio</span>}
            </span>
          ) : (
            p.syncStatus === 'needs-interaction'
              ? (
                <button
                  type="button"
                  className={`min-h-[34px] rounded-full px-3.5 py-1 text-xs font-extrabold transition active:scale-95 focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${s.c}`}
                  onClick={p.onResume}
                >
                  {s.t}
                </button>
              )
              : <span className={`inline-flex min-h-[28px] items-center rounded-full px-3 py-1 text-xs font-bold ${s.c}`} role="status">{s.t}</span>
          )}
          {p.screenAvailable && (
            <button
              type="button"
              className={`icon-btn border transition focus-visible:outline-2 focus-visible:outline-[#F4D98D] ${
                effectiveMode === 'screen'
                  ? 'border-[#D9D0F0]/55 bg-[#343044]/95 text-[#D9D0F0] hover:bg-[#46415c]'
                  : 'border-[#FFF4E8]/25 bg-[#343044]/95 text-[#FFF4E8] hover:border-[#F4D98D] hover:bg-[#46415c]'
              }`}
              aria-label={effectiveMode === 'video' ? 'Show shared screen' : 'Show video player'}
              title={effectiveMode === 'video' ? 'Show shared screen' : 'Show video player'}
              onClick={() => p.onViewMode(effectiveMode === 'video' ? 'screen' : 'video')}
            >
              {effectiveMode === 'video' ? <MonitorUp size={18} aria-hidden="true" /> : <Film size={18} aria-hidden="true" />}
            </button>
          )}
          {p.fsSupported && (
            <button
              type="button"
              className="icon-btn hidden sm:grid border border-[#FFF4E8]/25 bg-[#343044]/95 text-[#FFF4E8] hover:border-[#F4D98D] hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#F4D98D]"
              onClick={p.onFs}
              aria-label={p.isFs ? 'Exit fullscreen' : 'Fullscreen'}
              title={p.isFs ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {p.isFs ? <Minimize size={18} aria-hidden="true" /> : <Maximize size={18} aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
