/* ==========================================================================
   Unit & Integration Tests for Interactive Hands-On First Class Tutorial,
   Temporary Sandbox Practice Mode (Revert Anytime/End), & Existing-Classes Tour
   Run via Node.js: node test/tutorial.test.js
   ========================================================================== */

// In-memory localStorage shim so crash-safe SANDBOX_BACKUP_KEY persistence is also tested in Node
const memStorage = new Map();
globalThis.localStorage = {
  getItem(k) { return memStorage.has(k) ? memStorage.get(k) : null; },
  setItem(k, v) { memStorage.set(k, String(v)); },
  removeItem(k) { memStorage.delete(k); },
  clear() { memStorage.clear(); }
};

// Minimal DOM shim for headless Node testing of TutorialUI DOM interactions
function createMockElement(tag = 'div', id = '') {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    innerHTML: '',
    textContent: '',
    style: {},
    parentElement: null,
    children,
    classList: {
      add(...names) { names.forEach(n => n && classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(n) { return classes.has(n); },
      toggle(n, force) {
        const shouldHave = force !== undefined ? Boolean(force) : !classes.has(n);
        if (shouldHave) classes.add(n);
        else classes.delete(n);
        return shouldHave;
      }
    },
    get className() { return Array.from(classes).join(' '); },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    click() {
      (listeners.click || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {}, target: el }));
    },
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      if (child.id) elementsById.set(child.id, child);
      return child;
    },
    remove() {
      if (el.id) elementsById.delete(el.id);
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
      }
    },
    getBoundingClientRect() {
      return { top: 80, left: 40, bottom: 280, right: 640, width: 600, height: 200 };
    },
    querySelectorAll() { return []; },
    closest() { return null; }
  };
  return el;
}

const elementsById = new Map();
const bodyEl = createMockElement('body', 'body');

[
  'term-cards-container',
  'btn-open-period-config',
  'timetable-grid-container',
  'btn-open-lesson-modal',
  'master-calendar-nav-bar',
  'btn-open-whiteboard-modal',
  'btn-open-docx-importer',
  'btn-open-link-classes',
  'btn-insert-float-lesson',
  'btn-master-open-event-modal',
  'btn-open-settings-modal',
  'modal-whiteboard-backdrop'
].forEach(id => {
  const mock = createMockElement('div', id);
  if (id === 'modal-whiteboard-backdrop') mock.classList.add('modal-backdrop');
  bodyEl.appendChild(mock);
});

let switchedToView = 'terms';

globalThis.window = {
  scrollX: 0,
  scrollY: 0,
  innerWidth: 1280,
  innerHeight: 800,
  location: { search: '' },
  addEventListener() {},
  switchView(v) { switchedToView = v; },
  refreshAllViews() {},
  updateCurrentDateDisplay() {}
};

globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

globalThis.document = {
  body: bodyEl,
  documentElement: createMockElement('html'),
  createElement(tag) { return createMockElement(tag); },
  getElementById(id) { return elementsById.get(id) || null; },
  querySelector(sel) {
    if (sel.startsWith('#') && !sel.includes(' ')) {
      return elementsById.get(sel.slice(1)) || null;
    }
    return null;
  },
  querySelectorAll(sel) {
    if (sel === '.modal-backdrop.active') {
      return Array.from(elementsById.values()).filter(
        el => el.classList.contains('modal-backdrop') && el.classList.contains('active')
      );
    }
    if (sel === '.tour-target-highlighted') {
      return Array.from(elementsById.values()).filter(
        el => el.classList.contains('tour-target-highlighted')
      );
    }
    return [];
  },
  addEventListener() {}
};

const { state } = await import('../js/state.js');
const { LessonUI } = await import('../js/ui/lessonUI.js');
const { MasterScheduleUI } = await import('../js/ui/masterScheduleUI.js');
const { HomeworkUI } = await import('../js/ui/homeworkUI.js');
const { SpotlightTour, TutorialUI, SANDBOX_BACKUP_KEY } = await import('../js/ui/tutorialUI.js');

let passes = 0;
let fails = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passes++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    fails++;
  }
}

console.log('=== Running Interactive Hands-On Tutorial & Sandbox Unit Tests ===\n');

// Test 1: Default sample placeholder detection
console.log('Test 1: Sample Placeholder Data Detection');
state.resetToDefault();
assert(TutorialUI === SpotlightTour, 'TutorialUI aliases SpotlightTour for modular & legacy compatibility');
assert(SpotlightTour.isDefaultSampleData() === true, 'isDefaultSampleData() returns true on untouched default state');

state.findOrCreateClassByName('8MAT1', 'Room 12', '#3b82f6');
assert(SpotlightTour.isDefaultSampleData() === false, 'isDefaultSampleData() returns false once user adds a custom class');

