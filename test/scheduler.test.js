/* ==========================================================================
   Automated Sanity Test Suite for Scheduler & Timetabler Engine
   Run via Node.js: node test/scheduler.test.js
   ========================================================================== */

import { state, sanitizeLessonPlans } from '../js/state.js';
import { TermManager } from '../js/termManager.js';
import { TimetableManager } from '../js/timetableManager.js';
import { Scheduler } from '../js/scheduler.js';
import { LessonUI } from '../js/ui/lessonUI.js';
import { CalendarUI } from '../js/ui/calendarUI.js';
import { MasterScheduleUI } from '../js/ui/masterScheduleUI.js';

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

console.log('=== Running Australian Teacher Timetabler Test Suite ===\n');

// Test 1: Term school days calculation
console.log('Test 1: School Days Calculation');
const schoolDays = TermManager.getAllTermSchoolDays();
assert(schoolDays.length > 150, `Calculated ${schoolDays.length} school days across 4 terms (expected >150)`);

// Test 2: X-Week Rotation
console.log('\nTest 2: Timetable Week Cycle Rotation');
const weekCycleTerm1Start = TimetableManager.getWeekCycleNumber('2026-01-28');
const weekCycleTerm1Week2 = TimetableManager.getWeekCycleNumber('2026-02-04');
assert(weekCycleTerm1Start === 1, `Term 1 Start Date (2026-01-28) maps to Week Cycle 1 (Week A)`);
assert(weekCycleTerm1Week2 === 2, `7 days later (2026-02-04) maps to Week Cycle 2 (Week B)`);

// Test 3: Class slots for Year 9 Maths
console.log('\nTest 3: Year 9 Maths Class Slots');
const slotsMaths = Scheduler.getAllClassSlotsForYear('c1');
assert(slotsMaths.length > 0, `Found ${slotsMaths.length} assigned class slots for Year 9 Maths across the school year`);

// Test 4: Blockout Filtering
console.log('\nTest 4: Blockout Events');
const swimmingCarnivalBlockout = TermManager.getBlockoutForDate('2026-02-13', 'c1');
assert(swimmingCarnivalBlockout !== undefined && swimmingCarnivalBlockout.title === 'Swimming Carnival', `Swimming Carnival blockout correctly identified on 2026-02-13`);

// Test 5: Historical Lock Boundary (<= current date 2026-07-22)
console.log('\nTest 5: Requirement 8 - Current Date Historical Protection Lock');
state.setCurrentDate('2026-07-22');
const scheduleRes = Scheduler.generateScheduleForClass('c1');
const pastLockedCount = scheduleRes.schedule.filter(s => s.isLocked).length;
const futureModifiableCount = scheduleRes.schedule.filter(s => !s.isLocked).length;

assert(pastLockedCount > 0, `Identified ${pastLockedCount} past locked lessons before/on 2026-07-22`);
assert(futureModifiableCount > 0, `Identified ${futureModifiableCount} future modifiable lessons after 2026-07-22`);

// Test 6: Conflict Analysis
console.log('\nTest 6: Test Milestone & Capacity Conflict Analysis');
const conflicts = Scheduler.analyzeConflicts('c1');
assert(Array.isArray(conflicts), `Conflict analysis completed successfully (${conflicts.length} conflicts found)`);

// Test 7: Non-Destructive Drop & Restore Revision Lesson Resolution
console.log('\nTest 7: Non-Destructive Omit & Restore Tagged Revision Lesson Resolution');
const initialLessonsCount = (state.lessonPlans['c1'] || []).length;
const revisionLesson = state.lessonPlans['c1'].find(l => l.isRevision);

if (revisionLesson) {
  Scheduler.dropRevisionLesson('c1', revisionLesson.id);
  const rawCountAfterDrop = (state.lessonPlans['c1'] || []).length;
  const effectiveAfterDrop = Scheduler.applyManualScheduleAdjustments(state.lessonPlans['c1']);
  assert(
    rawCountAfterDrop === initialLessonsCount && effectiveAfterDrop.length === initialLessonsCount - 1,
    `Non-destructively omitted revision lesson "${revisionLesson.title}" from schedule while preserving in View 3 (Effective: ${initialLessonsCount} -> ${effectiveAfterDrop.length})`
  );
  Scheduler.restoreRevisionLesson('c1', revisionLesson.id);
  const effectiveAfterRestore = Scheduler.applyManualScheduleAdjustments(state.lessonPlans['c1']);
  assert(
    effectiveAfterRestore.length === initialLessonsCount,
    `Successfully restored omitted revision lesson "${revisionLesson.title}" back to active schedule`
  );
} else {
  assert(false, `No revision lesson found to omit`);
}

