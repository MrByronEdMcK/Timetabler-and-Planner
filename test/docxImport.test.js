/* ==========================================================================
   Comprehensive Automated Unit Test Suite for .docx Curriculum Importer & Enricher
   Run via Node.js: node test/docxImport.test.js
   Covers all edge cases in Sections 4.2, 4.3, 4.4, and Mode A / Mode B workflows.
   ========================================================================== */

import zlib from 'node:zlib';
import {
  parseDocxBuffer,
  extractStructuredDocxFromXml
} from '../js/curriculumImport/docxExtractor.js';
import {
  parseMiddleColumnLessonCell,
  extractExerciseCodeInfo,
  detectLessonFlags
} from '../js/curriculumImport/fieldParser.js';
import {
  classifyCurriculumRow,
  parseCurriculumDocuments,
  buildCurriculumV1Payload
} from '../js/curriculumImport/tableClassifier.js';
import {
  matchLessonsToExistingSequence,
  cascadeChronologicalFromAnchor,
  applyEnrichmentToLessons
} from '../js/curriculumImport/sequenceMatcher.js';
import { state, normalizeClassworkItem, sanitizeLessonPlans } from '../js/state.js';
import { DocxImportUI } from '../js/ui/docxImportUI.js';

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

/**
 * Minimal PKZIP builder for creating real .docx binary buffers (with DEFLATE method 8) in tests.
 */
function buildSyntheticDocxZipBuffer(filesMap) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  const entries = Object.entries(filesMap);

  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  entries.forEach(([path, content], idx) => {
    const nameBytes = encoder.encode(path);
    const rawBytes = encoder.encode(content);
    const useDeflate = idx % 2 === 0; // Test BOTH DEFLATE (method 8) and STORE (method 0)!
    const compBytes = useDeflate ? new Uint8Array(zlib.deflateRawSync(rawBytes)) : rawBytes;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(rawBytes);

    const localHdr = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHdr.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHdr.set(nameBytes, 30);

    const cdHdr = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHdr.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, localOffset, true);
    cdHdr.set(nameBytes, 46);

    localParts.push(localHdr, compBytes);
    centralParts.push(cdHdr);
    localOffset += localHdr.length + compBytes.length;
  });

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, localOffset, true);

  const totalLen = localOffset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let ptr = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, ptr);
    ptr += part.length;
  }
  return out;
}

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeParagraphXml(textOrRuns, { bold = false } = {}) {
  if (typeof textOrRuns === 'string') {
    const lines = textOrRuns.split('\n');
    const inner = lines.map((ln, idx) =>
      `${idx > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEscape(ln)}</w:t>`
    ).join('');
    return `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}${inner}</w:r></w:p>`;
  }
  // Array of { text, rId, bold, brBefore }
  const runsXml = textOrRuns.map(seg => {
    const rPr = seg.bold || bold ? '<w:rPr><w:b/></w:rPr>' : '';
    const rXml = `<w:r>${rPr}${seg.brBefore ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEscape(seg.text)}</w:t></w:r>`;
    return seg.rId ? `<w:hyperlink r:id="${seg.rId}">${rXml}</w:hyperlink>` : rXml;
  }).join('');
  return `<w:p>${runsXml}</w:p>`;
}

function makeCellXml(paragraphs, { gridSpan = 1, shading = null, bold = false } = {}) {
  const tcPrParts = [];
  if (gridSpan > 1) tcPrParts.push(`<w:gridSpan w:val="${gridSpan}"/>`);
  if (shading) tcPrParts.push(`<w:shd w:val="clear" w:fill="${shading}"/>`);
  const tcPr = tcPrParts.length > 0 ? `<w:tcPr>${tcPrParts.join('')}</w:tcPr>` : '';
  const pArr = Array.isArray(paragraphs) ? paragraphs : [paragraphs];
  const pXml = pArr.map(p => (typeof p === 'string' && p.startsWith('<w:p')) ? p : makeParagraphXml(p, { bold })).join('');
  return `<w:tc>${tcPr}${pXml || '<w:p/>'}</w:tc>`;
}

function makeRowXml(cellsXml) {
  return `<w:tr>${cellsXml.join('')}</w:tr>`;
}

console.log('=== Running .docx Curriculum Importer & Enricher Test Suite ===\n');

// =========================================================================
// TEST 1: Middle-Column Field Extraction Quirks (Section 4.3)
// =========================================================================
console.log('Test 1: Middle-Column Resilient Field Extraction Quirks (Section 4.3)');

// 1a. Standard format
{
  const p = parseMiddleColumnLessonCell(
    `Topic: Order of Operations - 1C\nLearning Intentions:\nTo apply BIDMAS\nSuccess Criteria:\nI can evaluate expressions\nLesson Plan:\nComplete notes in your notebook\nComplete Ex 1C Q1-6`
  );
  assert(p.title === 'Order of Operations - 1C', `Standard format extracts title "${p.title}"`);
  assert(p.learningIntentions.length === 1 && p.learningIntentions[0] === 'To apply BIDMAS', `Standard format extracts LI`);
  assert(p.successCriteria.length === 1 && p.successCriteria[0] === 'I can evaluate expressions', `Standard format extracts SC`);
  assert(p.classwork.length === 1 && p.classwork[0].type === 'Textbook' && p.classwork[0].work === '1C: Q1-6', `Boilerplate stripped & Textbook prefix tidied to "${p.classwork[0]?.work}"`);
}

