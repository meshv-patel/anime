import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Route, Routes } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom/server';
import { QRCodeSVG } from 'qrcode.react';

import {
  buildInviteUrl,
  canUseNativeShare,
  copyTextWithFallback,
  formatRoomCodeDisplay,
  formatRoomExpiry,
  triggerNativeShare
} from '../src/lib/invite';
import { isValidRoomId, parseRoomInput, randomRoomId } from '../src/lib/ids';
import { InviteShareModal, PostCreateInviteBanner } from '../src/components/InviteShareModal';
import { RoomPanel } from '../src/components/Panels';
import { Stage } from '../src/components/Stage';
import RoomPage from '../src/pages/RoomPage';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}\n   -> ${err?.stack || err}`);
  }
}

async function checkAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL  ${name}\n   -> ${err?.stack || err}`);
  }
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// ── Minimal Interactive Mock DOM for React 18 Portals, Clipboard, Fullscreen, Focus & Key Capture ──
class MockNode {
  nodeType: number;
  nodeValue: string | null;
  parentNode: MockNode | null = null;
  childNodes: MockNode[] = [];
  ownerDocument: MockDocument;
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
      for (const grand of [...child.childNodes]) this.insertBefore(grand, ref);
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
    const pathNodes: MockNode[] = [];
    let cur: MockNode | null = this;
    while (cur) {
      pathNodes.push(cur);
      cur = cur.parentNode;
    }
    if (this.ownerDocument && pathNodes[pathNodes.length - 1] !== this.ownerDocument) {
      pathNodes.push(this.ownerDocument);
    }
    evt.target = this;
    let stopped = false;
    evt.stopPropagation = () => { stopped = true; };
    evt.preventDefault = () => { evt.defaultPrevented = true; };