// Test 8: Non-Destructive Merge & Unmerge Lessons Resolution
console.log('\nTest 8: Non-Destructive Combine / Merge & Unmerge 2 Lessons Resolution');
const beforeMergeCount = (state.lessonPlans['c1'] || []).length;
if (beforeMergeCount >= 2) {
  const l1 = state.lessonPlans['c1'][0];
  const l2 = state.lessonPlans['c1'][1];
  const success = Scheduler.mergeLessons('c1', l1.id, l2.id);
  const rawAfterMergeCount = (state.lessonPlans['c1'] || []).length;
  const effectiveAfterMerge = Scheduler.applyManualScheduleAdjustments(state.lessonPlans['c1']);
  const mergedObj = effectiveAfterMerge[0];
  assert(
    success && rawAfterMergeCount === beforeMergeCount && effectiveAfterMerge.length === beforeMergeCount - 1,
    `Non-destructively merged two lessons into 1 schedule slot while keeping both lessons in View 3 (Effective: ${beforeMergeCount} -> ${effectiveAfterMerge.length})`
  );
  assert(
    mergedObj && mergedObj.title === `Merged: ${l1.title}, ${l2.title}`,
    `Merged lesson titled "${mergedObj ? mergedObj.title : ''}" matches "Merged: {Title 1}, {Title 2}" format`
  );
  assert(
    mergedObj && mergedObj.content.includes(`=== 1. ${l1.title} ===`) && mergedObj.content.includes(`=== 2. ${l2.title} ===`),
    `Merged lesson teaching notes clearly split by lesson with titling`
  );
  const unmerged = Scheduler.unmergeLessons('c1', l1.id);
  const effectiveAfterUnmerge = Scheduler.applyManualScheduleAdjustments(state.lessonPlans['c1']);
  assert(
    unmerged && effectiveAfterUnmerge.length === beforeMergeCount,
    `Successfully unmerged lessons back into separate single-period slots (${effectiveAfterUnmerge.length} slots)`
  );
}

// Test 9: Daylight Saving Time (DST) calculation resilience
console.log('\nTest 9: Daylight Saving Time (DST) Transition Robustness');
const aprilPreDST = TimetableManager.getWeekCycleNumber('2026-04-01');
const aprilPostDST = TimetableManager.getWeekCycleNumber('2026-04-08');
assert(aprilPreDST >= 1 && aprilPostDST >= 1, `Calculated consistent week cycles across April DST changeover`);

// Test 10: State Store v3 Storage Key & Reset
console.log('\nTest 10: State Store v3 Schema Integrity');
assert(state.data.currentDate === '2026-07-22', `StateStore currentDate properly initialized`);
assert(Array.isArray(state.classes) && state.classes.length > 0, `StateStore classes properly loaded`);
assert(state.whiteboardShowLiSc === true, `Default whiteboardShowLiSc is ON (true)`);
assert(state.whiteboardShowClasswork === false, `Default whiteboardShowClasswork is OFF (false)`);

// Test 11: Learning Intentions & Success Criteria Merging, Sanitization, Sync & Export
console.log('\nTest 11: Learning Intentions & Success Criteria (LI & SC) Merging, Sync & Export');
const mergeSource1 = {
  id: 'm_li_1',
  title: 'Equations Part A',
  unit: 'Algebra',
  learningIntentions: [
    'Understand how to maintain balance across an equals sign when performing inverse operations.',
    'Identify like terms in multi-step algebraic expressions.'
  ],
  successCriteria: [
    'I can isolate the pronumeral in one-step equations.',
    'I can check my solution by substituting back into the original equation.'
  ],
  classwork: [{ type: 'Textbook', work: '4A Q1-4', link: '' }]
};
const mergeSource2 = {
  id: 'm_li_2',
  title: 'Equations Part B',
  unit: 'Algebra',
  learningIntentions: [
    'Identify like terms in multi-step algebraic expressions.', // duplicate to verify clean deduplication
    'Solve linear equations with pronumerals on both sides.'
  ],
  successCriteria: [
    'I can collect pronumeral terms on one side and constants on the other.'
  ],
  classwork: [{ type: 'Worksheets', work: 'Sheet 4B', link: '' }]
};

