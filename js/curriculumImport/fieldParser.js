/* ==========================================================================
   Resilient Middle-Column Field Parser, Exercise Code Extractor,
   Classwork Auto-Classifier & Lesson Flag Heuristics
   ========================================================================== */

const HEADER_WITH_COLON_RE = /(Learning\s+(?:Intentions?|Goals?|Objectives?)\s*:{1,2}|(?<![A-Za-z])L\.?I\.?\s*:{1,2}|Success\s+Criteria\s*:{1,2}|Success\s+Criterion\s*:{1,2}|(?<![A-Za-z])S\.?C\.?\s*:{1,2}|Lesson\s+(?:Plans?|Activities|Outline)\s*:{1,2})/gi;
const HEADER_NO_COLON_START_RE = /^\s*(?:[•\-*]\s*)?(Learning\s+(?:Intentions?|Goals?|Objectives?)|Success\s+Criteria|Success\s+Criterion|Lesson\s+(?:Plans?|Activities|Outline))(?:\s*$|\s+(?=(?:To|I\s+can|Can|We|Students|Complete|Read|Watch|Review|Part)\b))/i;
const HEADER_NO_COLON_GLUED_END_RE = /(?<=[0-9A-Za-z)\].!?])(Learning\s+(?:Intentions?|Goals?|Objectives?)|Success\s+Criteria|Success\s+Criterion|Lesson\s+(?:Plans?|Activities|Outline))\s*$/i;
const ALT_TASK_HEADER_START_RE = /^\s*(?:[•\-*]\s*)?(?:Classwork(?:\s*(?:&|and)\s*Homework)?|Set\s+Work|Lesson\s+Tasks?)\s*:{1,2}\s*(.*)$/i;

const TOPIC_PREFIX_RE = /^\s*Topic(?:\s*:\s*|\s*$|\s+(?!\d+\b\s*(?:Test|Exam|Revision|Assessment|Quiz)\b))/i;

