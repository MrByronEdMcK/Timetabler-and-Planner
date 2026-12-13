/* ==========================================================================
   .docx Curriculum Table Row Classifier & Multi-Document Assembler
   Classifies every table row into IGNORE, UNIT_DIVIDER, OPTIONAL_BANK, or LESSON
   and builds timetabler_curriculum_v1 payloads with rich diagnostics.
   ========================================================================== */

import {
  countLessonFieldMarkers,
  isLessonIndexCol0,
  analyzeRowLessonFeatures,
  isBlankTemplateText,
  parseMiddleColumnLessonCell,
  formatLessonTitle
} from './fieldParser.js';

const TABLE_HEADER_COL1_RE = /^(?:recommended\s+lesson\s+plans?|lesson\s+plans?(?:\s+&\s+resources)?|student\s+facing\s+lesson\s+plans?|curriculum\s+sequence|classwork\s*(?:&|and)\s*homework|learning\s+activities|topic\s*\/\s*lesson\s+plan)\s*$/i;
const TABLE_HEADER_COL0_RE = /^(?:term\s*\d+|semester\s*\d+|week(?:\s*\/?\s*lesson)?|lesson(?:\s*(?:#|no\.?|number))?)\s*$/i;
const TEACHER_NOTES_HEADER_RE = /^teacher\s+notes?\b(?:\s*\([^)]*\))?\s*:?\s*/i;

const OPTIONAL_BANK_KEYWORD_RE = /^(?:optional|extension|enrichment)\b|\b(?:optional\s+(?:puzzles?|tasks?|activities|work|extension|problems?|challenges?)|puzzles?\s+for\s+extension|extension\s+(?:puzzles?|tasks?|activities|bank))\b/i;

/**
 * Cleans Teacher Notes (Column 2) text, stripping boilerplate column header reminders
 * like "Teacher notes (don't copy/paste to Compass):" if they were repeated inside a cell.
 */
export function cleanTeacherNotesText(cellOrText, preserveMarkdownLinks = false) {
  if (!cellOrText) return '';
  const raw = typeof cellOrText === 'string'
    ? cellOrText
    : (preserveMarkdownLinks ? (cellOrText.markdownText || cellOrText.plainText || '') : (cellOrText.plainText || ''));

  const cleaned = raw
    .replace(/^teacher\s+notes?\s*(?:\([^)]*\))?\s*:?\s*/i, '')
    .trim();

  if (!cleaned || isBlankTemplateText(cleaned)) return '';
  return cleaned;
}

/**
 * Classifies a single structured row from docxExtractor into:
 *  - 'IGNORE'
 *  - 'UNIT_DIVIDER'
 *  - 'OPTIONAL_BANK'
 *  - 'LESSON'
 */
export function classifyCurriculumRow(row) {
  const cells = Array.isArray(row?.cells) ? row.cells : [];
  if (cells.length === 0) {
    return { kind: 'IGNORE', reason: 'Empty row (no cells)' };
  }

  // 1. Full-width merged row (gridSpan >= 3 or single cell spanning >=3 columns, e.g. "Lesson plans for end of year")
  if (cells[0].gridSpan >= 3 || (cells.length === 1 && (row.totalGridCols >= 3 || cells[0].gridSpan >= 3))) {
    return {
      kind: 'IGNORE',
      reason: `Full-width merged section row (gridSpan=${cells[0].gridSpan}): "${(cells[0].plainText || '').slice(0, 60)}"`
    };
  }

  // Resolve Column 0 (index/meta), Column 1 (primary middle content), Column 2 (teacher notes)
  let col0Cell = null;
  let col1Cell = null;
  let col2Cell = null;

  if (cells.length === 1) {
    const singleFeatures = analyzeRowLessonFeatures(cells[0], '', '');
    if ((singleFeatures.markerCount >= 2 || (singleFeatures.markerCount >= 1 && singleFeatures.implicitSignalCount >= 1)) && !isBlankTemplateText(cells[0].plainText)) {
      col1Cell = cells[0];
    } else {
      return { kind: 'IGNORE', reason: 'Single-column non-lesson table row' };
    }
  } else if (cells.length === 2) {
    // Could be [Col0+Col1 merged (gridSpan=2), Col2] OR a 2-column [Col0, Col1] table
    if (cells[0].gridSpan === 2) {
      col1Cell = cells[0];
      col2Cell = cells[1];
    } else {
      col0Cell = cells[0];
      col1Cell = cells[1];
    }
  } else {
    col0Cell = cells[0];
    col1Cell = cells[1];
    col2Cell = cells[2];
  }

  const col0Text = (col0Cell?.plainText || '').trim();
  const col1Text = (col1Cell?.plainText || '').trim();
  const col2Text = (col2Cell?.plainText || '').trim();

  // 2. Blank row or blank template row
  if (!col1Text || isBlankTemplateText(col1Text)) {
    return { kind: 'IGNORE', reason: 'Blank or empty template row' };
  }

  const features = analyzeRowLessonFeatures(col1Cell || col1Text, col0Text, col2Text);
  const markerCount = features.markerCount;
  const nonEmptyCol1Lines = col1Text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

  // 3. Table Header row (e.g. "Term 1 | Recommended Lesson Plans | Teacher notes...")
  if (markerCount < 2 && !features.hasLessonCol0) {
    if (
      TABLE_HEADER_COL1_RE.test(col1Text) ||
      (TABLE_HEADER_COL0_RE.test(col0Text) && /teacher\s*notes?/i.test(col2Text)) ||
      (row.isTblHeader && markerCount === 0 && /lesson\s+plans?|teacher\s+notes?/i.test(`${col1Text} ${col2Text}`))
    ) {
      return { kind: 'IGNORE', reason: `Table header row: "${col1Text.slice(0, 50)}"` };
    }
  }

  // 4. High-confidence Lesson Row: >= 2 explicit lesson field markers in Column 1 (even if Column 0 or Topic is empty)
  if (markerCount >= 2) {
    return {
      kind: 'LESSON',
      col0Cell,
      col1Cell,
      col2Cell,
      col0Text,
      col1Text,
      col2Text
    };
  }

  // 5. Optional Activity Bank / Extension Row (must NEVER become a Unit Divider, unless it explicitly has >=2 lesson markers above)
  if (OPTIONAL_BANK_KEYWORD_RE.test(col1Text) || (OPTIONAL_BANK_KEYWORD_RE.test(col0Text) && !features.hasLessonCol0)) {
    // Exception: if it has an explicit lesson section marker (e.g. "Learning Intentions:" or "Lesson Plan:") AND Col 0 lesson number, it's an optional lesson
    if (!(markerCount >= 1 && features.hasLessonCol0)) {
      return {
        kind: 'OPTIONAL_BANK',
        reason: `Optional/extension activity bank: "${nonEmptyCol1Lines[0]?.slice(0, 60) || ''}"`,
        col0Text,
        col1Text,
        col2Text
      };
    }
  }

  // 6. Single Explicit Marker Lesson Row (e.g. untitled row with just "Lesson Plan:\nComplete Worksheet 4" or "Learning Intentions:\nTo...")
  // Previously missed when < 80 chars! Any row with >= 1 lesson field marker (and non-blank body) is a LESSON.
  if (markerCount === 1) {
    return {
      kind: 'LESSON',
      col0Cell,
      col1Cell,
      col2Cell,
      col0Text,
      col1Text,
      col2Text,
      lowConfidenceSingleMarker: !features.hasLessonCol0 && features.implicitSignalCount === 0
    };
  }

  // 7. Multi-Feature Implicit Lesson Detection (markerCount === 0, e.g. untitled rows without section labels):
  // A) Row has a Column 0 lesson index/number (e.g. "5", "14 Worksheet", "6\nWorksheet", "L4", "Lesson 3", "5-6")
  //    Regardless of whether Col 1 is short (< 80 chars) or multi-paragraph (>= 80 chars)!
  if (features.hasLessonCol0) {
    return {
      kind: 'LESSON',
      col0Cell,
      col1Cell,
      col2Cell,
      col0Text,
      col1Text,
      col2Text,
      isBareStubLesson: features.implicitSignalCount === 0 && nonEmptyCol1Lines.length <= 2
    };
  }

  // B) Unnumbered & unlabeled row (Col 0 empty, 0 section headers), but Column 1 exhibits multiple lesson content features:
  //    e.g. implicit LI ("To ...") + implicit SC ("I can ..."), or LI/SC + Task ("Complete Ex 3B..."),
  //    or Task instruction + embedded worksheet hyperlink / teacher notes, or explicit test-sitting instruction.
  const hasStrongImplicitLessonEvidence =
    features.implicitSignalCount >= 2 ||
    features.hasAssessmentInstruction ||
    (features.hasImplicitLi && features.hasTeacherNotes) ||
    (features.hasImplicitSc && features.hasTeacherNotes) ||
    (features.hasTaskPattern && (features.hasEmbeddedLinks || features.hasTeacherNotes));

  if (hasStrongImplicitLessonEvidence) {
    return {
      kind: 'LESSON',
      col0Cell,
      col1Cell,
      col2Cell,
      col0Text,
      col1Text,
      col2Text,
      detectedViaImplicitFeatures: true
    };
  }

  // 8. Multi-line or lengthy non-lesson text (>= 80 chars or > 2 lines) with 0 markers and insufficient lesson signals -> Optional/Note bank
  if (col1Text.length >= 80 || nonEmptyCol1Lines.length > 2) {
    return {
      kind: 'OPTIONAL_BANK',
      reason: `Multi-line non-lesson block without lesson markers (${nonEmptyCol1Lines.length} lines)`,
      col0Text,
      col1Text,
      col2Text
    };
  }

  // 9. Unit Divider Row:
  // Column 0 is empty (or non-lesson-number label like "Unit 2" / "Term 2"),
  // Column 1 is short (< 80 chars, <= 2 lines), 0 lesson field markers, 0 strong implicit lesson signals, not optional bank
  if (markerCount === 0 && !isLessonIndexCol0(col0Text)) {
    const unitTitle = nonEmptyCol1Lines.join(' — ').replace(/\s+/g, ' ').trim();
    const hasVisualSignal = Boolean(
      col1Cell?.isAllBold ||
      col1Cell?.hasBold ||
      col1Cell?.hasShading ||
      col0Cell?.hasShading ||
      (col1Cell?.maxFontSizeHalfPt && col1Cell.maxFontSizeHalfPt >= 22)
    );
    return {
      kind: 'UNIT_DIVIDER',
      unitName: unitTitle,
      hasVisualSignal,
      unitTeacherNotes: cleanTeacherNotesText(col2Cell, false),
      col0Text,
      col1Text,
      col2Text
    };
  }

  return { kind: 'IGNORE', reason: `Unclassified non-lesson row: "${col1Text.slice(0, 50)}"` };
}

/**
 * Processes an ordered array of extracted .docx document structures (e.g. [sem1Doc, sem2Doc])
 * and returns parsed units, lessons, optional rows, and parse diagnostics.
 */
export function parseCurriculumDocuments(extractedDocs = [], options = {}) {
  const {
    includeTeacherNotes = false,
    titleStyle = 'full',
    preserveMarkdownLinks = false,
    stripBoilerplate = true,
    boilerplatePattern = 'Complete notes in your notebook',
    skipSubheadings = true,
    tidyClasswork = true,
    defaultUnitName = 'General Curriculum'
  } = options;

  const unitsOrder = [];
  const unitMetaMap = new Map(); // unitName -> { name, included: true, isOptionalUnit: boolean, teacherNotes: string[] }
  const lessons = [];
  const optionalBankRows = [];
  const ignoredRows = [];
  const warnings = [];

  let currentUnitName = defaultUnitName;
  let inferredYear = null;
  let inferredClassName = null;

  const ensureUnitRegistered = (uName) => {
    const clean = (uName || defaultUnitName).trim() || defaultUnitName;
    if (!unitMetaMap.has(clean)) {
      const isOptionalUnit = /\b(?:optional|end\s+of\s+year|extension|practice\s+tests?|exam\s+revision\s+extras?)\b/i.test(clean);
      unitMetaMap.set(clean, {
        name: clean,
        included: !isOptionalUnit,
        isOptionalUnit,
        teacherNotes: []
      });
      unitsOrder.push(clean);
    }
    return clean;
  };

  extractedDocs.forEach((doc, docIdx) => {
    if (!doc) return;
    if (!inferredYear && doc.inferredYear) inferredYear = doc.inferredYear;
    if (!inferredClassName && doc.inferredClassName) inferredClassName = doc.inferredClassName;

    const tables = Array.isArray(doc.tables) ? doc.tables : [];
    tables.forEach((tbl) => {
      const rows = Array.isArray(tbl.rows) ? tbl.rows : [];
      rows.forEach((row) => {
        const classification = classifyCurriculumRow(row);

        if (classification.kind === 'IGNORE') {
          ignoredRows.push({
            fileName: doc.fileName || `Document ${docIdx + 1}`,
            tableIndex: tbl.tableIndex,
            rowIndex: row.rowIndex,
            reason: classification.reason
          });
          return;
        }

        if (classification.kind === 'UNIT_DIVIDER') {
          currentUnitName = ensureUnitRegistered(classification.unitName);
          if (classification.unitTeacherNotes) {
            unitMetaMap.get(currentUnitName).teacherNotes.push(classification.unitTeacherNotes);
          }
          return;
        }

        if (classification.kind === 'OPTIONAL_BANK') {
          optionalBankRows.push({
            id: `optbank_${docIdx}_${tbl.tableIndex}_${row.rowIndex}`,
            fileName: doc.fileName || `Document ${docIdx + 1}`,
            unit: currentUnitName,
            text: classification.col1Text,
            reason: classification.reason
          });
          return;
        }

        if (classification.kind === 'LESSON') {
          const activeUnit = ensureUnitRegistered(currentUnitName);
          const parsed = parseMiddleColumnLessonCell(classification.col1Cell || classification.col1Text, {
            titleStyle,
            preserveMarkdownLinks,
            stripBoilerplate,
            boilerplatePattern,
            skipSubheadings,
            tidyClasswork,
            col0Text: classification.col0Text
          });

          const teacherNotes = cleanTeacherNotesText(classification.col2Cell || classification.col2Text, preserveMarkdownLinks);
          const content = includeTeacherNotes && teacherNotes ? teacherNotes : '';

          const isUnnumberedCol0 = !classification.col0Text || !/\d/.test(classification.col0Text);
          const isExplicitOptionalLesson = /\boptional\b/i.test(classification.col0Text) || /^optional\b/i.test(parsed.rawTitle);
          const unitObj = unitMetaMap.get(activeUnit);

          const lessonWarnings = [...parsed.warnings];
          if (classification.isBareStubLesson) {
            // Bare stub assessment/revision rows naturally omit LI/SC; clear noisy LI/SC warnings if it's a test/revision stub
            if (parsed.isTestMilestone || parsed.isRevision) {
              lessonWarnings.length = 0;
            } else {
              lessonWarnings.push('Row had no explicit section headers (parsed as stub lesson)');
            }
          }
          if (classification.lowConfidenceSingleMarker) {
            lessonWarnings.push('Low-confidence row: only 1 lesson section marker detected');
          }

          const importId = `docx_L${lessons.length + 1}`;
          const lessonRecord = {
            importId,
            sourceFile: doc.fileName || `Document ${docIdx + 1}`,
            col0Label: classification.col0Text,
            isUnnumberedCol0,
            isOptional: Boolean(isExplicitOptionalLesson || unitObj?.isOptionalUnit),
            included: !(isExplicitOptionalLesson || unitObj?.isOptionalUnit),
            unit: activeUnit,
            rawTitle: parsed.rawTitle,
            title: parsed.title,
            bannerPrefix: parsed.bannerPrefix,
            learningIntentions: parsed.learningIntentions,
            successCriteria: parsed.successCriteria,
            classwork: parsed.classwork,
            teacherNotes,
            content,
            isFloat: false,
            isRevision: parsed.isRevision,
            isTestMilestone: parsed.isTestMilestone,
            exerciseCodeInfo: parsed.exerciseCodeInfo,
            warnings: lessonWarnings
          };

          if (lessonWarnings.length > 0) {
            warnings.push({
              importId,
              unit: activeUnit,
              title: lessonRecord.title,
              messages: lessonWarnings
            });
          }

          lessons.push(lessonRecord);
        }
      });
    });
  });

  const units = unitsOrder.map(uName => {
    const meta = unitMetaMap.get(uName);
    const unitLessons = lessons.filter(l => l.unit === uName);
    return {
      name: uName,
      included: meta.included,
      isOptionalUnit: meta.isOptionalUnit,
      teacherNotes: meta.teacherNotes,
      lessonCount: unitLessons.length
    };
  });

  const diagnostics = {
    documentCount: extractedDocs.length,
    unitCount: units.length,
    totalLessons: lessons.length,
    includedLessons: lessons.filter(l => l.included).length,
    revisionCount: lessons.filter(l => l.isRevision).length,
    testCount: lessons.filter(l => l.isTestMilestone).length,
    optionalLessonCount: lessons.filter(l => l.isOptional).length,
    optionalBankRowCount: optionalBankRows.length,
    ignoredRowCount: ignoredRows.length,
    warningCount: warnings.length,
    warnings
  };

  return {
    inferredYear,
    inferredClassName,
    units,
    lessons,
    optionalBankRows,
    ignoredRows,
    diagnostics
  };
}

/**
 * Re-applies non-destructive display options (titleStyle, includeTeacherNotes) onto already-parsed lessons
 * without wiping user inline edits when not requested.
 */
export function applyDisplayOptionsToParsedLessons(parsedResult, { titleStyle = 'full', includeTeacherNotes = false } = {}) {
  if (!parsedResult || !Array.isArray(parsedResult.lessons)) return parsedResult;
  parsedResult.lessons.forEach(lesson => {
    if (!lesson._userEditedTitle) {
      lesson.title = formatLessonTitle(lesson.rawTitle, titleStyle);
    }
    if (!lesson._userEditedContent) {
      lesson.content = (includeTeacherNotes && lesson.teacherNotes) ? lesson.teacherNotes : '';
    }
  });
  return parsedResult;
}

/**
 * Converts the active/included parsed lessons into a strict `timetabler_curriculum_v1` JSON object.
 */
export function buildCurriculumV1Payload(parsedLessons = [], metadata = {}) {
  const {
    academicYear = 2026,
    classInfo = { name: 'Imported Class', subject: 'General', color: '#3b82f6', details: '' },
    onlyIncluded = true
  } = metadata;

  const activeLessons = (Array.isArray(parsedLessons) ? parsedLessons : [])
    .filter(l => !onlyIncluded || l.included !== false);

  const units = [...new Set(activeLessons.map(l => (l.unit || 'General Curriculum').trim()))];

  const cleanLessons = activeLessons.map(l => {
    const cleanCw = Array.isArray(l.classwork)
      ? l.classwork
          .map(cw => {
            if (typeof cw === 'string') {
              const w = cw.trim();
              return w ? { type: 'Task', work: w, link: '' } : null;
            }
            if (!cw || typeof cw !== 'object') return null;
            const w = (cw.work || '').trim();
            const link = (cw.link || '').trim();
            if (!w && !link) return null;
            return {
              type: (cw.type || 'Task').trim(),
              work: w,
              link
            };
          })
          .filter(Boolean)
      : [];

    const out = {
      title: (l.title || l.rawTitle || 'Untitled Lesson').trim(),
      unit: (l.unit || 'General Curriculum').trim(),
      content: l.content || '',
      learningIntentions: Array.isArray(l.learningIntentions)
        ? l.learningIntentions.map(s => String(s || '').trim()).filter(Boolean)
        : [],
      successCriteria: Array.isArray(l.successCriteria)
        ? l.successCriteria.map(s => String(s || '').trim()).filter(Boolean)
        : [],
      classwork: cleanCw,
      isFloat: Boolean(l.isFloat),
      isRevision: Boolean(l.isRevision),
      isTestMilestone: Boolean(l.isTestMilestone),
      isPinned: Boolean(l.isPinned)
    };

    if (out.isPinned) {
      if (l.pinnedSlotKey) out.pinnedSlotKey = l.pinnedSlotKey;
      if (l.pinnedDate) out.pinnedDate = l.pinnedDate;
      if (l.pinnedPeriodId) out.pinnedPeriodId = l.pinnedPeriodId;
    }
    if (out.isTestMilestone) {
      if (l.testSlotKey) out.testSlotKey = l.testSlotKey;
      if (l.testDate) out.testDate = l.testDate;
      if (l.testPeriodId) out.testPeriodId = l.testPeriodId;
    }

    return out;
  });

  return {
    format: 'timetabler_curriculum_v1',
    exportedAt: new Date().toISOString(),
    academicYear: Number(academicYear) || 2026,
    classInfo: {
      name: classInfo?.name || 'Imported Class',
      subject: classInfo?.subject || classInfo?.name || 'General',
      color: classInfo?.color || '#3b82f6',
      details: classInfo?.details || ''
    },
    units,
    lessonCount: cleanLessons.length,
    lessons: cleanLessons
  };
}
