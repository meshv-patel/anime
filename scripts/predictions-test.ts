// Comprehensive test suite for Episode Predictions logic, submission lifecycle, answer privacy, and scoring
import { createGamesStore } from '../src/services/gamesStore';

// Mock localStorage for headless Node.js
const memoryStorage: Record<string, string> = {};
const mockStorage = {
  getItem: (k: string) => memoryStorage[k] ?? null,
  setItem: (k: string, v: string) => { memoryStorage[k] = v; },
  removeItem: (k: string) => { delete memoryStorage[k]; },
  clear: () => { for (const k of Object.keys(memoryStorage)) delete memoryStorage[k]; }
};
(globalThis as any).localStorage = mockStorage;
(globalThis as any).sessionStorage = mockStorage;

let failed = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!ok) failed++;
};

console.log('--- STARTING EPISODE PREDICTIONS TEST SUITE ---\n');

const store = createGamesStore();
const roomId = 'predroomtest12345678';

// 1. Prediction Creation
console.log('1. Testing Prediction Creation');
const pred = await store.createPrediction(
  roomId,
  'Will the mentor survive the battle?',
  'choice',
  [
    { id: 'opt-1', text: 'Yes, against all odds' },
    { id: 'opt-2', text: 'No, tragic hero exit' },
    { id: 'opt-3', text: 'Unclear / cliffhanger' }
  ],
  null,
  null,
  false,
  20
);

check('Prediction created with open status', pred.status === 'open');
check('Options registered properly', pred.options.length === 3);
check('Points reward set', pred.pointsReward === 20);

// 2. Submission & Editing Before Lock
console.log('\n2. Testing Submission & Editing Before Lock');
const ans1 = await store.submitAnswer(
  pred.id,
  roomId,
  'user-1',
  'Tanjiro',
  '🌸|#f4a6c0',
  'Yes, against all odds'
);
check('Participant 1 successfully submits answer', ans1.answer === 'Yes, against all odds');

// Edit before lock: participant changes their answer
const ans1Updated = await store.submitAnswer(
  pred.id,
  roomId,
  'user-1',
  'Tanjiro',
  '🌸|#f4a6c0',
  'No, tragic hero exit'
);
check('Answer can be edited while status is open', ans1Updated.answer === 'No, tragic hero exit');

// Participant 2 submits answer
await store.submitAnswer(
  pred.id,
  roomId,
  'user-2',
  'Zenitsu',
  '⚡|#ffd793',
  'No, tragic hero exit'
);

// Participant 3 submits a different answer
await store.submitAnswer(
  pred.id,
  roomId,
  'user-3',
  'Inosuke',
  '🐗|#8fd3c8',
  'Yes, against all odds'
);

// 3. Duplicate Submission Handling
console.log('\n3. Testing Duplicate Submission Handling');
const answersBeforeLock = await store.getPredictionAnswers(pred.id, 'user-1', false);
check('No duplicate answer records created for the same user', answersBeforeLock.length === 3);

// 4. Answer Privacy Before Reveal
console.log('\n4. Testing Answer Privacy Before Reveal');
// For User 1 requesting answers before reveal:
// User 1 sees their OWN answer, but other users' answers are masked with '🔒 Submitted'!
const user1View = await store.getPredictionAnswers(pred.id, 'user-1', false);
const myRecord = user1View.find((a) => a.userId === 'user-1');
const othersRecord = user1View.find((a) => a.userId === 'user-2');

check('User 1 can see their own answer before reveal', myRecord?.answer === 'No, tragic hero exit');
check('Other participants’ answers are hidden / masked before reveal', othersRecord?.answer === '🔒 Submitted');

// 5. Locking & Rejection After Lock
console.log('\n5. Testing Locking & Post-Lock Rejection');
const lockedPred = await store.lockPrediction(pred.id);
check('Prediction status transitions to locked', lockedPred.status === 'locked');