    for (let i = pathNodes.length - 1; i >= 0 && !stopped; i--) {
      evt.currentTarget = pathNodes[i];
      evt.eventPhase = i === 0 ? 2 : 1;
      for (const l of [...(pathNodes[i].listeners.get(evt.type) ?? [])]) {
        if (l.capture) l.fn.call(pathNodes[i], evt);
      }
    }
    for (let i = 0; i < pathNodes.length && !stopped; i++) {
      if (i > 0 && !evt.bubbles) break;
      evt.currentTarget = pathNodes[i];
      evt.eventPhase = i === 0 ? 2 : 3;
      for (const l of [...(pathNodes[i].listeners.get(evt.type) ?? [])]) {
        if (!l.capture) l.fn.call(pathNodes[i], evt);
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
  attrs = new Map<string, string>();
  style: Record<string, any> = {};
  value = '';
  focusCalls = 0;
  selectCalls = 0;
  selectionRange: [number, number] | null = null;
  disabled = false;
  selected = false;

  get options() {
    return findElements(this, (el) => el.tagName === 'OPTION');
  }

  constructor(tagName: string, ownerDocument: MockDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    super(1, ownerDocument);
    this.namespaceURI = namespaceURI;
    this.tagName = namespaceURI === 'http://www.w3.org/2000/svg' ? tagName : tagName.toUpperCase();
  }

  get className() { return this.attrs.get('class') ?? ''; }
  set className(v: string) { this.attrs.set('class', v); }
  get id() { return this.attrs.get('id') ?? ''; }
  set id(v: string) { this.attrs.set('id', v); }

  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
    if (k === 'disabled') this.disabled = true;
    if (k === 'value') this.value = String(v);
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
    if (k === 'disabled') this.disabled = false;
  }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  setAttributeNS(_ns: string, k: string, v: string) { this.attrs.set(k, String(v)); }

  focus() {
    this.focusCalls++;
    if (this.ownerDocument?.body?.contains(this)) {
      this.ownerDocument._activeElement = this;
    }
  }
  blur() {
    if (this.ownerDocument?._activeElement === this) {
      this.ownerDocument._activeElement = null;
    }
  }
  select() { this.selectCalls++; }
  setSelectionRange(start: number, end: number) { this.selectionRange = [start, end]; }
  click() {
    this.dispatchEvent({ type: 'click', bubbles: true, cancelable: true, button: 0 });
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
  execCommandImpl: ((cmd: string) => boolean) | null = null;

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
  createTextNode(t: string) { return new MockNode(3, this, String(t)); }
  createComment(t: string) { return new MockNode(8, this, String(t)); }
  createDocumentFragment() { return new MockNode(11, this); }
  get activeElement() {
    return this._activeElement && this.body.contains(this._activeElement) ? this._activeElement : this.body;
  }
  execCommand(cmd: string): boolean {
    return this.execCommandImpl ? this.execCommandImpl(cmd) : false;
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

async function runTests() {
  console.log('\n=== Phase 1 Invitation System Verification Suite ===\n');

  const VALID_ID = 'abcdefghijklmnopqrst';
  const REALISTIC_ID = randomRoomId();

  // 1. Canonical URL & Room ID / Expiry Utilities
  console.log('1. Canonical URLs, Validation, Code Formatting & Expiry');

  check('isValidRoomId and randomRoomId enforce 20 lowercase base32 characters [a-z2-7]', () => {
    assert.equal(isValidRoomId(VALID_ID), true);
    assert.equal(isValidRoomId(REALISTIC_ID), true);
    assert.equal(isValidRoomId(''), false);
    assert.equal(isValidRoomId('too-short'), false);
    assert.equal(isValidRoomId('ABCDEFGHIJKLMNOPQRST'), false);
    assert.equal(isValidRoomId('abcdefghijklmnopqrs8'), false);
    assert.equal(isValidRoomId('abcdefghijklmnopqrs0'), false);
    assert.equal(parseRoomInput(`https://anime-2se.pages.dev/room/${VALID_ID}`), VALID_ID);
    assert.equal(parseRoomInput(`  ${VALID_ID.toUpperCase()}  `), VALID_ID);
    assert.equal(parseRoomInput('not a valid room link'), null);
  });

  check('buildInviteUrl returns pure canonical URL without query parameters and handles SSR cleanly', () => {
    assert.equal(buildInviteUrl(` ${VALID_ID} `, 'https://anime-2se.pages.dev/'), `https://anime-2se.pages.dev/room/${VALID_ID}`);
    assert.equal(buildInviteUrl(VALID_ID, 'https://localhost:5173'), `https://localhost:5173/room/${VALID_ID}`);
    // In Node without window, defaults gracefully to path-only without throwing
    assert.equal(buildInviteUrl(VALID_ID), `/room/${VALID_ID}`);
    assert.ok(!buildInviteUrl(VALID_ID, 'https://anime.example').includes('?'));
  });

  check('formatRoomCodeDisplay groups code cleanly for display while preserving underlying raw ID', () => {
    const formatted = formatRoomCodeDisplay(VALID_ID);
    assert.equal(formatted, 'abcd · efgh · ijkl · mnop · qrst');
    assert.equal(formatted.replace(/[^a-z2-7]/g, ''), VALID_ID);
  });

  check('formatRoomExpiry returns accurate estimates only for valid finite timestamps', () => {
    const baseNow = 1_700_000_000_000;
    assert.equal(formatRoomExpiry(undefined, baseNow), null);
    assert.equal(formatRoomExpiry(null, baseNow), null);
    assert.equal(formatRoomExpiry(Number.NaN, baseNow), null);
    assert.equal(formatRoomExpiry(0, baseNow), null);
    assert.deepEqual(formatRoomExpiry(baseNow - 1000, baseNow), {
      hoursLeft: 0,
      minutesLeft: 0,
      label: 'Expires soon',
      expired: true
    });
    assert.equal(formatRoomExpiry(baseNow + 25 * 60_000, baseNow)?.label, 'Expires in about 25m');
    assert.equal(formatRoomExpiry(baseNow + 24 * 3_600_000, baseNow)?.label, 'Expires in about 24h');
  });

  // 2. Clipboard Copy, Legacy Fallback, Blocked Fallback & Native Web Share
  console.log('\n2. Clipboard Utilities, Legacy Fallback & Native Web Share');

  const setGlobalMock = (patch: Record<string, any>) => {
    const prevDescs: Record<string, PropertyDescriptor | undefined> = {};
    for (const [k, v] of Object.entries(patch)) {
      prevDescs[k] = Object.getOwnPropertyDescriptor(globalThis, k);
      Object.defineProperty(globalThis, k, {
        value: v,
        configurable: true,
        writable: true,
        enumerable: true
      });
    }
    return () => {
      for (const [k, desc] of Object.entries(prevDescs)) {
        if (desc) {
          Object.defineProperty(globalThis, k, desc);
        } else {
          delete (globalThis as any)[k];
        }
      }
    };
  };

  await checkAsync('copyTextWithFallback uses Clipboard API cleanly when secure context & writeText succeed', async () => {
    const written: string[] = [];
    const restore = setGlobalMock({
      window: { isSecureContext: true },
      navigator: { clipboard: { writeText: async (txt: string) => { written.push(txt); } } }
    });
    try {
      const res = await copyTextWithFallback(`https://anime.test/room/${VALID_ID}`);
      assert.equal(res, 'clipboard');
      assert.deepEqual(written, [`https://anime.test/room/${VALID_ID}`]);
    } finally {
      restore();
    }
  });

  await checkAsync('copyTextWithFallback falls back to textarea execCommand when clipboard.writeText rejects', async () => {
    const doc = new MockDocument();
    let copiedText = '';
    doc.execCommandImpl = (cmd) => {
      if (cmd === 'copy') {
        const ta = findElements(doc.body, (e) => e.tagName === 'TEXTAREA')[0];
        copiedText = ta?.value ?? '';
        return true;
      }
      return false;
    };
    const restore = setGlobalMock({
      window: { isSecureContext: true },
      document: doc,
      navigator: { clipboard: { writeText: async () => { throw new DOMException('Denied', 'NotAllowedError'); } } }
    });
    try {
      const targetUrl = `https://anime.test/room/${VALID_ID}`;
      const res = await copyTextWithFallback(targetUrl);
      assert.equal(res, 'fallback');
      assert.equal(copiedText, targetUrl);
      // Verify temporary textarea is removed from DOM
      assert.equal(findElements(doc.body, (e) => e.tagName === 'TEXTAREA').length, 0);
    } finally {
      restore();
    }
  });

  await checkAsync('copyTextWithFallback uses legacy fallback directly on insecure HTTP and returns blocked when both fail', async () => {
    const doc = new MockDocument();
    doc.execCommandImpl = () => false;
    const restore = setGlobalMock({
      window: { isSecureContext: false },
      document: doc,
      navigator: { clipboard: { writeText: async () => { throw new Error('Should not run on insecure context'); } } }
    });
    try {
      const blockedRes = await copyTextWithFallback(`http://192.168.1.50:5173/room/${VALID_ID}`);
      assert.equal(blockedRes, 'blocked');
    } finally {
      restore();
    }
  });

  await checkAsync('triggerNativeShare handles supported, AbortError cancellation, error failure, and unsupported cases', async () => {
    const url = `https://anime.test/room/${VALID_ID}`;
    const restore1 = setGlobalMock({ navigator: {} });
    try {
      assert.equal(canUseNativeShare(url), false);
      assert.equal(await triggerNativeShare({ url }), 'unsupported');
    } finally {
      restore1();
    }

    const restore2 = setGlobalMock({ navigator: { share: async () => {}, canShare: () => false } });
    try {
      assert.equal(canUseNativeShare(url), false);
      assert.equal(await triggerNativeShare({ url }), 'unsupported');
    } finally {
      restore2();
    }

    let sharedPayload: any = null;
    const restore3 = setGlobalMock({
      navigator: {
        canShare: () => true,
        share: async (data: ShareData) => { sharedPayload = data; }
      }
    });
    try {
      assert.equal(canUseNativeShare(url, 'Join'), true);
      assert.equal(await triggerNativeShare({ url, title: 'Join', text: 'Watch anime' }), 'shared');
      assert.deepEqual(sharedPayload, { url, title: 'Join', text: 'Watch anime' });
    } finally {
      restore3();
    }

    const restore4 = setGlobalMock({
      navigator: {
        share: async () => {
          const err = new Error('User cancelled');
          err.name = 'AbortError';
          throw err;
        }
      }
    });
    try {
      assert.equal(await triggerNativeShare({ url }), 'aborted');
    } finally {
      restore4();
    }

    const restore5 = setGlobalMock({
      navigator: {
        share: async () => {
          const err = new Error('Share permission error');
          err.name = 'NotAllowedError';
          throw err;
        }
      }
    });
    try {
      assert.equal(await triggerNativeShare({ url }), 'failed');
    } finally {
      restore5();
    }
  });

  // 3. SSR Safety & Local QR SVG Generation
  console.log('\n3. QR SVG Generation & SSR Safety');

  check('QRCodeSVG renders crisp local SVG with warm ivory bg and dark ink fg encoding canonical invite URL', () => {
    const inviteUrl = `https://anime-2se.pages.dev/room/${VALID_ID}`;
    const qrHtml = renderToStaticMarkup(
      React.createElement(QRCodeSVG, {
        value: inviteUrl,
        size: 164,
        level: 'M',
        marginSize: 3,
        bgColor: '#f7ecdf',
        fgColor: '#140e1b',
        title: `QR code to join room ${VALID_ID}`
      })
    );
    assert.ok(qrHtml.includes('<svg'));
    assert.ok(qrHtml.includes(`QR code to join room ${VALID_ID}`));
    assert.ok(qrHtml.includes('#f7ecdf') && qrHtml.includes('#140e1b'));
    assert.ok(!qrHtml.includes('http://api.') && !qrHtml.includes('https://api.'));
  });

  check('InviteShareModal, PostCreateInviteBanner, RoomPanel, Stage, and RoomPage SSR cleanly without browser globals', () => {
    const inviteUrl = `/room/${VALID_ID}`;
    const closedModal = renderToStaticMarkup(
      React.createElement(InviteShareModal, { open: false, roomId: VALID_ID, onClose: () => {} })
    );
    assert.equal(closedModal, '');

    const openModal = renderToStaticMarkup(
      React.createElement(InviteShareModal, {
        open: true,
        roomId: VALID_ID,
        inviteUrl: `https://anime-2se.pages.dev/room/${VALID_ID}`,
        expiresAt: Date.now() + 12 * 3_600_000,
        maxParticipants: 6,
        demo: true,
        onClose: () => {}
      })
    );
    assert.ok(openModal.includes('Invite Friends to Watch'));
    assert.ok(openModal.includes('<svg'));
    assert.ok(openModal.includes('Local Demo Mode (same browser only)'));
    assert.ok(openModal.includes('Private room · up to 6 people'));

    const bannerHtml = renderToStaticMarkup(
      React.createElement(PostCreateInviteBanner, {
        roomId: VALID_ID,
        inviteUrl,
        demo: false,
        onShowQr: () => {},
        onDismiss: () => {}
      })
    );
    assert.ok(bannerHtml.includes('Your private watch room is ready'));
    assert.ok(bannerHtml.includes('Show QR'));

    const panelHtml = renderToStaticMarkup(
      React.createElement(RoomPanel, {
        inviteUrl: `https://anime-2se.pages.dev/room/${VALID_ID}`,
        roomId: VALID_ID,
        peers: [],
        myClientId: 'c1',
        hostId: 'u1',
        isHost: true,
        hostOnly: false,
        prefs: { toasts: true, toastMs: 5000, sound: false },
        expiresAt: Date.now() + 8 * 3_600_000,
        maxParticipants: 6,
        demo: false,
        onHostOnly: () => {},
        onTransfer: () => {},
        onPrefs: () => {},
        onCountdown: () => {},
        canCountdown: false,
        onOpenInvite: () => {},
        onLeave: () => {}
      })
    );
    assert.ok(panelHtml.includes('Invite &amp; Room Link'));
    assert.ok(panelHtml.includes('Copy Code'));
    assert.ok(panelHtml.includes('Show QR Code'));

    // Also SSR full RoomPage with valid profile under StaticRouter
    const prevLs = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => (k === 'at_profile' ? JSON.stringify({ nickname: 'Yuki', avatar: '🌸|#f4a6c0' }) : null),
      setItem: () => {},
      removeItem: () => {}
    };
    try {
      const rpHtml = renderToStaticMarkup(
        React.createElement(
          StaticRouter,
          { location: { pathname: `/room/${VALID_ID}`, state: { justCreated: true } } as any },
          React.createElement(Routes, null, React.createElement(Route, { path: '/room/:roomId', element: React.createElement(RoomPage) }))
        )
      );
      assert.ok(rpHtml.includes('Joining watch room'));
    } finally {
      (globalThis as any).localStorage = prevLs;
    }
  });

  // 4. Mounted Behavioral Tests: Modal Actions, Blocked Fallback, AbortError Share, Fullscreen Portals & Escape
  console.log('\n4. Mounted React Behavior: Native/Fallback Fullscreen, Portals, QR Zoom, Copy/Share Fallbacks');

  await checkAsync('InviteShareModal handles copy success, blocked fallback selection, native share cancel/fail, QR zoom, and demo flag', async () => {
    const doc = new MockDocument();
    const fsStageEl = doc.createElement('div');
    doc.body.appendChild(fsStageEl);
    const appRoot = doc.createElement('div');
    doc.body.appendChild(appRoot);

    const windowListeners = new Map<string, Array<{ fn: (e: any) => void; capture: boolean }>>();
    const win: any = {
      document: doc,
      isSecureContext: true,
      HTMLIFrameElement: MockIFrameElement,
      location: { origin: 'https://anime-2se.pages.dev' },
      addEventListener: (t: string, fn: any, opts?: any) => {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        windowListeners.set(t, [...(windowListeners.get(t) ?? []), { fn, capture: cap }]);
      },
      removeEventListener: (t: string, fn: any, opts?: any) => {
        const cap = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
        windowListeners.set(t, (windowListeners.get(t) ?? []).filter((l) => !(l.fn === fn && l.capture === cap)));
      }
    };
    doc.defaultView = win;

    let copyShouldBlock = false;
    const copiedTexts: string[] = [];
    let shareOutcome: 'resolve' | 'abort' | 'error' = 'resolve';
    let shareCalls = 0;
    const lsStore: Record<string, string> = {};

    const navMock: any = {
      clipboard: {
        writeText: async (text: string) => {
          if (copyShouldBlock) throw new DOMException('Blocked', 'NotAllowedError');
          copiedTexts.push(text);
        }
      },
      canShare: () => true,
      share: async () => {
        shareCalls++;
        if (shareOutcome === 'abort') {
          const e = new Error('Cancelled');
          e.name = 'AbortError';
          throw e;
        }
        if (shareOutcome === 'error') {
          const e = new Error('Share rejected');
          e.name = 'NotAllowedError';
          throw e;
        }
      }
    };

    const restoreMounted = setGlobalMock({
      window: win,
      document: doc,
      navigator: navMock,
      localStorage: {
        getItem: (k: string) => lsStore[k] ?? null,
        setItem: (k: string, v: string) => { lsStore[k] = v; },
        removeItem: (k: string) => { delete lsStore[k]; }
      },
      HTMLElement: MockElement,
      HTMLIFrameElement: MockIFrameElement,
      SVGElement: MockElement,
      Element: MockElement,
      Node: MockNode,
      Document: MockDocument,
      IS_REACT_ACT_ENVIRONMENT: true
    });

    try {
      const root = createRoot(appRoot as any);
      let closeCount = 0;

      // Case A: Native fullscreen active (document.fullscreenElement = fsStageEl) -> modal MUST portal inside fsStageEl!
      doc.fullscreenElement = fsStageEl;
      await React.act(async () => {
        root.render(
          React.createElement(InviteShareModal, {
            open: true,
            roomId: VALID_ID,
            demo: false,
            isFullscreen: true,
            suppressBackdropBlur: true,
            onClose: () => { closeCount++; }
          })
        );
      });

      const inStageModals = findElements(fsStageEl, (el) => el.getAttribute('data-invite-modal') === 'true');
      assert.equal(inStageModals.length, 1, 'Modal must portal directly inside document.fullscreenElement so it is visible in Top Layer');
      assert.equal(findElements(fsStageEl, (el) => el.className.includes('backdrop-blur')).length, 0, 'Suppresses backdrop-blur when host screen share blur suppression is enabled');
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-demo-warning') === 'true').length, 0);

      // Copy Link succeeds -> feedback link-copied & formatted room code lacks select-all
      const modalCodeDisplay = findElements(fsStageEl, (el) => el.getAttribute('data-invite-room-code') === 'true')[0];
      assert.ok(modalCodeDisplay);
      assert.equal(modalCodeDisplay.textContent, 'abcd · efgh · ijkl · mnop · qrst');
      assert.ok(!modalCodeDisplay.className.split(/\s+/).includes('select-all'), 'Formatted modal room code must not include select-all');

      const copyLinkBtn = findElements(fsStageEl, (el) => el.getAttribute('data-invite-action') === 'copy-link')[0];
      assert.ok(copyLinkBtn);
      await React.act(async () => { copyLinkBtn.click(); });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'link-copied').length, 1);
      assert.equal(copiedTexts[copiedTexts.length - 1], `https://anime-2se.pages.dev/room/${VALID_ID}`);

      // Copy Room Code succeeds -> copies raw contiguous 20-char room ID and shows code-copied
      const copyCodeBtn = findElements(fsStageEl, (el) => el.getAttribute('data-invite-action') === 'copy-code')[0];
      assert.ok(copyCodeBtn);
      await React.act(async () => { copyCodeBtn.click(); });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'code-copied').length, 1);
      assert.equal(copiedTexts[copiedTexts.length - 1], VALID_ID);

      // Clipboard blocked -> switches to link-blocked alert and selects readonly URL input
      copyShouldBlock = true;
      await React.act(async () => { copyLinkBtn.click(); });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'link-blocked').length, 1);
      const urlInput = findElements(fsStageEl, (el) => el.id === 'invite-modal-url')[0];
      assert.ok(urlInput && urlInput.selectCalls >= 1);