// Test 2: First-time clean workspace preparation for brand-new users
console.log('\nTest 2: New User Clean Workspace Preparation & Pre-Term-1 Lock Threshold');
state.resetToDefault();
SpotlightTour.prepareCleanWorkspaceForFirstTime();
assert(state.classes.length === 0, 'prepareCleanWorkspaceForFirstTime() clears placeholder classes');
assert(state.events.length === 0, 'prepareCleanWorkspaceForFirstTime() clears placeholder events');
assert(Object.keys(state.timetableSlots).length === 0, 'prepareCleanWorkspaceForFirstTime() clears placeholder timetable slots');
assert(Object.keys(state.lessonPlans).length === 0, 'prepareCleanWorkspaceForFirstTime() clears placeholder lesson plans');
assert(state.currentDate === '2026-01-27', `Lock Threshold set to day before Term 1 (2026-01-27), got ${state.currentDate}`);
assert(state.data.tutorialCompleted === false, 'tutorialCompleted remains false while new user is going through setup');

// Test 3: Full 5-View Stage 1 Journey & Live Class/Lesson Tracking for New User
console.log('\nTest 3: Stage 1 5-View Hands-On Class & Week 1 Lesson Tracking');
assert(SpotlightTour.setupSteps.length === 6, `Stage 1 has 6 guided steps (${SpotlightTour.setupSteps.length})`);
const stage1Views = SpotlightTour.setupSteps.map(s => s.view);
assert(
  JSON.stringify(stage1Views) === JSON.stringify(['terms', 'timetable', 'timetable', 'lessons', 'master', 'homework']),
  `Stage 1 visits all 5 views in sequence: ${stage1Views.join(' -> ')}`
);

SpotlightTour.beginSession({ stage: 'setup', mode: 'build', isCleanStart: true, isSandbox: false });
SpotlightTour.showStep(2);
SpotlightTour.renderCurrentStep();
const step3 = SpotlightTour.setupSteps[2];
assert(step3.isActionSatisfied({ mode: 'build', stats: SpotlightTour.getTrackedClassStats() }) === false, 'Step 3 unsatisfied before assigning slots');

const userClass = state.findOrCreateClassByName('Year 8 Maths', 'Room B04', '#10b981');
state.data.timetableSlots['1_1_p1'] = userClass.id;
state.data.timetableSlots['1_3_p2'] = userClass.id;
state.data.timetableSlots['1_5_p4'] = userClass.id;
state.data.timetableSlots['2_2_p1'] = userClass.id;
state.saveState();

let statsAfterSlots = SpotlightTour.getTrackedClassStats();
assert(statsAfterSlots.classObj?.id === userClass.id, 'Tutorial tracks newly created class "Year 8 Maths"');
assert(statsAfterSlots.totalCycleSlots === 4, 'Tracks 4 assigned slots across 2-week cycle');
assert(statsAfterSlots.week1SlotsCount === 2, 'Calculates 2 actual teaching slots in Term 1 Week 1 (Wed 28 Jan & Fri 30 Jan)');
assert(step3.isActionSatisfied({ mode: 'build', stats: statsAfterSlots }) === true, 'Step 3 satisfied once class slots are assigned');

SpotlightTour.showStep(3);
assert(LessonUI.selectedClassId === userClass.id, 'Step 4 automatically selects user\'s newly created class in View 3');

state.data.lessonPlans[userClass.id] = [
  {
    id: 'u_l1',
    title: '1A Welcome & Integers',
    unit: 'Unit 1: Number',
    learningIntentions: ['Review positive and negative integer operations.'],
    successCriteria: ['I can add and subtract directed numbers accurately.'],
    classwork: [{ type: 'Textbook', work: 'Ex 1A Q1-6', link: '' }]
  },
  {
    id: 'u_l2',
    title: '1B Multiplying & Dividing Integers',
    unit: 'Unit 1: Number',
    classwork: [{ type: 'Worksheets', work: 'Directed Numbers Sheet 1', link: '' }]
  }
];
const step4 = SpotlightTour.setupSteps[3];
assert(step4.isActionSatisfied({ mode: 'build', stats: SpotlightTour.getTrackedClassStats() }) === true, 'Step 4 satisfied when all Week 1 lessons (2/2) are planned');

// Test 4: View 4 & View 5 Focus Sync for New User + Non-Destructive Finish
console.log('\nTest 4: View 4 & View 5 Auto-Focus + Non-Destructive Finish for New User');
state.terms[0].startWithWeekZero = true;
SpotlightTour.showStep(4);
assert(MasterScheduleUI.startTermId === 't1' && MasterScheduleUI.startWeekNum === 0, 'Master Pacing focuses on Term 1 first week (Week 0 when enabled)');
SpotlightTour.showStep(5);
assert(HomeworkUI.selectedTermId === 't1' && HomeworkUI.selectedWeekNum === 0, 'Homework view focuses on Term 1 first week');

