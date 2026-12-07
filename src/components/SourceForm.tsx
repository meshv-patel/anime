import { Link2, Upload } from 'lucide-react';
import { useState } from 'react';
import type { MediaSource } from '../lib/types';

export function SourceForm({ canControl, onLoad, onLocal }: { canControl: boolean; onLoad(s: MediaSource): void; onLocal(f: File): void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [err, setErr] = useState('');

  const submit = () => {
    let u: URL;
    try { u = new URL(url.trim()); } catch { setErr('Enter a full video URL starting with https://'); return; }
    if (!/^https?:$/.test(u.protocol)) { setErr('Only http(s) links are supported.'); return; }
    if (/(youtube\.com|youtu\.be|netflix\.com|crunchyroll\.com|disneyplus\.com|primevideo\.com|hulu\.com)/i.test(u.hostname)) {
      setErr('Streaming-service sites cannot be embedded directly. Play it in your browser and use Screen Sharing above instead!');
      return;
    }
    setErr('');
    const kind = /\.m3u8(\?|$)/i.test(u.pathname + u.search) ? 'hls' : 'mp4';
    onLoad({ kind, url: u.toString(), title: title.trim().slice(0, 120) || decodeURIComponent(u.pathname.split('/').pop() || 'Video') });
    setUrl(''); setTitle('');
  };

  return (
    <div className="space-y-3">
      <form
        className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (canControl && url.trim()) submit();
        }}
      >
        <input
          className="field py-2.5 text-xs sm:text-sm"
          placeholder="Direct MP4 or HLS (.m3u8) URL"
          aria-label="Video URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={!canControl}
        />
        <input
          className="field py-2.5 text-xs sm:text-sm"
          placeholder="Title / episode (optional)"
          aria-label="Title"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          disabled={!canControl}
        />
        <button
          type="submit"
          className="btn min-h-[42px] bg-[#343044] text-[#FFF4E8] hover:bg-[#46415c]"
          disabled={!canControl || !url.trim()}
        >
          <Link2 size={15} /> Load URL
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border border-[#343044]/15 bg-[#FFF4E8] px-3.5 py-1.5 text-xs font-bold text-[#343044] transition hover:border-[#343044]/30 hover:bg-[#F4D98D]/35 ${canControl ? '' : 'pointer-events-none opacity-40'}`}>
          <Upload size={14} aria-hidden="true" />
          <span>Open local file in player</span>
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onLocal(f); e.target.value = ''; }}
          />
        </label>

        <span className="text-[11px] text-[#56506B]">
          Alternative to host screen sharing (MP4 / HLS / local video)
        </span>
      </div>

      {err && <p role="alert" className="text-xs font-semibold text-[#9F3A38]">{err}</p>}
      {!canControl && <p className="text-xs font-medium text-[#946200]">Host-only control is on. Ask the host to load a video.</p>}
    </div>
  );
}
