/**
 * Main Admin Dashboard Logic
 * Handles project selection, data fetching, and UI updates
 */

/**
 * Animate a number counting up from 0 to target
 * Respects prefers-reduced-motion
 */
function animateCountUp(element, target, duration = 800, formatter) {
  if (!element) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    element.textContent = formatter ? formatter(target) : target.toLocaleString();
    return;
  }
  const start = performance.now();
  function update(now) {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const current = Math.round(target * eased);
    element.textContent = formatter ? formatter(current) : current.toLocaleString();
    if (progress < 1) {
      requestAnimationFrame(update);
    }
  }
  requestAnimationFrame(update);
}

const Dashboard = {
  // Application state
  state: {
    currentProjectId: null,
    currentProjectName: null,
    currentFilter: '7d',
    liveInterval: null,
    previousData: null, // For comparison metrics

    // Multi-period data storage
    data: {
      current: null,
      previous: null,
      timeSeries: null
    },

    // Filter state
    filters: {
      dimension: null,
      value: null,
      active: false
    },

    // Raw data cache for re-aggregation
    rawData: {
      browsers: null,
      os: null,
      devices: null,
      countries: null,
      referrers: null,
      topPages: null
    }
  },

  /**
   * Initialize dashboard
   */
  async init() {
    // Initialize global error handling
    Utils.errors.init();

    // Viewers can read everything but change nothing: hide the controls that would answer 403
    await this.applyRole();

    // Remember every chart area as it is before any data renders (resetCharts puts it back)
    this.capturePristineCharts();

    // Set up theme toggle
    this.setupThemeToggle();

    // Set up mobile menu
    this.setupMobileMenu();

    // Privacy posture chip + modal
    this.setupPrivacyPosture();

    // Set up sign out
    this.setupSignOut();

    // Set up the project list (one delegated listener; items are re-rendered on every load)
    this.setupProjectMenu();

    // Notes on the views chart
    AnnotationsManager.init();

    // Load projects
    await this.loadProjects();

    // Set up time filter
    this.setupTimeFilter();

    // Set up chart type toggles
    this.setupChartToggles();

    // Set up filters
    this.setupFilters();

    // Set up collapsible dashboard sections
    this.setupSectionToggles();

    // Set up demo data generator
    this.setupDemoDataGenerator();

    // Set up realtime demo toggle
    this.setupRealtimeDemo();
    this.setupTimePatternsZoom();

    // New features: UI/UX improvements
    this.setupModals();
    this.setupSettingsPanel();
    this.setupRawEventsViewer();
    PingTest.init();
    this.setupGeographicDrillDown();
    this.updateTimeFilterLabels();

    // Initialize segments modal
    this.setupSegmentsInit();

    // Initialize onboarding for new users
    this.setupOnboarding();

    // Initialize geographic state
    this.state.geoState = {
      view: 'countries',
      selectedCountry: null,
      loading: null // the country whose regions are being fetched
    };

    this.reopenLastProject();

    // Last, so the panel it may open after an upgrade comes after the first-steps dialog has had its turn
    WhatsNew.init({ autoOpen: this.state.role !== 'viewer' });
  },

  /** Opens the project this browser showed last, if it still exists. */
  reopenLastProject() {
    let id = null;
    try { id = localStorage.getItem('mini-numbers-last-project'); } catch (e) { return; }
    const item = id && [...document.querySelectorAll('.project-menu__item')].find(el => el.dataset.id === id);
    if (item) this.selectProject(item.dataset.id, item.dataset.name);
  },

  /**
   * Fill Settings → Account and mark the page for a viewer: CSS hides [data-admin-only] and the per-project delete buttons, and the project
   * name in Settings becomes read-only.
   */
  async applyRole() {
    let me = {};
    try {
      me = await Utils.api.fetch('/admin/me');
      this.state.role = me.role;
    } catch (error) {
      console.error('Failed to load the current user:', error);
    }
    UsersManager.init(me);
    const viewer = this.state.role === 'viewer';
    document.documentElement.toggleAttribute('data-viewer', viewer);
    if (viewer) document.getElementById('setting-project-name')?.setAttribute('readonly', '');
  },

  capturePristineCharts() {
    this._pristineCharts = [...document.querySelectorAll('#dashboard-content canvas[id]')].map(canvas => {
      const box = canvas.parentElement;
      const canvases = [...box.querySelectorAll(':scope > canvas')].map(c => [c, c.getAttribute('style')]);
      return { box, nodes: [...box.children], className: box.className, style: box.getAttribute('style'), canvases };
    });
  },

  /**
   * Put every chart area back to how it was before any data, so nothing of the previous project or period survives:
   * chart instances, legends, "show more" buttons, empty states and the peak-time numbers. Runs before each report.
   * The original elements themselves are kept and put back (not re-created from markup), so the globe, which lives in
   * the countries area, survives; which view is showing stays MapManager's business.
   */
  resetCharts() {
    const content = document.getElementById('dashboard-content');
    if (!content) return;
    Object.entries(ChartManager.instances).forEach(([id, chart]) => {
      if (content.contains(chart.canvas)) ChartManager.destroy(id);
    });
    Object.values(Chart.instances).forEach(chart => {
      if (!content.contains(chart.canvas)) return;
      if (MapManager.instance === chart) MapManager.instance = null;
      chart.destroy();
    });
    const restoreStyle = (el, style) => (style === null ? el.removeAttribute('style') : el.setAttribute('style', style));
    (this._pristineCharts || []).forEach(({ box, nodes, className, style, canvases }) => {
      [...box.children].forEach(el => { if (!nodes.includes(el)) el.remove(); });
      nodes.forEach((el, i) => {
        if (el.parentNode !== box) box.insertBefore(el, nodes.slice(i + 1).find(n => n.parentNode === box) || null);
      });
      box.className = className;
      restoreStyle(box, style);
      canvases.forEach(([canvas, canvasStyle]) => restoreStyle(canvas, canvasStyle));
    });
    content.querySelectorAll('.icon-legend, .show-more-btn').forEach(el => el.remove());
    this.updatePeakTimeStats([]);
  },

  /**
   * Setup theme toggle button
   */
  setupThemeToggle() {
    const toggle = document.getElementById('theme-toggle');
    if (!toggle) return;

    toggle.addEventListener('click', () => {
      ThemeManager.toggle();
    });

    // Update toggle state based on current theme
    this.updateThemeToggleIcon();

    // Listen for theme changes
    window.addEventListener('themeChange', () => {
      this.updateThemeToggleIcon();
      // Charts drawn with colours read at creation (heatmap, gauges, sparklines) are drawn again in the new theme
      const { current, timeSeries } = this.state.data || {};
      if (!current) return;
      this.updateSparklines(timeSeries);
      this.updateCharts(this.chartData());
    });
  },

  /**
   * Update theme toggle icon
   */
  updateThemeToggleIcon() {
    const slider = document.querySelector('.theme-toggle__slider');
    if (!slider) return;

    const isDark = ThemeManager.isDark();
    slider.innerHTML = isDark
      ? '<i class="ri-moon-line"></i>'
      : '<i class="ri-sun-line"></i>';
  },

  /**
   * Settings > Account: an admin changes the privacy mode for the whole server. The page reloads after a
   * change, so the chip, the privacy dialog and its statement all describe the new mode.
   */
  setupPrivacyModeSetting(mode, changeable) {
    const select = document.getElementById('privacy-mode-select');
    const save = document.getElementById('privacy-mode-save');
    if (!select || !save) return;
    select.value = mode;
    if (!changeable) {
      select.disabled = true;
      document.getElementById('privacy-mode-note').textContent =
        'Set by the PRIVACY_MODE environment variable on the server. Change it there and restart.';
      return;
    }
    select.addEventListener('change', () => { save.disabled = select.value === mode; });
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const response = await fetch('/admin/privacy', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ privacyMode: select.value })
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `HTTP ${response.status}`);
        location.reload();
      } catch (error) {
        console.error('Failed to change the privacy mode:', error);
        Utils.toast.error(`The privacy mode was not changed: ${error.message}`);
        select.value = mode;
      }
    });
  },

  /**
   * Privacy posture: a chip in the filter bar that says, in plain words, what this
   * instance stores and for how long, with a modal for the details.
   */
  async setupPrivacyPosture() {
    const chip = document.getElementById('privacy-chip');
    const modal = document.getElementById('privacy-modal');
    if (!chip || !modal) return;

    let posture;
    try {
      const res = await fetch('/admin/privacy');
      if (!res.ok) return;
      posture = await res.json();
    } catch (e) {
      return;
    }

    const mode = String(posture.privacyMode || 'STANDARD').toUpperCase();
    this.setupPrivacyModeSetting(mode, posture.changeable !== false);
    const hours = Number(posture.hashRotationHours) || 24;
    const retentionDays = Number(posture.dataRetentionDays) || 0;
    const window = hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? '' : 's'}` : `${hours} hour${hours === 1 ? '' : 's'}`;

    const stored = ['Page path and referrer', 'UTM campaign parameters', 'Custom events and their properties', 'Scroll depth, outbound links, downloads'];
    if (mode === 'STANDARD') stored.push('Country, region and city', 'Browser, operating system and device type');
    if (mode === 'STRICT') stored.push('Country only', 'Browser, operating system and device type');
    const never = ['IP address (used in memory for the visitor hash, then discarded)', 'Cookies or any persistent identifier', 'Names, emails or form contents', 'The raw User-Agent string'];
    if (mode === 'PARANOID') never.push('Any location data', 'Browser, operating system or device type');
    const forgotten = [
      `Visitor identity: the hash rotates every ${window}, so a returning visitor cannot be recognised beyond that`,
      retentionDays > 0 ? `All events: deleted automatically after ${retentionDays} days` : 'Events: kept until you delete them (no retention limit configured)',
    ];

    document.getElementById('privacy-chip-text').textContent = `${mode.charAt(0)}${mode.slice(1).toLowerCase()} · visitors forgotten after ${window}`;
    document.getElementById('privacy-intro').textContent =
      `This instance runs in ${mode} mode. Nothing here can identify a person, and a visitor is only recognisable for ${window}.`;
    const fill = (id, items) => { document.getElementById(id).innerHTML = items.map(i => `<li>${Utils.escapeHtml(i)}</li>`).join(''); };
    fill('privacy-stored', stored);
    fill('privacy-never', never);
    fill('privacy-forgotten', forgotten);
    document.getElementById('privacy-download-btn')?.addEventListener('click', () =>
      this.downloadPrivacyStatement({ mode, window, retentionDays, stored, never, forgotten }));

    const close = () => modal.classList.remove('show');
    chip.addEventListener('click', () => {
      modal.classList.add('show');
      Utils.focusTrap.openModal(modal, close);
    });
    document.getElementById('close-privacy-modal')?.addEventListener('click', close);
    modal.querySelector('.modal-backdrop')?.addEventListener('click', close);
  },

  /**
   * The privacy statement the privacy dialog downloads (a "privacy receipt"): a paragraph a site can paste into its
   * privacy policy, then the dialog's own lists and what the tracking code keeps in the browser. Like the dialog, it
   * must be kept in step with what CollectionRouting and tracker.js really store.
   */
  privacyStatement({ mode, window, retentionDays, stored, never, forgotten, version, date }) {
    const every = window.startsWith('1 ') ? `every ${window.slice(2)}` : `every ${window}`; // every day, every 6 hours
    const place = { STANDARD: 'your country, region and city', STRICT: 'your country' }[mode];
    const kept = retentionDays > 0 ? `The records are deleted after ${retentionDays} days.` : 'The records are kept until we delete them.';
    const paragraph = [
      'We count visits to this site with Mini Numbers, an analytics tool that runs on our own server; the data is not sent to any other company.',
      'It sets no cookies and stores nothing that identifies you: not your IP address, your name or an ID that follows you around the web.',
      'For each page you open it records the page\'s address (without anything after "?"), the site that sent you there and any campaign tags in the link.',
      place ? `It also records ${place} (looked up from your IP address on our server) and your browser, operating system and type of device.` : '',
      'It notes which links to other sites and which files you open, how far you scroll, and actions this site counts, such as a sign-up.',
      `To count a visitor once, it keeps a scrambled code made from your IP address and browser details that is replaced ${every}, so after that you cannot be recognised.`,
      'While you browse, your browser keeps a random ID for the visit, deleted when you close the tab.',
      kept,
      'If your browser sends Do Not Track or Global Privacy Control, nothing is recorded.',
    ].filter(Boolean).join(' ');
    const items = (list) => list.map(i => `- ${i}`).join('\n');
    const modeName = `${mode.charAt(0)}${mode.slice(1).toLowerCase()}`;
    const retention = retentionDays > 0 ? `records deleted after ${retentionDays} days` : 'no retention limit';

    return `# How this site counts visits

Made by Mini Numbers${version ? ` ${version}` : ''} on ${date} from this server's settings: ${modeName} privacy mode, visitor codes replaced ${every}, ${retention}.

## For your privacy policy

${paragraph}

## Stored per page view

${items(stored)}

## Never stored

${items(never)}

## Forgotten after

${items(forgotten)}

## Kept in the visitor's browser

- A random ID for the visit and the visit's campaign tags, in session storage; deleted when the tab closes.
- Up to 20 page views that could not be sent yet, in local storage; removed once they are sent.

## Before you paste it