// Submitting or modifying answer after lock must be REJECTED
let postLockRejected = false;
try {
  await store.submitAnswer(
    pred.id,
    roomId,
    'user-1',
    'Tanjiro',
    '🌸|#f4a6c0',
    'Yes, against all odds'
  );
} catch {
  postLockRejected = true;
}
check('Answer modification after lock is rejected', postLockRejected);

// New participant submitting after lock must be REJECTED
let lateUserRejected = false;
try {
  await store.submitAnswer(
    pred.id,
    roomId,
    'user-4',
    'Nezuko',
    '🎋|#f4a6c0',
    'Yes, against all odds'
  );
} catch {
  lateUserRejected = true;
}
check('New submissions after lock are rejected', lateUserRejected);

// 6. Reveal Phase
console.log('\n6. Testing Synchronized Reveal Phase');
const revealedPred = await store.revealPrediction(pred.id);
check('Prediction transitions to revealed', revealedPred.status === 'revealed');

// All answers are now fully visible
const revealedAnswers = await store.getPredictionAnswers(pred.id, 'user-1', true);
check('All participants’ answers become visible after reveal', revealedAnswers.every((a) => !a.answer.includes('🔒')));

// 7. Resolution & Scoring
console.log('\n7. Testing Resolution & Scoring');
const resolvedPred = await store.resolvePrediction(pred.id, 'No, tragic hero exit');
check('Prediction resolved with winning option recorded', resolvedPred.winningOption === 'No, tragic hero exit');

const leaderboard = await store.getLeaderboard(roomId);
const winner1 = leaderboard.find((s) => s.userId === 'user-1');
const winner2 = leaderboard.find((s) => s.userId === 'user-2');
const loser3 = leaderboard.find((s) => s.userId === 'user-3');

check('Winner 1 awarded 20 points', winner1?.score === 20 && winner1?.predictionsWon === 1);
check('Winner 2 awarded 20 points', winner2?.score === 20 && winner2?.predictionsWon === 1);
check('Incorrect voter awarded 0 points', loser3 === undefined || loser3.score === 0);

// 8. Text Prediction Exact-Match Resolution & Spoiler Flag
console.log('\n8. Testing Text Prediction Exact-Match Resolution & Spoiler Flag');
const textPred = await store.createPrediction(
  roomId,
  'Who catches the falling blade?',
  'text',
  [],
  null,
  null,
  true,
  20
);
check('Spoiler text prediction preserves kind=text and isSpoiler=true', textPred.kind === 'text' && textPred.isSpoiler === true);
await store.submitAnswer(textPred.id, roomId, 'user-1', 'Tanjiro', '🌸|#f4a6c0', 'Shinobu');
await store.submitAnswer(textPred.id, roomId, 'user-2', 'Zenitsu', '⚡|#f4a6c0', 'shinobu');
await store.submitAnswer(textPred.id, roomId, 'user-3', 'Inosuke', '🐗|#f4a6c0', '  Shinobu  ');
await store.lockPrediction(textPred.id);
await store.revealPrediction(textPred.id);
const resolvedTextPred = await store.resolvePrediction(textPred.id, 'Shinobu');
check('Text prediction records winningOption correctly', resolvedTextPred.winningOption === 'Shinobu');

const boardAfterText = await store.getLeaderboard(roomId);
const textWinnerExact = boardAfterText.find((s) => s.userId === 'user-1');
const textWinnerLowercase = boardAfterText.find((s) => s.userId === 'user-2');
const textWinnerTrimmed = boardAfterText.find((s) => s.userId === 'user-3');
check(
  'Exact case-sensitive match (plus whitespace trim) awards points only to exact answers',
  textWinnerExact?.score === 40 &&
    textWinnerExact?.predictionsWon === 2 &&
    textWinnerLowercase?.score === 20 &&
    textWinnerLowercase?.predictionsWon === 1 &&
    textWinnerTrimmed?.score === 20 &&
    textWinnerTrimmed?.predictionsWon === 1
);