const IMPLICIT_LI_LINE_RE = /^\s*(?:[•\-*–—▪◦]\s*)?(?:To\s+(?:be\s+able\s+to\s+)?[a-z]{3,}\b|We\s+are\s+learning\s+to\b|Students\s+will\s+(?:learn|understand|investigate|explore|apply|develop|be\s+able\s+to)\b)/i;
const IMPLICIT_SC_LINE_RE = /^\s*(?:[•\-*–—▪◦]\s*)?(?:I\s+can\b|Students\s+can\b|We\s+can\b)/i;
const IMPLICIT_TASK_LINE_RE = /^\s*(?:[•\-*–—▪◦]\s*)?(?:(?:Complete|Finish|Attempt|Watch|Submit|Work\s+through|Do)\s+.+|\b(?:Ex(?:ercise)?\.?\s*\d{1,2}[A-Z]{0,3}\b.*(?:Q|\d|Review|all|LHS|RHS))|(?:Chapter\s+\d+\s+Review\b.*)|(?:Worksheet\s*#?\d+\b.*))/i;

const BARE_SUBHEADING_RE = /^\s*(?:set\s+questions|questions|tasks?|activities|classwork|homework|part\s+[a-z0-9]+|section\s+[a-z0-9]+|extension)\s*:?\s*$/i;

const FALSE_POSITIVE_TEST_RE = /\b(?:pre[-\s]?test|practice\s+(?:test|exam|assessment|sac)|prac\s+test|mock\s+(?:test|exam|assessment)|diagnostic|sample\s+test|quiz\s+prep|test\s+prep|test\s+revision)\b/i;
const POSITIVE_TEST_WORD_RE = /\b(?:test|exam|assessment|sac)\b/i;

function classifyHeaderToken(rawHeader) {
  const lower = String(rawHeader || '').trim().toLowerCase();
  if (lower.startsWith('learning') || /^l\.?i\.?\s*:/.test(lower)) return 'learningIntentions';
  if (lower.startsWith('success') || /^s\.?c\.?\s*:/.test(lower)) return 'successCriteria';
  if (lower.startsWith('lesson') || lower.startsWith('classwork') || lower.startsWith('set work')) return 'lessonPlan';
  return null;
}

/**
 * Counts how many distinct lesson field markers appear in a middle-column text string.
 * Used by tableClassifier to reliably distinguish Lesson rows from Unit Dividers & Optional Banks.
 */
export function countLessonFieldMarkers(text) {
  if (!text || typeof text !== 'string') return 0;
  let count = 0;
  if (/(?:^|\n)\s*Topic\b\s*:?/i.test(text)) count++;
  if (/Learning\s+(?:Intentions?|Goals?|Objectives?)\b|(?:^|\n)\s*L\.?I\.?\s*:/i.test(text)) count++;
  if (/Success\s+(?:Criteria|Criterion)\b|(?:^|\n)\s*S\.?C\.?\s*:/i.test(text)) count++;
  if (/Lesson\s+(?:Plans?|Activities|Outline)\b|(?:^|\n)\s*(?:Classwork(?:\s*(?:&|and)\s*Homework)?|Set\s+Work|Lesson\s+Tasks?)\s*:/i.test(text)) count++;
  return count;
}

/**
 * Recognizes Column 0 lesson index labels such as:
 * "0", "1", "14 Worksheet", "6\nWorksheet", "5-6", "5 & 6", "5/6", "L4", "Lesson 4", "Wk 2 L1", "3 (Double)", "10 Test"
 * while rejecting bare term/unit/week headers like "Term 1", "Semester 2", "Unit 3", "Week 1".
 */
export function isLessonIndexCol0(col0Text = '') {
  const clean = String(col0Text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return false;
  if (/^(?:term|semester|unit|topic|module)\s*\d*\s*$/i.test(clean)) return false;
  if (/^week\s*\d+(?:\s*[-–]\s*\d+)?\s*$/i.test(clean)) return false;

  // Direct numeric lesson index with optional range & qualifier (e.g. "1", "14 Worksheet", "5-6", "5 & 6", "3 (Prac)")
  if (/^\d+(?:\s*(?:[-–/&]|and|to)\s*\d+)?(?:\s*\(?[a-zA-Z][a-zA-Z\s/#0-9-]{0,24}\)?)?$/i.test(clean)) {
    return true;
  }
  // Prefixed lesson index (e.g. "L4", "Lesson 4", "Lesson 4-5", "Wk 3 L2", "Week 2 Lesson 3")
  if (/(?:^|\b)(?:lesson|l)\s*#?\d+\b/i.test(clean)) {
    return true;
  }
  return false;
}

/**
 * Analyzes multiple explicit and implicit lesson features on a row so untitled or
 * minimally-labeled lessons are reliably detected without misclassifying unit dividers.
 */
export function analyzeRowLessonFeatures(col1CellOrText, col0Text = '', col2Text = '') {
  const isObj = col1CellOrText && typeof col1CellOrText === 'object';
  const col1Text = (isObj ? (col1CellOrText.plainText || '') : String(col1CellOrText || '')).trim();
  const links = isObj && Array.isArray(col1CellOrText.links) ? col1CellOrText.links : [];
  const lines = col1Text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

  const markerCount = countLessonFieldMarkers(col1Text);
  const hasLessonCol0 = isLessonIndexCol0(col0Text);
  const hasImplicitLi = lines.some(line => IMPLICIT_LI_LINE_RE.test(line));
  const hasImplicitSc = lines.some(line => IMPLICIT_SC_LINE_RE.test(line));
  const hasTaskPattern = lines.some(line => IMPLICIT_TASK_LINE_RE.test(line)) ||
    /\b(?:Ex(?:ercise)?\.?\s*\d{1,2}[A-Z]{1,3}\b|complete\s+(?:and\s+correct\s+)?(?:this|the)\s+(?:worksheet|handout|quiz|test|exam|assessment|task))\b/i.test(col1Text);
  const hasEmbeddedLinks = links.length > 0;
  const hasAssessmentInstruction = /^(?:[•\-*–]\s*)?(?:complete|sit|undertake|finish)\s+(?:the\s+)?(?:unit\s+|topic\s+|practice\s+)?(?:test|exam|assessment|sac)\b/i.test(col1Text);
  const hasTeacherNotes = Boolean(
    col2Text &&
    col2Text.trim().length > 0 &&
    !/^teacher\s+notes?\b(?:\s*\([^)]*\))?\s*:?\s*$/i.test(col2Text.trim()) &&
    !isBlankTemplateText(col2Text)
  );

  let implicitSignalCount = 0;
  if (hasImplicitLi) implicitSignalCount++;
  if (hasImplicitSc) implicitSignalCount++;
  if (hasTaskPattern) implicitSignalCount++;
  if (hasEmbeddedLinks) implicitSignalCount++;
  if (hasAssessmentInstruction) implicitSignalCount++;

  return {
    markerCount,
    hasLessonCol0,
    hasImplicitLi,
    hasImplicitSc,
    hasTaskPattern,
    hasEmbeddedLinks,
    hasAssessmentInstruction,
    hasTeacherNotes,
    implicitSignalCount,
    lineCount: lines.length
  };
}

/**
 * Checks whether a cell only contains empty template labels (e.g. "Topic:\nLearning Intentions:\nSuccess Criteria:\nLesson Plan:")
 */
export function isBlankTemplateText(text) {
  if (!text || !text.trim()) return true;
  const stripped = text
    .replace(/\bTopic\s*:?/gi, '')
    .replace(/Learning\s+(?:Intentions?|Goals?|Objectives?)\s*:{0,2}/gi, '')
    .replace(/(?:^|\n)\s*L\.?I\.?\s*:{0,2}/gi, '')
    .replace(/Success\s+(?:Criteria|Criterion)\s*:{0,2}/gi, '')
    .replace(/(?:^|\n)\s*S\.?C\.?\s*:{0,2}/gi, '')
    .replace(/Lesson\s+(?:Plans?|Activities|Outline)\s*:{0,2}/gi, '')
    .replace(/(?:^|\n)\s*(?:Classwork(?:\s*(?:&|and)\s*Homework)?|Set\s+Work|Lesson\s+Tasks?)\s*:{0,2}/gi, '')
    .replace(/[\s•\-*:]+/g, '');
  return stripped.length === 0;
}

/**
 * Splits a single logical line { plainText, markdownText, links } into 1 or more section chunks
 * handling glued headers like "Topic: Venn Diagrams - 13DLearning Intentions:To draw..."
 */
function splitLineIntoSectionChunks(lineObj) {
  const plain = lineObj.plainText || '';
  const md = lineObj.markdownText || plain;
  const links = Array.isArray(lineObj.links) ? lineObj.links : [];

  if (!plain.trim()) return [];

  // 1. Check for any header(s) WITH colons anywhere on the line (including glued mid-line)
  const matches = [];
  HEADER_WITH_COLON_RE.lastIndex = 0;
  let m;
  while ((m = HEADER_WITH_COLON_RE.exec(plain)) !== null) {
    matches.push({
      index: m.index,
      length: m[0].length,
      raw: m[0],
      section: classifyHeaderToken(m[0])
    });
  }

  if (matches.length > 0) {
    const chunks = [];
    if (matches[0].index > 0) {
      const beforeText = plain.slice(0, matches[0].index).trim();
      if (beforeText) {
        chunks.push({
          sectionChange: null,
          plainText: beforeText,
          markdownText: beforeText,
          links: filterLinksForSubstring(beforeText, links)
        });
      }
    }

    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const nextIdx = (i + 1 < matches.length) ? matches[i + 1].index : plain.length;
      const bodyPlain = plain.slice(cur.index + cur.length, nextIdx).trim();

      // Reconstruct markdown for bodyPlain if links exist on this line
      const subLinks = filterLinksForSubstring(bodyPlain, links);
      const bodyMd = (matches.length === 1 && matches[0].index === 0)
        ? md.replace(HEADER_WITH_COLON_RE, '').trim()
        : applyLinksAsMarkdown(bodyPlain, subLinks);

      chunks.push({
        sectionChange: cur.section,
        plainText: bodyPlain,
        markdownText: bodyMd,
        links: subLinks
      });
    }
    return chunks;
  }

  // 1b. Check alternate task header at start of line (e.g. "Classwork:", "Set Work:", "Lesson Tasks:")
  const altTaskMatch = plain.match(ALT_TASK_HEADER_START_RE);
  if (altTaskMatch) {
    const remainderPlain = (altTaskMatch[1] || '').trim();
    const subLinks = filterLinksForSubstring(remainderPlain, links);
    return [{
      sectionChange: 'lessonPlan',
      plainText: remainderPlain,
      markdownText: applyLinksAsMarkdown(remainderPlain, subLinks),
      links: subLinks
    }];
  }

  // 2. Check for header WITHOUT colon at start of line
  const startMatch = plain.match(HEADER_NO_COLON_START_RE);
  if (startMatch) {
    const section = classifyHeaderToken(startMatch[1]);
    const remainderPlain = plain.slice(startMatch[0].length).trim();
    const subLinks = filterLinksForSubstring(remainderPlain, links);
    const remainderMd = applyLinksAsMarkdown(remainderPlain, subLinks);
    return [{
      sectionChange: section,
      plainText: remainderPlain,
      markdownText: remainderMd,
      links: subLinks
    }];
  }

  // 3. Check for header WITHOUT colon glued to the end of a line
  const gluedEndMatch = plain.match(HEADER_NO_COLON_GLUED_END_RE);
  if (gluedEndMatch && gluedEndMatch.index > 0) {
    const beforePlain = plain.slice(0, gluedEndMatch.index).trim();
    const section = classifyHeaderToken(gluedEndMatch[1]);
    const out = [];
    if (beforePlain) {
      const subLinks = filterLinksForSubstring(beforePlain, links);
      out.push({
        sectionChange: null,
        plainText: beforePlain,
        markdownText: applyLinksAsMarkdown(beforePlain, subLinks),
        links: subLinks
      });
    }
    out.push({
      sectionChange: section,
      plainText: '',
      markdownText: '',
      links: []
    });
    return out;
  }

  return [{
    sectionChange: null,
    plainText: plain.trim(),
    markdownText: md.trim(),
    links
  }];
}

function filterLinksForSubstring(subText, links) {
  if (!subText || !Array.isArray(links) || links.length === 0) return [];
  return links.filter(l => l && l.text && subText.includes(l.text));
}

function applyLinksAsMarkdown(plainStr, links) {
  if (!plainStr || !Array.isArray(links) || links.length === 0) return plainStr;
  let result = plainStr;
  links.forEach(l => {
    if (l.text && l.url && result.includes(l.text) && !result.includes(`[${l.text}](`)) {
      result = result.replace(l.text, `[${l.text}](${l.url})`);
    }
  });
  return result;
}

/**
 * Strips leading bullet glyphs or numbering from a Learning Intention or Success Criteria sentence,
 * and splits concatenated sentences missing spaces (e.g. "I can convert fractions.I can find a percentage.").
 */
export function splitAndCleanLiScSentences(rawLines = []) {
  const results = [];
  const sentenceSplitRe = /(?<=[.!?])\s*(?=(?:I\s+can\b|Can\b|To\b\s+[A-Za-z]|We\s+(?:are|will|can)\b|Students\s+(?:will|can)\b))/gi;

  for (const raw of rawLines) {
    const str = (typeof raw === 'string' ? raw : raw?.plainText || '').trim();
    if (!str) continue;

    const pieces = str.split(sentenceSplitRe);
    for (const piece of pieces) {
      const cleaned = piece
        .replace(/^\s*(?:[•\-*–—▪◦]|\d+[.)]|[a-zA-Z][.)])\s*/, '')
        .trim();
      if (cleaned) {
        results.push(cleaned);
      }
    }
  }
  return results;
}

/**
 * Extracts textbook exercise codes from a lesson title or task line.
 * Examples:
 *  - "Order of Operations - 1C" -> { codes: ['1C'], compact: '1C', part: null }
 *  - "Adding & Subtracting - 1A & 1B" -> { codes: ['1A', '1B'], compact: '1AB', shorthandCross: '1AB', part: null }
 *  - "Mixed Equations - 4A/8H" -> { codes: ['4A', '8H'], compact: '4A/8H', shorthandCross: '4AH', part: null }
 *  - "Simultaneous Review - 14A & 4E" -> { codes: ['14A', '4E'], compact: '14A/4E', shorthandCross: '14AE', part: null }
 *  - " Trig Applications - 11D (1/2)" -> { codes: ['11D'], compact: '11D', part: 1, totalParts: 2 }
 */
export function extractExerciseCodeInfo(titleStr = '') {
  const text = String(titleStr || '').trim();
  if (!text) return { codes: [], compact: '', shorthandCross: '', part: null, totalParts: null };

  // Detect part indicators: "(1/2)", "(2/3)", "Part 1", "Pt 2", "#1"
  let part = null;
  let totalParts = null;
  const fracMatch = text.match(/\((\d+)\s*\/\s*(\d+)\)/);
  if (fracMatch) {
    part = parseInt(fracMatch[1], 10);
    totalParts = parseInt(fracMatch[2], 10);
  } else {
    const partWordMatch = text.match(/\b(?:part|pt)\s*(\d+)\b/i);
    if (partWordMatch) {
      part = parseInt(partWordMatch[1], 10);
    }
  }

  // Strip fraction parentheticals so "(1/2)" doesn't interfere, and look for codes
  const withoutParens = text.replace(/\(\d+\s*\/\s*\d+\)/g, ' ');

  const codes = [];
  // Match multi-letter compact codes like "1AB", "14AE", "3BCD" OR single codes like "1A", "13D"
  // Avoid matching "3D" in "3D Shapes" / "2D" in "2D Shapes"!
  const codeTokenRe = /\b(\d{1,2})([A-HJ-Z]{1,4})\b/g;
  let m;
  while ((m = codeTokenRe.exec(withoutParens)) !== null) {
    const fullMatch = m[0];
    const num = m[1];
    const letters = m[2];
    const afterText = withoutParens.slice(m.index + fullMatch.length);

    // Exclude "2D" / "3D" geometric dimension phrases (e.g. "2D Shapes", "3D Solids", "2D and 3D")
    if ((fullMatch === '2D' || fullMatch === '3D') && /^\s*(?:and\s+[23]D\b|shapes?\b|objects?\b|solids?\b|figures?\b|geometry\b|nets?\b|views?\b|representations?\b)/i.test(afterText)) {
      continue;
    }

    if (letters.length === 1) {
      const code = `${num}${letters}`;
      if (!codes.includes(code)) codes.push(code);
    } else {
      // Expand compact "1AB" -> ['1A', '1B'], while also recording raw compact token
      for (const ch of letters) {
        const expanded = `${num}${ch}`;
        if (!codes.includes(expanded)) codes.push(expanded);
      }
    }
  }

  if (codes.length === 0) {
    return { codes: [], compact: '', shorthandCross: '', part, totalParts };
  }

  // Build compact display string:
  // If all codes share the same chapter number (e.g. ['1A', '1B']) -> "1AB"
  // Otherwise join with "/" (e.g. ['4A', '8H'] -> "4A/8H")
  const parsedCodes = codes.map(c => {
    const cm = c.match(/^(\d+)([A-Z]+)$/);
    return { raw: c, num: cm[1], letter: cm[2] };
  });

  const allSameChapter = parsedCodes.every(c => c.num === parsedCodes[0].num);
  const compact = allSameChapter
    ? `${parsedCodes[0].num}${parsedCodes.map(c => c.letter).join('')}`
    : parsedCodes.map(c => c.raw).join('/');

  // Shorthand cross-chapter form (e.g. "14A & 4E" -> "14AE") used by teachers for cross-chapter combinations
  const shorthandCross = `${parsedCodes[0].num}${parsedCodes.map(c => c.letter).join('')}`;

  return {
    codes,
    compact,
    shorthandCross,
    part,
    totalParts
  };
}

/**
 * Determines isRevision and isTestMilestone avoiding curriculum-concept & practice-test false positives.
 */
export function detectLessonFlags(title = '', classworkItems = [], col0Text = '') {
  const cleanTitle = String(title || '').trim();
  const isRevision = /\brevision\b/i.test(cleanTitle);

  const codeInfo = extractExerciseCodeInfo(cleanTitle);
  const hasExerciseCode = codeInfo.codes.length > 0;
  const isFalsePositiveTest = FALSE_POSITIVE_TEST_RE.test(cleanTitle);

  let isTestMilestone = false;
  if (!isFalsePositiveTest && !hasExerciseCode && !isRevision) {
    if (POSITIVE_TEST_WORD_RE.test(cleanTitle)) {
      isTestMilestone = true;
    } else {
      // Check if Lesson Plan primarily instructs completing the test/exam
      const cwJoined = (Array.isArray(classworkItems) ? classworkItems : [])
        .map(c => (typeof c === 'string' ? c : c?.work || ''))
        .join(' ')
        .trim();
      if (cwJoined && /^(?:complete|sit|undertake|finish)\s+(?:the\s+)?(?:unit\s+|topic\s+)?(?:test|exam|assessment|sac)\b/i.test(cwJoined) && !FALSE_POSITIVE_TEST_RE.test(cwJoined)) {
        isTestMilestone = true;
      }
    }
  }

  const isWorksheetCol0 = /\bworksheet\b/i.test(String(col0Text || ''));

  return {
    isRevision,
    isTestMilestone,
    hasExerciseCode,
    exerciseCodeInfo: codeInfo,
    isWorksheetCol0
  };
}

/**
 * Classifies and formats extracted Lesson Plan lines into `{ type, work, link }` classwork objects.
 */
export function buildClassworkEntries(lessonPlanLines = [], options = {}) {
  const {
    stripBoilerplate = true,
    boilerplatePattern = 'Complete notes in your notebook',
    skipSubheadings = true,
    tidyClasswork = true,
    preserveMarkdownLinks = false,
    col0Text = '',
    titleHint = ''
  } = options;

  let boilerplateRe = null;
  if (stripBoilerplate && boilerplatePattern && String(boilerplatePattern).trim()) {
    const pat = String(boilerplatePattern).trim();
    try {
      boilerplateRe = new RegExp(pat, 'i');
    } catch (e) {
      const escaped = pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      boilerplateRe = new RegExp(escaped, 'i');
    }
  }

  const entries = [];
  const col0HasWorksheet = /\bworksheet\b/i.test(String(col0Text || ''));

  for (const rawLine of lessonPlanLines) {
    const lineObj = typeof rawLine === 'string'
      ? { plainText: rawLine, markdownText: rawLine, links: [] }
      : rawLine;

    const plain = (lineObj.plainText || '')
      .replace(/^\s*(?:[•\-*–—▪◦])\s*/, '')
      .trim();
    if (!plain) continue;

    const links = Array.isArray(lineObj.links) ? lineObj.links.filter(l => l && l.url) : [];
    const primaryLink = links.length > 0 ? links[0].url : '';

    // 1. Boilerplate filtering (unless line carries a unique hyperlink the teacher embedded)
    if (boilerplateRe && boilerplateRe.test(plain) && links.length === 0) {
      continue;
    }

    // 2. Bare structural subheadings (e.g. "Set Questions:", "Part A")
    if (skipSubheadings && links.length === 0 && BARE_SUBHEADING_RE.test(plain)) {
      continue;
    }

    // 3. Determine task category (`type`)
    const type = classifyClassworkType(plain, links, col0HasWorksheet, titleHint);

    // 4. Determine `work` text (respecting tidyClasswork and preserveMarkdownLinks / multi-link fallback)
    let workText = plain;
    const useMarkdownInWork = (preserveMarkdownLinks && links.length > 0) || links.length > 1;

    if (useMarkdownInWork) {
      workText = (lineObj.markdownText || applyLinksAsMarkdown(plain, links))
        .replace(/^\s*(?:[•\-*–—▪◦])\s*/, '')
        .trim();
    } else if (tidyClasswork && type === 'Textbook') {
      workText = tidyTextbookWorkText(plain);
    } else if (tidyClasswork && type === 'Worksheets') {
      workText = tidyWorksheetWorkText(plain);
    }

    entries.push({
      type,
      work: workText,
      link: primaryLink
    });
  }

  return entries;
}

function classifyClassworkType(plainText, links = [], col0HasWorksheet = false, titleHint = '') {
  const lower = plainText.toLowerCase();

  if (/\b(?:worksheet|sheet|ws)\b/i.test(plainText)) return 'Worksheets';
  if (/\b(?:handout|booklet|printout)\b/i.test(plainText)) return 'Handout';
  if (/\b(?:quiz|kahoot|blooket|quizizz|desmos|edrolo|education\s+perfect|ep\s+task|stymie|mathspace)\b/i.test(plainText)) return 'Practice Quiz';
  if (/\b(?:notes?|summary|glossary|cue\s+cards|bound\s+reference)\b/i.test(plainText) && !/\b(?:ex(?:ercise)?|chapter|questions?|q\d)\b/i.test(plainText)) {
    return 'Notes';
  }
  if (
    /\b(?:ex(?:ercise)?\s*\d+[a-z]?|chapter\s*\d+|ch\s*\d+|\d{1,2}[A-HJ-Z]\b.*(?:\bq\d|\bquestions?|\ball\b|\bevery\b|\blhs\b|\brhs\b)|review\s+questions?|textbook)\b/i.test(plainText) ||
    /^(?:complete\s+)?q(?:uestions?)?\s*\d+/i.test(plainText)
  ) {
    return 'Textbook';
  }
  if (col0HasWorksheet && /\b(?:complete|finish|correct|answers?)\b/i.test(lower)) {
    return 'Worksheets';
  }
  if (links.length > 0 && /\b(?:video|watch|clip|online|website|geogebra|applet)\b/i.test(lower)) {
    return 'Online Resource';
  }

  // If title has an exercise code and line is pure question numbers (e.g. "1, 2, 4-8 (LHS)")
  if (/^\d+(?:\s*[-–,]\s*\d+|\s*\([a-z0-9\s,]+\))+$/i.test(plainText) && extractExerciseCodeInfo(titleHint).codes.length > 0) {
    return 'Textbook';
  }

  return 'Task';
}

function tidyTextbookWorkText(plainText) {
  let s = plainText.trim();
  // e.g. "Complete Exercise 1C Questions 1-6" or "Complete Ex 1C Q1-6" -> "1C: Q1-6"
  const exMatch = s.match(/^(?:complete\s+|finish\s+|do\s+|attempt\s+)?(?:textbook\s+)?(?:ex(?:ercise)?\.?\s*)(\d{1,2}[A-Za-z]{1,3})\s*[:\-–]?\s*(.+)$/i);
  if (exMatch) {
    const code = exMatch[1].toUpperCase();
    const rest = exMatch[2].trim();
    if (/^(?:review|challenge|checklist)\b/i.test(rest)) {
      return `Ex ${code} ${rest}`;
    }
    return `${code}: ${rest}`;
  }
  // e.g. "Complete Ex 8 Review" -> "Ex 8 Review"
  const chapRevMatch = s.match(/^(?:complete\s+|finish\s+|do\s+)(ex(?:ercise)?\s*\d+\s+review.*|chapter\s*\d+\s+review.*)$/i);
  if (chapRevMatch) {
    return chapRevMatch[1].trim();
  }
  return s;
}

function tidyWorksheetWorkText(plainText) {
  return plainText.trim();
}

/**
 * Formats a lesson title according to the user's Title Style preference ('full' | 'shortCode').
 */
export function formatLessonTitle(rawTitle = '', titleStyle = 'full') {
  const clean = String(rawTitle || '').trim();
  if (!clean) return 'Untitled Lesson';
  if (titleStyle !== 'shortCode') return clean;

  const info = extractExerciseCodeInfo(clean);
  if (!info.compact) return clean;

  if (info.part) {
    return info.totalParts ? `${info.compact} (${info.part}/${info.totalParts})` : `${info.compact} Part ${info.part}`;
  }
  return info.compact;
}

/**
 * Parses a middle-column Lesson cell (either structured cell object from docxExtractor or plain text string)
 * into { rawTitle, title, bannerPrefix, learningIntentions, successCriteria, classwork, rawLessonPlanLines, isRevision, isTestMilestone, warnings }.
 */
export function parseMiddleColumnLessonCell(cellOrText, options = {}) {
  const isStringInput = typeof cellOrText === 'string';
  const rawLines = isStringInput
    ? cellOrText.split(/\r?\n/).map(line => ({ plainText: line, markdownText: line, links: [] }))
    : (Array.isArray(cellOrText?.lines) && cellOrText.lines.length > 0
        ? cellOrText.lines
        : String(cellOrText?.plainText || '').split(/\r?\n/).map(line => ({ plainText: line, markdownText: line, links: [] })));

  const buckets = {
    preamble: [],
    learningIntentions: [],
    successCriteria: [],
    lessonPlan: []
  };

  let currentSection = 'preamble';

  for (const lineObj of rawLines) {
    const chunks = splitLineIntoSectionChunks(lineObj);
    for (const chunk of chunks) {
      if (chunk.sectionChange) {
        currentSection = chunk.sectionChange;
      }
      if (chunk.plainText) {
        buckets[currentSection].push({
          plainText: chunk.plainText,
          markdownText: chunk.markdownText,
          links: chunk.links
        });
      }
    }
  }

  // Extract rawTitle from buckets.preamble:
  // - If any preamble line begins with `Topic:` (or `Topic `), prefer that line (recording earlier lines as bannerPrefix!)
  // - If no `Topic:` line exists, separate any implicit LI / SC / Task lines that appeared without a section header
  //   so untitled lessons do not swallow their Learning Intentions or tasks into rawTitle!
  let rawTitle = '';
  let bannerPrefix = '';

  const topicLineIdx = buckets.preamble.findIndex(item => TOPIC_PREFIX_RE.test(item.plainText.trim()));
  if (topicLineIdx >= 0) {
    const preambleStrings = buckets.preamble.map(x => x.plainText.trim()).filter(Boolean);
    if (topicLineIdx > 0) {
      bannerPrefix = preambleStrings.slice(0, topicLineIdx).join(' — ');
    }
    const strippedTopic = preambleStrings[topicLineIdx].replace(TOPIC_PREFIX_RE, '').trim();
    const trailingTopicLines = [];
    for (let i = topicLineIdx + 1; i < buckets.preamble.length; i++) {
      const pObj = buckets.preamble[i];
      const pStr = pObj.plainText.trim();
      if (!pStr) continue;
      if (IMPLICIT_LI_LINE_RE.test(pStr)) {
        buckets.learningIntentions.push(pObj);
      } else if (IMPLICIT_SC_LINE_RE.test(pStr)) {
        buckets.successCriteria.push(pObj);
      } else if (IMPLICIT_TASK_LINE_RE.test(pStr)) {
        buckets.lessonPlan.push(pObj);
      } else {
        trailingTopicLines.push(pStr);
      }
    }
    rawTitle = [strippedTopic, ...trailingTopicLines].filter(Boolean).join(' ').trim();
  } else if (buckets.preamble.length > 0) {
    const genuineTitleParts = [];
    for (const pObj of buckets.preamble) {
      const pStr = pObj.plainText.trim();
      if (!pStr) continue;
      if (IMPLICIT_LI_LINE_RE.test(pStr)) {
        buckets.learningIntentions.push(pObj);
      } else if (IMPLICIT_SC_LINE_RE.test(pStr)) {
        buckets.successCriteria.push(pObj);
      } else if (
        IMPLICIT_TASK_LINE_RE.test(pStr) ||
        (Array.isArray(pObj.links) && pObj.links.length > 0 && /\b(?:worksheet|handout|quiz|answers?|slides?|notes?|video|click|here)\b/i.test(pStr))
      ) {
        buckets.lessonPlan.push(pObj);
      } else {
        genuineTitleParts.push(pStr);
      }
    }
    rawTitle = genuineTitleParts.join(' — ').trim();
  }

  const learningIntentions = splitAndCleanLiScSentences(buckets.learningIntentions);
  const successCriteria = splitAndCleanLiScSentences(buckets.successCriteria);

  const classwork = buildClassworkEntries(buckets.lessonPlan, {
    ...options,
    titleHint: rawTitle
  });

  const flags = detectLessonFlags(rawTitle, classwork, options.col0Text || '');
  const title = formatLessonTitle(rawTitle || 'Untitled Lesson', options.titleStyle || 'full');

  const warnings = [];
  if (!rawTitle) warnings.push('Missing lesson title / Topic line');
  if (learningIntentions.length === 0) warnings.push('Missing Learning Intentions');
  if (successCriteria.length === 0) warnings.push('Missing Success Criteria');

  return {
    rawTitle: rawTitle || 'Untitled Lesson',
    title,
    bannerPrefix,
    learningIntentions,
    successCriteria,
    classwork,
    rawLessonPlanLines: buckets.lessonPlan.map(l => l.markdownText || l.plainText),
    isRevision: flags.isRevision,
    isTestMilestone: flags.isTestMilestone,
    exerciseCodeInfo: flags.exerciseCodeInfo,
    isWorksheetCol0: flags.isWorksheetCol0,
    warnings
  };
}