// 1b. Missing colon on Topic
{
  const p = parseMiddleColumnLessonCell(`Topic Intro to Fractions - 2A\nLearning Intentions:\nTo identify proper fractions\nSuccess Criteria:\nI can simplify fractions`);
  assert(p.title === 'Intro to Fractions - 2A', `Missing colon on Topic -> "${p.title}"`);
}

// 1c. Missing Topic: label entirely
{
  const p = parseMiddleColumnLessonCell(`Unit 2 Revision (1/3)\nLearning Intentions:\nTo review fraction operations\nSuccess Criteria:\nI can complete practice questions`);
  assert(p.title === 'Unit 2 Revision (1/3)' && p.isRevision === true, `Missing Topic: label extracts "${p.title}" and flags isRevision=true`);
}

// 1d. Extra banner line above Topic:
{
  const p = parseMiddleColumnLessonCell(`Application Task\nTopic: Population Project (1/2)\nLearning Intentions:\nTo model growth\nSuccess Criteria:\nI can construct a table`);
  assert(p.title === 'Population Project (1/2)' && p.bannerPrefix === 'Application Task', `Extra banner line above Topic: prefers Topic line "${p.title}"`);
}

// 1e. Glued label (no newline or whitespace before header)
{
  const p = parseMiddleColumnLessonCell(`Topic: Venn Diagrams - 13DLearning Intentions:\nTo draw two-set Venn diagrams\nSuccess Criteria:\nI can shade intersections`);
  assert(p.title === 'Venn Diagrams - 13D' && p.learningIntentions[0] === 'To draw two-set Venn diagrams', `Glued header "13DLearning Intentions:" cleanly separated`);
}

// 1f. Singular label, missing colon, double colon, inline values without spaces, concatenated SC sentences
{
  const p = parseMiddleColumnLessonCell(
    `Converting Fractions - 2ELearning Intention:To convert between fractions and percentages.To compare values.\nSuccess Criteria:I can convert fractions.I can find a percentage.\nLesson Plan::\nPart A\nComplete Ex 8 Review\nSet Questions:\nWorksheet 1: Q1-4`
  );
  assert(p.title === 'Converting Fractions - 2E', `Glued singular "Learning Intention:" separated from title`);
  assert(p.learningIntentions.length === 2 && p.learningIntentions[0] === 'To convert between fractions and percentages.' && p.learningIntentions[1] === 'To compare values.', `Inline + concatenated LI sentences split into 2 items`);
  assert(p.successCriteria.length === 2 && p.successCriteria[0] === 'I can convert fractions.' && p.successCriteria[1] === 'I can find a percentage.', `Inline + concatenated SC sentences split into 2 items`);
  assert(
    p.classwork.length === 2 &&
    p.classwork[0].type === 'Textbook' && p.classwork[0].work === 'Ex 8 Review' &&
    p.classwork[1].type === 'Worksheets' && p.classwork[1].work === 'Worksheet 1: Q1-4',
    `Double-colon "Lesson Plan::" parsed, bare "Part A"/"Set Questions:" subheadings skipped, tasks categorized`
  );
}

// 1g. Missing colon on Lesson Plan & Short Exercise Code title option
{
  const p = parseMiddleColumnLessonCell(
    `Topic: Order of Operations - 1C\nLearning Intention\nTo apply BIDMAS\nSuccess Criteria\nI can evaluate expressions\nLesson Plan\nWorksheet 2`,
    { titleStyle: 'shortCode' }
  );
  assert(p.title === '1C' && p.classwork.length === 1 && p.classwork[0].work === 'Worksheet 2', `Headers without colons parsed and shortCode title formatted as "1C"`);
}

// =========================================================================
// TEST 2: isTestMilestone True Positives vs. False Positives (Section 4.4)
// =========================================================================
console.log('\nTest 2: isTestMilestone True Positives vs. False Positives (Section 4.4)');

const truePositives = ['Algebra A TEST', 'Geometry test', 'Unit 3 Assessment', 'Semester 1 Exam'];
truePositives.forEach(t => {
  const f = detectLessonFlags(t, []);
  assert(f.isTestMilestone === true, `True positive assessment detected: "${t}"`);
});

const lessonPlanTest = detectLessonFlags('Unit 4 Check', [{ type: 'Task', work: 'Complete the test', link: '' }]);
assert(lessonPlanTest.isTestMilestone === true, `Lesson instructing "Complete the test" detected as isTestMilestone=true`);

const falsePositives = [
  'Divisibility Tests - 2I',
  'The SSS and AAS Tests - 5C',
  'Similarity Test for Triangles - 8C',
  'Pre-Test',
  'Algebra Pretest',
  'Practice Test #1',
  'Mock Test',
  'Diagnostic Assessment',
  'Unit 2 Test Revision'
];
falsePositives.forEach(t => {
  const f = detectLessonFlags(t, []);
  assert(f.isTestMilestone === false, `False positive excluded from isTestMilestone: "${t}"`);
});

// =========================================================================
// TEST 3: Native Binary .docx Extraction, Hyperlinks, Row Classification & Multi-Semester Merge
// =========================================================================
console.log('\nTest 3: Real Binary .docx ZIP/XML Parsing, Hyperlinks & Multi-File Merging');

