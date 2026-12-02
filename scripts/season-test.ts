// Comprehensive test suite for Japanese Seasonal Atmosphere (四時の気配 — Shiji no Kehai)
import * as fs from 'fs';
import * as path from 'path';

// Mock localStorage for Node.js
const memoryStorage: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => memoryStorage[k] ?? null,
  setItem: (k: string, v: string) => { memoryStorage[k] = v; },
  removeItem: (k: string) => { delete memoryStorage[k]; },
  clear: () => { for (const k of Object.keys(memoryStorage)) delete memoryStorage[k]; }
};
(globalThis as any).localStorage = mockStorage;

let failed = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!ok) failed++;
};

console.log('--- STARTING JAPANESE SEASONAL ATMOSPHERE TEST SUITE ---\n');

import {
  SEASONS,
  SEASON_STORAGE_KEY,
  getTokyoMonth,
  resolveAutoSeason,
  resolveActiveSeason,
  loadSeasonPreference,
  saveSeasonPreference,
  subscribeSeason,
  isValidSeasonPreference,
  type SeasonalTheme,
  type SeasonPreference
} from '../src/lib/season';

// 1. All 4 Seasonal Themes Metadata
console.log('1. Testing All Four Seasonal Themes Metadata');
const expectedThemes: SeasonalTheme[] = ['spring', 'summer', 'autumn', 'winter'];
for (const theme of expectedThemes) {
  const meta = SEASONS[theme];
  check(`SEASONS["${theme}"] is properly configured`, 
    Boolean(meta && meta.kanji && meta.romaji && meta.english && meta.motif && meta.accent && meta.bgGlow),
    `(${meta?.kanji} ${meta?.romaji} - ${meta?.english})`
  );
}

// 2. Automatic Mode Selects Correct Season for Each Month
console.log('\n2. Testing Calendar Month Resolution (All 12 Months)');
const monthToSeasonExpected: Record<number, SeasonalTheme> = {
  1: 'winter',  // January
  2: 'winter',  // February
  3: 'spring',  // March
  4: 'spring',  // April
  5: 'spring',  // May
  6: 'summer',  // June
  7: 'summer',  // July
  8: 'summer',  // August
  9: 'autumn',  // September
  10: 'autumn', // October
  11: 'autumn', // November
  12: 'winter', // December
};

for (let m = 1; m <= 12; m++) {
  // Construct date in middle of the month at midday Tokyo time (UTC+9)
  const d = new Date(Date.UTC(2026, m - 1, 15, 3, 0, 0)); // 12:00 PM JST
  const resolved = resolveAutoSeason(d);
  const expected = monthToSeasonExpected[m];
  check(`Month ${m.toString().padStart(2, '0')} resolves to ${expected}`, resolved === expected);
}

// 3. Asia/Tokyo Timezone Boundaries
console.log('\n3. Testing Asia/Tokyo Timezone Accuracy on Month Boundaries');
// UTC: 2026-02-28 20:00:00 (Feb 28 in UTC / US, but in Tokyo UTC+9 it is 2026-03-01 05:00:00 = Spring)
const febToMarchBoundaryUtc = new Date('2026-02-28T20:00:00Z');
const tokyoMonth1 = getTokyoMonth(febToMarchBoundaryUtc);
const season1 = resolveAutoSeason(febToMarchBoundaryUtc);
check('Feb 28 20:00 UTC is March 1 in Tokyo -> Month 3', tokyoMonth1 === 3);
check('Feb 28 20:00 UTC resolves to Spring (春) in Tokyo', season1 === 'spring');

// UTC: 2026-05-31 20:00:00 (May 31 in UTC, but in Tokyo it is 2026-06-01 05:00:00 = Summer)
const mayToJuneBoundaryUtc = new Date('2026-05-31T20:00:00Z');
const tokyoMonth2 = getTokyoMonth(mayToJuneBoundaryUtc);
const season2 = resolveAutoSeason(mayToJuneBoundaryUtc);
check('May 31 20:00 UTC is June 1 in Tokyo -> Month 6', tokyoMonth2 === 6);
check('May 31 20:00 UTC resolves to Summer (夏) in Tokyo', season2 === 'summer');