      // Clipboard blocked on Copy Code -> mounts fallback code input AND selects/focuses it post-mount
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('aria-label') === 'Room ID code').length, 0);
      await React.act(async () => { copyCodeBtn.click(); });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'code-blocked').length, 1);
      const codeInput = findElements(fsStageEl, (el) => el.getAttribute('aria-label') === 'Room ID code')[0];
      assert.ok(codeInput && codeInput.value === VALID_ID);
      assert.ok(codeInput.selectCalls >= 1, 'Modal fallback code input must be selected after mounting');
      assert.deepEqual(codeInput.selectionRange, [0, VALID_ID.length]);
      assert.equal(doc.activeElement, codeInput, 'Modal fallback code input must receive focus after mounting');

      // Moving focus away and toggling unrelated modal state must NOT steal focus back to codeInput
      const qrZoomBtnCheck = findElements(fsStageEl, (el) => el.getAttribute('data-invite-action') === 'toggle-qr-zoom')[0];
      const priorCodeSelectCalls = codeInput.selectCalls;
      qrZoomBtnCheck.focus();
      await React.act(async () => { qrZoomBtnCheck.click(); });
      assert.equal(codeInput.selectCalls, priorCodeSelectCalls, 'Unrelated state update must not re-select modal code input');
      assert.notEqual(doc.activeElement, codeInput);
      // Reset zoom back for SVG size toggle test below
      await React.act(async () => { qrZoomBtnCheck.click(); });

      // Native share AbortError -> no error feedback shown!
      const shareBtn = findElements(fsStageEl, (el) => el.getAttribute('data-invite-action') === 'native-share')[0];
      assert.ok(shareBtn);
      shareOutcome = 'abort';
      await React.act(async () => { shareBtn.click(); });
      assert.equal(shareCalls, 1);
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'share-failed').length, 0);

      // Native share failure -> calm share-failed feedback shown
      shareOutcome = 'error';
      await React.act(async () => { shareBtn.click(); });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-feedback') === 'share-failed').length, 1);

      // QR enlarge toggle swaps size 164 -> 236
      const qrZoomBtn = findElements(fsStageEl, (el) => el.getAttribute('data-invite-action') === 'toggle-qr-zoom')[0];
      const svgBefore = findElements(fsStageEl, (el) => el.tagName.toLowerCase() === 'svg' && el.getAttribute('height') === '164');
      assert.equal(svgBefore.length, 1);
      await React.act(async () => { qrZoomBtn.click(); });
      const svgAfter = findElements(fsStageEl, (el) => el.tagName.toLowerCase() === 'svg' && el.getAttribute('height') === '236');
      assert.equal(svgAfter.length, 1);

      // Case B: iOS CSS fallback fullscreen (document.fullscreenElement = null, isFullscreen = true) -> portals onto document.body at z-[70]
      doc.fullscreenElement = null;
      await React.act(async () => {
        root.render(
          React.createElement(InviteShareModal, {
            open: true,
            roomId: VALID_ID,
            demo: true,
            isFullscreen: true,
            onClose: () => { closeCount++; }
          })
        );
      });
      assert.equal(findElements(fsStageEl, (el) => el.getAttribute('data-invite-modal') === 'true').length, 0);
      assert.equal(findElements(doc.body, (el) => el.getAttribute('data-invite-modal') === 'true').length, 1);
      assert.equal(findElements(doc.body, (el) => el.getAttribute('data-invite-demo-warning') === 'true').length, 1);

      // Capture-phase Escape calls onClose AND stops propagation before fallback fullscreen listener
      let propagated = false;
      const escapeEvt: any = {
        key: 'Escape',
        preventDefault: () => {},
        stopPropagation: () => { propagated = false; }
      };
      propagated = true;
      await React.act(async () => {
        for (const l of windowListeners.get('keydown') ?? []) {
          if (l.capture) l.fn(escapeEvt);
        }
      });
      assert.equal(closeCount, 1);
      assert.equal(propagated, false, 'Escape key handler must stop propagation so CSS fallback fullscreen behind modal remains active');

      await React.act(async () => { root.unmount(); });

      // Case C: Mounted PostCreateInviteBanner Copy, Share, Show QR, Dismiss & blocked rescue
      let bannerQrCalls = 0;
      let bannerDismissCalls = 0;
      let bannerBlockedCalls = 0;
      copyShouldBlock = false;
      shareOutcome = 'resolve';
      const bannerRoot = createRoot(appRoot as any);
      await React.act(async () => {
        bannerRoot.render(
          React.createElement(PostCreateInviteBanner, {
            roomId: VALID_ID,
            demo: false,
            onShowQr: () => { bannerQrCalls++; },
            onCopyBlocked: () => { bannerBlockedCalls++; },
            onDismiss: () => { bannerDismissCalls++; }
          })
        );
      });
      const bCopy = findElements(appRoot, (el) => el.getAttribute('data-post-create-action') === 'copy')[0];
      const bShare = findElements(appRoot, (el) => el.getAttribute('data-post-create-action') === 'share')[0];
      const bQr = findElements(appRoot, (el) => el.getAttribute('data-post-create-action') === 'qr')[0];
      const bDismiss = findElements(appRoot, (el) => el.getAttribute('data-post-create-action') === 'dismiss')[0];
      assert.ok(bCopy && bShare && bQr && bDismiss);

      await React.act(async () => { bCopy.click(); });
      assert.ok(bCopy.textContent.includes('Link Copied!'));
      copyShouldBlock = true;
      await React.act(async () => { bCopy.click(); });
      assert.equal(bannerBlockedCalls, 1);
      await React.act(async () => { bShare.click(); });
      assert.ok(bShare.textContent.includes('Shared!'));
      bQr.click();
      bDismiss.click();
      assert.equal(bannerQrCalls, 1);
      assert.equal(bannerDismissCalls, 1);

      await React.act(async () => { bannerRoot.unmount(); });

      // Case D: Mounted RoomPanel formatted room code (no select-all), raw Copy Code, and post-mount blocked fallback selection
      copyShouldBlock = false;
      copiedTexts.length = 0;
      const panelRoot = createRoot(appRoot as any);
      const makePanelEl = (peersOverride: any[] = []) =>
        React.createElement(RoomPanel, {
          inviteUrl: `https://anime-2se.pages.dev/room/${VALID_ID}`,
          roomId: VALID_ID,
          peers: peersOverride,
          myClientId: 'c1',
          hostId: 'u1',
          isHost: true,
          hostOnly: false,
          prefs: { toasts: true, toastMs: 5000, sound: false },
          expiresAt: Date.now() + 8 * 3_600_000,
          maxParticipants: 6,
          demo: false,
          onHostOnly: () => {},
          onTransfer: () => {},
          onPrefs: () => {},
          onCountdown: () => {},
          canCountdown: false,
          onOpenInvite: () => {},
          onLeave: () => {}
        });

      await React.act(async () => {
        panelRoot.render(makePanelEl());
      });

      const panelCodeDisplay = findElements(appRoot, (el) => el.getAttribute('data-roompanel-room-code') === 'true')[0];
      assert.ok(panelCodeDisplay);
      assert.equal(panelCodeDisplay.textContent, 'abcd · efgh · ijkl · mnop · qrst');
      assert.ok(!panelCodeDisplay.className.split(/\s+/).includes('select-all'), 'Formatted RoomPanel room code must not include select-all');

      const rpCopyCodeBtn = findElements(appRoot, (el) => el.getAttribute('data-roompanel-action') === 'copy-code')[0];
      const rpCopyLinkBtn = findElements(appRoot, (el) => el.getAttribute('data-roompanel-action') === 'copy-link')[0];
      assert.ok(rpCopyCodeBtn && rpCopyLinkBtn);

      await React.act(async () => { rpCopyCodeBtn.click(); });
      assert.equal(copiedTexts[copiedTexts.length - 1], VALID_ID, 'RoomPanel Copy Code must copy raw 20-char room ID');

      // Block clipboard -> RoomPanel mounts Room ID code input and selects + focuses it post-mount
      copyShouldBlock = true;
      assert.equal(findElements(appRoot, (el) => el.getAttribute('aria-label') === 'Room ID code').length, 0);
      await React.act(async () => { rpCopyCodeBtn.click(); });
      const rpCodeInput = findElements(appRoot, (el) => el.getAttribute('aria-label') === 'Room ID code')[0];
      assert.ok(rpCodeInput && rpCodeInput.value === VALID_ID);
      assert.ok(rpCodeInput.selectCalls >= 1, 'RoomPanel fallback code input must be selected after mounting');
      assert.deepEqual(rpCodeInput.selectionRange, [0, VALID_ID.length]);
      assert.equal(doc.activeElement, rpCodeInput, 'RoomPanel fallback code input must receive focus after mounting');

      // Unrelated RoomPanel re-render must not steal focus back once already selected
      const rpOpenQrBtn = findElements(appRoot, (el) => el.getAttribute('data-roompanel-action') === 'open-qr')[0];
      rpOpenQrBtn.focus();
      const rpSelectCountBeforeRerender = rpCodeInput.selectCalls;
      await React.act(async () => {
        panelRoot.render(makePanelEl([{ clientId: 'c1', userId: 'u1', nickname: 'Yuki', avatar: '🌸|#f4a6c0', joinedAt: 1 }]));
      });
      assert.equal(rpCodeInput.selectCalls, rpSelectCountBeforeRerender, 'Unrelated re-render must not re-select RoomPanel fallback code input');
      assert.equal(doc.activeElement, rpOpenQrBtn);

      // Re-clicking blocked Copy Code while input is already mounted re-selects cleanly
      await React.act(async () => { rpCopyCodeBtn.click(); });
      assert.ok(rpCodeInput.selectCalls > rpSelectCountBeforeRerender);

      // Blocked Copy Link in RoomPanel also selects invitation URL input
      await React.act(async () => { rpCopyLinkBtn.click(); });
      const rpLinkInput = findElements(appRoot, (el) => el.getAttribute('aria-label') === 'Invitation link')[0];
      assert.ok(rpLinkInput && rpLinkInput.selectCalls >= 1);

      await React.act(async () => { panelRoot.unmount(); });
    } finally {
      restoreMounted();
    }
  });

  // 5. Stage Fullscreen Invite Trigger & Structural Integration Audits
  console.log('\n5. Stage Fullscreen Trigger, Post-Create Wiring & Regression Protection');

  check('Stage renders Invite button in fullscreen top-right controls while preserving Host backdrop-blur suppression', () => {
    const hostFsStage = renderToStaticMarkup(
      React.createElement(Stage, {
        stageRef: { current: null },
        sync: null,
        source: null,
        localFile: null,
        canControl: true,
        syncStatus: 'idle',
        isFs: true,
        fsSupported: true,
        onFs: () => {},
        viewMode: 'screen',
        onViewMode: () => {},
        screenStream: { getAudioTracks: () => [], getVideoTracks: () => [] } as any,
        screenOwner: 'me',
        sharerName: 'Host',
        isHost: true,
        hostName: 'Host',
        screenStatus: 'sharing',
        hasScreenAudio: false,
        screenAudioWarning: null,
        onStartScreen: () => {},
        onStopScreen: () => {},
        floats: [],
        fx: [],
        toasts: [],
        unread: 0,
        countdown: null,
        theater: false,
        onPickLocal: () => {},
        onInvite: () => {},
        peerCount: 1
      })
    );
    assert.ok(hostFsStage.includes('data-stage-invite-btn="true"'));
    assert.ok(hostFsStage.includes('Exit fullscreen'));
    assert.ok(!hostFsStage.includes('backdrop-blur-md'), 'Host Stage in fullscreen must keep backdrop-blur-md suppressed');
  });

  check('Lobby passes justCreated navigation state and keeps clean canonical /room/:id path', () => {
    const lobbySrc = readRepoFile('src/pages/Lobby.tsx');
    assert.ok(lobbySrc.includes("nav(`/room/${r.id}`, { state: { justCreated: true } })"));
    assert.ok(!lobbySrc.includes('?created=1'));
  });

  check('RoomPage integrates Invite Friends CTA, post-create clear-on-mount, auto-dismiss on peer join, and RemoteAudioReceivers safety', () => {
    const roomPageSrc = readRepoFile('src/pages/RoomPage.tsx');
    assert.ok(roomPageSrc.includes('data-header-invite-btn="true"') && roomPageSrc.includes('Invite Friends'));
    assert.ok(roomPageSrc.includes('justCreated') && roomPageSrc.includes('replace: true, state: null'));
    assert.ok(roomPageSrc.includes('peers.length > 1') && roomPageSrc.includes('setShowWelcomeInvite(false)'));
    assert.ok(roomPageSrc.includes('<InviteShareModal'));
    assert.ok(roomPageSrc.includes('<PostCreateInviteBanner'));
    assert.ok(roomPageSrc.includes('buildInviteUrl(roomId)'));
    assert.ok(!roomPageSrc.includes('api.qrserver.com') && !roomPageSrc.includes('chart.googleapis.com'));
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