const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://docs.google.com/document/d/worksheet1" TargetMode="External"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://docs.google.com/document/d/answers1" TargetMode="External"/>
</Relationships>`;

const sem1DocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${makeParagraphXml('7MAT1 Curriculum Planner 2027 - Course Overview & Victorian Curriculum Outcomes')}
    <w:tbl>
      ${/* 1. Table Header Row -> IGNORE */ makeRowXml([
        makeCellXml('Term 1', { bold: true }),
        makeCellXml('Recommended Lesson Plans', { bold: true }),
        makeCellXml("Teacher notes (don't copy/paste to Compass)", { bold: true })
      ])}
      ${/* 2. Unit Divider Row -> UNIT_DIVIDER (with Col 2 unit note) */ makeRowXml([
        makeCellXml('', { shading: 'D9E1F2' }),
        makeCellXml('Algebra A', { bold: true, shading: 'D9E1F2' }),
        makeCellXml('Ensure students bring grid books for Algebra.')
      ])}
      ${/* 3. Lesson 1 with embedded hyperlinks in Lesson Plan */ makeRowXml([
        makeCellXml('1'),
        makeCellXml([
          'Topic: Pronumerals & Substitution - 1A & 1B',
          'Learning Intentions:\nTo substitute values into algebraic expressions',
          'Success Criteria:\nI can evaluate algebraic expressions.',
          'Lesson Plan:',
          makeParagraphXml([{ text: 'Complete and correct ' }, { text: 'this worksheet', rId: 'rId1' }]),
          makeParagraphXml([{ text: 'Answers found ' }, { text: 'here', rId: 'rId2' }])
        ]),
        makeCellXml('Teacher notes: Remind class about negative substitution.')
      ])}
      ${/* 4. Lesson with Col 0 qualifier "14 Worksheet" */ makeRowXml([
        makeCellXml('14 Worksheet'),
        makeCellXml('Topic: Total Surface Area of a Prism\nLearning Intentions:\nTo find TSA of prisms\nSuccess Criteria:\nI can draw nets and sum face areas\nLesson Plan:\nComplete TSA Worksheet'),
        makeCellXml('')
      ])}
      ${/* 5. Optional Activity Bank -> OPTIONAL_BANK (MUST NOT become a unit!) */ makeRowXml([
        makeCellXml(''),
        makeCellXml('OPTIONAL PUZZLES FOR EXTENSION\n• KenKen Grid Challenge\n• Magic Algebra Squares\n• Tangram Proofs'),
        makeCellXml('')
      ])}
      ${/* 6. Unnumbered Lesson with empty Column 0 -> LESSON */ makeRowXml([
        makeCellXml(''),
        makeCellXml('Topic: Algebra A TEST\nLearning Intentions:\nTo demonstrate understanding of Algebra A\nSuccess Criteria:\nI can complete all test sections under exam conditions\nLesson Plan:\nComplete the test'),
        makeCellXml('')
      ])}
      ${/* 7. Blank Template Row -> IGNORE */ makeRowXml([
        makeCellXml(''),
        makeCellXml('Topic:\nLearning Intentions:\nSuccess Criteria:\nLesson Plan:'),
        makeCellXml('Topic:\nLearning Intentions:')
      ])}
    </w:tbl>
  </w:body>
</w:document>`;

const sem2DocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    <w:tbl>
      ${/* Full-width colspan=3 merged row -> IGNORE */ makeRowXml([
        makeCellXml('Lesson plans for Semester 2', { gridSpan: 3, bold: true })
      ])}
      ${/* New Unit in Sem 2: Algebra Part 2 */ makeRowXml([
        makeCellXml(''),
        makeCellXml('Algebra Part 2', { bold: true, shading: 'E2EFDA' }),
        makeCellXml('')
      ])}
      ${makeRowXml([
        makeCellXml('1'),
        makeCellXml('Topic: Expanding Binomial Products\nLearning Intentions:\nTo expand binomial products using FOIL\nSuccess Criteria:\nI can expand and simplify quadratic expressions\nLesson Plan:\nComplete Ex 14A Q1-5'),
        makeCellXml('')
      ])}
      ${makeRowXml([
        makeCellXml('2'),
        makeCellXml('Topic: Mixed Equations - 14A & 4E\nLearning Intentions:\nTo solve combined linear equations\nSuccess Criteria:\nI can isolate variables across brackets\nLesson Plan:\nComplete Ex 14A & 4E'),
        makeCellXml('')
      ])}
      ${/* Full-width colspan=3 section break -> IGNORE */ makeRowXml([
        makeCellXml('Lesson plans for end of year', { gridSpan: 3 })
      ])}
    </w:tbl>
  </w:body>
