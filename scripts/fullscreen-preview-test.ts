/**
 * Test suite for:
 * 1. Host Screen Preview (verifies host sees shared screen, muted=true, volume=0, no placeholder)
 * 2. Mobile Fullscreen & CSS Fallback (verifies control visibility, native/CSS toggle, escape key, class application)
 */

import * as fs from 'fs';
import * as path from 'path';

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(` \x1b[32mPASS\x1b[0m  ${label}`);
    passed++;
  } else {
    console.error(` \x1b[31mFAIL\x1b[0m  ${label}${detail ? ` (${detail})` : ''}`);
    failed++;
  }
}

console.log('════════════════════════════════════════════════════════════════');
console.log('  ANIME TOGETHER — HOST PREVIEW & MOBILE FULLSCREEN TESTS');
console.log('════════════════════════════════════════════════════════════════\n');

// 1. Inspect Stage.tsx implementation
console.log('▶ [1] Validating Host Screen Preview in Stage.tsx');
const stageFile = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Stage.tsx'), 'utf-8');

check(
  'Host preview uses StreamVideo instead of static anti-mirror placeholder',
  stageFile.includes('<StreamVideo') && !stageFile.includes('Preview is hidden here to avoid an infinite mirror')
);

check(
  'Host preview enforces muted={true} when screenOwner === "me"',
  stageFile.includes("muted={p.screenOwner === 'me' ? true : screenMuted}")
);

check(
  'Host preview enforces volume={0} when screenOwner === "me"',
  stageFile.includes("volume={p.screenOwner === 'me' ? 0 : screenVolume}")
);

check(
  'Host preview uses the existing p.screenStream reference without duplicate sessions',
  stageFile.includes('stream={p.screenStream}')
);

check(
  'Stage renders "Stop Sharing" action button for host directly on active screen overlay',
  stageFile.includes("p.screenOwner === 'me' && (") && stageFile.includes('p.onStopScreen') && stageFile.includes('Stop Sharing')
);

check(
  'Stage preserves audio warning alert if screen is shared without audio',
  stageFile.includes('p.screenAudioWarning')
);

// 2. Inspect Mobile Fullscreen Button & Layout
console.log('\n▶ [2] Validating Mobile Fullscreen Controls in Stage.tsx');
check(
  'Stage imports Maximize and Minimize icons from lucide-react',
  stageFile.includes('Maximize') && stageFile.includes('Minimize')
);

check(
  'Stage renders dedicated top-right fullscreen button',
  stageFile.includes('absolute right-3 top-3 z-30') && stageFile.includes('p.onFs')
);

check(
  'Fullscreen control renders dynamically whenever video or screen share is active (hasContent || p.isFs)',
  stageFile.includes('(hasContent || p.isFs)')
);

check(
  'Fullscreen button toggles icon between Maximize and Minimize based on p.isFs',
  stageFile.includes('p.isFs ? <Minimize') && stageFile.includes('<Maximize')
);

// 3. Inspect Fullscreen CSS Fallback in Stage.tsx
console.log('\n▶ [3] Validating CSS Fullscreen Fallback Styling in Stage.tsx');
check(
  'Stage applies fixed inset-0 z-50 rounded-none without conflicting h-[100dvh]/w-screen/overflow-hidden when p.isFs is true',
  stageFile.includes("p.isFs") &&
  stageFile.includes("'fixed inset-0 z-50 rounded-none'") &&
  !stageFile.includes("h-[100dvh] w-screen max-w-[100vw]")
);

check(
  'Stage avoids Tailwind positioning collision by making "relative" mutually exclusive with "fixed"',
  !stageFile.includes('relative group isolate overflow-hidden bg-black') &&
  stageFile.includes(": `relative rounded-3xl")
);

check(
  'Stage respects safe-area insets for top controls and warnings',
  stageFile.includes('safe-area-inset-top') && stageFile.includes('safe-area-inset-left') && stageFile.includes('safe-area-inset-right')
);

// 4. Inspect useFullscreen.ts Logic
console.log('\n▶ [4] Validating useFullscreen Hook Logic');
const fsFile = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useFullscreen.ts'), 'utf-8');

check(
  'useFullscreen maintains fallbackFs state for browsers lacking native Fullscreen API',
  fsFile.includes('fallbackFs') && fsFile.includes('setFallbackFs')
);

check(
  'useFullscreen avoids any dependency-less per-render effect and detects removal via MutationObserver + requestAnimationFrame',
  !/\n  use(?:IsomorphicLayout|Layout)?Effect\(\(\) => \{[\s\S]*?\n  \}\);/.test(fsFile) &&
  !fsFile.includes('if (fallbackFs && !ref.current)') &&
  fsFile.includes('MutationObserver') &&
  fsFile.includes('requestAnimationFrame') &&
  fsFile.includes('cancelAnimationFrame')
);

check(
  'useFullscreen applies explicit, idempotent reversible body scroll lock preserving CSS priorities without html overflow clipping',
  fsFile.includes("body.style.overflow = 'hidden'") &&
  fsFile.includes("body.style.position = 'fixed'") &&
  !fsFile.includes("document.documentElement.style.overflow = 'hidden'") &&
  fsFile.includes('captureInlineStyles') &&
  fsFile.includes('restoreInlineStyles') &&
  fsFile.includes('getPropertyPriority') &&
  fsFile.includes('releaseSessionStyles')
);

check(
  'useFullscreen guards concurrent native requests with operation tokens and post-await mount checks',
  fsFile.includes('nativeOpTokenRef') &&
  fsFile.includes('pendingNativeKindRef') &&
  fsFile.includes('if (!mountedRef.current)') &&
  fsFile.includes('fsEl() === el') &&
  fsFile.includes("'fullscreenerror'") &&
  fsFile.includes("'webkitfullscreenerror'")
);

check(
  'useFullscreen listens for resize and orientationchange events',
  fsFile.includes("'resize'") && fsFile.includes("'orientationchange'")
);

check(
  'useFullscreen listens for Escape key to exit fallback fullscreen',
  fsFile.includes("e.key === 'Escape'")
);

check(
  'useFullscreen always returns supported: true (native API or CSS fallback)',
  fsFile.includes('supported = true') || fsFile.includes('supported: true')
);

check(
  'useFullscreen catches native fullscreen rejection and activates CSS fallback',
  fsFile.includes('enterFallback') && fsFile.includes('setFallbackFs(true)')
);

check(
  'useFullscreen exposes isFallback / isImmersive status',
  fsFile.includes('isFallback: fallbackFs') && fsFile.includes('isImmersive: fallbackFs')
);

// 5. Inspect ControlBar.tsx, index.html, and RoomPage.tsx
console.log('\n▶ [5] Validating ControlBar, Viewport Meta, and RoomPage Fullscreen Isolation');
const cbFile = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ControlBar.tsx'), 'utf-8');
const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
const roomPage = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RoomPage.tsx'), 'utf-8');

check(
  'ControlBar hides duplicate bottom fullscreen control below sm while keeping desktop sm:grid placement',
  cbFile.includes('p.fsSupported &&') && cbFile.includes('p.onFs') && cbFile.includes('icon-btn hidden sm:grid')
);

check(
  'ControlBar applies safe-area padding for mobile home indicator',
  cbFile.includes('safe-area-inset-bottom')
);

check(
  'index.html includes viewport-fit=cover meta tag',
  indexHtml.includes('viewport-fit=cover')
);

check(
  'RoomPage suppresses surrounding UI (header, aside, panels) and ancestor relative z-10 stacking context when fullscreen is active',
  roomPage.includes('!isFs && (') &&
  roomPage.includes("isFs ? 'p-0 m-0 max-w-none'") &&
  roomPage.includes("${isFs ? '' : 'relative z-10 '}grid")
);

// 6. Real Mounted React Behavioral Tests for Host Self-Preview & Guest Flows
import React, { useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Stage } from '../src/components/Stage';
import { useFullscreen } from '../src/hooks/useFullscreen';

