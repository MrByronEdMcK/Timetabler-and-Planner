/**
 * Timetable and Planner - Help & Documentation (FAQ) Module
 * Central knowledge base, searchable features guide, and interactive documentation.
 */

(function(window, document) {
  'use strict';

  const HELP_TOPICS = [
    {
      id: 'interactive-tutorial',
      cat: 'all',
      title: '🎓 Hands-On Class Setup, Practice Sandbox & Power Features Tour',
      icon: '🎓',
      keywords: 'tutorial walkthrough onboarding guided tour first class week 1 setup sandbox revert existing classes power features accent theme appearance',
      summary: 'Interactive two-stage coach with a safe temporary Practice Sandbox (reverts back to your real classes anytime) or a live walkthrough alongside your existing classes.',
      details: `
        <p>Launch the interactive coach anytime from the banner at the top of this Help modal or via <strong>⚙️ Settings → Launch Interactive Tutorial</strong>:</p>
        <ul>
          <li><strong>New Users (Clean First-Class Setup):</strong> Builds one of your real classes and its first week of lessons across Views 1–5 and keeps everything you create.</li>
          <li><strong>Existing Users — Practice in a Fresh Temporary Planner (Sandbox):</strong> Temporarily snapshots your planner so you can practice creating a class &amp; Week 1 lessons on a clean canvas, with a 1-click <strong>↩️ Revert to My Planner</strong> button at any point and automatic restoration at the end.</li>
          <li><strong>Existing Users — Step Through With Existing Classes:</strong> Walks through all 5 views directly alongside your real classes, timetable, and schedule without replacing or altering anything.</li>
          <li><strong>Stage 2 — Power Features Tour:</strong> A fast 5-stop tour showcasing the <code>.docx</code> Word Curriculum Builder, Parallel Class Linking &amp; Cross-Year Transfer, 3-Pass Conflict Resolution, Lock Threshold, and Offline Backups &amp; Themes.</li>
        </ul>
      `
    },
    {
      id: 'school-terms',
      cat: 'terms',
      title: 'Australian School Terms & Term 1 "Week 0" Configuration',
      icon: '📅',
      keywords: 'term dates start end calendar 4 terms holiday leap year active duration school days week 0 mid-week',
      summary: 'Specify start and end dates for the 4 school terms (with optional Term 1 Week 0 support). Lessons are automatically scheduled only during active term dates.',
      details: `
        <p>Configure the official dates for Terms 1 through 4. The timetable rotation engine and lesson scheduler only schedule classes on weekdays falling within active term date windows.</p>
        <ul>
          <li><strong>Term 1 "Week 0" Support:</strong> If Term 1 begins mid-week (e.g. Wednesday or Thursday), tick <strong>Start with Week 0</strong> on the Term 1 card so Week 1 aligns cleanly to the first full Monday.</li>
          <li><strong>Holiday Breaks:</strong> Days between terms (autumn, winter, spring, and summer holidays) are automatically excluded.</li>
          <li><strong>Leap Years:</strong> February 29 leap days are safely handled without offset errors.</li>
          <li><strong>Duration Badges:</strong> Each term card automatically displays the calculated total teaching weeks based on your start and end dates.</li>
        </ul>
      `
    },
    {
      id: 'academic-year',
      cat: 'terms',
      title: 'Multi-Year Academic Year Switching',
      icon: '🎓',
      keywords: 'academic school year 2026 2027 switch multi-year isolation years preserve scoping',
      summary: 'Switching years displays that year\'s terms, timetable, classes, and blockout events with full data isolation.',
      details: `
        <p>Use the ◀ and ▶ buttons in View 1 to seamlessly plan ahead for upcoming academic years (e.g. 2026, 2027, 2028).</p>
        <ul>
          <li><strong>Complete Scoping:</strong> Each academic year maintains its own independent set of terms, timetable rotation grid, enrolled classes, curriculum lesson plans, and blockout events.</li>
          <li><strong>No Bleed:</strong> Changes made in 2027 will never alter or overwrite your current 2026 timetable or classes.</li>
        </ul>
      `
    },
    {
      id: 'blockout-events',
      cat: 'terms',
      title: 'Calendar Blockout Events (Carnivals, Assemblies, Holidays)',
      icon: '🚫',
      keywords: 'blockout event holiday sports carnival assembly excursion camp multi-day strike period skip push forward',
      summary: 'Add events that block out whole days or specific periods. The scheduler automatically skips these dates.',
      details: `
        <p>School events often interrupt regular classes. Calendar blockouts instruct the scheduling engine to treat those dates or periods as unavailable.</p>
        <ul>
          <li><strong>All Day vs Multiple Specific Periods:</strong> Block out an entire day (e.g. Swimming Carnival, Public Holiday) or uncheck <em>Block Entire School Day(s)</em> to select one or more specific periods (e.g. Periods 1 &amp; 2 Assembly) across single-day or multi-day spans.</li>
          <li><strong>Multi-Day Events:</strong> Select an End Date to span a multi-day school camp, exam block, or excursion across consecutive days.</li>
          <li><strong>Affected Classes:</strong> Target a blockout to specific classes (e.g. Year 10 Camp only affects Year 10) or all classes schoolwide.</li>
          <li><strong>Export &amp; Import Blockout List:</strong> Click <strong>📤 Export</strong> or <strong>📥 Import</strong> in the View 1 Blockout Events header to share school calendar blockouts via JSON. Whole-school (<em>All Classes</em>) flags are preserved, while class-specific indicators are omitted on export and marked <strong>⚠️ Assign Classes</strong> on import so each teacher can assign their own classes.</li>
          <li><strong>Add &amp; Edit Directly in Master Pacing:</strong> In View 4 (Master Pacing &amp; Calendar), click <strong>+ Add Blockout Event</strong> in the header or <strong>+ Blockout</strong> on any unlocked future day card to pre-fill that date and active class filter. Click any future blocked slot to edit it or click <strong>✕</strong> to remove it.</li>
          <li><strong>Automatic Shift:</strong> Lessons scheduled on blocked slots are pushed forward to the next available teaching slot so no curriculum sequence is lost.</li>
        </ul>
      `
    },
    {
      id: 'timetable-rotation',
      cat: 'timetable',
      title: 'Rotating Timetable Builder & Cycles',
      icon: '🔄',
      keywords: 'timetable rotation cycle week a week b 1-week 2-week 3-week 4-week daylight saving dst parity anchor cell inline',
      summary: 'Build and manage 1-Week, 2-Week (Week A/B), 3-Week, or 4-Week rotating timetable cycles.',
      details: `
        <p>Configure your school\'s bell schedule and rotating timetable cycle in View 2.</p>
        <ul>
          <li><strong>Rotation Parity:</strong> Cycle parity is anchored to Term 1 Start Date and alternates continuously across teaching weeks.</li>
          <li><strong>DST Safe:</strong> Daylight Saving Time clock shifts never desynchronize or reverse Week A / Week B parity.</li>
          <li><strong>Inline Cell Assignment:</strong> Click any cell in the grid to assign a class, period, and room inline with instant typeahead search.</li>
        </ul>
      `
    },
    {
      id: 'period-config',
      cat: 'timetable',
      title: 'Periods, Times & Bell Schedule Configuration',
      icon: '⏰',
      keywords: 'periods times bell schedule recess lunch break 12-hour 24-hour duration am pm timer sync',
      summary: 'Configure period labels, start/end times, breaks, and time formats.',
      details: `
        <p>Click "Periods & Times" in View 2 to customize your school\'s daily bell schedule.</p>
        <ul>
          <li><strong>Period Times:</strong> Define exact start and end times for Period 1 through Period 6.</li>
          <li><strong>Breaks & Recess:</strong> Add Recess, Lunch, or Homeroom intervals between periods.</li>
          <li><strong>12h / 24h Toggle:</strong> Choose between standard 12-hour (AM/PM) and 24-hour military time formats.</li>
          <li><strong>Timer Sync:</strong> Whiteboard Mode\'s lesson countdown timer automatically reads these period times.</li>
        </ul>
      `
    },
    {
      id: 'print-timetable',
      cat: 'timetable',
      title: 'Print Clean Landscape A4 Timetable',
      icon: '🖨️',
      keywords: 'print a4 landscape timetable pdf paper hardcopy clean',
      summary: 'Print a clean, professional landscape A4 timetable with room numbers and times.',
      details: `
        <p>Click "Print A4 Timetable" in View 2 to trigger a print-optimized layout that fits cleanly on standard landscape A4 paper, hiding web navigation and editing buttons.</p>
      `
    },
    {
      id: 'ordered-curriculum',
      cat: 'curriculum',
      title: 'Ordered Lesson Sequence, Batch Entry & Unit Manager',
      icon: '📚',
      keywords: 'curriculum lessons sequence units topics drag drop reorder order hover actions duplicate comma batch learning intentions success criteria',
      summary: 'Organize lesson plans into units/topics with comma-separated batch creation, LI & SC, and drag-and-drop reordering.',
      details: `
        <p>View 3 allows you to map out your full year's curriculum for each class, organized into sequential topic/unit groups.</p>
        <ul>
          <li><strong>Fast Comma-Separated Batch Entry:</strong> Enter comma-separated titles (e.g. <code>6G, 6H, 6I</code>) in the Add Lesson modal to create multiple sequential lessons in one go.</li>
          <li><strong>Learning Intentions, Success Criteria &amp; Tasks:</strong> Attach structured LI &amp; SC items, 3-field Classwork/Homework tasks (with material links), and rich teaching notes to any lesson.</li>
          <li><strong>Lesson &amp; Unit Reordering:</strong> Drag lesson cards to reorder them within or across units, or drag unit headers (and use <strong>▲ / ▼</strong> buttons) to reorder entire units.</li>
          <li><strong>Hover Controls:</strong> Hovering over any lesson card reveals quick actions to View details, Edit, Pin dates, Duplicate, Tag as Float/Revision, or Delete.</li>
        </ul>
      `
    },
    {
      id: 'float-revision-tags',
      cat: 'curriculum',
      title: '🎈 Float Lessons vs ⭐ Revision Lessons (Auto Conflict Resolution)',
      icon: '🎈',
      keywords: 'float revision buffer conflict resolution capacity deficit prune priority tag',
      summary: 'Tag lessons as Float (pruned FIRST during conflicts) or Revision (pruned SECOND during conflicts).',
      details: `
        <p>When public holidays, carnivals, or short terms cause a "capacity deficit" (more planned lessons than available timetable slots before an assessment), the scheduling engine resolves conflicts automatically using 3-pass priority:</p>
        <ul>
          <li><strong>Pass 1 — 🎈 Float Lessons:</strong> Buffer or free lessons tagged with "Float" are omitted FIRST when slots are tight.</li>
          <li><strong>Pass 2 — ⭐ Revision Lessons:</strong> Revision/practice lessons tagged with "Revision" are omitted SECOND if deficit remains.</li>
          <li><strong>Pass 3 — Adjacent Content Merge:</strong> If a deficit still persists, adjacent content lessons are merged together as a last resort so no curriculum topics are skipped before tests.</li>
        </ul>
      `
    },
    {
      id: 'pinned-lessons',
      cat: 'curriculum',
      title: '📌 Pinned Assessment Lessons',
      icon: '📌',
      keywords: 'pin pinned assessment test exam locked date milestone pacing window merge',
      summary: 'Lock an assessment or pinned lesson to an exact calendar slot with strict deadline enforcement.',
      details: `
        <p>When creating or editing a lesson (or viewing a slot in the Master Pacing Calendar), you can anchor an Assessment (🎯) or Pin a lesson (📌) to a specific calendar slot.</p>
        <ul>
          <li><strong>Anchored Target &amp; Period-Line Tiles:</strong> Pinned lessons, Merged classes, Revisions, Assessments, and Floats display clean status tiles (e.g. <strong>📌 Pinned</strong>, <strong>🔀 Merged</strong>, <strong>⭐ Revision</strong>, <strong>🎯 Assessment</strong>, <strong>🎈 Float</strong>) inline with the period name in View 4 while preserving each class's colour theme, and all preceding lessons must occur on or before a pinned slot (just like assessments).</li>
          <li><strong>Float / Revision / Max Capacity Rules:</strong> Adding <strong>🎈 + Float</strong>, shifting <strong>⭐ + Revision</strong>, and showing <strong>🔒 Max</strong> before a pinned lesson follow the exact same capacity rules as assessments.</li>
          <li><strong>Prior-Lesson Merging:</strong> Unlike assessments (which never merge), a pinned lesson <em>can</em> merge with preceding lesson(s) onto its pinned slot when time is tight, while post-pin lessons remain scheduled strictly after it.</li>
        </ul>
      `
    },
    {
      id: 'class-linking',
      cat: 'curriculum',
      title: 'Class Linking & Cross-Class Curriculum Sync',
      icon: '🔗',
      keywords: 'link parallel classes sync curriculum homework 7MAE1 7MAE2 identical pair',
      summary: 'Link parallel classes taking the same curriculum to automatically sync lessons and homework.',
      details: `
        <p>If you teach multiple parallel classes sharing the same curriculum (e.g. 7MAE1 and 7MAE2):</p>
        <ul>
          <li>Click "Manage Class Links" in View 3 to pair classes together.</li>
          <li>Click "🔄 Sync Linked Curriculum" or "🔄 Sync Week" to copy lesson plans and homework from the active class to its linked partner.</li>
          <li>Each class preserves its own independent timetable slots, days, and period timings.</li>
        </ul>
      `
    },
    {
      id: 'curriculum-export-import',
      cat: 'curriculum',
      title: '📦 Export & Import Curriculum or Units (Across Devices & Years)',
      icon: '📦',
      keywords: 'export import curriculum unit transfer year device share json copy unit by unit',
      summary: 'Export a full class curriculum or specific units to JSON, or transfer units directly across academic years.',
      details: `
        <p>Easily share curriculum with colleagues, move lesson plans to another device, or roll units forward into a new school year:</p>
        <ul>
          <li><strong>Export Class or Units:</strong> Click <strong>"📤 Export"</strong> under <em>Manage Class Links</em> (or <strong>"📤 Export Unit"</strong> on any unit header) to open the export modal, select which units to include, and choose your takeout options (homework tasks, teaching notes, lesson tags, or pinned dates).</li>
          <li><strong>Import from File or Another Year:</strong> Click <strong>"📥 Import"</strong> under <em>Manage Class Links</em> to upload a Curriculum/Backup JSON file from another device, or select <strong>"Transfer from Academic Year"</strong> to pull units directly from a previous year's class into an existing or brand-new class (with options to append, replace matching units, or replace the entire class curriculum).</li>
          <li><strong>Delete Unit or Whole Curriculum:</strong> Click the <strong>🗑️</strong> button on any unit header to delete that unit, or click <strong>🗑️</strong> in the <em>Ordered Lesson Sequence</em> header to clear a class's curriculum while keeping the class and its timetable slots intact (with options to preserve past taught lessons before the Lock Threshold, keep Float lessons, or apply across linked parallel classes).</li>
        </ul>
      `
    },
    {
      id: 'docx-importer',
      cat: 'curriculum',
      title: '📄 Word (.docx) Curriculum Builder & JSON Merger Screen',
      icon: '📄',
      keywords: 'docx word document builder import enrich semester lesson plan table learning intentions success criteria hyperlinks merge json sequence',
      summary: 'Dedicated full-screen builder to convert Word (.docx) curriculum tables into a new lesson JSON or merge selected fields into an exported class JSON.',
      details: `
        <p>Click <strong>"📄 .docx Curriculum Builder"</strong> in View 3 (or inside the <em>📥 Import</em> dialog) to open the dedicated, sandboxed Curriculum Builder screen:</p>
        <ul>
          <li><strong>Step 1 — Upload Files:</strong> Optionally upload your current exported class sequence <code>.json</code> (to enrich an existing sequence while preserving all Float lessons, Pinned slots, and Test dates), plus one or more Word <code>.docx</code> curriculum documents (e.g. Semester 1 + Semester 2).</li>
          <li><strong>Step 2 — Pick Content &amp; Match:</strong> Choose exactly which <code>.docx</code> fields to merge or extract (Learning Intentions, Success Criteria, Classwork &amp; Homework Tasks, Teacher Notes), filter optional units/lessons, and review or override lesson matches side-by-side.</li>
          <li><strong>Step 3 — Review Resulting Sequence:</strong> Inspect and fine-tune every lesson in the resulting sequence before exporting.</li>
          <li><strong>Step 4 — Export JSON &amp; Import:</strong> Download the <code>timetabler_curriculum_v1</code> <code>.json</code> file and click <strong>"📥 Return &amp; Open JSON Import Modal"</strong> to load it into View 3 whenever you are ready.</li>
        </ul>
      `
    },
    {
      id: 'lock-threshold',
      cat: 'pacing',
      title: '🔒 Lock Threshold (Protecting Past Taught Lessons)',
      icon: '🔒',
      keywords: 'lock threshold boundary protect past lessons date taught historical freeze threshold',
      summary: 'Edits and reschedules only modify lessons after this date. Past lessons remain locked.',
      details: `
        <p>The "Lock Threshold" in the top header is a date boundary that protects your teaching history.</p>
        <ul>
          <li><strong>Historical Preservation:</strong> Any lessons taught on or before the Lock Threshold date are frozen in place and will not shift when future blockout events or timetable changes occur.</li>
          <li><strong>Forward Scheduling:</strong> Automatic rescheduling only operates on future slots occurring after the Lock Threshold.</li>
        </ul>
      `
    },
    {
      id: 'master-pacing',
      cat: 'pacing',
      title: 'Master Pacing Calendar & Annual Matrix',
      icon: '🎯',
      keywords: 'master pacing annual calendar matrix year view conflict warning alert timeline',
      summary: 'Annual calendar showing every scheduled lesson and period across the entire school year.',
      details: `
        <p>View 4 provides a comprehensive annual calendar matrix showing every scheduled lesson period across all 4 terms.</p>
        <ul>
          <li><strong>Filter Options:</strong> Switch between All Classes or view an individual class\'s full pacing timeline.</li>
          <li><strong>Conflict Warnings:</strong> Highlights capacity deficits or scheduling issues in a prominent alert banner at the top of the matrix.</li>
        </ul>
      `
    },
    {
      id: 'weekly-homework',
      cat: 'homework',
      title: 'Weekly Homework Tracker & Classroom Summary',
      icon: '📝',
      keywords: 'weekly homework classwork tracker google classroom summary copy category lesson click edit',
      summary: 'Track weekly classwork and generate formatted summaries ready for Google Classroom.',
      details: `
        <p>View 5 tracks assigned classwork, textbook questions, and homework for every lesson in a given week.</p>
        <ul>
          <li><strong>One-Click Edit:</strong> Click anywhere on a homework lesson card to open the lesson plan editor directly.</li>
          <li><strong>Formatted Summary:</strong> Toggle between "Category" and "Lesson" summary format to copy clean, formatted text directly into Google Classroom or student management systems.</li>
        </ul>
      `
    },
    {
      id: 'whiteboard-mode',
      cat: 'homework',
      title: '🖥️ Whiteboard Display Mode (Interactive Projection)',
      icon: '🖥️',
      keywords: 'whiteboard display mode interactive projector fullscreen auto-fit font hide tile timer compact stack learning intentions success criteria li sc progress filter',
      summary: 'Full-screen projection display for interactive classroom whiteboards with Learning Intentions & Success Criteria, Progress Filter dropdown, font auto-fit, and lesson timer.',
      details: `
        <p>Click "Whiteboard Display Mode" in View 5 to launch a clean, student-facing interface designed specifically for classroom projectors and interactive panels.</p>
        <ul>
          <li><strong>Learning Intentions &amp; Success Criteria (LI &amp; SC):</strong> Displays side-by-side LI &amp; SC bubble cards at the top of the screen for the active lesson selected in the Progress Filter (hidden when "All Lessons" is selected). Toggle visibility anytime via the <strong>LI &amp; SC</strong> button in the top bar.</li>
          <li><strong>Top-Bar Progress Filter &amp; Classwork Toggle:</strong> Use the Progress Filter dropdown menu in the top bar to select up to which lesson has been taught and toggle <strong>Show Classwork</strong> on or off. Settings persist across sessions.</li>
          <li><strong>Category vs Lesson Mode:</strong> When Classwork is shown, group bubbles by task category (e.g. Textbook, Worksheets) or by sequential lesson period.</li>
          <li><strong>Compact Tile Stacking &amp; Hide Tiles (✕):</strong> Lessons without homework tasks (e.g. Catch Up, Tests) stack cleanly in compact cards, and clicking ✕ hides individual lesson tiles without re-indexing lesson numbers.</li>
          <li><strong>Auto-Fit, Theme &amp; Fullscreen Icons:</strong> "Auto Fit" scales typography automatically, alongside compact icon buttons for Light/Dark theme and Fullscreen mode.</li>
        </ul>
      `
    },
    {
      id: 'lesson-timer',
      cat: 'homework',
      title: '⏱️ Whiteboard Lesson Countdown Timer & Draggable Break Pacer',
      icon: '⏱️',
      keywords: 'timer countdown lesson time bell whiteboard add timer start end editable break pacer 3 min 5 min pin chime',
      summary: 'Classroom countdown timer synced to bell times with draggable 3m/5m movement breaks, floating Work/Break pacer bubble, and background pinning.',
      details: `
        <p>Click <strong>"Add Timer"</strong> in Whiteboard Mode to display an on-screen lesson timer and break pacer for your students.</p>
        <ul>
          <li><strong>Automatic Period &amp; Double-Lesson Sync:</strong> If a lesson is currently in session, the timer automatically locks to your scheduled period times (including back-to-back double periods).</li>
          <li><strong>Draggable 3m / 5m Break Pacer:</strong> Add 0–5 short breaks (3 or 5 minutes each), drag green break blocks anywhere along the timeline, or click <strong>Re-space</strong> to distribute breaks evenly across remaining time.</li>
          <li><strong>Pin, Chime &amp; Custom End Time:</strong> Toggle the audio transition chime (🔔), click <strong>Pin</strong> on manual timers so they keep running across views, or edit the end time directly for custom activity countdowns.</li>
        </ul>
      `
    },
    {
      id: 'data-storage',
      cat: 'storage',
      title: 'Dual-Layer Persistence & Backup Management',
      icon: '💾',
      keywords: 'storage persistence indexeddb localstorage backup download json restore reset defaults redundancy',
      summary: 'Dual-layer local persistence (LocalStorage + IndexedDB) with JSON export and restore.',
      details: `
        <p>Your data never leaves your device and requires no internet connection to operate.</p>
        <ul>
          <li><strong>Dual-Layer Redundancy:</strong> Changes are saved simultaneously to LocalStorage and IndexedDB. Persistent storage permission prevents browsers from clearing your timetable during low disk space.</li>
          <li><strong>Download Backup (JSON):</strong> Click ⚙️ Settings → "Download Backup (JSON)" to save a complete backup file (<code>Timetable_Planner_Backup_YYYY-MM-DD.json</code>).</li>
          <li><strong>Restore Backup:</strong> Restore your timetable on any computer by uploading your JSON backup file.</li>
        </ul>
      `
    },
    {
      id: 'keyboard-shortcuts',
      cat: 'all',
      title: '⌨️ Keyboard Shortcuts & Quick Navigation',
      icon: '⌨️',
      keywords: 'keyboard shortcuts hotkeys esc numbers 1 2 3 4 5 help ? quick keys navigation',
      summary: 'Fast keyboard navigation for power users.',
      details: `
        <table style="width:100%; border-collapse:collapse; margin-top:0.5rem; font-size:0.85rem;">
          <tr style="border-bottom:1px solid var(--border-color);"><td style="padding:0.4rem 0;"><strong>?</strong></td><td>Open Help & Documentation from any view</td></tr>
          <tr style="border-bottom:1px solid var(--border-color);"><td style="padding:0.4rem 0;"><strong>Esc</strong></td><td>Close active modal or exit Whiteboard mode</td></tr>
          <tr style="border-bottom:1px solid var(--border-color);"><td style="padding:0.4rem 0;"><strong>1 – 5</strong></td><td>Quickly switch between Views 1 through 5 (when not typing in an input)</td></tr>
        </table>
      `
    }
  ];

  const HelpUI = {
    topics: HELP_TOPICS,
    currentCategory: 'all',
    searchQuery: '',
    expandedIds: new Set(),

    init() {
      this.bindEvents();
      this.renderTopics();
    },

    bindEvents() {
      // Open Help Button
      const openBtn = document.getElementById('btn-open-help-modal');
      if (openBtn) {
        openBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.openHelpModal();
        });
      }

      // Close Help Buttons
      const closeBtn = document.getElementById('btn-close-help-modal');
      if (closeBtn) {
        closeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.closeHelpModal();
        });
      }

      const footerCloseBtn = document.getElementById('btn-help-footer-close');
      if (footerCloseBtn) {
        footerCloseBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.closeHelpModal();
        });
      }

      // Close when clicking modal backdrop
      const backdrop = document.getElementById('modal-help-backdrop');
      if (backdrop) {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) {
            this.closeHelpModal();
          }
        });
      }

      // Search input live filtering
      const searchInput = document.getElementById('help-search-input');
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          this.searchQuery = e.target.value.trim().toLowerCase();
          this.renderTopics();
        });
      }

      // Category filter pills delegation
      const catContainer = document.querySelector('.help-cat-tabs');
      if (catContainer) {
        catContainer.addEventListener('click', (e) => {
          const pill = e.target.closest('.help-cat-pill');
          if (!pill) return;
          const cat = pill.getAttribute('data-cat') || 'all';
          this.setCategory(cat);
        });
      }

      // Topic card expansion toggle
      const topicsList = document.getElementById('help-topics-list');
      if (topicsList) {
        topicsList.addEventListener('click', (e) => {
          const card = e.target.closest('.help-topic-card');
          if (!card) return;
          const topicId = card.getAttribute('data-id');
          if (!topicId) return;

          if (this.expandedIds.has(topicId)) {
            this.expandedIds.delete(topicId);
          } else {
            this.expandedIds.add(topicId);
          }
          this.renderTopics();
        });
      }

      // Global keyboard shortcut: '?' to open help, 'Escape' to close
      document.addEventListener('keydown', (e) => {
        // If typing inside an input, textarea, or contentEditable element, ignore '?'
        const tag = document.activeElement ? document.activeElement.tagName.toUpperCase() : '';
        const isEditing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable);

        if (e.key === '?' && !isEditing) {
          e.preventDefault();
          this.openHelpModal();
        } else if (e.key === 'Escape') {
          const bd = document.getElementById('modal-help-backdrop');
          if (bd && bd.classList.contains('active')) {
            this.closeHelpModal();
          }
        }
      });
    },

    openHelpModal(query = '') {
      const backdrop = document.getElementById('modal-help-backdrop');
      if (!backdrop) return;

      backdrop.classList.add('active');

      const searchInput = document.getElementById('help-search-input');
      if (searchInput) {
        if (query) {
          searchInput.value = query;
          this.searchQuery = query.toLowerCase();
        }
        setTimeout(() => searchInput.focus(), 100);
      }
      this.renderTopics();
    },

    closeHelpModal() {
      const backdrop = document.getElementById('modal-help-backdrop');
      if (backdrop) {
        backdrop.classList.remove('active');
      }
    },

    setCategory(cat) {
      this.currentCategory = cat;
      const pills = document.querySelectorAll('.help-cat-pill');
      pills.forEach(p => {
        if (p.getAttribute('data-cat') === cat) {
          p.classList.add('active');
        } else {
          p.classList.remove('active');
        }
      });
      this.renderTopics();
    },

    escapeRegex(str) {
      return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    highlightText(text, query) {
      if (!query) return text;
      const words = query.split(/\s+/).filter(w => w.length > 0);
      if (words.length === 0) return text;

      let result = text;
      words.forEach(w => {
        const regex = new RegExp(`(${this.escapeRegex(w)})`, 'gi');
        result = result.replace(regex, '<mark class="help-highlight">$1</mark>');
      });
      return result;
    },

    renderTopics() {
      const container = document.getElementById('help-topics-list');
      if (!container) return;

      const q = this.searchQuery;
      const cat = this.currentCategory;

      const filtered = this.topics.filter(t => {
        // Category filter
        if (cat !== 'all' && t.cat !== cat && t.cat !== 'all') {
          return false;
        }

        // Search query filter
        if (!q) return true;

        const words = q.split(/\s+/).filter(w => w.length > 0);
        const corpus = (t.title + ' ' + t.keywords + ' ' + t.summary + ' ' + t.details).toLowerCase();
        return words.every(w => corpus.includes(w));
      });

      if (filtered.length === 0) {
        container.innerHTML = `
          <div class="help-empty-state">
            <div class="help-empty-icon">🔍</div>
            <div class="help-empty-title">No matching help topics found</div>
            <p style="margin-bottom: 1rem;">No topics matched "<strong>${q}</strong>" in the selected category.</p>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-help-clear-search">Clear Search Filter</button>
          </div>
        `;
        const clearBtn = document.getElementById('btn-help-clear-search');
        if (clearBtn) {
          clearBtn.addEventListener('click', () => {
            const input = document.getElementById('help-search-input');
            if (input) input.value = '';
            this.searchQuery = '';
            this.setCategory('all');
          });
        }
        return;
      }

      const getCatLabel = (c) => {
        switch(c) {
          case 'terms': return 'Terms & Calendar';
          case 'timetable': return 'Timetable Rotation';
          case 'curriculum': return 'Curriculum & Lessons';
          case 'pacing': return 'Master Pacing';
          case 'homework': return 'Weekly Homework';
          case 'storage': return 'Storage & Backup';
          default: return 'General Feature';
        }
      };

      const html = filtered.map(t => {
        // If user is actively searching, expand matching cards automatically
        const isExpanded = q.length > 0 ? true : this.expandedIds.has(t.id);
        const titleHtml = this.highlightText(t.title, q);
        const summaryHtml = this.highlightText(t.summary, q);
        const detailsHtml = this.highlightText(t.details, q);

        return `
          <div class="help-topic-card ${isExpanded ? 'expanded' : ''}" data-id="${t.id}">
            <div class="help-topic-header">
              <div class="help-topic-title-row">
                <span>${t.icon}</span>
                <span>${titleHtml}</span>
              </div>
              <div style="display:flex; align-items:center; gap:0.5rem;">
                <span class="help-topic-cat-badge">${getCatLabel(t.cat)}</span>
                <span class="help-topic-expand-indicator">▼</span>
              </div>
            </div>
            <div class="help-topic-summary">${summaryHtml}</div>
            ${isExpanded ? `<div class="help-topic-details">${detailsHtml}</div>` : ''}
          </div>
        `;
      }).join('');

      container.innerHTML = html;
    }
  };

  // Expose to window
  window.HelpUI = HelpUI;

  // Auto-initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => HelpUI.init());
  } else {
    HelpUI.init();
  }

})(window, document);