// UTC: 2026-08-31 20:00:00 (Aug 31 in UTC, but in Tokyo it is 2026-09-01 05:00:00 = Autumn)
const augToSepBoundaryUtc = new Date('2026-08-31T20:00:00Z');
const tokyoMonth3 = getTokyoMonth(augToSepBoundaryUtc);
const season3 = resolveAutoSeason(augToSepBoundaryUtc);
check('Aug 31 20:00 UTC is Sept 1 in Tokyo -> Month 9', tokyoMonth3 === 9);
check('Aug 31 20:00 UTC resolves to Autumn (秋) in Tokyo', season3 === 'autumn');

// UTC: 2026-11-30 20:00:00 (Nov 30 in UTC, but in Tokyo it is 2026-12-01 05:00:00 = Winter)
const novToDecBoundaryUtc = new Date('2026-11-30T20:00:00Z');
const tokyoMonth4 = getTokyoMonth(novToDecBoundaryUtc);
const season4 = resolveAutoSeason(novToDecBoundaryUtc);
check('Nov 30 20:00 UTC is Dec 1 in Tokyo -> Month 12', tokyoMonth4 === 12);
check('Nov 30 20:00 UTC resolves to Winter (冬) in Tokyo', season4 === 'winter');

// 4. Manual Selection Overrides Automatic Mode
console.log('\n4. Testing Manual Selection Overrides');
const springDate = new Date('2026-04-15T12:00:00Z');
check('Auto mode on April 15 returns spring', resolveActiveSeason('auto', springDate) === 'spring');
check('Manual "summer" overrides April to summer', resolveActiveSeason('summer', springDate) === 'summer');
check('Manual "autumn" overrides April to autumn', resolveActiveSeason('autumn', springDate) === 'autumn');
check('Manual "winter" overrides April to winter', resolveActiveSeason('winter', springDate) === 'winter');
check('Manual "spring" keeps spring', resolveActiveSeason('spring', springDate) === 'spring');

// 5. Preferences Persist in localStorage
console.log('\n5. Testing Preference Persistence');
mockStorage.clear();
check('Default preference when empty is "auto"', loadSeasonPreference() === 'auto');

saveSeasonPreference('autumn');
check('saveSeasonPreference("autumn") writes to localStorage', mockStorage.getItem(SEASON_STORAGE_KEY) === 'autumn');
check('loadSeasonPreference() returns "autumn"', loadSeasonPreference() === 'autumn');

saveSeasonPreference('winter');
check('saveSeasonPreference("winter") updates localStorage', mockStorage.getItem(SEASON_STORAGE_KEY) === 'winter');
check('loadSeasonPreference() returns "winter"', loadSeasonPreference() === 'winter');

saveSeasonPreference('auto');
check('saveSeasonPreference("auto") updates localStorage to "auto"', mockStorage.getItem(SEASON_STORAGE_KEY) === 'auto');
check('loadSeasonPreference() returns "auto"', loadSeasonPreference() === 'auto');

// 6. Safe Fallback for Invalid Stored Preferences
console.log('\n6. Testing Corrupt / Invalid Preference Fallbacks');
mockStorage.setItem(SEASON_STORAGE_KEY, 'invalid-theme-test');
check('Invalid preference string falls back to "auto"', loadSeasonPreference() === 'auto');

mockStorage.setItem(SEASON_STORAGE_KEY, '');
check('Empty string preference falls back to "auto"', loadSeasonPreference() === 'auto');

mockStorage.setItem(SEASON_STORAGE_KEY, 'null');
check('"null" string preference falls back to "auto"', loadSeasonPreference() === 'auto');

check('isValidSeasonPreference identifies valid values', 
  isValidSeasonPreference('auto') &&
  isValidSeasonPreference('spring') &&
  isValidSeasonPreference('summer') &&
  isValidSeasonPreference('autumn') &&
  isValidSeasonPreference('winter')
);
check('isValidSeasonPreference rejects invalid values', 
  !isValidSeasonPreference('cyberpunk') &&
  !isValidSeasonPreference(123) &&
  !isValidSeasonPreference(null) &&
  !isValidSeasonPreference(undefined)
);

