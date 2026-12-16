/* ==========================================================================
   Interactive Hands-On Onboarding & Power Features Tour (Stage 1 & Stage 2)
   - New users: Start on a clean canvas and keep the real first class & Week 1 they build.
   - Existing users: Choose between
       1) Practice in a Fresh Temporary Sandbox Planner (revert anytime during or at the end)
       2) Step Through Features With Existing Classes (zero replacement or data changes)
       3) Jump straight to the 5-Stop Power Features Tour
   ========================================================================== */

import { state, escapeHtml, showToastNotification } from '../state.js';
import { TermManager } from '../termManager.js';
import { getWeekLetter } from '../timetableManager.js';
import { Scheduler } from '../scheduler.js';
import { LessonUI } from './lessonUI.js';
import { MasterScheduleUI } from './masterScheduleUI.js';
import { HomeworkUI } from './homeworkUI.js';
import { DocxImportUI } from './docxImportUI.js';

export const SANDBOX_BACKUP_KEY = 'aus_teacher_timetabler_tutorial_sandbox_v1';

const DEFAULT_SAMPLE_CLASS_IDS = new Set(['c1', 'c2', 'c3']);
const DEFAULT_SAMPLE_CLASS_NAMES = new Set([
  'Year 9 Mathematics',
  'Year 10 Science',
  'Year 11 Physics'
]);

