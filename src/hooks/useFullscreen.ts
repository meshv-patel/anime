import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

const fsEl = () => document.fullscreenElement ?? (document as any).webkitFullscreenElement ?? null;

// Use layout effect in browser DOM to prevent a 1-frame unlocked/collapsed transition, while avoiding SSR warnings
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

interface StylePropSpec<K extends string> {
  jsKey: K;
  cssName: string;
}

const DOC_LOCK_SPECS = [
  { jsKey: 'overscrollBehavior', cssName: 'overscroll-behavior' }
] as const satisfies readonly StylePropSpec<string>[];

const BODY_LOCK_SPECS = [
  { jsKey: 'overflow', cssName: 'overflow' },
  { jsKey: 'position', cssName: 'position' },
  { jsKey: 'top', cssName: 'top' },
  { jsKey: 'left', cssName: 'left' },
  { jsKey: 'right', cssName: 'right' },
  { jsKey: 'bottom', cssName: 'bottom' },
  { jsKey: 'width', cssName: 'width' },
  { jsKey: 'overscrollBehavior', cssName: 'overscroll-behavior' }
] as const satisfies readonly StylePropSpec<string>[];

interface SavedStyleEntry {
  jsKey: string;
  cssName: string;
  value: string | undefined;
  priority: string;
}

type StyleSnapshot = SavedStyleEntry[];

interface FallbackLockSession {
  savedScroll: { x: number; y: number };
  docSnapshot: StyleSnapshot;
  bodySnapshot: StyleSnapshot;
  stylesApplied: boolean;
  stylesRestored: boolean;
}

function captureInlineStyles(style: any, specs: readonly StylePropSpec<string>[]): StyleSnapshot {
  if (!style) return [];
  const hasPriorityApi = typeof style.getPropertyPriority === 'function';
  return specs.map(({ jsKey, cssName }) => {
    const jsVal = style[jsKey];
    const priority = hasPriorityApi ? String(style.getPropertyPriority(cssName) || '') : '';
    let value: string | undefined = jsVal;
    if (priority && typeof style.getPropertyValue === 'function') {
      const cssVal = style.getPropertyValue(cssName);
      if (cssVal) value = cssVal;
    }
    return { jsKey, cssName, value, priority };
  });
}

function restoreInlineStyles(style: any, snap: StyleSnapshot) {
  if (!style) return;
  const hasPriorityApi = typeof style.getPropertyPriority === 'function';
  for (const { jsKey, cssName, value, priority } of snap) {
    if (priority && typeof style.setProperty === 'function') {
      style.setProperty(cssName, String(value ?? ''), priority);
      continue;
    }
    if (value === undefined) {
      if (hasPriorityApi && typeof style.removeProperty === 'function') {
        style.removeProperty(cssName);
      }
      delete style[jsKey];
    } else if (value === '' && hasPriorityApi && typeof style.removeProperty === 'function') {
      style.removeProperty(cssName);
      if (style[jsKey] !== '') {
        style[jsKey] = '';
      }
    } else {
      style[jsKey] = value;
    }
  }
}

function readWindowScroll(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 0, y: 0 };
  const x = typeof window.scrollX === 'number' ? window.scrollX : typeof window.pageXOffset === 'number' ? window.pageXOffset : 0;
  const y = typeof window.scrollY === 'number' ? window.scrollY : typeof window.pageYOffset === 'number' ? window.pageYOffset : 0;
  return { x, y };
}

function safeScrollTo(x: number, y: number) {
  try {
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(x, y);
    }
  } catch {
    // Ignore scroll errors in restricted DOM environments
  }
}

function isElementConnected(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (typeof (el as any).isConnected === 'boolean') {
    return (el as any).isConnected;
  }
  if (typeof document !== 'undefined' && document.body && typeof document.body.contains === 'function') {
    return document.body.contains(el);
  }
  return Boolean((el as any).parentNode);
}

