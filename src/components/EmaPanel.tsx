import { useState } from 'react';
import { Plus, Trash2, X, Sparkles, Heart, Compass, MessageCircle, AlertCircle, Check, RotateCw } from 'lucide-react';
import { formatUserFriendlyError } from '../lib/roomUi';
import type { EmaPlaque, EmaTheme, EmaCategory } from '../lib/types';

interface EmaPanelProps {
  items: EmaPlaque[];
  currentUserId: string;
  authorNickname: string;
  isDemo: boolean;
  error?: string;
  onReload?: () => Promise<void> | void;
  onAdd(ema: { message: string; authorNickname: string; theme: EmaTheme; category: EmaCategory }): Promise<void>;
  onRemove(id: string): Promise<void>;
}

/**
 * Execute manual Ema list refresh, clearing any prior local mutation error when refresh begins
 * and recording a formatted error only if the refresh itself fails.
 */
export async function executeEmaManualRefresh({
  onReload,
  refreshing,
  setError,
  setRefreshing
}: {
  onReload?: () => Promise<void> | void;
  refreshing: boolean;
  setError: (msg: string) => void;
  setRefreshing: (busy: boolean) => void;
}): Promise<void> {
  if (!onReload || refreshing) return;
  setError('');
  setRefreshing(true);
  try {
    await onReload();
  } catch (err) {
    setError(formatUserFriendlyError(err, 'Could not refresh wishes right now.'));
  } finally {
    setRefreshing(false);
  }
}

const THEMES: Record<
  EmaTheme,
  { label: string; kanji: string; bg: string; border: string; cord: string; text: string; sub: string }
> = {
  hinoki: {
    label: 'Hinoki (Cypress)',
    kanji: '檜',
    bg: 'linear-gradient(135deg, #FBF1DE 0%, #F3DEC0 100%)',
    border: '#C89B63',
    cord: '#D9534F',
    text: '#343044',
    sub: '#7C5324'
  },
  sakura: {
    label: 'Sakura (Blossom)',
    kanji: '桜',
    bg: 'linear-gradient(135deg, #FFF0F3 0%, #F9D9E2 100%)',
    border: '#D97B9B',
    cord: '#D97724',
    text: '#343044',
    sub: '#9E385D'
  },
  matsu: {
    label: 'Matsu (Pine)',
    kanji: '松',
    bg: 'linear-gradient(135deg, #EDF6F0 0%, #D4E8DC 100%)',
    border: '#639E7C',
    cord: '#C49A3A',
    text: '#243B2F',
    sub: '#2C5E44'
  },
  kuro: {
    label: 'Kuro (Plum Accent)',
    kanji: '黒',
    bg: 'linear-gradient(135deg, #3A344B 0%, #2B2639 100%)',
    border: '#F4D98D',
    cord: '#F6C6B8',
    text: '#FFF4E8',
    sub: '#F4D98D'
  }
};

const CATEGORIES: Record<EmaCategory, { label: string; icon: typeof Sparkles }> = {
  wish: { label: 'Wish', icon: Sparkles },
  dream: { label: 'Dream & Goal', icon: Compass },
  gratitude: { label: 'Gratitude', icon: Heart },
  message: { label: 'Message', icon: MessageCircle }
};