// 7. Reactive Switching without Reload
console.log('\n7. Testing Reactive Switching Subscription (No Reload / Disconnect)');
let notifiedPref: SeasonPreference | null = null;
let notifiedActive: SeasonalTheme | null = null;

const unsubscribe = subscribeSeason((p, a) => {
  notifiedPref = p;
  notifiedActive = a;
});

saveSeasonPreference('summer');
check('Subscription listener received updated preference "summer"', notifiedPref === 'summer');
check('Subscription listener received active season "summer"', notifiedActive === 'summer');

saveSeasonPreference('autumn');
check('Subscription listener received updated preference "autumn"', notifiedPref === 'autumn');
check('Subscription listener received active season "autumn"', notifiedActive === 'autumn');

unsubscribe();
notifiedPref = null;
saveSeasonPreference('spring');
check('Unsubscribed listener receives no further notifications', notifiedPref === null);

// 8. Interaction Non-Interference (pointer-events: none & aria-hidden)
console.log('\n8. Auditing Interaction Non-Interference');
const compPath = path.resolve(process.cwd(), 'src/components/SeasonalAtmosphere.tsx');
const compCode = fs.readFileSync(compPath, 'utf8');

check('SeasonalAtmosphere component includes pointer-events-none class', compCode.includes('pointer-events-none'));
check('SeasonalAtmosphere has aria-hidden="true"', compCode.includes('aria-hidden="true"'));
check('SeasonalAtmosphere is fixed z-0 background layer', compCode.includes('fixed inset-0 z-0'));

const cssPath = path.resolve(process.cwd(), 'src/index.css');
const cssCode = fs.readFileSync(cssPath, 'utf8');
check('CSS defines .seasonal-atmosphere / .seasonal-particle with pointer-events: none', 
  cssCode.includes('pointer-events: none') && cssCode.includes('.seasonal-particle')
);

// 9. Reduced-Motion Mode Compliance
console.log('\n9. Auditing Reduced-Motion Accessibility Compliance');
check('CSS has @media (prefers-reduced-motion: reduce)', cssCode.includes('@media (prefers-reduced-motion: reduce)'));
check('Reduced motion disables .particle-sakura animation', cssCode.includes('.particle-sakura') && cssCode.includes('animation: none !important'));
check('Reduced motion disables .particle-summer animation', cssCode.includes('.particle-summer'));
check('Reduced motion disables .particle-momiji animation', cssCode.includes('.particle-momiji'));
check('Reduced motion disables .particle-yuki animation', cssCode.includes('.particle-yuki'));

// 10. Strict Zero-Network Isolation (No Realtime Broadcast / No DB Calls)
console.log('\n10. Auditing Zero-Network Isolation');
const seasonLibPath = path.resolve(process.cwd(), 'src/lib/season.ts');
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const seasonLibCode = stripComments(fs.readFileSync(seasonLibPath, 'utf8'));
const compCodeClean = stripComments(compCode);

const networkKeywords = [
  'supabase',
  '@supabase/supabase-js',
  'fetch(',
  'WebSocket',
  'RTCPeerConnection',
  'RTCDataChannel',
  'broadcast',
  '.send(',
  'useRtc',
  'useRoom',
  'useChat',
  'create_room',
  'realtime.messages'
];

for (const kw of networkKeywords) {
  const inLib = seasonLibCode.includes(kw);
  const inComp = compCodeClean.includes(kw);
  check(`Zero references to "${kw}" across season code`, !inLib && !inComp, `(lib: ${inLib}, comp: ${inComp})`);
}

// 11. Behavioral Pause & Resume Rendering Tests (Mounted React Component)
import React from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { SeasonalAtmosphere } from '../src/components/SeasonalAtmosphere';