- The sentence about Do Not Track and Global Privacy Control holds unless your tracking code has \`data-respect-privacy-signals="false"\`; remove it if yours does.
- Custom events carry the properties your site gives them: keep names, email addresses and other personal data out of them.
- This describes the website tracking code. An app sends what its own code sends.
- Download this again after changing \`PRIVACY_MODE\`, \`HASH_ROTATION_HOURS\` or \`DATA_RETENTION_DAYS\`.
- This describes what Mini Numbers does. It is not legal advice.
`;
  },

  downloadPrivacyStatement(facts) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const text = this.privacyStatement({ ...facts, version: WhatsNew.version, date });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    link.download = `privacy-statement-${date}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  },

  /**
   * Setup mobile menu toggle
   */
  setupMobileMenu() {
    const menuToggle = document.getElementById('menu-toggle');
    const sidebar = document.getElementById('sidebar');

    if (menuToggle && sidebar) {
      menuToggle.addEventListener('click', () => {
        sidebar.classList.toggle('open');
      });

      // Close sidebar when clicking outside on mobile
      document.addEventListener('click', (e) => {
        if (
          window.innerWidth <= 640 &&
          sidebar.classList.contains('open') &&
          !sidebar.contains(e.target) &&
          !menuToggle.contains(e.target)
        ) {
          sidebar.classList.remove('open');
        }
      });
    }
  },

  /**
   * Setup sign out button with styled modal
   */
  setupSignOut() {
    const signOutBtn = document.getElementById('sign-out-btn');
    const modal = document.getElementById('logout-modal');
    const confirmBtn = document.getElementById('confirm-logout');
    const cancelBtn = document.getElementById('cancel-logout');

    if (!signOutBtn || !modal) return;

    signOutBtn.addEventListener('click', () => {
      modal.classList.add('show');
    });

    cancelBtn?.addEventListener('click', () => {
      modal.classList.remove('show');
    });

    confirmBtn?.addEventListener('click', async () => {
      // Stop live feed updates
      this.stopLiveFeed();
      Utils.cache.clearAll();

      try {
        await fetch('/api/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        window.location.href = '/login';
      } catch (error) {
        console.error('Logout error:', error);
        window.location.href = '/login';
      }
    });
  },

  /**
   * Clicks on the project list: the item selects, its delete button confirms deletion
   */
  setupProjectMenu() {
    const menu = document.getElementById('project-menu');
    if (!menu) return;
    menu.addEventListener('click', (e) => {
      const item = e.target.closest('.project-menu__item');
      if (!item) return;
      if (e.target.closest('.project-menu__delete')) {
        this.confirmDeleteProject(item.dataset.id, item.dataset.name);
      } else {
        this.selectProject(item.dataset.id, item.dataset.name);
      }
    });
  },

  /**
   * Load projects list
   */
  async loadProjects() {
    try {
      const projects = await Utils.api.fetch('/admin/projects', { useCache: true });

      const menu = document.getElementById('project-menu');
      const section = document.getElementById('projects-section');
      if (!menu) return;

      // Handle empty state (no projects)
      if (!projects || projects.length === 0) {
        // Show the demo buttons when no projects exist
        for (const id of ['sidebar-demos', 'demo-project-btn', 'demo-app-btn']) {
          const demoBtn = document.getElementById(id);
          if (demoBtn) demoBtn.style.display = '';
        }

        // Hide the entire projects section when empty
        if (section) section.style.display = 'none';
        menu.innerHTML = '';

        // Hide dashboard content when no projects
        const dashboardContent = document.getElementById('dashboard-content');
        if (dashboardContent) {
          Utils.dom.hide(dashboardContent);
        }
        return;
      }

      // Show the projects section
      if (section) section.style.display = '';

      // Hide each demo button once its demo project exists, and the "Try a demo" group once both do
      let demosLeft = 0;
      for (const [id, demoName] of [['demo-project-btn', 'Demo project'], ['demo-app-btn', 'Demo app']]) {
        const exists = projects.some(p => p.name === demoName);
        const demoBtn = document.getElementById(id);
        if (demoBtn) demoBtn.style.display = exists ? 'none' : '';
        if (!exists) demosLeft++;
      }
      const demos = document.getElementById('sidebar-demos');
      if (demos) demos.style.display = demosLeft ? '' : 'none';

      // Show projects list with domain info
      menu.innerHTML = projects
        .map(
          (project) => `
        <div
          class="project-menu__item"
          role="listitem"
          data-id="${project.id}"
          data-name="${Utils.escapeHtml(project.name)}"
          data-kind="${Utils.escapeHtml(project.kind || 'website')}"
          data-domain="${Utils.escapeHtml(project.domain || '')}"
        >
          <i class="project-menu__kind ${project.kind === 'app' ? 'ri-smartphone-line' : 'ri-global-line'}" aria-hidden="true" title="${project.kind === 'app' ? 'App' : 'Website'}"></i>
          <div class="project-menu__info">
            <div class="project-menu__name">${Utils.escapeHtml(project.name)}</div>
            <div class="project-menu__domain">${Utils.escapeHtml(project.domain)}</div>
          </div>
          <button class="project-menu__delete" title="Delete project" aria-label="Delete ${Utils.escapeHtml(project.name)}">
            <i class="ri-delete-bin-line"></i>
          </button>
        </div>
      `
        )
        .join('');


      // Restore active state if a project is selected
      if (this.state.currentProjectId) {
        document.querySelectorAll('.project-menu__item').forEach((item) => {
          if (item.dataset.id === this.state.currentProjectId) {
            item.classList.add('active');
          }
        });
      }
    } catch (error) {
      console.error('Failed to load projects:', error);
      Utils.toast.error('Failed to load projects');
    }
  },

  /**
   * Show confirmation modal before deleting a project
   */
  confirmDeleteProject(projectId, projectName) {
    const modal = document.getElementById('delete-project-modal');
    if (!modal) return;

    document.getElementById('delete-project-name').textContent = projectName;
    modal.dataset.projectId = projectId;
    modal.classList.add('show');
  },

  /**
   * Delete a project after confirmation
   */
  async deleteProject(projectId) {
    try {
      const res = await fetch(`/admin/projects/${projectId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const modal = document.getElementById('delete-project-modal');
      if (modal) modal.classList.remove('show');

      // If we deleted the currently selected project, clear the view
      if (this.state.currentProjectId === projectId) {
        this.state.currentProjectId = null;
        this.state.currentProjectName = null;
        const dashboardContent = document.getElementById('dashboard-content');
        if (dashboardContent) Utils.dom.hide(dashboardContent);
      }

      Utils.cache.clear('/admin/projects');
      await this.loadProjects();
      Utils.toast.success('Project deleted');
    } catch (error) {
      console.error('Failed to delete project:', error);
      Utils.toast.error('Failed to delete project');
    }
  },

  /**
   * Normalize and validate a domain string
   * @param {string} input - Raw domain input
   * @returns {{ domain: string, valid: boolean, error: string }}
   */
  validateDomain(input) {
    let domain = input.trim();

    // Strip protocol
    domain = domain.replace(/^https?:\/\//i, '');
    // Strip www.
    domain = domain.replace(/^www\./i, '');
    // Strip trailing slashes and paths
    domain = domain.replace(/\/.*$/, '');
    // Strip port
    domain = domain.replace(/:\d+$/, '');

    if (!domain) {
      return { domain: '', valid: false, error: 'Domain is required' };
    }

    // Basic domain pattern: something.tld or sub.something.tld (also allow localhost)
    const domainPattern = /^(localhost|([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,})$/;
    if (!domainPattern.test(domain)) {
      return { domain, valid: false, error: 'Enter a valid domain (e.g. example.com)' };
    }

    return { domain, valid: true, error: '' };
  },

  /**
   * Validate an app's bundle ID or package name (optional; kept where a website keeps its domain)
   * @param {string} input - Raw input
   * @returns {{ domain: string, valid: boolean, error: string }}
   */
  validateAppId(input) {
    const domain = input.trim();
    if (domain && !/^[A-Za-z0-9._-]{1,255}$/.test(domain)) {
      return { domain, valid: false, error: 'Use letters, digits, dots, dashes and underscores (e.g. com.example.shop)' };
    }
    return { domain, valid: true, error: '' };
  },

  /** Wording of step 1 of the New project dialog, per kind of project */
  CREATE_KIND_TEXT: {
    website: {
      step: 'Step 1 of 2: your website', name: 'My Website', label: 'Domain', icon: 'ri-global-line',
      placeholder: 'example.com', help: 'Enter without https:// or www. prefix',
    },
    app: {
      step: 'Step 1 of 2: your app', name: 'My App', label: 'Bundle ID or package name (optional)',
      icon: 'ri-smartphone-line', placeholder: 'com.example.shop', help: 'Shown under the project name, so you can tell projects apart',
    },
  },

  /**
   * Show enhanced two-step modal to create a new project
   */
  async showCreateProjectDialog() {
    const modal = document.getElementById('create-project-modal');
    if (!modal) return;

    const nameInput = document.getElementById('project-name');
    const domainInput = document.getElementById('project-domain');
    const confirmBtn = document.getElementById('confirm-create-project');
    const cancelBtn = document.getElementById('cancel-create-project');
    const step1 = document.getElementById('create-step-1');
    const step2 = document.getElementById('create-step-2');
    const titleEl = document.getElementById('create-project-title');
    const stepDots = document.querySelectorAll('#create-step-indicator .step-dot');
    const stepLabel = document.getElementById('create-step-label');
    const kindButtons = document.querySelectorAll('#create-kind [data-kind]');

    // Website or app: changes the wording and how the domain field is checked, nothing else
    const setKind = (kind) => {
      this._createKind = kind;
      const text = this.CREATE_KIND_TEXT[kind];
      this.pressKind(kindButtons, kind);
      if (stepLabel) stepLabel.textContent = text.step;
      if (nameInput) nameInput.placeholder = text.name;
      document.getElementById('project-domain-label').textContent = text.label;
      document.getElementById('project-domain-icon').className = `${text.icon} form-icon`;
      document.getElementById('project-domain-help').textContent = text.help;
      if (domainInput) {
        domainInput.placeholder = text.placeholder;
        domainInput.required = kind === 'website';
        domainInput.classList.remove('input--error');
      }
      const errorEl = document.getElementById('project-domain-error');
      if (errorEl) errorEl.textContent = '';
    };
    const validateId = (raw) => (this._createKind === 'app' ? this.validateAppId(raw) : this.validateDomain(raw));

    // Reset to step 1
    if (nameInput) nameInput.value = '';
    if (domainInput) domainInput.value = '';
    if (step1) step1.style.display = '';
    if (step2) step2.style.display = 'none';
    if (confirmBtn) confirmBtn.textContent = 'Next';
    if (cancelBtn) cancelBtn.style.display = '';
    if (titleEl) titleEl.textContent = 'Create new project';
    setKind('website');
    stepDots.forEach((dot, i) => dot.classList.toggle('active', i === 0));

    // Clear validation errors
    document.querySelectorAll('.field-error').forEach(el => el.textContent = '');
    document.querySelectorAll('.input--error').forEach(el => el.classList.remove('input--error'));

    this._createProjectStep = 1;
    this._createProjectKey = null;
    this._createProjectId = null;

    modal.classList.add('show');

    // Clean up old handlers
    if (this._createProjectHandlers) {
      if (confirmBtn && this._createProjectHandlers.confirm) {
        confirmBtn.removeEventListener('click', this._createProjectHandlers.confirm);
      }
      if (cancelBtn && this._createProjectHandlers.cancel) {
        cancelBtn.removeEventListener('click', this._createProjectHandlers.cancel);
      }
      if (this._createProjectHandlers.kind) {
        kindButtons.forEach(btn => btn.removeEventListener('click', this._createProjectHandlers.kind));
      }
    }
    this._createProjectHandlers = {};

    const kindHandler = (e) => setKind(e.currentTarget.dataset.kind);
    kindButtons.forEach(btn => btn.addEventListener('click', kindHandler));
    this._createProjectHandlers.kind = kindHandler;

    // Domain input: live normalization feedback
    const domainHandler = () => {
      const raw = domainInput.value;
      const errorEl = document.getElementById('project-domain-error');
      if (raw.trim()) {
        const result = validateId(raw);
        if (!result.valid) {
          domainInput.classList.add('input--error');
          if (errorEl) errorEl.textContent = result.error;
        } else {
          domainInput.classList.remove('input--error');
          if (errorEl) errorEl.textContent = '';
          // Show normalized hint if different
          if (result.domain !== raw.trim()) {
            if (errorEl) {
              errorEl.textContent = '';
              errorEl.innerHTML = `<span class="field-hint-normalized">Will be saved as: ${Utils.escapeHtml(result.domain)}</span>`;
            }
          }
        }
      } else {
        domainInput.classList.remove('input--error');
        if (errorEl) errorEl.textContent = '';
      }
    };
    domainInput?.addEventListener('input', domainHandler);

    // Cancel handler
    const cancelHandler = () => {
      modal.classList.remove('show');
      domainInput?.removeEventListener('input', domainHandler);
    };
    if (cancelBtn) {
      cancelBtn.addEventListener('click', cancelHandler);
      this._createProjectHandlers.cancel = cancelHandler;
    }

    // Copy handlers
    document.getElementById('copy-api-key-final')?.addEventListener('click', () => {
      navigator.clipboard.writeText(this._createProjectKey);
      Utils.toast.success('API key copied!');
    });

    // Confirm handler
    const confirmHandler = async () => {
      if (this._createProjectStep === 2) {
        // Step 2: Go to dashboard
        modal.classList.remove('show');
        domainInput?.removeEventListener('input', domainHandler);
        if (this._createProjectId) {
          const name = nameInput?.value.trim() || 'New project';
          this.selectProject(this._createProjectId, name);
        }
        return;
      }

      // Step 1: Validate and create
      const name = nameInput?.value.trim() || '';
      const domainResult = validateId(domainInput?.value || '');
      const nameErrorEl = document.getElementById('project-name-error');
      const domainErrorEl = document.getElementById('project-domain-error');

      let hasError = false;

      if (!name) {
        nameInput?.classList.add('input--error');
        if (nameErrorEl) nameErrorEl.textContent = 'Project name is required';
        hasError = true;
      } else {
        nameInput?.classList.remove('input--error');
        if (nameErrorEl) nameErrorEl.textContent = '';
      }

      if (!domainResult.valid) {
        domainInput?.classList.add('input--error');
        if (domainErrorEl) domainErrorEl.textContent = domainResult.error;
        hasError = true;
      } else {
        domainInput?.classList.remove('input--error');
        if (domainErrorEl) domainErrorEl.textContent = '';
      }

      if (hasError) return;

      // Disable button during creation
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Creating...';

      try {
        // The server generates the key; the dialog shows what it stored
        const created = await Utils.api.post('/admin/projects', {
          name,
          domain: domainResult.domain,
          kind: this._createKind,
        });
        this._createProjectKey = created.apiKey;
        this._createProjectId = created.id;

        // Refresh projects sidebar immediately
        Utils.cache.clear('/admin/projects');
        await this.loadProjects();

        // Transition to step 2
        this._createProjectStep = 2;
        if (step1) step1.style.display = 'none';
        if (step2) step2.style.display = '';
        if (titleEl) titleEl.textContent = 'Project ready!';
        if (confirmBtn) {
          confirmBtn.textContent = 'Go to dashboard';
          confirmBtn.disabled = false;
        }
        // The project exists now, so there is nothing left to cancel
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (stepLabel) stepLabel.textContent = 'Step 2 of 2: the tracking code';
        stepDots.forEach((dot, i) => dot.classList.toggle('active', i === 1));

        // The tracking code, opened on the tab that fits what was chosen in step 1
        ConnectGuide.render(document.getElementById('create-connect'), {
          key: this._createProjectKey,
          tab: this._createKind === 'app' ? 'android' : 'website',
          idPrefix: 'create-connect',
        });

        // Fill in final API key
        const finalKeyEl = document.getElementById('generated-api-key-final');
        if (finalKeyEl) finalKeyEl.textContent = this._createProjectKey;

        Utils.toast.success('Project created!');
          } catch (error) {
        console.error('Failed to create project:', error);
        Utils.toast.error('Failed to create project');
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Next';
      }
    };

    if (confirmBtn) {
      confirmBtn.addEventListener('click', confirmHandler);
      this._createProjectHandlers.confirm = confirmHandler;
    }
  },

  /**
   * Select project and load data
   * @param {string} id - Project ID
   * @param {string} name - Project name
   */
  isDemoProject() {
    return ['Demo project', 'Demo app'].includes(this.state.currentProjectName);
  },

  /** Mark one button of a Website / App switch (New project, Settings → Project) as chosen */
  pressKind(buttons, kind) {
    buttons.forEach(btn => {
      const on = btn.dataset.kind === kind;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  },

  /**
   * Fit the page to a website or an app project. CSS hides [data-web-only] for an app; every [data-app-text] and
   * [data-app-label] gets the app wording as its text or aria-label, and the website wording back from
   * data-web-text / data-web-label.
   */
  applyProjectKind(kind) {
    const app = kind === 'app';
    this.state.currentProjectKind = app ? 'app' : 'website';
    document.documentElement.dataset.projectKind = this.state.currentProjectKind;
    document.querySelectorAll('[data-app-text]').forEach(el => {
      el.dataset.webText ??= el.textContent;
      el.textContent = app ? el.dataset.appText : el.dataset.webText;
    });
    document.querySelectorAll('[data-app-label]').forEach(el => {
      el.dataset.webLabel ??= el.getAttribute('aria-label');
      el.setAttribute('aria-label', app ? el.dataset.appLabel : el.dataset.webLabel);
    });
    this.applyKindToOptions(document);
    // A filter by something an app never sends (the referrer) no longer applies
    const filter = document.getElementById('filter-dimension');
    if (filter?.selectedOptions[0]?.disabled) {
      filter.value = '';
      filter.dispatchEvent(new Event('change'));
    }
  },

  /**
   * Swap the text of options built after the project was chosen (the segment builder's fields), and take the
   * website-only ones out of an app's lists: CSS alone cannot hide an option in every browser, so they are disabled.
   */
  applyKindToOptions(root) {
    const app = this.state.currentProjectKind === 'app';
    root.querySelectorAll('option[data-app-text]').forEach(el => {
      el.dataset.webText ??= el.textContent;
      el.textContent = app ? el.dataset.appText : el.dataset.webText;
    });
    root.querySelectorAll('option[data-web-only]').forEach(el => {
      el.disabled = app;
      el.hidden = app;
    });
  },

  async selectProject(id, name) {
    this.state.currentProjectId = id;
    this.state.currentProjectName = name;
    try { localStorage.setItem('mini-numbers-last-project', id); } catch (e) { /* private mode: not remembered */ }
    this.applyProjectKind([...document.querySelectorAll('.project-menu__item')].find(el => el.dataset.id === id)?.dataset.kind);

    // Sample data only goes into the demo project, never into a real site's numbers
    const generateDemoBtn = document.getElementById('generate-demo-btn');
    if (generateDemoBtn) generateDemoBtn.style.display = this.isDemoProject() ? 'flex' : 'none';

    // A country drill-down belongs to the previous project
    if (this.state.geoState?.view === 'cities') document.getElementById('geo-back-btn')?.click();

    // Update UI
    const titleEl = document.getElementById('active-title');
    if (titleEl) titleEl.textContent = name;

    // Update active menu item
    document.querySelectorAll('.project-menu__item').forEach((item) => {
      item.classList.remove('active');
      if (item.dataset.id === id) {
        item.classList.add('active');
      }
    });

    // Show dashboard content
    const dashboardContent = document.getElementById('dashboard-content');
    if (dashboardContent) {
      Utils.dom.show(dashboardContent);
    }

    // Show raw events button
    const rawEventsBtn = document.getElementById('view-raw-events-btn');
    if (rawEventsBtn) {
      rawEventsBtn.style.display = 'flex';
    }
    document.getElementById('ping-test-btn').style.display = 'flex';

    // Close mobile menu if open
    const sidebar = document.getElementById('sidebar');
    if (sidebar && window.innerWidth <= 640) {
      sidebar.classList.remove('open');
    }

    // Load data
    await this.refreshReport();
    this.startLiveFeed();

    // If globe view is active, restart polling for the new project
    if (MapManager.currentView === 'globe' && GlobeManager.instance) {
      GlobeManager.startPolling(this.state.currentProjectId, GlobeManager.currentRange);
    }
  },

  /**
   * Setup time filter dropdown
   */
  setupTimeFilter() {
    const filterEl = document.getElementById('time-filter');
    if (!filterEl) return;

    const debouncedRefresh = Utils.debounce(() => {
      this.refreshReport();
    }, 300);

    filterEl.addEventListener('change', (e) => {
      this.state.currentFilter = e.target.value;
      this.updateDateRangeDisplay();
      debouncedRefresh();
    });
  },

  /**
   * Refresh report data
   */
  async refreshReport() {
    if (!this.state.currentProjectId) return;

    // Only the newest request may draw: a slow answer for an earlier project or period is dropped
    const request = this._reportRequest = (this._reportRequest || 0) + 1;

    try {
      // Start from empty chart areas, then show loading skeletons for the entire dashboard
      this.resetCharts();
      this.showLoadingState();

      // Fetch comparison report with time series, and the notes the views chart shows (annotations.js)
      // Filter by narrows the whole report on the server; a referrer only narrows its own chart, here in the browser
      const chosen = this.state.filters;
      const scope = this.filtersWholeReport()
        ? `&dimension=${chosen.dimension}&value=${encodeURIComponent(chosen.value)}` : '';
      const [data] = await Promise.all([
        Utils.api.fetch(`/admin/projects/${this.state.currentProjectId}/report/comparison?filter=${this.state.currentFilter}${scope}`),
        AnnotationsManager.load(this.state.currentProjectId),
      ]);
      if (request !== this._reportRequest) return;

      // Store both periods and time series
      this.state.data = {
        current: data.current,
        previous: data.previous,
        timeSeries: data.timeSeries,
        filterOptions: data.filterOptions
      };

      // Backward compatibility
      this.state.previousData = data.current;

      // Update primary UI immediately
      this.updateStats(data.current);
      this.updateComparisons(data.current, data.previous);
      this.updateSparklines(data.timeSeries);
      // "Filter by" lists this report's values, and keeps a chosen value the report still has
      this.syncFilterToReport();
      // The chosen value has no visits in this project or period: the filter is dropped, so load all traffic
      if (scope && !this.state.filters.active) return this.refreshReport();
      this.updateCharts(this.chartData());

      // Hide primary loading state
      this.hideLoadingState();

      // Load secondary data in parallel (non-blocking) with unified error/empty handling
      Promise.allSettled([
        this.loadContributionCalendar(),
        this.loadGoalsAndFunnels(),
        this.loadSegments(),
        this.loadEmailReports(),
        this.loadRevenue()
      ]);
    } catch (error) {
      if (request !== this._reportRequest) return;
      console.error('Failed to refresh report:', error);
      // Nothing of the previous project or period may stay behind as if it were this one's (export reads state.data)
      this.state.data = {};
      this.hideLoadingState();
      this.showDashboardError('Failed to load analytics data');
    }
  },

  /**
   * Show loading skeleton states for primary metrics and charts
   */
  showLoadingState() {
    // Show skeletons on stat card values
    document.querySelectorAll('.stat-card__value').forEach(el => {
      el.innerHTML = '<span class="skeleton skeleton-text w-skeleton-lg inline-block">&nbsp;</span>';
    });

    // Show skeletons on main charts
    const mainCharts = ['chart-timeseries', 'chart-pages', 'chart-referrers', 'chart-browsers', 'chart-os', 'chart-devices', 'chart-countries', 'chart-heatmap'];
    mainCharts.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        const container = el.parentElement;
        if (container && !container.querySelector('.skeleton-chart')) {
          const skeleton = document.createElement('div');
          skeleton.className = 'skeleton skeleton-chart skeleton-overlay skeleton-overlay--rounded';
          container.appendChild(skeleton);
        }
      }
    });
  },

  /**
   * Show a unified error message across all chart containers
   */
  showDashboardError(message) {
    const containers = ['chart-timeseries', 'chart-pages', 'chart-referrers', 'chart-browsers', 'chart-os', 'chart-devices', 'chart-countries', 'chart-heatmap'];
    containers.forEach(id => {
      const el = document.getElementById(id);
      if (el) Utils.dom.showError(el.parentElement, message, () => this.refreshReport(), '/assets/set_3/png/030-research.png');
    });
  },

  /**
   * Hide loading states
   */
  hideLoadingState() {
    // Remove chart skeletons
    document.querySelectorAll('.skeleton-chart').forEach(el => el.remove());

    // A figure nothing filled in (no activity for the peak cards, or a report that failed) reads "-", not "loading"
    document.querySelectorAll('.stat-card__value .skeleton').forEach(el => { el.parentElement.textContent = '-'; });

    // Restore comparison opacity
    document.querySelectorAll('.stat-card__comparison').forEach(el => {
      el.style.opacity = '';
    });
  },

  /**
   * Update stat cards
   * @param {Object} data - Report data
   */
  updateStats(data) {
    // Animate total views
    const viewsEl = document.getElementById('total-views');
    animateCountUp(viewsEl, data.totalViews || 0, 800, v => Utils.format.number(v));

    // Animate unique visitors
    const visitorsEl = document.getElementById('unique-visitors');
    animateCountUp(visitorsEl, data.uniqueVisitors || 0, 800, v => Utils.format.number(v));

    // Animate bounce rate
    const bounceEl = document.getElementById('bounce-rate');
    const bounceVal = data.bounceRate != null ? Math.round(data.bounceRate * 10) : 0;
    animateCountUp(bounceEl, bounceVal, 800, v => (v / 10).toFixed(1) + '%');

    // Animate total sessions
    const sessionsEl = document.getElementById('total-sessions');
    if (sessionsEl) animateCountUp(sessionsEl, data.totalSessions || 0, 800, v => Utils.format.number(v));

    // Animate avg session duration
    const durationEl = document.getElementById('avg-session-duration');
    if (durationEl) {
      const durSec = Math.round(data.avgSessionDuration || 0);
      animateCountUp(durationEl, durSec, 800, v => Utils.format.duration(v));
    }

    // Animate conversion rate
    const convRateEl = document.getElementById('overall-conversion-rate');
    if (convRateEl) {
      const convVal = data.conversionRate != null ? Math.round(data.conversionRate * 10) : 0;
      animateCountUp(convRateEl, convVal, 800, v => (v / 10).toFixed(1) + '%');
    }

    // AI assistant referrals: count, share of referred visits, top assistants
    const aiEl = document.getElementById('ai-referrals');
    if (aiEl) animateCountUp(aiEl, data.aiReferralVisits || 0, 800, v => Utils.format.number(v));
    const aiDetailEl = document.getElementById('ai-referrals-detail');
    if (aiDetailEl) {
      const share = data.referredVisits ? (100 * (data.aiReferralVisits || 0) / data.referredVisits) : 0;
      const top = (data.aiReferrals || []).slice(0, 3).map(a => Utils.escapeHtml(a.label)).join(', ');
      aiDetailEl.textContent = data.aiReferralVisits
        ? `${share.toFixed(1)}% of referred visits · ${top}`
        : 'No visits from ChatGPT, Claude, Perplexity or similar yet';
    }
  },

  /**
   * Update sparkline charts with real time series data
   * @param {Array} timeSeries - Time series data points
   */
  updateSparklines(timeSeries) {
    if (!timeSeries || !timeSeries.length) return;

    // Hours, days or weeks without visits count as zero, as in Views over time: the server sends only those with views
    const { from, granularity } = this.timeSeriesPeriod();
    const filled = (field) => ChartManager.fillTimeSeries(
      timeSeries.map(point => ({ timestamp: point.timestamp, count: point[field] })), granularity, from
    ).map(point => point.count);
    const viewsData = filled('views');
    const visitorsData = filled('uniqueVisitors');

    if (document.getElementById('sparkline-views')) {
      ChartManager.createSparkline('sparkline-views', viewsData);
    }

    if (document.getElementById('sparkline-visitors')) {
      ChartManager.createSparkline('sparkline-visitors', visitorsData);
    }
  },

  /**
   * Calculate percentage change between two values
   * @param {number} current - Current value
   * @param {number} previous - Previous value
   * @returns {number} Percentage change; Infinity from 0 to anything, which is shown as "New"
   */
  calculatePercentChange(current, previous) {
    if (previous === 0) return current > 0 ? Infinity : 0;
    return ((current - previous) / previous) * 100;
  },

  /**
   * Update comparison metrics with previous period data
   * @param {Object} current - Current period data
   * @param {Object} previous - Previous period data
   */
  updateComparisons(current, previous) {
    if (!current || !previous) return;

    // Calculate percentage changes
    const viewsChange = this.calculatePercentChange(current.totalViews, previous.totalViews);
    const visitorsChange = this.calculatePercentChange(current.uniqueVisitors, previous.uniqueVisitors);

    // Update views comparison
    const viewsCompEl = document.getElementById('views-comparison');
    if (viewsCompEl) {
      const { text, className } = Utils.format.percentageChange(viewsChange);
      const previousFormatted = Utils.format.number(previous.totalViews);
      viewsCompEl.innerHTML = `
        ${text} <span class="comparison-period-label">vs previous period</span>
        <span class="comparison-detail">(${previousFormatted} previously)</span>
      `;
      viewsCompEl.className = `stat-card__comparison ${className}`;
    }

    // Update visitors comparison
    const visitorsCompEl = document.getElementById('visitors-comparison');
    if (visitorsCompEl) {
      const { text, className } = Utils.format.percentageChange(visitorsChange);
      const previousFormatted = Utils.format.number(previous.uniqueVisitors);
      visitorsCompEl.innerHTML = `
        ${text} <span class="comparison-period-label">vs previous period</span>
        <span class="comparison-detail">(${previousFormatted} previously)</span>
      `;
      visitorsCompEl.className = `stat-card__comparison ${className}`;
    }

    // Update bounce rate comparison (inverted: lower is better)
    const bounceCompEl = document.getElementById('bounce-comparison');
    if (bounceCompEl && current.bounceRate != null && previous.bounceRate != null) {
      const bounceChange = this.calculatePercentChange(current.bounceRate, previous.bounceRate);
      const { text } = Utils.format.percentageChange(bounceChange);
      // Invert colors: decrease = good (positive), increase = bad (negative)
      const className = bounceChange < 0 ? 'positive' : bounceChange > 0 ? 'negative' : '';
      const previousFormatted = previous.bounceRate.toFixed(1) + '%';
      bounceCompEl.innerHTML = `
        ${text} <span class="comparison-period-label">vs previous period</span>
        <span class="comparison-detail">(${previousFormatted} previously)</span>
      `;
      bounceCompEl.className = `stat-card__comparison ${className}`;
    }

    // Sessions comparison
    const sessionsCompEl = document.getElementById('sessions-comparison');
    if (sessionsCompEl && current.totalSessions != null && previous.totalSessions != null) {
      const sessionsChange = this.calculatePercentChange(current.totalSessions, previous.totalSessions);
      const { text, className } = Utils.format.percentageChange(sessionsChange);
      sessionsCompEl.innerHTML = `${text} <span class="comparison-period-label">vs previous period</span>`;
      sessionsCompEl.className = `stat-card__comparison ${className}`;
    }

    // Session duration comparison
    const durationCompEl = document.getElementById('session-duration-comparison');
    if (durationCompEl && current.avgSessionDuration != null && previous.avgSessionDuration != null) {
      const durationChange = this.calculatePercentChange(current.avgSessionDuration, previous.avgSessionDuration);
      const { text, className } = Utils.format.percentageChange(durationChange);
      durationCompEl.innerHTML = `${text} <span class="comparison-period-label">vs previous period</span>`;
      durationCompEl.className = `stat-card__comparison ${className}`;
    }

    // AI referrals comparison
    const aiCompEl = document.getElementById('ai-referrals-comparison');
    if (aiCompEl && current.aiReferralVisits != null && previous.aiReferralVisits != null) {
      const aiChange = this.calculatePercentChange(current.aiReferralVisits, previous.aiReferralVisits);
      const { text, className } = Utils.format.percentageChange(aiChange);
      aiCompEl.innerHTML = `${text} <span class="comparison-period-label">vs previous period</span>`;
      aiCompEl.className = `stat-card__comparison ${className}`;
    }

    // Conversion rate comparison
    const convCompEl = document.getElementById('conversion-rate-comparison');
    if (convCompEl && current.conversionRate != null && previous.conversionRate != null) {
      const convChange = this.calculatePercentChange(current.conversionRate, previous.conversionRate);
      const { text, className } = Utils.format.percentageChange(convChange);
      convCompEl.innerHTML = `${text} <span class="comparison-period-label">vs previous period</span>`;
      convCompEl.className = `stat-card__comparison ${className}`;
    }
  },

  /** The start of the chosen period and its bucket size, the same as the server's (getCurrentPeriod and generateTimeSeries) */
  timeSeriesPeriod() {
    const filter = this.state.currentFilter;
    const days = { '3d': 3, '7d': 7, '30d': 30, '365d': 365 }[filter];
    const from = new Date();
    if (filter === '24h') from.setHours(from.getHours() - 24); else from.setDate(from.getDate() - (days || 7));
    return { from, granularity: filter === '24h' ? 'hour' : (days || 7) <= 7 ? 'day' : 'week' };
  },

  /**
   * "Views over time" from the comparison report's time series, with the project's notes on it, and the notes of the
   * period listed under it (annotations.js). Also called again when a note is added or deleted.
   */
  renderTimeSeries() {
    const projectId = this.state.currentProjectId;
    const { from, granularity } = this.timeSeriesPeriod();
    AnnotationsManager.renderList(projectId, from, granularity);

    const timeseriesEl = document.getElementById('chart-timeseries');
    const tsData = this.state.data?.timeSeries;
    if (tsData?.length && timeseriesEl) {
      const timeData = tsData.map(point => ({ timestamp: point.timestamp, count: point.views }));
      ChartManager.createTimeSeriesChart('chart-timeseries', timeData, granularity, from, AnnotationsManager.notesFor(projectId));
    } else if (timeseriesEl) {
      Utils.dom.showEmptyState(timeseriesEl.parentElement, { illustration: '/assets/set_3/png/032-graph%20line.png', message: 'No time series data' });
    }
  },

  /**
   * Update all charts
   * @param {Object} data - Report data
   */
  updateCharts(data) {
    // Top Pages - Bar Chart with show more
    const pagesEl = document.getElementById('chart-pages');
    if (data.topPages?.length && pagesEl) {
      const allPages = Utils.aggregate.groupTopN(data.topPages, 10);
      this.renderBarChartWithShowMore('chart-pages', allPages, 5);
    } else if (pagesEl) {
      Utils.dom.showEmptyState(pagesEl.parentElement, { illustration: '/assets/set_3/png/023-page.png', message: 'No page views yet', hint: 'Page views will appear once visitors arrive' });
    }

    // Referrers - Icon Bar Chart with show more
    const referrersEl = document.getElementById('chart-referrers');
    if (data.referrers?.length && referrersEl) {
      const allReferrers = Utils.aggregate.groupTopN(data.referrers, 10);
      this.renderIconBarChartWithShowMore('chart-referrers', allReferrers, 'referrer', 5);
    } else if (referrersEl) {
      Utils.dom.showEmptyState(referrersEl.parentElement, { illustration: '/assets/set_3/png/031-seo.png', message: 'No referrer data', hint: 'Referrer data appears when visitors come from external sites' });
    }

    // Browsers, OS, Devices — charts with view toggles
    const chartConfigs = [
      { key: 'browsers', dataField: 'browsers', stateKey: 'browsersData', iconType: 'browser', emptyMsg: 'No browser data' },
      { key: 'os', dataField: 'oss', stateKey: 'osData', iconType: 'os', emptyMsg: 'No OS data' },
      { key: 'devices', dataField: 'devices', stateKey: 'devicesData', iconType: 'device', emptyMsg: 'No device data' },
    ];

    this.state.botViews = data.botViews || 0;
    chartConfigs.forEach(({ key, dataField, stateKey, iconType, emptyMsg }) => {
      const el = document.getElementById(`chart-${key}`);
      const items = this.withBots(key, Utils.aggregate.groupTopN(data[dataField] || [], 8));
      if (items.length && el) {
        this.state[stateKey] = data[dataField] || [];
        const chartType = localStorage.getItem(`chart-view-${key}`) || 'doughnut';
        this.renderChartByType(`chart-${key}`, items, chartType, iconType);
      } else if (el) {
        Utils.dom.showEmptyState(el.parentElement, { illustration: '/assets/set_3/png/022-computer.png', message: emptyMsg });
      }
    });

    // Custom Events - Icon Bar Chart (show section only when data exists)
    const customEventsSection = document.getElementById('custom-events-section');
    const customEventsEl = document.getElementById('chart-custom-events');
    if (data.customEvents?.length && customEventsEl) {
      if (customEventsSection) customEventsSection.style.display = '';
      
      // Use the premium proportional icon bar chart
      this.renderIconBarChartWithShowMore('chart-custom-events', data.customEvents, 'custom', 5);

      // Update annotation with total count and top event
      const annotation = document.getElementById('custom-events-annotation');
      if (annotation) {
        const totalEvents = data.customEvents.reduce((sum, e) => sum + e.value, 0);
        const topEvent = data.customEvents[0];
        annotation.textContent = `${Utils.format.number(totalEvents)} total \u00B7 Top: ${topEvent.label}`;
      }
    } else {
      if (customEventsSection) customEventsSection.style.display = 'none';
    }

    // Countries - Geographic visualization
    const countriesEl = document.getElementById('chart-countries');
    if (data.countries?.length && countriesEl && this.state.geoState?.view === 'cities') {
      // Drilled into a country: refresh its regions for the new data and carry on with the other charts
      this.drillDownToCountry(this.state.geoState.selectedCountry);
    } else if (data.countries?.length && countriesEl) {
      MapManager.createMap('chart-countries', data.countries);

      if (!MapManager._toggleInitialized) {
        MapManager.initViewToggle(data.countries);
        MapManager._toggleInitialized = true;
      } else if (MapManager.currentView === 'globe') {
        // createMap draws the country list; keep it hidden behind the globe when that is the chosen view
        MapManager.switchView('globe', data.countries);
      }

      // Attach drill-down listener only once
      if (!this._geoDrillDownListenerAttached) {
        this._geoDrillDownListenerAttached = true;
        window.addEventListener('chartBarClick', (e) => {
          // "Other" sums the countries after the top 10: there is no one country to open
          if (e.detail.chartId === 'chart-countries' && this.state.geoState?.view === 'countries' && e.detail.label !== 'Other') {
            this.drillDownToCountry(e.detail.label);
          }
        });
      }
    } else if (countriesEl) {
      Utils.dom.showEmptyState(countriesEl.parentElement, { illustration: '/assets/set_3/png/034-web%20optimization.png', message: 'No geographic data', hint: 'Geographic data requires a GeoIP database' });
    }

    this.renderTimeSeries();

    // Activity Heatmap
    const heatmapEl = document.getElementById('chart-heatmap');
    if (data.activityHeatmap?.length && heatmapEl) {
      ChartManager.createHeatmap('chart-heatmap', data.activityHeatmap);
      this.updatePeakTimeStats(data.activityHeatmap);
    } else if (heatmapEl) {
      Utils.dom.showEmptyState(heatmapEl.parentElement, { illustration: '/assets/set_3/png/005-board.png', message: 'No activity data yet' });
    }

    // Peak times analysis
    if (data.peakTimeAnalysis) {
      this.updatePeakTimes(data.peakTimeAnalysis);
    }

    // UTM Campaigns
    const utmSection = document.getElementById('utm-section');
    const hasUtm = data.utmSources?.length || data.utmMediums?.length || data.utmCampaigns?.length;
    if (utmSection) {
      utmSection.style.display = hasUtm ? '' : 'none';
      if (hasUtm) {
        if (data.utmSources?.length) ChartManager.createBarChart('chart-utm-sources', Utils.aggregate.groupTopN(data.utmSources, 8));
        if (data.utmMediums?.length) ChartManager.createBarChart('chart-utm-mediums', Utils.aggregate.groupTopN(data.utmMediums, 8));
        if (data.utmCampaigns?.length) ChartManager.createBarChart('chart-utm-campaigns', Utils.aggregate.groupTopN(data.utmCampaigns, 8));
      }
    }

    // Scroll Depth
    const scrollSection = document.getElementById('scroll-depth-section');
    if (scrollSection) {
      if (data.scrollDepthDistribution?.length) {
        scrollSection.style.display = '';
        ChartManager.createBarChart('chart-scroll-depth', data.scrollDepthDistribution);
      } else {
        scrollSection.style.display = 'none';
      }
    }

    // Entry & Exit Pages
    const entryExitSection = document.getElementById('entry-exit-section');
    if (entryExitSection) {
      if (data.entryPages?.length || data.exitPages?.length) {
        entryExitSection.style.display = '';
        if (data.entryPages?.length) {
          this.renderBarChartWithShowMore('chart-entry-pages', data.entryPages, 5);
        }
        if (data.exitPages?.length) {
          this.renderBarChartWithShowMore('chart-exit-pages', data.exitPages, 5);
        }
      } else {
        entryExitSection.style.display = 'none';
      }
    }

    // Outbound Links & File Downloads
    const outboundSection = document.getElementById('outbound-section');
    if (outboundSection) {
      if (data.outboundLinks?.length || data.fileDownloads?.length) {
        outboundSection.style.display = '';
        if (data.outboundLinks?.length) {
          this.renderBarChartWithShowMore('chart-outbound-links', data.outboundLinks, 5);
        } else {
          this.showChartEmpty('chart-outbound-links', 'No clicks on links to other sites in this period.');
        }
        if (data.fileDownloads?.length) {
          this.renderBarChartWithShowMore('chart-file-downloads', data.fileDownloads, 5);
        } else {
          this.showChartEmpty('chart-file-downloads', 'No file downloads in this period.');
        }
      } else {
        outboundSection.style.display = 'none';
      }
    }
  },

  /**
   * Update peak times annotation in heatmap header
   * @param {Object} peakData - Peak time analysis data
   */
  updatePeakTimes(peakData) {
    if (!peakData) return;

    // Store peak data for heatmap
    this.state.peakHour = peakData.peakHour;
    this.state.peakDay = peakData.peakDay;
  },

  /**
   * Start live feed updates
   */
  startLiveFeed() {
    // Clear existing interval
    if (this.state.liveInterval) {
      clearInterval(this.state.liveInterval);
    }

    // Initial load
    this.updateLiveFeed();
    this.updateRealtimeCount();

    // Update every 5 seconds
    this.state.liveInterval = setInterval(() => {
      this.updateLiveFeed();
      this.updateRealtimeCount();
    }, 5000);
  },

  async updateRealtimeCount() {
    if (this.state.realtimeDemo) return; // Skip API call in manual demo mode
    if (!this.state.currentProjectId) return;
    try {
      const data = await Utils.api.fetch(
        `/admin/projects/${this.state.currentProjectId}/realtime-count`,
        { useCache: false }
      );
      const el = document.getElementById('realtime-number');
      const count = data.activeVisitors || 0;

      if (el) {
        animateCountUp(el, count, 400, v => v.toString());
      }
    } catch (e) { /* silent fail for realtime */ }
  },

  setupRealtimeDemo() {
    const btn = document.getElementById('realtime-demo-btn');
    if (!btn) return;

    btn.addEventListener('click', () => {
      this.state.realtimeDemo = !this.state.realtimeDemo;
      btn.classList.toggle('active', this.state.realtimeDemo);

      const el = document.getElementById('realtime-number');
      if (this.state.realtimeDemo) {
        // Show random demo count between 5-42
        const demoCount = Math.floor(Math.random() * 38) + 5;
        if (el) animateCountUp(el, demoCount, 400, v => v.toString());
        
        // Show simulated feed items
        this.renderSimulatedLiveFeed(demoCount);
      } else {
        // Resume real data
        this.updateRealtimeCount();
        this.updateLiveFeed();
      }
    });
  },

  /**
   * Setup zoom toggle for Time Patterns section
   */
  setupTimePatternsZoom() {
    const toggle = document.getElementById('time-zoom-toggle');
    if (!toggle) return;

    const buttons = toggle.querySelectorAll('.view-toggle__btn');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        document.getElementById('heatmap-view').classList.toggle('hidden', view !== 'heatmap');
        document.getElementById('calendar-view').classList.toggle('hidden', view !== 'calendar');
        
        // Trigger resize to ensure charts render correctly
        window.dispatchEvent(new Event('resize'));
      });
    });
  },

  /**
   * Render simulated live feed items for demo mode
   */
  renderSimulatedLiveFeed(count) {
    const feedEl = document.getElementById('live-feed');
    if (!feedEl) return;

    const paths = this.state.currentProjectKind === 'app'
      ? ['/home', '/shop', '/shop/mug', '/cart', '/checkout', '/events', '/settings']
      : ['/', '/blog', '/pricing', '/docs', '/about', '/features', '/blog/new-release'];
    const locations = [
      { country: 'United States', city: 'New York', code: 'US' },
      { country: 'United Kingdom', city: 'London', code: 'GB' },
      { country: 'Germany', city: 'Berlin', code: 'DE' },
      { country: 'France', city: 'Paris', code: 'FR' },
      { country: 'Japan', city: 'Tokyo', code: 'JP' },
      { country: 'Canada', city: 'Toronto', code: 'CA' }
    ];

    const itemCount = Math.min(count, 8); // Show up to 8 simulated items
    let html = '';

    for (let i = 0; i < itemCount; i++) {
      const path = paths[Math.floor(Math.random() * paths.length)];
      const loc = locations[Math.floor(Math.random() * locations.length)];
      const flag = Utils.icons.countryFlag(loc.country);
      const time = Math.floor(Math.random() * 5); // 0-4 mins ago

      html += `
        <div class="live-feed__item">
          <div class="live-feed__path">${path}</div>
          <div class="live-feed__meta">
            ${flag ? `<span class="flag-emoji">${flag}</span> ` : ''}${loc.city}, ${loc.country} • ${time === 0 ? 'just now' : time + 'm ago'}
          </div>
        </div>`;
    }

    feedEl.innerHTML = html;
  },

  /**
   * Update live feed
   */
  async updateLiveFeed() {
    if (this.state.realtimeDemo) return; // The simulated feed stays while the demo toggle is on
    if (!this.state.currentProjectId) return;

    try {
      const data = await Utils.api.fetch(
        `/admin/projects/${this.state.currentProjectId}/live`,
        { useCache: false }
      );

      const feedEl = document.getElementById('live-feed');
      if (!feedEl) return;

      if (!data || data.length === 0) {
        feedEl.innerHTML = '<div class="text-muted">No recent activity</div>';
        return;
      }

      feedEl.innerHTML = data
        .map(
          (visit) => {
            const flag = visit.country ? Utils.icons.countryFlag(visit.country) : '';
            const location = Utils.escapeHtml(visit.city || 'Unknown');
            // A custom event shows its name, and the page it happened on next to the place and time
            const title = visit.eventName ? `Event: ${Utils.escapeHtml(visit.eventName)}` : Utils.escapeHtml(visit.path);
            const page = visit.eventName ? `${Utils.escapeHtml(visit.path)} • ` : '';
            return `
        <div class="live-feed__item">
          <div class="live-feed__path">${title}</div>
          <div class="live-feed__meta">
            ${page}${flag ? `<span class="flag-emoji">${flag}</span> ` : ''}${location} • ${Utils.time.relative(visit.timestamp)}
          </div>
        </div>`;
          }
        )
        .join('');
    } catch (error) {
      console.error('Failed to update live feed:', error);
      // Silently fail for live feed
    }
  },

  /**
   * Stop live feed updates
   */
  stopLiveFeed() {
    if (this.state.liveInterval) {
      clearInterval(this.state.liveInterval);
      this.state.liveInterval = null;
    }
    GlobeManager.stopPolling();
  },

  /**
   * Setup chart type toggles for browsers, OS, and devices
   */
  setupChartToggles() {
    const toggles = document.querySelectorAll('.view-toggle[data-chart]');

    toggles.forEach((toggle) => {
      const chartName = toggle.dataset.chart;
      const buttons = toggle.querySelectorAll('.view-toggle__btn');

      // Load saved preference
      const savedView =
        localStorage.getItem(`chart-view-${chartName}`) || 'doughnut';

      // Set initial button states
      buttons.forEach((btn) => {
        if (btn.dataset.view === savedView) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });

      // Add click handlers
      buttons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const view = btn.dataset.view;

          // Update button states
          buttons.forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');

          // Save preference
          localStorage.setItem(`chart-view-${chartName}`, view);

          // Recreate chart with new type
          this.updateChartType(chartName, view);
        });
      });
    });
  },

  /**
   * Render a chart by type, cleaning up previous DOM artifacts first.
   * Used by both initial render and view toggle handlers.
   * @param {string} chartId - Canvas element ID (e.g. 'chart-browsers')
   * @param {Array} items - Array of {label, value} objects
   * @param {string} type - 'doughnut' (drawn as a gauge), 'bar', or 'radar'
   * @param {string} iconType - Icon category: 'browser', 'os', 'device'
   */
  renderChartByType(chartId, items, type, iconType) {
    const canvas = document.getElementById(chartId);
    if (!canvas) return;

    // Clean up custom DOM elements from any previous chart type
    const container = canvas.parentElement;
    const card = container.parentElement;
    const iconBar = container.querySelector('.icon-bar-chart');
    if (iconBar) iconBar.remove();
    // Legend may be in container (old) or card (new placement)
    [container, card].forEach(el => {
      const legend = el?.querySelector('.icon-legend');
      if (legend) legend.remove();
    });
    canvas.style.display = '';

    container.classList.toggle('chart-card__container--radar', type === 'radar');
    container.classList.toggle('chart-card__container--gauge', type !== 'bar' && type !== 'radar');
    if (type === 'bar') {
      ChartManager.createIconBarChart(chartId, items, iconType);
    } else if (type === 'radar') {
      ChartManager.createRadarChart(chartId, items);
    } else {
      ChartManager.createGaugeChart(chartId, items, iconType);
    }
  },

  /**
   * Update chart type (doughnut, drawn as a gauge, bar, or radar) — called by toggle click handler
   * @param {string} chartName - 'browsers', 'os', or 'devices'
   * @param {string} type - 'doughnut' (drawn as a gauge), 'bar', or 'radar'
   */
  updateChartType(chartName, type) {
    if (!this.state.currentProjectId) return;

    const dataKey = `${chartName}Data`;
    const items = this.withBots(chartName, Utils.aggregate.groupTopN(this.state[dataKey] || [], 8));
    if (!items.length) return;

    const iconTypeMap = { browsers: 'browser', os: 'os', devices: 'device' };
    this.renderChartByType(`chart-${chartName}`, items, type, iconTypeMap[chartName]);
  },

  /**
   * The Browsers card ends with the bots the server turned away in the period (the report's botViews) as one
   * "Bots" row, after Other so it is never folded into it. A narrowed report has none.
   * @param {string} chartName - 'browsers', 'os', or 'devices'
   * @param {Array} items - The card's rows
   */
  withBots(chartName, items) {
    const bots = chartName === 'browsers' ? this.state.botViews : 0;
    return bots > 0 ? [...items, { label: 'Bots', value: bots }] : items;
  },

  /**
   * Setup table search and sorting
   */
  /**
   * Setup filter controls
   */
  setupFilters() {
    const dimensionSelect = document.getElementById('filter-dimension');
    const valueSelect = document.getElementById('filter-value');
    const clearBtn = document.getElementById('clear-filter');

    if (!dimensionSelect || !valueSelect || !clearBtn) return;

    dimensionSelect.addEventListener('change', (e) => {
      const dimension = e.target.value;
      if (!dimension) {
        this.clearFilter();
        return;
      }
      this.populateFilterValues(dimension);
    });

    valueSelect.addEventListener('change', (e) => {
      const value = e.target.value;
      const dimension = dimensionSelect.value;
      if (value && dimension) {
        this.applyFilter(dimension, value);
      }
    });

    clearBtn.addEventListener('click', () => this.clearFilter());
  },

  /**
   * Populate filter value dropdown based on selected dimension
   * @param {string} dimension - The dimension to filter by
   */
  populateFilterValues(dimension) {
    const valueSelect = document.getElementById('filter-value');
    const container = document.getElementById('filter-value-container');

    if (!valueSelect || !container || !this.state.data.current) return;
    // A narrowed report holds one value of its dimension, so it brings the values of all traffic with it
    const lists = this.state.data.filterOptions || this.state.data.current;

    // Map dimension to data key
    const dimKey = dimension === 'os' ? 'oss' : dimension === 'browser' ? 'browsers' :
                   dimension === 'device' ? 'devices' : dimension === 'country' ? 'countries' :
                   dimension === 'referrer' ? 'referrers' : null;

    if (!dimKey || !lists[dimKey]) return;

    // Clear existing options
    valueSelect.innerHTML = '<option value="">Select value...</option>';

    // Add options from current data
    // "Other" is the server's sum of what the top 10 leave out, not a value to filter by
    lists[dimKey].filter(item => item.label !== 'Other').forEach(item => {
      const option = document.createElement('option');
      option.value = item.label;
      option.textContent = `${dimension === 'country' ? Utils.icons.countryName(item.label) : item.label} (${item.value})`;
      valueSelect.appendChild(option);
    });

    // Show filter value container
    container.style.display = 'flex';
  },

  /**
   * After a report loads (the first one, another project or another period): list the chosen dimension's values from
   * it, and keep the chosen value only if the report still has it; otherwise nothing is filtered
   */
  syncFilterToReport() {
    const dimension = document.getElementById('filter-dimension')?.value;
    if (!dimension) return;
    this.populateFilterValues(dimension);
    const valueSelect = document.getElementById('filter-value');
    const { active, value } = this.state.filters;
    if (!active) return;
    if (this.state.filters.dimension === dimension && [...valueSelect.options].some(o => o.value === value)) {
      valueSelect.value = value;
    } else {
      this.state.filters = { dimension: null, value: null, active: false };
      const warning = document.querySelector('.filter-warning');
      if (warning) warning.style.display = 'none';
    }
  },

  /** True while Filter by narrows the whole report (country, device, browser, operating system), which the server does */
  filtersWholeReport() {
    const { active, dimension } = this.state.filters;
    return active && dimension !== 'referrer';
  },

  /** The report to draw charts from: narrowed to the chosen referrer when that is the filter, otherwise as loaded */
  chartData() {
    const { active, dimension, value } = this.state.filters;
    const current = this.state.data.current;
    return active && dimension === 'referrer' ? this.filterData(current, dimension, value) : current;
  },

  /**
   * Apply filter to dashboard data
   * @param {string} dimension - The dimension to filter by
   * @param {string} value - The value to filter for
   */
  applyFilter(dimension, value) {
    this.state.filters = { dimension, value, active: true };

    // Say what is narrowed and what is not
    const warning = document.querySelector('.filter-warning');
    if (warning) {
      const shown = dimension === 'country' ? Utils.icons.countryName(value) : value;
      warning.querySelector('span').textContent = this.filtersWholeReport()
        ? `Showing only ${shown}. Conversions, revenue, the calendar and Real-Time still show all traffic.`
        : `Only the referrer chart is narrowed to ${shown}. Every other number shows all traffic.`;
      warning.style.display = 'flex';
    }

    if (this.filtersWholeReport()) this.refreshReport();
    else this.updateCharts(this.chartData());
  },

  /**
   * Clear active filter
   */
  clearFilter() {
    const wasWholeReport = this.filtersWholeReport();
    this.state.filters = { dimension: null, value: null, active: false };

    // Reset UI
    const dimensionSelect = document.getElementById('filter-dimension');
    const valueContainer = document.getElementById('filter-value-container');
    const warning = document.querySelector('.filter-warning');

    if (dimensionSelect) dimensionSelect.value = '';
    if (valueContainer) valueContainer.style.display = 'none';
    if (warning) warning.style.display = 'none';

    // Back to all traffic
    if (wasWholeReport) this.refreshReport();
    else if (this.state.data.current) this.updateCharts(this.state.data.current);
  },

  /**
   * Filter data by dimension and value
   * @param {Object} data - The data to filter
   * @param {string} dimension - The dimension to filter by
   * @param {string} value - The value to filter for
   * @returns {Object} Filtered data
   */
  filterData(data, dimension, value) {
    if (!data) return data;

    const filtered = { ...data };

    // Map dimension to data key
    const dimKey = dimension === 'os' ? 'oss' : dimension === 'browser' ? 'browsers' :
                   dimension === 'device' ? 'devices' : dimension === 'country' ? 'countries' :
                   dimension === 'referrer' ? 'referrers' : null;

    if (dimKey && filtered[dimKey]) {
      filtered[dimKey] = filtered[dimKey].filter(item => item.label === value);
    }

    return filtered;
  },

  /**
   * Download a composed report CSV based on selected checkboxes in settings
   */
  downloadReport() {
    if (!this.state.data.current) {
      Utils.toast.error('No data to export');
      return;
    }

    const data = this.state.data.current;
    const projectName = document.getElementById('active-title')?.textContent || 'project';
    const timestamp = new Date().toISOString().split('T')[0];
    const lines = [];

    // Check which sections are selected (checkboxes use class + value)
    const checkedValues = new Set(
      Array.from(document.querySelectorAll('.export-section-cb:checked'))
        .filter(cb => !(this.state.currentProjectKind === 'app' && cb.closest('[data-web-only]')))
        .map(cb => cb.value)
    );
    const isChecked = (val) => checkedValues.has(val);

    if (isChecked('views-visitors')) {
      lines.push('PAGE VIEWS & VISITORS');
      lines.push(`Total views,${data.totalViews || 0}`);
      lines.push(`Unique visitors,${data.uniqueVisitors || 0}`);
      lines.push(`Bounce rate,${data.bounceRate != null ? data.bounceRate.toFixed(1) + '%' : 'N/A'}`);
      lines.push(`Total sessions,${data.totalSessions || 0}`);
      lines.push('');
    }

    if (isChecked('top-pages') && data.topPages?.length) {
      lines.push('TOP PAGES');
      lines.push('Path,Views');
      data.topPages.forEach(p => lines.push(`${Utils.export.cell(p.label)},${p.value}`));
      lines.push('');
    }

    if (isChecked('referrers') && data.referrers?.length) {
      lines.push('REFERRERS');
      lines.push('Referrer,Count');
      data.referrers.forEach(r => lines.push(`${Utils.export.cell(r.label)},${r.value}`));
      lines.push('');
    }

    if (isChecked('utm-campaigns') && (data.utmSources?.length || data.utmMediums?.length || data.utmCampaigns?.length)) {
      lines.push('UTM CAMPAIGNS');
      if (data.utmSources?.length) {
        lines.push('Source,Count');
        data.utmSources.forEach(s => lines.push(`${Utils.export.cell(s.label)},${s.value}`));
      }
      if (data.utmMediums?.length) {
        lines.push('Medium,Count');
        data.utmMediums.forEach(m => lines.push(`${Utils.export.cell(m.label)},${m.value}`));
      }
      if (data.utmCampaigns?.length) {
        lines.push('Campaign,Count');
        data.utmCampaigns.forEach(c => lines.push(`${Utils.export.cell(c.label)},${c.value}`));
      }
      lines.push('');
    }

    if (isChecked('tech')) {
      if (data.browsers?.length) {
        lines.push('BROWSERS');
        lines.push('Browser,Count');
        data.browsers.forEach(b => lines.push(`${Utils.export.cell(b.label)},${b.value}`));
        lines.push('');
      }
      if (data.oss?.length) {
        lines.push('OPERATING SYSTEMS');
        lines.push('OS,Count');
        data.oss.forEach(o => lines.push(`${Utils.export.cell(o.label)},${o.value}`));
        lines.push('');
      }
      if (data.devices?.length) {
        lines.push('DEVICES');
        lines.push('Device,Count');
        data.devices.forEach(d => lines.push(`${Utils.export.cell(d.label)},${d.value}`));
        lines.push('');
      }
    }

    if (isChecked('countries') && data.countries?.length) {
      lines.push('COUNTRIES & REGIONS');
      lines.push('Country,Visits');
      data.countries.forEach(c => lines.push(`${Utils.export.cell(c.label)},${c.value}`));
      if (data.regions?.length) {
        lines.push('');
        lines.push('Region,Visits');
        data.regions.forEach(r => lines.push(`${Utils.export.cell(r.label)},${r.value}`));
      }
      lines.push('');
    }

    if (isChecked('custom-events') && data.customEvents?.length) {
      lines.push('CUSTOM EVENTS');
      lines.push('Event,Count');
      data.customEvents.forEach(e => lines.push(`${Utils.export.cell(e.label)},${e.value}`));
      lines.push('');
    }

    if (isChecked('revenue') && typeof RevenueManager !== 'undefined' && RevenueManager.state.stats) {
      const { stats, breakdown, attribution } = RevenueManager.state;
      lines.push('REVENUE');
      lines.push('Currency,Net revenue,Refunds,Transactions,Average order value,Revenue per visitor');
      stats.currencies.forEach(c => lines.push(`${Utils.export.cell(c.currency)},${c.totalRevenue},${c.refunds},${c.transactions},${c.averageOrderValue},${c.revenuePerVisitor}`));
      if (breakdown.length) {
        lines.push('Event,Currency,Revenue,Refunds,Transactions');
        breakdown.forEach(b => lines.push(`${Utils.export.cell(b.eventName)},${Utils.export.cell(b.currency)},${b.revenue},${b.refunds},${b.transactions}`));
      }
      if (attribution.length) {
        lines.push('Source,Currency,Revenue,Refunds,Transactions');
        attribution.forEach(a => lines.push(`${Utils.export.cell(a.source)},${Utils.export.cell(a.currency)},${a.revenue},${a.refunds},${a.transactions}`));
      }
      lines.push('');
    }

    if (lines.length === 0) {
      Utils.toast.error('Select at least one section to export');
      return;
    }

    // Handle raw events separately (async)
    if (isChecked('raw-events')) {
      Utils.toast.info('Downloading report with raw events...');
      this.exportRawEventsForReport(lines, projectName, timestamp);
      return;
    }

    const csvData = lines.join('\n');
    Utils.export.downloadCSV(csvData, `${projectName}_report_${timestamp}.csv`);
    Utils.toast.success('Report downloaded');
  },

  /**
   * The events endpoint returns at most 10 000 rows; say so instead of exporting silently short
   */
  warnIfTruncated(data) {
    const exported = (data.events || []).length;
    if (data.total > exported) {
      Utils.toast.warning(`Exported the newest ${Utils.format.number(exported)} of ${Utils.format.number(data.total)} events`, 8000);
    }
  },

  /**
   * Export raw events and append to report lines
   */
  async exportRawEventsForReport(lines, projectName, timestamp) {
    try {
      const params = new URLSearchParams({ page: '0', limit: '10000', sortBy: 'timestamp', order: 'desc' });
      const data = await Utils.api.fetch(
        `/admin/projects/${this.state.currentProjectId}/events?${params}`
      );

      this.warnIfTruncated(data);
      lines.push('RAW EVENTS');
      lines.push('Timestamp,Type,Path,Country,City,Browser,Device,Duration');
      (data.events || []).forEach(e => {
        const cells = [e.timestamp, e.eventType, e.path, e.country, e.city, e.browser, e.device].map(Utils.export.cell);
        lines.push(`${cells.join(',')},${e.duration || 0}`);
      });

      const csvData = lines.join('\n');
      Utils.export.downloadCSV(csvData, `${projectName}_report_${timestamp}.csv`);
      Utils.toast.success('Report downloaded');
    } catch (error) {
      console.error('Failed to export raw events:', error);
      // Download without raw events
      const csvData = lines.join('\n');
      Utils.export.downloadCSV(csvData, `${projectName}_report_${timestamp}.csv`);
      Utils.toast.success('Report downloaded (without raw events)');
    }
  },

  /**
   * Load contribution calendar
   */
  async loadContributionCalendar() {
    if (!this.state.currentProjectId) return;

    try {
      const calendar = await Utils.api.fetch(`/admin/projects/${this.state.currentProjectId}/calendar`);
      this.renderContributionCalendar(calendar);
    } catch (error) {
      console.error('Failed to load contribution calendar:', error);
      // Not the previous project's calendar
      const container = document.getElementById('contribution-calendar');
      if (container) Utils.dom.showError(container, 'Failed to load calendar', () => this.loadContributionCalendar());
    }
  },

  /**
   * Load goals and funnels data
   */
  async loadGoalsAndFunnels() {
    if (!this.state.currentProjectId) return;

    try {
      const [goalStats, funnels] = await Promise.all([
        GoalsManager.loadGoalStats(this.state.currentProjectId, this.state.currentFilter),
        GoalsManager.loadFunnels(this.state.currentProjectId)
      ]);

      GoalsManager.renderGoals(goalStats);
      GoalsManager.renderFunnels(funnels, this.state.currentProjectId, this.state.currentFilter);
    } catch (error) {
      console.error('Failed to load goals and funnels:', error);
      // A failed load is not "no goals yet"
      ['goals-list', 'funnels-list'].forEach(id => {
        const container = document.getElementById(id);
        if (container) Utils.dom.showError(container, 'Failed to load', () => this.loadGoalsAndFunnels());
      });
    }
  },

  /**
   * Initialize segments modal when project is available
   */
  setupSegmentsInit() {
    // Will be initialized per-project in loadSegments
  },

  /**
   * Load and render segments for current project
   */
  async loadSegments() {
    if (!this.state.currentProjectId) return;

    try {
      if (typeof SegmentsManager !== 'undefined') {
        const segments = await SegmentsManager.loadSegments(this.state.currentProjectId);
        SegmentsManager.renderSegments(segments, this.state.currentProjectId, this.state.currentFilter);
      }
    } catch (error) {
      console.error('Failed to load segments:', error);
    }
  },

  /**
   * Wire the email reports dialog to the current project
   */
  loadEmailReports() {
    if (!this.state.currentProjectId) return;
    if (typeof EmailReportsManager !== 'undefined') EmailReportsManager.initModal(this.state.currentProjectId);
  },

  /**
   * Load and render revenue data for current project
   */
  async loadRevenue() {
    if (!this.state.currentProjectId) return;

    try {
      if (typeof RevenueManager !== 'undefined') {
        RevenueManager.initGuide();
        await RevenueManager.loadRevenue(this.state.currentProjectId, this.state.currentFilter);
        RevenueManager.render(this.state.currentProjectId);
      }
    } catch (error) {
      console.error('Failed to load revenue data:', error);
    }
  },

  /**
   * Render contribution calendar
   * @param {Object} calendar - Calendar data
   */
  renderContributionCalendar(calendar) {
    const container = document.getElementById('contribution-calendar');
    if (!container) return;
    if (!calendar.days.length) {
      Utils.dom.showEmptyState(container, { message: 'No activity recorded yet' });
      return;
    }

    // Create date map for quick lookup
    const dateMap = new Map(calendar.days.map(day => [day.date, day]));

    // Calendar dates are plain "YYYY-MM-DD" in the server's zone; keep them as local calendar days
    // (new Date("2026-01-01") would mean UTC midnight and shift a day west of Greenwich)
    const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const formatDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const startDate = parseDay(calendar.startDate);
    const endDate = parseDay(calendar.endDate);

    // Every day gets its place: a column per week (starting on Sunday) and a row per weekday.
    // Grid row 1 holds the month names and grid column 1 the day names.
    const gridStart = new Date(startDate);
    gridStart.setDate(startDate.getDate() - startDate.getDay());
    const weekOf = (d) => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()) - gridStart) / (7 * 24 * 60 * 60 * 1000));
    const weeksCount = weekOf(endDate) + 1;

    let html = `<div class="contribution-grid" style="--weeks: ${weeksCount}">`;

    // Month names, above the week in which each month starts
    html += '<div class="contribution-months">';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let labelledUpTo = -3;
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const week = weekOf(d);
      // The first month is named at the first column; the others where they begin. Skip a name that would overlap the last one.
      if ((d.getTime() === startDate.getTime() || d.getDate() === 1) && week - labelledUpTo >= 3) {
        html += `<span style="grid-column: ${week + 2}">${months[d.getMonth()]}</span>`;
        labelledUpTo = week;
      }
    }
    html += '</div>';

    // Day names
    const dayLabels = ['Mon', 'Wed', 'Fri'];
    html += '<div class="contribution-days">';
    dayLabels.forEach((day, i) => {
      html += `<span style="grid-row: ${i * 2 + 3}">${day}</span>`;
    });
    html += '</div>';

    // One cell per day
    html += '<div class="contribution-cells">';
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateStr = formatDay(d);
      const dayData = dateMap.get(dateStr);
      const level = dayData?.level || 0;
      const visits = dayData?.visits || 0;
      const uniqueVisitors = dayData?.uniqueVisitors || 0;

      html += `
          <div class="contribution-cell"
               style="grid-column: ${weekOf(d) + 2}; grid-row: ${d.getDay() + 2}"
               data-level="${level}"
               data-date="${dateStr}"
               data-visits="${visits}"
               data-unique="${uniqueVisitors}"
               data-tooltip="${this.formatContributionTooltip(dateStr, visits, uniqueVisitors)}">
          </div>
        `;
    }
    html += '</div></div>';

    container.innerHTML = html;
  },

  /**
   * Format contribution tooltip
   * @param {string} date - Date string
   * @param {number} visits - Number of visits
   * @param {number} uniqueVisitors - Number of unique visitors
   * @returns {string} Tooltip text
   */
  formatContributionTooltip(date, visits, uniqueVisitors) {
    const dateObj = new Date(date);
    const formatted = dateObj.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });

    return visits === 0
      ? `${formatted}: No activity`
      : `${formatted}: ${visits} visits, ${uniqueVisitors} unique visitors`;
  },

  /**
   * Set up demo data generator modal and handlers
   */
  setupDemoDataGenerator() {
    const generateBtn = document.getElementById('generate-demo-btn');
    const modal = document.getElementById('demo-data-modal');
    const closeBtn = document.getElementById('close-demo-modal');
    const cancelBtn = document.getElementById('cancel-demo-btn');
    const confirmBtn = document.getElementById('confirm-demo-btn');

    if (!generateBtn || !modal) return;

    // Show button when project is selected
    const observer = new MutationObserver(() => {
      if (this.state.currentProjectId && this.isDemoProject()) {
        generateBtn.style.display = 'flex';
      } else {
        generateBtn.style.display = 'none';
      }
    });

    observer.observe(document.getElementById('dashboard-content'), {
      attributes: true,
      attributeFilter: ['class']
    });

    // Open modal
    generateBtn.addEventListener('click', () => {
      modal.classList.add('show');
      Utils.focusTrap.openModal(modal, () => modal.classList.remove('show'));
    });

    // Close modal handlers
    const closeModal = () => {
      modal.classList.remove('show');
    };

    closeBtn.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);

    // Generate demo data
    confirmBtn.addEventListener('click', async () => {
      const count = parseInt(document.getElementById('demo-count').value) || 500;
      const originalText = confirmBtn.textContent;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Generating…';
      try {
        await this.generateDemoData(count);
      } finally {
        confirmBtn.disabled = false;
        confirmBtn.textContent = originalText;
      }
      closeModal();
    });
  },

  /**
   * Generate demo data for current project
   * @param {number} count - Number of events to generate
   */
  async generateDemoData(count) {
    if (!this.state.currentProjectId) {
      Utils.toast.error('No project selected');
      return;
    }

    if (count < 0 || count > 3000) {
      Utils.toast.error('Count must be between 0 and 3000');
      return;
    }

    try {
      Utils.toast.info(`Generating ${count} demo events...`);

      const timeScope = parseInt(document.getElementById('demo-time-scope')?.value) || 30;

      const response = await fetch(`/admin/projects/${this.state.currentProjectId}/demo-data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count, timeScope })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to generate demo data');
      }

      const result = await response.json();
      Utils.toast.success(`Generated ${result.generated} demo events`);

      // Reload project data
      await this.refreshReport();
    } catch (error) {
      console.error('Demo data generation failed:', error);
      Utils.toast.error(error.message || 'Failed to generate demo data');
    }
  },

  /**
   * Create or browse an existing demo project: "Demo project" is a website, "Demo app" an app
   */
  async createOrBrowseDemoProject(kind = 'website') {
    const demoName = kind === 'app' ? 'Demo app' : 'Demo project';
    try {
      // Check if this demo project already exists
      const projects = await Utils.api.fetch('/admin/projects', { useCache: true });
      const demoProject = projects?.find(p => p.name === demoName);

      if (demoProject) {
        // Navigate to existing demo project
        this.selectProject(demoProject.id, demoProject.name);
        return;
      }

      // Create a new demo project
      Utils.toast.info(`Creating ${demoName}...`);
      await Utils.api.post('/admin/projects', {
        name: demoName,
        domain: kind === 'app' ? 'com.example.cornershop' : 'demo.example.com',
        kind,
      });

      // Reload and find the new demo project
      Utils.cache.clear('/admin/projects');
      const updatedProjects = await Utils.api.fetch('/admin/projects', { useCache: true });
      const newDemo = updatedProjects?.find(p => p.name === demoName);

      if (newDemo) {
        // Generate demo data
        await fetch(`/admin/projects/${newDemo.id}/demo-data`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: 500, timeScope: 30 }),
        });

        await this.loadProjects();
        this.selectProject(newDemo.id, newDemo.name);
        Utils.toast.success(`${demoName} created with sample data!`);
      }
    } catch (error) {
      console.error('Failed to create demo project:', error);
      Utils.toast.error('Failed to create demo project');
    }
  },

  /**
   * Setup modal close handlers
   */
  setupModals() {
    // Generic modal closer for backdrop and X button
    document.querySelectorAll('.modal-backdrop, .modal-close').forEach(el => {
      el.addEventListener('click', (e) => {
        const modal = e.target.closest('.modal');
        if (modal) modal.classList.remove('show');
      });
    });

    // Prevent content clicks from closing modal
    document.querySelectorAll('.modal-content').forEach(el => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });

    // Auto-release focus trap whenever any dialog modal loses its 'show' class
    document.querySelectorAll('.modal[role="dialog"]').forEach(modal => {
      new MutationObserver(() => {
        if (!modal.classList.contains('show')) {
          Utils.focusTrap.closeModal();
        }
      }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    });
  },

  /**
   * Setup settings panel with project information
   */
  setupSettingsPanel() {
    const modal = document.getElementById('settings-modal');
    const openBtn = document.getElementById('open-settings-btn');
    const saveBtn = document.getElementById('save-settings');
    const cancelBtn = document.getElementById('cancel-settings');
    const copyProjectKeyBtn = document.getElementById('copy-project-api-key');
    const kindButtons = modal.querySelectorAll('#setting-project-kind [data-kind]');
    kindButtons.forEach(btn => btn.addEventListener('click', () => this.pressKind(kindButtons, btn.dataset.kind)));
    const connectTab = () => (this.state.currentProjectKind === 'app' ? 'android' : 'website');
    const rotateProjectKeyBtn = document.getElementById('rotate-project-api-key');

    if (!modal || !openBtn) return;

    // Tabs: one panel at a time. Save only applies to the Project and Preferences tabs.
    const tabs = [...modal.querySelectorAll('[data-settings-tab]')];
    const showTab = (name) => {
      tabs.forEach(tab => {
        const on = tab.dataset.settingsTab === name;
        tab.classList.toggle('active', on);
        tab.setAttribute('aria-selected', String(on));
      });
      modal.querySelectorAll('[data-settings-panel]').forEach(panel => {
        panel.classList.toggle('active', panel.dataset.settingsPanel === name);
      });
      const saves = name === 'project' || name === 'preferences';
      saveBtn.classList.toggle('hidden', !saves);
      cancelBtn.textContent = saves ? 'Cancel' : 'Close';
    };
    // Without a project there is nothing to show on the Project and Connect tabs
    const setProjectTab = (available) => {
      modal.querySelectorAll('[data-settings-tab="project"], [data-settings-tab="code"]').forEach(tab => {
        tab.classList.toggle('hidden', !available);
        if (!available && tab.classList.contains('active')) showTab('preferences');
      });
    };
    tabs.forEach(tab => tab.addEventListener('click', () => showTab(tab.dataset.settingsTab)));

    openBtn.addEventListener('click', () => {
      // Show modal immediately
      modal.classList.add('show');
      Utils.focusTrap.openModal(modal, () => modal.classList.remove('show'));

      // Load dashboard settings (synchronous)
      const settings = SettingsManager.load();
      document.getElementById('setting-time-format').value = settings.timeFormat;
      document.getElementById('setting-date-format').value = settings.dateFormat;
      document.getElementById('setting-heatmap-colors').value = settings.heatmapColors;

      // Load project information asynchronously (don't block modal from showing)
      if (this.state.currentProjectId) {
        setProjectTab(true);
        showTab('project');
        // Empty while loading (the placeholder says so): Save only renames to what the field holds, and never to nothing
        ['setting-project-name', 'setting-project-domain'].forEach(id => {
          const field = document.getElementById(id);
          field.value = '';
          field.placeholder = 'Loading...';
        });
        document.getElementById('setting-project-api-key').textContent = 'Loading...';
        document.getElementById('settings-connect').innerHTML = '';

        // Widgets lab: show whether this project's tracking ID may read the widget endpoints
        const widgetsToggle = document.getElementById('setting-project-widgets');
        if (widgetsToggle) {
          widgetsToggle.disabled = true;
          Utils.api.fetch(`/admin/projects/${this.state.currentProjectId}/widgets`)
            .then(access => {
              widgetsToggle.checked = access.enabled;
              widgetsToggle.disabled = false;
            })
            .catch(error => console.error('Failed to load widget access:', error));
        }

        // Load data in background
        Utils.api.fetch('/admin/projects', { useCache: true }).then(projects => {
          const currentProject = projects.find(p => p.id === this.state.currentProjectId);

          if (currentProject) {
            document.getElementById('setting-project-name').value = currentProject.name;
            document.getElementById('setting-project-domain').value = currentProject.domain;
            document.getElementById('setting-project-api-key').textContent = currentProject.apiKey;
            this.pressKind(kindButtons, currentProject.kind || 'website');
            ConnectGuide.render(document.getElementById('settings-connect'), {
              key: currentProject.apiKey, tab: connectTab(), idPrefix: 'settings-connect',
            });
          } else {
            setProjectTab(false);
          }
        }).catch(error => {
          console.error('Failed to load project info:', error);
          setProjectTab(false);
        });
      } else {
        setProjectTab(false);
      }

    });

    saveBtn.addEventListener('click', async () => {
      // Save dashboard settings
      const settings = {
        timeFormat: document.getElementById('setting-time-format').value,
        dateFormat: document.getElementById('setting-date-format').value,
        heatmapColors: document.getElementById('setting-heatmap-colors').value,
      };
      SettingsManager.save(settings);

      // Save the project's name and what it tracks, if either changed
      if (this.state.currentProjectId) {
        const newName = document.getElementById('setting-project-name')?.value.trim();
        const newKind = modal.querySelector('#setting-project-kind [aria-pressed="true"]')?.dataset.kind;
        const kindChanged = newKind !== undefined && newKind !== this.state.currentProjectKind;
        if (newName && (newName !== this.state.currentProjectName || kindChanged)) {
          try {
            await Utils.api.post(`/admin/projects/${this.state.currentProjectId}`, {
              name: newName,
              kind: newKind,
            });
            if (kindChanged) this.applyProjectKind(newKind);

            // Update the title display
            this.state.currentProjectName = newName;
            const titleEl = document.getElementById('active-title');
            if (titleEl) titleEl.textContent = newName;

            // Reload projects list (the cached copy still has the old name)
            Utils.cache.clear('/admin/projects');
            await this.loadProjects();
          } catch (error) {
            console.error('Failed to update project:', error);
            Utils.toast.error('Failed to update project');
            return;
          }
        }
      }

      modal.classList.remove('show');
      Utils.toast.success('Settings saved');

      // Refresh dashboard to apply settings
      this.refreshReport();
      this.updateTimeFilterLabels();
    });

    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => modal.classList.remove('show'));
    }

    // Download report button
    const downloadReportBtn = document.getElementById('download-report-btn');
    if (downloadReportBtn) {
      downloadReportBtn.addEventListener('click', () => {
        this.downloadReport();
      });
    }

    // Manage email reports button (in settings modal)
    const manageEmailReportsBtn = document.getElementById('manage-email-reports-btn');
    if (manageEmailReportsBtn) {
      manageEmailReportsBtn.addEventListener('click', () => {
        modal.classList.remove('show');
        this.loadEmailReports();
        const emailReportsModal = document.getElementById('email-reports-modal');
        if (emailReportsModal) {
          emailReportsModal.classList.add('show');
          Utils.focusTrap.openModal(emailReportsModal, () => emailReportsModal.classList.remove('show'));
        }
      });
    }

    // Copy project API key handler
    if (copyProjectKeyBtn) {
      copyProjectKeyBtn.addEventListener('click', () => {
        const key = document.getElementById('setting-project-api-key')?.textContent;
        if (key) {
          navigator.clipboard.writeText(key);
          Utils.toast.success('API key copied!');
        }
      });
    }

    // Widgets on/off for this project: saved at once, put back if the server refuses
    document.getElementById('setting-project-widgets')?.addEventListener('change', async (e) => {
      const toggle = e.target;
      try {
        const response = await fetch(`/admin/projects/${this.state.currentProjectId}/widgets`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: toggle.checked })
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        Utils.toast.success(toggle.checked ? 'Widgets are on for this project' : 'Widgets are off for this project');
      } catch (error) {
        console.error('Failed to change widget access:', error);
        toggle.checked = !toggle.checked;
        Utils.toast.error('Failed to change widgets');
      }
    });

    // Rotate project API key handler
    if (rotateProjectKeyBtn) {
      rotateProjectKeyBtn.addEventListener('click', async () => {
        if (!this.state.currentProjectId) return;
        if (!confirm('Rotate the API key? The old key will stop working immediately and your tracker script must be updated.')) return;

        const originalText = rotateProjectKeyBtn.innerHTML;
        rotateProjectKeyBtn.disabled = true;
        rotateProjectKeyBtn.innerHTML = '<i class="ri-loader-4-line"></i> Rotating…';

        try {
          const result = await Utils.api.post(`/admin/projects/${this.state.currentProjectId}/rotate-api-key`, {});
          if (!result?.apiKey) throw new Error('No API key in response');
          document.getElementById('setting-project-api-key').textContent = result.apiKey;
          ConnectGuide.render(document.getElementById('settings-connect'), {
            key: result.apiKey, tab: connectTab(), idPrefix: 'settings-connect',
          });
          Utils.cache.clear('/admin/projects');
          await this.loadProjects();
          Utils.toast.success('API key rotated. Update your tracker script.');
        } catch (error) {
          console.error('Failed to rotate API key:', error);
          Utils.toast.error('Failed to rotate API key');
        } finally {
          rotateProjectKeyBtn.disabled = false;
          rotateProjectKeyBtn.innerHTML = originalText;
        }
      });
    }

    // Listen for settings changes and update heatmap colors
    window.addEventListener('settingsChanged', (e) => {
      // Update contribution calendar colors
      const calendar = document.getElementById('contribution-calendar');
      if (calendar) {
        calendar.className = `heatmap-${e.detail.heatmapColors}`;
      }

      // Rebuild activity heatmap with new color
      if (this.state.data?.current?.activityHeatmap?.length) {
        ChartManager.createHeatmap('chart-heatmap', this.state.data.current.activityHeatmap);
      }
    });
  },

  /**
   * Setup raw events viewer with pagination
   */
  setupRawEventsViewer() {
    const modal = document.getElementById('raw-events-modal');
    const openBtn = document.getElementById('view-raw-events-btn');

    if (!modal || !openBtn) return;

    openBtn.addEventListener('click', () => {
      modal.classList.add('show');
      Utils.focusTrap.openModal(modal, () => modal.classList.remove('show'));
      this.loadRawEvents(0);
    });

    document.getElementById('raw-events-next')?.addEventListener('click', () => {
      const page = parseInt(modal.dataset.page || '0');
      this.loadRawEvents(page + 1);
    });

    document.getElementById('raw-events-prev')?.addEventListener('click', () => {
      const page = parseInt(modal.dataset.page || '0');
      if (page > 0) this.loadRawEvents(page - 1);
    });

    ['raw-events-type', 'raw-events-sort'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => this.loadRawEvents(0));
    });

    document.getElementById('export-raw-events')?.addEventListener('click', () => {
      this.exportRawEvents();
    });
  },

  /**
   * Load raw events data with pagination and filtering
   * @param {number} page - Page number to load
   */
  async loadRawEvents(page = 0) {
    if (!this.state.currentProjectId) return;

    const modal = document.getElementById('raw-events-modal');
    const tbody = document.getElementById('raw-events-tbody');
    const limit = 50;

    const filterType = document.getElementById('raw-events-type')?.value || '';
    const sortValue = document.getElementById('raw-events-sort')?.value || 'timestamp-desc';
    const [sortBy, order] = sortValue.split('-');

    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        sortBy,
        order,
        ...(filterType && { filter: filterType })
      });

      const data = await Utils.api.fetch(
        `/admin/projects/${this.state.currentProjectId}/events?${params}`
      );

      if (!data.events || data.events.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="cell-placeholder">No events found</td></tr>';
      } else {
        const today = new Date().toDateString();
        tbody.innerHTML = data.events.map(e => {
          const badgeClass = e.eventType === 'pageview' ? 'primary' : e.eventType === 'custom' ? 'accent' : 'secondary';
          const typeLabel = e.eventType === 'custom' && e.eventName ? `custom: ${Utils.escapeHtml(e.eventName)}` : Utils.escapeHtml(e.eventType);
          
          // Timestamp logic
          const dateDate = new Date(e.timestamp);
          const isToday = dateDate.toDateString() === today;
          const timestampDisplay = isToday 
            ? Utils.time.formatTime(e.timestamp)
            : `<div class="stack-tight"><span class="text-em-sm text-muted">${Utils.time.formatDate(e.timestamp)}</span><span>${Utils.time.formatTime(e.timestamp)}</span></div>`;

          // Location logic
          const flag = e.country ? Utils.icons.countryFlag(e.country) : '';
          const countryName = Utils.icons.countryName(e.country) || 'Unknown';
          const regionName = e.city || e.region || '';
          const locationDisplay = `<div class="event-location">
            ${flag ? `<span class="flag-emoji">${flag}</span>` : ''}
            <div class="stack-tight">
                <span>${Utils.escapeHtml(countryName)}</span>
                ${regionName ? `<span class="text-em-sm text-muted">${Utils.escapeHtml(regionName)}</span>` : ''}
            </div>
          </div>`;

          // Path logic
          const pathDisplay = `<code class="event-path">${Utils.escapeHtml(e.path)}</code>`;

          return `
          <tr>
            <td class="nowrap">${timestampDisplay}</td>
            <td><span class="badge badge-${badgeClass}">${typeLabel}</span></td>
            <td class="cell-path">${pathDisplay}</td>
            <td>${locationDisplay}</td>
            <td class="cell-truncate" title="${Utils.escapeHtml(e.browser)}">${Utils.escapeHtml(e.browser || 'Unknown')}</td>
            <td class="cell-truncate" title="${Utils.escapeHtml(e.device)}">${Utils.escapeHtml(e.device || 'Unknown')}</td>
            <td>${e.duration || 0}s</td>
          </tr>
        `}).join('');
      }

      modal.dataset.page = page.toString();
      modal.dataset.totalEvents = data.total.toString();

      document.getElementById('raw-events-info').textContent =
        `Showing ${page * limit + 1}-${Math.min((page + 1) * limit, data.total)} of ${data.total}`;

      document.getElementById('raw-events-prev').disabled = page === 0;
      document.getElementById('raw-events-next').disabled = (page + 1) * limit >= data.total;

    } catch (error) {
      console.error('Failed to load raw events:', error);
      Utils.toast.error('Failed to load events');
      tbody.innerHTML = '<tr><td colspan="7" class="cell-placeholder cell-placeholder--error">Error loading events</td></tr>';
    }
  },

  /**
   * Export raw events to CSV
   */
  async exportRawEvents() {
    if (!this.state.currentProjectId) return;

    try {
      const filterType = document.getElementById('raw-events-type')?.value || '';
      const sortValue = document.getElementById('raw-events-sort')?.value || 'timestamp-desc';
      const [sortBy, order] = sortValue.split('-');

      const params = new URLSearchParams({
        page: '0',
        limit: '10000', // Get more for export
        sortBy,
        order,
        ...(filterType && { filter: filterType })
      });

      const data = await Utils.api.fetch(
        `/admin/projects/${this.state.currentProjectId}/events?${params}`
      );
      this.warnIfTruncated(data);

      const csvData = Utils.export.toCSV(
        data.events.map(e => ({
          timestamp: e.timestamp,
          type: e.eventType,
          path: e.path,
          referrer: e.referrer || '',
          country: e.country || '',
          city: e.city || '',
          browser: e.browser || '',
          os: e.os || '',
          device: e.device || '',
          duration: e.duration || 0
        })),
        ['timestamp', 'type', 'path', 'referrer', 'country', 'city', 'browser', 'os', 'device', 'duration']
      );

      const projectName = document.getElementById('active-title')?.textContent || 'project';
      const timestamp = new Date().toISOString().split('T')[0];
      const filename = `${projectName}_raw_events_${timestamp}.csv`;

      Utils.export.downloadCSV(csvData, filename);
      Utils.toast.success(`Exported ${data.events.length} events`);
    } catch (error) {
      console.error('Failed to export raw events:', error);
      Utils.toast.error('Failed to export events');
    }
  },

  /**
   * Update the peak time summary cards based on heatmap data
   * @param {Array} heatmapData - Array of {dayOfWeek, hourOfDay, count}
   */
  updatePeakTimeStats(heatmapData) {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    if (!heatmapData || !heatmapData.length) {
      document.getElementById('peak-day-value').textContent = '-';
      document.getElementById('peak-hour-value').textContent = '-';
      document.getElementById('peak-day-count').textContent = '0 visits';
      document.getElementById('peak-hour-count').textContent = '0 visits';
      document.getElementById('peak-month-value').textContent = '-';
      document.getElementById('peak-month-count').textContent = '0 visits';
      return;
    }

    // 1. Peak Day
    const dayCounts = new Array(7).fill(0);
    heatmapData.forEach(d => { dayCounts[d.dayOfWeek] += d.count; });
    const maxDayIdx = dayCounts.indexOf(Math.max(...dayCounts));
    document.getElementById('peak-day-value').textContent = days[maxDayIdx];
    document.getElementById('peak-day-count').textContent = `${Utils.format.number(dayCounts[maxDayIdx])} visits`;

    // 2. Peak Hour
    const hourCounts = new Array(24).fill(0);
    heatmapData.forEach(d => { hourCounts[d.hourOfDay] += d.count; });
    const maxHourIdx = hourCounts.indexOf(Math.max(...hourCounts));
    const hourLabel = maxHourIdx === 0 ? '12 AM' : maxHourIdx === 12 ? '12 PM' : maxHourIdx > 12 ? `${maxHourIdx - 12} PM` : `${maxHourIdx} AM`;
    document.getElementById('peak-hour-value').textContent = hourLabel;
    document.getElementById('peak-hour-count').textContent = `${Utils.format.number(hourCounts[maxHourIdx])} visits`;

    // 3. Top Month
    const peakMonthVal = document.getElementById('peak-month-value');
    const peakMonthCount = document.getElementById('peak-month-count');
    
    if (this.state.data?.timeSeries?.length) {
        const monthCounts = {};
        this.state.data.timeSeries.forEach(ts => {
            const date = new Date(ts.timestamp);
            const m = months[date.getMonth()];
            monthCounts[m] = (monthCounts[m] || 0) + ts.views;
        });
        const entries = Object.entries(monthCounts).sort((a,b) => b[1] - a[1]);
        if (entries.length) {
            peakMonthVal.textContent = entries[0][0];
            peakMonthCount.textContent = `${Utils.format.number(entries[0][1])} visits`;
        } else {
            peakMonthVal.textContent = '-';
            peakMonthCount.textContent = 'No monthly data';
        }
    } else {
        const now = new Date();
        peakMonthVal.textContent = months[now.getMonth()];
        peakMonthCount.textContent = 'Current period';
    }
  },

  /**
   * Setup geographic drill-down functionality
   */
  setupGeographicDrillDown() {
    const backBtn = document.getElementById('geo-back-btn');
    if (!backBtn) return;

    backBtn.addEventListener('click', () => {
      this.state.geoState.view = 'countries';
      this.state.geoState.selectedCountry = null;
      this.state.geoState.loading = null; // a country still loading is no longer wanted
      document.getElementById('geo-title').textContent = 'Geographic distribution';
      backBtn.style.display = 'none';

      // Restore countries view using the icon bar chart (proportional bars)
      if (this.state.data.current?.countries) {
        this.renderIconBarChartWithShowMore('chart-countries', this.state.data.current.countries, 'country', 5);
      }
    });
  },

  /**
   * Drill down to a country's regions (or cities where no region was recorded): all of its page views in the period,
   * from the server
   * @param {string} countryName - Country name to drill down into
   */
  async drillDownToCountry(countryName) {
    const projectId = this.state.currentProjectId;
    const filter = this.state.currentFilter;
    this.state.geoState.loading = countryName;
    let regions;
    try {
      regions = await Utils.api.fetch(
        `/admin/projects/${projectId}/regions?country=${encodeURIComponent(countryName)}&filter=${filter}`);
    } catch (error) {
      console.error('Failed to load regions:', error);
      Utils.toast.error(`Could not load the regions of ${Utils.icons.countryName(countryName)}`);
      return;
    }
    // Back, another country, another project or another period came first: this answer is no longer wanted
    if (this.state.geoState.loading !== countryName || projectId !== this.state.currentProjectId ||
        filter !== this.state.currentFilter) return;
    this.state.geoState.loading = null;

    this.state.geoState.view = 'cities';
    this.state.geoState.selectedCountry = countryName;
    document.getElementById('geo-title').textContent = `Regions in ${Utils.icons.countryName(countryName)}`;
    document.getElementById('geo-back-btn').style.display = 'flex';

    // Use the standard icon bar chart for regions (consistent with countries)
    this.renderIconBarChartWithShowMore('chart-countries', regions, null, 10);
    if (!regions.length) {
      // Where the list goes, so that the next list replaces it
      const note = document.createElement('div');
      note.className = 'icon-bar-chart';
      note.innerHTML = `<p class="text-muted">No regions or cities recorded for ${Utils.escapeHtml(countryName)} in this period</p>`;
      document.getElementById('chart-countries').parentElement.appendChild(note);
    }
  },

  /**
   * Show loading skeletons for the entire dashboard
   */
  showDashboardLoading() {
    // Stat cards
    const statCards = ['total-views', 'unique-visitors', 'total-sessions', 'bounce-rate', 'avg-session-duration', 'overall-conversion-rate', 'ai-referrals'];
    statCards.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '<span class="skeleton skeleton-text w-skeleton">&nbsp;</span>';
    });

    // Charts
    const charts = ['chart-timeseries', 'chart-pages', 'chart-referrers', 'chart-browsers', 'chart-os', 'chart-devices', 'chart-countries', 'chart-heatmap'];
    charts.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        const container = el.parentElement;
        // Don't show skeleton if it's already there or if we are in map/globe view
        if (container && !container.querySelector('.skeleton')) {
          const skeleton = document.createElement('div');
          skeleton.className = 'skeleton skeleton-chart skeleton-overlay';
          container.appendChild(skeleton);
        }
      }
    });
  },

  /**
   * Hide all loading skeletons
   */
  hideDashboardLoading() {
    document.querySelectorAll('.skeleton').forEach(el => {
      if (el.classList.contains('skeleton-chart')) el.remove();
    });
  },
  updateTimeFilterLabels() {
    this.updateDateRangeDisplay();
  },

  /**
   * Update the date range display card below the time picker
   */
  updateDateRangeDisplay() {
    const displayEl = document.getElementById('date-range-display');
    const filterEl = document.getElementById('time-filter');
    if (!displayEl || !filterEl) return;

    const now = new Date();
    const filterValue = filterEl.value || '7d';

    const ranges = {
      '24h': { hours: 24 },
      '3d': { days: 3 },
      '7d': { days: 7 },
      '30d': { days: 30 },
      '365d': { days: 365 }
    };

    const range = ranges[filterValue];
    if (!range) return;

    const start = new Date(now);
    if (range.hours) start.setHours(start.getHours() - range.hours);
    if (range.days) start.setDate(start.getDate() - range.days);

    const settings = typeof SettingsManager !== 'undefined' ? SettingsManager.load() : { dateFormat: 'MM/DD/YYYY' };
    const formatDate = (d) => {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();

      if (settings.dateFormat === 'DD/MM/YYYY') return `${day}/${month}/${year}`;
      if (settings.dateFormat === 'YYYY-MM-DD') return `${year}-${month}-${day}`;
      return `${month}/${day}/${year}`;
    };

    displayEl.textContent = `${formatDate(start)} — ${formatDate(now)}`;

    // Above the dates, what they are; below them, the period the cards compare against (the same length, just before)
    const labelEl = document.getElementById('date-range-label');
    const previousEl = document.getElementById('date-range-previous');
    if (labelEl) labelEl.textContent = `Showing the ${filterEl.selectedOptions[0].textContent.toLowerCase()}`;
    if (previousEl) {
      const previousStart = new Date(start.getTime() - (now.getTime() - start.getTime()));
      previousEl.textContent = `Compared with ${formatDate(previousStart)} — ${formatDate(start)}`;
    }
  },

  /**
   * In place of a chart whose list is empty while the card beside it has data: drops the old chart and its
   * Show more button, and shows one muted line instead of a blank card
   * @param {string} chartId - Canvas ID
   * @param {string} text - What is missing, for example "No file downloads in this period."
   */
  showChartEmpty(chartId, text) {
    const canvas = document.getElementById(chartId);
    if (!canvas) return;
    ChartManager.destroy(chartId);
    const container = canvas.parentElement;
    container.parentElement.querySelector('.show-more-btn')?.remove();
    canvas.style.display = 'none';
    container.style.height = 'auto';
    let line = container.querySelector('.chart-card__empty');
    if (!line) {
      line = document.createElement('p');
      line.className = 'chart-card__empty';
      container.appendChild(line);
    }
    line.textContent = text;
  },

  /**
   * Render a bar chart with "show more" button if items exceed visible count
   * @param {string} chartId - Canvas element ID
   * @param {Array} allItems - All items to display
   * @param {number} visibleCount - Number of items to show initially
   */
  renderBarChartWithShowMore(chartId, allItems, visibleCount = 5) {
    const canvas = document.getElementById(chartId);
    if (!canvas) return;

    const container = canvas.parentElement;
    const card = container.parentElement;

    // Remove existing show more button, and the line an empty list left in place of the chart
    const existingBtn = card.querySelector('.show-more-btn');
    if (existingBtn) existingBtn.remove();
    container.querySelector('.chart-card__empty')?.remove();
    canvas.style.display = '';

    const needsShowMore = allItems.length > visibleCount;
    const itemsToShow = needsShowMore ? allItems.slice(0, visibleCount) : allItems;
    // 36px per item (20px bar + 16px gap) + 40px for the axis, so a short list leaves no empty band
    const fit = (count) => { container.style.height = `${Math.max(96, count * 36 + 40)}px`; };

    fit(itemsToShow.length);
    ChartManager.createBarChart(chartId, itemsToShow);

    if (needsShowMore) {
      const btn = document.createElement('button');
      btn.className = 'show-more-btn';
      btn.textContent = `Show ${allItems.length - visibleCount} more`;
      btn.dataset.expanded = 'false';

      // Changes the rows of the chart on screen; building a new one would grow every bar in again
      btn.addEventListener('click', () => {
        const expanded = btn.dataset.expanded === 'true';
        const items = expanded ? itemsToShow : allItems;
        fit(items.length);
        ChartManager.setBarItems(chartId, items);
        btn.textContent = expanded ? `Show ${allItems.length - visibleCount} more` : 'Show less';
        btn.dataset.expanded = expanded ? 'false' : 'true';
      });

      card.appendChild(btn);
    }
  },

  /**
   * Render an icon bar chart with "show more" button if items exceed visible count
   * @param {string} chartId - Canvas element ID
   * @param {Array} allItems - All items to display
   * @param {string} iconType - Icon category: 'browser', 'os', 'device', 'referrer', 'country'
   * @param {number} visibleCount - Number of items to show initially
   * @param {number} [total] - What the percentages are shares of; by default all items, so showing more keeps them
   */
  renderIconBarChartWithShowMore(chartId, allItems, iconType, visibleCount = 5,
    total = allItems.reduce((sum, d) => sum + d.value, 0)) {
    const canvas = document.getElementById(chartId);
    if (!canvas) return;

    const container = canvas.parentElement;
    const card = container.parentElement;

    // Remove existing show more button
    const existingBtn = card.querySelector('.show-more-btn');
    if (existingBtn) existingBtn.remove();

    const needsShowMore = allItems.length > visibleCount;

    // Every row is drawn once and the ones after visibleCount are hidden, so showing more changes no row on screen.
    // The container is as tall as the rows on show (CSS)
    ChartManager.createIconBarChart(chartId, allItems, iconType, total);
    container.style.height = '';
    const rows = [...container.querySelectorAll('.icon-bar-chart__item')];
    const show = (count) => {
      rows.forEach((row, i) => { row.hidden = i >= count; });
    };
    show(visibleCount);

    if (needsShowMore) {
      const btn = document.createElement('button');
      btn.className = 'show-more-btn';
      btn.textContent = `Show ${allItems.length - visibleCount} more`;
      btn.dataset.expanded = 'false';

      btn.addEventListener('click', () => {
        const expanded = btn.dataset.expanded === 'true';
        show(expanded ? visibleCount : allItems.length);
        btn.textContent = expanded ? `Show ${allItems.length - visibleCount} more` : 'Show less';
        btn.dataset.expanded = expanded ? 'false' : 'true';
      });

      card.appendChild(btn);
    }
  },

  /**
   * Setup onboarding flow for new users
   */
  setupOnboarding() {
    if (localStorage.getItem('mini-numbers-onboarding-dismissed')) return;

    const modal = document.getElementById('onboarding-modal');
    if (!modal) return;

    const dismiss = () => {
      modal.classList.remove('show');
      localStorage.setItem('mini-numbers-onboarding-dismissed', 'true');
    };
    document.getElementById('close-onboarding')?.addEventListener('click', dismiss);
    document.getElementById('start-onboarding')?.addEventListener('click', () => {
      dismiss();
      this.showCreateProjectDialog();
    });

    // Check project count to determine if we should show onboarding
    this._checkOnboardingState = async () => {
      try {
        const projects = await Utils.api.fetch('/admin/projects', { useCache: true });
        const hasProjects = projects && projects.length > 0;

        // Show onboarding if no projects exist
        if (!hasProjects) {
          modal.classList.add('show');
        }
      } catch (e) {
        // Don't show onboarding if we can't determine state
      }
    };

    this._checkOnboardingState();
  },

  /**
   * Setup collapsible dashboard section toggles with localStorage persistence
   */
  setupSectionToggles() {
    const sections = document.querySelectorAll('.dashboard-section[data-section]');
    const storageKey = 'mini-numbers-section-state';

    // Load saved state
    let savedState = {};
    try {
      savedState = JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch (e) { /* ignore */ }

    sections.forEach(section => {
      const sectionName = section.dataset.section;
      const header = section.querySelector('.dashboard-section__header');
      if (!header) return;

      // Apply saved state (override HTML default)
      if (savedState[sectionName] !== undefined) {
        section.setAttribute('data-expanded', savedState[sectionName] ? 'true' : 'false');
      }
      header.setAttribute('aria-expanded', section.getAttribute('data-expanded') === 'true' ? 'true' : 'false');

      // Set initial max-height for expanded sections
      const content = section.querySelector('.dashboard-section__content');
      if (content && section.getAttribute('data-expanded') === 'true') {
        content.style.maxHeight = 'none';
      }

      header.addEventListener('click', () => {
        const isExpanded = section.getAttribute('data-expanded') === 'true';
        const newState = !isExpanded;
        section.setAttribute('data-expanded', newState.toString());
        header.setAttribute('aria-expanded', newState.toString());

        if (content) {
          if (newState) {
            content.style.maxHeight = 'none';
          } else {
            content.style.maxHeight = '';
          }
        }

        // Persist state
        savedState[sectionName] = newState;
        localStorage.setItem(storageKey, JSON.stringify(savedState));
      });
    });
  },
};

// Initialize dashboard when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => Dashboard.init());
} else {
  Dashboard.init();
}

// Clean up on page unload
window.addEventListener('beforeunload', () => {
  Dashboard.stopLiveFeed();
});
