/* ==========================================================================
   Mode B: Smart Sequence Matcher & Non-Destructive Curriculum Enricher
   Aligns parsed .docx lessons to an existing lesson sequence while strictly
   preserving isFloat lessons, pinned dates, test dates, and lesson ordering.
   ========================================================================== */

import { extractExerciseCodeInfo } from './fieldParser.js';

const STOP_WORDS = new Set([
  'the', 'of', 'and', 'in', 'to', 'for', 'a', 'an', 'with', 'on', 'by', 'using', 'into', 'from', 'unit', 'topic', 'part'
]);

/**
 * Normalizes a unit name for comparison (case-insensitive, strips Unit X: prefix,
 * Oxford commas, punctuation, and normalizes Part 1/2 <-> A/B equivalents).
 */
export function normalizeUnitKey(unitStr = '') {
  return String(unitStr || '')
    .toLowerCase()
    .replace(/^\s*(?:unit|topic|module)\s*\d+\s*[:\-–—.]\s*/i, '')
    .replace(/\bpart\s*1\b/g, 'part1')
    .replace(/\bpart\s*2\b/g, 'part2')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Computes unit similarity score [0..1], honoring manual unitOverridesMap (existingUnit -> docxUnit OR docxUnit -> existingUnit).
 */
export function computeUnitSimilarity(existingUnit = '', docxUnit = '', unitOverrides = {}) {
  const exTrim = String(existingUnit || '').trim();
  const dxTrim = String(docxUnit || '').trim();
  if (!exTrim || !dxTrim) return 0;

  // Check manual unit-pair override in either direction
  if (unitOverrides && typeof unitOverrides === 'object') {
    if (unitOverrides[exTrim] && unitOverrides[exTrim] === dxTrim) return 1.0;
    if (unitOverrides[dxTrim] && unitOverrides[dxTrim] === exTrim) return 1.0;
  }

  const k1 = normalizeUnitKey(exTrim);
  const k2 = normalizeUnitKey(dxTrim);
  if (!k1 || !k2) return 0;
  if (k1 === k2) return 1.0;

  // Check common Part 1 / A and Part 2 / B equivalence (e.g. "Algebra Part 2" <-> "Algebra B")
  const alt1 = k1.replace(/\bpart1\b/g, 'a').replace(/\bpart2\b/g, 'b');
  const alt2 = k2.replace(/\bpart1\b/g, 'a').replace(/\bpart2\b/g, 'b');
  if (alt1 === alt2) return 0.96;

  if (k1.includes(k2) || k2.includes(k1)) return 0.85;

  const t1 = k1.split(' ').filter(Boolean);
  const t2 = k2.split(' ').filter(Boolean);
  const set2 = new Set(t2);
  const overlap = t1.filter(t => set2.has(t)).length;
  if (overlap === 0) return 0;
  return (2 * overlap) / (t1.length + t2.length);
}

/**
 * Extracts normalized content tokens + acronym from a title string.
 * e.g. "Total Surface Area of a Prism" -> tokens: ['total', 'surface', 'area', 'prism'], acronym: 'tsap', coreAcronyms: ['tsa', 'tsap']
 */
function tokenizeTitle(titleStr = '') {
  const cleaned = String(titleStr || '')
    .replace(/\(\d+\s*\/\s*\d+\)/g, ' ')
    .replace(/\b\d{1,2}[A-HJ-Z]{1,4}\b/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ');

  const rawWords = cleaned.split(/\s+/).filter(Boolean);
  const tokens = rawWords.filter(w => !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  // Build acronyms from consecutive significant words (so "Total Surface Area of a Prism" yields "tsa" and "tsap"!)
  const acronyms = new Set();
  if (tokens.length >= 2) {
    acronyms.add(tokens.map(w => w[0]).join(''));
    for (let len = 2; len <= Math.min(4, tokens.length); len++) {
      for (let start = 0; start + len <= tokens.length; start++) {
        acronyms.add(tokens.slice(start, start + len).map(w => w[0]).join(''));
      }
    }
  }

  return { tokens, acronyms };
}

/**
 * Fuzzy token, prefix-abbreviation ("Products" <-> "Prods"), and acronym ("Total Surface Area" <-> "TSA") similarity [0..1].
 */
export function computeTitleFuzzySimilarity(existingTitle = '', docxTitle = '') {
  const a = tokenizeTitle(existingTitle);
  const b = tokenizeTitle(docxTitle);
  if (a.tokens.length === 0 || b.tokens.length === 0) return 0;

  let matchedWeight = 0;
  const usedB = new Set();

  for (const tokA of a.tokens) {
    // 1. Exact token match
    const exactIdx = b.tokens.findIndex((tb, idx) => !usedB.has(idx) && tb === tokA);
    if (exactIdx !== -1) {
      usedB.add(exactIdx);
      matchedWeight += 1.0;
      continue;
    }

    // 2. Acronym match (e.g. tokA = "tsa" matches b.acronyms containing "tsa" from "Total Surface Area")
    if (tokA.length >= 2 && tokA.length <= 5 && b.acronyms.has(tokA)) {
      // Credit proportional to acronym length!
      matchedWeight += Math.min(2.2, tokA.length * 0.65);
      continue;
    }

    // 3. Prefix / stem abbreviation match (e.g. "prods" <-> "products", "trig" <-> "trigonometry", "cyl" <-> "cylinder", "eqns" <-> "equations")
    const prefixIdx = b.tokens.findIndex((tb, idx) => {
      if (usedB.has(idx)) return false;
      const shorter = tokA.length <= tb.length ? tokA : tb;
      const longer = tokA.length <= tb.length ? tb : tokA;
      if (shorter.length >= 3 && longer.startsWith(shorter)) return true;
      // Consonant/plural abbreviation like "prods" -> "prod" prefix of "products", "eqns" -> "equations"
      const stemShort = shorter.replace(/s$/, '');
      if (stemShort.length >= 3 && longer.startsWith(stemShort)) return true;
      return false;
    });

    if (prefixIdx !== -1) {
      usedB.add(prefixIdx);
      matchedWeight += 0.9;
    }
  }

  // Also check reverse acronym (if docx had acronym and existing had full words)
  for (const tokB of b.tokens) {
    if (tokB.length >= 2 && tokB.length <= 5 && a.acronyms.has(tokB)) {
      matchedWeight += Math.min(2.2, tokB.length * 0.65);
    }
  }

  const denom = Math.max(a.tokens.length, Math.min(a.tokens.length + 1.5, (a.tokens.length + b.tokens.length) / 2));
  return Math.min(1.0, matchedWeight / denom);
}

/**
 * Extracts structural ordinal index from titles like "Revision 1", "Revision (2/3)", "Task 1", "Population Project (2/2)"
 */
function extractOrdinalNumber(titleStr = '') {
  const s = String(titleStr || '');
  const frac = s.match(/\((\d+)\s*\/\s*\d+\)/);
  if (frac) return parseInt(frac[1], 10);
  const part = s.match(/\b(?:part|pt|revision|rev|task|project|lesson|#)\s*#?(\d+)\b/i);
  if (part) return parseInt(part[1], 10);
  const trailing = s.match(/\b(\d+)\s*$/);
  if (trailing) return parseInt(trailing[1], 10);
  return null;
}

function isTaskOrProjectLesson(lesson) {
  const t = `${lesson?.title || ''} ${lesson?.rawTitle || ''} ${lesson?.bannerPrefix || ''}`;
  return /\b(?:task|project|investigation|assignment|application|modelling|inquiry)\b/i.test(t);
}

function isExistingTestLesson(lesson) {
  if (!lesson) return false;
  if (lesson.isTestMilestone) return true;
  const t = String(lesson.title || '').trim();
  const codes = extractExerciseCodeInfo(t).codes;
  if (codes.length > 0) return false;
  if (/\b(?:pre[-\s]?test|practice\s+test|mock\s+test|diagnostic)\b/i.test(t)) return false;
  return /\b(?:test|exam|assessment|sac)\b/i.test(t);
}

function isExistingRevisionLesson(lesson) {
  if (!lesson) return false;
  return Boolean(lesson.isRevision || /\brevision|\brev\b/i.test(String(lesson.title || '')));
}

/**
 * Compares exercise codes between an existing lesson title (e.g. "1AB", "4A/8H", "14AE", "11D Part 1")
 * and a parsed .docx lesson (e.g. "1A & 1B", "4A/8H", "14A & 4E", "11D (1/2)").
 * Returns { score: 0..1, isExactCode: boolean, reason: string }
 */
export function compareExerciseCodes(existingTitle = '', docxLesson = {}) {
  const exInfo = extractExerciseCodeInfo(existingTitle);
  const dxInfo = docxLesson.exerciseCodeInfo || extractExerciseCodeInfo(docxLesson.rawTitle || docxLesson.title || '');

  if (exInfo.codes.length === 0 || dxInfo.codes.length === 0) {
    return { score: 0, isExactCode: false, reason: '' };
  }

  const exRawUpper = String(existingTitle || '').toUpperCase();
  const sameCodeSet = exInfo.codes.length === dxInfo.codes.length &&
    exInfo.codes.every(c => dxInfo.codes.includes(c));

  // Also check cross-chapter teacher shorthand: e.g. existing "14AE" (parsed as ['14A', '14E'])
  // vs docx "14A & 4E" (whose shorthandCross is "14AE"!)
  const matchesCrossShorthand = Boolean(
    dxInfo.shorthandCross &&
    (exInfo.compact === dxInfo.shorthandCross || exRawUpper.includes(dxInfo.shorthandCross))
  );

  if (sameCodeSet || matchesCrossShorthand) {
    const exPart = exInfo.part || extractOrdinalNumber(existingTitle);
    const dxPart = dxInfo.part;
    if (exPart && dxPart) {
      if (exPart === dxPart) {
        return { score: 1.0, isExactCode: true, reason: `Exercise code & part match (${dxInfo.compact} Part ${dxPart})` };
      }
      return { score: 0.45, isExactCode: false, reason: `Same exercise code (${dxInfo.compact}) but different part` };
    }
    return {
      score: 0.98,
      isExactCode: true,
      reason: `Exercise code match (${matchesCrossShorthand ? dxInfo.shorthandCross : dxInfo.compact})`
    };
  }

  // Partial code overlap (e.g. "1A" overlapping "1A & 1B")
  const overlap = exInfo.codes.filter(c => dxInfo.codes.includes(c));
  if (overlap.length > 0) {
    const ratio = overlap.length / Math.max(exInfo.codes.length, dxInfo.codes.length);
    return {
      score: 0.55 + 0.25 * ratio,
      isExactCode: false,
      reason: `Partial exercise code overlap (${overlap.join(', ')})`
    };
  }

  return { score: 0, isExactCode: false, reason: '' };
}

/**
 * Recomputes summary statistics and unmatchedDocxLessons for a mappings array.
 */
export function recomputeMappingStats(mappings = [], activeDocx = []) {
  const usedIds = new Set(
    mappings
      .filter(m => m && !m.isFloatPreserved && m.matchedDocxId)
      .map(m => m.matchedDocxId)
  );
  const unmatchedDocxLessons = activeDocx.filter(d => !usedIds.has(d.importId));

  return {
    unmatchedDocxLessons,
    stats: {
      totalExisting: mappings.length,
      floatCount: mappings.filter(m => m.isFloatPreserved).length,
      exactCount: mappings.filter(m => m.confidence === 'exact' || m.confidence === 'manual').length,
      fuzzyCount: mappings.filter(m => m.confidence === 'fuzzy').length,
      chronologicalCount: mappings.filter(m => m.confidence === 'chronological').length,
      unmatchedExistingCount: mappings.filter(m => m.confidence === 'unmatched').length,
      unmatchedDocxCount: unmatchedDocxLessons.length
    }
  };
}

function isGenericOrEmptyUnit(unitStr = '') {
  const k = normalizeUnitKey(unitStr);
  return !k || k === 'general' || k === 'general curriculum' || k === 'curriculum';
}

function findNextExactOrManualDocxIdx(mappings, startExIdx, docxIndexById, minDocxIdx) {
  for (let j = startExIdx; j < mappings.length; j++) {
    const m = mappings[j];
    if (!m || m.isFloatPreserved) continue;
    if ((m.confidence === 'exact' || m.confidence === 'manual') && m.matchedDocxId) {
      const dxIdx = docxIndexById.get(m.matchedDocxId);
      if (typeof dxIdx === 'number' && dxIdx > minDocxIdx) {
        return { stopExIdx: j, stopDxIdx: dxIdx };
      }
      return { stopExIdx: j, stopDxIdx: null };
    }
  }
  return { stopExIdx: mappings.length, stopDxIdx: null };
}

/**
 * Fills remaining unmatched non-float rows in monotonic chronological .docx order
 * between surrounding Exact/Manual anchors while leaving existing Fuzzy matches untouched.
 */
export function applyChronologicalFallback(mappings = [], activeDocx = [], options = {}) {
  const { unitOverrides = {} } = options;
  if (!Array.isArray(mappings) || !Array.isArray(activeDocx) || activeDocx.length === 0) {
    return recomputeMappingStats(mappings, activeDocx);
  }

  const docxIndexById = new Map(activeDocx.map((d, idx) => [d.importId, idx]));
  const usedDocxIds = new Set(
    mappings
      .filter(m => m && !m.isFloatPreserved && m.matchedDocxId)
      .map(m => m.matchedDocxId)
  );

  let cursorDxIdx = -1;
  let lastAnchorExUnit = '';
  let lastAnchorDxUnit = '';

  for (let i = 0; i < mappings.length; i++) {
    const row = mappings[i];
    if (!row || row.isFloatPreserved) continue;

    if ((row.confidence === 'exact' || row.confidence === 'manual') && row.matchedDocxId) {
      const dIdx = docxIndexById.get(row.matchedDocxId);
      if (typeof dIdx === 'number') {
        cursorDxIdx = dIdx;
        lastAnchorExUnit = String(row.existingLesson?.unit || '').trim();
        lastAnchorDxUnit = String(activeDocx[dIdx]?.unit || '').trim();
      }
      continue;
    }

    if (row.confidence === 'fuzzy' && row.matchedDocxId) {
      // Keep existing Fuzzy match untouched; advance cursor if it progresses monotonically before next Exact/Manual anchor
      const dIdx = docxIndexById.get(row.matchedDocxId);
      const { stopDxIdx } = findNextExactOrManualDocxIdx(mappings, i + 1, docxIndexById, cursorDxIdx);
      if (typeof dIdx === 'number' && dIdx > cursorDxIdx && (stopDxIdx === null || dIdx < stopDxIdx)) {
        cursorDxIdx = dIdx;
        lastAnchorExUnit = String(row.existingLesson?.unit || '').trim();
        lastAnchorDxUnit = String(activeDocx[dIdx]?.unit || '').trim();
      }
      continue;
    }

    if (row.confidence === 'unmatched' && !row.manualUnlinked) {
      const { stopExIdx, stopDxIdx } = findNextExactOrManualDocxIdx(mappings, i + 1, docxIndexById, cursorDxIdx);
      const upperDxBound = stopDxIdx !== null ? stopDxIdx : activeDocx.length;
      const exLesson = row.existingLesson || {};
      const exIsTest = isExistingTestLesson(exLesson);
      const exUnit = String(exLesson.unit || '').trim();

      let chosenDxIdx = -1;
      for (let dIdx = cursorDxIdx + 1; dIdx < upperDxBound; dIdx++) {
        const candidate = activeDocx[dIdx];
        if (!candidate || usedDocxIds.has(candidate.importId)) continue;

        // Avoid pairing a non-test lesson onto a Test Milestone .docx row (and vice versa) during blind chronological fill
        if (exIsTest !== Boolean(candidate.isTestMilestone)) continue;

        const dxUnit = String(candidate.unit || '').trim();
        const unitSim = computeUnitSimilarity(exUnit, dxUnit, unitOverrides);
        const sameUnitAsPriorAnchor = Boolean(
          lastAnchorExUnit &&
          lastAnchorDxUnit &&
          normalizeUnitKey(exUnit) === normalizeUnitKey(lastAnchorExUnit) &&
          normalizeUnitKey(dxUnit) === normalizeUnitKey(lastAnchorDxUnit)
        );
        const bracketedBetweenTwoAnchors = (cursorDxIdx >= 0 && stopExIdx < mappings.length && stopDxIdx !== null);

        if (
          unitSim >= 0.35 ||
          isGenericOrEmptyUnit(exUnit) ||
          isGenericOrEmptyUnit(dxUnit) ||
          sameUnitAsPriorAnchor ||
          bracketedBetweenTwoAnchors
        ) {
          chosenDxIdx = dIdx;
          break;
        }
      }

      if (chosenDxIdx !== -1) {
        const chosen = activeDocx[chosenDxIdx];
        row.matchedDocxId = chosen.importId;
        row.matchedDocxLesson = chosen;
        row.confidence = 'chronological';
        row.score = 0.4;
        row.reason = 'Chronological sequence order';
        usedDocxIds.add(chosen.importId);
        cursorDxIdx = chosenDxIdx;
      }
    }
  }

  return recomputeMappingStats(mappings, activeDocx);
}

/**
 * When a prior lesson at `anchorExIdx` is mapped (e.g. manually assigned to `newDocxId`),
 * re-maps subsequent Unmatched (and previous auto-chronological) rows chronologically
 * continuing from `newDocxId`, leaving existing Fuzzy matches alone and stopping at
 * the next Exact or Manual anchor.
 */
export function cascadeChronologicalFromAnchor(mappings = [], activeDocx = [], anchorExIdx = 0, options = {}) {
  const { unitOverrides = {} } = options;
  if (!Array.isArray(mappings) || !Array.isArray(activeDocx) || anchorExIdx < 0 || anchorExIdx >= mappings.length) {
    return recomputeMappingStats(mappings, activeDocx);
  }

  const anchorRow = mappings[anchorExIdx];
  const anchorDocxId = anchorRow?.matchedDocxId;
  if (!anchorDocxId) {
    return recomputeMappingStats(mappings, activeDocx);
  }

  const docxIndexById = new Map(activeDocx.map((d, idx) => [d.importId, idx]));
  const anchorDxIdx = docxIndexById.get(anchorDocxId);
  if (typeof anchorDxIdx !== 'number') {
    return recomputeMappingStats(mappings, activeDocx);
  }

  // 1. If any OTHER auto-chronological row was holding `anchorDocxId`, release it so there is no duplicate assignment
  mappings.forEach((m, idx) => {
    if (idx !== anchorExIdx && m && m.matchedDocxId === anchorDocxId && m.confidence === 'chronological') {
      m.matchedDocxId = null;
      m.matchedDocxLesson = null;
      m.confidence = 'unmatched';
      m.score = 0;
      m.reason = 'Released for manual assignment';
    }
  });

  // 2. Find the stopping Exact or Manual anchor after `anchorExIdx`
  let stopExIdx = mappings.length;
  let stopDxIdx = null;
  for (let j = anchorExIdx + 1; j < mappings.length; j++) {
    const m = mappings[j];
    if (!m || m.isFloatPreserved) continue;
    if (m.confidence === 'exact' || m.confidence === 'manual') {
      stopExIdx = j;
      const dIdx = m.matchedDocxId ? docxIndexById.get(m.matchedDocxId) : undefined;
      if (typeof dIdx === 'number' && dIdx > anchorDxIdx) {
        stopDxIdx = dIdx;
      }
      break;
    }
  }

  // 3. Reset auto-chronological rows inside (anchorExIdx + 1 .. stopExIdx - 1) so they recalculate from the new anchor,
  //    while leaving existing Fuzzy, Float, and explicitly-unlinked rows untouched!
  for (let i = anchorExIdx + 1; i < stopExIdx; i++) {
    const m = mappings[i];
    if (!m || m.isFloatPreserved || m.manualUnlinked) continue;
    if (m.confidence === 'chronological') {
      m.matchedDocxId = null;
      m.matchedDocxLesson = null;
      m.confidence = 'unmatched';
      m.score = 0;
      m.reason = '';
    }
  }

  // 4. Collect all currently claimed .docx IDs across the entire sequence (Exact, Manual, Fuzzy, and outside Chronological rows)
  const usedDocxIds = new Set(
    mappings
      .filter(m => m && !m.isFloatPreserved && m.matchedDocxId)
      .map(m => m.matchedDocxId)
  );

  // 5. Cascade chronological assignment forward from anchorDxIdx + 1 up to stopExIdx
  let cursorDxIdx = anchorDxIdx;
  const upperDxBound = stopDxIdx !== null ? stopDxIdx : activeDocx.length;
  const anchorExUnit = String(anchorRow.existingLesson?.unit || '').trim();
  const anchorDxUnit = String(activeDocx[anchorDxIdx]?.unit || '').trim();

  for (let i = anchorExIdx + 1; i < stopExIdx; i++) {
    const row = mappings[i];
    if (!row || row.isFloatPreserved || row.manualUnlinked) continue;

    if (row.confidence === 'fuzzy' && row.matchedDocxId) {
      // Leave existing Fuzzy match alone; advance cursor if monotonic within bound
      const fDx = docxIndexById.get(row.matchedDocxId);
      if (typeof fDx === 'number' && fDx > cursorDxIdx && fDx < upperDxBound) {
        cursorDxIdx = fDx;
      }
      continue;
    }

    if (row.confidence === 'unmatched') {
      const exLesson = row.existingLesson || {};
      const exIsTest = isExistingTestLesson(exLesson);
      const exUnit = String(exLesson.unit || '').trim();

      let chosenDxIdx = -1;
      for (let dIdx = cursorDxIdx + 1; dIdx < upperDxBound; dIdx++) {
        const candidate = activeDocx[dIdx];
        if (!candidate || usedDocxIds.has(candidate.importId)) continue;
        if (exIsTest !== Boolean(candidate.isTestMilestone)) continue;

        const dxUnit = String(candidate.unit || '').trim();
        const unitSim = computeUnitSimilarity(exUnit, dxUnit, unitOverrides);
        const sameUnitContinuation = Boolean(
          normalizeUnitKey(exUnit) === normalizeUnitKey(anchorExUnit) &&
          normalizeUnitKey(dxUnit) === normalizeUnitKey(anchorDxUnit)
        );
        const bracketedBetweenAnchors = (stopExIdx < mappings.length && stopDxIdx !== null);

        if (
          unitSim >= 0.35 ||
          isGenericOrEmptyUnit(exUnit) ||
          isGenericOrEmptyUnit(dxUnit) ||
          sameUnitContinuation ||
          bracketedBetweenAnchors
        ) {
          chosenDxIdx = dIdx;
          break;
        }
      }

      if (chosenDxIdx !== -1) {
        const chosen = activeDocx[chosenDxIdx];
        row.matchedDocxId = chosen.importId;
        row.matchedDocxLesson = chosen;
        row.confidence = 'chronological';
        row.score = 0.4;
        row.reason = 'Chronological continuation from prior match';
        usedDocxIds.add(chosen.importId);
        cursorDxIdx = chosenDxIdx;
      }
    }
  }

  return recomputeMappingStats(mappings, activeDocx);
}

/**
 * Matches parsed .docx lessons to an existing class lesson sequence.
 * Float lessons (`isFloat: true`) are skipped and marked `isFloatPreserved: true`.
 */
export function matchLessonsToExistingSequence(existingLessons = [], parsedDocxLessons = [], options = {}) {
  const { unitOverrides = {}, disableChronologicalFallback = false } = options;

  const activeDocx = (Array.isArray(parsedDocxLessons) ? parsedDocxLessons : [])
    .filter(l => l && l.included !== false);

  // Pre-compute sequential revision & task ordinals per unit on both sides
  const exRevOrdinal = new Map();
  const exTaskOrdinal = new Map();
  const exRevCounters = {};
  const exTaskCounters = {};

  existingLessons.forEach((lesson, idx) => {
    if (!lesson || lesson.isFloat) return;
    const uKey = normalizeUnitKey(lesson.unit || 'general');
    if (isExistingRevisionLesson(lesson)) {
      exRevCounters[uKey] = (exRevCounters[uKey] || 0) + 1;
      exRevOrdinal.set(idx, extractOrdinalNumber(lesson.title) || exRevCounters[uKey]);
    } else if (isTaskOrProjectLesson(lesson)) {
      exTaskCounters[uKey] = (exTaskCounters[uKey] || 0) + 1;
      exTaskOrdinal.set(idx, extractOrdinalNumber(lesson.title) || exTaskCounters[uKey]);
    }
  });

  const dxRevOrdinal = new Map();
  const dxTaskOrdinal = new Map();
  const dxRevCounters = {};
  const dxTaskCounters = {};

  activeDocx.forEach((dLesson) => {
    const uKey = normalizeUnitKey(dLesson.unit || 'general');
    if (dLesson.isRevision) {
      dxRevCounters[uKey] = (dxRevCounters[uKey] || 0) + 1;
      dxRevOrdinal.set(dLesson.importId, extractOrdinalNumber(dLesson.rawTitle || dLesson.title) || dxRevCounters[uKey]);
    } else if (isTaskOrProjectLesson(dLesson)) {
      dxTaskCounters[uKey] = (dxTaskCounters[uKey] || 0) + 1;
      dxTaskOrdinal.set(dLesson.importId, extractOrdinalNumber(dLesson.rawTitle || dLesson.title) || dxTaskCounters[uKey]);
    }
  });

  // Score all (existingIdx, docxLesson) pairs
  const candidatePairs = [];

  existingLessons.forEach((exLesson, exIdx) => {
    if (!exLesson || exLesson.isFloat) return;

    activeDocx.forEach((dxLesson, dxIdx) => {
      const unitSim = computeUnitSimilarity(exLesson.unit, dxLesson.unit, unitOverrides);
      const codeCmp = compareExerciseCodes(exLesson.title, dxLesson);

      // If units are completely unrelated, only allow very strong unique exercise-code match if user didn't scope units
      if (unitSim < 0.35 && !codeCmp.isExactCode) {
        return;
      }

      const unitFactor = unitSim >= 0.8 ? 1.0 : (unitSim >= 0.35 ? 0.85 : 0.68);
      let rawScore = 0;
      let confidence = 'fuzzy';
      let reason = '';

      // Priority 1: Exercise code match
      if (codeCmp.score > 0) {
        rawScore = codeCmp.score * unitFactor;
        confidence = (codeCmp.isExactCode && unitSim >= 0.75) ? 'exact' : 'fuzzy';
        reason = codeCmp.reason;
      }

      // Priority 2: Structural / Type matching within the same unit (Tests, Revisions, Multi-part Tasks)
      if (unitSim >= 0.6) {
        const exIsTest = isExistingTestLesson(exLesson);
        const dxIsTest = Boolean(dxLesson.isTestMilestone);

        if (exIsTest && dxIsTest) {
          const testScore = 0.96 * unitFactor;
          if (testScore > rawScore) {
            rawScore = testScore;
            confidence = unitSim >= 0.8 ? 'exact' : 'fuzzy';
            reason = 'Unit Assessment / Test Milestone match';
          }
        } else if (exIsTest !== dxIsTest) {
          // Penalize cross-matching a Test milestone with a regular content lesson
          rawScore *= 0.25;
        }

        const exIsRev = isExistingRevisionLesson(exLesson);
        const dxIsRev = Boolean(dxLesson.isRevision);
        if (exIsRev && dxIsRev) {
          const ord1 = exRevOrdinal.get(exIdx);
          const ord2 = dxRevOrdinal.get(dxLesson.importId);
          const revScore = (ord1 === ord2 ? 0.94 : 0.72) * unitFactor;
          if (revScore > rawScore) {
            rawScore = revScore;
            confidence = (ord1 === ord2 && unitSim >= 0.8) ? 'exact' : 'fuzzy';
            reason = ord1 === ord2 ? `Sequential Revision #${ord1} match` : 'Unit Revision match';
          }
        }

        const exTaskOrd = exTaskOrdinal.get(exIdx);
        const dxTaskOrd = dxTaskOrdinal.get(dxLesson.importId);
        if (exTaskOrd && dxTaskOrd && !codeCmp.isExactCode) {
          const titleSim = computeTitleFuzzySimilarity(exLesson.title, `${dxLesson.bannerPrefix || ''} ${dxLesson.rawTitle}`);
          const taskScore = ((exTaskOrd === dxTaskOrd ? 0.86 : 0.62) + 0.12 * titleSim) * unitFactor;
          if (taskScore > rawScore) {
            rawScore = Math.min(0.97, taskScore);
            confidence = (exTaskOrd === dxTaskOrd && unitSim >= 0.8) ? 'exact' : 'fuzzy';
            reason = `Multi-part Task #${exTaskOrd} match`;
          }
        }
      }

      // Priority 3: Token / acronym / prefix fuzzy title similarity
      const exCodeCount = extractExerciseCodeInfo(exLesson.title).codes.length;
      const dxCodeCount = (dxLesson.exerciseCodeInfo?.codes || []).length;
      if (!(exCodeCount > 0 && dxCodeCount > 0 && codeCmp.score === 0)) {
        const titleSim = computeTitleFuzzySimilarity(exLesson.title, dxLesson.rawTitle || dxLesson.title);
        if (titleSim >= 0.42) {
          // Slight positional tie-breaker so sequential lessons stay aligned
          const posBias = Math.max(0, 0.03 - Math.abs(exIdx - dxIdx) * 0.002);
          const fuzzyScore = (0.45 + 0.50 * titleSim + posBias) * unitFactor;
          if (fuzzyScore > rawScore) {
            rawScore = fuzzyScore;
            confidence = (titleSim >= 0.88 && unitSim >= 0.8) ? 'exact' : 'fuzzy';
            reason = titleSim >= 0.88 ? 'Exact/high title match' : `Fuzzy title match (${Math.round(titleSim * 100)}%)`;
          }
        }
      }

      if (rawScore >= 0.48) {
        candidatePairs.push({
          exIdx,
          importId: dxLesson.importId,
          score: rawScore,
          confidence,
          reason
        });
      }
    });
  });

  // Greedy highest-score 1-to-1 assignment
  candidatePairs.sort((a, b) => b.score - a.score);
  const assignedEx = new Set();
  const assignedDx = new Set();
  const matchByExIdx = new Map();

  for (const pair of candidatePairs) {
    if (assignedEx.has(pair.exIdx) || assignedDx.has(pair.importId)) continue;
    assignedEx.add(pair.exIdx);
    assignedDx.add(pair.importId);
    matchByExIdx.set(pair.exIdx, pair);
  }

  const docxById = new Map(activeDocx.map(d => [d.importId, d]));

  const mappings = existingLessons.map((exLesson, exIdx) => {
    if (exLesson?.isFloat) {
      return {
        existingIndex: exIdx,
        existingLesson: exLesson,
        isFloatPreserved: true,
        matchedDocxId: null,
        matchedDocxLesson: null,
        confidence: 'float',
        score: 0,
        reason: 'Float lesson preserved untouched'
      };
    }

    const found = matchByExIdx.get(exIdx);
    if (!found) {
      return {
        existingIndex: exIdx,
        existingLesson: exLesson,
        isFloatPreserved: false,
        matchedDocxId: null,
        matchedDocxLesson: null,
        confidence: 'unmatched',
        score: 0,
        reason: 'No confident match found'
      };
    }

    return {
      existingIndex: exIdx,
      existingLesson: exLesson,
      isFloatPreserved: false,
      matchedDocxId: found.importId,
      matchedDocxLesson: docxById.get(found.importId) || null,
      confidence: found.confidence,
      score: found.score,
      reason: found.reason
    };
  });

  if (!disableChronologicalFallback) {
    const { unmatchedDocxLessons, stats } = applyChronologicalFallback(mappings, activeDocx, { unitOverrides });
    return {
      mappings,
      unmatchedDocxLessons,
      stats
    };
  }

  const { unmatchedDocxLessons, stats } = recomputeMappingStats(mappings, activeDocx);
  return {
    mappings,
    unmatchedDocxLessons,
    stats
  };
}

/**
 * Applies validated Enrich mappings onto a cloned existing lesson sequence.
 * NEVER deletes or modifies isFloat lessons, lesson order, isPinned/pinned* fields, or test* date fields!
 */
export function applyEnrichmentToLessons(existingLessons = [], mappings = [], docxLessons = [], options = {}) {
  const {
    fillMode = 'overwrite', // 'overwrite' | 'fill_empty'
    overwriteTitles = false,
    includeTeacherNotes = false
  } = options;

  const docxById = new Map((Array.isArray(docxLessons) ? docxLessons : []).map(d => [d.importId, d]));
  const mappingByIndex = new Map((Array.isArray(mappings) ? mappings : []).map(m => [m.existingIndex, m]));

  return existingLessons.map((origLesson, idx) => {
    const cloned = JSON.parse(JSON.stringify(origLesson));

    // Crucial preservation rule: Float lessons are NEVER altered
    if (cloned.isFloat) {
      return cloned;
    }

    const mapEntry = mappingByIndex.get(idx);
    const matchedId = mapEntry ? mapEntry.matchedDocxId : null;
    if (!matchedId) {
      return cloned;
    }

    const dx = docxById.get(matchedId);
    if (!dx) {
      return cloned;
    }

    const overwrite = (fillMode !== 'fill_empty');

    // 1. Optional title overwrite (OFF by default to preserve teacher's custom short titles; never overwrite with "Untitled Lesson")
    if (overwriteTitles && dx.title && dx.title !== 'Untitled Lesson') {
      cloned.title = dx.title;
    }

    // 2. Learning Intentions
    const existingLi = Array.isArray(cloned.learningIntentions) ? cloned.learningIntentions.filter(Boolean) : [];
    const incomingLi = Array.isArray(dx.learningIntentions) ? dx.learningIntentions.filter(Boolean) : [];
    if (incomingLi.length > 0 && (overwrite || existingLi.length === 0)) {
      cloned.learningIntentions = [...incomingLi];
    }

    // 3. Success Criteria
    const existingSc = Array.isArray(cloned.successCriteria) ? cloned.successCriteria.filter(Boolean) : [];
    const incomingSc = Array.isArray(dx.successCriteria) ? dx.successCriteria.filter(Boolean) : [];
    if (incomingSc.length > 0 && (overwrite || existingSc.length === 0)) {
      cloned.successCriteria = [...incomingSc];
    }

    // 4. Classwork
    const existingCw = Array.isArray(cloned.classwork)
      ? cloned.classwork.filter(c => c && ((c.work && c.work.trim()) || (c.link && c.link.trim())))
      : [];
    const incomingCw = Array.isArray(dx.classwork)
      ? JSON.parse(JSON.stringify(dx.classwork))
      : [];
    if (incomingCw.length > 0 && (overwrite || existingCw.length === 0)) {
      cloned.classwork = incomingCw;
    }

    // 5. Optional Teaching Notes (content)
    if (includeTeacherNotes) {
      const incomingNotes = (dx.content || dx.teacherNotes || '').trim();
      const existingNotes = (cloned.content || '').trim();
      if (incomingNotes && (overwrite || !existingNotes)) {
        cloned.content = incomingNotes;
      }
    }

    // Note: isFloat, isPinned, pinnedSlotKey, pinnedDate, pinnedPeriodId,
    // isTestMilestone, testSlotKey, testDate, testPeriodId, id, unit, mergeWithNextId
    // are ALL left 100% untouched on `cloned`!
    return cloned;
  });
}