SpotlightTour.finish(true);
assert(state.classes.length === 1 && state.classes[0].name === 'Year 8 Maths', 'New user keeps their created class "Year 8 Maths" after finishing tutorial');
assert((state.lessonPlans[userClass.id] || []).length === 2, 'New user keeps their created Week 1 lessons');

// Test 5: Existing User Mode 1 — Temporary Fresh Sandbox Practice (Revert Mid-Tutorial, End-of-Tutorial, & Page Refresh Recovery)
console.log('\nTest 5: Existing User — Temporary Sandbox Practice Mode & Full Restoration');
state.resetToDefault();
state.clearAllPlaceholderData();
const realC1 = state.findOrCreateClassByName('11MGN6', 'S2.4', '#3b82f6');
const realC2 = state.findOrCreateClassByName('10SCIE2', 'Lab 3', '#f97316');
state.data.timetableSlots['1_1_p1'] = realC1.id;
state.data.timetableSlots['1_2_p3'] = realC2.id;
state.data.events = [{ id: 'ev_real_1', title: 'Staff PD Day', date: '2026-05-08', blockAllDay: true }];
state.data.lessonPlans[realC1.id] = [
  { id: 'real_l1', title: 'Matrices Intro', unit: 'Matrices', classwork: [{ type: 'Textbook', work: '3A Q1-8', link: '' }] },
  { id: 'real_l2', title: 'Matrix Multiplication', unit: 'Matrices' }
];
state.setCurrentDate('2026-10-15');
LessonUI.selectedClassId = realC2.id;
MasterScheduleUI.selectedClassIds = [realC1.id];
MasterScheduleUI.rangeMode = 'RANGE';
MasterScheduleUI.startTermId = 't3';
MasterScheduleUI.startWeekNum = 4;
MasterScheduleUI.endTermId = 't3';
MasterScheduleUI.endWeekNum = 8;
MasterScheduleUI.saveRangeToState();
HomeworkUI.selectedClassId = realC1.id;
HomeworkUI.selectedTermId = 't3';
HomeworkUI.selectedWeekNum = 5;

// 5A. Opening Launcher with existing classes offers Sandbox Practice & Existing-Classes Tour (no destructive wipe)
SpotlightTour.start();
assert(Boolean(document.getElementById('tour-chooser-backdrop')), 'Launching tutorial with existing classes opens Mode Chooser');
assert(state.classes.length === 2 && state.classes[0].name === '11MGN6', 'Existing classes remain untouched while Mode Chooser is open');

// 5B. Enter Sandbox Practice Mode and verify fresh canvas + crash-safe backup snapshot
SpotlightTour.start('sandbox');
assert(SpotlightTour.isSandbox === true && SpotlightTour.isActive === true, 'Sandbox Practice Mode is active');
assert(Boolean(localStorage.getItem(SANDBOX_BACKUP_KEY)), 'Crash-safe sandbox snapshot saved to localStorage');
assert(state.classes.length === 0, 'Temporary sandbox starts with 0 classes so user can practice on a fresh timetable');
assert(Object.keys(state.timetableSlots).length === 0, 'Temporary sandbox starts with empty timetable grid');
assert(state.events.length === 0, 'Temporary sandbox starts with 0 blockout events');
assert(state.currentDate === '2026-01-27', 'Temporary sandbox unlocks Term 1 Week 1 (currentDate = 2026-01-27)');

// User practices creating a dummy class, slots, and lessons in sandbox
const practiceClass = state.findOrCreateClassByName('Practice 7ENG', 'Room 99', '#ec4899');
state.data.timetableSlots['1_1_p1'] = practiceClass.id; // Same slot key as realC1!
state.data.lessonPlans[practiceClass.id] = [{ id: 'prac_1', title: 'Practice Lesson 1', unit: 'Practice Unit' }];
state.saveState();
assert(state.classes.length === 1 && state.classes[0].name === 'Practice 7ENG', 'User can freely create practice classes and slots in sandbox');

