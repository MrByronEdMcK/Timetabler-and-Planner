/* ==========================================================================
   Standalone Full-Screen .docx Curriculum Builder & JSON Merger View
   100% Sandboxed File-Based Workflow:
   Optional Existing .json + Required .docx -> Select Fields & Match ->
   Review Complete Resulting Sequence -> Export timetabler_curriculum_v1 .json
   ========================================================================== */

import {
  state,
  normalizeClassworkItem,
  showToastNotification,
  escapeHtml
} from '../state.js';
import { parseDocxBuffer } from '../curriculumImport/docxExtractor.js';
import {
  parseCurriculumDocuments,
  buildCurriculumV1Payload
} from '../curriculumImport/tableClassifier.js';
import {
  matchLessonsToExistingSequence,
  cascadeChronologicalFromAnchor,
  recomputeMappingStats,
  applyEnrichmentToLessons
} from '../curriculumImport/sequenceMatcher.js';
import { LessonUI } from './lessonUI.js';

export const DocxImportUI = {
  isActiveView: false,
  previousPlannerView: 'lessons',
  currentStep: 1, // 1: Upload, 2: Pick & Match, 3: Review Final Sequence, 4: Export JSON
  maxReachedStep: 1,

  // Step 1 Inputs (100% File-Based Sandbox)
  uploadedBaseJson: null, // Normalized timetabler_curriculum_v1 object (optional)
  uploadedBaseJsonFileName: '',
  uploadedDocxFiles: [], // Ordered File[]
  extractedDocs: [],

  // Step 1/2 Extraction & Merge Selection Options
  parseOptions: {
    titleStyle: 'full', // 'full' | 'shortCode'
    preserveMarkdownLinks: false,
    tidyClasswork: true,
    stripBoilerplate: true,
    boilerplatePattern: 'Complete notes in your notebook'
  },

  mergeFieldSelection: {
    learningIntentions: true,
    successCriteria: true,
    classwork: true,
    teacherNotes: false,
    overwriteTitles: false,
    fillMode: 'overwrite' // 'overwrite' | 'fill_empty'
  },

  // Step 2 Parsed & Matched State
  parsedResult: null,
  step2SubTab: 'primary', // 'primary' (Match Table if JSON loaded, else Unit Filter) | 'units'
  unitOverrides: {},
  showUnitOverridesDrawer: false,
  showWarningsDrawer: false,
  enrichMatchResult: null,

  // Step 3 Final Sequence Review & Inline Edit State
  finalReviewLessons: [], // Cloned final sequence ready for review/tweaking & export
  selectedReviewIndex: 0,
  _resetStep3Scroll: false,

  // Step 4 Output Metadata
  exportMeta: {
    className: 'Imported Class',
    academicYear: 2026,
    color: '#3b82f6',
    details: ''
  },

  init() {
    this.bindEvents();
  },

  get isEnrichMode() {
    return Boolean(this.uploadedBaseJson && Array.isArray(this.uploadedBaseJson.lessons) && this.uploadedBaseJson.lessons.length > 0);
  },

  // =========================================================================
  // Full-Screen View Navigation (Separate Screen within Single-Page App)
  // =========================================================================
  openBuilderView() {
    // Close any open modals (e.g. JSON import modal)
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.modal-backdrop.active').forEach(m => m.classList.remove('active'));
    }

    this.isActiveView = true;
    if (typeof document !== 'undefined') {
      document.body.classList.add('docx-builder-mode-active');

      // Hide 5-tab planner nav and all main planner view panels
      const appNav = document.querySelector('.app-nav');
      if (appNav) appNav.style.display = 'none';

      const lockBadge = document.querySelector('.current-date-badge');
      if (lockBadge) lockBadge.style.display = 'none';

      document.querySelectorAll('.view-panel').forEach(p => p.classList.remove('active'));
      const builderPanel = document.getElementById('view-docx-builder');
      if (builderPanel) builderPanel.classList.add('active');
    }

    this.renderCurrentStep();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  },

  exitBuilderView(openJsonImportModal = false) {
    this.isActiveView = false;
    if (typeof document !== 'undefined') {
      document.body.classList.remove('docx-builder-mode-active');

      const appNav = document.querySelector('.app-nav');
      if (appNav) appNav.style.display = '';

      const lockBadge = document.querySelector('.current-date-badge');
      if (lockBadge) lockBadge.style.display = '';

      const builderPanel = document.getElementById('view-docx-builder');
      if (builderPanel) builderPanel.classList.remove('active');
    }

    if (typeof window !== 'undefined' && typeof window.switchView === 'function') {
      window.switchView('lessons');
    }

    if (openJsonImportModal && LessonUI && typeof LessonUI.openCurriculumTransferModal === 'function') {
      LessonUI.openCurriculumTransferModal('import');
    }
  },

  goToStep(stepNum) {
    if (stepNum < 1 || stepNum > 4) return;
    if (this.currentStep === 3) {
      this.saveReviewInspectorEditsFromDOM();
    }
    this.currentStep = stepNum;
    if (stepNum > this.maxReachedStep) this.maxReachedStep = stepNum;
    this.renderCurrentStep();
  },

  renderStepperHeader() {
    if (typeof document === 'undefined') return;
    [1, 2, 3, 4].forEach(n => {
      const btn = document.getElementById(`docx-page-step-btn-${n}`);
      const panel = document.getElementById(`docx-page-step-${n}`);
      if (panel) panel.style.display = (n === this.currentStep) ? 'block' : 'none';
      if (btn) {
        btn.classList.toggle('active', n === this.currentStep);
        btn.classList.toggle('completed', n < this.currentStep);
        btn.disabled = (n > this.maxReachedStep);
      }
    });

    const modeTag = document.getElementById('docx-builder-mode-indicator');
    if (modeTag) {
      if (this.isEnrichMode) {
        const cName = this.uploadedBaseJson.classInfo?.name || this.uploadedBaseJsonFileName || 'JSON Sequence';
        modeTag.innerHTML = `<span class="tag tag-merged" style="font-size:0.76rem;">🔀 Mode: Enriching "${escapeHtml(cName)}" (${this.uploadedBaseJson.lessons.length} lessons)</span>`;
      } else {
        modeTag.innerHTML = `<span class="tag tag-revision" style="font-size:0.76rem;">✨ Mode: Building New Curriculum JSON</span>`;
      }
    }
  },

  renderCurrentStep() {
    this.renderStepperHeader();
    if (this.currentStep === 1) this.renderStep1();
    else if (this.currentStep === 2) this.renderStep2();
    else if (this.currentStep === 3) this.renderStep3();
    else if (this.currentStep === 4) this.renderStep4();
  },

  // =========================================================================
  // STEP 1: Upload Optional Sequence JSON & Required Curriculum .docx Files
  // =========================================================================
  renderStep1() {
    if (typeof document === 'undefined') return;
    const jsonCardStatus = document.getElementById('docx-base-json-status');
    if (jsonCardStatus) {
      if (this.isEnrichMode) {
        const cName = this.uploadedBaseJson.classInfo?.name || 'Loaded Sequence';
        const lCount = this.uploadedBaseJson.lessons.length;
        const floatCount = this.uploadedBaseJson.lessons.filter(l => l.isFloat).length;
        const pinCount = this.uploadedBaseJson.lessons.filter(l => l.isPinned || (l.isTestMilestone && l.testDate)).length;
        jsonCardStatus.innerHTML = `
          <div class="docx-file-item" style="border-color:rgba(16,185,129,0.45); background:rgba(16,185,129,0.08);">
            <div style="min-width:0; flex:1;">
              <div style="font-weight:800; font-size:0.86rem; color:var(--text-main);">✓ ${escapeHtml(this.uploadedBaseJsonFileName || `${cName}.json`)}</div>
              <div style="font-size:0.76rem; color:var(--text-muted); margin-top:0.1rem;">
                Class: <strong>${escapeHtml(cName)}</strong> • <strong>${lCount}</strong> lessons (${floatCount} Floats, ${pinCount} Pinned/Dated Milestones)
              </div>
            </div>
            <button type="button" class="btn btn-danger btn-xs" id="btn-docx-clear-base-json" title="Remove base JSON and switch to Fresh Build mode">✕ Remove</button>
          </div>
        `;
      } else {
        jsonCardStatus.innerHTML = `
          <div style="font-size:0.79rem; color:var(--text-muted); padding:0.45rem 0.6rem; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:var(--radius-sm);">
            <strong>No JSON uploaded (Optional):</strong> Leave empty to create a brand-new curriculum JSON from your <code>.docx</code> file(s), OR upload an exported class JSON to merge into it.
          </div>
        `;
      }
    }

    const docxListEl = document.getElementById('docx-uploaded-files-list');
    if (docxListEl) {
      if (this.uploadedDocxFiles.length === 0) {
        docxListEl.innerHTML = `
          <div style="font-size:0.79rem; color:var(--text-muted); padding:0.45rem 0.6rem; background:var(--bg-surface); border:1px solid var(--border-color); border-radius:var(--radius-sm);">
            No <code>.docx</code> files added yet. Upload one or more Word curriculum documents (e.g. Semester 1 &amp; Semester 2).
          </div>
        `;
      } else {
        docxListEl.innerHTML = this.uploadedDocxFiles.map((file, idx) => {
          const kb = Math.max(1, Math.round((file.size || 0) / 1024));
          return `
            <div class="docx-file-item" data-idx="${idx}">
              <div style="display:flex; align-items:center; gap:0.5rem; min-width:0; flex:1;">
                <span class="docx-file-order-badge">${idx + 1}</span>
                <span style="font-weight:700; font-size:0.85rem; color:var(--text-main); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(file.name)}</span>
                <span style="font-size:0.75rem; color:var(--text-muted); flex-shrink:0;">(${kb} KB)</span>
              </div>
              <div style="display:flex; align-items:center; gap:0.25rem; flex-shrink:0;">
                <button type="button" class="btn btn-secondary btn-xs btn-docx-file-move" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled style="opacity:0.35;"' : ''} title="Move earlier">▲</button>
                <button type="button" class="btn btn-secondary btn-xs btn-docx-file-move" data-idx="${idx}" data-dir="1" ${idx === this.uploadedDocxFiles.length - 1 ? 'disabled style="opacity:0.35;"' : ''} title="Move later">▼</button>
                <button type="button" class="btn btn-danger btn-xs btn-docx-file-remove" data-idx="${idx}" title="Remove file">✕</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }

    // Sync parsing option controls
    const tidyChk = document.getElementById('docx-opt-tidy-classwork');
    if (tidyChk) tidyChk.checked = this.parseOptions.tidyClasswork;
    const mdChk = document.getElementById('docx-opt-markdown-links');
    if (mdChk) mdChk.checked = this.parseOptions.preserveMarkdownLinks;
    const bpChk = document.getElementById('docx-opt-strip-boilerplate');
    if (bpChk) bpChk.checked = this.parseOptions.stripBoilerplate;
    const bpInput = document.getElementById('docx-opt-boilerplate-pattern');
    if (bpInput) {
      bpInput.value = this.parseOptions.boilerplatePattern;
      bpInput.disabled = !this.parseOptions.stripBoilerplate;
    }

    const parseBtn = document.getElementById('btn-docx-step1-parse');
    if (parseBtn) {
      parseBtn.disabled = (this.uploadedDocxFiles.length === 0);
      parseBtn.style.opacity = (this.uploadedDocxFiles.length === 0) ? '0.55' : '1';
    }
  },

  handleBaseJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = JSON.parse(ev.target.result);
        const normalized = LessonUI.normalizeUploadedCurriculumJSON(raw);
        if (!normalized || !Array.isArray(normalized.lessons)) {
          alert('❌ Unrecognized JSON file. Please upload a Curriculum JSON exported from "3. Curriculum & Lessons → Export".');
          return;
        }
        this.uploadedBaseJson = normalized;
        this.uploadedBaseJsonFileName = file.name;
        this.maxReachedStep = 1;
        this.renderStepperHeader();
        this.renderStep1();
        showToastNotification(`✓ Loaded base sequence "${normalized.classInfo?.name || file.name}" (${normalized.lessons.length} lessons)`);
      } catch (err) {
        alert('❌ Could not parse JSON file.');
      }
    };
    reader.readAsText(file);
  },

  addDocxFiles(fileList) {
    if (!fileList || fileList.length === 0) return;
    let added = 0;
    Array.from(fileList).forEach(file => {
      if (!file || !file.name) return;
      if (!/\.docx$/i.test(file.name)) {
        showToastNotification(`⚠️ Skipped "${file.name}" — please upload .docx Word files.`);
        return;
      }
      const dup = this.uploadedDocxFiles.some(f => f.name === file.name && f.size === file.size);
      if (!dup) {
        this.uploadedDocxFiles.push(file);
        added++;
      }
    });
    if (added > 0) {
      if (this.uploadedDocxFiles.length > 1 && added > 1) {
        this.uploadedDocxFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      }
      this.maxReachedStep = 1;
      this.renderStepperHeader();
      this.renderStep1();
    }
  },

  async executeParseStep1() {
    if (this.uploadedDocxFiles.length === 0) {
      alert('Please upload at least one .docx curriculum document first.');
      return;
    }

    this.parseOptions.tidyClasswork = document.getElementById('docx-opt-tidy-classwork')?.checked ?? true;
    this.parseOptions.preserveMarkdownLinks = document.getElementById('docx-opt-markdown-links')?.checked ?? false;
    this.parseOptions.stripBoilerplate = document.getElementById('docx-opt-strip-boilerplate')?.checked ?? true;
    this.parseOptions.boilerplatePattern = document.getElementById('docx-opt-boilerplate-pattern')?.value ?? 'Complete notes in your notebook';

    const btn = document.getElementById('btn-docx-step1-parse');
    const origText = btn ? btn.textContent : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Parsing .docx XML Tables...';
    }

    try {
      this.extractedDocs = [];
      for (const file of this.uploadedDocxFiles) {
        const docData = await parseDocxBuffer(file, file.name);
        this.extractedDocs.push(docData);
      }

      this.parsedResult = parseCurriculumDocuments(this.extractedDocs, {
        ...this.parseOptions,
        includeTeacherNotes: true // Always extract teacherNotes onto lesson.teacherNotes; mergeFieldSelection controls whether content is included!
      });

      if (this.parsedResult.lessons.length === 0) {
        alert('No curriculum lessons were detected in the uploaded .docx table(s). Check that the document contains structured lesson rows (Topic / Learning Intentions / Success Criteria / Lesson Plan).');
        return;
      }

      this.unitOverrides = {};
      this.showWarningsDrawer = false;
      this.showUnitOverridesDrawer = false;
      this.step2SubTab = 'primary';

      // Set default export metadata
      if (this.isEnrichMode) {
        const ci = this.uploadedBaseJson.classInfo || {};
        this.exportMeta = {
          className: ci.name || this.parsedResult.inferredClassName || 'Enriched Class',
          academicYear: this.uploadedBaseJson.academicYear || this.parsedResult.inferredYear || state.academicYear,
          color: ci.color || '#3b82f6',
          details: ci.details || ''
        };
        this.recomputeEnrichMatches();
      } else {
        this.exportMeta = {
          className: this.parsedResult.inferredClassName || 'Imported Class',
          academicYear: this.parsedResult.inferredYear || state.academicYear,
          color: '#3b82f6',
          details: ''
        };
        this.enrichMatchResult = null;
      }

      this.maxReachedStep = 2;
      this.goToStep(2);
    } catch (err) {
      console.error('[DocxImportUI Parse Error]', err);
      alert(`❌ Failed to parse .docx file: ${err.message || err}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origText || 'Parse Documents & Choose What to Merge →';
      }
    }
  },

  // =========================================================================
  // STEP 2: Pick What to Merge / Include & Match Lessons
  // =========================================================================
  refreshDiagnosticsCounts() {
    if (!this.parsedResult) return;
    const lessons = this.parsedResult.lessons;
    const unitsSet = new Set(lessons.filter(l => l.included).map(l => l.unit));
    this.parsedResult.diagnostics.unitCount = this.parsedResult.units.length;
    this.parsedResult.diagnostics.activeUnitCount = unitsSet.size;
    this.parsedResult.diagnostics.totalLessons = lessons.length;
    this.parsedResult.diagnostics.includedLessons = lessons.filter(l => l.included).length;
    this.parsedResult.diagnostics.revisionCount = lessons.filter(l => l.included && l.isRevision).length;
    this.parsedResult.diagnostics.testCount = lessons.filter(l => l.included && l.isTestMilestone).length;
  },

  recomputeEnrichMatches() {
    if (!this.parsedResult || !this.isEnrichMode) return;
    this.enrichMatchResult = matchLessonsToExistingSequence(
      this.uploadedBaseJson.lessons,
      this.parsedResult.lessons,
      { unitOverrides: this.unitOverrides }
    );
  },

  renderStep2() {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('docx-step2-container');
    if (!container || !this.parsedResult) return;

    // Capture current scroll positions before re-rendering Step 2 DOM
    const prevTableWrap = container.querySelector('.docx-reconcile-table-wrap');
    const prevTableScrollTop = prevTableWrap ? prevTableWrap.scrollTop : 0;
    const prevTableScrollLeft = prevTableWrap ? prevTableWrap.scrollLeft : 0;
    const prevWarningsEl = container.querySelector('.docx-warnings-drawer');
    const prevWarningsScrollTop = prevWarningsEl ? prevWarningsEl.scrollTop : 0;
    const prevWinScrollX = (typeof window !== 'undefined' && typeof window.scrollX === 'number') ? window.scrollX : 0;
    const prevWinScrollY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;

    this.refreshDiagnosticsCounts();
    const d = this.parsedResult.diagnostics;
    const mf = this.mergeFieldSelection;

    const warnBtnHtml = d.warningCount > 0
      ? `<button type="button" class="btn btn-warning btn-xs" id="btn-docx-toggle-warnings" style="font-weight:700;">⚠️ ${d.warningCount} Parse Warning${d.warningCount !== 1 ? 's' : ''} ${this.showWarningsDrawer ? '▲' : '▼'}</button>`
      : `<span class="docx-diag-pill ok">✓ 0 Parse Warnings</span>`;

    const warningsDrawerHtml = (this.showWarningsDrawer && d.warningCount > 0) ? `
      <div class="docx-warnings-drawer">
        ${d.warnings.map(w => `
          <div class="docx-warning-row">
            <div>
              <strong>${escapeHtml(w.title)}</strong>
              <span style="font-size:0.74rem; color:var(--text-muted);">(${escapeHtml(w.unit)})</span>
              — <span style="color:var(--warning-text, #b87320);">${escapeHtml(w.messages.join('; '))}</span>
            </div>
          </div>
        `).join('')}
      </div>
    ` : '';

    // Field Selection Card ("Pick what you want to merge / extract")
    const fieldPickerHtml = `
      <div class="card" style="padding:1rem 1.15rem; margin-bottom:1rem; background:var(--bg-subtle);">
        <div style="font-weight:800; font-size:0.92rem; color:var(--primary); margin-bottom:0.55rem;">
          ${this.isEnrichMode ? '1. Pick Which .docx Fields to Merge into Your JSON Sequence' : '1. Pick Which .docx Fields to Include in Your New JSON'}
        </div>
        <div style="display:flex; gap:1.15rem; flex-wrap:wrap; align-items:center; margin-bottom:0.65rem;">
          <label style="display:flex; align-items:center; gap:0.4rem; font-size:0.84rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="chk-merge-field-li" ${mf.learningIntentions ? 'checked' : ''}>
            <span>🎯 Learning Intentions</span>
          </label>
          <label style="display:flex; align-items:center; gap:0.4rem; font-size:0.84rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="chk-merge-field-sc" ${mf.successCriteria ? 'checked' : ''}>
            <span>✅ Success Criteria</span>
          </label>
          <label style="display:flex; align-items:center; gap:0.4rem; font-size:0.84rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="chk-merge-field-cw" ${mf.classwork ? 'checked' : ''}>
            <span>📚 Classwork &amp; Homework Tasks</span>
          </label>
          <label style="display:flex; align-items:center; gap:0.4rem; font-size:0.84rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="chk-merge-field-notes" ${mf.teacherNotes ? 'checked' : ''}>
            <span>📝 Teacher Notes (Col 2)</span>
          </label>
        </div>

        ${this.isEnrichMode ? `
          <div style="display:flex; gap:1rem; flex-wrap:wrap; align-items:center; padding-top:0.55rem; border-top:1px solid var(--border-color);">
            <div style="display:flex; align-items:center; gap:0.45rem;">
              <span style="font-size:0.8rem; font-weight:700; color:var(--text-muted);">When Existing JSON Already Has Data:</span>
              <select id="sel-merge-fill-mode" class="form-control" style="width:auto; font-size:0.81rem; padding:0.25rem 0.55rem;">
                <option value="overwrite" ${mf.fillMode === 'overwrite' ? 'selected' : ''}>Overwrite selected fields with .docx values</option>
                <option value="fill_empty" ${mf.fillMode === 'fill_empty' ? 'selected' : ''}>Only fill fields that are empty in my JSON</option>
              </select>
            </div>
            <label style="display:flex; align-items:center; gap:0.4rem; font-size:0.82rem; font-weight:600; cursor:pointer; margin:0;">
              <input type="checkbox" id="chk-merge-overwrite-titles" ${mf.overwriteTitles ? 'checked' : ''}>
              <span>Also overwrite my JSON lesson titles with .docx titles</span>
            </label>
          </div>
        ` : `
          <div style="display:flex; gap:1rem; flex-wrap:wrap; align-items:center; padding-top:0.55rem; border-top:1px solid var(--border-color);">
            <span style="font-size:0.8rem; font-weight:700; color:var(--text-muted);">Lesson Title Style:</span>
            <select id="sel-fresh-title-style" class="form-control" style="width:auto; font-size:0.81rem; padding:0.25rem 0.55rem;">
              <option value="full" ${this.parseOptions.titleStyle === 'full' ? 'selected' : ''}>Full Lesson Title (e.g. "Order of Operations - 1C")</option>
              <option value="shortCode" ${this.parseOptions.titleStyle === 'shortCode' ? 'selected' : ''}>Short Exercise Code if available (e.g. "1C", "1AB")</option>
            </select>
          </div>
        `}
      </div>
    `;

    // Main body of Step 2: either Enrich Reconciliation Table (+ subtab to filter .docx units) OR Fresh Unit/Lesson Selection Tree
    let bodyWorkspaceHtml = '';
    if (this.isEnrichMode) {
      if (!this.enrichMatchResult) this.recomputeEnrichMatches();
      const stats = this.enrichMatchResult.stats;

      const subTabsHtml = `
        <div style="display:flex; gap:0.5rem; margin-bottom:0.75rem; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${this.step2SubTab === 'primary' ? 'btn-primary' : 'btn-secondary'}" id="btn-step2-subtab-primary">
            🔗 2. Match Lessons to JSON (${stats.exactCount + stats.fuzzyCount + (stats.chronologicalCount || 0)} Matched • ${stats.floatCount} Floats Preserved)
          </button>
          <button type="button" class="btn btn-sm ${this.step2SubTab === 'units' ? 'btn-primary' : 'btn-secondary'}" id="btn-step2-subtab-units">
            🌳 Filter .docx Units &amp; Lessons (${d.includedLessons}/${d.totalLessons} Included)
          </button>
        </div>
      `;

      bodyWorkspaceHtml = subTabsHtml + (this.step2SubTab === 'units'
        ? this.buildUnitChecklistHtml()
        : this.buildEnrichMappingTableHtml());
    } else {
      bodyWorkspaceHtml = `
        <div style="font-weight:800; font-size:0.92rem; color:var(--primary); margin-bottom:0.55rem;">
          2. Select Which Units &amp; Lessons to Include (${d.includedLessons} of ${d.totalLessons} selected)
        </div>
        ${this.buildUnitChecklistHtml()}
      `;
    }

    container.innerHTML = `
      <div class="docx-diagnostics-bar">
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            <span class="docx-diag-pill"><strong>${d.unitCount}</strong> .docx Units</span>
            <span class="docx-diag-pill"><strong>${d.includedLessons}</strong> / ${d.totalLessons} .docx Lessons Active</span>
            <span class="docx-diag-pill">⭐ <strong>${d.revisionCount}</strong> Revisions</span>
            <span class="docx-diag-pill">🎯 <strong>${d.testCount}</strong> Tests</span>
            <span class="docx-diag-pill muted">⏭️ <strong>${d.optionalBankRowCount + d.ignoredRowCount}</strong> Skipped / Optional Rows</span>
          </div>
          <div>${warnBtnHtml}</div>
        </div>
        ${warningsDrawerHtml}
      </div>

      ${fieldPickerHtml}
      ${bodyWorkspaceHtml}

      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.25rem; padding-top:1rem; border-top:1px solid var(--border-color); flex-wrap:wrap; gap:0.5rem;">
        <button type="button" class="btn btn-secondary" id="btn-docx-back-to-1">← Back to Uploads</button>
        <button type="button" class="btn btn-primary" id="btn-docx-build-review">Build &amp; Review Resulting Sequence →</button>
      </div>
    `;

    // Restore Step 2 inner container and window scroll positions
    const nextTableWrap = container.querySelector('.docx-reconcile-table-wrap');
    if (nextTableWrap) {
      nextTableWrap.scrollTop = prevTableScrollTop;
      nextTableWrap.scrollLeft = prevTableScrollLeft;
    }
    const nextWarningsEl = container.querySelector('.docx-warnings-drawer');
    if (nextWarningsEl) {
      nextWarningsEl.scrollTop = prevWarningsScrollTop;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && (window.scrollY !== prevWinScrollY || window.scrollX !== prevWinScrollX)) {
      window.scrollTo(prevWinScrollX, prevWinScrollY);
    }
  },

  buildUnitChecklistHtml() {
    const lessons = this.parsedResult.lessons;
    const groupsHtml = this.parsedResult.units.map((unitObj, uIdx) => {
      const unitLessons = lessons.filter(l => l.unit === unitObj.name);
      const checkedCount = unitLessons.filter(l => l.included).length;
      const allChecked = unitLessons.length > 0 && checkedCount === unitLessons.length;

      return `
        <div class="docx-tree-unit-group">
          <div class="docx-tree-unit-header">
            <label style="display:flex; align-items:center; gap:0.5rem; cursor:pointer; margin:0; flex:1;">
              <input type="checkbox" class="chk-docx-tree-unit" data-unit-idx="${uIdx}" ${allChecked ? 'checked' : ''}>
              <span style="font-weight:800; font-size:0.88rem; color:var(--primary);">${escapeHtml(unitObj.name)}</span>
              ${unitObj.isOptionalUnit ? `<span class="tag tag-float" style="font-size:0.68rem;">Optional Unit (Excluded by default)</span>` : ''}
            </label>
            <span style="font-size:0.76rem; font-weight:700; color:var(--text-muted);">${checkedCount} / ${unitLessons.length} Lessons</span>
          </div>
          <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap:0.35rem; padding:0.55rem;">
            ${unitLessons.map(lesson => {
              let badges = '';
              if (lesson.isRevision) badges += `<span class="tag tag-revision" style="font-size:0.65rem; padding:0.05rem 0.35rem;">⭐ Rev</span> `;
              if (lesson.isTestMilestone) badges += `<span class="tag tag-test" style="font-size:0.65rem; padding:0.05rem 0.35rem;">🎯 Test</span> `;
              return `
                <label class="docx-unit-lesson-check-card ${!lesson.included ? 'excluded' : ''}">
                  <input type="checkbox" class="chk-docx-tree-lesson" data-import-id="${escapeHtml(lesson.importId)}" ${lesson.included ? 'checked' : ''}>
                  <span style="flex:1; min-width:0; font-size:0.81rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(lesson.rawTitle)}">${escapeHtml(lesson.rawTitle)}</span>
                  ${badges}
                </label>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    return `<div style="display:flex; flex-direction:column; gap:0.65rem;">${groupsHtml}</div>`;
  },

  buildEnrichMappingTableHtml() {
    const { mappings, stats } = this.enrichMatchResult;
    const baseLessons = this.uploadedBaseJson.lessons;
    const includedDocx = this.parsedResult.lessons.filter(l => l.included);
    const existingUnits = [...new Set(baseLessons.filter(l => !l.isFloat).map(l => (l.unit || 'General Curriculum').trim()))];
    const docxUnits = [...new Set(includedDocx.map(l => l.unit))];

    const docxByUnit = new Map();
    includedDocx.forEach(d => {
      if (!docxByUnit.has(d.unit)) docxByUnit.set(d.unit, []);
      docxByUnit.get(d.unit).push(d);
    });

    const unitOverridesHtml = this.showUnitOverridesDrawer ? `
      <div class="docx-unit-overrides-box" style="margin-bottom:0.65rem;">
        <div style="font-size:0.79rem; color:var(--text-muted); margin-bottom:0.5rem;">
          Did you rename a unit in your JSON (e.g. <strong>Algebra B</strong> ↔ <strong>Algebra Part 2</strong>)? Pair them below and click <strong>Re-run Auto-Match</strong>:
        </div>
        <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap:0.5rem; margin-bottom:0.6rem;">
          ${existingUnits.map(exU => {
            const cur = this.unitOverrides[exU] || '';
            return `
              <div style="display:flex; align-items:center; gap:0.4rem; background:var(--bg-surface); padding:0.35rem 0.55rem; border-radius:var(--radius-sm); border:1px solid var(--border-color);">
                <span style="font-size:0.78rem; font-weight:700; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeHtml(exU)}">${escapeHtml(exU)}</span>
                <span style="color:var(--text-muted);">↔</span>
                <select class="form-control sel-docx-unit-override" data-ex-unit="${escapeHtml(exU)}" style="width:auto; max-width:165px; font-size:0.76rem; padding:0.2rem 0.4rem;">
                  <option value="">(Auto-Detect)</option>
                  ${docxUnits.map(du => `<option value="${escapeHtml(du)}" ${cur === du ? 'selected' : ''}>${escapeHtml(du)}</option>`).join('')}
                </select>
              </div>
            `;
          }).join('')}
        </div>
        <button type="button" class="btn btn-primary btn-xs" id="btn-docx-rerun-automatch">🔄 Re-run Auto-Match</button>
      </div>
    ` : '';

    const rowsHtml = mappings.map((m, idx) => {
      const ex = m.existingLesson;
      let exBadges = '';
      if (ex.isPinned) exBadges += `<span class="tag tag-pinned" style="font-size:0.66rem; padding:0.05rem 0.4rem;">📌 Pinned${ex.pinnedDate ? `: ${escapeHtml(ex.pinnedDate)}` : ''}</span> `;
      if (ex.isTestMilestone) exBadges += `<span class="tag tag-test" style="font-size:0.66rem; padding:0.05rem 0.4rem;">🎯 Test${ex.testDate ? `: ${escapeHtml(ex.testDate)}` : ''}</span> `;
      if (ex.isRevision) exBadges += `<span class="tag tag-revision" style="font-size:0.66rem; padding:0.05rem 0.4rem;">⭐ Rev</span> `;

      if (m.isFloatPreserved) {
        return `
          <tr class="docx-map-row is-float-row">
            <td style="width:42px; text-align:center; font-weight:700; color:var(--text-muted);">${idx + 1}</td>
            <td>
              <div style="font-weight:700; font-size:0.84rem;">${escapeHtml(ex.title)}</div>
              <div style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(ex.unit || 'General Curriculum')}</div>
            </td>
            <td style="text-align:center;"><span class="tag tag-float" style="font-size:0.7rem;">🎈 Float Preserved</span></td>
            <td style="font-size:0.78rem; color:var(--text-muted); font-style:italic;"> Kept untouched in sequence (Float lessons are not in .docx).</td>
          </tr>
        `;
      }

      let confBadge = `<span class="docx-conf-badge unmatched">— Unmatched</span>`;
      if (m.confidence === 'exact') confBadge = `<span class="docx-conf-badge exact" title="${escapeHtml(m.reason || '')}">✓ Exact</span>`;
      else if (m.confidence === 'fuzzy') confBadge = `<span class="docx-conf-badge fuzzy" title="${escapeHtml(m.reason || '')}">~ Fuzzy</span>`;
      else if (m.confidence === 'chronological') confBadge = `<span class="docx-conf-badge chronological" title="${escapeHtml(m.reason || '')}">⏱️ Chrono</span>`;
      else if (m.confidence === 'manual') confBadge = `<span class="docx-conf-badge manual">✎ Manual</span>`;

      let optsHtml = `<option value="">— Do Not Merge (Keep Existing JSON Lesson As-Is) —</option>`;
      docxByUnit.forEach((uList, uName) => {
        optsHtml += `<optgroup label="${escapeHtml(uName)}">`;
        uList.forEach(d => {
          const sel = (d.importId === m.matchedDocxId) ? 'selected' : '';
          optsHtml += `<option value="${escapeHtml(d.importId)}" ${sel}>${escapeHtml(d.rawTitle)}</option>`;
        });
        optsHtml += `</optgroup>`;
      });

      return `
        <tr class="docx-map-row">
          <td style="width:42px; text-align:center; font-weight:700; color:var(--text-muted);">${idx + 1}</td>
          <td>
            <div style="font-weight:700; font-size:0.84rem; color:var(--text-main);">${escapeHtml(ex.title)}</div>
            <div style="font-size:0.72rem; color:var(--text-muted); display:flex; align-items:center; gap:0.3rem; flex-wrap:wrap; margin-top:2px;">
              <span>${escapeHtml(ex.unit || 'General Curriculum')}</span>
              ${exBadges}
            </div>
          </td>
          <td style="text-align:center; white-space:nowrap;">${confBadge}</td>
          <td>
            <select class="form-control sel-docx-enrich-match" data-ex-idx="${idx}" style="font-size:0.81rem; padding:0.3rem 0.55rem;">
              ${optsHtml}
            </select>
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.5rem;">
        <div style="font-size:0.8rem; color:var(--text-muted); display:flex; gap:0.85rem; flex-wrap:wrap;">
          <span><strong>✓ Exact:</strong> ${stats.exactCount}</span>
          <span><strong>~ Fuzzy:</strong> ${stats.fuzzyCount}</span>
          <span><strong>⏱️ Chronological:</strong> ${stats.chronologicalCount || 0}</span>
          <span><strong>— Unmatched:</strong> ${stats.unmatchedExistingCount}</span>
          <span><strong>🎈 Floats Preserved:</strong> ${stats.floatCount}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" id="btn-docx-toggle-unit-overrides" style="font-weight:700;">
          🔀 Rename / Pair Units ${this.showUnitOverridesDrawer ? '▲' : '▼'}
        </button>
      </div>
      ${unitOverridesHtml}
      <div class="docx-reconcile-table-wrap" style="max-height:460px;">
        <table class="docx-reconcile-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Your JSON Lesson (${escapeHtml(this.uploadedBaseJson.classInfo?.name || 'Existing')})</th>
              <th style="text-align:center;">Confidence</th>
              <th>Matched .docx Lesson to Merge From</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  },

  // =========================================================================
  // Build Final Sequence & Advance to STEP 3: Review Resulting Sequence
  // =========================================================================
  generateFinalReviewSequence() {
    if (!this.parsedResult) return false;
    const mf = this.mergeFieldSelection;

    // Project selected fields onto a working copy of parsed .docx lessons
    const projectedDocx = this.parsedResult.lessons.map(d => ({
      ...d,
      title: this.isEnrichMode
        ? d.rawTitle
        : (this.parseOptions.titleStyle === 'shortCode' && d.exerciseCodeInfo?.compact
            ? (d.exerciseCodeInfo.part ? `${d.exerciseCodeInfo.compact} (${d.exerciseCodeInfo.part}/${d.exerciseCodeInfo.totalParts || 2})` : d.exerciseCodeInfo.compact)
            : d.rawTitle),
      learningIntentions: mf.learningIntentions ? [...(d.learningIntentions || [])] : [],
      successCriteria: mf.successCriteria ? [...(d.successCriteria || [])] : [],
      classwork: mf.classwork ? JSON.parse(JSON.stringify(d.classwork || [])) : [],
      content: mf.teacherNotes ? (d.teacherNotes || '') : '',
      teacherNotes: mf.teacherNotes ? (d.teacherNotes || '') : ''
    }));

    if (this.isEnrichMode) {
      if (!this.enrichMatchResult) this.recomputeEnrichMatches();
      const enriched = applyEnrichmentToLessons(
        this.uploadedBaseJson.lessons,
        this.enrichMatchResult.mappings,
        projectedDocx,
        {
          fillMode: mf.fillMode,
          overwriteTitles: mf.overwriteTitles,
          includeTeacherNotes: mf.teacherNotes
        }
      );

      this.finalReviewLessons = enriched.map((lesson, idx) => {
        const mapRow = this.enrichMatchResult.mappings[idx];
        return {
          ...lesson,
          classwork: Array.isArray(lesson.classwork)
            ? lesson.classwork.map(cw => normalizeClassworkItem(cw)).filter(Boolean)
            : [],
          _wasMergedFromDocx: Boolean(mapRow && !mapRow.isFloatPreserved && mapRow.matchedDocxId),
          _mergedSourceTitle: mapRow?.matchedDocxLesson?.rawTitle || ''
        };
      });
    } else {
      const included = projectedDocx.filter(l => l.included);
      if (included.length === 0) {
        alert('Please select at least one lesson in Step 2 before continuing.');
        return false;
      }
      this.finalReviewLessons = included.map(d => ({
        title: d.title,
        unit: d.unit,
        content: d.content || '',
        learningIntentions: [...d.learningIntentions],
        successCriteria: [...d.successCriteria],
        classwork: JSON.parse(JSON.stringify(d.classwork)),
        isFloat: false,
        isRevision: Boolean(d.isRevision),
        isTestMilestone: Boolean(d.isTestMilestone),
        isPinned: false,
        _wasMergedFromDocx: true,
        _mergedSourceTitle: d.rawTitle
      }));
    }

    this.selectedReviewIndex = 0;
    this._resetStep3Scroll = true;
    return true;
  },

  renderStep3(options = {}) {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('docx-step3-container');
    if (!container) return;

    const shouldResetListScroll = Boolean(this._resetStep3Scroll);
    this._resetStep3Scroll = false;

    const prevListEl = container.querySelector('#docx-review-seq-list, .docx-unit-lesson-tree');
    const prevListScrollTop = (!shouldResetListScroll && prevListEl) ? prevListEl.scrollTop : 0;
    const prevInspectorEl = container.querySelector('#docx-review-inspector-pane');
    const prevInspectorScrollTop = (options.preserveInspectorScroll && prevInspectorEl) ? prevInspectorEl.scrollTop : 0;
    const prevWinScrollX = (typeof window !== 'undefined' && typeof window.scrollX === 'number') ? window.scrollX : 0;
    const prevWinScrollY = (typeof window !== 'undefined' && typeof window.scrollY === 'number') ? window.scrollY : 0;

    const total = this.finalReviewLessons.length;
    const mergedCount = this.finalReviewLessons.filter(l => l._wasMergedFromDocx).length;
    const floatCount = this.finalReviewLessons.filter(l => l.isFloat).length;
    const liscCount = this.finalReviewLessons.filter(l => (l.learningIntentions?.length > 0) || (l.successCriteria?.length > 0)).length;
    const taskLessonsCount = this.finalReviewLessons.filter(l => (l.classwork?.length > 0)).length;

    const listHtml = this.finalReviewLessons.map((lesson, idx) => {
      const isSelected = idx === this.selectedReviewIndex;
      let badges = '';
      if (lesson.isFloat) badges += `<span class="tag tag-float" style="font-size:0.65rem; padding:0.05rem 0.35rem;">🎈 Float</span> `;
      if (lesson.isPinned) badges += `<span class="tag tag-pinned" style="font-size:0.65rem; padding:0.05rem 0.35rem;">📌 ${escapeHtml(lesson.pinnedDate || 'Pinned')}</span> `;
      if (lesson.isTestMilestone) badges += `<span class="tag tag-test" style="font-size:0.65rem; padding:0.05rem 0.35rem;">🎯 ${escapeHtml(lesson.testDate || 'Test')}</span> `;
      if (lesson.isRevision) badges += `<span class="tag tag-revision" style="font-size:0.65rem; padding:0.05rem 0.35rem;">⭐ Rev</span> `;
      if ((lesson.learningIntentions?.length || 0) + (lesson.successCriteria?.length || 0) > 0) {
        badges += `<span class="tag" style="font-size:0.65rem; padding:0.05rem 0.35rem; background:rgba(16,185,129,0.16); color:var(--success-text, #10b981); border:1px solid rgba(16,185,129,0.35);">🎯 LI/SC</span> `;
      }
      if ((lesson.classwork?.length || 0) > 0) {
        badges += `<span class="tag" style="font-size:0.65rem; padding:0.05rem 0.35rem; background:rgba(59,130,246,0.16); color:var(--primary); border:1px solid rgba(59,130,246,0.35);">📚 ${lesson.classwork.length}</span> `;
      }

      return `
        <button type="button" class="docx-review-seq-item ${isSelected ? 'selected' : ''}" data-rev-idx="${idx}">
          <span class="docx-review-num">${idx + 1}</span>
          <div style="flex:1; min-width:0; text-align:left;">
            <div style="font-weight:700; font-size:0.84rem; color:var(--text-main); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${escapeHtml(lesson.title)}
            </div>
            <div style="font-size:0.72rem; color:var(--text-muted); display:flex; align-items:center; gap:0.25rem; flex-wrap:wrap; margin-top:2px;">
              <span>${escapeHtml(lesson.unit || 'General Curriculum')}</span>
              ${badges}
            </div>
          </div>
        </button>
      `;
    }).join('');

    container.innerHTML = `
      <div class="docx-diagnostics-bar" style="margin-bottom:0.85rem;">
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.5rem;">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            <span class="docx-diag-pill"><strong>${total}</strong> Total Lessons in Resulting Sequence</span>
            <span class="docx-diag-pill ok">✓ <strong>${mergedCount}</strong> ${this.isEnrichMode ? 'Enriched from .docx' : 'Built from .docx'}</span>
            ${floatCount > 0 ? `<span class="docx-diag-pill">🎈 <strong>${floatCount}</strong> Floats Intact</span>` : ''}
            <span class="docx-diag-pill">🎯 <strong>${liscCount}</strong> with LI &amp; SC</span>
            <span class="docx-diag-pill">📚 <strong>${taskLessonsCount}</strong> with Tasks</span>
          </div>
          <span style="font-size:0.78rem; color:var(--text-muted); font-weight:600;">Click any lesson below to inspect or fine-tune before exporting</span>
        </div>
      </div>

      <div class="docx-tree-workspace" style="min-height:460px;">
        <div id="docx-review-seq-list" class="docx-unit-lesson-tree" style="max-height:500px; gap:0.3rem;">
          ${listHtml}
        </div>
        <div id="docx-review-inspector-pane" class="docx-inline-inspector" style="max-height:500px;">
          <!-- Rendered by renderReviewInspectorPane -->
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:1.25rem; padding-top:1rem; border-top:1px solid var(--border-color); flex-wrap:wrap; gap:0.5rem;">
        <button type="button" class="btn btn-secondary" id="btn-docx-back-to-2">← Back to Selection &amp; Matching</button>
        <button type="button" class="btn btn-primary" id="btn-docx-go-to-export">Continue to Export JSON →</button>
      </div>
    `;

    this.renderReviewInspectorPane();

    // Restore Step 3 left sequence list, inspector (when editing same lesson), and window scroll positions
    const nextListEl = container.querySelector('#docx-review-seq-list');
    if (nextListEl) {
      nextListEl.scrollTop = prevListScrollTop;
    }
    if (options.preserveInspectorScroll) {
      const nextInspectorEl = container.querySelector('#docx-review-inspector-pane');
      if (nextInspectorEl) nextInspectorEl.scrollTop = prevInspectorScrollTop;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && (window.scrollY !== prevWinScrollY || window.scrollX !== prevWinScrollX)) {
      window.scrollTo(prevWinScrollX, prevWinScrollY);
    }
  },

  renderReviewInspectorPane() {
    const pane = document.getElementById('docx-review-inspector-pane');
    if (!pane) return;
    const lesson = this.finalReviewLessons[this.selectedReviewIndex];
    if (!lesson) {
      pane.innerHTML = `<div style="padding:2rem; text-align:center; color:var(--text-muted);">Select a lesson on the left to review it.</div>`;
      return;
    }

    let preservedNotice = '';
    if (lesson.isFloat || lesson.isPinned || lesson.testDate) {
      const parts = [];
      if (lesson.isFloat) parts.push('🎈 Float Lesson');
      if (lesson.isPinned) parts.push(`📌 Pinned (${lesson.pinnedDate || lesson.pinnedSlotKey})`);
      if (lesson.testDate) parts.push(`🎯 Test Date (${lesson.testDate})`);
      preservedNotice = `<div style="font-size:0.76rem; font-weight:700; color:var(--success-text, #10b981); background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.3); padding:0.35rem 0.65rem; border-radius:var(--radius-sm); margin-bottom:0.65rem;">🔒 Preserved from your JSON: ${escapeHtml(parts.join(' • '))}</div>`;
    }

    const liText = (lesson.learningIntentions || []).join('\n');
    const scText = (lesson.successCriteria || []).join('\n');
    const cwRowsHtml = (lesson.classwork || []).map((cw, idx) => `
      <div class="docx-insp-cw-row" data-cw-idx="${idx}">
        <input type="text" class="form-control rev-cw-type" list="classwork-type-suggestions" value="${escapeHtml(cw.type || 'Task')}" placeholder="Type">
        <input type="text" class="form-control rev-cw-work" value="${escapeHtml(cw.work || '')}" placeholder="Task / Questions">
        <input type="text" class="form-control rev-cw-link" value="${escapeHtml(cw.link || '')}" placeholder="URL (optional)">
        <button type="button" class="btn btn-danger btn-xs btn-rev-del-cw" data-cw-idx="${idx}" title="Remove task">✕</button>
      </div>
    `).join('');

    pane.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; padding-bottom:0.55rem; border-bottom:1px solid var(--border-color); margin-bottom:0.65rem; flex-wrap:wrap;">
        <div style="font-weight:800; font-size:0.88rem; color:var(--primary);">
          Lesson #${this.selectedReviewIndex + 1} ${lesson._mergedSourceTitle ? `<span style="font-weight:500; font-size:0.76rem; color:var(--text-muted);">(Merged from: ${escapeHtml(lesson._mergedSourceTitle)})</span>` : ''}
        </div>
        <div style="display:flex; gap:0.65rem; align-items:center;">
          <label style="display:flex; align-items:center; gap:0.3rem; font-size:0.8rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="rev-insp-revision" ${lesson.isRevision ? 'checked' : ''} ${lesson.isFloat ? 'disabled' : ''}>
            <span>⭐ Revision</span>
          </label>
          <label style="display:flex; align-items:center; gap:0.3rem; font-size:0.8rem; font-weight:700; cursor:pointer; margin:0;">
            <input type="checkbox" id="rev-insp-test" ${lesson.isTestMilestone ? 'checked' : ''} ${lesson.isFloat ? 'disabled' : ''}>
            <span>🎯 Test Milestone</span>
          </label>
        </div>
      </div>

      ${preservedNotice}

      <div class="grid-2" style="gap:0.65rem; margin-bottom:0.65rem;">
        <div>
          <label class="form-label" style="font-size:0.78rem; margin-bottom:0.2rem;">Final Lesson Title</label>
          <input type="text" id="rev-insp-title" class="form-control" value="${escapeHtml(lesson.title)}" style="font-size:0.85rem; padding:0.35rem 0.6rem;">
        </div>
        <div>
          <label class="form-label" style="font-size:0.78rem; margin-bottom:0.2rem;">Unit</label>
          <input type="text" id="rev-insp-unit" class="form-control" value="${escapeHtml(lesson.unit || '')}" style="font-size:0.85rem; padding:0.35rem 0.6rem;">
        </div>
      </div>

      <div class="grid-2" style="gap:0.65rem; margin-bottom:0.65rem;">
        <div>
          <label class="form-label" style="font-size:0.78rem; margin-bottom:0.2rem; color:var(--primary);">🎯 Learning Intentions (1 per line)</label>
          <textarea id="rev-insp-li" class="form-control" rows="3" style="font-size:0.82rem; padding:0.4rem 0.6rem;">${escapeHtml(liText)}</textarea>
        </div>
        <div>
          <label class="form-label" style="font-size:0.78rem; margin-bottom:0.2rem; color:var(--primary);">✅ Success Criteria (1 per line)</label>
          <textarea id="rev-insp-sc" class="form-control" rows="3" style="font-size:0.82rem; padding:0.4rem 0.6rem;">${escapeHtml(scText)}</textarea>
        </div>
      </div>

      <div style="margin-bottom:0.65rem;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.3rem;">
          <label class="form-label" style="font-size:0.78rem; margin:0; color:var(--primary);">📚 Classwork &amp; Homework Tasks (${(lesson.classwork || []).length})</label>
          <button type="button" class="btn btn-secondary btn-xs" id="btn-rev-add-cw">+ Add Task</button>
        </div>
        <div id="rev-insp-cw-list" style="display:flex; flex-direction:column; gap:0.35rem;">
          ${cwRowsHtml || `<div style="font-size:0.78rem; color:var(--text-muted); font-style:italic;">No classwork items on this lesson.</div>`}
        </div>
      </div>

      <div>
        <label class="form-label" style="font-size:0.78rem; margin-bottom:0.2rem;">📝 Teaching Notes / Content</label>
        <textarea id="rev-insp-content" class="form-control" rows="2" style="font-size:0.82rem; padding:0.4rem 0.6rem;">${escapeHtml(lesson.content || '')}</textarea>
      </div>
    `;
  },

  saveReviewInspectorEditsFromDOM() {
    const lesson = this.finalReviewLessons[this.selectedReviewIndex];
    if (!lesson || typeof document === 'undefined') return;
    const titleEl = document.getElementById('rev-insp-title');
    if (!titleEl) return;

    lesson.title = titleEl.value.trim() || lesson.title || 'Untitled Lesson';
    const unitEl = document.getElementById('rev-insp-unit');
    if (unitEl && unitEl.value.trim()) lesson.unit = unitEl.value.trim();

    const revEl = document.getElementById('rev-insp-revision');
    const testEl = document.getElementById('rev-insp-test');
    if (revEl && !lesson.isFloat) lesson.isRevision = revEl.checked;
    if (testEl && !lesson.isFloat) lesson.isTestMilestone = testEl.checked;

    const liEl = document.getElementById('rev-insp-li');
    const scEl = document.getElementById('rev-insp-sc');
    const contentEl = document.getElementById('rev-insp-content');
    if (liEl) lesson.learningIntentions = liEl.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (scEl) lesson.successCriteria = scEl.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (contentEl) lesson.content = contentEl.value;

    const cwRows = document.querySelectorAll('#rev-insp-cw-list .docx-insp-cw-row');
    if (document.getElementById('rev-insp-cw-list')) {
      const nextCw = [];
      cwRows.forEach(row => {
        const t = row.querySelector('.rev-cw-type')?.value?.trim() || 'Task';
        const w = row.querySelector('.rev-cw-work')?.value?.trim() || '';
        const l = row.querySelector('.rev-cw-link')?.value?.trim() || '';
        if (w || l) nextCw.push({ type: t, work: w, link: l });
      });
      lesson.classwork = nextCw;
    }
  },

  // =========================================================================
  // STEP 4: Export Final JSON & Return to Main Planner
  // =========================================================================
  renderStep4() {
    const container = document.getElementById('docx-step4-container');
    if (!container) return;

    const units = [...new Set(this.finalReviewLessons.map(l => (l.unit || 'General Curriculum').trim()))];
    const total = this.finalReviewLessons.length;
    const liscCount = this.finalReviewLessons.filter(l => (l.learningIntentions?.length > 0) || (l.successCriteria?.length > 0)).length;
    const cwCount = this.finalReviewLessons.reduce((acc, l) => acc + (l.classwork?.length || 0), 0);

    container.innerHTML = `
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap:0.85rem; margin-bottom:1.25rem;">
        <div class="docx-summary-stat-card"><div class="num">${units.length}</div><div class="lbl">Units in JSON</div></div>
        <div class="docx-summary-stat-card"><div class="num">${total}</div><div class="lbl">Total Lessons</div></div>
        <div class="docx-summary-stat-card"><div class="num">${liscCount}</div><div class="lbl">Lessons with LI &amp; SC</div></div>
        <div class="docx-summary-stat-card"><div class="num">${cwCount}</div><div class="lbl">Classwork Tasks</div></div>
      </div>

      <div class="card" style="background:var(--bg-subtle); padding:1.15rem 1.25rem; margin-bottom:1.25rem;">
        <div style="font-weight:800; font-size:0.95rem; color:var(--primary); margin-bottom:0.65rem;">JSON Metadata Header</div>
        <div class="grid-2" style="gap:0.85rem;">
          <div>
            <label class="form-label" style="font-size:0.8rem;">Class Name (in JSON)</label>
            <input type="text" id="docx-export-class-name" class="form-control" value="${escapeHtml(this.exportMeta.className)}" placeholder="e.g. 7MAT1">
          </div>
          <div>
            <label class="form-label" style="font-size:0.8rem;">Academic Year</label>
            <input type="number" id="docx-export-year" class="form-control" min="2020" max="2035" value="${escapeHtml(String(this.exportMeta.academicYear))}">
          </div>
        </div>

        <div style="margin-top:1.15rem; display:flex; align-items:center; gap:0.85rem; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" id="btn-docx-download-final-json" style="font-size:0.95rem; padding:0.65rem 1.35rem; font-weight:800;">
            📥 Download Curriculum JSON (.json)
          </button>
          <span style="font-size:0.8rem; color:var(--text-muted);">
            Saves a <code>timetabler_curriculum_v1</code> JSON file to your computer without modifying your live planner data.
          </span>
        </div>
      </div>

      <div class="card" style="padding:1.1rem 1.25rem; border-left:4px solid var(--primary);">
        <div style="font-weight:800; font-size:0.92rem; color:var(--text-main); margin-bottom:0.4rem;">How to Import Your New JSON into the Main Planner</div>
        <ol style="margin:0 0 0.9rem 1.2rem; padding:0; font-size:0.84rem; color:var(--text-muted); line-height:1.65;">
          <li>Click <strong>📥 Download Curriculum JSON (.json)</strong> above to save your merged sequence file.</li>
          <li>Return to <strong>3. Curriculum &amp; Lessons → 📥 Import</strong> (or click the shortcut button below).</li>
          <li>Upload the downloaded <code>.json</code> file and choose <em>Replace Entire Class Curriculum</em> (or <em>Create New Class</em>) — remember to <strong>uncheck</strong> <em>"Clear old pinned/test calendar dates"</em> if you want to keep your existing pinned &amp; test dates!</li>
        </ol>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.6rem;">
          <button type="button" class="btn btn-secondary" id="btn-docx-back-to-3">← Back to Sequence Review</button>
          <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" id="btn-docx-return-planner">← Back to Curriculum &amp; Lessons</button>
            <button type="button" class="btn btn-primary" id="btn-docx-return-open-import">📥 Return &amp; Open JSON Import Modal</button>
          </div>
        </div>
      </div>
    `;
  },

  downloadFinalExportJson() {
    const nameInput = document.getElementById('docx-export-class-name');
    const yearInput = document.getElementById('docx-export-year');
    if (nameInput && nameInput.value.trim()) this.exportMeta.className = nameInput.value.trim();
    if (yearInput && !isNaN(parseInt(yearInput.value, 10))) this.exportMeta.academicYear = parseInt(yearInput.value, 10);

    const payload = buildCurriculumV1Payload(this.finalReviewLessons, {
      academicYear: this.exportMeta.academicYear,
      classInfo: {
        name: this.exportMeta.className,
        subject: this.exportMeta.className,
        color: this.exportMeta.color || '#3b82f6',
        details: this.exportMeta.details || ''
      },
      onlyIncluded: false
    });

    const safeClass = (payload.classInfo?.name || 'Class').replace(/[^a-zA-Z0-9_-]/g, '_');
    const suffix = this.isEnrichMode ? 'Enriched' : 'Docx_Built';
    const filename = `Curriculum_${safeClass}_${suffix}_${payload.academicYear}.json`;
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);

    showToastNotification(`📥 Downloaded "${filename}" (${payload.lessonCount} lessons)!`);
  },

  // =========================================================================
  // Event Delegation
  // =========================================================================
  bindEvents() {
    if (this._eventsBound || typeof document === 'undefined') return;
    this._eventsBound = true;

    document.addEventListener('click', (e) => {
      if (e.target.closest('#btn-open-docx-importer') || e.target.closest('#btn-launch-docx-from-json-modal')) {
        this.openBuilderView();
        return;
      }

      if (e.target.closest('#btn-exit-docx-builder') || e.target.closest('#btn-docx-return-planner')) {
        this.exitBuilderView(false);
        return;
      }

      if (e.target.closest('#btn-docx-return-open-import')) {
        this.exitBuilderView(true);
        return;
      }

      const stepBtn = e.target.closest('.docx-page-step-btn');
      if (stepBtn && !stepBtn.disabled) {
        const step = parseInt(stepBtn.getAttribute('data-step'), 10);
        if (step >= 1 && step <= this.maxReachedStep) {
          if (step === 3 && this.currentStep < 3) {
            if (!this.generateFinalReviewSequence()) return;
          }
          this.goToStep(step);
        }
        return;
      }

      if (e.target.closest('#btn-docx-clear-base-json')) {
        this.uploadedBaseJson = null;
        this.uploadedBaseJsonFileName = '';
        this.enrichMatchResult = null;
        this.maxReachedStep = 1;
        this.renderCurrentStep();
        return;
      }

      const moveBtn = e.target.closest('.btn-docx-file-move');
      if (moveBtn) {
        const idx = parseInt(moveBtn.getAttribute('data-idx'), 10);
        const dir = parseInt(moveBtn.getAttribute('data-dir'), 10);
        const nextIdx = idx + dir;
        if (nextIdx >= 0 && nextIdx < this.uploadedDocxFiles.length) {
          const [moved] = this.uploadedDocxFiles.splice(idx, 1);
          this.uploadedDocxFiles.splice(nextIdx, 0, moved);
          this.maxReachedStep = 1;
          this.renderCurrentStep();
        }
        return;
      }

      const removeBtn = e.target.closest('.btn-docx-file-remove');
      if (removeBtn) {
        const idx = parseInt(removeBtn.getAttribute('data-idx'), 10);
        if (idx >= 0 && idx < this.uploadedDocxFiles.length) {
          this.uploadedDocxFiles.splice(idx, 1);
          this.maxReachedStep = 1;
          this.renderCurrentStep();
        }
        return;
      }

      if (e.target.closest('#btn-docx-step1-parse')) {
        this.executeParseStep1();
        return;
      }

      // Step 2 buttons
      if (e.target.closest('#btn-docx-toggle-warnings')) {
        this.showWarningsDrawer = !this.showWarningsDrawer;
        this.renderStep2();
        return;
      }
      if (e.target.closest('#btn-step2-subtab-primary')) {
        this.step2SubTab = 'primary';
        this.renderStep2();
        return;
      }
      if (e.target.closest('#btn-step2-subtab-units')) {
        this.step2SubTab = 'units';
        this.renderStep2();
        return;
      }
      if (e.target.closest('#btn-docx-toggle-unit-overrides')) {
        this.showUnitOverridesDrawer = !this.showUnitOverridesDrawer;
        this.renderStep2();
        return;
      }
      if (e.target.closest('#btn-docx-rerun-automatch')) {
        this.recomputeEnrichMatches();
        this.renderStep2();
        showToastNotification('🔄 Re-matched lessons with unit pairings.');
        return;
      }
      if (e.target.closest('#btn-docx-back-to-1')) {
        this.goToStep(1);
        return;
      }
      if (e.target.closest('#btn-docx-build-review')) {
        if (this.generateFinalReviewSequence()) {
          this.maxReachedStep = Math.max(this.maxReachedStep, 3);
          this.goToStep(3);
        }
        return;
      }

      // Step 3 buttons
      const revItemBtn = e.target.closest('.docx-review-seq-item');
      if (revItemBtn) {
        this.saveReviewInspectorEditsFromDOM();
        this.selectedReviewIndex = parseInt(revItemBtn.getAttribute('data-rev-idx'), 10) || 0;
        this.renderStep3();
        const nextBtn = document.querySelector(`#docx-review-seq-list .docx-review-seq-item[data-rev-idx="${this.selectedReviewIndex}"]`);
        if (nextBtn && typeof nextBtn.focus === 'function') {
          try { nextBtn.focus({ preventScroll: true }); } catch (_) {}
        }
        return;
      }

      if (e.target.closest('#btn-rev-add-cw')) {
        this.saveReviewInspectorEditsFromDOM();
        const lesson = this.finalReviewLessons[this.selectedReviewIndex];
        if (lesson) {
          lesson.classwork = lesson.classwork || [];
          lesson.classwork.push({ type: 'Task', work: '', link: '' });
          this.renderReviewInspectorPane();
          const inputs = document.querySelectorAll('#rev-insp-cw-list .rev-cw-work');
          if (inputs.length > 0) inputs[inputs.length - 1].focus();
        }
        return;
      }

      const delRevCw = e.target.closest('.btn-rev-del-cw');
      if (delRevCw) {
        this.saveReviewInspectorEditsFromDOM();
        const cwIdx = parseInt(delRevCw.getAttribute('data-cw-idx'), 10);
        const lesson = this.finalReviewLessons[this.selectedReviewIndex];
        if (lesson && Array.isArray(lesson.classwork) && cwIdx >= 0) {
          lesson.classwork.splice(cwIdx, 1);
          this.renderReviewInspectorPane();
        }
        return;
      }

      if (e.target.closest('#btn-docx-back-to-2')) {
        this.saveReviewInspectorEditsFromDOM();
        this.goToStep(2);
        return;
      }

      if (e.target.closest('#btn-docx-go-to-export')) {
        this.saveReviewInspectorEditsFromDOM();
        this.maxReachedStep = 4;
        this.goToStep(4);
        return;
      }

      // Step 4 buttons
      if (e.target.closest('#btn-docx-back-to-3')) {
        this.goToStep(3);
        return;
      }
      if (e.target.closest('#btn-docx-download-final-json')) {
        this.downloadFinalExportJson();
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.id === 'input-docx-base-json') {
        if (e.target.files && e.target.files[0]) {
          this.handleBaseJsonFile(e.target.files[0]);
        }
        e.target.value = '';
        return;
      }

      if (e.target.id === 'input-docx-files') {
        this.addDocxFiles(e.target.files);
        e.target.value = '';
        return;
      }

      if (e.target.id === 'docx-opt-strip-boilerplate') {
        const bpInput = document.getElementById('docx-opt-boilerplate-pattern');
        if (bpInput) bpInput.disabled = !e.target.checked;
        return;
      }

      // Step 2 merge field checkboxes & options
      if (e.target.id === 'chk-merge-field-li') { this.mergeFieldSelection.learningIntentions = e.target.checked; return; }
      if (e.target.id === 'chk-merge-field-sc') { this.mergeFieldSelection.successCriteria = e.target.checked; return; }
      if (e.target.id === 'chk-merge-field-cw') { this.mergeFieldSelection.classwork = e.target.checked; return; }
      if (e.target.id === 'chk-merge-field-notes') { this.mergeFieldSelection.teacherNotes = e.target.checked; return; }
      if (e.target.id === 'sel-merge-fill-mode') { this.mergeFieldSelection.fillMode = e.target.value; return; }
      if (e.target.id === 'chk-merge-overwrite-titles') { this.mergeFieldSelection.overwriteTitles = e.target.checked; return; }
      if (e.target.id === 'sel-fresh-title-style') { this.parseOptions.titleStyle = e.target.value; return; }

      if (e.target.classList.contains('chk-docx-tree-unit')) {
        const uIdx = parseInt(e.target.getAttribute('data-unit-idx'), 10);
        const unitObj = this.parsedResult?.units?.[uIdx];
        if (unitObj) {
          const checked = e.target.checked;
          unitObj.included = checked;
          this.parsedResult.lessons.forEach(l => {
            if (l.unit === unitObj.name) l.included = checked;
          });
          if (this.isEnrichMode) this.recomputeEnrichMatches();
          this.renderStep2();
        }
        return;
      }

      if (e.target.classList.contains('chk-docx-tree-lesson')) {
        const importId = e.target.getAttribute('data-import-id');
        const lesson = this.parsedResult?.lessons?.find(l => l.importId === importId);
        if (lesson) {
          lesson.included = e.target.checked;
          if (this.isEnrichMode) this.recomputeEnrichMatches();
          this.renderStep2();
        }
        return;
      }

      if (e.target.classList.contains('sel-docx-unit-override')) {
        const exU = e.target.getAttribute('data-ex-unit');
        if (exU) {
          if (e.target.value) this.unitOverrides[exU] = e.target.value;
          else delete this.unitOverrides[exU];
        }
        return;
      }

      if (e.target.classList.contains('sel-docx-enrich-match')) {
        const exIdx = parseInt(e.target.getAttribute('data-ex-idx'), 10);
        const newDocxId = e.target.value || null;
        const mapRow = this.enrichMatchResult?.mappings?.[exIdx];
        if (mapRow) {
          const activeDocx = (this.parsedResult?.lessons || []).filter(l => l && l.included !== false);
          mapRow.matchedDocxId = newDocxId;
          mapRow.matchedDocxLesson = newDocxId
            ? (activeDocx.find(l => l.importId === newDocxId) || null)
            : null;
          mapRow.confidence = newDocxId ? 'manual' : 'unmatched';
          mapRow.manualUnlinked = !newDocxId;
          mapRow.reason = newDocxId ? 'Manually assigned' : 'Manually unlinked';

          const updated = newDocxId
            ? cascadeChronologicalFromAnchor(this.enrichMatchResult.mappings, activeDocx, exIdx, { unitOverrides: this.unitOverrides })
            : recomputeMappingStats(this.enrichMatchResult.mappings, activeDocx);
          this.enrichMatchResult.stats = updated.stats;
          this.enrichMatchResult.unmatchedDocxLessons = updated.unmatchedDocxLessons;

          this.renderStep2();
          const nextSelect = document.querySelector(`#docx-step2-container .sel-docx-enrich-match[data-ex-idx="${exIdx}"]`);
          if (nextSelect && typeof nextSelect.focus === 'function') {
            try { nextSelect.focus({ preventScroll: true }); } catch (_) {}
          }
        }
        return;
      }

      if (e.target.id === 'rev-insp-title' || e.target.id === 'rev-insp-unit' || e.target.id === 'rev-insp-revision' || e.target.id === 'rev-insp-test') {
        this.saveReviewInspectorEditsFromDOM();
        this.renderStep3({ preserveInspectorScroll: true });
      }
    });

    // Drag-and-drop support for both Step 1 dropzones
    document.addEventListener('dragover', (e) => {
      const dz = e.target.closest && (e.target.closest('#docx-dropzone') || e.target.closest('#docx-json-dropzone'));
      if (dz) {
        e.preventDefault();
        dz.classList.add('drag-over');
      }
    });

    document.addEventListener('dragleave', (e) => {
      const dz = e.target.closest && (e.target.closest('#docx-dropzone') || e.target.closest('#docx-json-dropzone'));
      if (dz && !dz.contains(e.relatedTarget)) {
        dz.classList.remove('drag-over');
      }
    });

    document.addEventListener('drop', (e) => {
      const docxDz = e.target.closest && e.target.closest('#docx-dropzone');
      if (docxDz) {
        e.preventDefault();
        docxDz.classList.remove('drag-over');
        if (e.dataTransfer && e.dataTransfer.files) {
          this.addDocxFiles(e.dataTransfer.files);
        }
        return;
      }
      const jsonDz = e.target.closest && e.target.closest('#docx-json-dropzone');
      if (jsonDz) {
        e.preventDefault();
        jsonDz.classList.remove('drag-over');
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          this.handleBaseJsonFile(e.dataTransfer.files[0]);
        }
      }
    });
  }
};

if (typeof window !== 'undefined') {
  window.DocxImportUI = DocxImportUI;
}