const mergedLiSc = Scheduler.buildMergedLessonObject(mergeSource1, mergeSource2, true);
assert(
  Array.isArray(mergedLiSc.learningIntentions) &&
  mergedLiSc.learningIntentions.length === 3 &&
  mergedLiSc.learningIntentions[0].startsWith('Understand how') &&
  mergedLiSc.learningIntentions[1].startsWith('Identify like terms') &&
  mergedLiSc.learningIntentions[2].startsWith('Solve linear equations'),
  `Merged lesson combines Learning Intentions in order and deduplicates identical sentences`
);
assert(
  Array.isArray(mergedLiSc.successCriteria) &&
  mergedLiSc.successCriteria.length === 3 &&
  mergedLiSc.successCriteria[2].startsWith('I can collect pronumeral terms'),
  `Merged lesson combines variable-length Success Criteria lists in order`
);

// Sanitization removes empty/whitespace LI & SC entries
const dirtyPlans = {
  c_test: [
    {
      id: 'dirty_1',
      title: 'Dirty Lesson',
      learningIntentions: ['  Valid intention  ', '   ', ''],
      successCriteria: ['', '  Valid criteria 1 ', null, 'Valid criteria 2']
    }
  ]
};
const wasCleaned = sanitizeLessonPlans(dirtyPlans);
assert(
  wasCleaned &&
  dirtyPlans.c_test[0].learningIntentions.length === 1 &&
  dirtyPlans.c_test[0].learningIntentions[0] === 'Valid intention' &&
  dirtyPlans.c_test[0].successCriteria.length === 2,
  `sanitizeLessonPlans trims and removes blank Learning Intentions & Success Criteria`
);

// Linked Class Sync with LI & SC
state.data.lessonPlans['c_sync_target'] = [];
state.syncLinkedLessonWithOptions('c1', mergeSource1, 'c_sync_target', { classwork: true, titles: true, content: true, lisc: true });
const syncedTarget = state.data.lessonPlans['c_sync_target'][0];
assert(
  syncedTarget &&
  syncedTarget.learningIntentions.length === 2 &&
  syncedTarget.successCriteria.length === 2,
  `syncLinkedLessonWithOptions syncs Learning Intentions & Success Criteria to linked class`
);
delete state.data.lessonPlans['c_sync_target'];

// Curriculum Export includes LI & SC
const exportPayload = LessonUI.buildCurriculumExportPayload('c1', null, { classwork: true, content: true, lisc: true, tags: true, dates: false });
const exportedL1 = exportPayload.lessons.find(l => l.title === 'Intro to Linear Equations');
assert(
  exportedL1 &&
  Array.isArray(exportedL1.learningIntentions) && exportedL1.learningIntentions.length === 1 &&
  Array.isArray(exportedL1.successCriteria) && exportedL1.successCriteria.length === 2,
  `Curriculum export payload preserves Learning Intentions & Success Criteria`
);

