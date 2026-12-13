/* ==========================================================================
   Homework, Classwork Summary & Whiteboard LI/SC Display Verification Test
   Run via Node.js: node test/homework.test.js
   ========================================================================== */

import { state } from '../js/state.js';
import { Scheduler } from '../js/scheduler.js';
import { HomeworkUI } from '../js/ui/homeworkUI.js';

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

console.log('=== Homework, Classwork & Whiteboard LI/SC Verification Suite ===\n');

// 1. Verify Sample Lessons have Classwork Tasks and LI & SC
const c1Lessons = state.lessonPlans['c1'] || [];
const lessonsWithCw = c1Lessons.filter(l => l.classwork && l.classwork.length > 0);
const lessonsWithLiSc = c1Lessons.filter(l =>
  (Array.isArray(l.learningIntentions) && l.learningIntentions.length > 0) ||
  (Array.isArray(l.successCriteria) && l.successCriteria.length > 0)
);
assert(lessonsWithCw.length > 0, `Class 'c1' has ${lessonsWithCw.length} lesson(s) with classwork tasks defined`);
assert(lessonsWithLiSc.length >= 3, `Class 'c1' has ${lessonsWithLiSc.length} lesson(s) with Learning Intentions & Success Criteria`);

// 2. Test Scheduler integration for Term 1, Week 1
HomeworkUI.selectedTermId = 't1';
HomeworkUI.selectedWeekNum = 1;
HomeworkUI.selectedClassId = 'c1';

const scheduledEntries = HomeworkUI.getScheduledLessonsForSelectedWeek();
assert(scheduledEntries.length > 0, `Calculated ${scheduledEntries.length} scheduled lesson entries for Term 1, Week 1`);

// 3. Test Summary Formatting Logic
const summaryText = HomeworkUI.generateSummaryText(scheduledEntries, 'category');
assert(summaryText.includes('Notes:') && summaryText.includes('Textbook:'), `Category summary properly formatted with task categories`);

// 4. Test Default Whiteboard Persistence Settings (LI & SC ON, Classwork OFF)
assert(HomeworkUI.showLiSc === true, `Whiteboard LI & SC defaults to ON (true)`);
assert(HomeworkUI.showClasswork === false, `Whiteboard Classwork defaults to OFF (false)`);

HomeworkUI.showClasswork = true;
assert(state.whiteboardShowClasswork === true, `Toggling showClasswork persists to state.whiteboardShowClasswork`);
HomeworkUI.showClasswork = false;
assert(state.whiteboardShowClasswork === false, `Resetting showClasswork persists false to state.whiteboardShowClasswork`);

// 5. Test Auto-Selected Lesson Limit (Never defaults to null/"All Lessons" when lessons exist)
const autoLimit = HomeworkUI.getAutoSelectedLessonLimit(scheduledEntries);
assert(typeof autoLimit === 'number' && autoLimit >= 1 && autoLimit <= scheduledEntries.length, `Auto-selected lesson limit picks active lesson (${autoLimit}) rather than All Lessons`);

// 6. Test buildWhiteboardLiScHTML side-by-side & partial card rules
const bothCardRes = HomeworkUI.buildWhiteboardLiScHTML(scheduledEntries[0], 1);
assert(
  bothCardRes.hasContent &&
  bothCardRes.html.includes('Learning Intentions') &&
  bothCardRes.html.includes('Success Criteria') &&
  bothCardRes.html.includes('Lesson 1'),
  `buildWhiteboardLiScHTML renders both Learning Intentions and Success Criteria bubble cards for Lesson 1`
);

const onlyLiRes = HomeworkUI.buildWhiteboardLiScHTML({
  lesson: { title: 'Only LI Lesson', learningIntentions: ['Explore geometric sequences.'], successCriteria: [] },
  slot: { date: '2026-01-28', dayOfWeek: 3, periodName: 'Period 1' }
}, 2);
assert(
  onlyLiRes.hasContent &&
  onlyLiRes.html.includes('Learning Intentions') &&
  !onlyLiRes.html.includes('Success Criteria'),
  `buildWhiteboardLiScHTML renders ONLY the Learning Intentions card when Success Criteria is empty`
);

const onlyScRes = HomeworkUI.buildWhiteboardLiScHTML({
  lesson: { title: 'Only SC Lesson', learningIntentions: [], successCriteria: ['I can find the nth term.'] },
  slot: { date: '2026-01-29', dayOfWeek: 4, periodName: 'Period 2' }
}, 3);
assert(
  onlyScRes.hasContent &&
  !onlyScRes.html.includes('Learning Intentions') &&
  onlyScRes.html.includes('Success Criteria') &&
  onlyScRes.html.includes('Lesson 3'),
  `buildWhiteboardLiScHTML renders ONLY the Success Criteria card (with Lesson badge) when Learning Intentions is empty`
);