// 5C. Mid-tutorial revert restores 100% of real classes, slots, lessons, dates & UI selections
SpotlightTour.finish();
assert(SpotlightTour.isSandbox === false, 'Sandbox flag cleared after revert');
assert(localStorage.getItem(SANDBOX_BACKUP_KEY) === null, 'Sandbox localStorage backup cleaned up on revert');
assert(state.classes.length === 2, `All 2 real classes restored (${state.classes.length})`);
assert(state.classes[0].name === '11MGN6' && state.classes[1].name === '10SCIE2', 'Exact real class names & order restored ("Practice 7ENG" removed)');
assert(state.timetableSlots['1_1_p1'] === realC1.id && state.timetableSlots['1_2_p3'] === realC2.id, 'Real timetable slots restored without overwriting Monday P1');
assert((state.lessonPlans[realC1.id] || []).length === 2, 'Real lesson plans for 11MGN6 restored');
assert(!state.lessonPlans[practiceClass.id], 'Temporary practice lessons completely removed');
assert(state.events.length === 1 && state.events[0].title === 'Staff PD Day', 'Real blockout events restored');
assert(state.currentDate === '2026-10-15', `Real Lock Threshold restored (2026-10-15), got ${state.currentDate}`);
assert(LessonUI.selectedClassId === realC2.id, 'LessonUI selected class restored to 10SCIE2');
assert(MasterScheduleUI.startTermId === 't3' && MasterScheduleUI.startWeekNum === 4 && MasterScheduleUI.endWeekNum === 8, 'Master Pacing Term 3 Week 4-8 range restored');
assert(HomeworkUI.selectedClassId === realC1.id && HomeworkUI.selectedTermId === 't3' && HomeworkUI.selectedWeekNum === 5, 'HomeworkUI Term 3 Week 5 selection restored');

// 5D. Browser refresh / crash mid-sandbox recovery via SpotlightTour.init()
SpotlightTour.start('sandbox');
state.findOrCreateClassByName('Interrupted Class', 'R1', '#000000');
state.saveState();
// Simulate fresh page boot where in-memory sandboxSnapshot is gone, leaving only localStorage backup
SpotlightTour.isActive = false;
SpotlightTour.isSandbox = false;
SpotlightTour.sandboxSnapshot = null;
SpotlightTour.init();
assert(state.classes.length === 2 && state.classes[0].name === '11MGN6', 'init() automatically recovers & restores real classes if browser refreshed mid-sandbox');
assert(localStorage.getItem(SANDBOX_BACKUP_KEY) === null, 'init() cleans up sandbox backup key after crash recovery');

// Test 6: Existing User Mode 2 — Step Through Features With Existing Classes (Zero Replacement or Range Clobbering)
console.log('\nTest 6: Existing User — Step Through Features With Existing Classes Untouched');
SpotlightTour.start('existing');
assert(SpotlightTour.isActive === true && SpotlightTour.mode === 'browse' && SpotlightTour.isSandbox === false, 'Existing-classes walkthrough activates in non-sandbox browse mode');

// Step through all 6 steps across Views 1-5
for (let i = 0; i < SpotlightTour.setupSteps.length; i++) {
  SpotlightTour.showStep(i);
  SpotlightTour.renderCurrentStep();
}
assert(state.classes.length === 2 && state.classes[0].name === '11MGN6' && state.classes[1].name === '10SCIE2', 'All existing classes remain untouched across all 6 steps');
assert(state.currentDate === '2026-10-15', 'Existing Lock Threshold untouched');
assert(
  MasterScheduleUI.startTermId === 't3' && MasterScheduleUI.startWeekNum === 4 && MasterScheduleUI.endWeekNum === 8,
  'Step 5 preserves existing user\'s saved Master Pacing range (Term 3 Weeks 4-8) instead of overwriting with Term 1 Week 1'
);

SpotlightTour.openSetupCompletionHub();
SpotlightTour.finish();
assert(state.classes.length === 2 && (state.lessonPlans[realC1.id] || []).length === 2, 'Finishing existing-classes tour leaves 100% of existing classes & lessons intact');

// Test 7: Safety Guard When Existing User Has tutorialCompleted === false + Stage 2 Power Features
console.log('\nTest 7: Custom Data Safety Guard on init() & Stage 2 Power Features Tour');
state.data.tutorialCompleted = false;
state.saveState();
SpotlightTour.init();
assert(state.classes.length === 2 && state.classes[0].name === '11MGN6', 'init() never wipes custom user classes even if tutorialCompleted was false');
assert(state.data.tutorialCompleted === true, 'init() marks tutorialCompleted = true when custom user data is already present');

SpotlightTour.start('power');
assert(SpotlightTour.stage === 'power' && SpotlightTour.powerSteps.length === 5, 'Stage 2 Power Features Tour launches with 5 stops alongside existing classes');
SpotlightTour.finish();
assert(state.classes.length === 2, 'Power Features Tour preserves all existing classes');

// Restore default state cleanly
state.resetToDefault();

console.log('\n==========================================');
console.log(`Tutorial Tests: ${passes} PASSED, ${fails} FAILED`);
console.log('==========================================\n');

if (fails > 0) {
  process.exit(1);
}