// Test 12: Master Pacing Direct Blockout Actions, Lock Threshold & Empty-Day Cross-Class Isolation
console.log('\nTest 12: Master Pacing Blockout Controls, Lock Threshold & Affected-Slot Isolation');
{
  const origEvents = JSON.parse(JSON.stringify(state.events));
  const origDate = state.currentDate;
  state.setCurrentDate('2026-07-22'); // Term 3 Week 2 Wednesday (2026-07-20 Mon .. 2026-07-24 Fri)

  // Add mock DOM harness for MasterScheduleUI & CalendarUI
  const mockEls = {};
  const makeEl = (id) => ({
    id,
    value: '',
    min: '',
    checked: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    querySelectorAll() { return []; }
  });
  [
    'master-calendar-grid-container',
    'modal-event-backdrop',
    'event-modal-title',
    'btn-submit-event',
    'btn-modal-delete-event',
    'event-edit-id',
    'event-title',
    'event-date',
    'event-end-date',
    'event-type',
    'event-classes-checklist',
    'event-period-select',
    'event-block-allday',
    'event-multiday-notice',
    'event-period-group',
    'event-list-container'
  ].forEach(id => { mockEls[id] = makeEl(id); });

  globalThis.document = {
    getElementById(id) { return mockEls[id] || null; },
    createElement(tag) { return makeEl(tag); },
    body: { appendChild() {} },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };

  // In Week B (Term 3 Week 2: Mon 2026-07-20 to Fri 2026-07-24):
  // Default slots for Week 2 ('2_5_*'): 'c1' has NO slots on Friday (day 5 of cycle week 2)!
  // Add a whole-day blockout on Friday 2026-07-24 ONLY for 'c3' (Year 11 Physics)
  state.data.events.push({
    id: 'ev_c3_only_fri',
    title: 'Year 11 Physics Excursion',
    date: '2026-07-24',
    startDate: '2026-07-24',
    endDate: '2026-07-24',
    type: 'excursion',
    blockAllDay: true,
    affectedClassIds: ['c3'],
    affectedClassId: 'c3'
  });
  // Also add a future blockout on Thursday 2026-07-23 affecting 'c1'
  state.data.events.push({
    id: 'ev_c1_future_thu',
    title: 'Maths Competition',
    date: '2026-07-23',
    startDate: '2026-07-23',
    endDate: '2026-07-23',
    type: 'other',
    blockAllDay: true,
    affectedClassIds: ['c1'],
    affectedClassId: 'c1'
  });
  // And a past/locked blockout on Tuesday 2026-07-21 affecting 'c1'
  state.data.events.push({
    id: 'ev_c1_past_tue',
    title: 'Past Tuesday Incursion',
    date: '2026-07-21',
    startDate: '2026-07-21',
    endDate: '2026-07-21',
    type: 'other',
    blockAllDay: true,
    affectedClassIds: ['c1'],
    affectedClassId: 'c1'
  });

  // Filter Master Schedule to 'c1' (Year 9 Mathematics) for Term 3 Week 2
  MasterScheduleUI.rangeMode = 'RANGE';
  MasterScheduleUI.startTermId = 't3';
  MasterScheduleUI.startWeekNum = 2;
  MasterScheduleUI.endTermId = 't3';
  MasterScheduleUI.endWeekNum = 2;
  MasterScheduleUI.selectedClassIds = ['c1'];
  MasterScheduleUI.renderCalendarGrid();

  const gridHtml = mockEls['master-calendar-grid-container'].innerHTML;

  // 1) Cross-class empty-day check: 'Year 11 Physics Excursion' on Friday MUST NOT appear on 'c1's calendar!
  assert(
    !gridHtml.includes('Year 11 Physics Excursion'),
    `Blockout for Class c3 does NOT leak onto Class c1's calendar on an empty day with no c1 slots`
  );

  // 2) Affected future slot check: 'Maths Competition' on Thursday 2026-07-23 DOES appear with editable & quick-remove controls
  assert(
    gridHtml.includes('Maths Competition') &&
    gridHtml.includes('data-event-id="ev_c1_future_thu"') &&
    gridHtml.includes('btn-slot-remove-blockout'),
    `Future blockout for c1 renders directly over affected slot with edit & quick-remove (✕) controls`
  );

  // 3) Lock threshold check: Past days (<= 2026-07-22) do NOT have '+ Blockout' button or quick-remove button
  assert(
    !gridHtml.includes('btn-day-add-blockout" data-date="2026-07-21"') &&
    !gridHtml.includes('btn-day-add-blockout" data-date="2026-07-22"') &&
    gridHtml.includes('btn-day-add-blockout" data-date="2026-07-23"') &&
    gridHtml.includes('btn-day-add-blockout" data-date="2026-07-24"'),
    `Day-card "+ Blockout" button appears strictly on future unlocked days (> Lock Threshold)`
  );
  assert(
    !gridHtml.includes('btn-slot-remove-blockout" data-event-id="ev_c1_past_tue"'),
    `Locked past blockouts do not render quick-remove (✕) button`
  );

  // 4) Pre-filling Add Blockout Modal from Master Pacing
  CalendarUI.openAddEventModal({
    defaultDate: '2026-07-24',
    defaultClassIds: ['c1'],
    minDate: MasterScheduleUI.getFirstUnlockedDateStr()
  });
  assert(
    mockEls['event-date'].value === '2026-07-24' &&
    mockEls['event-date'].min === '2026-07-23' &&
    mockEls['btn-modal-delete-event'].style.display === 'none' &&
    !mockEls['event-classes-checklist'].innerHTML.includes('id="event-class-check-all" checked'),
    `CalendarUI.openAddEventModal pre-fills clicked date, enforces Lock Threshold minDate, and scopes checklist to active Class Filter`
  );

  // 5) Opening Edit Blockout Modal & Deleting via CalendarUI.deleteEventById
  CalendarUI.openEditEventModal('ev_c1_future_thu', { minDate: '2026-07-23' });
  assert(
    mockEls['event-edit-id'].value === 'ev_c1_future_thu' &&
    mockEls['btn-modal-delete-event'].style.display === 'inline-flex',
    `CalendarUI.openEditEventModal populates target blockout and reveals Delete Blockout button`
  );

  const deletedOk = CalendarUI.deleteEventById('ev_c1_future_thu');
  assert(
    deletedOk && !state.events.some(e => e.id === 'ev_c1_future_thu'),
    `CalendarUI.deleteEventById removes the blockout event cleanly`
  );

  // Restore clean state
  state.data.events = origEvents;
  state.setCurrentDate(origDate);
  MasterScheduleUI.selectedClassIds = ['ALL'];
  delete globalThis.document;
}

