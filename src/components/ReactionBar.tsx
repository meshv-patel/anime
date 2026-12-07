import { REACTIONS } from '../lib/types';

export function ReactionBar({ onReact, disabled }: { onReact(e: string): void; disabled: boolean }) {
  return (
    <div className="flex flex-wrap justify-center gap-1.5" role="group" aria-label="Reactions">
      {REACTIONS.map((e) => (
        <button key={e} disabled={disabled} onClick={() => onReact(e)} aria-label={`React ${e}`}
          className="grid h-11 w-11 place-items-center rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] text-2xl shadow-sm transition hover:-translate-y-0.5 hover:border-[#343044]/25 hover:bg-[#F4D98D]/35 active:scale-90 disabled:opacity-40">{e}</button>
      ))}
    </div>
  );
}