const neitherRes = HomeworkUI.buildWhiteboardLiScHTML({
  lesson: { title: 'Empty LI/SC', learningIntentions: [], successCriteria: [] },
  slot: { date: '2026-01-30', dayOfWeek: 5, periodName: 'Period 1' }
}, 4);
assert(!neitherRes.hasContent && neitherRes.html === '', `buildWhiteboardLiScHTML returns empty content when neither LI nor SC is populated`);

// 7. Test Full Whiteboard DOM Rendering Behavior with Mock Elements
const elements = {};
function makeMockEl(id) {
  const classes = new Set();
  return {
    id,
    textContent: '',
    innerHTML: '',
    disabled: false,
    checked: false,
    title: '',
    style: { setProperty() {} },
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = v; },
    classList: {
      add(...c) { c.forEach(x => classes.add(x)); },
      remove(...c) { c.forEach(x => classes.delete(x)); },
      toggle(c, force) {
        const shouldAdd = force !== undefined ? Boolean(force) : !classes.has(c);
        if (shouldAdd) classes.add(c); else classes.delete(c);
        return shouldAdd;
      },
      contains(c) { return classes.has(c); }
    }
  };
}

[
  'modal-whiteboard-backdrop',
  'whiteboard-modal-title',
  'whiteboard-modal-subtitle',
  'whiteboard-progress-buttons',
  'whiteboard-progress-label',
  'btn-toggle-wb-lisc',
  'chk-wb-show-classwork',
  'btn-toggle-wb-grouping',
  'whiteboard-modal-body',
  'wb-zoom-label',
  'wb-progress-dropdown-menu',
  'btn-wb-progress-dropdown'
].forEach(id => { elements[id] = makeMockEl(id); });

globalThis.document = {
  getElementById(id) { return elements[id] || null; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {}
};

// Open Whiteboard: defaults to Lesson 1, LI & SC ON, Classwork OFF
HomeworkUI.showLiSc = true;
HomeworkUI.showClasswork = false;
HomeworkUI.openWhiteboardModal();

assert(
  elements['whiteboard-modal-title'].textContent === 'Year 9 Mathematics' &&
  !elements['whiteboard-modal-title'].textContent.includes('Classwork & Homework'),
  `Whiteboard title displays clean class name "${elements['whiteboard-modal-title'].textContent}" without "Classwork & Homework —"`
);
assert(
  elements['whiteboard-modal-subtitle'].textContent.includes('Term 1, Week 1') &&
  !elements['whiteboard-modal-subtitle'].textContent.includes('Sun,'),
  `Whiteboard subtitle displays strict Monday–Friday bounded dates without bleeding into Sunday ("${elements['whiteboard-modal-subtitle'].textContent}")`
);
assert(
  elements['whiteboard-modal-body'].innerHTML.includes('whiteboard-lisc-grid') &&
  !elements['whiteboard-modal-body'].innerHTML.includes('whiteboard-cards-grid'),
  `With LI & SC ON and Classwork OFF, Whiteboard renders LI & SC cards and hides Classwork cards`
);
assert(
  elements['btn-toggle-wb-lisc'].disabled === false &&
  elements['btn-toggle-wb-lisc'].classList.contains('active'),
  `LI & SC button is enabled and active when "Up to Lesson X" is selected`
);

// Select "All Lessons" (coveredLessonLimit = null): LI & SC must be hidden and button disabled
HomeworkUI.coveredLessonLimit = null;
HomeworkUI.showClasswork = true;
HomeworkUI.renderWhiteboardContent();
assert(
  elements['btn-toggle-wb-lisc'].disabled === true &&
  !elements['whiteboard-modal-body'].innerHTML.includes('whiteboard-lisc-grid') &&
  elements['whiteboard-modal-body'].innerHTML.includes('whiteboard-cards-grid layout-bubbles'),
  `When "All Lessons" is selected, LI & SC is hidden, LI & SC button is disabled, and Classwork renders in bubbles layout`
);

// Select "Up to Lesson 2" with BOTH LI & SC ON and Classwork ON
if (scheduledEntries.length >= 2) {
  HomeworkUI.coveredLessonLimit = 2;
  HomeworkUI.showLiSc = true;
  HomeworkUI.showClasswork = true;
  HomeworkUI.renderWhiteboardContent();
  const bodyHtml = elements['whiteboard-modal-body'].innerHTML;
  const secondLessonLi = scheduledEntries[1].lesson.learningIntentions[0];
  const firstLessonLi = scheduledEntries[0].lesson.learningIntentions[0];
  assert(
    bodyHtml.includes(secondLessonLi) && !bodyHtml.includes(firstLessonLi) && bodyHtml.includes('whiteboard-cards-grid'),
    `When "Up to Lesson 2" is selected, Whiteboard shows Lesson 2's LI & SC at the top alongside Classwork bubbles`
  );
}

// Reset persisted state defaults
HomeworkUI.showLiSc = true;
HomeworkUI.showClasswork = false;
delete globalThis.document;

console.log(`\n==========================================`);
console.log(`Test Results: ${passes} PASSED, ${fails} FAILED`);
console.log(`==========================================\n`);

if (fails > 0) {
  process.exit(1);
}