interface MockMutationObserverEntry {
  target: MockNode;
  callback: (records: any[], observer: MockMutationObserver) => void;
  observer: MockMutationObserver;
  queued: boolean;
}

const activeMutationObservers = new Set<MockMutationObserverEntry>();

function notifyMutationObserversForNode(parent: MockNode) {
  for (const entry of activeMutationObservers) {
    if (entry.target === parent || entry.target.contains(parent)) {
      if (!entry.queued) {
        entry.queued = true;
        queueMicrotask(() => {
          entry.queued = false;
          if (activeMutationObservers.has(entry)) {
            entry.callback([{ type: 'childList', target: parent }], entry.observer);
          }
        });
      }
    }
  }
}

class MockMutationObserver {
  private entry: MockMutationObserverEntry | null = null;
  constructor(private cb: (records: any[], observer: MockMutationObserver) => void) {}
  observe(target: MockNode) {
    this.disconnect();
    this.entry = { target, callback: this.cb, observer: this, queued: false };
    activeMutationObservers.add(this.entry);
  }
  disconnect() {
    if (this.entry) {
      activeMutationObservers.delete(this.entry);
      this.entry = null;
    }
  }
  takeRecords() { return []; }
}

class MockNode {
  nodeType: number;
  ownerDocument: MockDocument;
  parentNode: MockNode | null = null;
  childNodes: MockNode[] = [];
  nodeValue: string | null = null;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  listeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>();

