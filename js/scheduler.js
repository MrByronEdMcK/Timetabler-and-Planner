/* ==========================================================================
   Auto-Scheduler, Pacing Engine & Non-Destructive Conflict Resolver
   ========================================================================== */

import { state } from './state.js';
import { TermManager } from './termManager.js';
import { TimetableManager, formatTimeRange } from './timetableManager.js';

export const Scheduler = {
  reanalysisStats: {
    unpinnedLessons: [],
    omittedRevisions: [],
    omittedFloats: [],
    mergedLessons: [],
    clear() {
      this.unpinnedLessons = [];
      this.omittedRevisions = [];
      this.omittedFloats = [];
      this.mergedLessons = [];
    },
    hasChanges() {
      return this.unpinnedLessons.length > 0 ||
             this.omittedRevisions.length > 0 ||
             this.omittedFloats.length > 0 ||
             this.mergedLessons.length > 0;
    },
    addUnpinned(className, lessonTitle, lessonId) {
      const id = lessonId || lessonTitle;
      if (!this.unpinnedLessons.some(x => x.lessonId === id && x.className === className)) {
        this.unpinnedLessons.push({ className, lessonTitle, lessonId: id });
      }
    },
    addOmittedFloat(className, lessonTitle, lessonId) {
      const id = lessonId || lessonTitle;
      if (!this.omittedFloats.some(x => x.lessonId === id && x.className === className)) {
        this.omittedFloats.push({ className, lessonTitle, lessonId: id });
      }
    },
    addOmittedRevision(className, lessonTitle, lessonId) {
      const id = lessonId || lessonTitle;
      if (!this.omittedRevisions.some(x => x.lessonId === id && x.className === className)) {
        this.omittedRevisions.push({ className, lessonTitle, lessonId: id });
      }
    },
    addMerged(className, title1, title2, mergedId) {
      const id = mergedId || `${title1}_${title2}`;
      if (!this.mergedLessons.some(x => x.mergedId === id && x.className === className)) {
        this.mergedLessons.push({ className, title1, title2, mergedId: id });
      }
    },
    getSummaryMessage() {
      const parts = [];
      if (this.unpinnedLessons.length > 0) {
        parts.push(`📌 ${this.unpinnedLessons.length} pinned lesson(s) unpinned due to upstream insertion`);
      }
      if (this.omittedRevisions.length > 0) {
        parts.push(`⭐ ${this.omittedRevisions.length} revision session(s) hidden`);
      }
      if (this.omittedFloats.length > 0) {
        parts.push(`🎈 ${this.omittedFloats.length} float lesson(s) hidden`);
      }
      if (this.mergedLessons.length > 0) {
        parts.push(`🔀 ${this.mergedLessons.length} lesson pair(s) combined into single periods`);
      }
      return parts.join(' • ');
    }
  },

  /**
   * Returns true if a lesson has at least one non-empty classwork/homework task or material link.
   */
  lessonHasTasks(lesson) {
    if (!lesson || !Array.isArray(lesson.classwork)) return false;
    return lesson.classwork.some(cw => {
      if (!cw) return false;
      if (typeof cw === 'string') return cw.trim().length > 0;
      return Boolean((cw.work && String(cw.work).trim()) || (cw.link && String(cw.link).trim()));
    });
  },

  /**
   * Directional merge eligibility for an ordered adjacent lesson pair (l1 followed by l2):
   * - Assessments (`isTestMilestone`) and Float buffers (`isFloat`) never merge in either direction.
   * - A pinned non-test lesson CAN merge with a preceding lesson (`!l1.isPinned && l2.isPinned`),
   *   landing the combined class on `l2`'s pinned slot so all prior lessons still occur on/before the pin.
   * - A pinned lesson CANNOT merge forward with a subsequent lesson (`l1.isPinned` blocks merging with `l2`),
   *   preventing post-pin lessons from being pulled onto the pinned slot or two separate pins merging together.
   */
  canMergeOrderedPair(l1, l2) {
    if (!l1 || !l2) return false;
    if (l1.isTestMilestone || l2.isTestMilestone) return false;
    if (l1.isFloat || l2.isFloat) return false;
    if (l1.isPinned) return false;
    return true;
  },

  /**
   * Resolves the target slot index in `availableSlots` for an anchored Assessment or Pinned lesson.
   */
  _resolveAnchorSlotIndex(lesson, availableSlots, isExplicitTest) {
    if (!lesson || !Array.isArray(availableSlots) || availableSlots.length === 0) return -1;
    let key = isExplicitTest ? lesson.testSlotKey : lesson.pinnedSlotKey;
    const targetDate = isExplicitTest ? lesson.testDate : lesson.pinnedDate;
    const targetPeriodId = isExplicitTest ? lesson.testPeriodId : lesson.pinnedPeriodId;

    if (!key && targetDate && targetPeriodId) {
      key = `${targetDate}_${targetPeriodId}`;
    }

    let slotIdx = -1;
    if (key) {
      slotIdx = availableSlots.findIndex(s => `${s.date}_${s.periodId}` === key);
    }
    if (slotIdx === -1 && targetDate) {
      if (targetPeriodId) {
        slotIdx = availableSlots.findIndex(s => s.date === targetDate && s.periodId === targetPeriodId);
      }
      if (slotIdx === -1) {
        slotIdx = availableSlots.findIndex(s => s.date === targetDate);
      }
      if (slotIdx === -1) {
        slotIdx = availableSlots.findIndex(s => s.date >= targetDate);
      }
    }
    return slotIdx;
  },

  /**
   * Builds a non-destructive merged lesson representation from two (or chained) adjacent lessons.
   * Format: "Merged: {Title 1}, {Title 2}" (or "Merged: {Title 1}, {Title 2}, {Title 3}" when chained)
   * Preserves tasks in lesson order (Lesson 1 tasks first, then Lesson 2 tasks),
   * splits teaching notes by lesson with titling, and preserves trailing pin metadata when `l2` is pinned.
   */
  buildMergedLessonObject(l1, l2, isManualMerge = false) {
    const cw1 = Array.isArray(l1.classwork) ? JSON.parse(JSON.stringify(l1.classwork)) : [];
    const cw2 = Array.isArray(l2.classwork) ? JSON.parse(JSON.stringify(l2.classwork)) : [];
    const combinedClasswork = [...cw1, ...cw2];

    const mergeSentenceLists = (arr1, arr2) => {
      const merged = [];
      const seen = new Set();
      [...(Array.isArray(arr1) ? arr1 : []), ...(Array.isArray(arr2) ? arr2 : [])].forEach(item => {
        const text = (item === null || item === undefined) ? '' : String(item).trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          merged.push(text);
        }
      });
      return merged;
    };

    const combinedLearningIntentions = mergeSentenceLists(l1.learningIntentions, l2.learningIntentions);
    const combinedSuccessCriteria = mergeSentenceLists(l1.successCriteria, l2.successCriteria);

    const ids1 = Array.isArray(l1.mergedLessonIds) && l1.mergedLessonIds.length > 0 ? l1.mergedLessonIds : [l1.id];
    const ids2 = Array.isArray(l2.mergedLessonIds) && l2.mergedLessonIds.length > 0 ? l2.mergedLessonIds : [l2.id];
    const mergedLessonIds = [...ids1, ...ids2];

    const titles1 = Array.isArray(l1.mergedTitles) && l1.mergedTitles.length > 0 ? l1.mergedTitles : [l1.title];
    const titles2 = Array.isArray(l2.mergedTitles) && l2.mergedTitles.length > 0 ? l2.mergedTitles : [l2.title];
    const mergedTitles = [...titles1, ...titles2];

    const parts1 = Array.isArray(l1._mergedNoteParts) && l1._mergedNoteParts.length > 0
      ? l1._mergedNoteParts
      : [{ title: l1.title, notes: (l1.content && l1.content.trim()) ? l1.content.trim() : '(No teaching notes)' }];
    const parts2 = Array.isArray(l2._mergedNoteParts) && l2._mergedNoteParts.length > 0
      ? l2._mergedNoteParts
      : [{ title: l2.title, notes: (l2.content && l2.content.trim()) ? l2.content.trim() : '(No teaching notes)' }];
    const allNoteParts = [...parts1, ...parts2];
    const combinedContent = allNoteParts
      .map((part, idx) => `=== ${idx + 1}. ${part.title} ===\n${part.notes}`)
      .join('\n\n');

    const pinMetadata = (l2 && l2.isPinned && !l2.isTestMilestone)
      ? {
          isPinned: true,
          pinnedSlotKey: l2.pinnedSlotKey || null,
          pinnedDate: l2.pinnedDate || null,
          pinnedPeriodId: l2.pinnedPeriodId || null,
          pinnedLessonId: l2.pinnedLessonId || l2.id
        }
      : {};

    return {
      id: `merged_${mergedLessonIds.join('_')}`,
      title: `Merged: ${mergedTitles.join(', ')}`,
      unit: l1.unit || l2.unit || 'General Curriculum',
      isMerged: true,
      isManualMerge: Boolean(isManualMerge || l1.isManualMerge || l2.isManualMerge),
      isRevision: Boolean(l1.isRevision && l2.isRevision),
      ...pinMetadata,
      mergedLessonIds,
      mergedTitles,
      _mergedNoteParts: allNoteParts,
      learningIntentions: combinedLearningIntentions,
      successCriteria: combinedSuccessCriteria,
      classwork: combinedClasswork,
      content: combinedContent
    };
  },

  /**
   * Applies non-destructive manual schedule adjustments (manual revision omissions
   * and manual adjacent or chained lesson merges) while keeping original lessons intact in state.lessonPlans.
   * Automatically clears stale merge flags if lessons were rearranged so they are no longer adjacent.
   */
  applyManualScheduleAdjustments(lessonsList) {
    if (!Array.isArray(lessonsList) || lessonsList.length === 0) return [];
    const result = [];
    let i = 0;
    while (i < lessonsList.length) {
      const curr = lessonsList[i];
      if (!curr) {
        i++;
        continue;
      }
      if (curr.isOmittedFromSchedule) {
        i++;
        continue;
      }
      if (curr.mergeWithNextId) {
        const next = lessonsList[i + 1];
        if (next && !next.isOmittedFromSchedule && next.id === curr.mergeWithNextId && this.canMergeOrderedPair(curr, next)) {
          let mergedAcc = this.buildMergedLessonObject(curr, next, true);
          let endIdx = i + 1;
          while (lessonsList[endIdx] && lessonsList[endIdx].mergeWithNextId) {
            const chainNext = lessonsList[endIdx + 1];
            if (
              chainNext &&
              !chainNext.isOmittedFromSchedule &&
              chainNext.id === lessonsList[endIdx].mergeWithNextId &&
              this.canMergeOrderedPair(mergedAcc, chainNext)
            ) {
              mergedAcc = this.buildMergedLessonObject(mergedAcc, chainNext, true);
              endIdx++;
            } else {
              delete lessonsList[endIdx].mergeWithNextId;
              break;
            }
          }
          result.push(mergedAcc);
          i = endIdx + 1;
          continue;
        } else {
          // Schedule/sequence was rearranged or pair violates directional merge rules — auto-unmerge!
          delete curr.mergeWithNextId;
        }
      }
      result.push(curr);
      i++;
    }
    return result;
  },

  /**
   * Resolves a lesson ID (either a direct lesson ID in state.lessonPlans or a synthetic merged_l1_l2 ID)
   * into its lesson object so clicking any regular or merged card in View 4 or View 5 works seamlessly.
   */
  resolveLessonOrMerged(classId, lessonId) {
    if (!classId || !lessonId) return null;
    const rawLessons = state.lessonPlans[classId] || [];
    const direct = rawLessons.find(l => l.id === lessonId);
    if (direct) return direct;

    if (String(lessonId).startsWith('merged_')) {
      const { schedule } = this.generateScheduleForClass(classId);
      const fromSched = schedule.find(s => s.lesson && s.lesson.id === lessonId);
      if (fromSched && fromSched.lesson) return fromSched.lesson;

      // Fallback: match by constituent IDs
      for (let i = 0; i < rawLessons.length - 1; i++) {
        const l1 = rawLessons[i];
        const l2 = rawLessons[i + 1];
        if (`merged_${l1.id}_${l2.id}` === lessonId) {
          return this.buildMergedLessonObject(l1, l2, l1.mergeWithNextId === l2.id);
        }
      }
    }
    return null;
  },

  getAllClassSlotsForYear(classId) {
    if (!classId) {
      console.error('[SCHEDULER ENGINE ERROR] getAllClassSlotsForYear called with invalid classId:', classId);
      return [];
    }

    const schoolDays = TermManager.getAllTermSchoolDays();
    const periods = state.periods.filter(p => !p.isBreak);
    const slots = [];
    const currentDateStr = state.currentDate;

    schoolDays.forEach(day => {
      const weekCycle = TimetableManager.getWeekCycleNumber(day.date);
      const isPast = day.date <= currentDateStr;

      periods.forEach(period => {
        const assignedClass = TimetableManager.getClassForSlot(weekCycle, day.dayOfWeek, period.id);
        if (assignedClass && (classId === 'ALL' || assignedClass.id === classId)) {
          const blockout = TermManager.getBlockoutForDate(day.date, assignedClass.id, period.id);
          slots.push({
            date: day.date,
            termId: day.termId,
            termName: day.termName,
            dayOfWeek: day.dayOfWeek,
            periodId: period.id,
            periodName: period.name,
            timeFormatted: formatTimeRange(period.startTime, period.endTime),
            weekCycle: weekCycle,
            assignedClass: assignedClass,
            isPast: isPast,
            blockout: blockout || null
          });
        }
      });
    });

    return slots;
  },

  getAvailableSlots(classId) {
    return this.getAllClassSlotsForYear(classId).filter(slot => !slot.blockout);
  },

  generateScheduleForClass(classId) {
    const rawLessons = state.lessonPlans[classId] || [];
    const lessons = this.applyManualScheduleAdjustments(rawLessons);
    const availableSlots = this.getAvailableSlots(classId);

    if (availableSlots.length === 0 || lessons.length === 0) {
      return {
        schedule: availableSlots.map(slot => ({ slot: slot, lesson: null, isLocked: slot.isPast })),
        totalSlots: availableSlots.length,
        totalLessons: lessons.length,
        unassignedLessons: lessons
      };
    }

    // 1. Find all milestone/anchored test lessons or pinned lessons with target dates/slot keys
    const candidateMilestones = [];
    lessons.forEach((lesson, index) => {
      const isExplicitTest = Boolean(lesson.isTestMilestone && (lesson.testSlotKey || lesson.testDate));
      const isPinnedLesson = Boolean(!isExplicitTest && lesson.isPinned && (lesson.pinnedSlotKey || lesson.pinnedDate));

      if (isExplicitTest || isPinnedLesson) {
        const targetDate = isExplicitTest ? lesson.testDate : lesson.pinnedDate;
        const slotIdx = this._resolveAnchorSlotIndex(lesson, availableSlots, isExplicitTest);

        if (slotIdx >= 0) {
          candidateMilestones.push({
            lessonIndex: index,
            lesson: lesson,
            targetSlotIdx: slotIdx,
            isPinned: isPinnedLesson,
            targetDate: targetDate
          });
        }
      }
    });

    candidateMilestones.sort((a, b) => a.lessonIndex - b.lessonIndex);

    // Filter milestones: Both Assessments and Pinned lessons remain strictly anchored on their target slots
    // (never auto-unpinning on slot deficits); clear ONLY if chronologically out-of-order relative to a prior anchor.
    const milestones = [];
    let currentSlotCheckStart = 0;

    candidateMilestones.forEach(m => {
      const isOutOfOrder = m.targetSlotIdx < currentSlotCheckStart;

      if (isOutOfOrder) {
        if (m.isPinned) {
          m.lesson.isPinned = false;
          delete m.lesson.pinnedDate;
          delete m.lesson.pinnedPeriodId;
          delete m.lesson.pinnedSlotKey;

          const classObj = state.classes.find(c => c.id === classId);
          this.reanalysisStats.addUnpinned(classObj ? classObj.name : classId, m.lesson.title, m.lesson.id);
        } else if (m.lesson.isTestMilestone) {
          delete m.lesson.testDate;
          delete m.lesson.testPeriodId;
          delete m.lesson.testSlotKey;

          const classObj = state.classes.find(c => c.id === classId);
          this.reanalysisStats.addUnpinned(classObj ? classObj.name : classId, `${m.lesson.title} (Test Date Cleared)`, m.lesson.id);
        }
      } else {
        milestones.push(m);
        currentSlotCheckStart = Math.max(currentSlotCheckStart, m.targetSlotIdx + 1);
      }
    });

    const slotToLesson = new Array(availableSlots.length).fill(null);

    if (milestones.length === 0) {
      const prioritizedLessons = this.getPrioritizedLessonsForCapacity(lessons, availableSlots.length, 'Full Term Window', classId);
      prioritizedLessons.forEach((l, idx) => {
        if (idx < availableSlots.length) {
          slotToLesson[idx] = l;
        }
      });
    } else {
      let currentLessonStart = 0;
      let currentSlotStart = 0;

      milestones.forEach((m, mIdx) => {
        const milestoneLessonIdx = m.lessonIndex;
        const milestoneSlotIdx = m.targetSlotIdx;
        const windowName = `Topic Window #${mIdx + 1} (${m.lesson.unit || 'Topic'} - before ${m.lesson.testDate || m.lesson.pinnedDate || 'Anchor'})`;

        if (m.lesson.isTestMilestone) {
          // Assessments cannot merge with any lesson: reserve milestoneSlotIdx exclusively for the test
          slotToLesson[milestoneSlotIdx] = m.lesson;

          const windowLessons = lessons.slice(currentLessonStart, milestoneLessonIdx);
          const windowSlotsCount = Math.max(0, milestoneSlotIdx - currentSlotStart);
          const prioritizedWindow = this.getPrioritizedLessonsForCapacity(windowLessons, windowSlotsCount, windowName, classId);

          let fillSlotIdx = currentSlotStart;
          prioritizedWindow.forEach((l) => {
            while (fillSlotIdx < milestoneSlotIdx && slotToLesson[fillSlotIdx] !== null) {
              fillSlotIdx++;
            }
            if (fillSlotIdx < milestoneSlotIdx) {
              slotToLesson[fillSlotIdx] = l;
              fillSlotIdx++;
            }
          });
        } else {
          // Pinned lessons stay anchored at milestoneSlotIdx, all prior lessons must occur on or before it,
          // and unlike assessments, the pinned lesson CAN merge with preceding lesson(s) onto milestoneSlotIdx!
          const inclusiveLessons = lessons.slice(currentLessonStart, milestoneLessonIdx + 1);
          const inclusiveSlotsCount = Math.max(1, (milestoneSlotIdx - currentSlotStart) + 1);
          const prioritizedWindow = this.getPrioritizedLessonsForCapacity(inclusiveLessons, inclusiveSlotsCount, windowName, classId);

          if (prioritizedWindow.length > 0) {
            const anchorLesson = prioritizedWindow[prioritizedWindow.length - 1];
            const priorWindowLessons = prioritizedWindow.slice(0, -1);

            slotToLesson[milestoneSlotIdx] = anchorLesson;

            let fillSlotIdx = currentSlotStart;
            priorWindowLessons.forEach((l) => {
              while (fillSlotIdx < milestoneSlotIdx && slotToLesson[fillSlotIdx] !== null) {
                fillSlotIdx++;
              }
              if (fillSlotIdx < milestoneSlotIdx) {
                slotToLesson[fillSlotIdx] = l;
                fillSlotIdx++;
              }
            });
          } else {
            slotToLesson[milestoneSlotIdx] = m.lesson;
          }
        }

        currentLessonStart = milestoneLessonIdx + 1;
        currentSlotStart = Math.max(currentSlotStart, milestoneSlotIdx + 1);
      });

      if (currentLessonStart < lessons.length && currentSlotStart < availableSlots.length) {
        const remainingLessons = lessons.slice(currentLessonStart);
        const remainingSlotsCount = availableSlots.length - currentSlotStart;
        const windowName = `Post-Assessment Window (Slots ${currentSlotStart} to ${availableSlots.length - 1})`;

        const prioritizedRemaining = this.getPrioritizedLessonsForCapacity(remainingLessons, remainingSlotsCount, windowName, classId);

        let fillSlotIdx = currentSlotStart;
        prioritizedRemaining.forEach((l) => {
          while (fillSlotIdx < availableSlots.length && slotToLesson[fillSlotIdx] !== null) {
            fillSlotIdx++;
          }
          if (fillSlotIdx < availableSlots.length) {
            slotToLesson[fillSlotIdx] = l;
            fillSlotIdx++;
          }
        });
      }
    }

    const schedule = availableSlots.map((slot, idx) => ({
      slot: slot,
      lesson: slotToLesson[idx] || null,
      isLocked: slot.isPast
    }));

    const assignedSet = new Set();
    slotToLesson.filter(l => l !== null).forEach(l => {
      assignedSet.add(l.id);
      if (Array.isArray(l.mergedLessonIds)) {
        l.mergedLessonIds.forEach(id => assignedSet.add(id));
      }
    });
    const unassignedLessons = rawLessons.filter(l => !l.isOmittedFromSchedule && !assignedSet.has(l.id));

    return {
      schedule: schedule,
      totalSlots: availableSlots.length,
      totalLessons: rawLessons.length,
      unassignedLessons: unassignedLessons
    };
  },

  /**
   * 3-Pass Priority Resolution when slot capacity is tight:
   * Pass 1: Omit Float lessons (`isFloat`) FIRST working backwards from test milestone.
   * Pass 2: Omit Revision lessons (`isRevision`) SECOND working backwards from test milestone.
   * Pass 3: Combine/Merge adjacent regular Content lessons into single period slots THIRD ("Merged: {Title 1}, {Title 2}")
   *         preserving tasks in order and splitting teaching notes with titles.
   */
  getPrioritizedLessonsForCapacity(lessonsList, targetCapacity, windowName = 'Schedule', classId = null) {
    if (lessonsList.length <= targetCapacity) return lessonsList;

    let deficit = lessonsList.length - targetCapacity;
    const result = [...lessonsList];
    const classObj = state.classes.find(c => c.id === classId);
    const className = classObj ? classObj.name : 'Class';

    // Pass 1: Omit Float lessons FIRST (working backwards from closest to milestone, never omitting a pinned lesson)
    for (let i = result.length - 1; i >= 0 && deficit > 0; i--) {
      if (result[i] && result[i].isFloat && !result[i].isPinned) {
        const removed = result.splice(i, 1)[0];
        deficit--;
        this.reanalysisStats.addOmittedFloat(className, removed.title, removed.id);
      }
    }

    // Pass 2A: Omit taskless Revision lessons FIRST if deficit remains (working backwards, never omitting a pinned lesson)
    for (let i = result.length - 1; i >= 0 && deficit > 0; i--) {
      if (result[i] && result[i].isRevision && !result[i].isFloat && !result[i].isPinned && !this.lessonHasTasks(result[i])) {
        const removed = result.splice(i, 1)[0];
        deficit--;
        this.reanalysisStats.addOmittedRevision(className, removed.title, removed.id);
      }
    }

    // Pass 2B: Revision lessons WITH tasks — instead of omitting (which would lose assigned classwork/homework),
    // merge into an adjacent eligible lesson (respecting directional pin/test rules via canMergeOrderedPair).
    for (let i = result.length - 1; i >= 0 && deficit > 0; i--) {
      const rev = result[i];
      if (!rev || !rev.isRevision || rev.isFloat || rev.isPinned || !this.lessonHasTasks(rev)) continue;

      const prev = (i - 1 >= 0) ? result[i - 1] : null;
      const next = (i + 1 < result.length) ? result[i + 1] : null;
      const canPrev = this.canMergeOrderedPair(prev, rev);
      const canNext = this.canMergeOrderedPair(rev, next);

      if (canNext && next.isRevision && (!canPrev || !prev.isRevision)) {
        const merged = this.buildMergedLessonObject(rev, next, false);
        result.splice(i, 2, merged);
        deficit--;
        this.reanalysisStats.addMerged(className, rev.title, next.title, merged.id);
        if (merged.isRevision && !merged.isPinned && deficit > 0) {
          i++; // Allow chaining on next backward step if deficit still remains
        }
      } else if (canPrev) {
        const merged = this.buildMergedLessonObject(prev, rev, false);
        result.splice(i - 1, 2, merged);
        deficit--;
        this.reanalysisStats.addMerged(className, prev.title, rev.title, merged.id);
        // `merged` is now at index `i - 1`; the loop's `i--` visits `i - 1` next, naturally chaining if `merged.isRevision` and deficit > 0
      } else if (canNext) {
        const merged = this.buildMergedLessonObject(rev, next, false);
        result.splice(i, 2, merged);
        deficit--;
        this.reanalysisStats.addMerged(className, rev.title, next.title, merged.id);
        if (merged.isRevision && !merged.isPinned && deficit > 0) {
          i++;
        }
      } else {
        // Only if no eligible neighbor exists at all in this window
        const removed = result.splice(i, 1)[0];
        deficit--;
        this.reanalysisStats.addOmittedRevision(className, removed.title, removed.id);
      }
    }

    // Pass 3: Combine/Merge adjacent Content lessons into single period slots if deficit still remains
    if (deficit > 0 && result.length > 1) {
      // Sub-pass 3A: Merge unmerged pairs working backwards so the pair ending in a pinned anchor merges naturally first
      let i = result.length - 2;
      while (i >= 0 && deficit > 0) {
        const l1 = result[i];
        const l2 = result[i + 1];
        if (l1 && l2 && this.canMergeOrderedPair(l1, l2) && !l1.isMerged && !l2.isMerged) {
          const mergedLesson = this.buildMergedLessonObject(l1, l2, false);
          result.splice(i, 2, mergedLesson);
          deficit--;
          this.reanalysisStats.addMerged(className, l1.title, l2.title, mergedLesson.id);
        }
        i--;
      }

      // Sub-pass 3B: If extreme deficit still remains (e.g., >50% compression before a pinned anchor), allow chained merges
      while (deficit > 0 && result.length > 1) {
        let mergedInPass = false;
        for (let j = result.length - 2; j >= 0 && deficit > 0; j--) {
          const l1 = result[j];
          const l2 = result[j + 1];
          if (l1 && l2 && this.canMergeOrderedPair(l1, l2)) {
            const mergedLesson = this.buildMergedLessonObject(l1, l2, false);
            result.splice(j, 2, mergedLesson);
            deficit--;
            mergedInPass = true;
            this.reanalysisStats.addMerged(className, l1.title, l2.title, mergedLesson.id);
          }
        }
        if (!mergedInPass) break;
      }
    }

    if (result.length > targetCapacity) {
      if (targetCapacity >= 1 && result[result.length - 1] && result[result.length - 1].isPinned) {
        return [...result.slice(0, targetCapacity - 1), result[result.length - 1]];
      }
      return result.slice(0, targetCapacity);
    }

    return result;
  },

  checkSlotActionType(classId, targetDate, targetPeriodId, precalculatedSchedule = null) {
    if (!classId || !targetDate || !targetPeriodId) {
      console.error('[SCHEDULER ENGINE ERROR] checkSlotActionType called with missing arguments:', { classId, targetDate, targetPeriodId });
      return { type: 'MAX_CAPACITY', message: 'Invalid slot parameters' };
    }

    const availableSlots = this.getAvailableSlots(classId);
    const slotIdx = availableSlots.findIndex(s => s.date === targetDate && s.periodId === targetPeriodId);
    if (slotIdx === -1) return { type: 'MAX_CAPACITY', message: 'Slot unavailable' };

    const schedule = precalculatedSchedule || this.generateScheduleForClass(classId).schedule;
    const mappedEntry = schedule.find(m => m.slot.date === targetDate && m.slot.periodId === targetPeriodId);

    if (mappedEntry && mappedEntry.lesson && mappedEntry.lesson.isFloat) {
      return { type: 'REMOVE_FLOAT', lessonId: mappedEntry.lesson.id };
    }

    // Anchored slots (Assessments or Pinned lessons) cannot have a Float/Revision inserted directly onto their locked slot
    if (mappedEntry && mappedEntry.lesson && (mappedEntry.lesson.isTestMilestone || mappedEntry.lesson.isPinned)) {
      const anchorKind = mappedEntry.lesson.isTestMilestone ? 'assessment' : 'pinned lesson';
      return {
        type: 'MAX_CAPACITY',
        message: `Slot is anchored to ${anchorKind} "${mappedEntry.lesson.title}".`
      };
    }

    const currentSchedIdx = schedule.findIndex(m => m.slot.date === targetDate && m.slot.periodId === targetPeriodId);
    let nextMilestoneSchedIdx = schedule.length;
    let nextMilestoneDate = 'End of Term';
    let nextMilestoneKind = 'end of term';

    for (let i = currentSchedIdx + 1; i < schedule.length; i++) {
      const l = schedule[i].lesson;
      if (l && (l.isTestMilestone || l.isPinned)) {
        nextMilestoneSchedIdx = i;
        nextMilestoneDate = schedule[i].slot.date;
        nextMilestoneKind = l.isTestMilestone ? 'test' : 'pinned lesson';
        break;
      }
    }

    const downstreamEntries = schedule.slice(currentSchedIdx, nextMilestoneSchedIdx);
    const downstreamRevisions = downstreamEntries.filter(m => m.lesson && m.lesson.isRevision && !m.lesson.isFloat && !m.lesson.isPinned && !m.lesson.isTestMilestone);
    const emptySlotsCount = downstreamEntries.filter(m => m.lesson === null).length;

    if (emptySlotsCount === 0 && downstreamRevisions.length > 0) {
      const nextRevision = downstreamRevisions[0].lesson;
      return {
        type: 'REVISION_SHIFT',
        targetRevisionId: nextRevision.id,
        message: `Move revision class "${nextRevision.title}" to this slot`
      };
    }

    if (emptySlotsCount === 0 && downstreamRevisions.length === 0) {
      const boundaryPhrase = nextMilestoneSchedIdx < schedule.length
        ? `${nextMilestoneKind} on ${nextMilestoneDate}`
        : nextMilestoneDate;
      return {
        type: 'MAX_CAPACITY',
        message: `Schedule is maximally filled prior to ${boundaryPhrase}. Adjust sequence in Curriculum section to combine classes.`
      };
    }

    return { type: 'FLOAT' };
  },

  analyzeConflicts(classId) {
    if (!classId || classId === 'ALL') return [];
    const rawLessons = state.lessonPlans[classId] || [];
    const effectiveLessons = this.applyManualScheduleAdjustments(rawLessons);
    const availableSlots = this.getAvailableSlots(classId);
    const conflicts = [];

    let prevLessonStart = 0;
    let prevSlotStart = 0;

    effectiveLessons.forEach((lesson, index) => {
      const isExplicitTest = Boolean(lesson.isTestMilestone && (lesson.testDate || lesson.testSlotKey));
      const isPinnedLesson = Boolean(!isExplicitTest && lesson.isPinned && (lesson.pinnedDate || lesson.pinnedSlotKey));

      if (isExplicitTest || isPinnedLesson) {
        const anchorDate = isExplicitTest
          ? (lesson.testDate || (lesson.testSlotKey ? lesson.testSlotKey.split('_')[0] : ''))
          : (lesson.pinnedDate || (lesson.pinnedSlotKey ? lesson.pinnedSlotKey.split('_')[0] : ''));
        const slotIdx = this._resolveAnchorSlotIndex(lesson, availableSlots, isExplicitTest);

        // Skip chronologically out-of-order anchors (handled during schedule generation)
        if (slotIdx !== -1 && slotIdx < prevSlotStart) {
          return;
        }

        const windowRequiredCount = (index - prevLessonStart) + 1;
        const windowAvailableSlots = slotIdx >= 0
          ? ((slotIdx - prevSlotStart) + 1)
          : Math.max(0, availableSlots.filter(s => s.date <= anchorDate).length - prevSlotStart);

        if (windowAvailableSlots < windowRequiredCount) {
          const deficit = windowRequiredCount - windowAvailableSlots;
          const revisionLessons = effectiveLessons
            .slice(prevLessonStart, index + 1)
            .filter(l => l.isRevision && !l.isMerged && !l.isPinned && !l.isTestMilestone);
          conflicts.push({
            classId: classId,
            testLesson: lesson,
            testDate: anchorDate,
            isPinnedConflict: isPinnedLesson,
            requiredLessons: windowRequiredCount,
            availableSlots: windowAvailableSlots,
            deficit: deficit,
            revisionLessons: revisionLessons
          });
        }

        if (slotIdx >= 0) {
          prevLessonStart = index + 1;
          prevSlotStart = Math.max(prevSlotStart, slotIdx + 1);
        }
      }
    });

    const remainingLessonsCount = effectiveLessons.length - prevLessonStart;
    const remainingSlotsCount = Math.max(0, availableSlots.length - prevSlotStart);
    if (remainingSlotsCount < remainingLessonsCount) {
      const deficit = remainingLessonsCount - remainingSlotsCount;
      const revisionLessons = effectiveLessons
        .slice(prevLessonStart)
        .filter(l => l.isRevision && !l.isMerged && !l.isPinned && !l.isTestMilestone);
      conflicts.push({
        classId: classId,
        testLesson: { title: 'End of Curriculum Completion' },
        testDate: 'End of Year',
        requiredLessons: remainingLessonsCount,
        availableSlots: remainingSlotsCount,
        deficit: deficit,
        revisionLessons: revisionLessons,
        isOverallCapacity: true
      });
    }

    return conflicts;
  },

  /**
   * Finds the preferred adjacent non-test lesson to merge a task-bearing revision lesson into:
   * prefers an adjacent revision lesson or the preceding non-test lesson, falling back to the following non-test lesson.
   */
  findRevisionMergeTarget(classId, lessonId) {
    const lessons = state.lessonPlans[classId] || [];
    const idx = lessons.findIndex(l => l && l.id === lessonId);
    if (idx === -1) return null;

    const rev = lessons[idx];
    if (!rev || rev.isOmittedFromSchedule || rev.isTestMilestone) return null;

    // Walk to head and tail of any active merge chain already containing `rev`
    let headIdx = idx;
    while (
      headIdx > 0 &&
      lessons[headIdx - 1] &&
      !lessons[headIdx - 1].isOmittedFromSchedule &&
      lessons[headIdx - 1].mergeWithNextId === lessons[headIdx].id
    ) {
      headIdx--;
    }

    let tailIdx = idx;
    while (
      lessons[tailIdx] &&
      lessons[tailIdx].mergeWithNextId &&
      lessons[tailIdx + 1] &&
      !lessons[tailIdx + 1].isOmittedFromSchedule &&
      lessons[tailIdx + 1].id === lessons[tailIdx].mergeWithNextId
    ) {
      tailIdx++;
    }

    // If `rev` is already merged with a non-revision content lesson in this chain, don't re-offer it as unmerged
    for (let k = headIdx; k <= tailIdx; k++) {
      if (k !== idx && lessons[k] && !lessons[k].isRevision) {
        return null;
      }
    }

    const prev = headIdx - 1 >= 0 ? lessons[headIdx - 1] : null;
    const next = tailIdx + 1 < lessons.length ? lessons[tailIdx + 1] : null;

    const canPrev = Boolean(prev && !prev.isOmittedFromSchedule && this.canMergeOrderedPair(prev, lessons[headIdx]));
    const canNext = Boolean(next && !next.isOmittedFromSchedule && this.canMergeOrderedPair(lessons[tailIdx], next));

    if (canNext && next.isRevision && (!canPrev || !prev.isRevision)) {
      return { direction: 'next', partner: next, first: lessons[tailIdx], second: next };
    }
    if (canPrev) {
      return { direction: 'prev', partner: prev, first: prev, second: lessons[headIdx] };
    }
    if (canNext) {
      return { direction: 'next', partner: next, first: lessons[tailIdx], second: next };
    }
    return null;
  },

  /**
   * Non-destructively prunes a revision lesson from the active schedule projection:
   * - If the revision lesson has tasks (`lessonHasTasks`), merges it into an adjacent non-test lesson
   *   so its tasks and homework are preserved in the schedule and Weekly Homework view.
   * - If it has no tasks (or no eligible adjacent non-test lesson exists), omits it (`isOmittedFromSchedule = true`).
   */
  dropRevisionLesson(classId, lessonId) {
    const lessons = state.lessonPlans[classId] || [];
    const target = lessons.find(l => l.id === lessonId);
    if (!target) return false;

    if (this.lessonHasTasks(target)) {
      const mergeTarget = this.findRevisionMergeTarget(classId, lessonId);
      if (mergeTarget) {
        mergeTarget.first.mergeWithNextId = mergeTarget.second.id;
        state.saveState();
        return { action: 'merged', partnerTitle: mergeTarget.partner.title, partnerId: mergeTarget.partner.id };
      }
    }

    target.isOmittedFromSchedule = true;
    state.saveState();
    return { action: 'omitted' };
  },

  restoreRevisionLesson(classId, lessonId) {
    const lessons = state.lessonPlans[classId] || [];
    const target = lessons.find(l => l.id === lessonId);
    if (!target) return false;
    delete target.isOmittedFromSchedule;
    delete target.mergeWithNextId;
    lessons.forEach(l => {
      if (l && l.mergeWithNextId === lessonId) {
        delete l.mergeWithNextId;
      }
    });
    state.saveState();
    return true;
  },

  /**
   * Non-destructively flags two adjacent lessons in state.lessonPlans to merge
   * into a single period slot ("Merged: {Title 1}, {Title 2}") in the schedule projection,
   * while maintaining the original two separate lessons in the View 3 curriculum list and backend.
   */
  mergeLessons(classId, lessonId1, lessonId2) {
    const lessons = state.lessonPlans[classId] || [];
    const idx1 = lessons.findIndex(l => l.id === lessonId1);
    const idx2 = lessons.findIndex(l => l.id === lessonId2);

    if (idx1 === -1 || idx2 === -1 || Math.abs(idx1 - idx2) !== 1) return false;

    const firstIdx = Math.min(idx1, idx2);
    const secondIdx = Math.max(idx1, idx2);
    const l1 = lessons[firstIdx];
    const l2 = lessons[secondIdx];

    if (!this.canMergeOrderedPair(l1, l2)) return false;

    l1.mergeWithNextId = l2.id;
    state.saveState();
    return true;
  },

  unmergeLessons(classId, lessonId1) {
    const lessons = state.lessonPlans[classId] || [];
    const target = lessons.find(l => l.id === lessonId1 || `merged_${l.id}_${l.mergeWithNextId}` === lessonId1);
    if (!target) return false;
    delete target.mergeWithNextId;
    state.saveState();
    return true;
  }
};

if (typeof window !== 'undefined') {
  window.Scheduler = Scheduler;
}