// Check whitespace-trimmed distinct capitalization round (Naruto vs naruto)
const narutoPred = await store.createPrediction(roomId, 'Who enters Sage Mode first?', 'text', [], null, null, false, 15);
await store.submitAnswer(narutoPred.id, roomId, 'user-1', 'Tanjiro', '🌸|#f4a6c0', '  Naruto  ');
await store.submitAnswer(narutoPred.id, roomId, 'user-2', 'Zenitsu', '⚡|#f4a6c0', 'naruto');
await store.lockPrediction(narutoPred.id);
await store.revealPrediction(narutoPred.id);
await store.resolvePrediction(narutoPred.id, 'Naruto');
const boardAfterNaruto = await store.getLeaderboard(roomId);
const narutoTrimMatch = boardAfterNaruto.find((s) => s.userId === 'user-1');
const narutoCaseMiss = boardAfterNaruto.find((s) => s.userId === 'user-2');
check(
  'Leading/trailing whitespace matches Naruto while lowercase naruto stays unrewarded',
  narutoTrimMatch?.score === 55 &&
    narutoTrimMatch?.predictionsWon === 3 &&
    narutoCaseMiss?.score === 20 &&
    narutoCaseMiss?.predictionsWon === 1
);

// 9. Local Choice Prediction Case Sensitivity & Trimming Parity
console.log('\n9. Testing Choice Prediction Case-Sensitive Parity');
const strictSinglePred = await store.createPrediction(
  roomId,
  'Strict casing validation',
  'choice',
  [
    { id: 's-yes', text: 'Yes' },
    { id: 's-no', text: 'No' }
  ],
  null,
  null,
  false,
  10
);
let caseSubmitRejected = false;
try {
  await store.submitAnswer(strictSinglePred.id, roomId, 'u-bad', 'Bad', '🦊|#f4a6c0', 'yes');
} catch {
  caseSubmitRejected = true;
}
check('Choice submission rejects case-mismatched option text (yes vs Yes)', caseSubmitRejected);

await store.submitAnswer(strictSinglePred.id, roomId, 'u-exact', 'Exact', '🌸|#f4a6c0', 'Yes');
await store.submitAnswer(strictSinglePred.id, roomId, 'u-trim', 'Trim', '⚡|#f4a6c0', '  Yes  ');
await store.submitAnswer(strictSinglePred.id, roomId, 'u-id', 'ById', '🍙|#f4a6c0', 's-yes');
await store.submitAnswer(strictSinglePred.id, roomId, 'u-no', 'Nope', '🐗|#f4a6c0', 'No');
await store.lockPrediction(strictSinglePred.id);
await store.revealPrediction(strictSinglePred.id);

let caseResolveRejected = false;
try {
  await store.resolvePrediction(strictSinglePred.id, 'yes');
} catch {
  caseResolveRejected = true;
}
check('Choice resolvePrediction rejects case-mismatched winningOption (yes vs Yes)', caseResolveRejected);

await store.resolvePrediction(strictSinglePred.id, 'Yes');
const choiceBoard = await store.getLeaderboard(roomId);
check(
  'Choice prediction awards exact/trimmed/id matches and skips losing option',
  choiceBoard.find((s) => s.userId === 'u-exact')?.score === 10 &&
    choiceBoard.find((s) => s.userId === 'u-trim')?.score === 10 &&
    choiceBoard.find((s) => s.userId === 'u-id')?.score === 10 &&
    choiceBoard.find((s) => s.userId === 'u-no') === undefined
);

// 10. Whitespace Option Text Normalization Across Create / Submit / Resolve
console.log('\n10. Testing Choice Option Whitespace Normalization & Legacy Storage Parity');
const spaceRoom = 'predroomopttrim12345';
const paddedPred = await store.createPrediction(
  spaceRoom,
  'Who wins the domain clash?',
  'choice',
  [
    { id: 'custom-opt-gojo', text: '  Gojo  ' },
    { id: '  custom-opt-sukuna  ', text: '  Sukuna  ' }
  ],
  null,
  null,
  false,
  15
);
check(
  'createPrediction normalizes option text/id trimming while preserving casing and custom IDs',
  paddedPred.options[0].id === 'custom-opt-gojo' &&
    paddedPred.options[0].text === 'Gojo' &&
    paddedPred.options[1].id === 'custom-opt-sukuna' &&
    paddedPred.options[1].text === 'Sukuna'
);