/** Fullscreens the STAGE element (not <video>), with native API and reversible CSS fallback for mobile. */
export function useFullscreen(ref: RefObject<HTMLElement>) {
  const [isFs, setIsFs] = useState(false);
  const [fallbackFs, setFallbackFs] = useState(false);

  const mountedRef = useRef(true);
  const fallbackFsRef = useRef(false);
  const nativeOpTokenRef = useRef(0);
  const pendingNativeKindRef = useRef<'none' | 'enter' | 'exit'>('none');
  const pendingScrollSnapshotRef = useRef<{ x: number; y: number } | null>(null);
  const wasNativeActiveRef = useRef(false);
  const fallbackSessionRef = useRef<FallbackLockSession | null>(null);
  const exitIntentRef = useRef<'none' | 'restore-scroll' | 'no-scroll-restore'>('none');

  const releaseSessionStyles = useCallback((session: FallbackLockSession | null) => {
    if (!session || session.stylesRestored || !session.stylesApplied) return;
    session.stylesRestored = true;
    session.stylesApplied = false;
    if (typeof document !== 'undefined') {
      restoreInlineStyles(document.documentElement?.style, session.docSnapshot);
      restoreInlineStyles(document.body?.style, session.bodySnapshot);
    }
  }, []);

  const ensureFallbackSession = useCallback((preCapturedScroll?: { x: number; y: number } | null) => {
    if (!fallbackSessionRef.current) {
      const savedScroll = preCapturedScroll ?? pendingScrollSnapshotRef.current ?? readWindowScroll();
      const docEl = typeof document !== 'undefined' ? document.documentElement : null;
      const body = typeof document !== 'undefined' ? document.body : null;
      fallbackSessionRef.current = {
        savedScroll,
        docSnapshot: captureInlineStyles(docEl?.style, DOC_LOCK_SPECS),
        bodySnapshot: captureInlineStyles(body?.style, BODY_LOCK_SPECS),
        stylesApplied: false,
        stylesRestored: false
      };
    }
    pendingScrollSnapshotRef.current = null;
    return fallbackSessionRef.current;
  }, []);

  const enterFallback = useCallback((preCapturedScroll?: { x: number; y: number } | null) => {
    if (!mountedRef.current) return;
    ensureFallbackSession(preCapturedScroll);
    exitIntentRef.current = 'none';
    fallbackFsRef.current = true;
    setIsFs(false);
    setFallbackFs(true);
  }, [ensureFallbackSession]);

  const exitFallback = useCallback((restoreScroll: boolean) => {
    if (!mountedRef.current) return;
    exitIntentRef.current = restoreScroll ? 'restore-scroll' : 'no-scroll-restore';
    fallbackFsRef.current = false;
    setFallbackFs(false);
  }, []);

  // Track mount lifecycle first and ensure genuine hook unmount always releases lock without scroll jumps
  useIsomorphicLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      ++nativeOpTokenRef.current;
      pendingNativeKindRef.current = 'none';
      pendingScrollSnapshotRef.current = null;
      exitIntentRef.current = 'no-scroll-restore';
      fallbackFsRef.current = false;
      releaseSessionStyles(fallbackSessionRef.current);
      fallbackSessionRef.current = null;
    };
  }, [releaseSessionStyles]);

  useEffect(() => {
    const onFsChange = () => {
      if (!mountedRef.current) return;
      const active = !!ref.current && fsEl() === ref.current;
      if (active) {
        ++nativeOpTokenRef.current;
        pendingNativeKindRef.current = 'none';
        pendingScrollSnapshotRef.current = null;
        wasNativeActiveRef.current = true;
        setIsFs(true);
        if (fallbackFsRef.current) {
          exitFallback(false);
        }
      } else {
        setIsFs(false);
        if (wasNativeActiveRef.current) {
          wasNativeActiveRef.current = false;
          if (fallbackFsRef.current) {
            exitFallback(false);
          }
        }
      }
    };

    const onFsError = () => {
      if (!mountedRef.current || pendingNativeKindRef.current !== 'enter') return;
      ++nativeOpTokenRef.current;
      pendingNativeKindRef.current = 'none';
      wasNativeActiveRef.current = false;
      enterFallback(pendingScrollSnapshotRef.current);
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('fullscreenerror', onFsError);
    document.addEventListener('webkitfullscreenerror', onFsError);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('fullscreenerror', onFsError);
      document.removeEventListener('webkitfullscreenerror', onFsError);
    };
  }, [ref, enterFallback, exitFallback]);

  // Reversible iOS-safe body scroll lock & DOM-observed Stage removal detection (no per-render effect)
  useIsomorphicLayoutEffect(() => {
    fallbackFsRef.current = fallbackFs;

    if (!fallbackFs) {
      const completedSession = fallbackSessionRef.current;
      fallbackSessionRef.current = null;
      const intent = exitIntentRef.current;
      exitIntentRef.current = 'none';
      if (completedSession) {
        releaseSessionStyles(completedSession);
        if (intent === 'restore-scroll' && mountedRef.current) {
          safeScrollTo(completedSession.savedScroll.x, completedSession.savedScroll.y);
        }
      }
      return;
    }

    const session = ensureFallbackSession();
    const docEl = document.documentElement;
    const body = document.body;

    const applyBodyLock = () => {
      if (docEl?.style) {
        docEl.style.overscrollBehavior = 'none';
      }
      if (body?.style) {
        body.style.overflow = 'hidden';
        body.style.position = 'fixed';
        body.style.top = '0px';
        body.style.left = '0px';
        body.style.right = '0px';
        body.style.bottom = '0px';
        body.style.width = '100%';
        body.style.overscrollBehavior = 'none';
      }
      session.stylesApplied = true;
      session.stylesRestored = false;
    };

    let listenersAttached = false;
    let absenceFrameId: number | null = null;
    let observer: MutationObserver | null = null;
    let observedTarget = ref.current;

    const cancelAbsenceCheck = () => {
      if (absenceFrameId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(absenceFrameId);
        absenceFrameId = null;
      }
    };

    // Wait across a full vsync frame boundary (two rAF ticks) so a near-vsync transient null ref reattaching cleanly does not cancel fallback
    const scheduleAbsenceCheck = () => {
      if (absenceFrameId !== null) return;
      const runConfirm = () => {
        absenceFrameId = null;
        if (!mountedRef.current || !fallbackFsRef.current) return;
        const currentEl = ref.current;
        if (currentEl && isElementConnected(currentEl)) {
          observedTarget = currentEl;
          return;
        }
        exitFallback(true);
      };
      if (typeof requestAnimationFrame === 'function') {
        absenceFrameId = requestAnimationFrame(() => {
          absenceFrameId = null;
          if (!mountedRef.current || !fallbackFsRef.current) return;
          const currentEl = ref.current;
          if (currentEl && isElementConnected(currentEl)) {
            observedTarget = currentEl;
            return;
          }
          absenceFrameId = requestAnimationFrame(runConfirm);
        });
      } else {
        runConfirm();
      }
    };

    const verifyAttachment = () => {
      if (!mountedRef.current || !fallbackFsRef.current) return;
      const currentEl = ref.current;
      if (currentEl && isElementConnected(currentEl)) {
        observedTarget = currentEl;
        cancelAbsenceCheck();
      } else if (!observedTarget || !isElementConnected(observedTarget) || !currentEl) {
        scheduleAbsenceCheck();
      }
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitFallback(true);
      }
    };
    const onViewportChange = () => {
      if (body?.style) {
        body.style.overflow = 'hidden';
        body.style.position = 'fixed';
      }
      safeScrollTo(0, 0);
    };

    try {
      applyBodyLock();
      safeScrollTo(0, 0);
      window.addEventListener('keydown', onKey);
      window.addEventListener('resize', onViewportChange);
      window.addEventListener('orientationchange', onViewportChange);
      listenersAttached = true;

      if (typeof MutationObserver === 'function' && (body || observedTarget?.parentNode)) {
        observer = new MutationObserver(() => {
          verifyAttachment();
        });
        observer.observe((body ?? observedTarget?.parentNode) as Node, { childList: true, subtree: true });
      }
      verifyAttachment();
    } catch (err) {
      cancelAbsenceCheck();
      observer?.disconnect();
      if (listenersAttached) {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', onViewportChange);
        window.removeEventListener('orientationchange', onViewportChange);
      }
      releaseSessionStyles(session);
      throw err;
    }

    return () => {
      try {
        cancelAbsenceCheck();
        observer?.disconnect();
        if (listenersAttached) {
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('resize', onViewportChange);
          window.removeEventListener('orientationchange', onViewportChange);
        }
      } finally {
        releaseSessionStyles(session);
      }
    };
  }, [fallbackFs, ref, ensureFallbackSession, exitFallback, releaseSessionStyles]);

  const toggle = useCallback(async () => {
    if (!mountedRef.current) return;
    // Reject overlapping rapid taps while an async native enter/exit operation is in flight
    if (pendingNativeKindRef.current !== 'none') return;

    // 1. Always allow exiting CSS fallback even if Stage ref is currently null
    if (fallbackFsRef.current) {
      exitFallback(true);
      return;
    }

    // 2. Always allow exiting native fullscreen even if Stage ref is currently null
    if (fsEl()) {
      const exitToken = ++nativeOpTokenRef.current;
      pendingNativeKindRef.current = 'exit';
      try {
        const res = document.exitFullscreen
          ? document.exitFullscreen()
          : (document as any).webkitExitFullscreen?.();
        if (res && typeof res.then === 'function') {
          await res;
        }
      } catch (e) {
        console.warn('exitFullscreen failed', e);
      } finally {
        if (nativeOpTokenRef.current === exitToken) {
          pendingNativeKindRef.current = 'none';
        }
        if (mountedRef.current && !fsEl()) {
          wasNativeActiveRef.current = false;
          setIsFs(false);
        }
      }
      return;
    }

    const el = ref.current as any;
    if (!el) return;

    // Snapshot pre-fullscreen scroll before any native attempt or RoomPage layout collapse
    const preRequestScroll = readWindowScroll();

    // 3. Try native Fullscreen API first when enabled and verify that el actually entered fullscreen
    let nativeSuccess = false;
    const docAny = document as any;
    const nativeEnabled = docAny.fullscreenEnabled ?? docAny.webkitFullscreenEnabled;
    if (nativeEnabled !== false && (el.requestFullscreen || el.webkitRequestFullscreen)) {
      const enterToken = ++nativeOpTokenRef.current;
      pendingNativeKindRef.current = 'enter';
      pendingScrollSnapshotRef.current = preRequestScroll;
      try {
        const result = el.requestFullscreen
          ? el.requestFullscreen()
          : el.webkitRequestFullscreen();
        if (result && typeof result.then === 'function') {
          await result;
        }
        if (!mountedRef.current) {
          if (fsEl() === el) {
            const exitFn =
              typeof document.exitFullscreen === 'function'
                ? document.exitFullscreen
                : typeof docAny.webkitExitFullscreen === 'function'
                  ? docAny.webkitExitFullscreen
                  : null;
            if (exitFn) {
              try {
                const exitResult = exitFn.call(document);
                if (exitResult && typeof exitResult.catch === 'function') {
                  void exitResult.catch(() => {});
                } else if (exitResult && typeof exitResult.then === 'function') {
                  void exitResult.then(() => {}, () => {});
                }
              } catch {
                // Ignore native fullscreen exit errors during unmount cleanup
              }
            }
          }
          return;
        }
        if (nativeOpTokenRef.current !== enterToken) {
          return;
        }
        nativeSuccess = fsEl() === el;
        if (nativeSuccess) {
          pendingScrollSnapshotRef.current = null;
          wasNativeActiveRef.current = true;
          setIsFs(true);
        }
      } catch (e) {
        console.warn('Native fullscreen rejected or unsupported, using CSS fallback', e);
        if (!mountedRef.current || nativeOpTokenRef.current !== enterToken) {
          return;
        }
        nativeSuccess = false;
      } finally {
        if (nativeOpTokenRef.current === enterToken) {
          pendingNativeKindRef.current = 'none';
        }
      }
    }

    if (!mountedRef.current) return;

    // 4. Fallback to CSS fullscreen when native API is unavailable, rejected, or did not activate (e.g. iOS Safari)
    if (!nativeSuccess && !fallbackFsRef.current) {
      enterFallback(preRequestScroll);
    }
  }, [ref, enterFallback, exitFallback]);

  const supported = true; // Always supported via native API or CSS fallback
  return { isFs: isFs || fallbackFs, toggle, supported, isFallback: fallbackFs, isImmersive: fallbackFs };
}