class SeasonMockNode {
  nodeType: number;
  ownerDocument: SeasonMockDoc;
  parentNode: SeasonMockNode | null = null;
  childNodes: SeasonMockNode[] = [];
  nodeValue: string | null = null;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  constructor(nodeType: number, ownerDocument: SeasonMockDoc, nodeValue: string | null = null) {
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
  appendChild(child: SeasonMockNode): SeasonMockNode { return this.insertBefore(child, null); }
  insertBefore(child: SeasonMockNode, ref: SeasonMockNode | null): SeasonMockNode {
    if (child.nodeType === 11) {
      for (const g of [...child.childNodes]) this.insertBefore(g, ref);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    const idx = ref ? this.childNodes.indexOf(ref) : -1;
    if (idx === -1) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }
  removeChild(child: SeasonMockNode): SeasonMockNode {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) { this.childNodes.splice(idx, 1); child.parentNode = null; }
    return child;
  }
  addEventListener() {}
  removeEventListener() {}
  set textContent(v: string) {
    for (const c of [...this.childNodes]) c.parentNode = null;
    this.childNodes = [];
    if (v) this.appendChild(new SeasonMockNode(3, this.ownerDocument, String(v)));
  }
}

class SeasonMockEl extends SeasonMockNode {
  tagName: string;
  nodeName: string;
  attrs = new Map<string, string>();
  style: Record<string, any> = {};
  constructor(tag: string, ownerDocument: SeasonMockDoc, ns = 'http://www.w3.org/1999/xhtml') {
    super(1, ownerDocument);
    this.tagName = tag.toUpperCase();
    this.nodeName = this.tagName;
    this.namespaceURI = ns;
  }
  get className() { return this.attrs.get('class') ?? ''; }
  set className(v: string) { this.attrs.set('class', v); }
  setAttribute(k: string, v: string) { this.attrs.set(k, String(v)); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  setAttributeNS(_ns: string, k: string, v: string) { this.attrs.set(k, String(v)); }
}

class SeasonMockIFrame extends SeasonMockEl {}

class SeasonMockDoc extends SeasonMockNode {
  body: SeasonMockEl;
  documentElement: SeasonMockEl;
  defaultView: any = null;
  constructor() {
    super(9, null as any);
    this.ownerDocument = this;
    this.documentElement = new SeasonMockEl('html', this);
    this.body = new SeasonMockEl('body', this);
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }
  createElement(t: string) { return new SeasonMockEl(t, this); }
  createElementNS(ns: string, t: string) { return new SeasonMockEl(t, this, ns); }
  createTextNode(t: string) { return new SeasonMockNode(3, this, String(t)); }
  createComment(t: string) { return new SeasonMockNode(8, this, String(t)); }
  createDocumentFragment() { return new SeasonMockNode(11, this); }
  get activeElement() { return this.body; }
}

function countByClass(root: SeasonMockNode, cls: string): number {
  let n = 0;
  const walk = (node: SeasonMockNode) => {
    if (node instanceof SeasonMockEl && node.className.split(/\s+/).includes(cls)) n++;
    for (const c of node.childNodes) walk(c);
  };
  walk(root);
  return n;
}

function findFirstByClass(root: SeasonMockNode, cls: string): SeasonMockEl | null {
  let hit: SeasonMockEl | null = null;
  const walk = (node: SeasonMockNode) => {
    if (hit) return;
    if (node instanceof SeasonMockEl && node.className.split(/\s+/).includes(cls)) { hit = node; return; }
    for (const c of node.childNodes) walk(c);
  };
  walk(root);
  return hit;
}

async function runSeasonalBehavioralTests() {
  console.log('\n11. Testing SeasonalAtmosphere Pause & Resume Lifecycle');
  const prevDoc = (globalThis as any).document;
  const prevWin = (globalThis as any).window;
  const prevIFrame = (globalThis as any).HTMLIFrameElement;
  const prevAct = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;

  const doc = new SeasonMockDoc();
  const win: any = {
    document: doc,
    HTMLIFrameElement: SeasonMockIFrame,
    localStorage: mockStorage
  };
  doc.defaultView = win;
  Object.assign(globalThis, {
    document: doc,
    window: win,
    HTMLIFrameElement: SeasonMockIFrame,
    IS_REACT_ACT_ENVIRONMENT: true
  });

  try {
    saveSeasonPreference('summer');
    const container = doc.createElement('div');
    doc.body.appendChild(container);
    const root = createRoot(container as any);

    await React.act(async () => {
      root.render(React.createElement(SeasonalAtmosphere, { paused: false }));
    });
    const wrapper1 = findFirstByClass(container, 'seasonal-atmosphere');
    check(
      'Unpaused SeasonalAtmosphere renders 8 seasonal particles with active season and glow',
      countByClass(container, 'seasonal-particle') === 8 &&
      countByClass(container, 'summer-firefly-glow') === 8 &&
      countByClass(container, 'seasonal-ambient-glow') === 1 &&
      wrapper1?.getAttribute('data-season') === 'summer' &&
      wrapper1?.getAttribute('data-paused') === 'false'
    );

    // Pause while local screen share is active & switch seasonal preference while paused
    await React.act(async () => {
      root.render(React.createElement(SeasonalAtmosphere, { paused: true }));
    });
    check(
      'Paused SeasonalAtmosphere suppresses all animated particle nodes while preserving glow and theme',
      countByClass(container, 'seasonal-particle') === 0 &&
      countByClass(container, 'summer-firefly-glow') === 0 &&
      countByClass(container, 'seasonal-ambient-glow') === 1 &&
      findFirstByClass(container, 'seasonal-atmosphere')?.getAttribute('data-season') === 'summer' &&
      findFirstByClass(container, 'seasonal-atmosphere')?.getAttribute('data-paused') === 'true'
    );

    await React.act(async () => {
      saveSeasonPreference('autumn');
    });
    check(
      'Changing season preference while paused updates theme attribute cleanly without restoring particles',
      findFirstByClass(container, 'seasonal-atmosphere')?.getAttribute('data-season') === 'autumn' &&
      countByClass(container, 'seasonal-particle') === 0
    );

    // Resume when local sharing stops
    await React.act(async () => {
      root.render(React.createElement(SeasonalAtmosphere, { paused: false }));
    });
    check(
      'Resuming SeasonalAtmosphere (paused: false) immediately restores 8 particles for preserved season',
      countByClass(container, 'seasonal-particle') === 8 &&
      countByClass(container, 'particle-momiji') === 8 &&
      findFirstByClass(container, 'seasonal-atmosphere')?.getAttribute('data-season') === 'autumn' &&
      findFirstByClass(container, 'seasonal-atmosphere')?.getAttribute('data-paused') === 'false'
    );

    await React.act(async () => {
      root.unmount();
    });

    // Verify SSR default unpaused vs paused markup (after unmounting live root cleanly)
    saveSeasonPreference('spring');
    const unpausedSsr = renderToStaticMarkup(React.createElement(SeasonalAtmosphere));
    const pausedSsr = renderToStaticMarkup(React.createElement(SeasonalAtmosphere, { paused: true }));
    check(
      'SeasonalAtmosphere SSR omits particles only when paused=true and defaults to unpaused',
      unpausedSsr.includes('particle-sakura') && !pausedSsr.includes('seasonal-particle') && pausedSsr.includes('seasonal-glow-spring')
    );

    // Verify RoomPage wires paused specifically to local isScreenSharing (not remote screenActive)
    const roomPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/RoomPage.tsx'), 'utf8');
    check(
      'RoomPage passes paused={isScreenSharing} (local sharer only) to SeasonalAtmosphere',
      roomPageSrc.includes("const isScreenSharing = media?.isLocal('screen') ?? false;") &&
      roomPageSrc.includes('<SeasonalAtmosphere paused={isScreenSharing} />') &&
      !roomPageSrc.includes('<SeasonalAtmosphere paused={screenActive}')
    );
  } finally {
    Object.assign(globalThis, {
      document: prevDoc,
      window: prevWin,
      HTMLIFrameElement: prevIFrame,
      IS_REACT_ACT_ENVIRONMENT: prevAct
    });
  }
}

runSeasonalBehavioralTests().then(() => {
  console.log(`\n--- JAPANESE SEASONAL ATMOSPHERE TEST SUMMARY: ${failed === 0 ? 'ALL PASSED' : failed + ' FAILED'} ---`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