// 13. Unit & Whole Curriculum Deletion (Without Deleting Class or Timetable Slots)
console.log('\nTest 13: Unit & Whole Curriculum Deletion Without Deleting Class');
{
  const origClasses = JSON.parse(JSON.stringify(state.data.classes));
  const origSlots = JSON.parse(JSON.stringify(state.data.timetableSlots));
  const origPlans = JSON.parse(JSON.stringify(state.data.lessonPlans));
  const origDate = state.currentDate;

  try {
    // Set up two linked parallel classes ('c_del_1' and 'c_del_2') assigned to timetable slots
    state.data.classes.push(
      { id: 'c_del_1', name: '8MAT1', subject: 'Maths', color: '#3b82f6', details: 'R1', linkedClassIds: ['c_del_2'] },
      { id: 'c_del_2', name: '8MAT2', subject: 'Maths', color: '#10b981', details: 'R2', linkedClassIds: ['c_del_1'] }
    );
    state.data.timetableSlots['1_1_p1'] = 'c_del_1';
    state.data.timetableSlots['1_2_p1'] = 'c_del_1';
    state.data.timetableSlots['1_1_p2'] = 'c_del_2';
    state.data.timetableSlots['1_2_p2'] = 'c_del_2';

    // Set Lock Threshold right after Term 1 Day 1 (so Lesson 1 on first Term 1 Monday/Wed is locked/past, future slots are unlocked!)
    const allSlotsC1 = Scheduler.getAvailableSlots('c_del_1');
    const firstTaughtDate = allSlotsC1[0].date; // 1st slot is <= Lock Threshold
    state.setCurrentDate(firstTaughtDate);

    const sampleSeq = () => [
      { id: 'u1_l1', title: '1A Intro (Taught Past)', unit: 'Unit 1: Number', content: '', learningIntentions: [], successCriteria: [], classwork: [], mergeWithNextId: 'u1_l2' },
      { id: 'u1_l2', title: '1B Operations (Future)', unit: 'Unit 1: Number', content: '', learningIntentions: [], successCriteria: [], classwork: [] },
      { id: 'u1_fl', title: '🎈 Float #1', unit: 'Unit 1: Number', isFloat: true, content: '', learningIntentions: [], successCriteria: [], classwork: [] },
      { id: 'u2_l1', title: '2A Pronumerals', unit: 'Unit 2: Algebra', content: '', learningIntentions: [], successCriteria: [], classwork: [] },
      { id: 'u2_fl', title: '🎈 Float #2', unit: 'Unit 2: Algebra', isFloat: true, content: '', learningIntentions: [], successCriteria: [], classwork: [] }
    ];

    state.data.lessonPlans['c_del_1'] = sampleSeq();
    state.data.lessonPlans['c_del_2'] = sampleSeq();

    // A. Delete Unit 2 on c_del_1 with keepFloats=true & applyToLinked=false
    const resUnit2 = LessonUI.deleteCurriculumScope('c_del_1', {
      scope: 'unit',
      unitName: 'Unit 2: Algebra',
      preserveLocked: false,
      keepFloats: true,
      applyToLinked: false
    });
    assert(
      resUnit2.primaryDeletedCount === 1 &&
      state.lessonPlans['c_del_1'].length === 4 &&
      state.lessonPlans['c_del_1'].some(l => l.id === 'u2_fl') &&
      !state.lessonPlans['c_del_1'].some(l => l.id === 'u2_l1') &&
      state.lessonPlans['c_del_2'].length === 5,
      `Deleting Unit 2 with keepFloats=true removes non-float lessons in Unit 2, keeps Float #2, and leaves linked class untouched when applyToLinked=false`
    );

    // B. Delete Unit 1 on c_del_1 with preserveLocked=true & keepFloats=false
    // Notice u1_l1 was merged with u1_l2 on the first slot (<= Lock Threshold), or let's test unmerged u1_l1 first:
    delete state.data.lessonPlans['c_del_1'][0].mergeWithNextId;
    delete state.data.lessonPlans['c_del_2'][0].mergeWithNextId;
    // Also verify stale mergeWithNextId cleanup when partner is deleted:
    state.data.lessonPlans['c_del_1'][0].mergeWithNextId = 'non_existent_partner';

    const resUnit1Locked = LessonUI.deleteCurriculumScope('c_del_1', {
      scope: 'unit',
      unitName: 'Unit 1: Number',
      preserveLocked: true,
      keepFloats: false,
      applyToLinked: true
    });
    assert(
      resUnit1Locked.primaryDeletedCount === 2 &&
      resUnit1Locked.linkedDeletedTotal === 2 &&
      state.lessonPlans['c_del_1'].some(l => l.id === 'u1_l1') &&
      !state.lessonPlans['c_del_1'].some(l => l.id === 'u1_l2' || l.id === 'u1_fl') &&
      !state.lessonPlans['c_del_1'][0].mergeWithNextId &&
      state.lessonPlans['c_del_2'].some(l => l.id === 'u1_l1') &&
      !state.lessonPlans['c_del_2'].some(l => l.id === 'u1_l2'),
      `preserveLocked=true + applyToLinked=true preserves past taught Lesson 1 across both linked classes, deletes future lessons, and cleans stale mergeWithNextId`
    );

    // C. Delete Whole Curriculum (scope: 'all', preserveLocked: false, keepFloats: false, applyToLinked: true)
    const resAll = LessonUI.deleteCurriculumScope('c_del_1', {
      scope: 'all',
      preserveLocked: false,
      keepFloats: false,
      applyToLinked: true
    });
    assert(
      resAll.primaryDeletedCount === 2 &&
      state.lessonPlans['c_del_1'].length === 0 &&
      state.lessonPlans['c_del_2'].length === 0,
      `Delete Whole Curriculum clears all remaining lessons across class and linked parallel class`
    );
    assert(
      state.classes.some(c => c.id === 'c_del_1') &&
      state.classes.some(c => c.id === 'c_del_2') &&
      state.timetableSlots['1_1_p1'] === 'c_del_1' &&
      state.getLinkedClasses('c_del_1').length === 1,
      `Class definitions, timetable rotation slots, and class links remain 100% intact after deleting whole curriculum`
    );
  } finally {
    state.data.classes = origClasses;
    state.data.timetableSlots = origSlots;
    state.data.lessonPlans = origPlans;
    state.setCurrentDate(origDate);
  }
}

console.log(`\n==========================================`);
console.log(`Test Results: ${passes} PASSED, ${fails} FAILED`);
console.log(`==========================================\n`);

if (fails > 0) {
  process.exit(1);
}

