/**
 * Lightweight, accessible route loading fallback while lazy route chunks load.
 */
export function RouteFallback() {
  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading Anime Together"
        className="flex flex-col items-center gap-3 text-center"
      >
        <span
          className="block h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-lantern-400 motion-reduce:animate-none"
          aria-hidden="true"
        />
        <p className="font-display text-lg font-bold text-paper">Lighting the lanterns…</p>
        <p className="text-xs text-paper/70">Preparing your Anime Together space</p>
      </div>
    </div>
  );
}
