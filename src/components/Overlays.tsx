import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useMemo } from 'react';
import type { Fx, FloatReaction } from '../hooks/useReactions';
import type { Toast } from '../hooks/useChat';
import { Avatar } from './Avatar';

const LABEL: Record<string, string> = { '😭': 'Emotional Damage', '👑': 'Legendary Moment', '🔥': 'Hype Mode', '🎉': 'Celebration!', '💀': "I'm Dead", '❤️': 'Wholesome Moment' };
const CONF = ['#F6C6B8', '#F4D98D', '#D9D0F0', '#C9DCD2', '#FFF4E8', '#ee80a6'];

function FxScene({ fx }: { fx: Fx }) {
  const reduced = useReducedMotion();
  const bits = useMemo(() => Array.from({ length: 26 }, (_, i) => ({ left: `${(i * 37) % 100}%`, delay: `${(i % 8) * 0.12}s`, dx: `${((i * 53) % 120) - 60}px`, c: CONF[i % CONF.length] })), []);
  const hearts = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ left: `${10 + ((i * 41) % 80)}%`, delay: `${(i % 5) * 0.2}s`, size: 22 + ((i * 7) % 18) })), []);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {fx.emoji === '😭' && <div className="fx-pink absolute inset-0" />}
      {fx.emoji === '👑' && <div className="fx-gold absolute inset-0" />}
      {fx.emoji === '🔥' && <div className="fx-fire absolute inset-0" />}
      {!reduced && fx.emoji === '🎉' && bits.map((b, i) => <i key={i} className="fx-conf" style={{ left: b.left, animationDelay: b.delay, background: b.c, ['--dx' as string]: b.dx }} />)}
      {!reduced && fx.emoji === '❤️' && hearts.map((h, i) => <span key={i} className="fx-heart" style={{ left: h.left, animationDelay: h.delay, fontSize: h.size }}>{i % 2 ? '💗' : '❤️'}</span>)}
      {fx.emoji === '💀' && (
        <>
          <div className="fx-dim absolute inset-0" />
          {!reduced && <div className="absolute inset-0 grid place-items-center"><span className="fx-skull text-7xl sm:text-8xl">💀</span></div>}
        </>
      )}
      <motion.div
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.94 }}
        animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduced ? 0.12 : 0.2 }}
        className="absolute left-1/2 top-[14%] -translate-x-1/2 rounded-2xl border border-[#F4D98D]/50 bg-[#343044]/95 px-5 py-2 text-center font-display text-base font-extrabold text-[#FFF4E8] shadow-[0_14px_36px_-10px_rgba(0,0,0,0.65)] sm:text-xl"
      >
        <span>{LABEL[fx.emoji]}</span>
        <span className="block font-sans text-xs font-semibold text-[#F4D98D]">{fx.nickname}</span>
      </motion.div>
    </div>
  );
}

export function FxLayer({ fx }: { fx: Fx[] }) { return <AnimatePresence>{fx.map((f) => <FxScene key={f.id} fx={f} />)}</AnimatePresence>; }

export function FloatLayer({ items }: { items: FloatReaction[] }) {
  const reduced = useReducedMotion();
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {items.map((r) => (
        <motion.div
          key={r.id}
          className="absolute bottom-16 flex flex-col items-center"
          style={{ left: `${r.x}%` }}
          initial={reduced ? { opacity: 0 } : { y: 0, opacity: 0, scale: 0.7 }}
          animate={
            reduced
              ? { opacity: [0, 1, 1, 0] }
              : { y: -220, opacity: [0, 1, 1, 0], scale: [0.7, 1.12, 1, 1], x: [0, 10, -10, 6] }
          }
          transition={{ duration: reduced ? 1.6 : 2.6, ease: 'easeOut' }}
        >
          <span className="text-4xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)] sm:text-5xl">{r.emoji}</span>
          <span className="mt-1 rounded-full border border-[#343044]/15 bg-[#FFFAF4]/95 px-2.5 py-0.5 text-[11px] font-bold text-[#343044] shadow">
            {r.nickname}
          </span>
        </motion.div>
      ))}
    </div>
  );
}

/** Rendered INSIDE the fullscreen stage element so it is visible in browser fullscreen. Top-right, clear of top controls & bottom control bar. */
export function ToastLayer({ toasts, unread }: { toasts: Toast[]; unread: number }) {
  const reduced = useReducedMotion();
  return (
    <div
      className="pointer-events-none absolute right-3 top-14 z-20 flex w-[min(19.5rem,72%)] flex-col items-end gap-2 pt-[env(safe-area-inset-top,0px)] pr-[env(safe-area-inset-right,0px)]"
      aria-live="polite"
    >
      {unread > 0 && (
        <span className="rounded-full bg-[#F4D98D] px-3 py-1 text-xs font-extrabold text-[#343044] shadow-md">
          {unread} unread
        </span>
      )}
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout={!reduced}
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: 24 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: 24 }}
            transition={{ duration: reduced ? 0.1 : 0.18, ease: 'easeOut' }}
            className="flex w-full items-start gap-2.5 rounded-2xl border border-[#343044]/15 bg-[#FFFAF4]/95 p-2.5 text-[#343044] shadow-[0_12px_32px_-12px_rgba(52,48,68,0.45)]"
          >
            <Avatar value={t.avatar} size={28} />
            <div className="min-w-0 text-sm">
              <p className="truncate text-xs font-bold text-[#343044]">{t.nickname}</p>
              <p className="line-clamp-2 break-words text-[#56506B]">{t.spoiler ? 'Spoiler message (hidden)' : t.text}</p>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function CountdownOverlay({ n }: { n: number | null }) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence>
      {n !== null && (
        <motion.div
          key={n}
          role="status"
          aria-live="assertive"
          initial={reduced ? { opacity: 0 } : { scale: 0.72, opacity: 0 }}
          animate={reduced ? { opacity: 1 } : { scale: 1, opacity: 1 }}
          exit={reduced ? { opacity: 0 } : { scale: 1.2, opacity: 0 }}
          transition={{ duration: reduced ? 0.12 : 0.35, ease: 'easeOut' }}
          className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-[#343044]/55"
        >
          <span className="grid h-36 w-36 place-items-center rounded-full border border-[#F4D98D] bg-[#FFFAF4] font-display text-7xl font-extrabold text-[#343044] shadow-[0_24px_60px_-16px_rgba(52,48,68,0.55)] sm:h-44 sm:w-44 sm:text-8xl">
            {n}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