export const SpotlightTour = {
  isActive: false,
  stage: 'setup',     // 'setup' (Stage 1: 6 steps) | 'power' (Stage 2: 5 steps)
  mode: 'build',      // 'build' (hands-on setup) | 'browse' (step through with existing classes)
  isSandbox: false,   // true when practicing in a temporary fresh planner backed by sandboxSnapshot
  isCleanStart: false,
  sandboxSnapshot: null,
  currentStep: 0,
  isMinimized: false,
  dockPosition: 'bottom-right', // 'bottom-right' | 'bottom-left'
  initialClassIds: new Set(),
  initialSlotKeys: new Set(),
  trackedClassId: null,
  visitedWhiteboardInStep6: false,
  _boundListeners: false,
  _rafId: null,
  _mutationObserver: null,

  /**
   * Stage 1: Full 5-View First Class & Week 1 Journey
   * Adapts seamlessly between Hands-On Build/Sandbox mode and Existing-Classes Walkthrough mode.
   */
  setupSteps: [
    {
      id: 'setup-terms',
      view: 'terms',
      targetSelector: '#view-terms .card:first-child',
      fallbackId: 'term-cards-container',
      badge: 'View 1 • Calendar Setup',
      title: '🗓️ 1. Academic Year & School Term Dates',
      getBody(ctx) {
        const yr = state.academicYear;
        const t1 = state.terms && state.terms[0];
        const t1Range = t1
          ? `${TermManager.formatDisplayDate(t1.startDate)} – ${TermManager.formatDisplayDate(t1.endDate)} (${TermManager.getTermWeeks(t1)} wks)`
          : 'Not set';
        const w0Active = t1 && TermManager.isTerm1WeekZeroEnabled(t1);
        const evCount = (state.events || []).length;

        let topBanner = '';
        if (ctx.isSandbox) {
          topBanner = `<div class="tour-sandbox-pill">🧪 <strong>Practice Sandbox Active:</strong> Feel free to experiment! Your real classes &amp; timetable are backed up and can be restored anytime.</div>`;
        } else if (ctx.isCleanStart) {
          topBanner = `<div class="tour-welcome-pill">👋 <strong>Welcome!</strong> Your planner is clean and ready — everything you set up here stays as your real workspace.</div>`;
        } else if (ctx.mode === 'browse') {
          topBanner = `<div class="tour-welcome-pill">🛡️ <strong>Existing Classes Protected:</strong> Stepping through features directly with your live ${yr} setup untouched.</div>`;
        }

        if (ctx.mode === 'browse') {
          return `
            ${topBanner}
            <p>View 1 anchors your <strong>Academic Year</strong> (switch years anytime via <strong>◀ / ▶</strong> with full data isolation) and your 4 official school term date windows.</p>
            <p style="margin-top:0.4rem;">When Term 1 starts mid-week, ticking <strong>Start with Week 0</strong> aligns Week 1 cleanly to Monday.</p>
            <div class="tour-live-status is-ready">
              <span>📅</span>
              <span><strong>${yr}</strong> • Term 1: ${escapeHtml(t1Range)}${w0Active ? ' • <strong>Week 0 ON</strong>' : ''} • <strong>${evCount}</strong> blockout${evCount === 1 ? '' : 's'}</span>
            </div>
          `;
        }

        return `
          ${topBanner}
          <p>Use <strong>◀ / ▶</strong> to select your <strong>Academic Year</strong>, then check your <strong>Term 1 Start &amp; End Dates</strong> (you can fine-tune Terms 2–4 now or anytime later).</p>
          <p style="margin-top:0.4rem;">Does Term 1 start mid-week? Tick <strong>Start with Week 0</strong> on the Term 1 card so Week 1 aligns cleanly to Monday.</p>
          <div class="tour-live-status is-ready">
            <span>📅</span>
            <span><strong>${yr}</strong> • Term 1: ${escapeHtml(t1Range)}${w0Active ? ' • <strong>Week 0 ON</strong>' : ''}</span>
          </div>
        `;
      },
      tip: '💡 <strong>Also in View 1:</strong> Add single-day, multi-day, or specific-period <strong>Blockout Events</strong> (carnivals, camps, assemblies) below — or <strong>📤 Export / 📥 Import</strong> blockout JSON lists with colleagues.',
      isActionSatisfied() {
        return Boolean(state.terms && state.terms.length > 0 && state.terms[0].startDate);
      }
    },
    {
      id: 'setup-periods',
      view: 'timetable',
      targetSelector: '#view-timetable .card-header',
      fallbackId: 'btn-open-period-config',
      badge: 'View 2 • Bell Schedule',
      title: '⏰ 2. Rotation Cycle & Period Bell Times',
      getBody(ctx) {
        const cycle = state.timetableCycleWeeks || 2;
        const teachingCount = (state.periods || []).filter(p => !p.isBreak).length;
        const breakCount = (state.periods || []).filter(p => p.isBreak).length;
        const cycleLabel = cycle === 1
          ? '1-Week Timetable'
          : `${cycle}-Week Rotation (Week A–${String.fromCharCode(64 + cycle)})`;

        if (ctx.mode === 'browse') {
          return `
            <p>View 2 manages your school's <strong>Rotation Cycle</strong> (1 to 4 weeks) and daily bell schedule.</p>
            <p style="margin-top:0.4rem;">Click <strong>Periods &amp; Times</strong> anytime to inspect or adjust period start/end times, Recess &amp; Lunch breaks, or <strong>12h / 24h</strong> formatting (which also syncs with the Whiteboard countdown timer).</p>
            <div class="tour-live-status is-ready">
              <span>🔄</span>
              <span>Your setup: <strong>${escapeHtml(cycleLabel)}</strong> • ${teachingCount} periods, ${breakCount} break${breakCount === 1 ? '' : 's'} (${escapeHtml(state.timeFormat)})</span>
            </div>
          `;
        }

        return `
          <p>Select your school's <strong>Rotation Cycle</strong> (1 to 4 weeks) in the header dropdown.</p>
          <p style="margin-top:0.4rem;">Need different bell times or breaks? Click <strong>Periods &amp; Times</strong> to set start/end times, add or reorder Recess &amp; Lunch breaks, and choose <strong>12h / 24h</strong> time.</p>
          <div class="tour-live-status is-ready">
            <span>🔄</span>
            <span><strong>${escapeHtml(cycleLabel)}</strong> • ${teachingCount} periods, ${breakCount} break${breakCount === 1 ? '' : 's'} (${escapeHtml(state.timeFormat)})</span>
          </div>
        `;
      },
      tip: '💡 <strong>Also in View 2:</strong> If Term 1 uses Week 0, you can choose which rotation week (e.g. Week A or B) runs during Week 0. Click <strong>Print A4 Timetable</strong> anytime for a clean landscape hardcopy.',
      isActionSatisfied() {
        return (state.periods || []).some(p => !p.isBreak);
      }
    },
    {
      id: 'setup-assign-class',
      view: 'timetable',
      targetSelector: '#timetable-grid-container',
      fallbackId: 'timetable-grid-container',
      badge: 'View 2 • Timetable Grid',
      getTitle(ctx) {
        return ctx.mode === 'browse'
          ? '🧩 3. Your Classes on the Timetable Grid'
          : '🧩 3. Assign Your First Class on the Timetable';
      },
      title: '🧩 3. Assign Your First Class on the Timetable',
      getBody(ctx) {
        const stats = ctx.stats;
        const cycle = state.timetableCycleWeeks || 2;

        if (ctx.mode === 'browse') {
          const classList = state.classes || [];
          const slotCount = Object.keys(state.timetableSlots || {}).length;
          const namesPreview = classList.slice(0, 4).map(c => escapeHtml(c.name)).join(', ');
          return `
            <p>Each cell in your timetable grid links a class, room, and high-contrast colour theme to that rotation week and period.</p>
            <ul class="tour-mini-list">
              <li>Click any cell to update its room/colour or assign a new class inline with instant autocomplete.</li>
              <li>${cycle > 1 ? `Switch between <strong>Week A–${String.fromCharCode(64 + cycle)}</strong> tabs above to view each week of your cycle.` : 'Switch to a 2–4 week cycle anytime if your timetable rotates.'}</li>
            </ul>
            <div class="tour-live-status is-complete">
              <span>✅</span>
              <span><strong>${classList.length} existing class${classList.length === 1 ? '' : 'es'}</strong> (${namesPreview || 'None'}) across <strong>${slotCount}</strong> assigned slot${slotCount === 1 ? '' : 's'} — kept 100% intact!</span>
            </div>
          `;
        }

        const multiWeekHint = cycle > 1
          ? ` Don't forget to switch to the <strong>${getWeekLetter(2)}</strong> tab above to assign its other rotation week(s) too!`
          : '';
        if (stats.classObj && stats.totalCycleSlots > 0) {
          return `
            <p>Click any <strong>+ Assign</strong> cell in the timetable grid to place your class across its weekly teaching periods.${multiWeekHint}</p>
            <div class="tour-live-status is-complete">
              <span>✅</span>
              <span><strong>${escapeHtml(stats.classObj.name)}</strong>${stats.classObj.details ? ` (${escapeHtml(stats.classObj.details)})` : ''} assigned to <strong>${stats.totalCycleSlots} slot${stats.totalCycleSlots === 1 ? '' : 's'}</strong> in your cycle! Add any remaining periods, then click <strong>Continue</strong>.</span>
            </div>
          `;
        }
        return `
          <p>Let's put <strong>${ctx.isSandbox ? 'a practice class' : 'one of your real classes'}</strong> onto the timetable! Click any <strong>+ Assign</strong> cell in the grid, type a class name (e.g. <code>8MAT</code> or <code>Year 9 English</code>), add an optional <strong>Room</strong> and <strong>Colour</strong>, and click <strong>Save Slot</strong>.</p>
          <p style="margin-top:0.4rem;">Assign all of its periods for the cycle.${multiWeekHint}</p>
          <div class="tour-live-status is-waiting">
            <span>👆</span>
            <span><strong>Try it now:</strong> Click any cell in the timetable grid to create &amp; assign ${ctx.isSandbox ? 'a practice class' : 'your first class'}.</span>
          </div>
        `;
      },
      tip: '💡 <strong>Quick Tip:</strong> After you save a class once, clicking other cells lets you autocomplete its name in one click — room &amp; colour carry over automatically!',
      isActionSatisfied(ctx) {
        if (ctx.mode === 'browse') return true;
        return Boolean(ctx.stats.classObj && ctx.stats.totalCycleSlots > 0);
      }
    },
    {
      id: 'setup-week1-lessons',
      view: 'lessons',
      targetSelector: '#view-lessons .planner-layout',
      fallbackId: 'btn-open-lesson-modal',
      badge: 'View 3 • Curriculum Sequence',
      getTitle(ctx) {
        return ctx.mode === 'browse'
          ? '📚 4. Ordered Curriculum & Lesson Sequence'
          : '📚 4. Plan Your First Week of Lessons';
      },
      title: '📚 4. Plan Your First Week of Lessons',
      onEnter(tour) {
        if (tour.mode === 'browse') {
          if (!LessonUI.selectedClassId && state.classes && state.classes.length > 0) {
            LessonUI.selectedClassId = state.classes[0].id;
          }
          LessonUI.renderClassSelector();
          LessonUI.renderLessonList();
          return;
        }
        const targetId = tour.resolveTrackedClassId();
        if (targetId) {
          LessonUI.selectedClassId = targetId;
          LessonUI.renderClassSelector();
          LessonUI.renderLessonList();
        }
      },
      getBody(ctx) {
        const stats = ctx.stats;

        if (ctx.mode === 'browse') {
          const activeClass = (state.classes || []).find(c => c.id === LessonUI.selectedClassId) || (state.classes || [])[0];
          const lessonCount = activeClass ? ((state.lessonPlans && state.lessonPlans[activeClass.id]) || []).length : 0;
          return `
            <p>View 3 organizes each class's sequential lesson plans into collapsible <strong>Units / Topics</strong> (click any class on the left to switch).</p>
            <ul class="tour-mini-list">
              <li><strong>⚡ Fast batch entry:</strong> Comma-separated titles (e.g. <code>6G, 6H, 6I</code>) in <strong>+ Add Lesson Plan</strong> add multiple lessons in order.</li>
              <li><strong>🎯 Rich lesson cards:</strong> Attach <strong>Learning Intentions &amp; Success Criteria</strong>, <strong>Classwork/Homework Tasks</strong> (with links), and drag cards or unit headers to reorder.</li>
            </ul>
            <div class="tour-live-status is-ready">
              <span>📖</span>
              <span>${activeClass ? `Viewing <strong>${escapeHtml(activeClass.name)}</strong> (<strong>${lessonCount}</strong> planned lesson${lessonCount === 1 ? '' : 's'})` : 'Select any class in the left sidebar to view its sequence'}</span>
            </div>
          `;
        }

        if (!stats.classObj) {
          return `
            <p>Once you have a class on your timetable in View 2, select it in the left sidebar and click <strong>+ Add Lesson Plan</strong> to build your ordered lesson sequence.</p>
            <div class="tour-live-status is-waiting">
              <span>ℹ️</span>
              <span>No class assigned yet — click <strong>← Back</strong> to add one on the timetable, or click <strong>Skip Step</strong> to continue browsing.</span>
            </div>
          `;
        }
        const targetCount = Math.max(1, stats.week1SlotsCount || stats.totalCycleSlots || 1);
        const weekLabel = `Term 1, Week ${stats.week1Num}`;
        const done = stats.lessonsCount >= targetCount;
        const extras = [];
        if (stats.hasLiSc) extras.push('LI & SC');
        if (stats.hasClasswork) extras.push('Classwork/Homework');
        const extrasNote = extras.length > 0 ? ` (with ${extras.join(' + ')})` : '';

        return `
          <p><strong>${escapeHtml(stats.classObj.name)}</strong> has <strong>${targetCount} lesson slot${targetCount === 1 ? '' : 's'}</strong> in <strong>${escapeHtml(weekLabel)}</strong>. Click <strong>+ Add Lesson Plan</strong> to map out your first week!</p>
          <ul class="tour-mini-list">
            <li><strong>⚡ Fast batch tip:</strong> Enter comma-separated titles (e.g. <code>Lesson 1, Lesson 2, Lesson 3</code>) to add multiple lessons at once.</li>
            <li><strong>🎯 Classroom ready:</strong> Add a <strong>Unit</strong>, <strong>Learning Intentions &amp; Success Criteria</strong>, and <strong>Classwork/Homework Tasks</strong> to see them shine in View 5 &amp; Whiteboard Mode!</li>
          </ul>
          <div class="tour-live-status ${done ? 'is-complete' : (stats.lessonsCount > 0 ? 'is-progress' : 'is-waiting')}">
            <span>${done ? '✅' : (stats.lessonsCount > 0 ? '📈' : '👆')}</span>
            <span><strong>${stats.lessonsCount} / ${targetCount}</strong> ${escapeHtml(weekLabel)} lesson${targetCount === 1 ? '' : 's'} planned for <strong>${escapeHtml(stats.classObj.name)}</strong>${escapeHtml(extrasNote)}${done ? ' — first week ready!' : ''}</span>
          </div>
        `;
      },
      tip: '💡 <strong>More in View 3:</strong> Tag <code>🎈 Float</code>, <code>⭐ Revision</code>, <code>🎯 Assessment</code>, or <code>📌 Pin</code> • <strong>Manage Class Links</strong> for parallel classes • <strong>📤 Export / 📥 Import</strong> across years • <strong>📄 .docx Curriculum Builder</strong>!',
      isActionSatisfied(ctx) {
        if (ctx.mode === 'browse') return true;
        if (!ctx.stats.classObj) return false;
        const targetCount = Math.max(1, ctx.stats.week1SlotsCount || 1);
        return ctx.stats.lessonsCount >= targetCount;
      }
    },
    {
      id: 'setup-master-pacing',
      view: 'master',
      targetSelector: '#view-master .card',
      fallbackId: 'master-calendar-nav-bar',
      badge: 'View 4 • Live Schedule',
      getTitle(ctx) {
        return ctx.mode === 'browse'
          ? '🎯 5. Master Pacing Calendar & Conflict Engine'
          : '🎯 5. See Week 1 Mapped on Your Master Calendar';
      },
      title: '🎯 5. See Week 1 Mapped on Your Master Calendar',
      onEnter(tour) {
        if (tour.mode === 'browse') {
          // Preserve existing user's saved Master Pacing range & class filters completely untouched
          MasterScheduleUI.renderNavBar();
          MasterScheduleUI.renderConflictBanner();
          MasterScheduleUI.renderCalendarGrid();
          return;
        }
        const targetId = tour.resolveTrackedClassId();
        const t1 = state.terms && state.terms[0];
        if (t1) {
          const wNums = TermManager.getTermWeekNumbers(t1);
          const firstW = wNums[0] !== undefined ? wNums[0] : 1;
          const secondW = wNums[Math.min(1, wNums.length - 1)] !== undefined ? wNums[Math.min(1, wNums.length - 1)] : firstW;
          MasterScheduleUI.rangeMode = 'RANGE';
          MasterScheduleUI.startTermId = t1.id;
          MasterScheduleUI.startWeekNum = firstW;
          MasterScheduleUI.endTermId = t1.id;
          MasterScheduleUI.endWeekNum = secondW;
          MasterScheduleUI.saveRangeToState();
        }
        if (targetId && state.classes.some(c => c.id === targetId)) {
          MasterScheduleUI.selectedClassIds = [targetId];
        } else {
          MasterScheduleUI.selectedClassIds = ['ALL'];
        }
        MasterScheduleUI.renderNavBar();
        MasterScheduleUI.renderConflictBanner();
        MasterScheduleUI.renderCalendarGrid();
      },
      getBody(ctx) {
        const stats = ctx.stats;
        const classLabel = ctx.mode === 'browse'
          ? 'your existing classes'
          : (stats.classObj ? escapeHtml(stats.classObj.name) : 'your classes');
        const statusText = ctx.mode === 'browse'
          ? `Showing your live Master Pacing schedule (Lock Threshold: <strong>${escapeHtml(TermManager.formatDisplayDate(state.currentDate))}</strong>)`
          : `Showing <strong>Term 1, Week ${stats.week1Num}</strong> live pacing matrix`;

        return `
          <p>Sequential lessons for <strong>${classLabel}</strong> automatically map onto real calendar dates and periods — skipping weekends, school holidays, and blockouts!</p>
          <ul class="tour-mini-list">
            <li>Click any scheduled lesson tile to view details, edit, or <strong>📌 Pin</strong> it to that exact date (status tiles like <strong>📌 Pinned</strong>, <strong>🔀 Merged</strong>, <strong>⭐ Revision</strong>, <strong>🎯 Assessment</strong> &amp; <strong>🎈 Float</strong> show inline).</li>
            <li>Click <strong>+ Blockout</strong> on any unlocked future day card to block a carnival or excursion right on the calendar.</li>
          </ul>
          <div class="tour-live-status is-ready">
            <span>🗓️</span>
            <span>${statusText}</span>
          </div>
        `;
      },
      tip: '💡 <strong>Lock Threshold &amp; 3-Pass Conflicts:</strong> Click <strong>🔒 Lock Threshold → 🔄 Sync to Today</strong> in the top bar so taught past lessons freeze in place. Tight before an exam/pin? Auto-resolution prunes <code>🎈 Floats</code> 1st, <code>⭐ Revisions</code> 2nd, and <code>🔀 Merges</code> adjacent lessons 3rd!',
      isActionSatisfied() {
        return true;
      }
    },
    {
      id: 'setup-homework-whiteboard',
      view: 'homework',
      targetSelector: '#view-homework .card',
      fallbackId: 'btn-open-whiteboard-modal',
      badge: 'View 5 • Classroom & LMS Hub',
      title: '🖥️ 6. Weekly Homework Summary & Whiteboard Mode',
      onEnter(tour) {
        if (tour.mode === 'browse') {
          if (
            (!HomeworkUI.selectedClassId || !state.classes.some(c => c.id === HomeworkUI.selectedClassId)) &&
            state.classes.length > 0
          ) {
            HomeworkUI.selectedClassId = LessonUI.selectedClassId || state.classes[0].id;
          }
          HomeworkUI.renderClassSelector();
          HomeworkUI.renderTermAndWeekPicker();
          HomeworkUI.renderMainContent();
          return;
        }
        const targetId = tour.resolveTrackedClassId();
        const t1 = state.terms && state.terms[0];
        if (t1) {
          const wNums = TermManager.getTermWeekNumbers(t1);
          HomeworkUI.selectedTermId = t1.id;
          HomeworkUI.selectedWeekNum = wNums[0] !== undefined ? wNums[0] : 1;
        }
        if (targetId && state.classes.some(c => c.id === targetId)) {
          HomeworkUI.selectedClassId = targetId;
        }
        HomeworkUI.renderClassSelector();
        HomeworkUI.renderTermAndWeekPicker();
        HomeworkUI.renderMainContent();
      },
      getBody(ctx) {
        const stats = ctx.stats;
        const wbOpen = SpotlightTour.isWhiteboardOpen();
        if (wbOpen) {
          return `
            <p><strong>Whiteboard Display Mode is live!</strong> Try these projector controls in the top &amp; bottom bars:</p>
            <ul class="tour-mini-list">
              <li><strong>LI &amp; SC + Progress Filter:</strong> Pick the active lesson in the top dropdown to display its Learning Intentions &amp; Success Criteria cards, and toggle <strong>Show Classwork</strong>.</li>
              <li><strong>Add Timer (Bottom Bar):</strong> Launch a period-synced countdown timer with draggable <strong>3m / 5m work breaks</strong>!</li>
            </ul>
            <div class="tour-live-status is-complete">
              <span>🖥️</span>
              <span>Close Whiteboard (<code>×</code> or <code>Esc</code>) when ready, or click <strong>Next</strong> below!</span>
            </div>
          `;
        }
        const weekDesc = ctx.mode === 'browse'
          ? 'selected week\'s'
          : `<strong>Term 1, Week ${stats.week1Num}</strong>`;
        return `
          <p>View 5 turns your ${weekDesc} lessons into two huge classroom time-savers:</p>
          <ul class="tour-mini-list">
            <li><strong>📋 Copyable Weekly Summary:</strong> Formats tasks <em>By Category</em> or <em>By Lesson</em> (with links) ready to paste straight into Google Classroom, Compass, or SEQTA.</li>
            <li><strong>🖥️ Whiteboard Display Mode:</strong> Click the button at the top right to project student-friendly <strong>LI &amp; SC</strong> cards, task bubbles, Auto-Fit text, and a <strong>Class Countdown Timer</strong>!</li>
          </ul>
          <div class="tour-live-status ${ctx.visitedWhiteboard ? 'is-complete' : 'is-ready'}">
            <span>${ctx.visitedWhiteboard ? '✅' : '✨'}</span>
            <span>${ctx.visitedWhiteboard ? 'Whiteboard Mode previewed! Ready to wrap up.' : 'Click <strong>🖥️ Whiteboard Display Mode</strong> to preview it, or continue below.'}</span>
          </div>
        `;
      },
      tip: '💡 <strong>Pro Shortcut:</strong> Press keys <code>1</code>–<code>5</code> anytime (outside text fields) to jump between views, <code>?</code> for Help, and <code>Esc</code> to close any modal or Whiteboard Mode.',
      isActionSatisfied() {
        return true;
      }
    }
  ],

  /**
   * Stage 2: Optional 5-Stop Power Features Showcase
   */
  powerSteps: [
    {
      id: 'power-docx',
      view: 'lessons',
      targetSelector: '#btn-open-docx-importer',
      fallbackId: 'btn-open-docx-importer',
      badge: 'Power Feature 1 of 5',
      title: '📄 Word (.docx) Curriculum Builder & JSON Merger',
      getBody() {
        return `
          <p>Already have unit plans or semester outlines in Microsoft Word (<code>.docx</code>) tables?</p>
          <p style="margin-top:0.4rem;">Click <strong>📄 .docx Curriculum Builder</strong> in View 3 to open a dedicated 4-step sandboxed workspace that extracts units, lessons, <strong>Learning Intentions</strong>, <strong>Success Criteria</strong>, <strong>Classwork/Homework</strong>, and embedded hyperlinks.</p>
          <ul class="tour-mini-list">
            <li><strong>Build New or Enrich Existing:</strong> Upload an exported class <code>.json</code> alongside your <code>.docx</code> files to merge new LI/SC or tasks into your existing sequence while preserving all Floats, Pins, and Test dates!</li>
          </ul>
        `;
      },
      tip: '💡 Because the builder is sandboxed, your live planner is never altered until you export &amp; import the reviewed JSON.'
    },
    {
      id: 'power-linking-transfer',
      view: 'lessons',
      targetSelector: '#btn-open-link-classes',
      fallbackId: 'lesson-class-selector',
      badge: 'Power Feature 2 of 5',
      title: '🔗 Parallel Class Linking & Cross-Year Transfer',
      getBody() {
        return `
          <p>Teach two parallel cohorts of the same subject (e.g. <code>8MAT1</code> &amp; <code>8MAT2</code>) or rolling plans into next year?</p>
          <ul class="tour-mini-list">
            <li><strong>Manage Class Links:</strong> Pair parallel classes so <strong>🔄 Sync Linked Curriculum</strong> (or <strong>🔄 Sync Week</strong> in View 5) copies titles, LI/SC, notes, and homework 1-to-1 while keeping each class's independent timetable dates.</li>
            <li><strong>📤 Export / 📥 Import:</strong> Share specific units with colleagues via JSON, or select <strong>Transfer from Academic Year</strong> inside 📥 Import to pull last year's curriculum into a new school year in seconds.</li>
          </ul>
        `;
      },
      tip: '💡 Need to reset just one unit or clear a class\'s lessons without losing its timetable slots? Use the <code>🗑️</code> button on any unit header or the sequence header.'
    },
    {
      id: 'power-tags-conflicts',
      view: 'lessons',
      targetSelector: '#btn-insert-float-lesson',
      fallbackId: 'btn-open-lesson-modal',
      badge: 'Power Feature 3 of 5',
      title: '⚡ Float, Revision, Pins & 3-Pass Conflict Resolution',
      getBody() {
        return `
          <p>Anchor key deadlines and let the pacing engine handle unexpected school disruptions automatically:</p>
          <ul class="tour-mini-list">
            <li><strong>🎯 Assessments &amp; 📌 Pinned Lessons:</strong> Lock exams or fixed-date lessons to an exact calendar slot. All preceding lessons must fit on or before that slot.</li>
            <li><strong>Automated 3-Pass Deficit Resolver:</strong> If carnivals or holidays leave too few periods before an assessment/pin, the scheduler resolves the deficit non-destructively:
              <br>1️⃣ Omits <strong>🎈 Float</strong> buffer lessons first
              <br>2️⃣ Omits/merges <strong>⭐ Revision</strong> lessons second
              <br>3️⃣ Combines adjacent content lessons into <strong>🔀 Merged</strong> periods third (and you can unmerge anytime!).</li>
          </ul>
        `;
      },
      tip: '💡 In View 4 (Master Pacing), any tight window also shows an interactive conflict banner for 1-click manual fine-tuning.'
    },
    {
      id: 'power-lock-threshold',
      view: 'master',
      targetSelector: '.current-date-badge',
      fallbackId: 'btn-master-open-event-modal',
      badge: 'Power Feature 4 of 5',
      title: '🔒 Historical Lock Threshold & Direct Blockouts',
      getBody() {
        return `
          <p>The <strong>🔒 Lock Threshold</strong> date in the top header is your teaching history boundary:</p>
          <ul class="tour-mini-list">
            <li><strong>Freeze Taught History:</strong> Every lesson scheduled on or before the Lock Threshold is locked in place so future timetable edits or new carnivals never rewrite past weeks.</li>
            <li><strong>1-Click Sync:</strong> Whenever the Lock Threshold differs from today's real date, a <strong>🔄 Sync to Today</strong> pill appears right beside it.</li>
            <li><strong>Calendar Blockouts:</strong> Add or edit blockouts directly from View 4 day cards (<strong>+ Blockout</strong>) or View 1, targeting all classes or specific classes/periods.</li>
          </ul>
        `;
      },
      tip: '💡 While planning ahead before Term 1 starts, keep your Lock Threshold set prior to Term 1 so Week 1 stays unlocked and editable.'
    },
    {
      id: 'power-storage-themes',
      view: 'homework',
      targetSelector: '.header-actions',
      fallbackId: 'btn-open-settings-modal',
      badge: 'Power Feature 5 of 5',
      title: '🛡️ Offline Storage, Backups, Timer & Themes',
      getBody() {
        return `
          <p>Everything runs fast and privately in your browser with zero account required:</p>
          <ul class="tour-mini-list">
            <li><strong>💾 Dual-Layer Persistence &amp; Backups:</strong> Every edit saves simultaneously to <strong>LocalStorage + IndexedDB</strong>. Open <strong>⚙️ Settings</strong> anytime to download a full JSON backup or restore on another computer.</li>
            <li><strong>⏱️ Whiteboard Timer &amp; Break Pacer:</strong> Inside Whiteboard Mode, click <strong>Add Timer</strong> for a bell-synced countdown with draggable 3m/5m breaks, floating Work/Break bubble, audio chime, and cross-view Pinning.</li>
            <li><strong>🎨 Personalize &amp; Navigate:</strong> Pick Light/Dark mode + <strong>7 Accent Themes</strong> in the header, and press <strong>❓</strong> (or <code>?</code>) anytime to search all features or re-run this tutorial!</li>
          </ul>
        `;
      },
      tip: '🎉 You\'re all set! Click <strong>Finish</strong> below to return to your planner.'
    }
  ],

  /**
   * Checks whether current state still matches untouched default placeholder data.
   */
  isDefaultSampleData() {
    const classes = state.classes || [];
    if (classes.length !== 3) return false;
    const allDefaultClasses = classes.every(
      c => DEFAULT_SAMPLE_CLASS_IDS.has(c.id) && DEFAULT_SAMPLE_CLASS_NAMES.has(c.name)
    );
    if (!allDefaultClasses) return false;

    const events = state.events || [];
    if (events.length > 4) return false;
    const allDefaultEvents = events.every(e => ['e1', 'e2', 'e3', 'e4'].includes(e.id));
    if (!allDefaultEvents) return false;

    const c1Lessons = (state.lessonPlans && state.lessonPlans.c1) || [];
    return c1Lessons.length === 8 && c1Lessons[0]?.id === 'l101';
  },

  /**
   * Computes a pre-Term-1 Lock Threshold date so Term 1 Week 1 starts unlocked for fresh/sandbox setups.
   */
  getPreTerm1LockDate() {
    const t1 = state.terms && state.terms[0];
    if (t1 && t1.startDate) {
      const parsed = TermManager.parseLocalDate(t1.startDate);
      if (parsed) {
        parsed.setDate(parsed.getDate() - 1);
        return TermManager.formatLocalDate(parsed);
      }
    }
    return `${state.academicYear}-01-01`;
  },

  /**
   * Clears active workspace classes/slots/events/lessons to a fresh canvas (keeping terms & bell periods).
   */
  prepareCleanWorkspaceForFirstTime() {
    state.data.events = [];
    state.data.classes = [];
    state.data.timetableSlots = {};
    state.data.timetableSlotDetails = {};
    state.data.lessonPlans = {};
    state.data.currentDate = this.getPreTerm1LockDate();
    state.saveState();

    LessonUI.selectedClassId = null;
    MasterScheduleUI.selectedClassIds = ['ALL'];

    if (typeof window !== 'undefined') {
      if (typeof window.updateCurrentDateDisplay === 'function') {
        window.updateCurrentDateDisplay();
      }
      if (typeof window.refreshAllViews === 'function') {
        window.refreshAllViews(true, false);
      }
    }
  },

  /**
   * Snapshots the existing user's full live planner (in memory + crash-safe localStorage key)
   * and opens a fresh temporary practice planner that can revert anytime or at the end.
   */
  enterSandboxPracticeMode() {
    state.syncCurrentYearToYears();
    const stateClone = JSON.parse(JSON.stringify(state.data));
    stateClone.tutorialCompleted = true;

    const snapshot = {
      stateData: stateClone,
      uiSnapshot: {
        lessonSelectedClassId: LessonUI.selectedClassId || null,
        masterSelectedClassIds: Array.isArray(MasterScheduleUI.selectedClassIds)
          ? [...MasterScheduleUI.selectedClassIds]
          : ['ALL'],
        masterRange: {
          rangeMode: MasterScheduleUI.rangeMode,
          startTermId: MasterScheduleUI.startTermId,
          startWeekNum: MasterScheduleUI.startWeekNum,
          endTermId: MasterScheduleUI.endTermId,
          endWeekNum: MasterScheduleUI.endWeekNum
        },
        homeworkSelectedClassId: HomeworkUI.selectedClassId || null,
        homeworkSelectedTermId: HomeworkUI.selectedTermId || 't1',
        homeworkSelectedWeekNum: HomeworkUI.selectedWeekNum || 1
      },
      savedAt: new Date().toISOString()
    };

    this.sandboxSnapshot = snapshot;
    this.isSandbox = true;

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SANDBOX_BACKUP_KEY, JSON.stringify(snapshot));
      }
    } catch (e) {}

    // Reset only the current year's classes, timetable slots, events & lessons for hands-on practice
    this.prepareCleanWorkspaceForFirstTime();
  },

  /**
   * Restores the user's real planner from the sandbox snapshot (if active or left over from a page reload).
   * Returns true if a sandbox snapshot was restored.
   */
  revertSandboxAndRestore(silent = false) {
    let snapshot = this.sandboxSnapshot;
    if (!snapshot) {
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(SANDBOX_BACKUP_KEY);
          if (raw) snapshot = JSON.parse(raw);
        }
      } catch (e) {}
    }

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(SANDBOX_BACKUP_KEY);
      }
    } catch (e) {}

    this.sandboxSnapshot = null;
    this.isSandbox = false;

    if (!snapshot || !snapshot.stateData) {
      return false;
    }

    state.data = JSON.parse(JSON.stringify(snapshot.stateData));
    state.data.tutorialCompleted = true;
    state.saveState();

    const ui = snapshot.uiSnapshot || {};
    if (ui.lessonSelectedClassId && state.classes.some(c => c.id === ui.lessonSelectedClassId)) {
      LessonUI.selectedClassId = ui.lessonSelectedClassId;
    } else {
      LessonUI.selectedClassId = state.classes[0]?.id || null;
    }

    if (Array.isArray(ui.masterSelectedClassIds) && ui.masterSelectedClassIds.length > 0) {
      MasterScheduleUI.selectedClassIds = [...ui.masterSelectedClassIds];
    } else {
      MasterScheduleUI.selectedClassIds = ['ALL'];
    }

    if (ui.masterRange) {
      if (ui.masterRange.rangeMode) MasterScheduleUI.rangeMode = ui.masterRange.rangeMode;
      if (ui.masterRange.startTermId) MasterScheduleUI.startTermId = ui.masterRange.startTermId;
      if (typeof ui.masterRange.startWeekNum === 'number') MasterScheduleUI.startWeekNum = ui.masterRange.startWeekNum;
      if (ui.masterRange.endTermId) MasterScheduleUI.endTermId = ui.masterRange.endTermId;
      if (typeof ui.masterRange.endWeekNum === 'number') MasterScheduleUI.endWeekNum = ui.masterRange.endWeekNum;
    }

    if (ui.homeworkSelectedClassId && state.classes.some(c => c.id === ui.homeworkSelectedClassId)) {
      HomeworkUI.selectedClassId = ui.homeworkSelectedClassId;
    } else {
      HomeworkUI.selectedClassId = state.classes[0]?.id || null;
    }
    if (ui.homeworkSelectedTermId) HomeworkUI.selectedTermId = ui.homeworkSelectedTermId;
    if (typeof ui.homeworkSelectedWeekNum === 'number') HomeworkUI.selectedWeekNum = ui.homeworkSelectedWeekNum;

    if (typeof window !== 'undefined') {
      if (typeof window.updateCurrentDateDisplay === 'function') {
        window.updateCurrentDateDisplay();
      }
      if (typeof window.refreshAllViews === 'function') {
        window.refreshAllViews(true, false);
      }
    }

    if (!silent) {
      showToastNotification('↩️ Practice sandbox closed — your real classes & timetable are restored!');
    }
    return true;
  },

  /**
   * Auto-launch on first visit unless suppressed by URL deep-linking / test flags.
   * Also auto-recovers any interrupted sandbox session if the browser was refreshed mid-tutorial.
   */
  init() {
    this.bindGlobalObservers();

    // Crash/refresh recovery: if a sandbox backup exists in localStorage on boot, restore user's real planner immediately!
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(SANDBOX_BACKUP_KEY)) {
        this.revertSandboxAndRestore(false);
      }
    } catch (e) {}

    try {
      const urlParams = new URLSearchParams(window.location.search);
      if (
        urlParams.get('notour') ||
        urlParams.get('view') ||
        urlParams.get('modal') ||
        urlParams.get('popover') ||
        urlParams.get('testSeed')
      ) {
        return;
      }
    } catch (e) {}

    if (!state.data.tutorialCompleted) {
      const hasCustomUserData =
        ((state.classes && state.classes.length > 0) || (state.events && state.events.length > 0)) &&
        !this.isDefaultSampleData();

      // Safety guard: never wipe custom user data even if tutorialCompleted was false
      if (hasCustomUserData) {
        state.data.tutorialCompleted = true;
        state.saveState();
        return;
      }

      let cleanStart = false;
      if (this.isDefaultSampleData()) {
        this.prepareCleanWorkspaceForFirstTime();
        cleanStart = true;
      }
      setTimeout(() => {
        this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: cleanStart, isSandbox: false });
      }, 350);
    }
  },

  /**
   * Entry point when launched from Settings ("First Class Setup & Tour"), Help modal, or code.
   * @param {string} [requestedStage] Optional: 'sandbox' | 'browse' | 'existing' | 'power' | 'build'
   */
  start(requestedStage = null) {
    this.bindGlobalObservers();
    this.closeAllModalsExceptWhiteboard(true);

    // If already inside a sandbox session and user re-opens tutorial, revert cleanly first
    if (this.isSandbox) {
      this.revertSandboxAndRestore(true);
    }

    if (requestedStage === 'sandbox') {
      this.enterSandboxPracticeMode();
      this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: false, isSandbox: true });
      return;
    }
    if (requestedStage === 'power') {
      this.beginSession({ stage: 'power', mode: 'browse', isCleanStart: false, isSandbox: false });
      return;
    }
    if (requestedStage === 'browse' || requestedStage === 'existing') {
      this.beginSession({ stage: 'setup', mode: 'browse', isCleanStart: false, isSandbox: false });
      return;
    }
    if (requestedStage === 'build') {
      this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: state.classes.length === 0, isSandbox: false });
      return;
    }

    const hasExistingData = (state.classes && state.classes.length > 0) || (state.events && state.events.length > 0);
    if (hasExistingData && !this.isDefaultSampleData()) {
      this.openModeChooserModal(false);
      return;
    }

    if (this.isDefaultSampleData()) {
      this.openModeChooserModal(true);
      return;
    }

    // Workspace is already empty: jump right into hands-on setup
    this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: true, isSandbox: false });
  },

  /**
   * Modal shown when launching the tutorial while classes/events already exist in the planner.
   */
  openModeChooserModal(isSampleData = false) {
    this.removeChooserModal();
    const backdrop = document.createElement('div');
    backdrop.id = 'tour-chooser-backdrop';
    backdrop.className = 'modal-backdrop active';
    backdrop.style.zIndex = '2150';

    const classCount = (state.classes || []).length;
    const subtitle = isSampleData
      ? 'Your planner currently holds sample demo classes. How would you like to run the interactive tutorial?'
      : `You have ${classCount} existing class${classCount === 1 ? '' : 'es'} in ${state.academicYear}. Choose how to run the tutorial without losing any of your work:`;

    backdrop.innerHTML = `
      <div class="modal tour-hub-modal" style="max-width: 580px; width: 95%;">
        <div class="modal-header">
          <div class="modal-title" style="display:flex; align-items:center; gap:0.5rem; color:var(--primary);">
            <span>🎓</span>
            <span>Launch Interactive Tutorial</span>
          </div>
          <button type="button" class="modal-close" id="btn-tour-chooser-close">&times;</button>
        </div>
        <p style="font-size:0.85rem; color:var(--text-muted); line-height:1.5; margin-bottom:0.95rem;">
          ${escapeHtml(subtitle)}
        </p>
        <div class="tour-mode-options">
          ${isSampleData ? `
            <button type="button" class="tour-mode-option-btn is-recommended" id="btn-tour-mode-clean">
              <div class="tour-mode-option-icon">✨</div>
              <div>
                <div class="tour-mode-option-title">Start Clean &amp; Build My First Real Class <span class="tour-rec-pill">Recommended</span></div>
                <div class="tour-mode-option-desc">Clears the sample demo data permanently so you can set up one of your real classes and keep what you build.</div>
              </div>
            </button>
          ` : ''}
          <button type="button" class="tour-mode-option-btn ${!isSampleData ? 'is-recommended' : ''}" id="btn-tour-mode-sandbox">
            <div class="tour-mode-option-icon">🧪</div>
            <div>
              <div class="tour-mode-option-title">Practice in a Fresh Temporary Planner ${!isSampleData ? '<span class="tour-rec-pill">Hands-On</span>' : ''}</div>
              <div class="tour-mode-option-desc">Opens a blank practice planner so you can try creating a class &amp; Week 1 lessons hands-on. Revert anytime during the tutorial or automatically at the end — your existing classes stay 100% safe!</div>
            </div>
          </button>
          <button type="button" class="tour-mode-option-btn" id="btn-tour-mode-existing">
            <div class="tour-mode-option-icon">👀</div>
            <div>
              <div class="tour-mode-option-title">Step Through Features With My Existing Classes</div>
              <div class="tour-mode-option-desc">Walks through Views 1–5 (Terms, Timetable, Curriculum, Master Pacing &amp; Whiteboard Mode) directly alongside your current classes without replacing or changing anything.</div>
            </div>
          </button>
          <button type="button" class="tour-mode-option-btn" id="btn-tour-mode-power">
            <div class="tour-mode-option-icon">⚡</div>
            <div>
              <div class="tour-mode-option-title">Power Features Tour Only (5 Quick Stops)</div>
              <div class="tour-mode-option-desc">Jump straight to .docx Word Builder, Parallel Class Linking, 3-Pass Conflict Resolution, Lock Threshold &amp; Whiteboard Timer with your existing setup.</div>
            </div>
          </button>
        </div>
        <div style="display:flex; justify-content:flex-end; margin-top:1.15rem;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tour-chooser-cancel">Cancel</button>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeChooser = () => this.removeChooserModal();
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeChooser();
    });
    document.getElementById('btn-tour-chooser-close')?.addEventListener('click', closeChooser);
    document.getElementById('btn-tour-chooser-cancel')?.addEventListener('click', closeChooser);

    document.getElementById('btn-tour-mode-clean')?.addEventListener('click', () => {
      closeChooser();
      this.prepareCleanWorkspaceForFirstTime();
      this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: true, isSandbox: false });
    });

    document.getElementById('btn-tour-mode-sandbox')?.addEventListener('click', () => {
      closeChooser();
      this.enterSandboxPracticeMode();
      this.beginSession({ stage: 'setup', mode: 'build', isCleanStart: false, isSandbox: true });
    });

    document.getElementById('btn-tour-mode-existing')?.addEventListener('click', () => {
      closeChooser();
      this.beginSession({ stage: 'setup', mode: 'browse', isCleanStart: false, isSandbox: false });
    });

    document.getElementById('btn-tour-mode-power')?.addEventListener('click', () => {
      closeChooser();
      this.beginSession({ stage: 'power', mode: 'browse', isCleanStart: false, isSandbox: false });
    });
  },

  removeChooserModal() {
    const el = document.getElementById('tour-chooser-backdrop');
    if (el) el.remove();
  },

  removeCompletionModal() {
    const el = document.getElementById('tour-completion-backdrop');
    if (el) el.remove();
  },

  beginSession({ stage = 'setup', mode = 'build', isCleanStart = false, isSandbox = false } = {}) {
    this.removeChooserModal();
    this.removeCompletionModal();
    this.isActive = true;
    this.stage = stage;
    this.mode = mode;
    this.isCleanStart = Boolean(isCleanStart);
    this.isSandbox = Boolean(isSandbox);
    this.isMinimized = false;
    this.currentStep = 0;
    this.visitedWhiteboardInStep6 = false;
    this.initialClassIds = new Set((state.classes || []).map(c => c.id));
    this.initialSlotKeys = new Set(Object.keys(state.timetableSlots || {}));
    this.trackedClassId = null;

    this.showStep(0);
  },

  getActiveSteps() {
    return this.stage === 'power' ? this.powerSteps : this.setupSteps;
  },

  /**
   * Resolves which class the user created or is actively viewing during Stage 1.
   */
  resolveTrackedClassId() {
    const classes = state.classes || [];
    if (classes.length === 0) {
      this.trackedClassId = null;
      return null;
    }

    if (
      this.trackedClassId &&
      !this.initialClassIds.has(this.trackedClassId) &&
      classes.some(c => c.id === this.trackedClassId)
    ) {
      return this.trackedClassId;
    }

    const newlyCreated = classes.filter(c => !this.initialClassIds.has(c.id));
    if (newlyCreated.length > 0) {
      this.trackedClassId = newlyCreated[newlyCreated.length - 1].id;
      return this.trackedClassId;
    }

    const slotsMap = state.timetableSlots || {};
    const newSlotKeys = Object.keys(slotsMap).filter(k => !this.initialSlotKeys.has(k));
    if (newSlotKeys.length > 0) {
      const lastVal = slotsMap[newSlotKeys[newSlotKeys.length - 1]];
      const assignedId = typeof lastVal === 'string' ? lastVal : lastVal?.classId;
      if (assignedId && classes.some(c => c.id === assignedId)) {
        this.trackedClassId = assignedId;
        return this.trackedClassId;
      }
    }

    if (this.trackedClassId && classes.some(c => c.id === this.trackedClassId)) {
      return this.trackedClassId;
    }

    if (LessonUI.selectedClassId && classes.some(c => c.id === LessonUI.selectedClassId)) {
      this.trackedClassId = LessonUI.selectedClassId;
      return this.trackedClassId;
    }

    this.trackedClassId = classes[0].id;
    return this.trackedClassId;
  },

  /**
   * Computes live timetable & lesson stats for the tracked class in Term 1's first week.
   */
  getTrackedClassStats() {
    const t1 = state.terms && state.terms[0];
    const weekNums = t1 ? TermManager.getTermWeekNumbers(t1) : [1];
    const week1Num = weekNums[0] !== undefined ? weekNums[0] : 1;

    const classId = this.resolveTrackedClassId();
    const classObj = classId ? (state.classes || []).find(c => c.id === classId) : null;

    let effectiveClassObj = classObj;
    const hasNewSlotAssignment = Object.keys(state.timetableSlots || {}).some(k => !this.initialSlotKeys.has(k));
    if (
      this.stage === 'setup' &&
      this.mode === 'build' &&
      this.currentStep === 2 &&
      classObj &&
      this.initialClassIds.has(classObj.id) &&
      !hasNewSlotAssignment
    ) {
      effectiveClassObj = null;
    }

    if (!effectiveClassObj) {
      return {
        classObj: null,
        totalCycleSlots: 0,
        week1Num,
        week1SlotsCount: 0,
        lessonsCount: 0,
        hasLiSc: false,
        hasClasswork: false
      };
    }

    const cid = effectiveClassObj.id;
    let totalCycleSlots = 0;
    const slotsMap = state.timetableSlots || {};
    const maxCycle = state.timetableCycleWeeks || 2;
    Object.keys(slotsMap).forEach(k => {
      const parts = k.split('_');
      const wk = parseInt(parts[0], 10);
      if (wk >= 1 && wk <= maxCycle) {
        const val = slotsMap[k];
        const assignedId = typeof val === 'string' ? val : val?.classId;
        if (assignedId === cid) totalCycleSlots++;
      }
    });

    let week1SlotsCount = 0;
    if (t1) {
      const range = TermManager.getWeekDateRange(t1, week1Num);
      if (range && range.mondayDateStr && range.fridayDateStr) {
        const avail = Scheduler.getAvailableSlots(cid);
        week1SlotsCount = avail.filter(
          s => s.termId === t1.id && s.date >= range.mondayDateStr && s.date <= range.fridayDateStr
        ).length;
      }
    }
    if (week1SlotsCount === 0 && totalCycleSlots > 0) {
      week1SlotsCount = Math.max(1, Math.round(totalCycleSlots / maxCycle));
    }

    const lessons = (state.lessonPlans && state.lessonPlans[cid]) || [];
    const hasLiSc = lessons.some(
      l =>
        (Array.isArray(l?.learningIntentions) && l.learningIntentions.length > 0) ||
        (Array.isArray(l?.successCriteria) && l.successCriteria.length > 0)
    );
    const hasClasswork = lessons.some(l => Scheduler.lessonHasTasks(l));

    return {
      classObj: effectiveClassObj,
      totalCycleSlots,
      week1Num,
      week1SlotsCount,
      lessonsCount: lessons.length,
      hasLiSc,
      hasClasswork
    };
  },

  isAnyAppModalOpen() {
    if (DocxImportUI && DocxImportUI.isActiveView) return true;
    const activeModals = document.querySelectorAll('.modal-backdrop.active');
    for (const m of activeModals) {
      if (m.id !== 'tour-chooser-backdrop' && m.id !== 'tour-completion-backdrop') {
        return true;
      }
    }
    return false;
  },

  isWhiteboardOpen() {
    const wb = document.getElementById('modal-whiteboard-backdrop');
    return Boolean(wb && wb.classList.contains('active'));
  },

  closeAllModalsExceptWhiteboard(closeWhiteboardToo = false) {
    document.querySelectorAll('.modal-backdrop.active').forEach(m => {
      if (!closeWhiteboardToo && m.id === 'modal-whiteboard-backdrop') return;
      if (m.id === 'modal-whiteboard-backdrop' && typeof window !== 'undefined' && window.ClassTimer) {
        window.ClassTimer.onExitWhiteboardView();
      }
      m.classList.remove('active');
    });
  },

  showStep(index) {
    const steps = this.getActiveSteps();
    if (index < 0 || index >= steps.length) return;

    this.isActive = true;
    this.currentStep = index;
    const step = steps[index];

    this.closeAllModalsExceptWhiteboard(true);

    document.querySelectorAll('.tour-target-highlighted').forEach(el => {
      el.classList.remove('tour-target-highlighted');
    });

    if (typeof window !== 'undefined' && typeof window.switchView === 'function' && step.view) {
      window.switchView(step.view);
    }

    if (typeof step.onEnter === 'function') {
      try {
        step.onEnter(this);
      } catch (err) {
        console.warn('[Tutorial] step.onEnter warning:', err);
      }
    }

    setTimeout(() => {
      if (!this.isActive) return;
      this.renderCurrentStep();
    }, 90);
  },

  getTargetElement(step) {
    if (!step) return null;
    if (step.targetSelector) {
      const el = document.querySelector(step.targetSelector);
      if (el) return el;
    }
    if (step.fallbackId) {
      return document.getElementById(step.fallbackId);
    }
    if (step.targetId) {
      return document.getElementById(step.targetId);
    }
    return null;
  },

  renderCurrentStep() {
    if (!this.isActive) return;
    const steps = this.getActiveSteps();
    const step = steps[this.currentStep];
    if (!step) return;

    if (this.isWhiteboardOpen() && step.id === 'setup-homework-whiteboard') {
      this.visitedWhiteboardInStep6 = true;
    }

    const targetEl = this.getTargetElement(step);
    document.querySelectorAll('.tour-target-highlighted').forEach(el => {
      if (el !== targetEl) el.classList.remove('tour-target-highlighted');
    });

    const modalOpen = this.isAnyAppModalOpen();
    if (targetEl && !modalOpen) {
      targetEl.classList.add('tour-target-highlighted');
    } else if (targetEl) {
      targetEl.classList.remove('tour-target-highlighted');
    }

    this.updateSpotlightRing(targetEl, modalOpen);
    this.renderCoachCard(step, modalOpen);
  },

  updateSpotlightRing(targetEl, modalOpen = false) {
    let ring = document.getElementById('tour-ring');
    if (!ring) {
      ring = document.createElement('div');
      ring.id = 'tour-ring';
      ring.className = 'tour-spotlight-ring';
      document.body.appendChild(ring);
    }

    const legacyBackdrop = document.getElementById('tour-backdrop');
    if (legacyBackdrop) legacyBackdrop.remove();

    if (!targetEl || modalOpen) {
      ring.style.opacity = '0';
      ring.style.pointerEvents = 'none';
      return;
    }

    const rect = targetEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      ring.style.opacity = '0';
      return;
    }

    ring.style.opacity = '1';
    ring.style.top = `${window.scrollY + rect.top - 6}px`;
    ring.style.left = `${window.scrollX + rect.left - 6}px`;
    ring.style.width = `${rect.width + 12}px`;
    ring.style.height = `${rect.height + 12}px`;
  },

  renderCoachCard(step, modalOpen = false) {
    let tooltip = document.getElementById('tour-tooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'tour-tooltip';
      document.body.appendChild(tooltip);
    }

    const steps = this.getActiveSteps();
    const total = steps.length;
    const stepNum = this.currentStep + 1;
    const pct = Math.round((stepNum / total) * 100);
    const isFirst = this.currentStep === 0;
    const isLast = this.currentStep === total - 1;

    const ctx = {
      isCleanStart: this.isCleanStart,
      isSandbox: this.isSandbox,
      mode: this.mode,
      stats: this.getTrackedClassStats(),
      visitedWhiteboard: this.visitedWhiteboardInStep6
    };

    const actionDone = typeof step.isActionSatisfied === 'function'
      ? Boolean(step.isActionSatisfied(ctx))
      : true;

    tooltip.className = `tour-coach-card dock-${this.dockPosition}${this.isMinimized ? ' is-minimized' : ''}${modalOpen ? ' over-modal' : ''}`;

    const stageLabel = this.stage === 'power'
      ? '⚡ Stage 2: Power Features'
      : (this.mode === 'browse'
          ? '👀 Existing Classes Tour'
          : (this.isSandbox ? '🧪 Sandbox Practice' : '🎓 Stage 1: First Class Setup'));

    const revertTitleAttr = this.isSandbox
      ? 'Revert practice changes and restore your real classes & timetable'
      : 'Exit tutorial (keeps your current planner)';

    if (this.isMinimized) {
      tooltip.innerHTML = `
        <div class="tour-minimized-bar">
          <span class="tour-minimized-label">${escapeHtml(stageLabel)} (${stepNum}/${total})</span>
          <div style="display:flex; gap:0.35rem; align-items:center;">
            <button type="button" class="tour-icon-ctrl" id="tour-btn-expand" title="Expand tutorial coach">▴ Show</button>
            <button type="button" class="tour-icon-ctrl" id="tour-btn-exit" title="${escapeHtml(revertTitleAttr)}">${this.isSandbox ? '↩️ Revert' : '&times;'}</button>
          </div>
        </div>
      `;
      document.getElementById('tour-btn-expand')?.addEventListener('click', () => {
        this.isMinimized = false;
        this.renderCurrentStep();
      });
      document.getElementById('tour-btn-exit')?.addEventListener('click', () => this.finish());
      return;
    }

    let nextBtnLabel = 'Next →';
    if (this.stage === 'setup') {
      if (isLast) {
        nextBtnLabel = this.mode === 'browse'
          ? '🎉 Summary & Power Features →'
          : '🎉 Finish Setup & Power Features →';
      } else if (this.mode === 'build' && !actionDone) {
        nextBtnLabel = 'Skip Step →';
      } else {
        nextBtnLabel = 'Continue →';
      }
    } else {
      nextBtnLabel = isLast
        ? (this.isSandbox ? '↩️ Finish & Restore My Planner' : '✅ Finish Tour')
        : 'Next Feature →';
    }

    const displayTitle = typeof step.getTitle === 'function' ? step.getTitle(ctx) : step.title;
    const bodyHtml = typeof step.getBody === 'function' ? step.getBody(ctx) : (step.text || '');

    const dotsHtml = steps.map((s, idx) => {
      const cls = idx === this.currentStep ? 'active' : (idx < this.currentStep ? 'done' : '');
      const sTitle = typeof s.getTitle === 'function' ? s.getTitle(ctx) : s.title;
      return `<button type="button" class="tour-step-dot ${cls}" data-step-idx="${idx}" title="Jump to step ${idx + 1}: ${escapeHtml(sTitle)}"></button>`;
    }).join('');

    const sampleFallbackHtml = (this.stage === 'setup' && isFirst && this.isCleanStart && !this.isSandbox && state.classes.length === 0)
      ? `<div style="margin-top:0.55rem; font-size:0.75rem; color:var(--text-muted);">Just exploring without a class handy? <button type="button" id="tour-btn-load-demo" class="tour-inline-link">Load sample demo data instead</button></div>`
      : '';

    const sandboxHeaderBtnHtml = this.isSandbox
      ? `<button type="button" class="tour-revert-pill-btn" id="tour-btn-revert-now" title="Discard sandbox practice and restore your real classes &amp; timetable immediately">↩️ Revert to My Planner</button>`
      : '';

    tooltip.innerHTML = `
      <div class="tour-coach-header">
        <div class="tour-coach-meta">
          <span class="tour-stage-badge">${escapeHtml(this.isSandbox ? '🧪 Sandbox • ' + (step.badge || stageLabel) : (step.badge || stageLabel))}</span>
          <span class="tour-step-counter">${stepNum}/${total}</span>
        </div>
        <div class="tour-coach-window-ctrls">
          ${sandboxHeaderBtnHtml}
          <button type="button" class="tour-icon-ctrl" id="tour-btn-flip-dock" title="Move card to ${this.dockPosition === 'bottom-right' ? 'left' : 'right'} corner">⇄</button>
          <button type="button" class="tour-icon-ctrl" id="tour-btn-minimize" title="Minimize card while working">—</button>
          <button type="button" class="tour-icon-ctrl" id="tour-btn-exit" title="${escapeHtml(revertTitleAttr)}">&times;</button>
        </div>
      </div>

      <div class="tour-progress-track">
        <div class="tour-progress-fill" style="width:${pct}%;"></div>
      </div>

      <h4 class="tour-coach-title">${displayTitle}</h4>

      <div class="tour-coach-body">
        ${bodyHtml}
        ${sampleFallbackHtml}
      </div>

      ${step.tip ? `<div class="tour-coach-tip">${step.tip}</div>` : ''}

      <div class="tour-coach-footer">
        <div style="display:flex; align-items:center; gap:0.45rem;">
          ${!isFirst
            ? `<button type="button" id="tour-prev-btn" class="btn btn-secondary btn-xs">← Back</button>`
            : `<button type="button" id="tour-skip-btn" class="btn btn-secondary btn-xs" title="${escapeHtml(revertTitleAttr)}">${this.isSandbox ? '↩️ Revert' : 'Exit'}</button>`
          }
          <div class="tour-dots-row">${dotsHtml}</div>
        </div>
        <button type="button" id="tour-next-btn" class="btn ${(!actionDone && this.mode === 'build' && this.stage === 'setup' && !isLast) ? 'btn-secondary' : 'btn-primary'} btn-sm" style="font-weight:700;">
          ${nextBtnLabel}
        </button>
      </div>
    `;

    document.getElementById('tour-btn-flip-dock')?.addEventListener('click', () => {
      this.dockPosition = this.dockPosition === 'bottom-right' ? 'bottom-left' : 'bottom-right';
      this.renderCurrentStep();
    });

    document.getElementById('tour-btn-minimize')?.addEventListener('click', () => {
      this.isMinimized = true;
      this.renderCurrentStep();
    });

    document.getElementById('tour-btn-revert-now')?.addEventListener('click', () => this.finish());
    document.getElementById('tour-btn-exit')?.addEventListener('click', () => this.finish());
    document.getElementById('tour-skip-btn')?.addEventListener('click', () => this.finish());

    document.getElementById('tour-prev-btn')?.addEventListener('click', () => {
      this.showStep(this.currentStep - 1);
    });

    document.getElementById('tour-next-btn')?.addEventListener('click', () => {
      if (isLast) {
        if (this.stage === 'setup') {
          this.openSetupCompletionHub();
        } else {
          this.finish(false, true);
        }
      } else {
        this.showStep(this.currentStep + 1);
      }
    });

    document.getElementById('tour-btn-load-demo')?.addEventListener('click', () => {
      state.resetToDefault();
      state.data.tutorialCompleted = false;
      state.saveState();
      LessonUI.selectedClassId = state.classes[0]?.id || null;
      MasterScheduleUI.selectedClassIds = ['ALL'];
      if (typeof window !== 'undefined') {
        if (typeof window.updateCurrentDateDisplay === 'function') window.updateCurrentDateDisplay();
        if (typeof window.refreshAllViews === 'function') window.refreshAllViews(true, false);
      }
      this.isCleanStart = false;
      this.mode = 'browse';
      this.initialClassIds = new Set((state.classes || []).map(c => c.id));
      showToastNotification('📚 Sample demo classes loaded for browsing!');
      this.renderCurrentStep();
    });

    tooltip.querySelectorAll('.tour-step-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        const idx = parseInt(dot.getAttribute('data-step-idx'), 10);
        if (!isNaN(idx)) this.showStep(idx);
      });
    });
  },

  /**
   * Celebratory Hub after Stage 1: summarizes the session and offers Stage 2 Power Features Tour.
   * When in Sandbox mode, closing/finishing restores 100% of the user's real classes & timetable!
   */
  openSetupCompletionHub() {
    this.cleanupSpotlightElements();
    this.isActive = false;
    if (!this.isSandbox) {
      state.data.tutorialCompleted = true;
      state.saveState();
    }

    const stats = this.getTrackedClassStats();
    this.removeCompletionModal();

    const backdrop = document.createElement('div');
    backdrop.id = 'tour-completion-backdrop';
    backdrop.className = 'modal-backdrop active';
    backdrop.style.zIndex = '2150';

    let builtSummaryHtml = '';
    if (this.isSandbox) {
      const savedClassesCount = (this.sandboxSnapshot?.stateData?.classes || []).length;
      const practiceDetail = stats.classObj
        ? `You practiced setting up <strong>${escapeHtml(stats.classObj.name)}</strong> (${stats.totalCycleSlots} slot${stats.totalCycleSlots === 1 ? '' : 's'}, ${stats.lessonsCount} lesson${stats.lessonsCount === 1 ? '' : 's'}).`
        : 'Hands-on sandbox walkthrough complete.';
      builtSummaryHtml = `
        <div class="tour-summary-banner is-sandbox">
          <div style="font-size:1.4rem;">🧪</div>
          <div>
            <div style="font-weight:800; font-size:0.92rem; color:var(--text-main);">
              Sandbox Practice Complete — Your ${savedClassesCount} Real Class${savedClassesCount === 1 ? '' : 'es'} Are Ready to Restore
            </div>
            <div style="font-size:0.81rem; color:var(--text-muted); margin-top:0.15rem;">
              ${practiceDetail} Click <strong>Revert &amp; Restore My Planner</strong> below (or take the 1-min Power Features Tour first — your real planner restores automatically!).
            </div>
          </div>
        </div>
      `;
    } else if (this.mode === 'browse') {
      const existingCount = (state.classes || []).length;
      builtSummaryHtml = `
        <div class="tour-summary-banner is-success">
          <div style="font-size:1.35rem;">🛡️</div>
          <div>
            <div style="font-weight:800; font-size:0.92rem; color:var(--text-main);">
              5-View Walkthrough Complete!
            </div>
            <div style="font-size:0.81rem; color:var(--text-muted); margin-top:0.15rem;">
              All <strong>${existingCount}</strong> of your existing class${existingCount === 1 ? '' : 'es'}, timetable slots, and lessons remain completely untouched.
            </div>
          </div>
        </div>
      `;
    } else if (stats.classObj) {
      builtSummaryHtml = `
        <div class="tour-summary-banner is-success">
          <div style="font-size:1.4rem;">🎉</div>
          <div>
            <div style="font-weight:800; font-size:0.92rem; color:var(--text-main);">
              ${escapeHtml(stats.classObj.name)} is live in your ${state.academicYear} planner!
            </div>
            <div style="font-size:0.81rem; color:var(--text-muted); margin-top:0.15rem;">
              <strong>${stats.totalCycleSlots}</strong> timetable slot${stats.totalCycleSlots === 1 ? '' : 's'}/cycle &nbsp;•&nbsp;
              <strong>${stats.lessonsCount}</strong> lesson${stats.lessonsCount === 1 ? '' : 's'} planned &nbsp;•&nbsp;
              Saved automatically to your device
            </div>
          </div>
        </div>
      `;
    } else {
      builtSummaryHtml = `
        <div class="tour-summary-banner">
          <div style="font-size:1.35rem;">✨</div>
          <div>
            <div style="font-weight:800; font-size:0.92rem; color:var(--text-main);">Core 5-View Walkthrough Complete!</div>
            <div style="font-size:0.81rem; color:var(--text-muted); margin-top:0.15rem;">
              You can add your classes anytime in <strong>2. Timetable Rotation</strong> or re-run this guide from <strong>⚙️ Settings</strong> or <strong>? Help</strong>.
            </div>
          </div>
        </div>
      `;
    }

    const doneBtnLabel = this.isSandbox
      ? '↩️ Revert & Restore My Planner'
      : '✅ Done — Start Planning';

    backdrop.innerHTML = `
      <div class="modal tour-hub-modal" style="max-width: 640px; width: 95%;">
        <div class="modal-header">
          <div class="modal-title" style="display:flex; align-items:center; gap:0.5rem; color:var(--primary);">
            <span>🚀</span>
            <span>${this.mode === 'browse' ? 'Walkthrough Summary & Power Features' : 'Setup Complete — Explore Power Features'}</span>
          </div>
          <button type="button" class="modal-close" id="btn-tour-hub-close">&times;</button>
        </div>

        ${builtSummaryHtml}

        <div style="font-weight:800; font-size:0.85rem; color:var(--text-main); margin:0.95rem 0 0.5rem;">
          Power Features Ready Whenever You Need Them:
        </div>

        <div class="tour-power-grid">
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">📄 .docx Curriculum Builder</div>
            <div class="tour-power-tile-desc">Convert Word lesson tables into JSON or merge LI/SC &amp; tasks into an existing sequence.</div>
          </div>
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">🔗 Parallel Class Linking</div>
            <div class="tour-power-tile-desc">Pair parallel classes to sync curriculum &amp; weekly homework 1-to-1, or transfer units across years.</div>
          </div>
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">⚡ 3-Pass Conflict Resolver</div>
            <div class="tour-power-tile-desc">Tag 🎈 Floats, ⭐ Revisions, 🎯 Assessments &amp; 📌 Pins — deficits resolve non-destructively.</div>
          </div>
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">🔒 Lock Threshold &amp; Blockouts</div>
            <div class="tour-power-tile-desc">Freeze past taught lessons in place and share whole-school blockout JSON lists with staff.</div>
          </div>
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">⏱️ Whiteboard Timer &amp; Pacer</div>
            <div class="tour-power-tile-desc">Bell-synced countdown timer with draggable 3m/5m breaks, LI &amp; SC cards, and Auto-Fit zoom.</div>
          </div>
          <div class="tour-power-tile">
            <div class="tour-power-tile-title">🛡️ Backups, Themes &amp; Hotkeys</div>
            <div class="tour-power-tile-desc">Dual LocalStorage + IndexedDB saving, JSON backup/restore, 7 accent themes &amp; <code>1</code>–<code>5</code> / <code>?</code> shortcuts.</div>
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.65rem; margin-top:1.25rem; flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-tour-hub-open-help">❓ Open Full Help Guide</button>
          <div style="display:flex; gap:0.55rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-tour-hub-start-power" style="font-weight:700;">⚡ Take 1-Min Power Features Tour</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-tour-hub-done" style="font-weight:700;">${doneBtnLabel}</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const closeHubAndRestoreIfNeeded = () => {
      const wasSandbox = this.isSandbox;
      this.finish(false, false);
      if (!wasSandbox) {
        showToastNotification('🎓 Tutorial complete! Your planner is ready.');
      }
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeHubAndRestoreIfNeeded();
    });
    document.getElementById('btn-tour-hub-close')?.addEventListener('click', closeHubAndRestoreIfNeeded);
    document.getElementById('btn-tour-hub-done')?.addEventListener('click', closeHubAndRestoreIfNeeded);

    document.getElementById('btn-tour-hub-start-power')?.addEventListener('click', () => {
      this.removeCompletionModal();
      // If user was in Sandbox mode, restore their real planner first so they tour Power Features on their real setup!
      if (this.isSandbox) {
        this.revertSandboxAndRestore(false);
      }
      this.beginSession({ stage: 'power', mode: 'browse', isCleanStart: false, isSandbox: false });
    });

    document.getElementById('btn-tour-hub-open-help')?.addEventListener('click', () => {
      this.finish(false, false);
      if (typeof window !== 'undefined' && window.HelpUI) {
        window.HelpUI.openHelpModal();
      }
    });
  },

  cleanupSpotlightElements() {
    document.querySelectorAll('.tour-target-highlighted').forEach(el => {
      el.classList.remove('tour-target-highlighted');
    });
    ['tour-backdrop', 'tour-ring', 'tour-tooltip'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.remove();
    });
  },

  /**
   * Ends the tutorial cleanly:
   * - If running in Sandbox Practice Mode, automatically reverts to the user's real planner!
   * - Otherwise preserves 100% of user-created classes, slots, and lessons.
   */
  finish(_legacyClearFlag = false, showToast = false) {
    this.isActive = false;
    this.removeChooserModal();
    this.removeCompletionModal();
    this.cleanupSpotlightElements();

    const restoredFromSandbox = this.isSandbox ? this.revertSandboxAndRestore(false) : false;

    if (!state.data.tutorialCompleted) {
      state.data.tutorialCompleted = true;
      state.saveState();
    }

    if (showToast && !restoredFromSandbox) {
      showToastNotification('🎓 Power Features Tour complete! Press ? anytime for Help.');
    }
  },

  scheduleReposition() {
    if (!this.isActive) return;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = requestAnimationFrame(() => {
      this._rafId = null;
      if (!this.isActive) return;
      const steps = this.getActiveSteps();
      const step = steps[this.currentStep];
      if (!step) return;
      const targetEl = this.getTargetElement(step);
      const modalOpen = this.isAnyAppModalOpen();
      this.updateSpotlightRing(targetEl, modalOpen);
    });
  },

  bindGlobalObservers() {
    if (this._boundListeners || typeof window === 'undefined' || typeof document === 'undefined') return;
    this._boundListeners = true;

    window.addEventListener('resize', () => this.scheduleReposition(), { passive: true });
    window.addEventListener('scroll', () => this.scheduleReposition(), { passive: true });

    const triggerLiveRefresh = () => {
      if (!this.isActive) return;
      setTimeout(() => {
        if (this.isActive) this.renderCurrentStep();
      }, 60);
    };

    document.addEventListener('submit', triggerLiveRefresh);
    document.addEventListener('change', (e) => {
      if (!this.isActive) return;
      if (e.target && e.target.closest && e.target.closest('#tour-tooltip')) return;
      triggerLiveRefresh();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('tour-chooser-backdrop')) {
          this.removeChooserModal();
        }
        if (document.getElementById('tour-completion-backdrop')) {
          this.finish(false, false);
        }
      }
    });

    document.addEventListener('click', (e) => {
      const launchSetupBtn = e.target.closest('#btn-help-launch-setup-tour');
      if (launchSetupBtn) {
        e.preventDefault();
        this.closeAllModalsExceptWhiteboard(true);
        this.start();
        return;
      }

      const launchPowerBtn = e.target.closest('#btn-help-launch-power-tour');
      if (launchPowerBtn) {
        e.preventDefault();
        this.closeAllModalsExceptWhiteboard(true);
        this.start('power');
        return;
      }

      if (!this.isActive) return;
      if (e.target && e.target.closest && e.target.closest('#tour-tooltip')) return;

      const classItemBtn = e.target.closest('.class-item-btn');
      if (classItemBtn) {
        const pickedId = classItemBtn.getAttribute('data-id');
        if (pickedId) this.trackedClassId = pickedId;
        triggerLiveRefresh();
        return;
      }

      if (
        e.target.closest(
          'button, .btn, .tt-cell, .nav-btn, .week-tab-btn, .modal-close, .homework-lesson-card, .lesson-card, .master-slot-item'
        ) ||
        (e.target.classList && e.target.classList.contains('modal-backdrop'))
      ) {
        triggerLiveRefresh();
      }
    }, true);

    if (typeof MutationObserver !== 'undefined' && document.body) {
      this._mutationObserver = new MutationObserver((mutations) => {
        if (!this.isActive) return;
        for (const m of mutations) {
          if (
            m.type === 'attributes' &&
            m.attributeName === 'class' &&
            m.target &&
            m.target.classList &&
            m.target.classList.contains('modal-backdrop') &&
            m.target.id !== 'tour-chooser-backdrop' &&
            m.target.id !== 'tour-completion-backdrop'
          ) {
            triggerLiveRefresh();
            break;
          }
        }
      });
      this._mutationObserver.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
      });
    }
  }
};

export const TutorialUI = SpotlightTour;