  constructor(nodeType: number, ownerDocument: MockDocument, nodeValue: string | null = null) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.nodeValue = nodeValue;
  }

  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i >= 0 ? this.parentNode.childNodes[i + 1] ?? null : null;
  }
  get previousSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i > 0 ? this.parentNode.childNodes[i - 1] ?? null : null;
  }

  appendChild(child: MockNode): MockNode {
    return this.insertBefore(child, null);
  }

  insertBefore(child: MockNode, ref: MockNode | null): MockNode {
    if (child.nodeType === 11) {
      for (const grand of [...child.childNodes]) {
        this.insertBefore(grand, ref);
      }
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const idx = ref ? this.childNodes.indexOf(ref) : -1;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    notifyMutationObserversForNode(this);
    return child;
  }

  removeChild(child: MockNode): MockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
      notifyMutationObserversForNode(this);
    }
    return child;
  }

  get isConnected(): boolean {
    if (this.nodeType === 9) return true;
    let cur: MockNode | null = this;
    while (cur) {
      if (cur === this.ownerDocument) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  contains(other: MockNode | null): boolean {
    if (!other) return false;
    let cur: MockNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  addEventListener(type: string, fn: (e: any) => void, opts?: boolean | { capture?: boolean }) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const list = this.listeners.get(type) ?? [];
    list.push({ fn, capture });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (e: any) => void, opts?: boolean | { capture?: boolean }) {
    const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
    const list = this.listeners.get(type);
    if (!list) return;
    this.listeners.set(type, list.filter((l) => !(l.fn === fn && l.capture === capture)));
  }

  dispatchEvent(evt: any): boolean {
    const path: MockNode[] = [];
    let cur: MockNode | null = this;
    while (cur) {
      path.push(cur);
      cur = cur.parentNode;
    }
    if (this.ownerDocument && path[path.length - 1] !== this.ownerDocument) {
      path.push(this.ownerDocument);
    }
    evt.target = this;
    let stopped = false;
    evt.stopPropagation = () => { stopped = true; };
    evt.preventDefault = () => { evt.defaultPrevented = true; };

    for (let i = path.length - 1; i >= 0 && !stopped; i--) {
      evt.currentTarget = path[i];
      evt.eventPhase = i === 0 ? 2 : 1;
      for (const l of [...(path[i].listeners.get(evt.type) ?? [])]) {
        if (l.capture) l.fn.call(path[i], evt);
      }
    }
    for (let i = 0; i < path.length && !stopped; i++) {
      if (i > 0 && !evt.bubbles) break;
      evt.currentTarget = path[i];
      evt.eventPhase = i === 0 ? 2 : 3;
      for (const l of [...(path[i].listeners.get(evt.type) ?? [])]) {
        if (!l.capture) l.fn.call(path[i], evt);
      }
    }
    return !evt.defaultPrevented;
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue ?? '';
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(v: string) {
    for (const c of [...this.childNodes]) c.parentNode = null;
    this.childNodes = [];
    if (v) this.appendChild(new MockNode(3, this.ownerDocument, String(v)));
  }
}

class MockElement extends MockNode {
  tagName: string;
  nodeName: string;
  attrs = new Map<string, string>();
  style: Record<string, any> = {
    setProperty: () => {},
    removeProperty: () => {},
    getPropertyValue: () => ''
  };
  srcObject: any = null;
  muted = false;
  defaultMuted = false;
  volume = 1;
  paused = true;
  readyState = 4;
  currentTime = 0;
  duration = 0;
  playCount = 0;
  pauseCount = 0;
  private _innerHTML = '';

  constructor(tag: string, ownerDocument: MockDocument, ns = 'http://www.w3.org/1999/xhtml') {
    super(1, ownerDocument);
    this.tagName = tag.toUpperCase();
    this.nodeName = this.tagName;
    this.namespaceURI = ns;
  }

  get className(): string { return this.attrs.get('class') ?? ''; }
  set className(v: string) { this.attrs.set('class', v); }
  get id(): string { return this.attrs.get('id') ?? ''; }
  set id(v: string) { this.attrs.set('id', v); }
  get innerHTML(): string { return this._innerHTML; }
  set innerHTML(v: string) {
    this._innerHTML = v;
    for (const c of [...this.childNodes]) c.parentNode = null;
    this.childNodes = [];
  }

  setAttribute(k: string, v: string) { this.attrs.set(k, String(v)); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  setAttributeNS(_ns: string, k: string, v: string) { this.attrs.set(k, String(v)); }
  getBoundingClientRect() { return { top: 0, left: 0, right: 640, bottom: 360, width: 640, height: 360 }; }
  focus() {
    if (this.ownerDocument?.body?.contains(this)) {
      this.ownerDocument._activeElement = this;
    }
  }
  blur() {
    if (this.ownerDocument?._activeElement === this) {
      this.ownerDocument._activeElement = null;
    }
  }
  play() { this.playCount++; this.paused = false; return Promise.resolve(); }
  pause() { this.pauseCount++; this.paused = true; }
  load() {}
  canPlayType() { return 'probably'; }
  click() {
    this.dispatchEvent({ type: 'click', bubbles: true, cancelable: true, button: 0 });
  }
  activateWithKey(key: 'Enter' | ' ') {
    if (this.tagName === 'BUTTON' && !this.hasAttribute('disabled')) {
      this.dispatchEvent({ type: 'keydown', key, bubbles: true, cancelable: true });
      if (key === ' ') {
        this.dispatchEvent({ type: 'keyup', key, bubbles: true, cancelable: true });
      }
      this.click();
    }
  }
}

class MockIFrameElement extends MockElement {}

class MockDocument extends MockNode {
  body: MockElement;
  documentElement: MockElement;
  defaultView: any = null;
  _activeElement: MockElement | null = null;
  fullscreenElement: MockElement | null = null;
  webkitFullscreenElement: MockElement | null = null;
  fullscreenEnabled: boolean | undefined = true;
  webkitFullscreenEnabled: boolean | undefined = undefined;
  exitFullscreenCalls = 0;

  constructor() {
    super(9, null as any);
    this.ownerDocument = this;
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }

  async exitFullscreen() {
    this.exitFullscreenCalls++;
    this.fullscreenElement = null;
    this.webkitFullscreenElement = null;
    this.dispatchEvent({ type: 'fullscreenchange', bubbles: false, cancelable: false });
  }

  createElement(tag: string) { return new MockElement(tag, this); }
  createElementNS(ns: string, tag: string) { return new MockElement(tag, this, ns); }
  createTextNode(text: string) { return new MockNode(3, this, String(text)); }
  createComment(text: string) { return new MockNode(8, this, String(text)); }
  createDocumentFragment() { return new MockNode(11, this); }
  get activeElement() {
    return this._activeElement && this.body.contains(this._activeElement) ? this._activeElement : this.body;
  }
}

function findElements(root: MockNode, pred: (el: MockElement) => boolean): MockElement[] {
  const out: MockElement[] = [];
  const walk = (node: MockNode) => {
    if (node instanceof MockElement && pred(node)) out.push(node);
    for (const c of node.childNodes) walk(c);
  };
  walk(root);
  return out;
}

function createMockMediaStream() {
  const handlers: Record<string, Array<() => void>> = {};
  let addListenerCalls = 0;
  let removeListenerCalls = 0;
  const videoTrack = {
    id: `vid-${Math.random().toString(36).slice(2)}`,
    kind: 'video',
    readyState: 'live',
    enabled: true,
    muted: false,
    stopCalls: 0,
    stop() { this.stopCalls++; this.readyState = 'ended'; }
  };
  const audioTrack = {
    id: `aud-${Math.random().toString(36).slice(2)}`,
    kind: 'audio',
    readyState: 'live',
    enabled: true,
    muted: false,
    stopCalls: 0,
    stop() { this.stopCalls++; this.readyState = 'ended'; }
  };
  const stream = {
    id: `stream-${Math.random().toString(36).slice(2)}`,
    getVideoTracks: () => [videoTrack],
    getAudioTracks: () => [audioTrack],
    getTracks: () => [videoTrack, audioTrack],
    addEventListener: (ev: string, fn: () => void) => {
      addListenerCalls++;
      (handlers[ev] ??= []).push(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      removeListenerCalls++;
      handlers[ev] = (handlers[ev] ?? []).filter((f) => f !== fn);
    }
  } as unknown as MediaStream;
  return {
    stream,
    videoTrack,
    audioTrack,
    getListenerCounts: () => ({
      addListenerCalls,
      removeListenerCalls,
      activeListeners: (handlers.addtrack?.length ?? 0) + (handlers.removetrack?.length ?? 0)
    })
  };
}

async function runBehavioralTests() {
  console.log('\n▶ [6] Behavioral Host Self-Preview & Guest Preview Tests (Mounted React)');

  const doc = new MockDocument();
  const win: any = {
    document: doc,
    Event: class { type: string; bubbles: boolean; cancelable: boolean; constructor(t: string, init?: any) { this.type = t; this.bubbles = !!init?.bubbles; this.cancelable = !!init?.cancelable; } },
    HTMLElement: MockElement,
    HTMLIFrameElement: MockIFrameElement,
    HTMLInputElement: MockElement,
    HTMLVideoElement: MockElement,
    SVGElement: MockElement,
    Element: MockElement,
    Node: MockNode,
    Document: MockDocument,
    scrollX: 0,
    scrollY: 0,
    scrollToCalls: [] as Array<{ x: number; y: number }>,
    scrollTo(x: number, y: number) {
      win.scrollX = x;
      win.scrollY = y;
      win.scrollToCalls.push({ x, y });
    },
    addEventListener(type: string, fn: (e: any) => void, opts?: boolean | { capture?: boolean }) {
      doc.addEventListener(type, fn, opts);
    },
    removeEventListener(type: string, fn: (e: any) => void, opts?: boolean | { capture?: boolean }) {
      doc.removeEventListener(type, fn, opts);
    },
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16),
    cancelAnimationFrame: (id: any) => clearTimeout(id),
    MutationObserver: MockMutationObserver,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    navigator: { userAgent: 'node-test' },
    location: { origin: 'https://example.test' }
  };
  doc.defaultView = win;

  const prev = {
    window: (globalThis as any).window,
    document: (globalThis as any).document,
    HTMLElement: (globalThis as any).HTMLElement,
    HTMLIFrameElement: (globalThis as any).HTMLIFrameElement,
    HTMLInputElement: (globalThis as any).HTMLInputElement,
    HTMLVideoElement: (globalThis as any).HTMLVideoElement,
    SVGElement: (globalThis as any).SVGElement,
    Element: (globalThis as any).Element,
    Node: (globalThis as any).Node,
    Document: (globalThis as any).Document,
    MutationObserver: (globalThis as any).MutationObserver,
    getComputedStyle: (globalThis as any).getComputedStyle,
    requestAnimationFrame: (globalThis as any).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as any).cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as any).IS_REACT_ACT_ENVIRONMENT
  };

  Object.assign(globalThis, {
    window: win,
    document: doc,
    HTMLElement: MockElement,
    HTMLIFrameElement: MockIFrameElement,
    HTMLInputElement: MockElement,
    HTMLVideoElement: MockElement,
    SVGElement: MockElement,
    Element: MockElement,
    Node: MockNode,
    Document: MockDocument,
    MutationObserver: MockMutationObserver,
    getComputedStyle: win.getComputedStyle,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: true
  });

  try {
    const externalFocusedBtn = doc.createElement('button');
    doc.body.appendChild(externalFocusedBtn);
    externalFocusedBtn.focus();

    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const root = createRoot(container as any);

    let stopCalls = 0;
    let fsCalls = 0;

    const mkProps = (overrides: Record<string, any>) => ({
      stageRef: { current: null },
      sync: null,
      source: null,
      localFile: null,
      canControl: true,
      syncStatus: 'idle' as const,
      isFs: false,
      fsSupported: true,
      onFs: () => { fsCalls++; },
      viewMode: 'screen' as const,
      onViewMode: () => {},
      screenStream: null,
      screenOwner: null,
      sharerName: 'Host',
      isHost: true,
      hostName: 'Host',
      screenStatus: 'sharing' as const,
      hasScreenAudio: false,
      screenAudioWarning: 'No audio captured from selected source.',
      onStartScreen: () => {},
      onStopScreen: () => { stopCalls++; },
      floats: [],
      fx: [],
      toasts: [],
      unread: 0,
      countdown: null,
      theater: false,
      onPickLocal: () => {},
      ...overrides
    });

    const hostMedia = createMockMediaStream();

    // 1. Host starts with self-preview hidden, non-overlapping stacked layout, and no initial focus jump
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: hostMedia.stream, hasScreenAudio: false })));
    });

    const initialPreviewVideos = findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true');
    const initialPausedCard = findElements(container, (el) => el.getAttribute('data-host-preview-paused') === 'true');
    const toggleButtonsInitial = findElements(container, (el) => el.getAttribute('data-host-preview-toggle') !== null);

    check('Host starts with self-preview video unmounted/hidden by default', initialPreviewVideos.length === 0 && initialPausedCard.length === 1);
    check('No focus jump occurs on initial host paused Stage render', doc.activeElement === externalFocusedBtn);
    check('Paused card uses deliberate vertical stacked flex layout (in-flow header above scrollable card, non-overlapping)', (() => {
      const card = initialPausedCard[0];
      if (!card || card.getAttribute('data-host-preview-layout') !== 'stacked') return false;
      const children = card.childNodes.filter((n): n is MockElement => n instanceof MockElement);
      if (children.length < 2) return false;
      const headerRow = children[0];
      const bodyRow = children[1];
      return (
        card.className.includes('flex-col') &&
        headerRow.className.includes('shrink-0') &&
        !headerRow.className.includes('absolute') &&
        headerRow.textContent.includes('No audio captured from selected source.') &&
        bodyRow.className.includes('flex-1') &&
        bodyRow.className.includes('overflow-y-auto') &&
        bodyRow.textContent.includes('Show live preview')
      );
    })());
    check('Show live preview button is a standard action button with no aria-pressed attribute',
      toggleButtonsInitial.length === 1 &&
      toggleButtonsInitial[0].getAttribute('type') === 'button' &&
      toggleButtonsInitial[0].textContent.includes('Show live preview') &&
      !toggleButtonsInitial[0].hasAttribute('aria-pressed')
    );
    check('Stop Sharing, Fullscreen, No Audio badge, and warning remain visible when preview is hidden', (() => {
      const txt = container.textContent;
      return txt.includes('You are sharing') && txt.includes('Stop Sharing') && txt.includes('Fullscreen') && txt.includes('No Audio') && txt.includes('No audio captured from selected source.');
    })());

    const stopBtn = findElements(container, (el) => el.tagName === 'BUTTON' && el.textContent.includes('Stop Sharing'))[0];
    const fsBtn = findElements(container, (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Fullscreen')[0];
    await React.act(async () => {
      stopBtn?.click();
      fsBtn?.click();
    });
    check('Stop Sharing and Fullscreen controls remain interactive while host preview is hidden', stopCalls === 1 && fsCalls === 1);

    // 2. Host overlays suppress backdrop-blur-md
    const hostBackdropBlurred = findElements(container, (el) => el.className.includes('backdrop-blur-md'));
    check('Host Stage overlays suppress backdrop-blur-md while screenOwner === "me"', hostBackdropBlurred.length === 0);

    // 3. Activating Show live preview (keyboard Enter) moves focus cleanly to Hide live preview & mounts exact stream
    toggleButtonsInitial[0].focus();
    check('Show live preview accepts focus before activation', doc.activeElement === toggleButtonsInitial[0]);
    await React.act(async () => {
      toggleButtonsInitial[0].activateWithKey('Enter');
    });
    const enabledPreviewVideos = findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true');
    const hideBtnAfterShow = findElements(container, (el) => el.getAttribute('data-host-preview-toggle') !== null);

    check('Enabling host preview mounts StreamVideo with exact stream reference, muted=true, volume=0',
      enabledPreviewVideos.length === 1 &&
      enabledPreviewVideos[0].srcObject === hostMedia.stream &&
      enabledPreviewVideos[0].muted === true &&
      enabledPreviewVideos[0].volume === 0
    );
    check('Enabled host preview renders "Hide live preview" without aria-pressed or backdrop-blur-md',
      hideBtnAfterShow.length === 1 &&
      hideBtnAfterShow[0].getAttribute('data-host-preview-toggle') === 'hide' &&
      hideBtnAfterShow[0].textContent.includes('Hide live preview') &&
      !hideBtnAfterShow[0].hasAttribute('aria-pressed') &&
      !hideBtnAfterShow[0].className.includes('backdrop-blur-md')
    );
    check('Focus automatically moves to "Hide live preview" after activating "Show live preview"',
      doc.activeElement === hideBtnAfterShow[0]
    );

    // 4. Activating Hide live preview (keyboard Space) returns focus to Show live preview and preserves tracks
    const mountedVideoEl = enabledPreviewVideos[0];
    await React.act(async () => {
      hideBtnAfterShow[0].activateWithKey(' ');
    });
    const videosAfterHide = findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true');
    const showBtnAfterHide = findElements(container, (el) => el.getAttribute('data-host-preview-toggle') !== null);
    check('Hiding host preview unmounts video element, clears srcObject, and never stops underlying tracks',
      videosAfterHide.length === 0 &&
      mountedVideoEl.srcObject === null &&
      mountedVideoEl.pauseCount >= 1 &&
      hostMedia.videoTrack.stopCalls === 0 &&
      hostMedia.videoTrack.readyState === 'live' &&
      hostMedia.audioTrack.stopCalls === 0 &&
      hostMedia.audioTrack.readyState === 'live'
    );
    check('Focus automatically returns to "Show live preview" after activating "Hide live preview"',
      showBtnAfterHide.length === 1 &&
      showBtnAfterHide[0].getAttribute('data-host-preview-toggle') === 'show' &&
      doc.activeElement === showBtnAfterHide[0]
    );

    // Unrelated prop updates must not steal focus back from another focused element
    externalFocusedBtn.focus();
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: hostMedia.stream, unread: 3, theater: true })));
    });
    check('Unrelated Stage updates do not steal focus away from user-focused control', doc.activeElement === externalFocusedBtn);

    // 5. Re-enable preview, stop share, and start a fresh local share -> preview resets to hidden without stealing focus
    await React.act(async () => { showBtnAfterHide[0].click(); });
    check('Preview can be re-enabled cleanly within the active share session', findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true').length === 1);

    const secondMedia = createMockMediaStream();
    externalFocusedBtn.focus();
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: null, screenStream: null, viewMode: 'video', screenStatus: 'ended', screenAudioWarning: null })));
    });
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: secondMedia.stream, hasScreenAudio: true, screenAudioWarning: null })));
    });
    check('Restarting screen share resets host self-preview back to hidden and displays Stereo Audio without focus theft',
      findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true').length === 0 &&
      findElements(container, (el) => el.getAttribute('data-host-preview-paused') === 'true').length === 1 &&
      container.textContent.includes('Stereo Audio') &&
      doc.activeElement === externalFocusedBtn
    );

    // Same stream stopped and restarted also starts hidden cleanly
    await React.act(async () => {
      findElements(container, (el) => el.getAttribute('data-host-preview-toggle') !== null)[0].click();
    });
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: null, screenStream: null, viewMode: 'video', screenStatus: 'ended', screenAudioWarning: null })));
    });
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: secondMedia.stream, hasScreenAudio: true, screenAudioWarning: null })));
    });
    check('Stopping and restarting with the same MediaStream object also resets host self-preview to hidden',
      findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true').length === 0 &&
      findElements(container, (el) => el.getAttribute('data-host-preview-paused') === 'true').length === 1
    );

    // 6. Guest preview remains immediate, un-gated, and preserves guest backdrop-blur-md
    const guestMedia = createMockMediaStream();
    await React.act(async () => {
      root.render(React.createElement(Stage, mkProps({
        screenOwner: 'host-peer-1',
        sharerName: 'Senpai',
        isHost: false,
        screenStream: guestMedia.stream,
        hasScreenAudio: true,
        screenAudioWarning: null
      })));
    });
    const guestVideos = findElements(container, (el) => el.getAttribute('data-screen-preview-video') === 'true');
    const guestPreviewToggles = findElements(container, (el) => el.getAttribute('data-host-preview-toggle') !== null);
    const guestBlurEls = findElements(container, (el) => el.className.includes('backdrop-blur-md'));
    check('Guest immediately renders shared screen stream without opt-in toggle and keeps guest blur overlays',
      guestVideos.length === 1 &&
      guestVideos[0].srcObject === guestMedia.stream &&
      guestVideos[0].muted === false &&
      guestVideos[0].volume === 1 &&
      guestPreviewToggles.length === 0 &&
      container.textContent.includes("LIVE • Senpai's Screen") &&
      guestBlurEls.length >= 2
    );

    // 7. React.StrictMode double-effect lifecycle check for host preview toggle & stream cleanup
    const strictMedia = createMockMediaStream();
    const strictContainer = doc.createElement('div');
    doc.body.appendChild(strictContainer);
    const strictRoot = createRoot(strictContainer as any);
    externalFocusedBtn.focus();

    await React.act(async () => {
      strictRoot.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: strictMedia.stream, hasScreenAudio: true, screenAudioWarning: null }))
        )
      );
    });
    const strictShowBtn = findElements(strictContainer, (el) => el.getAttribute('data-host-preview-toggle') === 'show')[0];
    check('StrictMode initial render stays hidden without stealing focus',
      findElements(strictContainer, (el) => el.getAttribute('data-screen-preview-video') === 'true').length === 0 &&
      doc.activeElement === externalFocusedBtn &&
      Boolean(strictShowBtn)
    );

    strictShowBtn.focus();
    await React.act(async () => {
      strictShowBtn.activateWithKey('Enter');
    });
    const strictHideBtn = findElements(strictContainer, (el) => el.getAttribute('data-host-preview-toggle') === 'hide')[0];
    const strictVid = findElements(strictContainer, (el) => el.getAttribute('data-screen-preview-video') === 'true')[0];
    check('StrictMode Show toggle mounts video cleanly, transfers focus to Hide, and balances double-effect listeners',
      Boolean(strictVid) &&
      strictVid.srcObject === strictMedia.stream &&
      strictVid.muted === true &&
      strictVid.volume === 0 &&
      doc.activeElement === strictHideBtn &&
      strictMedia.getListenerCounts().activeListeners === 2
    );

    await React.act(async () => {
      strictHideBtn.activateWithKey(' ');
    });
    const strictShowBtnAfter = findElements(strictContainer, (el) => el.getAttribute('data-host-preview-toggle') === 'show')[0];
    const strictListenerStats = strictMedia.getListenerCounts();
    check('StrictMode Hide toggle restores focus to Show, detaches stream cleanly, and preserves tracks',
      findElements(strictContainer, (el) => el.getAttribute('data-screen-preview-video') === 'true').length === 0 &&
      doc.activeElement === strictShowBtnAfter &&
      strictListenerStats.activeListeners === 0 &&
      strictListenerStats.addListenerCalls === strictListenerStats.removeListenerCalls &&
      strictMedia.videoTrack.stopCalls === 0 &&
      strictMedia.audioTrack.stopCalls === 0
    );

    await React.act(async () => {
      strictRoot.unmount();
    });

    // 8. Also verify static SSR output for host paused view
    const hostSsr = renderToStaticMarkup(React.createElement(Stage, mkProps({ screenOwner: 'me', screenStream: hostMedia.stream, hasScreenAudio: true, screenAudioWarning: null })));
    check('SSR output renders paused host self-preview card with Show live preview without preview <video>',
      hostSsr.includes('data-host-preview-paused="true"') &&
      hostSsr.includes('data-host-preview-layout="stacked"') &&
      hostSsr.includes('Show live preview') &&
      !hostSsr.includes('aria-pressed') &&
      !hostSsr.includes('data-screen-preview-video="true"')
    );

    await React.act(async () => {
      root.unmount();
    });

    console.log('\n▶ [7] Behavioral Fullscreen, iPhone CSS Fallback & Lifecycle Tests (Simulated DOM)');

    const waitNextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 60));

    function FullscreenHarness({
      stream,
      renderStage = true,
      refVersion = 0,
      onToggleReady,
      onRender
    }: {
      stream: MediaStream;
      renderStage?: boolean;
      refVersion?: number;
      onToggleReady?: (toggleFn: () => Promise<void>) => void;
      onRender?: () => void;
    }) {
      onRender?.();
      const targetNodeRef = useRef<HTMLDivElement | null>(null);
      const stageRef = useMemo<React.RefObject<HTMLDivElement>>(
        () => ({
          get current() { return targetNodeRef.current; },
          set current(v) { (targetNodeRef as React.MutableRefObject<HTMLDivElement | null>).current = v; }
        }),
        [refVersion]
      );
      const fs = useFullscreen(stageRef);
      onToggleReady?.(fs.toggle);

      return React.createElement(
        'div',
        {
          'data-harness-fs': String(fs.isFs),
          'data-harness-fallback': String(fs.isFallback),
          'data-harness-supported': String(fs.supported)
        },
        React.createElement(
          'button',
          {
            type: 'button',
            'data-external-toggle': 'true',
            onClick: () => { void fs.toggle(); }
          },
          fs.isFs ? 'Exit external' : 'Enter external'
        ),
        renderStage
          ? React.createElement(
              Stage,
              mkProps({
                stageRef,
                screenOwner: 'host-peer-1',
                sharerName: 'Senpai',
                isHost: false,
                screenStream: stream,
                hasScreenAudio: true,
                screenAudioWarning: null,
                isFs: fs.isFs,
                fsSupported: fs.supported,
                onFs: () => { void fs.toggle(); }
              })
            )
          : null
      );
    }

    // 7a. Mobile duplicate control prevention: ControlBar button hidden below sm, top-right Stage button active
    const mobileButtonsContainer = doc.createElement('div');
    doc.body.appendChild(mobileButtonsContainer);
    const mobileRoot = createRoot(mobileButtonsContainer as any);
    const fsStream = createMockMediaStream();

    await React.act(async () => {
      mobileRoot.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(FullscreenHarness, { stream: fsStream.stream })
        )
      );
    });

    const allFsBtns = findElements(
      mobileButtonsContainer,
      (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Fullscreen'
    );
    const visibleMobileFsBtns = allFsBtns.filter((el) => !el.className.split(/\s+/).includes('hidden'));
    const hiddenMobileFsBtns = allFsBtns.filter(
      (el) => el.className.split(/\s+/).includes('hidden') && el.className.split(/\s+/).includes('sm:grid')
    );
    check(
      'Mobile (< sm) keeps only one visible fullscreen button while preserving desktop sm:grid ControlBar button',
      allFsBtns.length === 2 && visibleMobileFsBtns.length === 1 && hiddenMobileFsBtns.length === 1
    );

    // 7b. Fallback entry while scrolled to 340 + repeated effect setup/cleanup must not overwrite saved scroll position
    doc.body.style.overflow = 'auto';
    doc.body.style.position = '';
    doc.documentElement.style.overscrollBehavior = 'contain';
    win.scrollX = 0;
    win.scrollY = 340;
    win.scrollToCalls = [];
    doc.fullscreenElement = null;
    doc.fullscreenEnabled = false;

    await React.act(async () => {
      visibleMobileFsBtns[0].click();
    });

    const harnessNode = findElements(mobileButtonsContainer, (el) => el.hasAttribute('data-harness-fs'))[0];
    const stageEl = findElements(mobileButtonsContainer, (el) => el.className.includes('bg-black') && el.className.includes('group'))[0];
    const previewVideo = findElements(mobileButtonsContainer, (el) => el.getAttribute('data-screen-preview-video') === 'true')[0];
    const visibleExitBtns = findElements(
      mobileButtonsContainer,
      (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden')
    );

    check(
      'iPhone fallback activates under StrictMode when native fullscreen is unavailable and applies fixed Stage + lock',
      harnessNode.getAttribute('data-harness-fs') === 'true' &&
      harnessNode.getAttribute('data-harness-fallback') === 'true' &&
      stageEl.className.includes('fixed inset-0 z-50 rounded-none') &&
      !stageEl.className.includes('h-[100dvh]') &&
      !stageEl.className.includes('overflow-hidden') &&
      Boolean(previewVideo) &&
      previewVideo.srcObject === fsStream.stream &&
      visibleExitBtns.length === 1 &&
      doc.body.style.overflow === 'hidden' &&
      doc.body.style.position === 'fixed' &&
      doc.documentElement.style.overscrollBehavior === 'none'
    );

    // Trigger repeated setup -> cleanup -> re-setup of lock effect while fallback remains active and win.scrollY is 0
    await React.act(async () => {
      mobileRoot.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(FullscreenHarness, { stream: fsStream.stream, refVersion: 1 })
        )
      );
    });
    await React.act(async () => {
      mobileRoot.render(
        React.createElement(
          React.StrictMode,
          null,
          React.createElement(FullscreenHarness, { stream: fsStream.stream, refVersion: 2 })
        )
      );
    });
    check(
      'Repeated effect setup/cleanup while fallback is active keeps lock engaged and does not restore scroll prematurely',
      harnessNode.getAttribute('data-harness-fallback') === 'true' &&
      doc.body.style.overflow === 'hidden' &&
      doc.body.style.position === 'fixed' &&
      win.scrollY === 0
    );

    // 7c. Fallback exit restores original scroll position (340) and exact original inline styles
    await React.act(async () => {
      findElements(
        mobileButtonsContainer,
        (el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden')
      )[0].click();
    });

    check(
      'Exiting fallback after repeated effect setup/cleanup still restores original scrollY (340) and inline styles',
      harnessNode.getAttribute('data-harness-fs') === 'false' &&
      harnessNode.getAttribute('data-harness-fallback') === 'false' &&
      doc.body.style.overflow === 'auto' &&
      doc.body.style.position === '' &&
      doc.body.style.top === undefined &&
      doc.documentElement.style.overscrollBehavior === 'contain' &&
      doc.documentElement.style.overflow === undefined &&
      win.scrollY === 340
    );

    // 7d. CSS priority preservation check on style capture/restore (simulating real CSSStyleDeclaration setProperty/getPropertyPriority)
    const priorityContainer = doc.createElement('div');
    doc.body.appendChild(priorityContainer);
    const priorityRoot = createRoot(priorityContainer as any);
    const priorityState: Record<string, { val: string; prio: string }> = {
      overflow: { val: 'scroll', prio: 'important' }
    };
    const origBodyStyle = doc.body.style;
    const prioCalls: Array<{ op: string; k: string; v?: string; p?: string }> = [];
    doc.body.style = {
      get overflow() { return priorityState.overflow?.val ?? ''; },
      set overflow(v: string) { priorityState.overflow = { val: v, prio: '' }; },
      getPropertyValue: (k: string) => priorityState[k]?.val ?? '',
      getPropertyPriority: (k: string) => priorityState[k]?.prio ?? '',
      setProperty: (k: string, v: string, p = '') => {
        prioCalls.push({ op: 'set', k, v, p });
        priorityState[k] = { val: v, prio: p };
      },
      removeProperty: (k: string) => {
        prioCalls.push({ op: 'rm', k });
        delete priorityState[k];
        return '';
      }
    };
    try {
      await React.act(async () => {
        priorityRoot.render(React.createElement(FullscreenHarness, { stream: fsStream.stream }));
      });
      await React.act(async () => {
        findElements(priorityContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
      });
      await React.act(async () => {
        findElements(priorityContainer, (el) => el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
      });
      check(
        'Fallback exit restores original CSS !important priority and value on pre-styled properties',
        priorityState.overflow?.val === 'scroll' &&
        priorityState.overflow?.prio === 'important' &&
        prioCalls.some((c) => c.op === 'set' && c.k === 'overflow' && c.v === 'scroll' && c.p === 'important')
      );
      await React.act(async () => {
        priorityRoot.unmount();
      });
    } finally {
      doc.body.style = origBodyStyle;
      priorityContainer.parentNode?.removeChild(priorityContainer);
    }

    // 7e. Transient null ref followed by reattachment does NOT prematurely exit fallback
    win.scrollY = 215;
    await React.act(async () => {
      findElements(mobileButtonsContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    check('Fallback entered at scrollY=215 before transient null ref check', harnessNode.getAttribute('data-harness-fallback') === 'true');

    await React.act(async () => {
      mobileRoot.render(
        React.createElement(React.StrictMode, null, React.createElement(FullscreenHarness, { stream: fsStream.stream, renderStage: false }))
      );
    });
    // Reattach Stage immediately before the scheduled absence-check animation frame runs
    await React.act(async () => {
      mobileRoot.render(
        React.createElement(React.StrictMode, null, React.createElement(FullscreenHarness, { stream: fsStream.stream, renderStage: true }))
      );
    });
    await React.act(async () => {
      await waitNextFrame();
    });
    check(
      'Transient null ref followed by reattachment cancels absence check and keeps fallback active',
      harnessNode.getAttribute('data-harness-fs') === 'true' &&
      harnessNode.getAttribute('data-harness-fallback') === 'true' &&
      doc.body.style.overflow === 'hidden' &&
      doc.body.style.position === 'fixed'
    );

    // 7f. Genuine permanent Stage unmount detects DOM removal and releases scroll lock cleanly
    await React.act(async () => {
      mobileRoot.render(
        React.createElement(React.StrictMode, null, React.createElement(FullscreenHarness, { stream: fsStream.stream, renderStage: false }))
      );
    });
    await React.act(async () => {
      await waitNextFrame();
    });
    check(
      'Genuine Stage removal while RoomView stays mounted releases scroll lock and restores styles & scrollY (215)',
      harnessNode.getAttribute('data-harness-fs') === 'false' &&
      harnessNode.getAttribute('data-harness-fallback') === 'false' &&
      doc.body.style.overflow === 'auto' &&
      doc.body.style.position === '' &&
      doc.documentElement.style.overscrollBehavior === 'contain' &&
      win.scrollY === 215
    );

    // 7g. Hook unmount cleanup while fallback active + repeated cleanup harmlessness
    await React.act(async () => {
      mobileRoot.render(
        React.createElement(React.StrictMode, null, React.createElement(FullscreenHarness, { stream: fsStream.stream, renderStage: true }))
      );
    });
    win.scrollY = 250;
    await React.act(async () => {
      findElements(mobileButtonsContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    const scrollCallsBeforeUnmount = win.scrollToCalls.length;
    await React.act(async () => {
      mobileRoot.unmount();
    });
    // Mutate after unmount & verify no queued async tasks touch styles or scroll
    doc.body.style.overflow = 'clip';
    await React.act(async () => {
      await waitNextFrame();
    });
    check(
      'Unmount cleanup (running mount-tracker + lock cleanups) idempotently restores styles with zero scroll jump and no post-unmount writes',
      doc.body.style.overflow === 'clip' &&
      doc.body.style.position === '' &&
      doc.body.style.top === undefined &&
      doc.documentElement.style.overscrollBehavior === 'contain' &&
      win.scrollToCalls.length === scrollCallsBeforeUnmount
    );
    doc.body.style.overflow = 'auto';

    // 7h. Concurrency guard, post-unmount async settlement, native rejection & fullscreenerror, desktop native
    const nativeTestContainer = doc.createElement('div');
    doc.body.appendChild(nativeTestContainer);
    const nativeRoot = createRoot(nativeTestContainer as any);
    doc.fullscreenEnabled = true;
    doc.fullscreenElement = null;

    let latestToggle: (() => Promise<void>) | null = null;
    await React.act(async () => {
      nativeRoot.render(
        React.createElement(FullscreenHarness, {
          stream: fsStream.stream,
          renderStage: true,
          onToggleReady: (t) => { latestToggle = t; }
        })
      );
    });
    const nativeStageEl = findElements(nativeTestContainer, (el) => el.className.includes('bg-black') && el.className.includes('group'))[0];
    const nativeHarness = findElements(nativeTestContainer, (el) => el.hasAttribute('data-harness-fs'))[0];

    // Two synchronous clicks while native promise is pending must initiate ONLY one native request
    let resolveDeferredReq!: () => void;
    let rejectDeferredReq!: (err: Error) => void;
    let deferredReqCalls = 0;
    (nativeStageEl as any).requestFullscreen = () => {
      deferredReqCalls++;
      return new Promise<void>((res, rej) => {
        resolveDeferredReq = res;
        rejectDeferredReq = rej;
      });
    };
    win.scrollY = 410;
    await React.act(async () => {
      const btn = findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0];
      btn.click();
      btn.click();
      void latestToggle?.();
    });
    check('Two+ synchronous clicks while native requestFullscreen promise is pending initiate only one native request', deferredReqCalls === 1);

    await React.act(async () => {
      rejectDeferredReq(new Error('Permission denied'));
    });
    check(
      'Rejected native request activates fallback preserving pre-click scroll (410)',
      nativeHarness.getAttribute('data-harness-fs') === 'true' &&
      nativeHarness.getAttribute('data-harness-fallback') === 'true'
    );
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    check('Exiting post-rejection fallback restores scrollY (410)', win.scrollY === 410);

    // No-op resolve: promise resolves, but doc.fullscreenElement remains null
    (nativeStageEl as any).requestFullscreen = async () => {};
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    check(
      'Resolved requestFullscreen() without fullscreenElement activates CSS fallback instead of false native state',
      nativeHarness.getAttribute('data-harness-fs') === 'true' &&
      nativeHarness.getAttribute('data-harness-fallback') === 'true'
    );
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });

    // Desktop compliant requestFullscreen sets native (isFallback=false) and exits via exitFullscreen
    (nativeStageEl as any).requestFullscreen = async () => {
      doc.fullscreenElement = nativeStageEl;
      doc.dispatchEvent({ type: 'fullscreenchange', bubbles: false, cancelable: false });
    };
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    check(
      'Desktop compliant requestFullscreen() sets native fullscreen with isFallback=false',
      nativeHarness.getAttribute('data-harness-fs') === 'true' &&
      nativeHarness.getAttribute('data-harness-fallback') === 'false' &&
      doc.fullscreenElement === nativeStageEl
    );

    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    check(
      'Exiting native fullscreen clears fullscreen state via document.exitFullscreen()',
      nativeHarness.getAttribute('data-harness-fs') === 'false' &&
      nativeHarness.getAttribute('data-harness-fallback') === 'false' &&
      doc.fullscreenElement === null &&
      doc.exitFullscreenCalls === 1
    );

    // fullscreenerror during pending request enters CSS fallback cleanly
    (nativeStageEl as any).requestFullscreen = () => new Promise<void>(() => {
      // Trigger fullscreenerror before promise settles
      setTimeout(() => {
        doc.dispatchEvent({ type: 'fullscreenerror', bubbles: false, cancelable: false });
      }, 0);
    });
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
      await waitNextFrame();
    });
    check(
      'fullscreenerror during pending native fullscreen request activates CSS fallback safely',
      nativeHarness.getAttribute('data-harness-fs') === 'true' &&
      nativeHarness.getAttribute('data-harness-fallback') === 'true'
    );
    await React.act(async () => {
      findElements(nativeTestContainer, (el) => el.getAttribute('aria-label') === 'Exit fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });

    // Native request settlement AFTER unmount must cause zero leftover styles, zero scroll jumps, zero state errors
    const unmountTestContainer = doc.createElement('div');
    doc.body.appendChild(unmountTestContainer);
    const unmountRoot = createRoot(unmountTestContainer as any);
    let rejectUnmountedReq!: (e: Error) => void;
    doc.body.style.overflow = 'auto';
    doc.body.style.position = '';
    doc.documentElement.style.overscrollBehavior = 'contain';
    win.scrollY = 275;

    await React.act(async () => {
      unmountRoot.render(React.createElement(FullscreenHarness, { stream: fsStream.stream, renderStage: true }));
    });
    const unmountedStageEl = findElements(unmountTestContainer, (el) => el.className.includes('bg-black') && el.className.includes('group'))[0];
    (unmountedStageEl as any).requestFullscreen = () =>
      new Promise<void>((_res, rej) => {
        rejectUnmountedReq = rej;
      });
    await React.act(async () => {
      findElements(unmountTestContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
    });
    const scrollCallsAtUnmount = win.scrollToCalls.length;
    await React.act(async () => {
      unmountRoot.unmount();
    });
    await React.act(async () => {
      rejectUnmountedReq(new Error('Unmounted late rejection'));
      await waitNextFrame();
    });
    check(
      'Native request settlement after unmount causes no leftover scroll lock styles and no unexpected scroll calls',
      doc.body.style.overflow === 'auto' &&
      doc.body.style.position === '' &&
      doc.body.style.top === undefined &&
      doc.documentElement.style.overscrollBehavior === 'contain' &&
      win.scrollY === 275 &&
      win.scrollToCalls.length === scrollCallsAtUnmount
    );

    // 7i. Post-await unmount cleanup: standard & legacy WebKit exit parity, receiver binding, non-Promise/rejection safety, and non-matching element guard
    const runPostUnmountResolveCase = async (opts: {
      usePrefixedRequest: boolean;
      hasStdExit: boolean;
      hasPrefixedExit: boolean;
      exitMode?: 'resolve' | 'undefined' | 'reject';
      activeElementOnResolve: 'stage' | 'none' | 'other';
    }) => {
      const caseContainer = doc.createElement('div');
      doc.body.appendChild(caseContainer);
      const caseRoot = createRoot(caseContainer as any);
      const otherEl = doc.createElement('div');

      const origConsoleError = console.error;
      const consoleErrors: unknown[][] = [];
      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };

      console.error = (...args: unknown[]) => {
        consoleErrors.push(args);
      };
      process.on('unhandledRejection', onUnhandledRejection);

      let resolvePending!: () => void;
      let renderCount = 0;
      let stdExitCalls = 0;
      let stdReceiverOk = true;
      let webkitExitCalls = 0;
      let webkitReceiverOk = true;

      try {
        doc.body.style.overflow = 'auto';
        doc.body.style.position = '';
        delete doc.body.style.top;
        doc.documentElement.style.overscrollBehavior = 'contain';
        win.scrollX = 0;
        win.scrollY = 275;
        doc.fullscreenElement = null;
        doc.webkitFullscreenElement = null;
        doc.fullscreenEnabled = opts.usePrefixedRequest ? undefined : true;
        doc.webkitFullscreenEnabled = opts.usePrefixedRequest ? true : undefined;

        const handleExit = (isStd: boolean, receiver: unknown) => {
          if (isStd) {
            stdExitCalls++;
            stdReceiverOk = stdReceiverOk && receiver === doc;
          } else {
            webkitExitCalls++;
            webkitReceiverOk = webkitReceiverOk && receiver === doc;
          }
          if (opts.exitMode === 'reject') {
            return Promise.reject(new Error('Exit denied after unmount'));
          }
          doc.fullscreenElement = null;
          doc.webkitFullscreenElement = null;
          if (opts.exitMode === 'undefined') {
            return undefined;
          }
          return Promise.resolve();
        };

        if (opts.hasStdExit) {
          (doc as any).exitFullscreen = function (this: unknown) {
            return handleExit(true, this);
          };
        } else {
          (doc as any).exitFullscreen = undefined;
        }

        if (opts.hasPrefixedExit) {
          (doc as any).webkitExitFullscreen = function (this: unknown) {
            return handleExit(false, this);
          };
        } else {
          (doc as any).webkitExitFullscreen = undefined;
        }

        await React.act(async () => {
          caseRoot.render(
            React.createElement(FullscreenHarness, {
              stream: fsStream.stream,
              renderStage: true,
              onRender: () => { renderCount++; }
            })
          );
        });

        const caseStageEl = findElements(caseContainer, (el) => el.className.includes('bg-black') && el.className.includes('group'))[0];
        if (opts.usePrefixedRequest) {
          delete (caseStageEl as any).requestFullscreen;
          (caseStageEl as any).webkitRequestFullscreen = () =>
            new Promise<void>((res) => {
              resolvePending = res;
            });
        } else {
          delete (caseStageEl as any).webkitRequestFullscreen;
          (caseStageEl as any).requestFullscreen = () =>
            new Promise<void>((res) => {
              resolvePending = res;
            });
        }

        await React.act(async () => {
          findElements(caseContainer, (el) => el.getAttribute('aria-label') === 'Fullscreen' && !el.className.split(/\s+/).includes('hidden'))[0].click();
        });

        const renderCountAtUnmount = renderCount;
        const scrollCallsBeforeCaseUnmount = win.scrollToCalls.length;

        await React.act(async () => {
          caseRoot.unmount();
        });

        if (opts.activeElementOnResolve === 'stage') {
          if (opts.usePrefixedRequest) {
            doc.webkitFullscreenElement = caseStageEl;
          } else {
            doc.fullscreenElement = caseStageEl;
          }
        } else if (opts.activeElementOnResolve === 'other') {
          if (opts.usePrefixedRequest) {
            doc.webkitFullscreenElement = otherEl;
          } else {
            doc.fullscreenElement = otherEl;
          }
        }

        await React.act(async () => {
          resolvePending();
          await waitNextFrame();
        });

        return {
          caseStageEl,
          otherEl,
          stdExitCalls,
          stdReceiverOk,
          webkitExitCalls,
          webkitReceiverOk,
          fullscreenElementAfter: doc.fullscreenElement,
          webkitFullscreenElementAfter: doc.webkitFullscreenElement,
          postUnmountRenders: renderCount - renderCountAtUnmount,
          postUnmountScrollCalls: win.scrollToCalls.length - scrollCallsBeforeCaseUnmount,
          scrollY: win.scrollY,
          stylesPreserved:
            doc.body.style.overflow === 'auto' &&
            doc.body.style.position === '' &&
            doc.body.style.top === undefined &&
            doc.documentElement.style.overscrollBehavior === 'contain',
          unhandledRejectionsCount: unhandledRejections.length,
          consoleErrorsCount: consoleErrors.length
        };
      } finally {
        console.error = origConsoleError;
        process.off('unhandledRejection', onUnhandledRejection);
        delete (doc as any).exitFullscreen;
        delete (doc as any).webkitExitFullscreen;
        doc.fullscreenElement = null;
        doc.webkitFullscreenElement = null;
        doc.fullscreenEnabled = true;
        doc.webkitFullscreenEnabled = undefined;
        caseContainer.parentNode?.removeChild(caseContainer);
      }
    };

    const stdResolveCase = await runPostUnmountResolveCase({
      usePrefixedRequest: false,
      hasStdExit: true,
      hasPrefixedExit: false,
      exitMode: 'resolve',
      activeElementOnResolve: 'stage'
    });
    check(
      'Pending standard requestFullscreen() resolving after unmount exits fullscreen with document receiver and no post-unmount state or scroll updates',
      stdResolveCase.stdExitCalls === 1 &&
      stdResolveCase.stdReceiverOk &&
      stdResolveCase.webkitExitCalls === 0 &&
      stdResolveCase.fullscreenElementAfter === null &&
      stdResolveCase.postUnmountRenders === 0 &&
      stdResolveCase.postUnmountScrollCalls === 0 &&
      stdResolveCase.scrollY === 275 &&
      stdResolveCase.stylesPreserved &&
      stdResolveCase.unhandledRejectionsCount === 0 &&
      stdResolveCase.consoleErrorsCount === 0
    );

    const webkitResolveCase = await runPostUnmountResolveCase({
      usePrefixedRequest: true,
      hasStdExit: false,
      hasPrefixedExit: true,
      exitMode: 'resolve',
      activeElementOnResolve: 'stage'
    });
    check(
      'Pending webkitRequestFullscreen() resolving after unmount invokes webkitExitFullscreen() with document receiver when standard exitFullscreen is absent',
      webkitResolveCase.stdExitCalls === 0 &&
      webkitResolveCase.webkitExitCalls === 1 &&
      webkitResolveCase.webkitReceiverOk &&
      webkitResolveCase.webkitFullscreenElementAfter === null &&
      webkitResolveCase.postUnmountRenders === 0 &&
      webkitResolveCase.postUnmountScrollCalls === 0 &&
      webkitResolveCase.scrollY === 275 &&
      webkitResolveCase.stylesPreserved &&
      webkitResolveCase.unhandledRejectionsCount === 0 &&
      webkitResolveCase.consoleErrorsCount === 0
    );

    const webkitUndefinedCase = await runPostUnmountResolveCase({
      usePrefixedRequest: true,
      hasStdExit: false,
      hasPrefixedExit: true,
      exitMode: 'undefined',
      activeElementOnResolve: 'stage'
    });
    check(
      'Prefixed webkitExitFullscreen() returning undefined during post-unmount cleanup causes no error or scroll/state mutation',
      webkitUndefinedCase.stdExitCalls === 0 &&
      webkitUndefinedCase.webkitExitCalls === 1 &&
      webkitUndefinedCase.webkitReceiverOk &&
      webkitUndefinedCase.webkitFullscreenElementAfter === null &&
      webkitUndefinedCase.postUnmountRenders === 0 &&
      webkitUndefinedCase.postUnmountScrollCalls === 0 &&
      webkitUndefinedCase.scrollY === 275 &&
      webkitUndefinedCase.stylesPreserved &&
      webkitUndefinedCase.unhandledRejectionsCount === 0 &&
      webkitUndefinedCase.consoleErrorsCount === 0
    );

    const stdExitRejectCase = await runPostUnmountResolveCase({
      usePrefixedRequest: false,
      hasStdExit: true,
      hasPrefixedExit: false,
      exitMode: 'reject',
      activeElementOnResolve: 'stage'
    });
    const webkitExitRejectCase = await runPostUnmountResolveCase({
      usePrefixedRequest: true,
      hasStdExit: false,
      hasPrefixedExit: true,
      exitMode: 'reject',
      activeElementOnResolve: 'stage'
    });
    check(
      'Rejected Promise from standard or prefixed exit method during post-unmount cleanup is handled without unhandled rejection',
      stdExitRejectCase.stdExitCalls === 1 &&
      stdExitRejectCase.stdReceiverOk &&
      stdExitRejectCase.unhandledRejectionsCount === 0 &&
      stdExitRejectCase.postUnmountRenders === 0 &&
      stdExitRejectCase.postUnmountScrollCalls === 0 &&
      stdExitRejectCase.stylesPreserved &&
      stdExitRejectCase.consoleErrorsCount === 0 &&
      webkitExitRejectCase.webkitExitCalls === 1 &&
      webkitExitRejectCase.webkitReceiverOk &&
      webkitExitRejectCase.unhandledRejectionsCount === 0 &&
      webkitExitRejectCase.postUnmountRenders === 0 &&
      webkitExitRejectCase.postUnmountScrollCalls === 0 &&
      webkitExitRejectCase.stylesPreserved &&
      webkitExitRejectCase.consoleErrorsCount === 0
    );

    const nonActiveNullStdCase = await runPostUnmountResolveCase({
      usePrefixedRequest: false,
      hasStdExit: true,
      hasPrefixedExit: true,
      exitMode: 'resolve',
      activeElementOnResolve: 'none'
    });
    const nonActiveOtherWebkitCase = await runPostUnmountResolveCase({
      usePrefixedRequest: true,
      hasStdExit: false,
      hasPrefixedExit: true,
      exitMode: 'resolve',
      activeElementOnResolve: 'other'
    });
    check(
      'Neither standard nor prefixed exit is called after unmount when Stage element is not the active fullscreen element',
      nonActiveNullStdCase.stdExitCalls === 0 &&
      nonActiveNullStdCase.webkitExitCalls === 0 &&
      nonActiveNullStdCase.postUnmountRenders === 0 &&
      nonActiveNullStdCase.postUnmountScrollCalls === 0 &&
      nonActiveNullStdCase.stylesPreserved &&
      nonActiveOtherWebkitCase.stdExitCalls === 0 &&
      nonActiveOtherWebkitCase.webkitExitCalls === 0 &&
      nonActiveOtherWebkitCase.webkitFullscreenElementAfter === nonActiveOtherWebkitCase.otherEl &&
      nonActiveOtherWebkitCase.postUnmountRenders === 0 &&
      nonActiveOtherWebkitCase.postUnmountScrollCalls === 0 &&
      nonActiveOtherWebkitCase.stylesPreserved &&
      nonActiveNullStdCase.consoleErrorsCount === 0 &&
      nonActiveOtherWebkitCase.consoleErrorsCount === 0
    );

    await React.act(async () => {
      nativeRoot.unmount();
    });
  } finally {
    Object.assign(globalThis, prev);
  }
}

runBehavioralTests().then(() => {
  console.log(`\n════════════════════════════════════════════════════════════════`);
  console.log(`  SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log(`════════════════════════════════════════════════════════════════\n`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
