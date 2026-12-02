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
  'Stage applies fixed inset-0 z-50 h-[100dvh] w-screen max-w-[100vw] rounded-none when p.isFs is true',
  stageFile.includes("p.isFs") && stageFile.includes("'fixed inset-0 z-50 h-[100dvh] w-screen max-w-[100vw] rounded-none'")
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
  'useFullscreen locks body and documentElement scroll during fallback fullscreen',
  fsFile.includes("document.body.style.overflow = 'hidden'") &&
  fsFile.includes("document.documentElement.style.overflow = 'hidden'")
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
  fsFile.includes('setFallbackFs(true)')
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
  'ControlBar renders desktop/bottom fullscreen control via p.fsSupported',
  cbFile.includes('p.fsSupported &&') && cbFile.includes('p.onFs')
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
  'RoomPage suppresses surrounding UI (header, aside, panels) when fullscreen is active',
  roomPage.includes('!isFs && (') && roomPage.includes("isFs ? 'p-0 m-0 max-w-none'")
);

// 6. Real Mounted React Behavioral Tests for Host Self-Preview & Guest Flows
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Stage } from '../src/components/Stage';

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
    return child;
  }

  removeChild(child: MockNode): MockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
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
    if (evt.bubbles && !stopped) {
      for (let i = 0; i < path.length && !stopped; i++) {
        evt.currentTarget = path[i];
        evt.eventPhase = i === 0 ? 2 : 3;
        for (const l of [...(path[i].listeners.get(evt.type) ?? [])]) {
          if (!l.capture) l.fn.call(path[i], evt);
        }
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

  constructor() {
    super(9, null as any);
    this.ownerDocument = this;
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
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
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: any) => clearTimeout(id),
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
