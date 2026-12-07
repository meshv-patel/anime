import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  Check,
  Copy,
  Hash,
  Maximize2,
  Minimize2,
  QrCode,
  Share2,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import {
  buildInviteUrl,
  canUseNativeShare,
  copyTextWithFallback,
  formatRoomCodeDisplay,
  formatRoomExpiry,
  triggerNativeShare
} from '../lib/invite';

export interface InviteShareModalProps {
  open: boolean;
  roomId: string;
  inviteUrl?: string;
  expiresAt?: number | null;
  maxParticipants?: number | null;
  demo?: boolean;
  isFullscreen?: boolean;
  suppressBackdropBlur?: boolean;
  initialFocusBlocked?: boolean;
  portalTarget?: HTMLElement | null;
  onClose: () => void;
}

type ModalFeedback =
  | { type: 'link-copied'; via: 'clipboard' | 'fallback' }
  | { type: 'code-copied'; via: 'clipboard' | 'fallback' }
  | { type: 'shared' }
  | { type: 'link-blocked' }
  | { type: 'code-blocked' }
  | { type: 'share-failed' }
  | null;

export function InviteShareModal({
  open,
  roomId,
  inviteUrl: inviteUrlProp,
  expiresAt,
  maxParticipants,
  demo = false,
  isFullscreen = false,
  suppressBackdropBlur = false,
  initialFocusBlocked = false,
  portalTarget,
  onClose
}: InviteShareModalProps) {
  const titleId = useId();
  const descId = useId();
  const [qrZoomed, setQrZoomed] = useState(false);
  const [feedback, setFeedback] = useState<ModalFeedback>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [isClient, setIsClient] = useState(false);

  useEffect(() => {
    setIsClient(true);
  }, []);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const pendingCodeSelectRef = useRef(false);

  const canonicalUrl = useMemo(() => inviteUrlProp || buildInviteUrl(roomId), [inviteUrlProp, roomId]);
  const formattedCode = useMemo(() => formatRoomCodeDisplay(roomId), [roomId]);
  const expiry = useMemo(() => formatRoomExpiry(expiresAt), [expiresAt]);
  const nativeShareAvailable = useMemo(
    () =>
      canUseNativeShare(
        canonicalUrl,
        'Join my Anime Together room',
        'Watch anime together with synchronized screen share, voice, and live chat.'
      ),
    [canonicalUrl]
  );

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = undefined;
    }
  };

  const scheduleFeedbackClear = (ms = 2600) => {
    clearFeedbackTimer();
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
    }, ms);
  };

  useEffect(() => clearFeedbackTimer, []);

  // Reset transient feedback when closed; surface blocked warning if opened from failed quick copy
  useEffect(() => {
    if (!open) {
      clearFeedbackTimer();
      pendingCodeSelectRef.current = false;
      setFeedback(null);
      setQrZoomed(false);
      setSharingBusy(false);
      return;
    }
    if (initialFocusBlocked) {
      setFeedback({ type: 'link-blocked' });
    }
  }, [open, initialFocusBlocked]);

  // Focus management and capture-phase Escape handling (never drops CSS fullscreen behind modal)
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const focusTimer = setTimeout(() => {
      if (initialFocusBlocked && linkInputRef.current) {
        linkInputRef.current.focus();
        linkInputRef.current.select();
      } else {
        closeBtnRef.current?.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && typeof dialogRef.current?.querySelectorAll === 'function') {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
      try {
        previouslyFocused?.focus?.({ preventScroll: true });
      } catch {
        // Ignore if trigger unmounted before modal closed
      }
    };
  }, [open, initialFocusBlocked, onClose]);

  // Lock background scroll outside fullscreen (useFullscreen already manages lock during fallbackFs)
  useEffect(() => {
    if (!open || isFullscreen || typeof document === 'undefined') return;
    const body = document.body;
    if (!body?.style) return;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
    return () => {
      body.style.overflow = prevOverflow;
    };
  }, [open, isFullscreen]);

  if (!open) return null;

  const selectInput = (el: HTMLInputElement | null) => {
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
      el.select();
      el.setSelectionRange(0, el.value.length);
    } catch {
      // Ignore selection error in non-browser mocks
    }
  };

  // Select conditionally mounted room-code fallback input only after React commits it to the DOM
  useEffect(() => {
    if (!open || feedback?.type !== 'code-blocked' || !pendingCodeSelectRef.current) {
      return;
    }
    if (codeInputRef.current) {
      pendingCodeSelectRef.current = false;
      selectInput(codeInputRef.current);
    }
  }, [open, feedback, isClient]);

  const handleCopyLink = async () => {
    const result = await copyTextWithFallback(canonicalUrl);
    if (result === 'blocked') {
      clearFeedbackTimer();
      pendingCodeSelectRef.current = false;
      setFeedback({ type: 'link-blocked' });
      selectInput(linkInputRef.current);
      return;
    }
    pendingCodeSelectRef.current = false;
    setFeedback({ type: 'link-copied', via: result });
    scheduleFeedbackClear();
  };

  const handleCopyCode = async () => {
    const result = await copyTextWithFallback(roomId);
    if (result === 'blocked') {
      clearFeedbackTimer();
      pendingCodeSelectRef.current = true;
      setFeedback({ type: 'code-blocked' });
      return;
    }
    pendingCodeSelectRef.current = false;
    setFeedback({ type: 'code-copied', via: result });
    scheduleFeedbackClear();
  };

  const handleNativeShare = () => {
    if (sharingBusy) return;
    setSharingBusy(true);
    // Invoke navigator.share synchronously inside click handler before awaiting to preserve Safari user activation
    void triggerNativeShare({
      title: 'Join my Anime Together room',
      text: 'Watch anime together with live screen share, voice, and chat.',
      url: canonicalUrl
    }).then((result) => {
      setSharingBusy(false);
      if (result === 'aborted') {
        return;
      }
      if (result === 'shared') {
        setFeedback({ type: 'shared' });
        scheduleFeedbackClear();
        return;
      }
      setFeedback({ type: 'share-failed' });
      clearFeedbackTimer();
    });
  };

  const showCapacity = typeof maxParticipants === 'number' && Number.isFinite(maxParticipants) && maxParticipants > 0;
  const modalSurfaceBg = 'bg-[#FFFAF4]';

  const content = (
    <div
      className="room-cozy fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4"
      data-invite-modal="true"
      data-fullscreen-invite={isFullscreen ? 'true' : 'false'}
    >
      {/* Dimmed Backdrop */}
      <div
        className={`fixed inset-0 ${suppressBackdropBlur ? 'bg-[#343044]/75' : 'bg-[#343044]/60 backdrop-blur-sm'}`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Desktop Centered Dialog / Mobile Bottom Sheet */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[#343044]/15 ${modalSurfaceBg} text-[#343044] shadow-[0_24px_80px_-16px_rgba(52,48,68,0.45)] sm:max-h-[90vh] sm:max-w-md sm:rounded-3xl`}
      >
        {/* Subtle top warm accent rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none h-1.5 w-full bg-gradient-to-r from-[#F6C6B8] via-[#F4D98D] to-[#D9D0F0]"
        />

        {/* Mobile bottom-sheet grab handle */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-[#343044]/20" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#343044]/10 px-5 pb-3.5 pt-3 sm:pt-4">
          <div>
            <h2 id={titleId} className="flex items-center gap-2 font-display text-lg font-extrabold text-[#343044]">
              <Sparkles size={17} className="text-[#946200]" aria-hidden="true" />
              <span>Invite Friends to Watch</span>
            </h2>
            <p id={descId} className="mt-0.5 text-xs text-[#56506B]">
              {showCapacity || expiry
                ? [
                    showCapacity ? `Private room · up to ${maxParticipants} people` : 'Private link access',
                    expiry?.label
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'Share this private invitation link or QR code with your friends.'}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close invite dialog"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[#343044]/12 bg-[#FFF4E8] text-[#343044] transition hover:bg-[#F6C6B8]/40 active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-5">
          {/* Demo Mode Cross-Device Limitation Warning */}
          {demo && (
            <div
              role="note"
              data-invite-demo-warning="true"
              className="flex items-start gap-2.5 rounded-2xl border border-[#F4D98D] bg-[#F4D98D]/30 p-3 text-xs text-[#343044]"
            >
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#946200]" aria-hidden="true" />
              <div>
                <p className="font-bold text-[#343044]">Local Demo Mode (same browser only)</p>
                <p className="mt-0.5 text-[#56506B]">
                  Demo links only work between tabs of this browser on your device. Scanning the QR code from another phone requires Supabase Live mode.
                </p>
              </div>
            </div>
          )}

          {/* Status & Error Feedback Banner */}
          {feedback && (
            <div
              role="status"
              aria-live="polite"
              data-invite-feedback={feedback.type}
              className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold ${
                feedback.type === 'link-copied' || feedback.type === 'code-copied' || feedback.type === 'shared'
                  ? 'border-[#343044]/10 bg-[#C9DCD2]/55 text-[#1F4B38]'
                  : 'border-[#F6C6B8] bg-[#F6C6B8]/35 text-[#9F3A38]'
              }`}
            >
              {feedback.type === 'link-copied' && (
                <>
                  <Check size={15} className="shrink-0" aria-hidden="true" />
                  <span>Invite link copied to clipboard!</span>
                </>
              )}
              {feedback.type === 'code-copied' && (
                <>
                  <Check size={15} className="shrink-0" aria-hidden="true" />
                  <span>20-character room code copied!</span>
                </>
              )}
              {feedback.type === 'shared' && (
                <>
                  <Check size={15} className="shrink-0" aria-hidden="true" />
                  <span>Invitation shared!</span>
                </>
              )}
              {feedback.type === 'link-blocked' && (
                <>
                  <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                  <span>Clipboard access was blocked. Tap or hold the highlighted link below to copy manually.</span>
                </>
              )}
              {feedback.type === 'code-blocked' && (
                <>
                  <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                  <span>Clipboard access was blocked. Select the room code field below to copy manually.</span>
                </>
              )}
              {feedback.type === 'share-failed' && (
                <>
                  <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                  <span>System share sheet could not open here. Copy the invite link or use the QR code below.</span>
                </>
              )}
            </div>
          )}

          {/* Accessible Invitation URL Box & Primary Copy Action */}
          <div className="space-y-2.5 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5">
            <label htmlFor="invite-modal-url" className="block text-xs font-bold uppercase tracking-wider text-[#56506B]">
              Private Invitation Link
            </label>
            <input
              id="invite-modal-url"
              ref={linkInputRef}
              readOnly
              value={canonicalUrl}
              onFocus={(e) => selectInput(e.currentTarget)}
              onClick={(e) => selectInput(e.currentTarget)}
              aria-label="Private invitation URL"
              className="field min-h-[44px] bg-[#FFFAF4] py-2.5 font-mono text-xs text-[#343044] selection:bg-[#F4D98D]/60"
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                data-invite-action="copy-link"
                className="btn min-h-[44px] flex-1 bg-[#343044] px-4 py-2.5 text-sm font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
              >
                {feedback?.type === 'link-copied' ? <Check size={16} className="text-[#C9DCD2]" aria-hidden="true" /> : <Copy size={16} className="text-[#F4D98D]" aria-hidden="true" />}
                <span>{feedback?.type === 'link-copied' ? 'Link Copied!' : 'Copy Invite Link'}</span>
              </button>
              {nativeShareAvailable && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  disabled={sharingBusy}
                  data-invite-action="native-share"
                  className="btn min-h-[44px] border border-[#343044]/15 bg-[#FFFAF4] px-4 py-2.5 text-sm font-bold text-[#343044] hover:bg-[#F6C6B8]/35 focus-visible:outline-2 focus-visible:outline-[#343044] sm:flex-initial"
                >
                  <Share2 size={16} className="text-[#9F3A38]" aria-hidden="true" />
                  <span>{sharingBusy ? 'Opening…' : 'Share'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Room Code Copy Card */}
          <div className="flex flex-col gap-2.5 rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#56506B]">
                <Hash size={12} className="text-[#343044]" aria-hidden="true" />
                Room Code Only
              </span>
              {feedback?.type === 'code-blocked' ? (
                <input
                  ref={codeInputRef}
                  readOnly
                  value={roomId}
                  onFocus={(e) => selectInput(e.currentTarget)}
                  onClick={(e) => selectInput(e.currentTarget)}
                  aria-label="Room ID code"
                  className="field mt-1 min-h-[44px] bg-[#FFFAF4] py-2 font-mono text-xs text-[#343044]"
                />
              ) : (
                <p
                  data-invite-room-code="true"
                  title={roomId}
                  className="mt-1 truncate font-mono text-xs font-bold tracking-wider text-[#343044]"
                >
                  {formattedCode}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              data-invite-action="copy-code"
              className="btn min-h-[44px] shrink-0 border border-[#343044]/15 bg-[#FFFAF4] px-4 py-2 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
            >
              {feedback?.type === 'code-copied' ? <Check size={14} className="text-[#1F4B38]" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{feedback?.type === 'code-copied' ? 'Code Copied' : 'Copy Code'}</span>
            </button>
          </div>

          {/* Local SVG QR Code Card for Nearby / Phone Sharing */}
          <div className="rounded-2xl border border-[#343044]/10 bg-[#FFF4E8] p-4 text-center">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-left">
                <QrCode size={15} className="text-[#946200]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-bold text-[#343044]">Scan to Join Nearby</p>
                  <p className="text-[11px] text-[#56506B]">Generated locally on your device</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrZoomed((z) => !z)}
                data-invite-action="toggle-qr-zoom"
                aria-pressed={qrZoomed}
                className="btn min-h-[44px] border border-[#343044]/15 bg-[#FFFAF4] px-3 py-1.5 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
              >
                {qrZoomed ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
                <span>{qrZoomed ? 'Standard Size' : 'Enlarge QR'}</span>
              </button>
            </div>

            <div className="inline-flex flex-col items-center rounded-2xl border border-[#343044]/10 bg-white p-3.5 shadow-sm">
              <QRCodeSVG
                value={canonicalUrl}
                size={qrZoomed ? 236 : 164}
                level="M"
                marginSize={3}
                bgColor="#FFFFFF"
                fgColor="#343044"
                title={`QR code to join room ${roomId}`}
              />
            </div>

            <p className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-[#56506B]">
              <Users size={12} className="text-[#9F3A38]" aria-hidden="true" />
              <span>Guests only need to pick a nickname before joining.</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  // SSR guard: only use createPortal after client mount when DOM `document` is available
  if (!isClient || typeof document === 'undefined') {
    return content;
  }

  const nativeFsTarget =
    (document.fullscreenElement as HTMLElement | null) ??
    ((document as any).webkitFullscreenElement as HTMLElement | null) ??
    null;

  const destination = portalTarget ?? nativeFsTarget ?? document.body;
  return createPortal(content, destination);
}

export interface PostCreateInviteBannerProps {
  roomId: string;
  inviteUrl?: string;
  demo?: boolean;
  onShowQr: () => void;
  onCopyBlocked?: () => void;
  onDismiss: () => void;
}

export function PostCreateInviteBanner({
  roomId,
  inviteUrl: inviteUrlProp,
  demo = false,
  onShowQr,
  onCopyBlocked,
  onDismiss
}: PostCreateInviteBannerProps) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'shared'>('idle');
  const [sharing, setSharing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const canonicalUrl = useMemo(() => inviteUrlProp || buildInviteUrl(roomId), [inviteUrlProp, roomId]);
  const nativeShareAvailable = useMemo(
    () =>
      canUseNativeShare(
        canonicalUrl,
        'Join my Anime Together room',
        'Watch anime together with live screen share, voice, and chat.'
      ),
    [canonicalUrl]
  );

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const flashStatus = (next: 'copied' | 'shared') => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setStatus(next);
    timerRef.current = setTimeout(() => setStatus('idle'), 2400);
  };

  const handleCopy = async () => {
    const res = await copyTextWithFallback(canonicalUrl);
    if (res === 'blocked') {
      onCopyBlocked?.();
      return;
    }
    flashStatus('copied');
  };

  const handleShare = () => {
    if (sharing) return;
    setSharing(true);
    void triggerNativeShare({
      title: 'Join my Anime Together room',
      text: 'Watch anime together with live screen share, voice, and chat.',
      url: canonicalUrl
    }).then((res) => {
      setSharing(false);
      if (res === 'shared') {
        flashStatus('shared');
      } else if (res === 'failed' || res === 'unsupported') {
        onShowQr();
      }
    });
  };

  return (
    <section
      aria-label="Room created — invite your friends"
      data-post-create-invite="true"
      className="relative z-10 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#343044]/12 bg-gradient-to-r from-[#FFFAF4] via-[#FFF4E8] to-[#F6C6B8]/35 px-4 py-3 shadow-[0_14px_34px_-22px_rgba(52,48,68,0.28)]"
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-display text-sm font-extrabold text-[#343044] sm:text-base">
          <Sparkles size={15} className="shrink-0 text-[#946200]" aria-hidden="true" />
          <span>Your private watch room is ready — invite friends</span>
        </p>
        <p className="mt-0.5 text-xs text-[#56506B]">
          {demo
            ? 'Demo mode: open this link in another tab of this browser to test together.'
            : 'Send the link or QR code now. You can start screen sharing anytime using the button above.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          data-post-create-action="copy"
          className="btn min-h-[44px] bg-[#343044] px-4 py-2 text-xs font-extrabold text-[#FFF4E8] shadow-md hover:bg-[#46415c] focus-visible:outline-2 focus-visible:outline-[#343044]"
        >
          {status === 'copied' ? <Check size={14} className="text-[#C9DCD2]" aria-hidden="true" /> : <Copy size={14} className="text-[#F4D98D]" aria-hidden="true" />}
          <span>{status === 'copied' ? 'Link Copied!' : 'Copy Link'}</span>
        </button>

        {nativeShareAvailable && (
          <button
            type="button"
            onClick={handleShare}
            disabled={sharing}
            data-post-create-action="share"
            className="btn min-h-[44px] border border-[#343044]/15 bg-[#FFFAF4] px-3.5 py-2 text-xs font-bold text-[#343044] hover:bg-[#F6C6B8]/35 focus-visible:outline-2 focus-visible:outline-[#343044]"
          >
            {status === 'shared' ? <Check size={14} className="text-[#1F4B38]" aria-hidden="true" /> : <Share2 size={14} className="text-[#9F3A38]" aria-hidden="true" />}
            <span>{status === 'shared' ? 'Shared!' : 'Share'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onShowQr}
          data-post-create-action="qr"
          className="btn min-h-[44px] border border-[#343044]/15 bg-[#FFFAF4] px-3.5 py-2 text-xs font-bold text-[#343044] hover:bg-[#F4D98D]/45 focus-visible:outline-2 focus-visible:outline-[#343044]"
        >
          <QrCode size={14} className="text-[#946200]" aria-hidden="true" />
          <span>Show QR</span>
        </button>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss welcome invite prompt"
          data-post-create-action="dismiss"
          className="grid h-11 w-11 place-items-center rounded-full text-[#56506B] transition hover:bg-[#343044]/10 hover:text-[#343044] active:scale-95 focus-visible:outline-2 focus-visible:outline-[#343044]"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