export function EmaPanel({
  items,
  currentUserId,
  authorNickname,
  isDemo,
  error: propError,
  onReload,
  onAdd,
  onRemove
}: EmaPanelProps) {
  const [isComposing, setIsComposing] = useState(false);
  const [message, setMessage] = useState('');
  const [theme, setTheme] = useState<EmaTheme>('hinoki');
  const [category, setCategory] = useState<EmaCategory>('wish');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const trimmed = message.trim();
  const isValid = trimmed.length >= 1 && trimmed.length <= 280;
  const activeError = error ? formatUserFriendlyError(error) : propError ? formatUserFriendlyError(propError) : '';

  const handleManualRefresh = () =>
    executeEmaManualRefresh({ onReload, refreshing, setError, setRefreshing });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || busy) return;

    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await onAdd({
        message: trimmed,
        authorNickname: (authorNickname || '').trim().slice(0, 24) || 'Guest',
        theme,
        category
      });
      setMessage('');
      setIsComposing(false);
      setSuccess('Your wish plaque has been hung!');
      setTimeout(() => setSuccess(''), 4000);
    } catch (err: any) {
      setError(formatUserFriendlyError(err, 'Failed to hang wish plaque. Please check your connection.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onRemove(id);
    } catch (err: any) {
      setError(formatUserFriendlyError(err, 'Failed to remove wish.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#FFFAF4] p-4 text-sm text-[#343044]">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#343044]/10 pb-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-[#343044]">
            <span>Wishes (Ema)</span>
            <span className="rounded-full border border-[#343044]/12 bg-[#FFF4E8] px-2 py-0.5 font-sans text-[10px] font-bold text-[#56506B]">
              Shared Board
            </span>
          </h2>
          <p className="mt-0.5 text-[11px] text-[#56506B]">
            Wooden plaques where everyone leaves wishes and messages
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onReload && (
            <button
              type="button"
              onClick={handleManualRefresh}
              className="icon-btn min-h-[36px] min-w-[36px] border border-[#343044]/15 bg-[#FFF4E8] !p-1.5 text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
              title="Refresh wish plaques from database"
              aria-label="Refresh wish plaques"
              disabled={refreshing}
            >
              <RotateCw size={14} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
            </button>
          )}
          {!isComposing && (
            <button
              type="button"
              onClick={() => setIsComposing(true)}
              className="btn min-h-[36px] bg-[#343044] !px-3.5 !py-1.5 text-xs font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
              aria-label="Write a new wish plaque"
            >
              <Plus size={14} className="text-[#F4D98D]" aria-hidden="true" />
              <span>Hang Wish Plaque</span>
            </button>
          )}
        </div>
      </div>

      {activeError && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl border border-[#F6C6B8] bg-[#F6C6B8]/35 p-3 text-xs font-medium text-[#9F3A38]" role="alert">
          <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
          <span>{activeError}</span>
        </div>
      )}

      {success && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl border border-[#343044]/10 bg-[#C9DCD2]/60 p-3 text-xs font-medium text-[#1F4B38]" role="status">
          <Check size={15} className="shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      {/* Composer Drawer */}
      {isComposing && (
        <form
          onSubmit={handleSubmit}
          className="mb-4 space-y-3 rounded-2xl border border-[#343044]/12 bg-[#FFF4E8] p-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="font-display text-xs font-bold text-[#343044]">
              Write a Wish Plaque
            </span>
            <button
              type="button"
              onClick={() => setIsComposing(false)}
              className="grid h-7 w-7 place-items-center rounded-full text-[#56506B] transition hover:bg-[#343044]/10 hover:text-[#343044] focus-visible:outline-2 focus-visible:outline-[#343044]"
              aria-label="Close composer"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          {/* Category selection */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Wish category">
            {(Object.keys(CATEGORIES) as EmaCategory[]).map((cat) => {
              const c = CATEGORIES[cat];
              const Icon = c.icon;
              const isSelected = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                    isSelected
                      ? 'border-[#343044] bg-[#343044] text-[#FFF4E8] shadow-sm'
                      : 'border-[#343044]/12 bg-[#FFFAF4] text-[#56506B] hover:border-[#343044]/30 hover:text-[#343044]'
                  }`}
                >
                  <Icon size={12} aria-hidden="true" />
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>

          {/* Message Textarea */}
          <div className="relative">
            <textarea
              className="field h-24 resize-none bg-[#FFFAF4] !py-2.5 text-xs leading-relaxed"
              placeholder="Write your wish, dream, or message for everyone..."
              maxLength={280}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              aria-label="Wish plaque message"
              required
            />
            <span
              className={`absolute bottom-2 right-3 text-[10px] tabular-nums ${
                message.length > 260 ? 'text-[#9F3A38]' : 'text-[#56506B]'
              }`}
            >
              {message.length}/280
            </span>
          </div>

          {/* Wooden Plaque Finish (Theme) Selector */}
          <div>
            <span className="mb-1.5 block text-[11px] font-bold text-[#343044]">Wood Finish</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Select wooden plaque theme">
              {(Object.keys(THEMES) as EmaTheme[]).map((tKey) => {
                const t = THEMES[tKey];
                const isSelected = theme === tKey;
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => setTheme(tKey)}
                    role="radio"
                    aria-checked={isSelected}
                    className={`flex min-h-[36px] items-center gap-2 rounded-xl border p-2 text-left transition focus-visible:outline-2 focus-visible:outline-[#343044] ${
                      isSelected
                        ? 'border-[#343044] bg-[#F4D98D]/45 ring-1 ring-[#343044]/35'
                        : 'border-[#343044]/12 bg-[#FFFAF4] hover:border-[#343044]/30'
                    }`}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border border-[#343044]/25"
                      style={{ background: t.bg }}
                    />
                    <span className="text-xs font-bold text-[#343044]">
                      {t.label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Submit Actions */}
          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={!isValid || busy}
              className="btn min-h-[38px] flex-1 bg-[#343044] !py-2 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              {busy ? 'Hanging...' : 'Hang Wish Plaque'}
            </button>
            <button
              type="button"
              onClick={() => setIsComposing(false)}
              className="btn min-h-[38px] border border-[#343044]/15 bg-[#FFFAF4] !px-3.5 text-xs font-bold text-[#343044] hover:bg-[#F6C6B8]/35"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Plaques List / Empty State */}
      <div className="flex-1 space-y-3.5 overflow-y-auto pr-1">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] px-4 py-10 text-center">
            {/* Traditional Shrine Ema Illustration */}
            <div className="relative mb-3 flex h-20 w-24 items-center justify-center">
              <svg viewBox="0 0 96 80" className="h-full w-full drop-shadow-sm" fill="none">
                {/* Red hanging cord */}
                <path d="M48 2 C44 8, 48 16, 48 20" stroke="#D97B9B" strokeWidth="2.5" strokeLinecap="round" />
                <circle cx="48" cy="20" r="3.5" fill="#F4D98D" />
                {/* Pentagonal Ema plaque silhouette */}
                <path
                  d="M48 10 L88 28 L84 76 L12 76 L8 28 Z"
                  fill="#FBF1DE"
                  stroke="#C89B63"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                <circle cx="48" cy="22" r="3" fill="#343044" />
                {/* Kanji '願' on illustration */}
                <text x="48" y="52" fill="#343044" fontSize="16" fontFamily="Shippori Mincho, serif" textAnchor="middle" fontWeight="bold">
                  願
                </text>
              </svg>
            </div>
            <h3 className="font-display text-sm font-bold text-[#343044]">
              No wishes on the board yet
            </h3>
            <p className="mt-1 max-w-xs text-xs text-[#56506B]">
              Hang the first wooden plaque with a wish, goal, or message for everyone watching together.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {!isComposing && (
                <button
                  type="button"
                  onClick={() => setIsComposing(true)}
                  className="btn min-h-[38px] bg-[#343044] !px-4 !py-2 text-xs font-extrabold text-[#FFF4E8] hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
                >
                  Write First Wish
                </button>
              )}
              {onReload && (
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  className="btn min-h-[38px] flex items-center gap-1.5 border border-[#343044]/15 bg-[#FFFAF4] !px-3.5 !py-2 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45"
                  title="Check for newly added wishes"
                  disabled={refreshing}
                >
                  <RotateCw size={13} className={refreshing ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
                  <span>Refresh Board</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          items.map((item) => {
            const t = THEMES[item.theme] || THEMES.hinoki;
            const c = CATEGORIES[item.category] || CATEGORIES.wish;
            const CategoryIcon = c.icon;
            const canDelete = isDemo || item.authorId === currentUserId;
            const safeTime = typeof item.createdAt === 'number' && !isNaN(item.createdAt) ? item.createdAt : Date.now();
            const dateFormatted = new Date(safeTime).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric'
            });

            return (
              <div
                key={item.id}
                className="relative overflow-hidden rounded-2xl border p-4 shadow-sm transition-transform hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
                style={{
                  background: t.bg,
                  borderColor: `${t.border}66`,
                  color: t.text
                }}
              >
                {/* Top Cord and Peg hole visual */}
                <div className="mb-2 flex items-center justify-between border-b pb-2" style={{ borderColor: `${t.border}40` }}>
                  <div className="flex items-center gap-2">
                    <span
                      className="flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold"
                      style={{ background: `${t.border}28`, color: t.sub }}
                    >
                      <CategoryIcon size={11} aria-hidden="true" />
                      <span>{c.label}</span>
                    </span>
                  </div>

                  {/* Delete button (Author only) */}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="grid h-7 w-7 place-items-center rounded-full opacity-60 transition hover:bg-black/10 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-[#343044]"
                      title="Remove this wish"
                      aria-label="Remove this wish"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Ema Wish Message */}
                <p className="py-1 font-sans text-xs leading-relaxed break-words whitespace-pre-wrap">
                  {item.message}
                </p>

                {/* Footer Signature & Date */}
                <div className="mt-3 flex items-center justify-between border-t pt-2 text-[11px] opacity-85" style={{ borderColor: `${t.border}36` }}>
                  <span className="font-mono text-[10px]">{dateFormatted}</span>
                  <span className="font-display text-xs font-bold" style={{ color: t.sub }}>
                    — {item.authorNickname}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