</w:document>`;

const sem1Zip = buildSyntheticDocxZipBuffer({
  'word/document.xml': sem1DocXml,
  'word/_rels/document.xml.rels': relsXml
});
const sem2Zip = buildSyntheticDocxZipBuffer({
  'word/document.xml': sem2DocXml
});

const extractedSem1 = await parseDocxBuffer(sem1Zip, '7MAT1_Semester_1_2027.docx');
const extractedSem2 = await parseDocxBuffer(sem2Zip, '7MAT1_Semester_2_2027.docx');

const combined = parseCurriculumDocuments([extractedSem1, extractedSem2], {
  includeTeacherNotes: false,
  preserveMarkdownLinks: false,
  tidyClasswork: true,
  stripBoilerplate: true
});

assert(combined.inferredYear === 2027, `Inferred academicYear 2027 from filename/preamble (${combined.inferredYear})`);
assert(combined.inferredClassName === '7MAT1', `Inferred class code "7MAT1" (${combined.inferredClassName})`);
assert(
  combined.units.length === 2 && combined.units[0].name === 'Algebra A' && combined.units[1].name === 'Algebra Part 2',
  `Detected exactly 2 units ("Algebra A", "Algebra Part 2") — optional puzzle bank, header rows, blank templates & colspan=3 rows did NOT become units`
);
assert(combined.diagnostics.optionalBankRowCount === 1, `Flagged 1 optional puzzle bank row as OPTIONAL_BANK`);
assert(combined.lessons.length === 5, `Extracted all 5 lessons across both semesters (including empty-Col0 test & "14 Worksheet" row)`);

const firstLesson = combined.lessons[0];
assert(
  firstLesson.classwork.length === 2 &&
  firstLesson.classwork[0].link === 'https://docs.google.com/document/d/worksheet1' &&
  firstLesson.classwork[1].link === 'https://docs.google.com/document/d/answers1',
  `Hyperlinks from <w:hyperlink> + document.xml.rels resolved into classwork[].link`
);
assert(firstLesson.content === '', `Teacher notes excluded from student-facing content by default`);

// Verify Markdown link option when toggled ON
const combinedMd = parseCurriculumDocuments([extractedSem1], {
  includeTeacherNotes: true,
  preserveMarkdownLinks: true
});
assert(
  combinedMd.lessons[0].classwork[0].work.includes('[this worksheet](https://docs.google.com/document/d/worksheet1)') &&
  combinedMd.lessons[0].content.includes('Remind class about negative substitution'),
  `preserveMarkdownLinks=true formats [link text](url) and includeTeacherNotes=true captures Col 2 notes`
);

// Verify timetabler_curriculum_v1 schema compliance
const v1Payload = buildCurriculumV1Payload(combined.lessons, {
  academicYear: combined.inferredYear,
  classInfo: { name: '7MAT1', subject: '7MAT1', color: '#f7963b', details: 'Room 101' }
});
assert(
  v1Payload.format === 'timetabler_curriculum_v1' &&
  v1Payload.lessonCount === 5 &&
  Array.isArray(v1Payload.units) &&
  v1Payload.lessons.every(l => v1Payload.units.includes(l.unit)),
  `Generated payload strictly conforms to timetabler_curriculum_v1 schema`
);

// =========================================================================
// TEST 4: Mode B Enrich Matcher & Strict Preservation of Floats, Pins & Test Dates
// =========================================================================
console.log('\nTest 4: Mode B Smart Sequence Enricher & Non-Destructive Preservation');

const existingSequence = [
  {
    id: 'ex_1',
    title: '1AB',
    unit: 'Algebra A',
    content: '',
    learningIntentions: [],
    successCriteria: [],
    classwork: [],
    isFloat: false,
    isRevision: false,
    isTestMilestone: false,
    isPinned: true,
    pinnedSlotKey: '2027-02-03_p1',
    pinnedDate: '2027-02-03',
    pinnedPeriodId: 'p1'
  },
  {
    id: 'ex_float_1',
    title: '🎈 Float / Catch-Up Lesson',
    unit: 'Algebra A',
    content: 'Buffer lesson',
    learningIntentions: [],
    successCriteria: [],
    classwork: [],
    isFloat: true,
    isRevision: false,
    isTestMilestone: false
  },
  {
    id: 'ex_2',
    title: 'TSA Prism',
    unit: 'Algebra A',
    content: '',
    learningIntentions: [],
    successCriteria: [],
    classwork: []
  },
  {
    id: 'ex_test_1',
    title: 'Unit 1 Test',
    unit: 'Algebra A',
    content: 'Keep my custom exam instructions',
    learningIntentions: [],
    successCriteria: [],
    classwork: [],
    isTestMilestone: true,
    testSlotKey: '2027-03-10_p3',
    testDate: '2027-03-10',
    testPeriodId: 'p3'
  },
  {
    id: 'ex_3',
    title: 'Binomial Prods',
    unit: 'Algebra B', // Renamed from "Algebra Part 2"!
    content: '',
    learningIntentions: ['Existing manual LI to keep in fill_empty mode'],
    successCriteria: [],
    classwork: []
  },
  {
    id: 'ex_4',
    title: '14AE', // Teacher shorthand for "14A & 4E"!
    unit: 'Algebra B',
    content: '',
    learningIntentions: [],
    successCriteria: [],
    classwork: []
  }
];

const matchRes = matchLessonsToExistingSequence(existingSequence, combined.lessons, {
  unitOverrides: { 'Algebra B': 'Algebra Part 2' }
});

assert(matchRes.stats.floatCount === 1, `Identified 1 Float lesson to preserve untouched`);
assert(matchRes.mappings[0].matchedDocxLesson?.rawTitle === 'Pronumerals & Substitution - 1A & 1B', `Matched short code "1AB" <-> "Pronumerals & Substitution - 1A & 1B"`);
assert(matchRes.mappings[1].isFloatPreserved === true && matchRes.mappings[1].matchedDocxId === null, `Float lesson left unmatched and marked preserved`);
assert(matchRes.mappings[2].matchedDocxLesson?.rawTitle === 'Total Surface Area of a Prism', `Matched acronym/fuzzy "TSA Prism" <-> "Total Surface Area of a Prism"`);
assert(matchRes.mappings[3].matchedDocxLesson?.rawTitle === 'Algebra A TEST', `Matched structural assessment "Unit 1 Test" <-> "Algebra A TEST"`);
assert(matchRes.mappings[4].matchedDocxLesson?.rawTitle === 'Expanding Binomial Products', `Matched prefix abbreviation "Binomial Prods" <-> "Expanding Binomial Products" across renamed unit`);
assert(matchRes.mappings[5].matchedDocxLesson?.rawTitle === 'Mixed Equations - 14A & 4E', `Matched cross-chapter code "14AE" <-> "Mixed Equations - 14A & 4E"`);

// Apply Enrichment (default overwrite LI/SC/Classwork, preserve titles/floats/pins/testDates)
const enriched = applyEnrichmentToLessons(existingSequence, matchRes.mappings, combined.lessons, {
  fillMode: 'overwrite',
  overwriteTitles: false,
  includeTeacherNotes: false
});

assert(enriched.length === existingSequence.length, `Enriched sequence preserves exact lesson count & ordering (${enriched.length})`);
assert(enriched[0].title === '1AB' && enriched[0].isPinned === true && enriched[0].pinnedSlotKey === '2027-02-03_p1', `Preserved custom short title "1AB" and pinned date/slot 2027-02-03_p1`);
assert(enriched[0].learningIntentions.length === 1 && enriched[0].classwork.length === 2, `Populated LI, SC, and hyperlinked Classwork onto "1AB"`);
assert(enriched[1].isFloat === true && enriched[1].title === '🎈 Float / Catch-Up Lesson' && enriched[1].classwork.length === 0, `Float lesson preserved 100% untouched`);
assert(enriched[3].isTestMilestone === true && enriched[3].testDate === '2027-03-10' && enriched[3].testSlotKey === '2027-03-10_p3' && enriched[3].content === 'Keep my custom exam instructions', `Preserved Test Milestone date, slotKey, and custom content`);
assert(enriched[5].title === '14AE' && enriched[5].successCriteria[0] === 'I can isolate variables across brackets', `Populated SC onto "14AE"`);

// Test fill_empty mode preserves non-empty existing LI on ex_3
const enrichedFillEmpty = applyEnrichmentToLessons(existingSequence, matchRes.mappings, combined.lessons, {
  fillMode: 'fill_empty',
  overwriteTitles: false
});
assert(
  enrichedFillEmpty[4].learningIntentions[0] === 'Existing manual LI to keep in fill_empty mode' &&
  enrichedFillEmpty[4].successCriteria.length === 1,
  `fill_empty policy keeps existing non-empty LI while filling empty SC`
);

// Test additional exercise code patterns from Section 3 ("4A/8H", "11D (1/2)" <-> "11D Part 1")
const code4A8H = extractExerciseCodeInfo('Mixed Review - 4A/8H');
const code11D = extractExerciseCodeInfo('Trig Applications - 11D (1/2)');
assert(code4A8H.compact === '4A/8H', `Extracted multi-chapter slash code "4A/8H"`);
assert(code11D.compact === '11D' && code11D.part === 1 && code11D.totalParts === 2, `Extracted multi-part code "11D (1/2)" -> code 11D, part 1 of 2`);

// Test string[] classwork fallback normalization
const normStrCw = normalizeClassworkItem('[Worksheet 3](https://example.com/ws3)');
assert(normStrCw && normStrCw.type === 'Task' && normStrCw.work === 'Worksheet 3' && normStrCw.link === 'https://example.com/ws3', `String classwork fallback normalizes Markdown link string into { type, work, link }`);
const sampleStringPlan = { c_str: [{ id: 's1', title: 'T', classwork: ['Complete Q1-5'] }] };
sanitizeLessonPlans(sampleStringPlan);
assert(sampleStringPlan.c_str[0].classwork[0].work === 'Complete Q1-5', `sanitizeLessonPlans converts string[] classwork items instead of dropping them`);

// =========================================================================
// SUITE 6: Standalone Sandboxed Builder UI State & Selective Field Merging
// =========================================================================
console.log('\nSuite 6: Standalone Sandboxed Builder UI State & Selective Field Merging');

const originalLivePlansSnapshot = JSON.stringify(state.data.lessonPlans);

// 6A. Open / Exit Builder View toggles isActiveView cleanly
DocxImportUI.openBuilderView();
assert(DocxImportUI.isActiveView === true, `openBuilderView() activates standalone builder screen mode`);
DocxImportUI.exitBuilderView(false);
assert(DocxImportUI.isActiveView === false, `exitBuilderView() returns cleanly to main planner mode`);

// 6B. Selective Field Merging in Base-JSON Enrich Mode (e.g. merge LI & Classwork, exclude SC & Teacher Notes)
DocxImportUI.uploadedBaseJson = {
  format: 'timetabler_curriculum_v1',
  academicYear: 2027,
  classInfo: { name: '8MAT1', subject: '8MAT1', color: '#10b981', details: 'Room 12' },
  units: ['Algebra A', 'Algebra B'],
  lessons: JSON.parse(JSON.stringify(existingSequence))
};
DocxImportUI.parsedResult = combined;
DocxImportUI.unitOverrides = { 'Algebra B': 'Algebra Part 2' };
DocxImportUI.recomputeEnrichMatches();

DocxImportUI.mergeFieldSelection = {
  learningIntentions: true,
  successCriteria: false, // User unchecks Success Criteria!
  classwork: true,
  teacherNotes: false,    // User leaves Teacher Notes unchecked!
  overwriteTitles: false,
  fillMode: 'overwrite'
};

const builtOk = DocxImportUI.generateFinalReviewSequence();
assert(builtOk === true && DocxImportUI.finalReviewLessons.length === existingSequence.length, `generateFinalReviewSequence() builds full sequence matching base JSON length`);
assert(
  DocxImportUI.finalReviewLessons[0].title === '1AB' &&
  DocxImportUI.finalReviewLessons[0].learningIntentions.length === 1 &&
  DocxImportUI.finalReviewLessons[0].successCriteria.length === 0 &&
  DocxImportUI.finalReviewLessons[0].classwork.length === 2 &&
  !DocxImportUI.finalReviewLessons[0].content,
  `Selective field picker merges checked fields (LI + Classwork) while excluding unchecked fields (SC + Teacher Notes)`
);
assert(
  DocxImportUI.finalReviewLessons[1].isFloat === true &&
  DocxImportUI.finalReviewLessons[0].isPinned === true &&
  DocxImportUI.finalReviewLessons[0].pinnedDate === '2027-02-03' &&
  DocxImportUI.finalReviewLessons[3].testDate === '2027-03-10',
  `Resulting review sequence strictly preserves Float lessons, Pinned dates, and Test dates from uploaded JSON`
);

const exportedEnrichedPayload = buildCurriculumV1Payload(DocxImportUI.finalReviewLessons, {
  academicYear: 2027,
  classInfo: DocxImportUI.uploadedBaseJson.classInfo,
  onlyIncluded: false
});
assert(
  exportedEnrichedPayload.format === 'timetabler_curriculum_v1' &&
  exportedEnrichedPayload.lessonCount === existingSequence.length &&
  exportedEnrichedPayload.lessons[1].isFloat === true,
  `Exported timetabler_curriculum_v1 JSON preserves all lessons, floats, and enriched fields`
);

// 6C. Fresh Mode (no base JSON uploaded) with shortCode title option
DocxImportUI.uploadedBaseJson = null;
assert(DocxImportUI.isEnrichMode === false, `Clearing uploadedBaseJson switches builder back to Fresh Build mode`);
DocxImportUI.parseOptions.titleStyle = 'shortCode';
DocxImportUI.mergeFieldSelection.successCriteria = true;
const freshOk = DocxImportUI.generateFinalReviewSequence();
assert(
  freshOk === true &&
  DocxImportUI.finalReviewLessons.length === 5 &&
  DocxImportUI.finalReviewLessons[0].title === '1AB' &&
  DocxImportUI.finalReviewLessons[0].successCriteria.length === 1,
  `Fresh Build mode respects shortCode title style and builds clean sequence`
);

assert(
  JSON.stringify(state.data.lessonPlans) === originalLivePlansSnapshot,
  `Sandboxed builder workflow never mutates live state.data.lessonPlans`
);

// 6D. Scroll position preservation across Step 2 manual match assignment and Step 3 left-list selection
{
  // Set up minimal mock DOM & window for renderStep2 and renderStep3 scroll-preservation verification
  const mockStep2TableWrap = { scrollTop: 340, scrollLeft: 12 };
  const mockStep3List = { scrollTop: 425 };
  const mockStep3Inspector = { scrollTop: 180, innerHTML: '' };

  const step2Container = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = val;
      // Simulate browser resetting newly created scroll container to 0 on innerHTML replacement
      mockStep2TableWrap.scrollTop = 0;
      mockStep2TableWrap.scrollLeft = 0;
    },
    querySelector(sel) {
      if (sel === '.docx-reconcile-table-wrap') return mockStep2TableWrap;
      return null;
    }
  };

  const step3Container = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = val;
      // Simulate browser resetting newly created left list & inspector scrollTop to 0 on innerHTML replacement
      mockStep3List.scrollTop = 0;
      mockStep3Inspector.scrollTop = 0;
    },
    querySelector(sel) {
      if (sel.includes('#docx-review-seq-list')) return mockStep3List;
      if (sel === '#docx-review-inspector-pane') return mockStep3Inspector;
      return null;
    }
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  let winScroll = { x: 0, y: 260 };

  globalThis.window = {
    get scrollX() { return winScroll.x; },
    get scrollY() { return winScroll.y; },
    scrollTo(x, y) { winScroll = { x, y }; }
  };
  globalThis.document = {
    getElementById(id) {
      if (id === 'docx-step2-container') return step2Container;
      if (id === 'docx-step3-container') return step3Container;
      if (id === 'docx-review-inspector-pane') return mockStep3Inspector;
      return null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };

  try {
    // Re-enable enrich mode for Step 2 table rendering
    DocxImportUI.uploadedBaseJson = {
      format: 'timetabler_curriculum_v1',
      academicYear: 2027,
      classInfo: { name: '8MAT1' },
      units: ['Algebra A', 'Algebra B'],
      lessons: JSON.parse(JSON.stringify(existingSequence))
    };
    DocxImportUI.parsedResult = combined;
    DocxImportUI.step2SubTab = 'primary';
    DocxImportUI.recomputeEnrichMatches();

    // Simulate user scrolling Step 2 match table to 340px and reassigning a lesson
    mockStep2TableWrap.scrollTop = 340;
    mockStep2TableWrap.scrollLeft = 12;
    DocxImportUI.renderStep2();
    assert(
      mockStep2TableWrap.scrollTop === 340 && mockStep2TableWrap.scrollLeft === 12,
      `Step 2 renderStep2() preserves .docx-reconcile-table-wrap scrollTop (340px) & scrollLeft (12px)`
    );

    // Build Step 3 sequence (first build resets _resetStep3Scroll to start cleanly at 0)
    DocxImportUI.generateFinalReviewSequence();
    mockStep3List.scrollTop = 500;
    DocxImportUI.renderStep3();
    assert(
      mockStep3List.scrollTop === 0,
      `Initial Step 3 build starts left lesson list cleanly at scrollTop = 0`
    );

    // Now simulate scrolling down the left lesson list to 425px and clicking Lesson #4
    mockStep3List.scrollTop = 425;
    mockStep3Inspector.scrollTop = 180;
    DocxImportUI.selectedReviewIndex = 3;
    DocxImportUI.renderStep3();
    assert(
      mockStep3List.scrollTop === 425 && mockStep3Inspector.scrollTop === 0,
      `Clicking another lesson in Step 3 preserves left list scrollTop (425px) while starting new lesson inspector at top`
    );

    // Simulate editing a field on the active lesson with preserveInspectorScroll: true
    mockStep3List.scrollTop = 425;
    mockStep3Inspector.scrollTop = 195;
    DocxImportUI.renderStep3({ preserveInspectorScroll: true });
    assert(
      mockStep3List.scrollTop === 425 && mockStep3Inspector.scrollTop === 195,
      `Editing active lesson fields in Step 3 preserves both left list (425px) and right inspector (195px) scroll positions`
    );
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
}

// =========================================================================
// SUITE 7: Robust Multi-Feature Detection of Untitled & Low-Marker .docx Rows
// =========================================================================
console.log('\nSuite 7: Robust Multi-Feature Detection of Untitled & Low-Marker .docx Rows');
{
  // 7A. Short untitled row (< 80 chars) with only 1 section marker ("Lesson Plan:")
  const shortSingleMarkerRow = {
    cells: [
      { plainText: '', gridSpan: 1 },
      { plainText: 'Lesson Plan:\nComplete Worksheet 4', gridSpan: 1 },
      { plainText: '', gridSpan: 1 }
    ]
  };
  const clsShort1 = classifyCurriculumRow(shortSingleMarkerRow);
  const parsedShort1 = parseMiddleColumnLessonCell(shortSingleMarkerRow.cells[1].plainText);
  assert(
    clsShort1.kind === 'LESSON' &&
    parsedShort1.rawTitle === 'Untitled Lesson' &&
    parsedShort1.classwork.length === 1 &&
    parsedShort1.classwork[0].work.includes('Worksheet 4'),
    `Short untitled row with only "Lesson Plan:" marker is classified as LESSON ("Untitled Lesson") with task extracted`
  );

  // 7B. Completely headerless & unnumbered untitled row with implicit LI + SC + Task
  const implicitUntitledRow = {
    cells: [
      { plainText: '', gridSpan: 1 },
      {
        plainText: 'To investigate linear graphs\nI can plot y = mx + c\nComplete Ex 5C Q1-6',
        gridSpan: 1
      },
      { plainText: '', gridSpan: 1 }
    ]
  };
  const clsImplicit = classifyCurriculumRow(implicitUntitledRow);
  const parsedImplicit = parseMiddleColumnLessonCell(implicitUntitledRow.cells[1].plainText);
  assert(
    clsImplicit.kind === 'LESSON' &&
    parsedImplicit.rawTitle === 'Untitled Lesson' &&
    parsedImplicit.learningIntentions[0] === 'To investigate linear graphs' &&
    parsedImplicit.successCriteria[0] === 'I can plot y = mx + c' &&
    parsedImplicit.classwork[0].work === '5C: Q1-6',
    `Headerless, unnumbered untitled row with implicit LI + SC + Task is classified as LESSON ("Untitled Lesson") without swallowing LI into title`
  );

  // 7C. Abbreviated markers ("LI:", "SC:", "Classwork:") and blank "Topic:" line
  const abbrevRow = {
    cells: [
      { plainText: 'Lesson 7', gridSpan: 1 },
      {
        plainText: 'Topic:\nLI: To factorise quadratics\nSC: I can factorise monic trinomials\nClasswork: Complete Ex 7B Q1-8',
        gridSpan: 1
      },
      { plainText: '', gridSpan: 1 }
    ]
  };
  const clsAbbrev = classifyCurriculumRow(abbrevRow);
  const parsedAbbrev = parseMiddleColumnLessonCell(abbrevRow.cells[1].plainText);
  assert(
    clsAbbrev.kind === 'LESSON' &&
    parsedAbbrev.rawTitle === 'Untitled Lesson' &&
    parsedAbbrev.learningIntentions.length === 1 &&
    parsedAbbrev.successCriteria.length === 1 &&
    parsedAbbrev.classwork[0].work === '7B: Q1-8',
    `Abbreviated LI:/SC:/Classwork: headers with blank Topic: line parse cleanly as "Untitled Lesson"`
  );

  // 7D. Multi-line (> 80 chars) row with Col 0 lesson range ("5-6") and 0 headers -> LESSON (not OPTIONAL_BANK)
  const numberedLongHeaderlessRow = {
    cells: [
      { plainText: '5-6', gridSpan: 1 },
      {
        plainText: 'Complete the investigation handout on quadratic parabolas and submit your plotted graphs before Friday.',
        gridSpan: 1
      },
      { plainText: 'Allow calculators', gridSpan: 1 }
    ]
  };
  assert(
    classifyCurriculumRow(numberedLongHeaderlessRow).kind === 'LESSON',
    `Numbered Col 0 ("5-6") multi-line headerless row (>= 80 chars) is classified as LESSON instead of OPTIONAL_BANK`
  );

  // 7E. Unit Dividers and Optional Banks remain strictly distinct (zero false positives)
  const trueUnitDivider = {
    cells: [
      { plainText: '', gridSpan: 1 },
      { plainText: 'Measurement & Geometry', gridSpan: 1, isAllBold: true },
      { plainText: '4 weeks', gridSpan: 1 }
    ]
  };
  const trueOptionalBank = {
    cells: [
      { plainText: '', gridSpan: 1 },
      { plainText: 'OPTIONAL PUZZLES FOR EXTENSION\n1. KenKen\n2. Magic Squares', gridSpan: 1 },
      { plainText: '', gridSpan: 1 }
    ]
  };
  assert(
    classifyCurriculumRow(trueUnitDivider).kind === 'UNIT_DIVIDER' &&
    classifyCurriculumRow(trueOptionalBank).kind === 'OPTIONAL_BANK',
    `Unit dividers and optional puzzle banks remain accurately classified without false positives`
  );
}

// =========================================================================
// SUITE 8: Chronological Fallback & Downstream Anchor Cascading
// =========================================================================
console.log('\nSuite 8: Chronological Fallback & Downstream Anchor Cascading');
{
  const existingSeqChrono = [
    { id: 'c_1', title: '2A', unit: 'Quadratics' },                  // Exact -> d_1
    { id: 'c_fl', title: '🎈 Float', unit: 'Quadratics', isFloat: true }, // Float preserved
    { id: 'c_2', title: 'Warmup Activity', unit: 'Quadratics' },     // Unsure -> Chrono (d_2)
    { id: 'c_3', title: 'Parabola Graphs', unit: 'Quadratics' },     // Fuzzy (~50% token match) -> d_4 ("Sketching Parabolas")
    { id: 'c_4', title: 'Card Sort', unit: 'Quadratics' },           // Unsure -> Chrono (d_5)
    { id: 'c_5', title: '2F', unit: 'Quadratics' }                   // Exact -> d_6
  ];

  const docxLessonsChrono = [
    { importId: 'd_1', included: true, unit: 'Quadratics', rawTitle: 'Quadratics Intro - 2A', title: 'Quadratics Intro - 2A', exerciseCodeInfo: extractExerciseCodeInfo('2A') },
    { importId: 'd_2', included: true, unit: 'Quadratics', rawTitle: 'Untitled Lesson', title: 'Untitled Lesson', exerciseCodeInfo: extractExerciseCodeInfo('') },
    { importId: 'd_3', included: true, unit: 'Quadratics', rawTitle: 'Untitled Lesson', title: 'Untitled Lesson', exerciseCodeInfo: extractExerciseCodeInfo('') },
    { importId: 'd_4', included: true, unit: 'Quadratics', rawTitle: 'Sketching Parabolas', title: 'Sketching Parabolas', exerciseCodeInfo: extractExerciseCodeInfo('') },
    { importId: 'd_5', included: true, unit: 'Quadratics', rawTitle: 'Untitled Lesson', title: 'Untitled Lesson', exerciseCodeInfo: extractExerciseCodeInfo('') },
    { importId: 'd_6', included: true, unit: 'Quadratics', rawTitle: 'Applications - 2F', title: 'Applications - 2F', exerciseCodeInfo: extractExerciseCodeInfo('2F') }
  ];

  const chronoRes = matchLessonsToExistingSequence(existingSeqChrono, docxLessonsChrono);

  assert(
    chronoRes.mappings[0].matchedDocxId === 'd_1' && chronoRes.mappings[0].confidence === 'exact' &&
    chronoRes.mappings[1].isFloatPreserved === true &&
    chronoRes.mappings[2].matchedDocxId === 'd_2' && chronoRes.mappings[2].confidence === 'chronological' &&
    chronoRes.mappings[3].matchedDocxId === 'd_4' && chronoRes.mappings[3].confidence === 'fuzzy' &&
    chronoRes.mappings[4].matchedDocxId === 'd_5' && chronoRes.mappings[4].confidence === 'chronological' &&
    chronoRes.mappings[5].matchedDocxId === 'd_6' && chronoRes.mappings[5].confidence === 'exact',
    `Auto-matcher fills unsure/untitled rows in chronological order (d_2, d_5) around Exact and Fuzzy matches`
  );

  // Now simulate user manually mapping row 0 (or a prior row) to 'd_2' instead of 'd_1':
  // Downstream chronological row 2 ('Intro Activity') must shift to 'd_3',
  // existing Fuzzy row 3 ('d_4') MUST BE LEFT ALONE,
  // chronological row 4 ('Card Sort') stays 'd_5',
  // and Exact anchor row 5 ('d_6') stops the cascade untouched!
  chronoRes.mappings[0].matchedDocxId = 'd_2';
  chronoRes.mappings[0].matchedDocxLesson = docxLessonsChrono[1];
  chronoRes.mappings[0].confidence = 'manual';

  cascadeChronologicalFromAnchor(chronoRes.mappings, docxLessonsChrono, 0);

  assert(
    chronoRes.mappings[0].matchedDocxId === 'd_2' && chronoRes.mappings[0].confidence === 'manual' &&
    chronoRes.mappings[2].matchedDocxId === 'd_3' && chronoRes.mappings[2].confidence === 'chronological' &&
    chronoRes.mappings[3].matchedDocxId === 'd_4' && chronoRes.mappings[3].confidence === 'fuzzy' &&
    chronoRes.mappings[4].matchedDocxId === 'd_5' && chronoRes.mappings[4].confidence === 'chronological' &&
    chronoRes.mappings[5].matchedDocxId === 'd_6' && chronoRes.mappings[5].confidence === 'exact',
    `Manual mapping on a prior lesson cascades chronological continuation (d_2 -> d_3), leaves Fuzzy (d_4) untouched, continues (d_5), and stops at Exact anchor (d_6)`
  );
}

console.log(`\n==========================================`);
console.log(`Test Results: ${passes} PASSED, ${fails} FAILED`);
console.log(`==========================================\n`);

if (fails > 0) {
  process.exit(1);
}
