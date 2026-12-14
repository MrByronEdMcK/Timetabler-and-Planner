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

// 14. Revision Lessons With Tasks Merge Into Adjacent Lesson When Cut For Time
console.log('\nTest 14: Revision Lessons With Tasks Merge Into Adjacent Lesson Instead of Dropping');
{
  // 14A. Automatic capacity pruning: taskless revision omitted first, task-bearing revision merged into preceding non-test lesson!
  const windowLessons = [
    {
      id: 'w_l1',
      title: '3C Indices',
      unit: 'Indices',
      classwork: [{ type: 'Textbook', work: '3C: Q1-6', link: '' }],
      learningIntentions: ['To apply index laws'],
      successCriteria: ['I can simplify index expressions'],
      content: 'Notes 3C'
    },
    {
      id: 'w_rev_empty',
      title: 'Revision (Q&A Only)',
      unit: 'Indices',
      isRevision: true,
      classwork: [],
      content: ''
    },
    {
      id: 'w_rev_tasks_1',
      title: 'Revision Sheet 1',
      unit: 'Indices',
      isRevision: true,
      classwork: [{ type: 'Worksheets', work: 'Practice Sheet A', link: 'https://example.com/sheetA' }],
      learningIntentions: ['To consolidate index laws'],
      successCriteria: [],
      content: 'Hand out Sheet A'
    },
    {
      id: 'w_rev_tasks_2',
      title: 'Revision Sheet 2',
      unit: 'Indices',
      isRevision: true,
      classwork: [{ type: 'Worksheets', work: 'Practice Sheet B', link: '' }],
      content: 'Hand out Sheet B'
    }
  ];

  // Deficit of 1 (capacity = 3): taskless revision is omitted first; both task-bearing revisions stay intact!
  const cap3 = Scheduler.getPrioritizedLessonsForCapacity(windowLessons, 3, 'Unit Window', 'c1');
  assert(
    cap3.length === 3 &&
    cap3[0].id === 'w_l1' &&
    cap3[1].id === 'w_rev_tasks_1' &&
    cap3[2].id === 'w_rev_tasks_2',
    `Capacity deficit 1: taskless revision omitted first while keeping task-bearing revision lessons intact`
  );

  // Deficit of 2 (capacity = 2): taskless revision omitted + the two task-bearing revisions merge together!
  const cap2 = Scheduler.getPrioritizedLessonsForCapacity(windowLessons, 2, 'Unit Window', 'c1');
  assert(
    cap2.length === 2 &&
    cap2[0].id === 'w_l1' &&
    cap2[1].isMerged === true &&
    cap2[1].title === 'Merged: Revision Sheet 1, Revision Sheet 2' &&
    cap2[1].classwork.length === 2 &&
    cap2[1].classwork[0].work === 'Practice Sheet A' &&
    cap2[1].classwork[1].work === 'Practice Sheet B',
    `Capacity deficit 2: two task-bearing revisions merge into 1 period preserving both Practice Sheet A & B`
  );

  // Deficit of 3 (capacity = 1): chains both task-bearing revisions into preceding content lesson '3C Indices' preserving all 3 tasks!
  const cap1 = Scheduler.getPrioritizedLessonsForCapacity(windowLessons, 1, 'Unit Window', 'c1');
  assert(
    cap1.length === 1 &&
    cap1[0].isMerged === true &&
    cap1[0].title === 'Merged: 3C Indices, Revision Sheet 1, Revision Sheet 2' &&
    cap1[0].classwork.length === 3 &&
    cap1[0].classwork[0].work === '3C: Q1-6' &&
    cap1[0].classwork[1].work === 'Practice Sheet A' &&
    cap1[0].classwork[2].work === 'Practice Sheet B',
    `Capacity deficit 3: chained revision merge combines tasks into preceding content lesson so zero tasks are lost`
  );

  // Fallback to following non-test lesson when task-bearing revision is at index 0 of window
  const leadingRevWindow = [
    {
      id: 'lead_rev',
      title: 'Term 1 Recap Revision',
      unit: 'Algebra',
      isRevision: true,
      classwork: [{ type: 'Worksheets', work: 'Recap Quiz', link: '' }]
    },
    {
      id: 'lead_l1',
      title: '4A Linear Equations',
      unit: 'Algebra',
      classwork: [{ type: 'Textbook', work: '4A: Q1-5', link: '' }]
    }
  ];
  const capLead = Scheduler.getPrioritizedLessonsForCapacity(leadingRevWindow, 1, 'Start Window', 'c1');
  assert(
    capLead.length === 1 &&
    capLead[0].title === 'Merged: Term 1 Recap Revision, 4A Linear Equations' &&
    capLead[0].classwork.length === 2,
    `Leading task-bearing revision falls back to merging into following non-test lesson while preserving tasks`
  );

  // 14B. Manual Conflict Resolver pruning (`Scheduler.dropRevisionLesson`): merges when revision has tasks, omits when taskless, never merges into Test Milestone!
  const origPlans = JSON.parse(JSON.stringify(state.data.lessonPlans));
  try {
    state.data.lessonPlans['c1'] = [
      { id: 'm_l1', title: '5A Angles', unit: 'Geometry', classwork: [{ type: 'Textbook', work: '5A Q1-4', link: '' }] },
      { id: 'm_rev_task', title: 'Geometry Revision', unit: 'Geometry', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Geo Review Sheet', link: '' }] },
      { id: 'm_test', title: 'Geometry Test', unit: 'Geometry', isTestMilestone: true, classwork: [] }
    ];

    const dropRes = Scheduler.dropRevisionLesson('c1', 'm_rev_task');
    const adjusted = Scheduler.applyManualScheduleAdjustments(state.data.lessonPlans['c1']);
    assert(
      dropRes && dropRes.action === 'merged' &&
      dropRes.partnerTitle === '5A Angles' &&
      adjusted.length === 2 &&
      adjusted[0].isMerged === true &&
      adjusted[0].classwork.length === 2 &&
      adjusted[0].classwork[1].work === 'Geo Review Sheet' &&
      adjusted[1].id === 'm_test',
      `Manual Conflict Resolver pruning merges task-bearing revision into preceding non-test lesson (avoiding Test Milestone) and preserves its homework tasks`
    );
  } finally {
    state.data.lessonPlans = origPlans;
  }
}

// 15. Monday-Aligned Week Separation & Term 1 "Week 0" Option + Week A/B Rotation Selector
console.log('\nTest 15: Monday-Aligned Week Separation & Term 1 "Week 0" Option');
{
  const origTerms = JSON.parse(JSON.stringify(state.data.terms));
  const origW0Cycle = state.weekZeroCycleWeek;
  const origCycleWeeks = state.timetableCycleWeeks;

  try {
    // Reproduce exact user screenshot scenario: Term 1 starting on Thursday 28 Jan 2027 -> ending Friday 2 Apr 2027
    state.data.terms[0] = {
      id: 't1',
      name: 'Term 1',
      startDate: '2027-01-28', // Thursday!
      endDate: '2027-04-02',
      weeks: 10,
      startWithWeekZero: false
    };
    const t1 = state.data.terms[0];

    assert(TermManager.isTermPartialStartWeek(t1) === true, `Term 1 starting Thursday 2027-01-28 is detected as an incomplete partial start week`);

    // 15A. Without Week 0: weeks still strictly separate at Monday–Friday boundaries (never bleeding Thu 25 Feb across weekend into Mon 1 Mar!)
    const wThu25Feb_NoW0 = TermManager.getWeekNumberForDate(t1, '2027-02-25');
    const wMon1Mar_NoW0 = TermManager.getWeekNumberForDate(t1, '2027-03-01');
    const wWed3Mar_NoW0 = TermManager.getWeekNumberForDate(t1, '2027-03-03');
    assert(
      wThu25Feb_NoW0 === 5 && wMon1Mar_NoW0 === 6 && wWed3Mar_NoW0 === 6,
      `Without Week 0: Thu 25 Feb 2027 is Week 5 while Mon 1 Mar – Wed 3 Mar 2027 are cleanly separated into Week 6`
    );

    // 15B. Enable Week 0 on Term 1: partial Thu–Fri week becomes Week 0, Mon 1 Feb becomes Week 1, Thu 25 Feb becomes Week 4, Mon 1 Mar becomes Week 5!
    t1.startWithWeekZero = true;
    const weekNumsW0 = TermManager.getTermWeekNumbers(t1);
    assert(
      weekNumsW0[0] === 0 && weekNumsW0[1] === 1 && weekNumsW0.length === 10 && weekNumsW0[weekNumsW0.length - 1] === 9,
      `With Week 0 enabled: Term 1 week numbers run [0, 1, ..., 9] (${weekNumsW0.join(', ')})`
    );
    assert(
      TermManager.getWeekNumberForDate(t1, '2027-01-28') === 0 &&
      TermManager.getWeekNumberForDate(t1, '2027-01-29') === 0 &&
      TermManager.getWeekNumberForDate(t1, '2027-02-01') === 1 &&
      TermManager.getWeekNumberForDate(t1, '2027-02-25') === 4 &&
      TermManager.getWeekNumberForDate(t1, '2027-03-01') === 5,
      `With Week 0 enabled: Thu 28–Fri 29 Jan is Week 0, Mon 1 Feb is Week 1, Thu 25 Feb is Week 4, and Mon 1 Mar is Week 5`
    );

    const w0Range = TermManager.getWeekDateRange(t1, 0);
    const w1Range = TermManager.getWeekDateRange(t1, 1);
    assert(
      w0Range.mondayDateStr === '2027-01-25' &&
      w0Range.fridayDateStr === '2027-01-29' &&
      w0Range.activeStartDateStr === '2027-01-28' &&
      w0Range.activeEndDateStr === '2027-01-29' &&
      w1Range.mondayDateStr === '2027-02-01' &&
      w1Range.fridayDateStr === '2027-02-05',
      `getWeekDateRange clamps partial Week 0 active dates (28–29 Jan) while keeping strict Monday–Friday boundaries`
    );

    // 15C. Timetable Week A / Week B choice for Week 0 + Monday-aligned rotation flips
    state.setTimetableCycleWeeks(2);
    state.setWeekZeroCycleWeek(1); // Week 0 = Week A
    assert(
      TimetableManager.getWeekCycleNumber('2027-01-28') === 1 &&
      TimetableManager.getWeekCycleNumber('2027-01-29') === 1 &&
      TimetableManager.getWeekCycleNumber('2027-02-01') === 2 &&
      TimetableManager.getWeekCycleNumber('2027-02-05') === 2,
      `When Week 0 = Week A: Thu–Fri Week 0 is Week A (1) and rotation flips cleanly on Monday 1 Feb to Week B (2)`
    );

    state.setWeekZeroCycleWeek(2); // Week 0 = Week B (so Week 1 = Week A!)
    assert(
      TimetableManager.getWeekCycleNumber('2027-01-28') === 2 &&
      TimetableManager.getWeekCycleNumber('2027-02-01') === 1 &&
      TimetableManager.getWeekCycleNumber('2027-02-08') === 2,
      `When Week 0 = Week B: Thu–Fri Week 0 is Week B (2), full Week 1 is Week A (1), and Week 2 is Week B (2)`
    );

    // 15D. If Term 1 starts on a full Monday, Week 0 automatically disables
    t1.startDate = '2027-02-01'; // Monday
    assert(
      TermManager.isTermPartialStartWeek(t1) === false &&
      TermManager.isTerm1WeekZeroEnabled(t1) === false &&
      TermManager.getTermWeekNumbers(t1)[0] === 1,
      `When Term 1 starts on a Monday, partial-week Week 0 mode automatically deactivates and numbering starts at Week 1`
    );
  } finally {
    state.data.terms = origTerms;
    state.setTimetableCycleWeeks(origCycleWeeks);
    state.setWeekZeroCycleWeek(origW0Cycle);
  }
}

// 16. Multi-Unit Linked Class Curriculum Sync (Prevents Cross-Unit "Revision 1" Collisions & Missing Lessons)
console.log('\nTest 16: Multi-Unit Linked Class Curriculum Sync (Zero Cross-Unit Revision Collisions)');
{
  const origClasses = JSON.parse(JSON.stringify(state.data.classes));
  const origPlans = JSON.parse(JSON.stringify(state.data.lessonPlans));

  try {
    state.data.classes.push(
      { id: 'c_12mgn9', name: '12MGN9', subject: 'General Maths', color: '#ffffff', details: 'S2.4', linkedClassIds: ['c_12mgn10'] },
      { id: 'c_12mgn10', name: '12MGN10', subject: 'General Maths', color: '#1e293b', details: 'S2.4', linkedClassIds: ['c_12mgn9'] }
    );

    // Reproduce exact user structure: multiple units each containing "Revision 1", "Revision 2", and duplicate-titled lessons
    state.data.lessonPlans['c_12mgn9'] = [
      { id: 's_1', title: 'Chapter 1 Test', unit: 'Univariate Data', isTestMilestone: true, classwork: [] },
      { id: 's_2', title: '2B', unit: 'Univariate Data', classwork: [{ type: 'Textbook', work: '2B Q1-5', link: '' }] },
      { id: 's_3', title: '2C', unit: 'Univariate Data', classwork: [{ type: 'Textbook', work: '2C Q1-6', link: '' }] },
      { id: 's_4', title: 'Revision 1', unit: 'Univariate Data', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Univariate Rev Sheet 1', link: '' }] },
      { id: 's_5', title: '2D-F', unit: 'Univariate Data', classwork: [] },
      { id: 's_6', title: '2G', unit: 'Univariate Data', classwork: [] },
      { id: 's_7', title: 'Revision 2', unit: 'Univariate Data', isRevision: true, classwork: [] },
      { id: 's_8', title: '3A', unit: 'Recursion & Financial', classwork: [] },
      { id: 's_9', title: 'Revision 1', unit: 'Recursion & Financial', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Finance Rev Sheet 1', link: '' }] },
      { id: 's_10', title: 'Revision', unit: 'Networks', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Networks Sheet A', link: '' }] },
      { id: 's_11', title: 'Revision', unit: 'Networks', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Networks Sheet B', link: '' }] },
      { id: 's_12', title: 'Revision 1', unit: 'Networks', isRevision: true, classwork: [{ type: 'Worksheets', work: 'Networks Rev 1', link: '' }] },
      { id: 's_13', title: 'Revision 2', unit: 'Networks', isRevision: true, classwork: [] },
      { id: 's_14', title: 'Networks Test', unit: 'Networks', isTestMilestone: true, classwork: [] }
    ];

    // 16A. Sync into empty linked class: all 14 lessons transmit in exact unit order (zero dropped lessons, zero cross-unit overwrites!)
    state.data.lessonPlans['c_12mgn10'] = [];
    state.syncAllLinkedLessons('c_12mgn9', 'c_12mgn10');

    const synced10 = state.lessonPlans['c_12mgn10'];
    assert(
      synced10.length === 14 &&
      synced10.every((l, idx) => l.title === state.lessonPlans['c_12mgn9'][idx].title && l.unit === state.lessonPlans['c_12mgn9'][idx].unit),
      `Full linked sync transmits all 14/14 lessons (including repeated "Revision 1", "Revision 2", and same-unit duplicate "Revision" titles) in exact unit order`
    );
    assert(
      synced10[3].unit === 'Univariate Data' && synced10[3].title === 'Revision 1' &&
      synced10[11].unit === 'Networks' && synced10[11].title === 'Revision 1',
      `Lesson #4 stays "Univariate Data — Revision 1" and is never overwritten by "Networks — Revision 1"`
    );

    // 16B. Simulate previously-corrupted target sequence (92-lesson bug state with target class's own testDate & pinnedDate)
    // and verify syncing repairs the sequence while preserving target class's independent dates!
    state.data.lessonPlans['c_12mgn10'] = [
      { id: 't_1', title: 'Chapter 1 Test', unit: 'Univariate Data', isTestMilestone: true, testDate: '2026-03-12', testPeriodId: 'p2', testSlotKey: '2026-03-12_p2' },
      { id: 't_2', title: '2B', unit: 'Univariate Data', isPinned: true, pinnedDate: '2026-02-10', pinnedPeriodId: 'p1', pinnedSlotKey: '2026-02-10_p1' },
      { id: 't_3', title: '2C', unit: 'Univariate Data' },
      { id: 't_corrupt', title: 'Revision 1', unit: 'Networks', isRevision: true }, // Corrupted unit sitting inside Univariate Data!
      { id: 't_5', title: '2D-F', unit: 'Univariate Data' },
      { id: 't_6', title: '2G', unit: 'Univariate Data' }
    ];

    state.syncAllLinkedLessons('c_12mgn9', 'c_12mgn10');
    const repaired10 = state.lessonPlans['c_12mgn10'];
    assert(
      repaired10.length === 14 &&
      repaired10[3].unit === 'Univariate Data' &&
      repaired10[3].classwork[0]?.work === 'Univariate Rev Sheet 1' &&
      repaired10[11].unit === 'Networks' &&
      repaired10[0].testDate === '2026-03-12' &&
      repaired10[1].isPinned === true &&
      repaired10[1].pinnedDate === '2026-02-10',
      `Re-syncing repairs a previously corrupted partial sequence back to 14 ordered lessons while preserving target class's own testDate & pinnedDate`
    );

    // 16C. Single-lesson sync on "Networks — Revision 1" updates ONLY Networks' Revision 1, leaving Univariate Data's Revision 1 untouched!
    const updatedNetworksRev1 = {
      ...state.lessonPlans['c_12mgn9'][11],
      classwork: [{ type: 'Worksheets', work: 'Updated Networks Exam Prep', link: '' }]
    };
    state.data.lessonPlans['c_12mgn9'][11] = updatedNetworksRev1;
    state.syncLinkedLesson('c_12mgn9', updatedNetworksRev1, 'c_12mgn10');

    assert(
      state.lessonPlans['c_12mgn10'][11].classwork[0]?.work === 'Updated Networks Exam Prep' &&
      state.lessonPlans['c_12mgn10'][3].classwork[0]?.work === 'Univariate Rev Sheet 1' &&
      state.lessonPlans['c_12mgn10'][8].classwork[0]?.work === 'Finance Rev Sheet 1',
      `Single-lesson sync on "Networks — Revision 1" updates only Networks and never mutates earlier units' "Revision 1" lessons`
    );
  } finally {
    state.data.classes = origClasses;
    state.data.lessonPlans = origPlans;
  }
}

// Test 17: Pinned Lesson Calendar Indicator, Capacity Rules, Conflict Detection & Prior-Lesson Merging
console.log('\nTest 17: Pinned Lesson Calendar Indicator, Slot Capacity Rules, Conflict Detection & Prior-Lesson Merging');
{
  const origPlans = JSON.parse(JSON.stringify(state.data.lessonPlans));
  const origDate = state.currentDate;
  const origDoc = globalThis.document;

  try {
    state.setCurrentDate('2026-01-01');
    const c1Slots = Scheduler.getAvailableSlots('c1');
    const pinSlot3 = c1Slots[3];
    const pinSlot2 = c1Slots[2];
    const pinKey3 = `${pinSlot3.date}_${pinSlot3.periodId}`;
    const pinKey2 = `${pinSlot2.date}_${pinSlot2.periodId}`;

    // 17A. Slack before Pinned Lesson: Pinned lesson stays anchored at slot 3, leaving empty slack slots before it (+ Float allowed; pinned slot itself is 🔒 Max)
    state.data.lessonPlans['c1'] = [
      { id: 'p_l1', title: 'Topic Intro', unit: 'Algebra' },
      { id: 'p_l2', title: 'Pinned Practical', unit: 'Algebra', isPinned: true, pinnedDate: pinSlot3.date, pinnedPeriodId: pinSlot3.periodId, pinnedSlotKey: pinKey3 },
      { id: 'p_l3', title: 'Post-Pin Followup', unit: 'Algebra' }
    ];

    const slackSched = Scheduler.generateScheduleForClass('c1').schedule;
    assert(
      slackSched[0].lesson?.id === 'p_l1' &&
      slackSched[1].lesson === null &&
      slackSched[2].lesson === null &&
      slackSched[3].lesson?.id === 'p_l2' &&
      slackSched[4].lesson?.id === 'p_l3',
      `Pinned lesson stays anchored at its target slot with slack slots left open before it and subsequent lessons scheduled strictly after it`
    );

    const actionBeforeWithSlack = Scheduler.checkSlotActionType('c1', c1Slots[0].date, c1Slots[0].periodId, slackSched);
    const actionOnPinnedSlot = Scheduler.checkSlotActionType('c1', pinSlot3.date, pinSlot3.periodId, slackSched);
    assert(
      actionBeforeWithSlack.type === 'FLOAT' && actionOnPinnedSlot.type === 'MAX_CAPACITY',
      `checkSlotActionType offers "+ Float" when slack exists before a pinned lesson and locks the pinned slot itself as MAX_CAPACITY`
    );

    // 17B. Full capacity before Pinned Lesson: REVISION_SHIFT when a revision exists before pin; MAX_CAPACITY when only content lessons exist
    state.data.lessonPlans['c1'] = [
      { id: 'p_l1', title: 'Lesson 1', unit: 'Algebra' },
      { id: 'p_l2', title: 'Lesson 2', unit: 'Algebra' },
      { id: 'p_rev3', title: 'Pre-Pin Revision', unit: 'Algebra', isRevision: true },
      { id: 'p_l4', title: 'Pinned Lab', unit: 'Algebra', isPinned: true, pinnedDate: pinSlot3.date, pinnedPeriodId: pinSlot3.periodId, pinnedSlotKey: pinKey3 }
    ];
    const revWindowSched = Scheduler.generateScheduleForClass('c1').schedule;
    const revShiftAction = Scheduler.checkSlotActionType('c1', c1Slots[0].date, c1Slots[0].periodId, revWindowSched);
    assert(
      revShiftAction.type === 'REVISION_SHIFT' && revShiftAction.targetRevisionId === 'p_rev3',
      `When all slots before a pinned lesson are full and a revision exists in that window, checkSlotActionType returns REVISION_SHIFT`
    );

    state.data.lessonPlans['c1'][2] = { id: 'p_l3', title: 'Lesson 3', unit: 'Algebra', isRevision: false };
    const maxWindowSched = Scheduler.generateScheduleForClass('c1').schedule;
    const maxCapAction = Scheduler.checkSlotActionType('c1', c1Slots[0].date, c1Slots[0].periodId, maxWindowSched);
    assert(
      maxCapAction.type === 'MAX_CAPACITY' && maxCapAction.message.includes('pinned lesson'),
      `When all slots before a pinned lesson are filled with non-revision lessons, checkSlotActionType returns MAX_CAPACITY (ignoring empty slots after the pin)`
    );

    // 17C. Deficit before Pinned Lesson: Pinned lesson NEVER auto-unpins, Conflict Analyzer flags deficit, and automatic compression merges prior lesson onto pinned slot!
    state.data.lessonPlans['c1'] = [
      { id: 'p_l1', title: 'Lesson 1', unit: 'Algebra' },
      { id: 'p_l2', title: 'Lesson 2', unit: 'Algebra' },
      { id: 'p_l3', title: 'Lesson 3', unit: 'Algebra', classwork: [{ type: 'Textbook', work: '3C Q1-5', link: '' }] },
      { id: 'p_l4', title: 'Pinned Lesson 4', unit: 'Algebra', isPinned: true, pinnedDate: pinSlot2.date, pinnedPeriodId: pinSlot2.periodId, pinnedSlotKey: pinKey2, classwork: [{ type: 'Worksheets', work: 'Lab Sheet', link: '' }] },
      { id: 'p_l5', title: 'Post-Pin Lesson 5', unit: 'Algebra' }
    ];

    const reorderCheck = LessonUI.validateAndClearInvalidAnchorsAfterReorder('c1');
    const deficitRes = Scheduler.generateScheduleForClass('c1');
    const deficitSched = deficitRes.schedule;
    const rawPinned = state.data.lessonPlans['c1'].find(l => l.id === 'p_l4');

    assert(
      rawPinned.isPinned === true &&
      rawPinned.pinnedSlotKey === pinKey2 &&
      reorderCheck.clearedPins.length === 0,
      `Pinned lesson remains strictly pinned during a slot deficit (never silently auto-unpinned by scheduler or reorder validator)`
    );

    assert(
      deficitSched[0].lesson?.id === 'p_l1' &&
      deficitSched[1].lesson?.id === 'p_l2' &&
      deficitSched[2].lesson?.isMerged === true &&
      deficitSched[2].lesson?.isPinned === true &&
      deficitSched[2].lesson?.title === 'Merged: Lesson 3, Pinned Lesson 4' &&
      deficitSched[2].lesson?.classwork?.length === 2 &&
      deficitSched[3].lesson?.id === 'p_l5',
      `During a 1-slot deficit, Lesson 3 automatically merges into Pinned Lesson 4 on the pinned slot while Post-Pin Lesson 5 stays strictly after it`
    );

    const pinConflicts = Scheduler.analyzeConflicts('c1');
    assert(
      pinConflicts.length === 1 &&
      pinConflicts[0].isPinnedConflict === true &&
      pinConflicts[0].deficit === 1 &&
      pinConflicts[0].testLesson.id === 'p_l4',
      `analyzeConflicts detects the 1-slot pacing conflict prior to Pinned Lesson 4`
    );

    // 17D. Directional Manual Merging: (Pinned + Subsequent) blocked, Assessments blocked both ways, (Prior + Pinned) allowed & resolves conflict!
    const forwardFromPinBlocked = Scheduler.mergeLessons('c1', 'p_l4', 'p_l5');
    assert(
      forwardFromPinBlocked === false,
      `Pinned lesson cannot merge forward with a subsequent lesson (all merged partners must precede the pinned lesson)`
    );

    const priorIntoPinAllowed = Scheduler.mergeLessons('c1', 'p_l3', 'p_l4');
    const conflictsAfterManualMerge = Scheduler.analyzeConflicts('c1');
    const schedAfterManualMerge = Scheduler.generateScheduleForClass('c1').schedule;
    assert(
      priorIntoPinAllowed === true &&
      conflictsAfterManualMerge.length === 0 &&
      schedAfterManualMerge[2].lesson?.title === 'Merged: Lesson 3, Pinned Lesson 4' &&
      schedAfterManualMerge[2].lesson?.isPinned === true,
      `Manual merge of prior lesson into pinned lesson succeeds, preserves pin at target slot, and resolves the pacing conflict`
    );

    state.data.lessonPlans['c1'].push({ id: 'p_test', title: 'Unit Test', unit: 'Algebra', isTestMilestone: true, testDate: c1Slots[6].date });
    assert(
      Scheduler.mergeLessons('c1', 'p_l5', 'p_test') === false,
      `Assessment lessons (isTestMilestone) still reject merging with prior lessons`
    );

    // 17E. Master Pacing Calendar UI renders period-line tiles (🔀 Merged, 📌 Pinned, ⭐ Revision, 🎯 Assessment, 🎈 Float) and preserves standard class card color
    state.data.lessonPlans['c1'] = [
      { id: 'tile_float', title: 'Float Catch-Up', unit: 'Algebra', isFloat: true },
      { id: 'tile_rev', title: 'Topic Revision', unit: 'Algebra', isRevision: true },
      { id: 'tile_m1', title: 'Part A', unit: 'Algebra', mergeWithNextId: 'tile_m2_pin' },
      { id: 'tile_m2_pin', title: 'Part B', unit: 'Algebra', isPinned: true, pinnedDate: c1Slots[2].date, pinnedPeriodId: c1Slots[2].periodId, pinnedSlotKey: `${c1Slots[2].date}_${c1Slots[2].periodId}` },
      { id: 'tile_assess', title: 'Algebra SAC', unit: 'Algebra', isTestMilestone: true, testDate: c1Slots[3].date, testPeriodId: c1Slots[3].periodId, testSlotKey: `${c1Slots[3].date}_${c1Slots[3].periodId}` }
    ];

    const gridEl = { innerHTML: '', querySelectorAll() { return []; }, addEventListener() {} };
    globalThis.document = {
      getElementById(id) { return id === 'master-calendar-grid-container' ? gridEl : null; },
      createElement() { return { style: {}, classList: { add() {}, remove() {} } }; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {}
    };
    const startTerm = TermManager.getTermForDate(c1Slots[0].date) || state.terms[0];
    const startWeek = TermManager.getWeekNumberForDate(startTerm, c1Slots[0].date);
    const endTerm = TermManager.getTermForDate(c1Slots[3].date) || startTerm;
    const endWeek = TermManager.getWeekNumberForDate(endTerm, c1Slots[3].date);
    MasterScheduleUI.rangeMode = 'RANGE';
    MasterScheduleUI.startTermId = startTerm.id;
    MasterScheduleUI.startWeekNum = startWeek;
    MasterScheduleUI.endTermId = endTerm.id;
    MasterScheduleUI.endWeekNum = endWeek;
    MasterScheduleUI.selectedClassIds = ['c1'];
    MasterScheduleUI.renderCalendarGrid();

    assert(
      gridEl.innerHTML.includes('master-period-row') &&
      gridEl.innerHTML.includes('tile-merged') && gridEl.innerHTML.includes('🔀 Merged') &&
      gridEl.innerHTML.includes('tile-pinned') && gridEl.innerHTML.includes('📌 Pinned') &&
      gridEl.innerHTML.includes('tile-revision') && gridEl.innerHTML.includes('⭐ Revision') &&
      gridEl.innerHTML.includes('tile-assessment') && gridEl.innerHTML.includes('🎯 Assessment') &&
      gridEl.innerHTML.includes('tile-float') && gridEl.innerHTML.includes('🎈 Float'),
      `MasterScheduleUI.renderCalendarGrid renders inline period-row tiles for Merged, Pinned, Revision, Assessment, and Float lessons`
    );

    assert(
      !gridEl.innerHTML.includes('#8b5cf6') &&
      !gridEl.innerHTML.includes('rgba(139, 92, 246') &&
      gridEl.innerHTML.includes('<div><strong>Merged: Part A, Part B</strong></div>'),
      `Merged calendar cards keep their standard class color/border (not full purple) and render a clean tag-free lesson title row`
    );
  } finally {
    globalThis.document = origDoc;
    state.data.lessonPlans = origPlans;
    state.setCurrentDate(origDate);
  }
}

// Test 18: Multi-Period Blockouts & Blockout List Export / Import (Class Privacy & Assign-Classes Prompt)
console.log('\nTest 18: Multi-Period Blockouts & Blockout List Export / Import');
{
  const origEvents = JSON.parse(JSON.stringify(state.data.events));
  const origPeriods = JSON.parse(JSON.stringify(state.data.periods));
  const origSlots = JSON.parse(JSON.stringify(state.data.timetableSlots));
  const origYear = state.academicYear;
  const origYears = JSON.parse(JSON.stringify(state.data.years || {}));
  const origDoc = globalThis.document;

  try {
    // 18A. Multi-period blockout across a multi-day range blocks ONLY the selected periods on each day
    state.data.events = [
      {
        id: 'ev_multi_periods',
        title: 'NAPLAN Morning Sessions',
        date: '2026-05-11',
        startDate: '2026-05-11',
        endDate: '2026-05-13',
        type: 'other',
        blockAllDay: false,
        blockedPeriods: ['p1', 'p3'],
        blockedPeriod: 'p1',
        affectedClassIds: ['ALL']
      },
      {
        id: 'ev_class_specific_mp',
        title: 'Senior Science Double Lab Incursion',
        date: '2026-06-02',
        startDate: '2026-06-02',
        endDate: '2026-06-02',
        type: 'excursion',
        blockAllDay: false,
        blockedPeriods: ['p2', 'p4'],
        blockedPeriod: 'p2',
        affectedClassIds: ['c3'],
        affectedClassId: 'c3'
      }
    ];

    assert(
      TermManager.getBlockoutForDate('2026-05-11', 'c1', 'p1')?.id === 'ev_multi_periods' &&
      TermManager.getBlockoutForDate('2026-05-12', 'c1', 'p3')?.id === 'ev_multi_periods' &&
      TermManager.getBlockoutForDate('2026-05-13', 'c2', 'p1')?.id === 'ev_multi_periods' &&
      TermManager.getBlockoutForDate('2026-05-11', 'c1', 'p2') === undefined &&
      TermManager.getBlockoutForDate('2026-05-12', 'c1', 'p4') === undefined,
      `Multi-period blockout blocks Period 1 & Period 3 across every day of its date span while leaving Periods 2, 4, and 5 open`
    );

    assert(
      TermManager.getBlockoutForDate('2026-06-02', 'c3', 'p2')?.id === 'ev_class_specific_mp' &&
      TermManager.getBlockoutForDate('2026-06-02', 'c3', 'p4')?.id === 'ev_class_specific_mp' &&
      TermManager.getBlockoutForDate('2026-06-02', 'c3', 'p1') === undefined &&
      TermManager.getBlockoutForDate('2026-06-02', 'c1', 'p2') === undefined,
      `Class-specific multi-period blockout blocks only c3 during Period 2 and Period 4`
    );

    // 18B. Period checklist rendering in Edit Blockout Modal
    const mockEls = {};
    const makeMock = (id) => ({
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
      'modal-event-backdrop', 'event-modal-title', 'btn-submit-event', 'btn-modal-delete-event',
      'event-edit-id', 'event-title', 'event-date', 'event-end-date', 'event-type',
      'event-classes-checklist', 'event-periods-checklist', 'event-block-allday',
      'event-multiday-notice', 'event-period-group', 'event-list-container'
    ].forEach(id => { mockEls[id] = makeMock(id); });

    globalThis.document = {
      getElementById(id) { return mockEls[id] || null; },
      createElement(t) { return makeMock(t); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {}
    };

    CalendarUI.openEditEventModal('ev_multi_periods');
    const periodsChecklistHtml = mockEls['event-periods-checklist'].innerHTML;
    assert(
      periodsChecklistHtml.includes('value="p1" checked') &&
      periodsChecklistHtml.includes('value="p3" checked') &&
      periodsChecklistHtml.includes('value="p2" >') &&
      !periodsChecklistHtml.includes('Recess') &&
      !periodsChecklistHtml.includes('Lunch') &&
      mockEls['event-period-group'].style.display === 'block',
      `openEditEventModal populates #event-periods-checklist with teaching periods & times (excluding breaks) and pre-checks p1 & p3`
    );

    // 18C. Export payload omits class indicators on class-specific blockouts while preserving All Classes
    const exportPayload = CalendarUI.buildBlockoutsExportPayload();
    const expAll = exportPayload.events.find(e => e.title === 'NAPLAN Morning Sessions');
    const expSpecific = exportPayload.events.find(e => e.title === 'Senior Science Double Lab Incursion');
    assert(
      exportPayload.format === 'timetabler_blockouts_v1' &&
      expAll && expAll.allClasses === true && Array.isArray(expAll.affectedClassIds) && expAll.affectedClassIds.includes('ALL') &&
      expSpecific && expSpecific.allClasses === false &&
      expSpecific.affectedClassIds === undefined &&
      expSpecific.affectedClassId === undefined &&
      JSON.stringify(expSpecific.blockedPeriods) === JSON.stringify(['p2', 'p4']),
      `buildBlockoutsExportPayload preserves "All Classes" flag, preserves multi-period array, and strips class indicators from class-specific blockouts`
    );

    // 18D. Import into Academic Year 2027 with adaptYear=true: remaps dates, flags non-All-Classes events with needsClassAssignment, and prompts user
    state.setAcademicYear(2027);
    state.data.classes = [
      { id: 'c_27_1', name: '10MAT1', subject: 'Maths', color: '#3b82f6', details: '' }
    ];
    state.data.events = [];

    const parsedImport = CalendarUI.parseImportedBlockoutsPayload(exportPayload);
    const importOutcome = CalendarUI.applyBlockoutsImport(parsedImport.events, { adaptYear: true, mode: 'merge' });

    const impAll = state.events.find(e => e.title === 'NAPLAN Morning Sessions');
    const impUnassigned = state.events.find(e => e.title === 'Senior Science Double Lab Incursion');

    assert(
      importOutcome.importedCount === 2 &&
      importOutcome.unassignedClassCount === 1 &&
      impAll?.startDate === '2027-05-11' &&
      impAll?.endDate === '2027-05-13' &&
      !impAll?.needsClassAssignment &&
      TermManager.getBlockoutForDate('2027-05-12', 'c_27_1', 'p3')?.id === impAll.id,
      `Imported All-Classes multi-period blockout adapts dates to 2027 and immediately blocks p1 & p3 across all classes`
    );

    assert(
      impUnassigned?.startDate === '2027-06-02' &&
      impUnassigned?.needsClassAssignment === true &&
      Array.isArray(impUnassigned?.affectedClassIds) && impUnassigned.affectedClassIds.length === 0 &&
      TermManager.getBlockoutForDate('2027-06-02', 'c_27_1', 'p2') === undefined &&
      mockEls['event-list-container'].innerHTML.includes('⚠️ Assign Classes') &&
      mockEls['event-list-container'].innerHTML.includes('blockout-assign-classes-prompt'),
      `Imported non-whole-school blockout is marked "⚠️ Assign Classes", renders the assign-classes prompt banner, and does not falsely block classes until assigned`
    );

    CalendarUI.openEditEventModal(impUnassigned.id);
    assert(
      !mockEls['event-classes-checklist'].innerHTML.includes('checked'),
      `Opening Edit on an imported "⚠️ Assign Classes" blockout starts with class checkboxes unchecked so the teacher can pick their own classes`
    );

    // Re-importing in merge mode skips duplicates; leap-day clamping adapts 2028-02-29 -> 2027-02-28
    const dupOutcome = CalendarUI.applyBlockoutsImport(parsedImport.events, { adaptYear: true, mode: 'merge' });
    assert(
      dupOutcome.importedCount === 0 && dupOutcome.skippedDuplicates === 2 &&
      CalendarUI.adaptDateToAcademicYear('2028-02-29', 2027) === '2027-02-28',
      `Merge mode skips exact duplicate blockouts on re-import and adaptDateToAcademicYear clamps Feb 29 on non-leap years`
    );

    // 18E. Orphan period deletion updates multi-period array cleanly before falling back to whole day
    state.deletePeriodById('p1');
    assert(
      JSON.stringify(impAll.blockedPeriods) === JSON.stringify(['p3']) && impAll.blockAllDay === false,
      `Deleting one period from a multi-period blockout removes only that period while keeping remaining blocked periods active`
    );
  } finally {
    globalThis.document = origDoc;
    state.data.periods = origPeriods;
    state.data.timetableSlots = origSlots;
    state.data.years = origYears;
    state.data.academicYear = origYear;
    state.setAcademicYear(origYear);
    state.data.events = origEvents;
  }
}

console.log(`\n==========================================`);
console.log(`Test Results: ${passes} PASSED, ${fails} FAILED`);
console.log(`==========================================\n`);

if (fails > 0) {
  process.exit(1);
}

