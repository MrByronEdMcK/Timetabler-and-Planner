/* ==========================================================================
   Calendar & Term Configuration UI (View 1)
   ========================================================================== */

import {
  state,
  sortEventsChronologically,
  getClassCellStyles,
  showToastNotification,
  escapeHtml
} from '../state.js';
import { TermManager } from '../termManager.js';
import { formatTimeRange } from '../timetableManager.js';

function triggerRefresh(force = false, isScheduleEdit = true) {
  if (typeof window !== 'undefined' && typeof window.refreshAllViews === 'function') {
    window.refreshAllViews(force, isScheduleEdit);
  } else if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('planner:stateChanged'));
  }
}

export const CalendarUI = {
  pendingImportedBlockouts: null,

  init() {
    this.renderTermCards();
    this.renderEventsList();
    this.bindEvents();
  },

  formatBlockedPeriodsLabel(ev) {
    const ids = TermManager.getBlockedPeriodIds(ev);
    if (ids.length === 0) return 'None';
    const names = ids.map(pid => {
      const pObj = (state.periods || []).find(p => p.id === pid);
      return pObj ? pObj.name : pid;
    });
    return names.join(', ');
  },

  renderTermCards() {
    if (typeof document === 'undefined') return;
    const yearContainer = document.getElementById('academic-year-container');
    if (yearContainer) {
      const currentYr = state.academicYear;
      yearContainer.innerHTML = `
        <div class="academic-year-banner" style="display:flex; align-items:center; justify-content:space-between; padding:0.75rem 1.15rem; border-radius:var(--radius-md); border:1px solid var(--border-color); flex-wrap:wrap; gap:0.75rem;">
          <div style="display:flex; align-items:center; gap:0.75rem;">
            <span style="font-size:1.3rem;">🎓</span>
            <div>
              <div style="font-weight:700; font-size:0.95rem; color:var(--text-main);">Academic School Year</div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:0.5rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-year-prev" title="Previous Year" style="padding:0.25rem 0.6rem; font-weight:800;">◀</button>
            <input type="text" inputmode="numeric" pattern="[0-9]*" id="input-academic-year" class="form-control" style="width:75px; text-align:center; font-weight:800; font-size:1rem; color:var(--primary); border-color:var(--primary); padding:0.25rem 0.4rem;" value="${currentYr}">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-year-next" title="Next Year" style="padding:0.25rem 0.6rem; font-weight:800;">▶</button>
          </div>
        </div>
      `;
    }

    const container = document.getElementById('term-cards-container');
    if (!container) return;

    container.innerHTML = state.terms.map(term => {
      const totalWeeks = TermManager.getTermWeeks(term);
      const canShowWeekZeroToggle = TermManager.isTerm1(term) && TermManager.isTermPartialStartWeek(term);
      const weekZeroActive = TermManager.isTerm1WeekZeroEnabled(term);
      const weeksBadgeText = weekZeroActive
        ? (totalWeeks > 1 ? `Week 0 + ${totalWeeks - 1} Weeks` : 'Week 0')
        : `${totalWeeks} Weeks`;

      const weekZeroToggleHtml = canShowWeekZeroToggle ? `
        <label class="term-week-zero-toggle" style="display:flex; align-items:center; gap:0.5rem; margin-top:0.75rem; padding:0.5rem 0.65rem; background:var(--bg-subtle); border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:0.79rem; font-weight:700; color:var(--primary); cursor:pointer;">
          <input type="checkbox" class="term-week-zero-checkbox" data-id="${escapeHtml(term.id)}" ${term.startWithWeekZero ? 'checked' : ''}>
          <span>Label partial start week as "Week 0"</span>
        </label>
      ` : '';

      return `
      <div class="term-card" data-id="${escapeHtml(term.id)}">
        <div class="term-header">
          <div class="term-name">${escapeHtml(term.name)}</div>
          <span class="term-weeks-badge">${escapeHtml(weeksBadgeText)}</span>
        </div>
        <div class="form-group">
          <label class="form-label">Start Date</label>
          <input type="date" class="form-control term-date-input" data-id="${escapeHtml(term.id)}" data-field="startDate" value="${escapeHtml(term.startDate)}">
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">End Date</label>
          <input type="date" class="form-control term-date-input" data-id="${escapeHtml(term.id)}" data-field="endDate" min="${escapeHtml(term.startDate)}" value="${escapeHtml(term.endDate)}">
        </div>
        ${weekZeroToggleHtml}
      </div>
    `;
    }).join('');
  },

  sortEvents(events = state.data.events) {
    return sortEventsChronologically(events);
  },

  renderEventsList() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('event-list-container');
    if (!container) return;

    if (state.events.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding: 2rem; color: var(--text-dim);">No calendar events or blockouts added for ${state.academicYear} yet.</div>`;
      return;
    }

    this.sortEvents(state.data.events);
    const unassignedCount = state.events.filter(ev => ev.needsClassAssignment).length;
    const unassignedPromptHtml = unassignedCount > 0 ? `
      <div class="blockout-assign-classes-prompt" style="margin-bottom:0.85rem; padding:0.7rem 0.95rem; background:var(--warning-light); color:var(--warning-text); border:1px solid rgba(184, 115, 32, 0.4); border-radius:var(--radius-md); font-size:0.83rem; font-weight:600; display:flex; align-items:center; gap:0.55rem;">
        <span style="font-size:1.1rem;">⚠️</span>
        <span><strong>${unassignedCount} imported blockout${unassignedCount !== 1 ? 's' : ''} need class assignment:</strong> Click <strong>Edit</strong> on events marked <strong>⚠️ Assign Classes</strong> below to select your own affected classes.</span>
      </div>
    ` : '';

    const itemsHtml = state.events.map(ev => {
      const classIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : []);
      let classBadge = '';
      if (ev.needsClassAssignment) {
        classBadge = `<span class="tag tag-float" title="Click Edit to assign your affected classes">⚠️ Assign Classes</span>`;
      } else if (classIds.length === 0 || classIds.includes('ALL')) {
        classBadge = `<span class="tag tag-locked">All Classes</span>`;
      } else {
        classBadge = classIds.map(cId => {
          const classObj = state.classes.find(c => c.id === cId);
          if (!classObj) return '';
          const cellStyle = getClassCellStyles(classObj.color, state.theme === 'dark');
          return `<span class="tag" style="background:${cellStyle.tagBg}; color:${cellStyle.tagColor}; border:${cellStyle.tagBorder};">${escapeHtml(classObj.name)}</span>`;
        }).filter(Boolean).join(' ');
      }

      const sDate = ev.startDate || ev.date;
      const eDate = ev.endDate || ev.date || sDate;
      const isMultiDay = eDate && eDate > sDate;
      const blockedIds = TermManager.getBlockedPeriodIds(ev);
      const periodsLabel = this.formatBlockedPeriodsLabel(ev);
      const periodWord = blockedIds.length > 1 ? 'Blocked Periods' : 'Blocked Period';

      let periodBadge = '';
      let dateText = '';

      if (isMultiDay) {
        periodBadge = ev.blockAllDay !== false
          ? `<span style="color:var(--warning); font-weight:700;">Multi-Day (All Periods Blocked)</span>`
          : `<span style="color:var(--warning); font-weight:700;">Multi-Day (${periodWord}: ${escapeHtml(periodsLabel)})</span>`;
        dateText = `${TermManager.formatDisplayDate(sDate)} → ${TermManager.formatDisplayDate(eDate)}`;
      } else {
        periodBadge = ev.blockAllDay !== false ? `Whole Day` : `${periodWord}: ${escapeHtml(periodsLabel)}`;
        dateText = TermManager.formatDisplayDate(sDate);
      }

      return `
        <div class="event-item" data-id="${escapeHtml(ev.id)}">
          <div class="event-info">
            <div class="event-title">
              <span>${escapeHtml(ev.title)}</span>
              <span class="event-type-badge type-${escapeHtml(ev.type)}">${escapeHtml(ev.type)}</span>
              ${isMultiDay ? `<span class="tag" style="background:rgba(245,158,11,0.15); color:var(--warning, #f59e0b); font-weight:700; font-size:0.75rem;">📅 Multi-Day</span>` : ''}
            </div>
            <div class="event-date">
              📅 ${dateText} • ${periodBadge} • ${classBadge}
            </div>
          </div>
          <div style="display:flex; gap:0.4rem; align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm edit-event-btn" data-id="${escapeHtml(ev.id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm delete-event-btn" data-id="${escapeHtml(ev.id)}">Delete</button>
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = unassignedPromptHtml + itemsHtml;
  },

  bindEvents() {
    if (this._eventsBound) return;
    this._eventsBound = true;

    const handleYearChange = (newYear) => {
      const yr = parseInt(newYear, 10);
      if (!isNaN(yr) && yr >= 2020 && yr <= 2035) {
        if (yr === state.academicYear) return;
        state.setAcademicYear(yr);
        if (typeof window !== 'undefined') {
          if (typeof window.updateCurrentDateDisplay === 'function') {
            window.updateCurrentDateDisplay();
          }
          if (window.LessonUI) {
            window.LessonUI.selectedClassId = state.classes[0]?.id || null;
          }
          if (window.HomeworkUI) {
            window.HomeworkUI.selectedClassId = state.classes[0]?.id || null;
            window.HomeworkUI.ensureDefaultTermAndWeek();
          }
          if (window.MasterScheduleUI) {
            window.MasterScheduleUI.selectedClassIds = ['ALL'];
          }
        }
        showToastNotification(`Switched to academic year ${yr}`);
        triggerRefresh(true, true);
      } else {
        showToastNotification('⚠️ Please enter a valid academic year between 2020 and 2035.');
        this.renderTermCards();
      }
    };

    document.addEventListener('change', (e) => {
      if (e.target.id === 'input-academic-year') {
        handleYearChange(e.target.value);
      }
      if (e.target.classList.contains('term-date-input')) {
        const id = e.target.getAttribute('data-id');
        const field = e.target.getAttribute('data-field');
        const term = state.terms.find(t => t.id === id);
        if (term) {
          const newVal = e.target.value;
          if (!newVal) {
            e.target.value = term[field];
            return;
          }
          // Validate start date <= end date
          if (field === 'startDate' && term.endDate && newVal > term.endDate) {
            showToastNotification(`⚠️ ${term.name} Start Date cannot be after End Date. End Date adjusted.`);
            term.endDate = newVal;
          } else if (field === 'endDate' && term.startDate && newVal < term.startDate) {
            showToastNotification(`⚠️ ${term.name} End Date cannot be before Start Date.`);
            e.target.value = term.endDate;
            return;
          }

          term[field] = newVal;
          term.weeks = TermManager.getTermWeeks(term);
          state.saveState();
          if (typeof window !== 'undefined' && window.MasterScheduleUI) {
            window.MasterScheduleUI._cachedTermWeeks = null;
            window.MasterScheduleUI._cachedTermsKey = null;
          }
          this.renderTermCards();
          triggerRefresh(false, true);
        }
      }
      if (e.target.classList.contains('term-week-zero-checkbox')) {
        const id = e.target.getAttribute('data-id');
        const term = state.terms.find(t => t.id === id);
        if (term) {
          term.startWithWeekZero = Boolean(e.target.checked);
          state.saveState();
          if (typeof window !== 'undefined') {
            if (window.MasterScheduleUI) {
              window.MasterScheduleUI._cachedTermWeeks = null;
              window.MasterScheduleUI._cachedTermsKey = null;
              // Shift Term 1 week range numbers smoothly so the selected calendar weeks stay aligned
              const delta = term.startWithWeekZero ? -1 : 1;
              if (window.MasterScheduleUI.startTermId === term.id) {
                window.MasterScheduleUI.startWeekNum = Math.max(0, window.MasterScheduleUI.startWeekNum + delta);
              }
              if (window.MasterScheduleUI.endTermId === term.id) {
                window.MasterScheduleUI.endWeekNum = Math.max(0, window.MasterScheduleUI.endWeekNum + delta);
              }
              window.MasterScheduleUI.saveRangeToState();
            }
            if (window.HomeworkUI && window.HomeworkUI.selectedTermId === term.id) {
              const delta = term.startWithWeekZero ? -1 : 1;
              const validNums = TermManager.getTermWeekNumbers(term);
              const shifted = window.HomeworkUI.selectedWeekNum + delta;
              window.HomeworkUI.selectedWeekNum = validNums.includes(shifted) ? shifted : validNums[0];
            }
          }
          showToastNotification(
            term.startWithWeekZero
              ? '✓ Partial first week labeled as "Week 0" (choose Week A/B for Week 0 in Timetable Rotation)'
              : '✓ First week numbering returned to "Week 1"'
          );
          this.renderTermCards();
          triggerRefresh(false, true);
        }
      }
      if (e.target.id === 'input-import-blockouts-file') {
        if (e.target.files && e.target.files[0]) {
          this.handleBlockoutsFileUpload(e.target.files[0]);
        }
      }
      if (e.target.id === 'chk-import-blockouts-adapt-year') {
        this.renderImportBlockoutsPreview();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.target.id === 'input-academic-year' && e.key === 'Enter') {
        e.preventDefault();
        handleYearChange(e.target.value);
        e.target.blur();
      }
    });

    document.addEventListener('click', (e) => {
      if (e.target.id === 'btn-year-prev' || e.target.closest('#btn-year-prev')) {
        handleYearChange(state.academicYear - 1);
      }
      if (e.target.id === 'btn-year-next' || e.target.closest('#btn-year-next')) {
        handleYearChange(state.academicYear + 1);
      }
      if (e.target.classList.contains('delete-event-btn') || e.target.closest('.delete-event-btn')) {
        const btn = e.target.classList.contains('delete-event-btn') ? e.target : e.target.closest('.delete-event-btn');
        const id = btn.getAttribute('data-id');
        this.deleteEventById(id);
      }
      if (e.target.id === 'btn-modal-delete-event' || e.target.closest('#btn-modal-delete-event')) {
        const editId = document.getElementById('event-edit-id')?.value;
        if (editId) {
          document.getElementById('modal-event-backdrop')?.classList.remove('active');
          this.deleteEventById(editId);
        }
      }
      if (e.target.classList.contains('edit-event-btn') || e.target.closest('.edit-event-btn')) {
        const btn = e.target.classList.contains('edit-event-btn') ? e.target : e.target.closest('.edit-event-btn');
        const id = btn.getAttribute('data-id');
        this.openEditEventModal(id);
      }
      if (e.target.closest('#btn-export-blockouts')) {
        this.openBlockoutTransferModal('export');
        return;
      }
      if (e.target.closest('#btn-import-blockouts')) {
        this.openBlockoutTransferModal('import');
        return;
      }
      if (e.target.closest('#tab-blockout-export')) {
        this.switchBlockoutTransferTab('export');
        return;
      }
      if (e.target.closest('#tab-blockout-import')) {
        this.switchBlockoutTransferTab('import');
        return;
      }
      if (e.target.closest('#btn-export-select-all-blockouts')) {
        document.querySelectorAll('#export-blockouts-checklist .chk-export-blockout').forEach(cb => { cb.checked = true; });
        return;
      }
      if (e.target.closest('#btn-export-deselect-all-blockouts')) {
        document.querySelectorAll('#export-blockouts-checklist .chk-export-blockout').forEach(cb => { cb.checked = false; });
        return;
      }
      if (e.target.closest('#btn-import-select-all-blockouts')) {
        document.querySelectorAll('#import-blockouts-checklist .chk-import-blockout').forEach(cb => { cb.checked = true; });
        return;
      }
      if (e.target.closest('#btn-import-deselect-all-blockouts')) {
        document.querySelectorAll('#import-blockouts-checklist .chk-import-blockout').forEach(cb => { cb.checked = false; });
        return;
      }
      if (e.target.closest('#btn-execute-blockouts-export')) {
        this.executeBlockoutsExportFromModal();
        return;
      }
      if (e.target.closest('#btn-execute-blockouts-import')) {
        this.executeBlockoutsImportFromModal();
        return;
      }
    });

    const addEventBtn = document.getElementById('btn-open-event-modal');
    if (addEventBtn) {
      addEventBtn.addEventListener('click', () => {
        this.openAddEventModal();
      });
    }

    const eventDateInput = document.getElementById('event-date');
    const eventEndDateInput = document.getElementById('event-end-date');
    const blockAllDayCheckbox = document.getElementById('event-block-allday');
    const periodGroup = document.getElementById('event-period-group');
    const multidayNotice = document.getElementById('event-multiday-notice');

    const updateEventModalDateState = () => {
      if (!eventDateInput) return;
      const startDate = eventDateInput.value;
      if (eventEndDateInput) {
        eventEndDateInput.min = startDate || '';
        if (eventEndDateInput.value && startDate && eventEndDateInput.value < startDate) {
          eventEndDateInput.value = startDate;
        }
        const isMultiDay = !!(eventEndDateInput.value && startDate && eventEndDateInput.value > startDate);
        if (multidayNotice) {
          multidayNotice.style.display = isMultiDay ? 'block' : 'none';
        }
      }
      if (periodGroup && blockAllDayCheckbox) {
        periodGroup.style.display = blockAllDayCheckbox.checked ? 'none' : 'block';
      }
    };

    if (eventDateInput) {
      eventDateInput.addEventListener('change', updateEventModalDateState);
    }
    if (eventEndDateInput) {
      eventEndDateInput.addEventListener('change', updateEventModalDateState);
      eventEndDateInput.addEventListener('input', updateEventModalDateState);
    }
    if (blockAllDayCheckbox) {
      blockAllDayCheckbox.addEventListener('change', () => {
        if (periodGroup) {
          periodGroup.style.display = blockAllDayCheckbox.checked ? 'none' : 'block';
        }
      });
    }

    const eventForm = document.getElementById('form-add-event');
    if (eventForm) {
      eventForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const editId = document.getElementById('event-edit-id')?.value;
        const title = document.getElementById('event-title').value.trim();
        const startDate = document.getElementById('event-date').value;
        const endDateVal = document.getElementById('event-end-date')?.value;
        const endDate = (endDateVal && endDateVal >= startDate) ? endDateVal : startDate;
        const type = document.getElementById('event-type').value;
        const blockAllDayEl = document.getElementById('event-block-allday');
        const blockAllDay = blockAllDayEl ? blockAllDayEl.checked : true;

        const blockedPeriods = [];
        if (!blockAllDay) {
          const periodBoxes = document.querySelectorAll('.event-period-checkbox');
          periodBoxes.forEach(cb => {
            if (cb.checked) blockedPeriods.push(cb.value);
          });
          if (blockedPeriods.length === 0) {
            showToastNotification('⚠️ Please select at least one period to block, or check "Block Entire School Day(s)".');
            return;
          }
        }
        const blockedPeriod = blockAllDay ? null : (blockedPeriods[0] || null);

        const checkAll = document.getElementById('event-class-check-all');
        const classBoxes = document.querySelectorAll('.event-class-checkbox');
        let affectedClassIds = [];
        if (checkAll && checkAll.checked) {
          affectedClassIds = ['ALL'];
        } else {
          classBoxes.forEach(cb => {
            if (cb.checked) affectedClassIds.push(cb.value);
          });
          if (affectedClassIds.length === 0) {
            showToastNotification('⚠️ Please select at least one affected class (or check "All Classes").');
            return;
          }
        }
        const affectedClassId = (affectedClassIds.length === 1 && affectedClassIds[0] !== 'ALL') ? affectedClassIds[0] : null;

        if (editId) {
          const existing = state.data.events.find(ev => ev.id === editId);
          if (existing) {
            existing.title = title;
            existing.date = startDate;
            existing.startDate = startDate;
            existing.endDate = endDate;
            existing.type = type;
            existing.blockAllDay = blockAllDay;
            existing.blockedPeriods = blockedPeriods;
            existing.blockedPeriod = blockedPeriod;
            existing.affectedClassIds = affectedClassIds;
            existing.affectedClassId = affectedClassId;
            delete existing.needsClassAssignment;
          }
          showToastNotification(`Updated blockout event "${title}"`);
        } else {
          const newEvent = {
            id: `e_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            title: title,
            date: startDate,
            startDate: startDate,
            endDate: endDate,
            type: type,
            blockAllDay: blockAllDay,
            blockedPeriods: blockedPeriods,
            blockedPeriod: blockedPeriod,
            affectedClassIds: affectedClassIds,
            affectedClassId: affectedClassId
          };
          state.data.events.push(newEvent);
          showToastNotification(`Added blockout event "${title}"`);
        }

        this.sortEvents(state.data.events);
        state.saveState();
        document.getElementById('modal-event-backdrop')?.classList.remove('active');
        eventForm.reset();
        this.renderEventsList();
        triggerRefresh(true, true);
      });
    }
  },

  deleteEventById(eventId) {
    if (!eventId) return false;
    const existing = state.events.find(ev => ev.id === eventId);
    if (!existing) return false;
    const title = existing.title || 'Blockout';
    state.data.events = state.events.filter(ev => ev.id !== eventId);
    state.saveState();
    this.renderEventsList();
    showToastNotification(`Removed blockout event "${title}"`);
    triggerRefresh(true, true);
    return true;
  },

  renderPeriodChecklist(selectedPeriodIds = []) {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('event-periods-checklist');
    if (!container) return;

    const selectedSet = new Set(Array.isArray(selectedPeriodIds) ? selectedPeriodIds : []);
    const teachingPeriods = (state.periods || []).filter(p => !p.isBreak);

    if (teachingPeriods.length === 0) {
      container.innerHTML = `<div style="font-size:0.82rem; color:var(--text-dim); font-style:italic;">No teaching periods configured.</div>`;
      return;
    }

    container.innerHTML = teachingPeriods.map(p => {
      const checked = selectedSet.has(p.id);
      const timeLabel = (p.startTime && p.endTime) ? formatTimeRange(p.startTime, p.endTime) : '';
      return `
        <label style="display:flex; align-items:center; gap:0.55rem; cursor:pointer; font-size:0.85rem; padding:0.15rem 0;">
          <input type="checkbox" class="event-period-checkbox" value="${escapeHtml(p.id)}" ${checked ? 'checked' : ''}>
          <span style="font-weight:700; color:var(--text-main);">${escapeHtml(p.name)}</span>
          ${timeLabel ? `<span style="font-size:0.78rem; color:var(--text-muted);">(${escapeHtml(timeLabel)})</span>` : ''}
        </label>
      `;
    }).join('');
  },

  renderClassChecklist(selectedIds = ['ALL'], noneSelected = false) {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('event-classes-checklist');
    if (!container) return;

    const isAll = !noneSelected && (!selectedIds || selectedIds.length === 0 || selectedIds.includes('ALL'));

    let html = `
      <label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; font-weight:700; padding-bottom:0.35rem; border-bottom:1px solid var(--border-color);">
        <input type="checkbox" id="event-class-check-all" ${isAll ? 'checked' : ''}>
        <span>🌟 All Classes (Whole School)</span>
      </label>
    `;

    state.classes.forEach(c => {
      const checked = !noneSelected && (isAll || selectedIds.includes(c.id));
      const cellStyle = getClassCellStyles(c.color, state.theme === 'dark');
      html += `
        <label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; font-size:0.85rem; padding:0.15rem 0;">
          <input type="checkbox" class="event-class-checkbox" value="${escapeHtml(c.id)}" ${checked ? 'checked' : ''}>
          <span class="tag" style="background:${cellStyle.tagBg}; color:${cellStyle.tagColor}; border:${cellStyle.tagBorder}; font-weight:700;"><span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${cellStyle.dotBg}; border:${cellStyle.dotBorder}; margin-right:4px; vertical-align:middle;"></span>${escapeHtml(c.name)}</span>
        </label>
      `;
    });

    container.innerHTML = html;

    const checkAll = document.getElementById('event-class-check-all');
    const classBoxes = container.querySelectorAll('.event-class-checkbox');

    if (checkAll) {
      checkAll.addEventListener('change', () => {
        classBoxes.forEach(cb => { cb.checked = checkAll.checked; });
      });
    }

    classBoxes.forEach(cb => {
      cb.addEventListener('change', () => {
        const allChecked = Array.from(classBoxes).length > 0 && Array.from(classBoxes).every(b => b.checked);
        if (checkAll) {
          checkAll.checked = allChecked;
        }
      });
    });
  },

  openAddEventModal(options = {}) {
    const modalBackdrop = document.getElementById('modal-event-backdrop');
    if (!modalBackdrop) return;

    const { defaultDate = null, defaultClassIds = null, minDate = null } = (options && typeof options === 'object') ? options : {};

    const titleEl = document.getElementById('event-modal-title');
    if (titleEl) titleEl.textContent = 'Add Blockout Event';
    const submitBtn = document.getElementById('btn-submit-event');
    if (submitBtn) submitBtn.textContent = 'Save Event';
    const deleteModalBtn = document.getElementById('btn-modal-delete-event');
    if (deleteModalBtn) deleteModalBtn.style.display = 'none';
    const editIdInput = document.getElementById('event-edit-id');
    if (editIdInput) editIdInput.value = '';

    const form = document.getElementById('form-add-event');
    if (form) form.reset();

    const initialClassIds = (Array.isArray(defaultClassIds) && defaultClassIds.length > 0) ? defaultClassIds : ['ALL'];
    this.renderClassChecklist(initialClassIds, false);
    this.renderPeriodChecklist([]);

    const eventDateInput = document.getElementById('event-date');
    const eventEndDateInput = document.getElementById('event-end-date');
    const blockAllDayCheckbox = document.getElementById('event-block-allday');
    const multidayNotice = document.getElementById('event-multiday-notice');
    const periodGroup = document.getElementById('event-period-group');

    if (eventDateInput) {
      const yr = state.academicYear;
      const fallbackDate = (state.terms && state.terms[0] && state.terms[0].startDate) ? state.terms[0].startDate : `${yr}-02-01`;
      let startVal = defaultDate || fallbackDate;
      if (minDate && startVal < minDate) {
        startVal = minDate;
      }
      eventDateInput.min = minDate || '';
      eventDateInput.value = startVal;
      if (eventEndDateInput) {
        eventEndDateInput.value = '';
        eventEndDateInput.min = startVal;
      }
    }
    if (blockAllDayCheckbox) {
      blockAllDayCheckbox.checked = true;
      blockAllDayCheckbox.disabled = false;
    }
    if (multidayNotice) multidayNotice.style.display = 'none';
    if (periodGroup) periodGroup.style.display = 'none';

    modalBackdrop.classList.add('active');
  },

  openEditEventModal(eventId, options = {}) {
    const ev = state.events.find(e => e.id === eventId);
    if (!ev) return;
    const modalBackdrop = document.getElementById('modal-event-backdrop');
    if (!modalBackdrop) return;

    const { minDate = null } = (options && typeof options === 'object') ? options : {};

    const titleEl = document.getElementById('event-modal-title');
    if (titleEl) titleEl.textContent = 'Edit Blockout Event';
    const submitBtn = document.getElementById('btn-submit-event');
    if (submitBtn) submitBtn.textContent = 'Save Changes';
    const deleteModalBtn = document.getElementById('btn-modal-delete-event');
    if (deleteModalBtn) deleteModalBtn.style.display = 'inline-flex';
    const editIdInput = document.getElementById('event-edit-id');
    if (editIdInput) editIdInput.value = ev.id;

    const titleInput = document.getElementById('event-title');
    if (titleInput) titleInput.value = ev.title || '';

    const sDate = ev.startDate || ev.date || '';
    const eDate = ev.endDate || ev.date || sDate;
    const eventDateInput = document.getElementById('event-date');
    const eventEndDateInput = document.getElementById('event-end-date');
    if (eventDateInput) {
      eventDateInput.min = (minDate && sDate >= minDate) ? minDate : '';
      eventDateInput.value = sDate;
    }
    if (eventEndDateInput) {
      eventEndDateInput.value = (eDate && eDate !== sDate) ? eDate : '';
      eventEndDateInput.min = sDate;
    }

    const typeSelect = document.getElementById('event-type');
    if (typeSelect) typeSelect.value = ev.type || 'other';

    const classIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : ['ALL']);
    this.renderClassChecklist(classIds, Boolean(ev.needsClassAssignment));

    const blockAllDayCheckbox = document.getElementById('event-block-allday');
    if (blockAllDayCheckbox) {
      blockAllDayCheckbox.checked = (ev.blockAllDay !== false);
      blockAllDayCheckbox.disabled = false;
    }

    this.renderPeriodChecklist(TermManager.getBlockedPeriodIds(ev));

    const periodGroup = document.getElementById('event-period-group');
    if (periodGroup) {
      periodGroup.style.display = (ev.blockAllDay !== false) ? 'none' : 'block';
    }

    const multidayNotice = document.getElementById('event-multiday-notice');
    if (multidayNotice) {
      multidayNotice.style.display = (eDate && eDate > sDate) ? 'block' : 'none';
    }

    modalBackdrop.classList.add('active');
  },

  // =========================================================================
  // Blockout List Export & Import (JSON)
  // =========================================================================

  /**
   * Builds a portable `timetabler_blockouts_v1` JSON payload.
   * Crucially omits specific class indicators unless an event applies to All Classes,
   * so recipients can assign their own classes after importing.
   */
  buildBlockoutsExportPayload(selectedEventIds = null) {
    const selectedSet = Array.isArray(selectedEventIds) ? new Set(selectedEventIds) : null;
    const sourceEvents = this.sortEvents([...(state.events || [])]).filter(ev =>
      ev && (!selectedSet || selectedSet.has(ev.id))
    );

    const exportedEvents = sourceEvents.map(ev => {
      const sDate = ev.startDate || ev.date;
      const eDate = ev.endDate || ev.date || sDate;
      const blockAllDay = ev.blockAllDay !== false;
      const blockedPeriods = blockAllDay ? [] : TermManager.getBlockedPeriodIds(ev);
      const cIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : []);
      const isAllClasses = !ev.needsClassAssignment && (cIds.length === 0 || cIds.includes('ALL'));

      const entry = {
        title: ev.title || 'Blockout Event',
        startDate: sDate,
        endDate: eDate,
        type: ev.type || 'other',
        blockAllDay: blockAllDay,
        blockedPeriods: blockedPeriods,
        allClasses: isAllClasses
      };
      if (isAllClasses) {
        entry.affectedClassIds = ['ALL'];
      }
      return entry;
    });

    return {
      format: 'timetabler_blockouts_v1',
      exportedAt: new Date().toISOString(),
      academicYear: state.academicYear,
      eventCount: exportedEvents.length,
      events: exportedEvents
    };
  },

  /**
   * Parses and validates an uploaded blockout JSON payload (or full planner backup containing `events`).
   */
  parseImportedBlockoutsPayload(parsedJson) {
    if (!parsedJson || typeof parsedJson !== 'object') {
      throw new Error('Invalid JSON structure.');
    }
    const rawEvents = Array.isArray(parsedJson.events)
      ? parsedJson.events
      : (Array.isArray(parsedJson) ? parsedJson : null);

    if (!rawEvents) {
      throw new Error('JSON file does not contain a blockout events list.');
    }

    let sourceYear = parseInt(parsedJson.academicYear, 10) || null;

    const events = rawEvents
      .filter(ev => ev && typeof ev === 'object' && (ev.startDate || ev.date))
      .map(ev => {
        const sDate = String(ev.startDate || ev.date).trim();
        const rawEnd = ev.endDate ? String(ev.endDate).trim() : sDate;
        const eDate = rawEnd >= sDate ? rawEnd : sDate;

        if (!sourceYear) {
          const ym = sDate.match(/^(\d{4})/);
          if (ym) sourceYear = parseInt(ym[1], 10);
        }

        const blockAllDay = ev.blockAllDay !== false;
        let blockedPeriods = [];
        if (!blockAllDay) {
          if (Array.isArray(ev.blockedPeriods) && ev.blockedPeriods.length > 0) {
            blockedPeriods = ev.blockedPeriods.map(p => String(p).trim()).filter(Boolean);
          } else if (ev.blockedPeriod) {
            blockedPeriods = [String(ev.blockedPeriod).trim()];
          }
        }

        // Determine if explicitly for ALL classes; any class-specific or stripped event requires importer class assignment
        let allClasses = false;
        if (typeof ev.allClasses === 'boolean') {
          allClasses = ev.allClasses;
        } else if (ev.needsClassAssignment) {
          allClasses = false;
        } else if (Array.isArray(ev.affectedClassIds)) {
          allClasses = ev.affectedClassIds.includes('ALL');
        } else if (ev.affectedClassId) {
          allClasses = (ev.affectedClassId === 'ALL');
        } else {
          // Legacy whole-school event with no affectedClassIds field at all
          allClasses = true;
        }

        return {
          title: String(ev.title || 'Blockout Event').trim() || 'Blockout Event',
          startDate: sDate,
          endDate: eDate,
          type: String(ev.type || 'other').trim() || 'other',
          blockAllDay: blockAllDay,
          blockedPeriods: blockedPeriods,
          allClasses: allClasses
        };
      });

    return {
      sourceYear: sourceYear || state.academicYear,
      events
    };
  },

  adaptDateToAcademicYear(dateStr, targetYear) {
    if (!dateStr || !targetYear) return dateStr;
    const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateStr;
    const yr = parseInt(targetYear, 10);
    let mo = parseInt(m[2], 10);
    let dy = parseInt(m[3], 10);
    const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || (yr % 400 === 0);
    if (mo === 2 && dy === 29 && !isLeap) {
      dy = 28;
    }
    return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
  },

  /**
   * Applies parsed blockout events into state (`merge` or `replace`).
   * Events with `allClasses === false` have no class indicators and are flagged with `needsClassAssignment: true`
   * so the user is prompted to assign their own classes after importing.
   */
  applyBlockoutsImport(normalizedEvents, options = {}) {
    const {
      adaptYear = false,
      mode = 'merge',
      selectedIndices = null
    } = options;

    const indexSet = Array.isArray(selectedIndices) ? new Set(selectedIndices) : null;
    const chosen = (normalizedEvents || []).filter((_, idx) => !indexSet || indexSet.has(idx));

    const targetYear = state.academicYear;
    const makeSignature = (ev) => {
      const sDate = ev.startDate || ev.date || '';
      const eDate = ev.endDate || ev.date || sDate;
      const bAll = ev.blockAllDay !== false;
      const pKey = bAll ? 'ALL_DAY' : TermManager.getBlockedPeriodIds(ev).slice().sort().join(',');
      const cIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : []);
      const cKey = ev.needsClassAssignment ? 'UNASSIGNED' : ((cIds.length === 0 || cIds.includes('ALL')) ? 'ALL' : cIds.slice().sort().join(','));
      return `${String(ev.title || '').trim().toLowerCase()}|${sDate}|${eDate}|${pKey}|${cKey}`;
    };

    if (mode === 'replace') {
      state.data.events = [];
    }

    const existingSigs = new Set((state.data.events || []).map(makeSignature));
    let importedCount = 0;
    let skippedDuplicates = 0;
    let unassignedClassCount = 0;

    chosen.forEach((ev, idx) => {
      const sDate = adaptYear ? this.adaptDateToAcademicYear(ev.startDate, targetYear) : ev.startDate;
      const rawEnd = adaptYear ? this.adaptDateToAcademicYear(ev.endDate, targetYear) : ev.endDate;
      const eDate = rawEnd >= sDate ? rawEnd : sDate;

      const blockAllDay = ev.blockAllDay !== false;
      const blockedPeriods = blockAllDay ? [] : (Array.isArray(ev.blockedPeriods) ? [...ev.blockedPeriods] : []);
      const effectiveBlockAllDay = (!blockAllDay && blockedPeriods.length === 0) ? true : blockAllDay;

      const newEv = {
        id: `e_${Date.now()}_${idx}_${Math.floor(Math.random() * 10000)}`,
        title: ev.title,
        date: sDate,
        startDate: sDate,
        endDate: eDate,
        type: ev.type || 'other',
        blockAllDay: effectiveBlockAllDay,
        blockedPeriods: effectiveBlockAllDay ? [] : blockedPeriods,
        blockedPeriod: effectiveBlockAllDay ? null : (blockedPeriods[0] || null),
        affectedClassIds: ev.allClasses ? ['ALL'] : [],
        affectedClassId: null
      };
      if (!ev.allClasses) {
        newEv.needsClassAssignment = true;
      }

      const sig = makeSignature(newEv);
      if (mode === 'merge' && existingSigs.has(sig)) {
        skippedDuplicates++;
        return;
      }

      const yrMatch = sDate.match(/^(\d{4})/);
      const evYear = yrMatch ? parseInt(yrMatch[1], 10) : targetYear;
      if (!adaptYear && evYear !== targetYear) {
        if (!state.data.years) state.data.years = {};
        if (!state.data.years[evYear]) {
          const curYr = state.academicYear;
          state.setAcademicYear(evYear);
          state.setAcademicYear(curYr);
        }
        const bucket = state.data.years[evYear];
        if (!Array.isArray(bucket.events)) bucket.events = [];
        bucket.events.push(newEv);
        sortEventsChronologically(bucket.events);
      } else {
        state.data.events.push(newEv);
        existingSigs.add(sig);
      }

      importedCount++;
      if (!ev.allClasses) unassignedClassCount++;
    });

    this.sortEvents(state.data.events);
    state.saveState();
    this.renderEventsList();
    triggerRefresh(true, true);

    return { importedCount, skippedDuplicates, unassignedClassCount };
  },

  openBlockoutTransferModal(mode = 'export') {
    if (typeof document === 'undefined') return;
    const backdrop = document.getElementById('modal-blockout-transfer-backdrop');
    if (!backdrop) return;

    this.renderExportBlockoutsChecklist();

    this.pendingImportedBlockouts = null;
    const fileInput = document.getElementById('input-import-blockouts-file');
    if (fileInput) fileInput.value = '';
    const previewSec = document.getElementById('import-blockouts-preview-section');
    if (previewSec) previewSec.style.display = 'none';
    const importBtn = document.getElementById('btn-execute-blockouts-import');
    if (importBtn) importBtn.disabled = true;

    this.switchBlockoutTransferTab(mode === 'import' ? 'import' : 'export');
    backdrop.classList.add('active');
  },

  switchBlockoutTransferTab(mode = 'export') {
    if (typeof document === 'undefined') return;
    const isExport = mode !== 'import';
    const tabExport = document.getElementById('tab-blockout-export');
    const tabImport = document.getElementById('tab-blockout-import');
    const panelExport = document.getElementById('panel-blockout-export');
    const panelImport = document.getElementById('panel-blockout-import');

    if (tabExport) {
      tabExport.classList.toggle('btn-primary', isExport);
      tabExport.classList.toggle('btn-secondary', !isExport);
    }
    if (tabImport) {
      tabImport.classList.toggle('btn-primary', !isExport);
      tabImport.classList.toggle('btn-secondary', isExport);
    }
    if (panelExport) panelExport.style.display = isExport ? 'block' : 'none';
    if (panelImport) panelImport.style.display = isExport ? 'none' : 'block';
  },

  renderExportBlockoutsChecklist() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('export-blockouts-checklist');
    const exportBtn = document.getElementById('btn-execute-blockouts-export');
    if (!container) return;

    const events = this.sortEvents([...(state.events || [])]);
    if (events.length === 0) {
      container.innerHTML = `<div style="padding:1rem; text-align:center; color:var(--text-dim); font-size:0.84rem;">No blockout events in ${state.academicYear} to export.</div>`;
      if (exportBtn) exportBtn.disabled = true;
      return;
    }

    if (exportBtn) exportBtn.disabled = false;
    container.innerHTML = events.map(ev => {
      const sDate = ev.startDate || ev.date;
      const eDate = ev.endDate || ev.date || sDate;
      const dateLabel = (eDate && eDate > sDate)
        ? `${TermManager.formatDisplayDate(sDate)} → ${TermManager.formatDisplayDate(eDate)}`
        : TermManager.formatDisplayDate(sDate);
      const scopeLabel = ev.blockAllDay !== false
        ? 'Whole Day'
        : `Periods: ${this.formatBlockedPeriodsLabel(ev)}`;
      const cIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : []);
      const isAllClasses = !ev.needsClassAssignment && (cIds.length === 0 || cIds.includes('ALL'));
      const classNote = isAllClasses
        ? `<span class="tag tag-locked" style="font-size:0.68rem; padding:0.1rem 0.45rem;">All Classes</span>`
        : `<span class="tag tag-float" style="font-size:0.68rem; padding:0.1rem 0.45rem;" title="Specific class assignments are omitted on export">Class-specific (omitted)</span>`;

      return `
        <label style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.6rem; padding:0.45rem 0.6rem; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:var(--radius-sm); cursor:pointer;">
          <div style="display:flex; align-items:flex-start; gap:0.55rem;">
            <input type="checkbox" class="chk-export-blockout" value="${escapeHtml(ev.id)}" checked style="margin-top:0.2rem;">
            <div>
              <div style="font-size:0.85rem; font-weight:700; color:var(--text-main);">${escapeHtml(ev.title)}</div>
              <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(dateLabel)} • ${escapeHtml(scopeLabel)}</div>
            </div>
          </div>
          <div style="flex-shrink:0;">${classNote}</div>
        </label>
      `;
    }).join('');
  },

  executeBlockoutsExportFromModal() {
    if (typeof document === 'undefined') return;
    const checkedIds = Array.from(document.querySelectorAll('#export-blockouts-checklist .chk-export-blockout:checked'))
      .map(cb => cb.value);

    if (checkedIds.length === 0) {
      showToastNotification('⚠️ Please select at least one blockout event to export.');
      return;
    }

    const payload = this.buildBlockoutsExportPayload(checkedIds);
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Blockout_Events_${state.academicYear}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    document.getElementById('modal-blockout-transfer-backdrop')?.classList.remove('active');
    showToastNotification(`📤 Exported ${payload.eventCount} blockout event${payload.eventCount !== 1 ? 's' : ''} to JSON!`);
  },

  handleBlockoutsFileUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const result = this.parseImportedBlockoutsPayload(parsed);
        if (result.events.length === 0) {
          showToastNotification('⚠️ No valid blockout events found in that JSON file.');
          return;
        }
        this.pendingImportedBlockouts = result;

        const adaptChk = document.getElementById('chk-import-blockouts-adapt-year');
        const adaptLbl = document.getElementById('lbl-import-blockouts-adapt-year');
        if (adaptChk) {
          adaptChk.checked = (result.sourceYear !== state.academicYear);
        }
        if (adaptLbl) {
          adaptLbl.textContent = `📅 Adapt event dates from ${result.sourceYear} to current Academic Year (${state.academicYear})`;
        }

        this.renderImportBlockoutsPreview();
      } catch (err) {
        showToastNotification(`⚠️ Could not parse blockout JSON: ${err.message}`);
      }
    };
    reader.readAsText(file);
  },

  renderImportBlockoutsPreview() {
    if (typeof document === 'undefined' || !this.pendingImportedBlockouts) return;
    const { sourceYear, events } = this.pendingImportedBlockouts;
    const previewSec = document.getElementById('import-blockouts-preview-section');
    const summaryEl = document.getElementById('import-blockouts-file-summary');
    const promptEl = document.getElementById('import-blockouts-class-prompt');
    const checklistEl = document.getElementById('import-blockouts-checklist');
    const importBtn = document.getElementById('btn-execute-blockouts-import');
    const adaptYear = document.getElementById('chk-import-blockouts-adapt-year')?.checked ?? false;

    if (previewSec) previewSec.style.display = 'block';
    if (importBtn) importBtn.disabled = events.length === 0;

    const unassignedCount = events.filter(ev => !ev.allClasses).length;
    if (summaryEl) {
      summaryEl.textContent = `Loaded ${events.length} blockout event${events.length !== 1 ? 's' : ''} (Source Year: ${sourceYear})`;
    }

    if (promptEl) {
      if (unassignedCount > 0) {
        promptEl.style.display = 'block';
        promptEl.innerHTML = `⚠️ <strong>Action Needed After Import:</strong> ${unassignedCount} event${unassignedCount !== 1 ? 's are' : ' is'} not whole-school (<em>All Classes</em>) and have no class indicators attached. After importing, click <strong>Edit</strong> on events marked <strong>⚠️ Assign Classes</strong> to add your own classes.`;
      } else {
        promptEl.style.display = 'none';
        promptEl.innerHTML = '';
      }
    }

    if (checklistEl) {
      checklistEl.innerHTML = events.map((ev, idx) => {
        const sDate = adaptYear ? this.adaptDateToAcademicYear(ev.startDate, state.academicYear) : ev.startDate;
        const rawEnd = adaptYear ? this.adaptDateToAcademicYear(ev.endDate, state.academicYear) : ev.endDate;
        const eDate = rawEnd >= sDate ? rawEnd : sDate;
        const dateLabel = (eDate && eDate > sDate)
          ? `${TermManager.formatDisplayDate(sDate)} → ${TermManager.formatDisplayDate(eDate)}`
          : TermManager.formatDisplayDate(sDate);
        const scopeLabel = ev.blockAllDay
          ? 'Whole Day'
          : `Periods: ${this.formatBlockedPeriodsLabel({ blockAllDay: false, blockedPeriods: ev.blockedPeriods })}`;
        const classChip = ev.allClasses
          ? `<span class="tag tag-locked" style="font-size:0.68rem; padding:0.1rem 0.45rem;">All Classes</span>`
          : `<span class="tag tag-float" style="font-size:0.68rem; padding:0.1rem 0.45rem;">⚠️ Assign Classes</span>`;

        return `
          <label style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.6rem; padding:0.45rem 0.6rem; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:var(--radius-sm); cursor:pointer;">
            <div style="display:flex; align-items:flex-start; gap:0.55rem;">
              <input type="checkbox" class="chk-import-blockout" value="${idx}" checked style="margin-top:0.2rem;">
              <div>
                <div style="font-size:0.85rem; font-weight:700; color:var(--text-main);">${escapeHtml(ev.title)}</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(dateLabel)} • ${escapeHtml(scopeLabel)}</div>
              </div>
            </div>
            <div style="flex-shrink:0;">${classChip}</div>
          </label>
        `;
      }).join('');
    }
  },

  executeBlockoutsImportFromModal() {
    if (typeof document === 'undefined' || !this.pendingImportedBlockouts) return;
    const selectedIndices = Array.from(document.querySelectorAll('#import-blockouts-checklist .chk-import-blockout:checked'))
      .map(cb => parseInt(cb.value, 10))
      .filter(n => !isNaN(n));

    if (selectedIndices.length === 0) {
      showToastNotification('⚠️ Please select at least one blockout event to import.');
      return;
    }

    const adaptYear = document.getElementById('chk-import-blockouts-adapt-year')?.checked ?? false;
    const modeRadio = document.querySelector('input[name="import-blockouts-mode"]:checked');
    const mode = modeRadio ? modeRadio.value : 'merge';

    const { importedCount, skippedDuplicates, unassignedClassCount } = this.applyBlockoutsImport(
      this.pendingImportedBlockouts.events,
      { adaptYear, mode, selectedIndices }
    );

    document.getElementById('modal-blockout-transfer-backdrop')?.classList.remove('active');
    this.pendingImportedBlockouts = null;

    if (unassignedClassCount > 0) {
      showToastNotification(
        `📥 Imported ${importedCount} blockout${importedCount !== 1 ? 's' : ''}! Please click Edit on the ${unassignedClassCount} event${unassignedClassCount !== 1 ? 's' : ''} marked "⚠️ Assign Classes" to select your classes.`
      );
    } else {
      const dupNote = skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicate${skippedDuplicates !== 1 ? 's' : ''} skipped)` : '';
      showToastNotification(`📥 Imported ${importedCount} blockout event${importedCount !== 1 ? 's' : ''}${dupNote}!`);
    }
  }
};

if (typeof window !== 'undefined') {
  window.CalendarUI = CalendarUI;
}
