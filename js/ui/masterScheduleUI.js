/* ==========================================================================
   Master Schedule View & Conflict Monitor UI (View 4)
   ========================================================================== */

import { state, getClassCellStyles, escapeHtml } from '../state.js';
import { Scheduler } from '../scheduler.js';
import { TermManager } from '../termManager.js';
import { ConflictModal } from './conflictModal.js';
import { CalendarUI } from './calendarUI.js';

function triggerRefresh(force = false, isScheduleEdit = true) {
  if (typeof window !== 'undefined' && typeof window.refreshAllViews === 'function') {
    window.refreshAllViews(force, isScheduleEdit);
  } else if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('planner:stateChanged'));
  }
}

export const MasterScheduleUI = {
  selectedClassIds: ['ALL'],
  startTermId: null,
  startWeekNum: 1,
  endTermId: null,
  endWeekNum: 1,
  rangeMode: 'RANGE', // 'CURRENT_WEEK' or 'RANGE'

  init() {
    this.ensureRangeDefaults();
    this.renderNavBar();
    this.renderConflictBanner();
    this.renderCalendarGrid();
    this.bindEvents();
  },

  showReanalysisOverlay(message = 'Re-analyzing Schedule...') {
    let overlay = document.getElementById('reanalysis-loading-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'reanalysis-loading-overlay';
      overlay.style.cssText = 'position:fixed; inset:0; background:rgba(15, 23, 42, 0.75); backdrop-filter:blur(4px); z-index:2000; display:flex; flex-direction:column; align-items:center; justify-content:center; color:white; font-weight:700; gap:0.85rem; transition:opacity 0.2s ease;';
      overlay.innerHTML = `
        <div class="spinner" style="width:38px; height:38px; border:3px solid rgba(255,255,255,0.2); border-top-color:var(--primary); border-radius:50%; animation:spin 0.8s linear infinite;"></div>
        <div id="reanalysis-overlay-text" style="font-size:0.95rem; font-weight:700;">Re-analyzing Schedule...</div>
      `;
      document.body.appendChild(overlay);
    }
    const textEl = document.getElementById('reanalysis-overlay-text');
    if (textEl) textEl.textContent = message;
    overlay.style.display = 'flex';
    overlay.style.opacity = '1';
  },

  hideReanalysisOverlay() {
    const overlay = document.getElementById('reanalysis-loading-overlay');
    if (overlay) {
      overlay.style.opacity = '0';
      setTimeout(() => {
        overlay.style.display = 'none';
      }, 200);
    }
  },

  ensureRangeDefaults() {
    if (state.terms.length === 0) return;

    if (state.data.masterCalendarRangeMode) {
      this.rangeMode = state.data.masterCalendarRangeMode;
    }

    if (state.data.masterCalendarRange) {
      const saved = state.data.masterCalendarRange;
      if (saved.startTermId && state.terms.find(t => t.id === saved.startTermId)) {
        this.startTermId = saved.startTermId;
      }
      if (typeof saved.startWeekNum === 'number' && !isNaN(saved.startWeekNum)) {
        this.startWeekNum = saved.startWeekNum;
      }
      if (saved.endTermId && state.terms.find(t => t.id === saved.endTermId)) {
        this.endTermId = saved.endTermId;
      }
      if (typeof saved.endWeekNum === 'number' && !isNaN(saved.endWeekNum)) {
        this.endWeekNum = saved.endWeekNum;
      }
    }

    const firstTermWeekNums = TermManager.getTermWeekNumbers(state.terms[0]);
    if (!this.startTermId || !state.terms.find(t => t.id === this.startTermId)) {
      this.startTermId = state.terms[0].id;
      this.startWeekNum = firstTermWeekNums[0];
    } else {
      const stTerm = state.terms.find(t => t.id === this.startTermId);
      const stNums = TermManager.getTermWeekNumbers(stTerm);
      if (!stNums.includes(this.startWeekNum)) {
        this.startWeekNum = stNums[0];
      }
    }

    if (!this.endTermId || !state.terms.find(t => t.id === this.endTermId)) {
      this.endTermId = state.terms[0].id;
      this.endWeekNum = firstTermWeekNums[Math.min(3, firstTermWeekNums.length - 1)];
    } else {
      const enTerm = state.terms.find(t => t.id === this.endTermId);
      const enNums = TermManager.getTermWeekNumbers(enTerm);
      if (!enNums.includes(this.endWeekNum)) {
        this.endWeekNum = enNums[Math.min(3, enNums.length - 1)];
      }
    }
  },

  saveRangeToState() {
    state.data.masterCalendarRange = {
      startTermId: this.startTermId,
      startWeekNum: this.startWeekNum,
      endTermId: this.endTermId,
      endWeekNum: this.endWeekNum
    };
    state.data.masterCalendarRangeMode = this.rangeMode;
    state.saveState();
  },

  getFirstUnlockedDateStr() {
    const lockDate = TermManager.parseLocalDate(state.currentDate);
    if (!lockDate) return '';
    lockDate.setDate(lockDate.getDate() + 1);
    return TermManager.formatLocalDate(lockDate);
  },

  getDefaultFutureBlockoutDate() {
    const minUnlocked = this.getFirstUnlockedDateStr();
    const activeRange = this.getActiveTermWeeksInRange();
    for (const { term, weekNum } of activeRange) {
      const range = TermManager.getWeekDateRange(term, weekNum);
      if (!range.mondayDate) continue;
      for (let idx = 0; idx < 5; idx++) {
        const d = new Date(range.mondayDate);
        d.setDate(d.getDate() + idx);
        const dStr = TermManager.formatLocalDate(d);
        if (!minUnlocked || dStr >= minUnlocked) {
          return dStr;
        }
      }
    }
    return minUnlocked || '';
  },

  _cachedTermWeeks: null,
  _cachedTermsKey: null,

  getAllChronologicalTermWeeks() {
    const currentKey = state.terms.map(t => `${t.id}_${t.startDate}_${t.endDate}_${TermManager.getTermWeeks(t)}_${Boolean(t.startWithWeekZero)}`).join('|');
    if (this._cachedTermWeeks && this._cachedTermsKey === currentKey) {
      return this._cachedTermWeeks;
    }

    const sortedTerms = [...state.terms].sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')));
    const list = [];
    sortedTerms.forEach(term => {
      const weekNums = TermManager.getTermWeekNumbers(term);
      weekNums.forEach(w => {
        list.push({ term, weekNum: w });
      });
    });

    this._cachedTermWeeks = list;
    this._cachedTermsKey = currentKey;
    return list;
  },

  getActiveTermWeeksInRange() {
    this.ensureRangeDefaults();
    const allList = this.getAllChronologicalTermWeeks();
    if (allList.length === 0) return [];

    if (this.rangeMode === 'CURRENT_WEEK') {
      const currentD = state.currentDate;
      const match = allList.find(item => {
        const range = TermManager.getWeekDateRange(item.term, item.weekNum);
        return Boolean(range.mondayDateStr && range.fridayDateStr && currentD >= range.mondayDateStr && currentD <= range.fridayDateStr);
      });

      if (match) return [match];

      const termMatch = state.terms.find(t => currentD >= t.startDate && currentD <= t.endDate);
      if (termMatch) {
        return [{ term: termMatch, weekNum: TermManager.getWeekNumberForDate(termMatch, currentD) }];
      }

      return [allList[0]];
    }

    let startIdx = allList.findIndex(item => item.term.id === this.startTermId && item.weekNum === this.startWeekNum);
    let endIdx = allList.findIndex(item => item.term.id === this.endTermId && item.weekNum === this.endWeekNum);

    if (startIdx === -1) startIdx = 0;
    if (endIdx === -1) endIdx = Math.min(3, allList.length - 1);

    if (startIdx > endIdx) {
      const temp = startIdx;
      startIdx = endIdx;
      endIdx = temp;
    }

    return allList.slice(startIdx, endIdx + 1);
  },

  renderNavBar() {
    const container = document.getElementById('master-calendar-nav-bar');
    if (!container) return;

    this.ensureRangeDefaults();

    let classPillsHtml = `<button class="pill-btn ${this.selectedClassIds.includes('ALL') ? 'active' : ''}" data-type="class" data-id="ALL">All Classes</button>`;
    state.classes.forEach(c => {
      const active = this.selectedClassIds.includes(c.id) ? 'active' : '';
      const cellStyle = getClassCellStyles(c.color, state.theme === 'dark');
      classPillsHtml += `<button class="pill-btn ${active}" data-type="class" data-id="${escapeHtml(c.id)}"><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${cellStyle.dotBg}; border:${cellStyle.dotBorder}; margin-right:4px; vertical-align:middle;"></span>${escapeHtml(c.name)}</button>`;
    });

    const termOptions = state.terms.map(t => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
    const activeRange = this.getActiveTermWeeksInRange();

    const isCurrentWeekMode = this.rangeMode === 'CURRENT_WEEK';

    container.innerHTML = `
      <div class="master-nav-bar" style="display:flex; flex-direction:column; gap:0.75rem;">
        <div class="nav-row" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem;">
          <div style="display:flex; align-items:center; gap:0.5rem;">
            <span style="font-weight:700; font-size:0.85rem; color:var(--text-muted);">Class Filter:</span>
            <div class="pills-group">${classPillsHtml}</div>
          </div>

          <div class="master-mode-switch-wrapper" style="display:flex; align-items:center; gap:0.5rem; padding:0.25rem 0.6rem; border-radius:30px; border:1px solid var(--border-color);">
            <button type="button" class="btn btn-xs ${isCurrentWeekMode ? 'btn-primary' : 'btn-secondary'}" id="btn-master-mode-week" style="border-radius:20px; font-size:0.75rem; font-weight:700;">Current Week</button>
            <button type="button" class="btn btn-xs ${!isCurrentWeekMode ? 'btn-primary' : 'btn-secondary'}" id="btn-master-mode-range" style="border-radius:20px; font-size:0.75rem; font-weight:700;">Date Range</button>
          </div>
        </div>

        <div class="nav-row master-range-bar" style="padding:0.6rem 0.85rem; border-radius:var(--radius-md); border:1px solid var(--border-color); display:flex; align-items:center; gap:1rem; flex-wrap:wrap; opacity:${isCurrentWeekMode ? 0.6 : 1};">
          <span style="font-weight:700; font-size:0.85rem; color:var(--primary);">Term & Week Range:</span>
          
          <div style="display:flex; align-items:center; gap:0.4rem;">
            <span style="font-size:0.8rem; color:var(--text-muted); font-weight:600;">From:</span>
            <select id="master-start-term-select" class="form-control" ${isCurrentWeekMode ? 'disabled' : ''} style="width:auto; font-size:0.82rem; padding:0.25rem 0.5rem; border-color:var(--primary);">${termOptions}</select>
            <select id="master-start-week-select" class="form-control" ${isCurrentWeekMode ? 'disabled' : ''} style="width:auto; font-size:0.82rem; padding:0.25rem 0.5rem; border-color:var(--primary);"></select>
          </div>

          <div style="display:flex; align-items:center; gap:0.4rem;">
            <span style="font-size:0.8rem; color:var(--text-muted); font-weight:600;">To:</span>
            <select id="master-end-term-select" class="form-control" ${isCurrentWeekMode ? 'disabled' : ''} style="width:auto; font-size:0.82rem; padding:0.25rem 0.5rem; border-color:var(--primary);">${termOptions}</select>
            <select id="master-end-week-select" class="form-control" ${isCurrentWeekMode ? 'disabled' : ''} style="width:auto; font-size:0.82rem; padding:0.25rem 0.5rem; border-color:var(--primary);"></select>
          </div>

          <div style="font-size:0.8rem; font-weight:700; color:var(--accent-teal); margin-left:auto;">
            ${isCurrentWeekMode ? `Showing Current Week (${TermManager.formatDisplayDate(state.currentDate)})` : `Showing ${activeRange.length} ${activeRange.length === 1 ? 'Week' : 'Weeks'} Inclusive`}
          </div>
        </div>
      </div>
    `;

    this.populateRangeDropdowns();
    this.bindNavBarSelectEvents();
  },

  populateRangeDropdowns() {
    const startTermSelect = document.getElementById('master-start-term-select');
    const startWeekSelect = document.getElementById('master-start-week-select');
    const endTermSelect = document.getElementById('master-end-term-select');
    const endWeekSelect = document.getElementById('master-end-week-select');

    if (!startTermSelect || !startWeekSelect || !endTermSelect || !endWeekSelect) return;

    startTermSelect.value = this.startTermId;
    endTermSelect.value = this.endTermId;

    const populateWeeks = (termId, selectEl, currentVal) => {
      const term = state.terms.find(t => t.id === termId) || state.terms[0];
      const weekNums = term ? TermManager.getTermWeekNumbers(term) : [1];
      selectEl.innerHTML = weekNums.map(w => {
        const selected = w === currentVal ? 'selected' : '';
        return `<option value="${w}" ${selected}>Week ${w}</option>`;
      }).join('');
    };

    populateWeeks(this.startTermId, startWeekSelect, this.startWeekNum);
    populateWeeks(this.endTermId, endWeekSelect, this.endWeekNum);
  },

  bindNavBarSelectEvents() {
    const btnModeWeek = document.getElementById('btn-master-mode-week');
    const btnModeRange = document.getElementById('btn-master-mode-range');

    if (btnModeWeek) {
      btnModeWeek.onclick = () => {
        this.rangeMode = 'CURRENT_WEEK';
        this.saveRangeToState();
        this.renderNavBar();
        this.renderCalendarGrid();
      };
    }
    if (btnModeRange) {
      btnModeRange.onclick = () => {
        this.rangeMode = 'RANGE';
        this.saveRangeToState();
        this.renderNavBar();
        this.renderCalendarGrid();
      };
    }

    const startTermSelect = document.getElementById('master-start-term-select');
    const startWeekSelect = document.getElementById('master-start-week-select');
    const endTermSelect = document.getElementById('master-end-term-select');
    const endWeekSelect = document.getElementById('master-end-week-select');

    if (!startTermSelect || !startWeekSelect || !endTermSelect || !endWeekSelect) return;

    startTermSelect.onchange = (e) => {
      this.startTermId = e.target.value;
      this.saveRangeToState();
      this.populateRangeDropdowns();
      this.renderCalendarGrid();
      this.renderNavBar();
    };

    startWeekSelect.onchange = (e) => {
      this.startWeekNum = parseInt(e.target.value, 10);
      this.saveRangeToState();
      this.renderCalendarGrid();
      this.renderNavBar();
    };

    endTermSelect.onchange = (e) => {
      this.endTermId = e.target.value;
      this.saveRangeToState();
      this.populateRangeDropdowns();
      this.renderCalendarGrid();
      this.renderNavBar();
    };

    endWeekSelect.onchange = (e) => {
      this.endWeekNum = parseInt(e.target.value, 10);
      this.saveRangeToState();
      this.renderCalendarGrid();
      this.renderNavBar();
    };
  },

  toggleFilter(type, idOrNum) {
    if (type === 'class') {
      if (idOrNum === 'ALL') {
        this.selectedClassIds = ['ALL'];
      } else {
        this.selectedClassIds = this.selectedClassIds.filter(x => x !== 'ALL');
        if (this.selectedClassIds.includes(idOrNum)) {
          this.selectedClassIds = this.selectedClassIds.filter(x => x !== idOrNum);
        } else {
          this.selectedClassIds.push(idOrNum);
        }
        if (this.selectedClassIds.length === 0) {
          this.selectedClassIds = ['ALL'];
        }
      }
    }
  },

  renderConflictBanner() {
    const container = document.getElementById('master-conflict-container');
    if (!container) return;

    if (this.selectedClassIds.includes('ALL') || this.selectedClassIds.length > 1) {
      container.innerHTML = '';
      return;
    }

    const singleClassId = this.selectedClassIds[0];
    const conflicts = Scheduler.analyzeConflicts(singleClassId);

    if (conflicts.length === 0) {
      container.innerHTML = '';
      return;
    }

    const primaryConflict = conflicts[0];
    const targetTitle = primaryConflict.testLesson ? primaryConflict.testLesson.title : 'Milestone';
    const dateText = primaryConflict.isPinnedConflict
      ? `${primaryConflict.testDate} • 📌 Pinned`
      : primaryConflict.testDate;

    container.innerHTML = `
      <div class="conflict-banner">
        <div class="conflict-message">
          <span style="font-size:1.4rem;">⚠️</span>
          <div>
            <strong>Pacing Conflict Detected!</strong><br>
            <span style="font-size:0.85rem; opacity:0.9;">
              Before "${escapeHtml(targetTitle)}" (${escapeHtml(dateText)}): You have <strong>${primaryConflict.availableSlots} available slots</strong> but need <strong>${primaryConflict.requiredLessons} lessons</strong> (${primaryConflict.deficit} missing slot/s).
            </span>
          </div>
        </div>
        <div class="conflict-actions">
          <button class="btn btn-warning btn-sm btn-resolve-conflict" data-class="${escapeHtml(singleClassId)}">
            ⚡ Resolve Conflict
          </button>
        </div>
      </div>
    `;
  },

  renderCalendarGrid() {
    const container = document.getElementById('master-calendar-grid-container');
    if (!container) return;

    const activeRange = this.getActiveTermWeeksInRange();
    if (activeRange.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding:2rem; color:var(--text-dim);">No active term weeks found in the selected range.</div>`;
      return;
    }

    const classScheduleMap = {};
    state.classes.forEach(c => {
      classScheduleMap[c.id] = Scheduler.generateScheduleForClass(c.id).schedule;
    });

    // Optimization: Pre-index all relevant year slots by dateStr once instead of calling getAllClassSlotsForYear per day card
    const slotsByDate = new Map();
    const isAllClasses = this.selectedClassIds.includes('ALL');
    const selectedSet = new Set(this.selectedClassIds);
    const allYearSlots = Scheduler.getAllClassSlotsForYear('ALL');
    allYearSlots.forEach(s => {
      if (isAllClasses || (s.assignedClass && selectedSet.has(s.assignedClass.id))) {
        if (!slotsByDate.has(s.date)) {
          slotsByDate.set(s.date, []);
        }
        slotsByDate.get(s.date).push(s);
      }
    });

    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    let gridHtml = '';

    activeRange.forEach(({ term, weekNum }) => {
      const range = TermManager.getWeekDateRange(term, weekNum);
      if (!range.mondayDate) return;

      gridHtml += `
        <div style="margin-bottom: 1.25rem;">
          <div style="font-weight: 800; font-size: 0.95rem; margin-bottom: 0.5rem; color: var(--primary);">
            📅 ${escapeHtml(term.name)} • Week ${weekNum}
          </div>
          <div class="master-calendar-grid">
      `;

      days.forEach((dayName, idx) => {
        const currentDate = new Date(range.mondayDate);
        currentDate.setDate(currentDate.getDate() + idx);

        const dateStr = TermManager.formatLocalDate(currentDate);
        const isPast = dateStr <= state.currentDate;
        const daySlots = slotsByDate.get(dateStr) || [];

        let slotsHtml = '';
        if (daySlots.length === 0) {
          slotsHtml = `<div style="font-size:0.78rem; color:var(--text-dim); font-style:italic; padding:0.5rem 0;">No classes scheduled</div>`;
        } else {
          daySlots.forEach(s => {
            const classObj = s.assignedClass;
            const blockout = s.blockout;

            if (blockout) {
              slotsHtml += `
                <div class="master-slot-item blockout ${!isPast ? 'is-editable-blockout' : 'is-locked-blockout'}"
                     data-event-id="${escapeHtml(blockout.id)}"
                     data-class-id="${escapeHtml(classObj.id)}"
                     data-date="${escapeHtml(s.date)}"
                     data-period="${escapeHtml(s.periodId)}"
                     title="${!isPast ? `Click to edit blockout event (${escapeHtml(blockout.title)})` : `Locked past blockout (${escapeHtml(blockout.title)})`}">
                  <div class="master-blockout-header">
                    <strong>🚫 ${escapeHtml(blockout.title)}</strong>
                    ${!isPast ? `<button type="button" class="btn-slot-remove-blockout" data-event-id="${escapeHtml(blockout.id)}" data-date="${escapeHtml(s.date)}" title="Remove blockout event (${escapeHtml(blockout.title)})" aria-label="Remove blockout">✕</button>` : ''}
                  </div>
                  <div style="font-size:0.72rem;">${escapeHtml(s.periodName)} (${escapeHtml(s.timeFormatted)}) • ${escapeHtml(classObj.name)}</div>
                </div>
              `;
            } else {
              const classSchedule = classScheduleMap[classObj.id] || [];
              const mapped = classSchedule.find(m => m.slot.date === s.date && m.slot.periodId === s.periodId);
              const lesson = mapped ? mapped.lesson : null;

              let lessonTitle = `<span style="color:var(--text-dim); font-style:italic;">No lesson plan</span>`;
              let periodTilesHtml = '';
              if (lesson) {
                const tiles = [];
                if (lesson.isMerged) {
                  tiles.push(`<span class="master-badge-tile tile-merged" title="Combined / Merged Class">🔀 Merged</span>`);
                }
                if (lesson.isPinned) {
                  tiles.push(`<span class="master-badge-tile tile-pinned master-pin-badge" title="Pinned to this calendar slot">📌 Pinned</span>`);
                }
                if (lesson.isFloat) {
                  tiles.push(`<span class="master-badge-tile tile-float" title="Float / Catch-Up Lesson">🎈 Float</span>`);
                }
                if (lesson.isRevision) {
                  tiles.push(`<span class="master-badge-tile tile-revision" title="Revision Lesson">⭐ Revision</span>`);
                }
                if (lesson.isTestMilestone) {
                  tiles.push(`<span class="master-badge-tile tile-assessment" title="Scheduled Assessment">🎯 Assessment</span>`);
                }
                periodTilesHtml = tiles.join('');
                lessonTitle = `<div><strong>${escapeHtml(lesson.title)}</strong></div>`;
              }

              let slotBtnHtml = '';
              if (!isPast) {
                const actionInfo = Scheduler.checkSlotActionType(classObj.id, s.date, s.periodId, classSchedule);
                if (actionInfo.type === 'REMOVE_FLOAT') {
                  slotBtnHtml = `<button type="button" class="btn btn-danger btn-xs btn-remove-slot-float" data-class="${escapeHtml(classObj.id)}" data-lesson-id="${escapeHtml(actionInfo.lessonId)}" style="white-space:nowrap; padding:0.15rem 0.4rem; font-size:0.7rem;" title="Remove this Float lesson">🗑️ Float</button>`;
                } else if (actionInfo.type === 'REVISION_SHIFT') {
                  slotBtnHtml = `<button type="button" class="btn btn-warning btn-xs btn-shift-slot-revision" data-class="${escapeHtml(classObj.id)}" data-revision-id="${escapeHtml(actionInfo.targetRevisionId)}" data-date="${escapeHtml(s.date)}" data-period="${escapeHtml(s.periodId)}" style="white-space:nowrap; padding:0.15rem 0.4rem; font-size:0.7rem;" title="${escapeHtml(actionInfo.message)}">⭐ + Revision</button>`;
                } else if (actionInfo.type === 'FLOAT') {
                  slotBtnHtml = `<button type="button" class="btn btn-secondary btn-xs btn-insert-slot-float" data-class="${escapeHtml(classObj.id)}" data-date="${escapeHtml(s.date)}" data-period="${escapeHtml(s.periodId)}" style="white-space:nowrap; padding:0.15rem 0.4rem; font-size:0.7rem;" title="Insert Float lesson">🎈 + Float</button>`;
                } else if (actionInfo.type === 'MAX_CAPACITY') {
                  slotBtnHtml = `<button type="button" disabled class="btn btn-secondary btn-xs" style="white-space:nowrap; opacity:0.4; cursor:not-allowed; border-color:transparent; padding:0.15rem 0.4rem; font-size:0.7rem;" title="${escapeHtml(actionInfo.message)}">🔒 Max</button>`;
                }
              }

              const isMerged = Boolean(lesson && lesson.isMerged);
              const isFloat = Boolean(lesson && lesson.isFloat);
              const isPinned = Boolean(lesson && lesson.isPinned);
              const isRevision = Boolean(lesson && lesson.isRevision);
              const isAssessment = Boolean(lesson && lesson.isTestMilestone);

              const isLight = (state.theme === 'light');
              const cellStyle = getClassCellStyles(classObj.color, !isLight);
              const classTitleColor = cellStyle.textColor;
              const slotBg = cellStyle.bg;
              const slotBorder = cellStyle.cardBorder;
              const barColor = cellStyle.accentBar;

              slotsHtml += `
                <div class="master-slot-item ${isMerged ? 'is-merged' : ''} ${isFloat ? 'is-float' : ''} ${isPinned ? 'is-pinned' : ''} ${isRevision ? 'is-revision' : ''} ${isAssessment ? 'is-assessment' : ''}" 
                     draggable="${lesson ? 'true' : 'false'}" 
                     style="background:${slotBg} !important; border:${slotBorder} !important; border-left:4px solid ${barColor} !important; cursor:${lesson ? 'grab' : 'pointer'}; padding:0.55rem; border-radius:var(--radius-sm); margin-bottom:0.4rem;"
                     data-class-id="${escapeHtml(classObj.id)}" ${lesson ? `data-lesson-id="${escapeHtml(lesson.id)}"` : ''}
                     data-date="${escapeHtml(s.date)}" data-period="${escapeHtml(s.periodId)}">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:0.35rem; margin-bottom:0.15rem;">
                    <div style="font-size:0.8rem; color:${classTitleColor}; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:4px;">
                      <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${cellStyle.dotBg}; border:${cellStyle.dotBorder}; flex-shrink:0;"></span>
                      <span>${escapeHtml(classObj.name)}</span>
                    </div>
                    <div style="white-space:nowrap; flex-shrink:0;">
                      ${slotBtnHtml}
                    </div>
                  </div>
                  <div class="master-period-row" style="font-size:0.73rem; color:var(--text-muted); font-weight:700; margin-bottom:0.25rem; display:flex; align-items:center; gap:0.3rem; flex-wrap:wrap;">
                    <span>${escapeHtml(s.periodName)}</span>${periodTilesHtml}
                  </div>
                  <div style="color:var(--text-main); font-weight:600; font-size:0.82rem; line-height:1.25;">
                    ${lessonTitle}
                  </div>
                </div>
              `;
            }
          });
        }

        gridHtml += `
          <div class="master-day-card ${isPast ? 'is-past' : ''}" data-date="${escapeHtml(dateStr)}">
            <div class="master-day-header">
              <div class="master-day-header-row">
                <div>
                  <div class="master-day-name">${dayName} ${isPast ? '🔒' : ''}</div>
                  <div class="master-day-date">${TermManager.formatDisplayDate(dateStr)}</div>
                </div>
                ${!isPast ? `<button type="button" class="btn btn-secondary btn-xs btn-day-add-blockout" data-date="${escapeHtml(dateStr)}" title="Add blockout on ${TermManager.formatDisplayDate(dateStr)}">+ Blockout</button>` : ''}
              </div>
            </div>
            <div class="master-slot-list">
              ${slotsHtml}
            </div>
          </div>
        `;
      });

      gridHtml += `</div></div>`;
    });

    container.innerHTML = gridHtml;
    this.bindDragAndDropEvents();
    this.bindFloatSlotEvents();
  },

  bindFloatSlotEvents() {
    const container = document.getElementById('master-calendar-grid-container');
    if (!container || container._hasFloatListener) return;
    container._hasFloatListener = true;

    container.addEventListener('click', (e) => {
      const addDayBlockoutBtn = e.target.closest('.btn-day-add-blockout');
      if (addDayBlockoutBtn) {
        e.preventDefault();
        e.stopPropagation();
        const dateStr = addDayBlockoutBtn.getAttribute('data-date');
        if (!dateStr || dateStr <= state.currentDate) return;
        CalendarUI.openAddEventModal({
          defaultDate: dateStr,
          defaultClassIds: [...this.selectedClassIds],
          minDate: this.getFirstUnlockedDateStr()
        });
        return;
      }

      const removeBlockoutBtn = e.target.closest('.btn-slot-remove-blockout');
      if (removeBlockoutBtn) {
        e.preventDefault();
        e.stopPropagation();
        const eventId = removeBlockoutBtn.getAttribute('data-event-id');
        const dateStr = removeBlockoutBtn.getAttribute('data-date');
        if (dateStr && dateStr <= state.currentDate) return;
        if (eventId) {
          CalendarUI.deleteEventById(eventId);
        }
        return;
      }

      const editableBlockoutTile = e.target.closest('.master-slot-item.blockout.is-editable-blockout');
      if (editableBlockoutTile && !e.target.closest('button')) {
        e.preventDefault();
        e.stopPropagation();
        const eventId = editableBlockoutTile.getAttribute('data-event-id');
        const dateStr = editableBlockoutTile.getAttribute('data-date');
        if (dateStr && dateStr <= state.currentDate) return;
        if (eventId) {
          CalendarUI.openEditEventModal(eventId, {
            minDate: this.getFirstUnlockedDateStr()
          });
        }
        return;
      }

      const shiftRevisionBtn = e.target.closest('.btn-shift-slot-revision');
      if (shiftRevisionBtn) {
        e.preventDefault();
        e.stopPropagation();
        const classId = shiftRevisionBtn.getAttribute('data-class');
        const revId = shiftRevisionBtn.getAttribute('data-revision-id');
        const date = shiftRevisionBtn.getAttribute('data-date');
        const periodId = shiftRevisionBtn.getAttribute('data-period');

        const lessons = state.lessonPlans[classId] || [];
        const revIdx = lessons.findIndex(l => l.id === revId);
        if (revIdx >= 0) {
          const [revLesson] = lessons.splice(revIdx, 1);
          const { schedule } = Scheduler.generateScheduleForClass(classId);
          const targetSchedIdx = schedule.findIndex(s => s.slot.date === date && s.slot.periodId === periodId);

          let insertIdx = 0;
          if (targetSchedIdx >= 0) {
            let prevLesson = null;
            for (let i = targetSchedIdx - 1; i >= 0; i--) {
              if (schedule[i].lesson && !schedule[i].lesson.isAutofilled) {
                prevLesson = schedule[i].lesson;
                break;
              }
            }
            if (prevLesson) {
              const prevId = Array.isArray(prevLesson.mergedLessonIds)
                ? prevLesson.mergedLessonIds[prevLesson.mergedLessonIds.length - 1]
                : prevLesson.id;
              const prevIdx = lessons.findIndex(l => l.id === prevId);
              if (prevIdx >= 0) insertIdx = prevIdx + 1;
            }
          }

          lessons.splice(insertIdx, 0, revLesson);
          state.saveState();

          this.showReanalysisOverlay('Re-analyzing Schedule & Shifting Revision Class...');
          setTimeout(() => {
            this.hideReanalysisOverlay();
            triggerRefresh(false, true);
          }, 350);
        }
        return;
      }

      const addFloatBtn = e.target.closest('.btn-insert-slot-float');
      if (addFloatBtn) {
        e.preventDefault();
        e.stopPropagation();
        const classId = addFloatBtn.getAttribute('data-class');
        const date = addFloatBtn.getAttribute('data-date');
        const periodId = addFloatBtn.getAttribute('data-period');

        const lessons = state.lessonPlans[classId] || [];
        const { schedule } = Scheduler.generateScheduleForClass(classId);
        const targetSchedIdx = schedule.findIndex(s => s.slot.date === date && s.slot.periodId === periodId);

        let insertIdx = 0;
        if (targetSchedIdx >= 0) {
          let prevLesson = null;
          for (let i = targetSchedIdx - 1; i >= 0; i--) {
            if (schedule[i].lesson && !schedule[i].lesson.isAutofilled) {
              prevLesson = schedule[i].lesson;
              break;
            }
          }
          if (prevLesson) {
            const prevId = Array.isArray(prevLesson.mergedLessonIds)
              ? prevLesson.mergedLessonIds[prevLesson.mergedLessonIds.length - 1]
              : prevLesson.id;
            const prevIdx = lessons.findIndex(l => l.id === prevId);
            if (prevIdx >= 0) insertIdx = prevIdx + 1;
          }
        }

        const prevLesson = insertIdx > 0 ? lessons[insertIdx - 1] : null;
        const nextLesson = insertIdx < lessons.length ? lessons[insertIdx] : null;

        let targetUnit = 'General Curriculum';
        if (prevLesson && prevLesson.unit) {
          targetUnit = prevLesson.unit;
        } else if (nextLesson && nextLesson.unit) {
          targetUnit = nextLesson.unit;
        }

        const floatCount = lessons.filter(l => l.isFloat).length + 1;
        const newFloat = {
          id: `float_${Date.now()}`,
          title: `🎈 Float / Free Lesson #${floatCount}`,
          unit: targetUnit,
          isFloat: true,
          content: 'Unstructured float / catch-up lesson. Discarded FIRST during pacing conflicts.'
        };

        lessons.splice(insertIdx, 0, newFloat);
        state.saveState();

        this.showReanalysisOverlay('Re-analyzing Schedule & Inserting Float...');
        setTimeout(() => {
          this.hideReanalysisOverlay();
          triggerRefresh(false, true);
        }, 350);
        return;
      }

      const removeFloatBtn = e.target.closest('.btn-remove-slot-float');
      if (removeFloatBtn) {
        e.preventDefault();
        e.stopPropagation();
        const classId = removeFloatBtn.getAttribute('data-class');
        const lessonId = removeFloatBtn.getAttribute('data-lesson-id');
        if (classId && lessonId) {
          state.lessonPlans[classId] = (state.lessonPlans[classId] || []).filter(l => l.id !== lessonId);
          state.saveState();

          this.showReanalysisOverlay('Re-analyzing Schedule...');
          setTimeout(() => {
            this.hideReanalysisOverlay();
            triggerRefresh(false, true);
          }, 350);
        }
        return;
      }

      // Single unified click handler for opening LessonViewer (regular or merged) or Add Lesson modal
      const slotItem = e.target.closest('.master-slot-item');
      if (slotItem && !slotItem.classList.contains('blockout') && !e.target.closest('button')) {
        const classId = slotItem.getAttribute('data-class-id');
        const lessonId = slotItem.getAttribute('data-lesson-id');
        const dateStr = slotItem.getAttribute('data-date');
        const periodId = slotItem.getAttribute('data-period');
        const classObj = state.classes.find(c => c.id === classId);
        const periodObj = state.periods.find(p => p.id === periodId);
        const term = TermManager.getTermForDate(dateStr);

        const slotInfo = {
          date: dateStr,
          termName: term ? term.name : '',
          periodId: periodId,
          periodName: periodObj ? periodObj.name : ''
        };

        if (lessonId) {
          const lesson = Scheduler.resolveLessonOrMerged(classId, lessonId);
          if (lesson && classObj && typeof window !== 'undefined' && window.LessonViewer) {
            window.LessonViewer.open(lesson, classObj, slotInfo);
          }
        } else if (classId && typeof window !== 'undefined' && window.LessonUI) {
          window.LessonUI.openAddLessonModal(classId, dateStr, periodId);
        }
      }
    });
  },

  bindDragAndDropEvents() {
    const container = document.getElementById('master-calendar-grid-container');
    if (!container) return;

    const items = container.querySelectorAll('.master-slot-item[draggable="true"]');
    items.forEach(item => {
      item.addEventListener('dragstart', (e) => {
        const payload = {
          classId: item.getAttribute('data-class-id'),
          lessonId: item.getAttribute('data-lesson-id'),
          date: item.getAttribute('data-date'),
          periodId: item.getAttribute('data-period')
        };
        e.dataTransfer.setData('text/plain', JSON.stringify(payload));
        item.style.opacity = '0.5';
      });

      item.addEventListener('dragend', () => {
        item.style.opacity = '1';
      });
    });

    const allSlotItems = container.querySelectorAll('.master-slot-item:not(.blockout)');
    allSlotItems.forEach(slot => {
      slot.addEventListener('dragover', (e) => {
        e.preventDefault();
        slot.style.background = 'rgba(59, 130, 246, 0.25)';
      });

      slot.addEventListener('dragleave', () => {
        slot.style.background = '';
      });

      slot.addEventListener('drop', (e) => {
        e.preventDefault();
        slot.style.background = '';

        try {
          const rawData = e.dataTransfer.getData('text/plain');
          if (!rawData) return;
          const data = JSON.parse(rawData);

          const sourceClassId = data.classId;
          let draggedLessonId = data.lessonId;

          const targetClassId = slot.getAttribute('data-class-id');
          const targetDate = slot.getAttribute('data-date');
          const targetPeriodId = slot.getAttribute('data-period');
          let targetLessonId = slot.getAttribute('data-lesson-id');

          if (!draggedLessonId || sourceClassId !== targetClassId) return;

          const lessons = state.lessonPlans[targetClassId] || [];

          // If dragging a merged lesson in the calendar, unmerge it and move its first constituent lesson
          if (String(draggedLessonId).startsWith('merged_')) {
            const resolved = Scheduler.resolveLessonOrMerged(targetClassId, draggedLessonId);
            if (resolved && Array.isArray(resolved.mergedLessonIds) && resolved.mergedLessonIds.length > 0) {
              Scheduler.unmergeLessons(targetClassId, resolved.mergedLessonIds[0]);
              draggedLessonId = resolved.mergedLessonIds[0];
            }
          }
          if (targetLessonId && String(targetLessonId).startsWith('merged_')) {
            const resolvedTarget = Scheduler.resolveLessonOrMerged(targetClassId, targetLessonId);
            if (resolvedTarget && Array.isArray(resolvedTarget.mergedLessonIds) && resolvedTarget.mergedLessonIds.length > 0) {
              targetLessonId = resolvedTarget.mergedLessonIds[0];
            }
          }

          const srcIdx = lessons.findIndex(l => l.id === draggedLessonId);
          if (srcIdx === -1) return;

          const [draggedLesson] = lessons.splice(srcIdx, 1);
          delete draggedLesson.mergeWithNextId;
          let insertIdx = -1;

          if (targetLessonId && targetLessonId !== draggedLessonId) {
            insertIdx = lessons.findIndex(l => l.id === targetLessonId);
          }

          if (insertIdx === -1) {
            const { schedule } = Scheduler.generateScheduleForClass(targetClassId);
            const targetSchedIdx = schedule.findIndex(s => s.slot.date === targetDate && s.slot.periodId === targetPeriodId);

            if (targetSchedIdx >= 0) {
              let prevLesson = null;
              for (let i = targetSchedIdx - 1; i >= 0; i--) {
                if (schedule[i].lesson && schedule[i].lesson.id !== draggedLessonId && !schedule[i].lesson.isAutofilled) {
                  prevLesson = schedule[i].lesson;
                  break;
                }
              }
              if (prevLesson) {
                const prevId = Array.isArray(prevLesson.mergedLessonIds)
                  ? prevLesson.mergedLessonIds[prevLesson.mergedLessonIds.length - 1]
                  : prevLesson.id;
                const prevIdx = lessons.findIndex(l => l.id === prevId);
                if (prevIdx >= 0) insertIdx = prevIdx + 1;
              }
            }
          }

          if (insertIdx === -1 || insertIdx < 0) {
            insertIdx = 0;
          }

          insertIdx = Math.min(insertIdx, lessons.length);
          lessons.splice(insertIdx, 0, draggedLesson);

          if (typeof window !== 'undefined' && window.LessonUI && typeof window.LessonUI.validateAndClearInvalidAnchorsAfterReorder === 'function') {
            window.LessonUI.validateAndClearInvalidAnchorsAfterReorder(targetClassId, new Set([draggedLesson.id]));
          }

          state.saveState();
          triggerRefresh(false, true);
        } catch (err) {
          console.error('[Calendar DragDrop Critical Error]', err);
        }
      });
    });
  },

  bindEvents() {
    if (this._eventsBound) return;
    this._eventsBound = true;

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (btn) {
        const type = btn.getAttribute('data-type');
        const id = btn.getAttribute('data-id');
        const num = btn.getAttribute('data-num');
        this.toggleFilter(type, id || num);
        this.renderNavBar();
        this.renderConflictBanner();
        this.renderCalendarGrid();
      }
    });

    document.addEventListener('click', (e) => {
      if (e.target.id === 'btn-master-open-event-modal' || e.target.closest('#btn-master-open-event-modal')) {
        CalendarUI.openAddEventModal({
          defaultDate: this.getDefaultFutureBlockoutDate(),
          defaultClassIds: [...this.selectedClassIds],
          minDate: this.getFirstUnlockedDateStr()
        });
        return;
      }
      if (e.target.classList.contains('btn-resolve-conflict')) {
        const classId = e.target.getAttribute('data-class');
        ConflictModal.open(classId);
      }
    });
  }
};

if (typeof window !== 'undefined') {
  window.MasterScheduleUI = MasterScheduleUI;
}
