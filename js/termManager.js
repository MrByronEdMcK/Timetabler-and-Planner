/* ==========================================================================
   Term Calendar & Date Utilities - Local Computer Time & Date Engine
   ========================================================================== */

import { state, calculateTermWeeks } from './state.js';

export const TermManager = {
  /**
   * Helper to parse YYYY-MM-DD or Date to local noon Date object (DST-safe)
   */
  parseLocalDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) {
      return new Date(dateStr.getFullYear(), dateStr.getMonth(), dateStr.getDate(), 12, 0, 0);
    }
    const parts = String(dateStr).split('-').map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  },

  /**
   * Helper to format a Date object as local YYYY-MM-DD
   */
  formatLocalDate(d = new Date()) {
    if (!d) return '';
    if (typeof d === 'string') {
      const parts = d.split('-');
      if (parts.length === 3) return d;
      d = new Date(d);
    }
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  },

  getLocalDateString(d = new Date()) {
    return this.formatLocalDate(d);
  },

  /**
   * Returns a local noon Date object snapped to Monday of the given date's calendar week.
   */
  getMondayOfDate(dateOrStr) {
    const d = this.parseLocalDate(dateOrStr);
    if (!d) return null;
    const dayOfWeek = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
    const diffToMon = (dayOfWeek === 0 ? -6 : 1 - dayOfWeek);
    const mon = new Date(d);
    mon.setDate(mon.getDate() + diffToMon);
    return mon;
  },

  /**
   * Returns true if `term` is Term 1 (the first term of the academic year).
   */
  isTerm1(term) {
    if (!term) return false;
    if (term.id === 't1') return true;
    return Boolean(Array.isArray(state.terms) && state.terms.length > 0 && state.terms[0].id === term.id);
  },

  /**
   * Returns true if `term.startDate` begins mid-week (Tuesday through Friday), forming an incomplete first school week.
   */
  isTermPartialStartWeek(term) {
    if (!term || !term.startDate) return false;
    const dow = this.getDayOfWeek(term.startDate); // 1=Mon .. 5=Fri, 6=Sat, 7=Sun
    return dow >= 2 && dow <= 5;
  },

  /**
   * Returns true if Term 1 begins with an incomplete week AND the user enabled labeling it "Week 0".
   */
  isTerm1WeekZeroEnabled(term) {
    return Boolean(this.isTerm1(term) && this.isTermPartialStartWeek(term) && term.startWithWeekZero);
  },

  /**
   * Calculate exact number of Monday–Friday calendar weeks between start and end dates.
   */
  calculateTermWeeks(startDateStr, endDateStr) {
    return calculateTermWeeks(startDateStr, endDateStr);
  },

  /**
   * Get the total count of calendar weeks in a term object.
   */
  getTermWeeks(term) {
    if (!term) return 10;
    if (term.startDate && term.endDate) {
      const computed = this.calculateTermWeeks(term.startDate, term.endDate);
      term.weeks = computed;
      return computed;
    }
    return term.weeks || 10;
  },

  /**
   * Returns the ordered list of display week numbers for a term:
   * - `[0, 1, ..., N - 1]` when Term 1 has "Week 0" enabled on a partial start week
   * - `[1, 2, ..., N]` otherwise
   */
  getTermWeekNumbers(term) {
    const totalCalendarWeeks = this.getTermWeeks(term);
    const hasWeekZero = this.isTerm1WeekZeroEnabled(term);
    const nums = [];
    for (let i = 0; i < totalCalendarWeeks; i++) {
      nums.push(hasWeekZero ? i : (i + 1));
    }
    return nums.length > 0 ? nums : [1];
  },

  /**
   * Returns the 0-based Monday-aligned calendar week offset (0, 1, 2, ...) of `dateStr` within `term`.
   * Because both `term.startDate` and `dateStr` snap to their calendar week's Monday,
   * week boundaries NEVER cross a weekend!
   */
  getTermWeekOffsetForDate(term, dateStr) {
    if (!term || !term.startDate || !dateStr) return 0;
    const monStart = this.getMondayOfDate(term.startDate);
    const monTarget = this.getMondayOfDate(dateStr);
    if (!monStart || !monTarget) return 0;
    const diffDays = Math.round((monTarget - monStart) / (1000 * 60 * 60 * 24));
    return Math.max(0, Math.floor(diffDays / 7));
  },

  /**
   * Returns the display week number (`0..N-1` when Week 0 enabled, else `1..N`) for `dateStr` within `term`.
   */
  getWeekNumberForDate(term, dateStr) {
    const offset = this.getTermWeekOffsetForDate(term, dateStr);
    const totalCalendarWeeks = this.getTermWeeks(term);
    const clampedOffset = Math.max(0, Math.min(totalCalendarWeeks - 1, offset));
    return this.isTerm1WeekZeroEnabled(term) ? clampedOffset : (clampedOffset + 1);
  },

  /**
   * Returns the strict Monday–Friday boundary dates (plus active term-clamped dates) for `(term, weekNum)`.
   */
  getWeekDateRange(term, weekNum) {
    if (!term || !term.startDate) {
      return {
        mondayDate: null,
        fridayDate: null,
        mondayDateStr: '',
        fridayDateStr: '',
        activeStartDateStr: '',
        activeEndDateStr: ''
      };
    }
    const hasWeekZero = this.isTerm1WeekZeroEnabled(term);
    const weekOffset = Math.max(0, hasWeekZero ? Number(weekNum) : (Number(weekNum) - 1));
    const monStart = this.getMondayOfDate(term.startDate);
    if (!monStart) {
      return {
        mondayDate: null,
        fridayDate: null,
        mondayDateStr: '',
        fridayDateStr: '',
        activeStartDateStr: '',
        activeEndDateStr: ''
      };
    }

    const mondayDate = new Date(monStart);
    mondayDate.setDate(mondayDate.getDate() + weekOffset * 7);
    const fridayDate = new Date(mondayDate);
    fridayDate.setDate(fridayDate.getDate() + 4);

    const mondayDateStr = this.formatLocalDate(mondayDate);
    const fridayDateStr = this.formatLocalDate(fridayDate);

    const activeStartDateStr = (term.startDate && term.startDate > mondayDateStr && term.startDate <= fridayDateStr)
      ? term.startDate
      : mondayDateStr;
    const activeEndDateStr = (term.endDate && term.endDate < fridayDateStr && term.endDate >= mondayDateStr)
      ? term.endDate
      : fridayDateStr;

    return {
      mondayDate,
      fridayDate,
      mondayDateStr,
      fridayDateStr,
      activeStartDateStr,
      activeEndDateStr
    };
  },

  /**
   * Check if a given date string (YYYY-MM-DD) falls within school term dates
   */
  getTermForDate(dateStr) {
    if (!dateStr) return null;
    const target = this.parseLocalDate(dateStr);
    if (!target) return null;

    for (const term of state.terms) {
      const start = this.parseLocalDate(term.startDate);
      const end = this.parseLocalDate(term.endDate);
      if (start && end && target >= start && target <= end) {
        return term;
      }
    }
    return null;
  },

  /**
   * Calculate ISO day of week: 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat, 7=Sun
   */
  getDayOfWeek(dateStr) {
    if (!dateStr) return 1;
    const d = this.parseLocalDate(dateStr);
    if (!d) return 1;
    const day = d.getDay();
    return day === 0 ? 7 : day;
  },

  /**
   * Format date for display (e.g. "Mon 24 Aug 2026")
   */
  formatDisplayDate(dateStr) {
    if (!dateStr) return '';
    const d = this.parseLocalDate(dateStr);
    if (!d) return '';
    return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  },

  /**
   * Get all school days (Mon-Fri) for all 4 terms in chronological order using local timezone
   */
  getAllTermSchoolDays() {
    const schoolDays = [];

    state.terms.forEach(term => {
      const current = this.parseLocalDate(term.startDate);
      const end = this.parseLocalDate(term.endDate);
      if (!current || !end || end < current) return;

      while (current <= end) {
        const dayOfWeek = current.getDay();
        if (dayOfWeek >= 1 && dayOfWeek <= 5) {
          const dateStr = this.formatLocalDate(current);
          schoolDays.push({
            date: dateStr,
            termId: term.id,
            termName: term.name,
            dayOfWeek: dayOfWeek
          });
        }
        current.setDate(current.getDate() + 1);
      }
    });

    return schoolDays;
  },

  /**
   * Returns an array of blocked period IDs for a partial-day blockout event,
   * supporting both `blockedPeriods` (multi-period array) and legacy `blockedPeriod` (single string).
   */
  getBlockedPeriodIds(ev) {
    if (!ev || ev.blockAllDay !== false) return [];
    if (Array.isArray(ev.blockedPeriods) && ev.blockedPeriods.length > 0) {
      return ev.blockedPeriods.filter(Boolean);
    }
    if (ev.blockedPeriod) {
      return [ev.blockedPeriod];
    }
    return [];
  },

  /**
   * Find blockout event for a specific date if any exists.
   * Supports single-day and multi-day range blockouts, whole-day and multi-period blockouts.
   */
  getBlockoutForDate(dateStr, classId = null, periodId = null) {
    return state.events.find(ev => {
      const sDate = ev.startDate || ev.date;
      const eDate = ev.endDate || ev.date || sDate;
      if (!sDate) return false;
      if (dateStr < sDate || dateStr > eDate) return false;

      // Imported non-whole-school blockouts wait until the user assigns their own affected classes
      if (ev.needsClassAssignment) return false;

      const cIds = Array.isArray(ev.affectedClassIds) ? ev.affectedClassIds : (ev.affectedClassId ? [ev.affectedClassId] : []);
      const affectsAllClasses = (cIds.length === 0 || cIds.includes('ALL'));
      if (classId) {
        if (!affectsAllClasses && !cIds.includes(classId)) return false;
      }

      if (ev.blockAllDay !== false) return true;
      const blockedIds = this.getBlockedPeriodIds(ev);
      if (periodId && blockedIds.includes(periodId)) return true;
      return false;
    });
  }
};

if (typeof window !== 'undefined') {
  window.TermManager = TermManager;
}