let paddedLowerRejected = false;
try {
  await store.submitAnswer(paddedPred.id, spaceRoom, 'u-bad-case', 'BadCase', '🦊|#f4a6c0', 'gojo');
} catch {
  paddedLowerRejected = true;
}
check('Normalized choice option still rejects wrong-case answer (gojo != Gojo)', paddedLowerRejected);

await store.submitAnswer(paddedPred.id, spaceRoom, 'u-p1', 'P1', '🌸|#f4a6c0', 'Gojo');
await store.submitAnswer(paddedPred.id, spaceRoom, 'u-p2', 'P2', '⚡|#f4a6c0', '  Gojo  ');
await store.submitAnswer(paddedPred.id, spaceRoom, 'u-p3', 'P3', '🍙|#f4a6c0', 'custom-opt-gojo');
await store.submitAnswer(paddedPred.id, spaceRoom, 'u-p4', 'P4', '🐗|#f4a6c0', '  Sukuna  ');
await store.lockPrediction(paddedPred.id);
await store.revealPrediction(paddedPred.id);

let paddedResolveLowerRejected = false;
try {
  await store.resolvePrediction(paddedPred.id, 'gojo');
} catch {
  paddedResolveLowerRejected = true;
}
check('Normalized choice option rejects wrong-case winningOption (gojo != Gojo)', paddedResolveLowerRejected);

const resolvedPadded = await store.resolvePrediction(paddedPred.id, '  Gojo  ');
const paddedBoard = await store.getLeaderboard(spaceRoom);
check(
  'resolvePrediction trims winningOption and scores exact, padded, and ID answers consistently',
  resolvedPadded.winningOption === 'Gojo' &&
    paddedBoard.find((s) => s.userId === 'u-p1')?.score === 15 &&
    paddedBoard.find((s) => s.userId === 'u-p2')?.score === 15 &&
    paddedBoard.find((s) => s.userId === 'u-p3')?.score === 15 &&
    paddedBoard.find((s) => s.userId === 'u-p4') === undefined
);

// Verify legacy stored predictions with untrimmed option labels also work consistently
const legacyPreds = JSON.parse(mockStorage.getItem(`at_preds_${spaceRoom}`) || '[]');
legacyPreds.unshift({
  id: 'legacy-untrimmed-pred',
  roomId: spaceRoom,
  question: 'Legacy padded option test',
  kind: 'choice',
  options: [
    { id: 'leg-a', text: '  Nanami  ' },
    { id: 'leg-b', text: '  Todo  ' }
  ],
  status: 'open',
  deadlineAt: null,
  episodeTimestamp: null,
  isSpoiler: false,
  pointsReward: 10,
  createdBy: 'host',
  createdAt: Date.now()
});
mockStorage.setItem('at_demo_rooms', JSON.stringify({ [spaceRoom]: { id: spaceRoom, hostId: 'host' } }));
mockStorage.setItem(`at_preds_${spaceRoom}`, JSON.stringify(legacyPreds));

const legacyAns = await store.submitAnswer('legacy-untrimmed-pred', spaceRoom, 'u-leg', 'LegacyUser', '🌸|#f4a6c0', 'Nanami');
await store.lockPrediction('legacy-untrimmed-pred');
await store.revealPrediction('legacy-untrimmed-pred');
await store.resolvePrediction('legacy-untrimmed-pred', '  Nanami  ');
const boardAfterLegacy = await store.getLeaderboard(spaceRoom);
check(
  'Legacy untrimmed choice options match trimmed submissions, resolution, and scoring',
  legacyAns.answer === 'Nanami' && boardAfterLegacy.find((s) => s.userId === 'u-leg')?.score === 10
);

console.log(failed ? `\n${failed} Prediction test(s) FAILED` : '\nAll Episode Predictions tests PASSED!');
process.exit(failed ? 1 : 0);
