export type CopyMethodResult = 'clipboard' | 'fallback' | 'blocked';
export type NativeShareResult = 'shared' | 'aborted' | 'failed' | 'unsupported';

export interface ShareInvitePayload {
  url: string;
  title?: string;
  text?: string;
}

export interface RoomExpirySummary {
  hoursLeft: number;
  minutesLeft: number;
  label: string;
  expired: boolean;
}

/**
 * Construct the canonical private room invitation URL without trailing query parameters.
 * Safe in SSR/Node environments where `window` is undefined.
 */
export function buildInviteUrl(roomId: string, originOverride?: string): string {
  const cleanId = roomId.trim();
  const rawOrigin =
    originOverride !== undefined
      ? originOverride
      : typeof window !== 'undefined' && typeof window.location?.origin === 'string' && window.location.origin !== 'null'
        ? window.location.origin
        : '';
  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  return cleanOrigin ? `${cleanOrigin}/room/${cleanId}` : `/room/${cleanId}`;
}

/**
 * Format a 20-character room ID for visual legibility in modals/cards without mutating
 * the raw contiguous token used for copy and URL validation.
 */
export function formatRoomCodeDisplay(roomId: string): string {
  const clean = roomId.trim();
  if (!clean) return '';
  return clean.match(/.{1,4}/g)?.join(' · ') ?? clean;
}

/**
 * Format room expiry and participant limits only when valid finite values exist.
 */
export function formatRoomExpiry(expiresAt?: number | null, now: number = Date.now()): RoomExpirySummary | null {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= 0) {
    return null;
  }
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) {
    return {
      hoursLeft: 0,
      minutesLeft: 0,
      label: 'Expires soon',
      expired: true
    };
  }
  const minutesLeft = Math.max(1, Math.round(remainingMs / 60_000));
  if (minutesLeft < 60) {
    return {
      hoursLeft: 0,
      minutesLeft,
      label: `Expires in about ${minutesLeft}m`,
      expired: false
    };
  }
  const hoursLeft = Math.max(1, Math.round(remainingMs / 3_600_000));
  return {
    hoursLeft,
    minutesLeft,
    label: `Expires in about ${hoursLeft}h`,
    expired: false
  };
}

/**
 * Detect whether the current browser supports native OS share sheets for URL invites.
 */
export function canUseNativeShare(url: string, title?: string, text?: string): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (!url) return false;
  if (typeof navigator.canShare === 'function') {
    try {
      const payload: ShareData = { url };
      if (title) payload.title = title;
      if (text) payload.text = text;
      return navigator.canShare(payload);
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Trigger `navigator.share` synchronously inside a user click/tap handler before awaiting
 * anything else so Safari/WebKit keeps the transient user gesture valid.
 */
export async function triggerNativeShare(payload: ShareInvitePayload): Promise<NativeShareResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  const data: ShareData = { url: payload.url };
  if (payload.title) data.title = payload.title;
  if (payload.text) data.text = payload.text;

  if (typeof navigator.canShare === 'function') {
    try {
      if (!navigator.canShare(data)) {
        return 'unsupported';
      }
    } catch {
      return 'unsupported';
    }
  }

  let sharePromise: Promise<void>;
  try {
    sharePromise = navigator.share(data);
  } catch (err: any) {
    return err?.name === 'AbortError' ? 'aborted' : 'failed';
  }

  try {
    await sharePromise;
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return 'aborted';
    }
    return 'failed';
  }
}

/**
 * Attempt to copy `text` via Async Clipboard API, falling back to legacy DOM selection +
 * `execCommand('copy')`, and returning `'blocked'` when callers should expose manual copy UI.
 */
export async function copyTextWithFallback(text: string): Promise<CopyMethodResult> {
  const canTryClipboard =
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.writeText === 'function' &&
    (typeof window === 'undefined' || window.isSecureContext !== false);

  if (canTryClipboard) {
    try {
      // Initiate clipboard write synchronously before awaiting to preserve Safari transient activation.
      const writePromise = navigator.clipboard.writeText(text);
      await writePromise;
      return 'clipboard';
    } catch {
      // Fall through to legacy textarea copy fallback.
    }
  }

  if (
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function' &&
    document.body &&
    typeof document.execCommand === 'function'
  ) {
    const previousFocus = document.activeElement as HTMLElement | null;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '0';
    textarea.style.width = '1px';
    textarea.style.height = '1px';
    textarea.style.padding = '0';
    textarea.style.border = '0';
    textarea.style.outline = 'none';
    textarea.style.boxShadow = 'none';
    textarea.style.background = 'transparent';
    textarea.style.opacity = '0';
    textarea.style.fontSize = '16px';
    textarea.style.pointerEvents = 'none';

    try {
      document.body.appendChild(textarea);
      textarea.focus({ preventScroll: true });
      textarea.select();
      textarea.setSelectionRange(0, text.length);
      const copied = document.execCommand('copy');
      if (copied) {
        return 'fallback';
      }
    } catch {
      // Clipboard fallback blocked in restricted context.
    } finally {
      try {
        document.body.removeChild(textarea);
      } catch {
        // Ignore cleanup failures if DOM changed.
      }
      try {
        previousFocus?.focus?.({ preventScroll: true });
      } catch {
        // Ignore focus restoration errors.
      }
    }
  }

  return 'blocked';
}
