/**
 * Geographic Map Visualization
 * Countries as an icon bar chart, with a toggle to the globe (globe.js)
 */

const MapManager = {
  instance: null,
  currentView: 'chart', // 'chart' or 'globe'

  /**
   * Create choropleth map
   * @param {string} canvasId - Canvas element ID
   * @param {Array} countryData - Array of {label: country, value: count}
   * @returns {Promise<Chart>} Chart instance
   */
  async createMap(canvasId, countryData) {
    // Destroy existing Chart.js instance
    if (this.instance) {
      this.instance.destroy();
      this.instance = null;
    }

    try {
      const canvas = document.getElementById(canvasId);
      if (!canvas) {
        console.error(`Canvas #${canvasId} not found`);
        return null;
      }

      // Limit to top 15 countries for better visualization
      const topCountries = countryData.slice(0, 15);
      this._countryData = topCountries;

      // Use icon bar chart with country flags
      const container = canvas.parentElement;
      container.style.height = `${Math.max(300, topCountries.length * 36 + 16)}px`;
      ChartManager.createIconBarChart(canvasId, topCountries, 'country', countryData.reduce((sum, c) => sum + c.value, 0));

      return null;
    } catch (error) {
      console.error('Failed to create geographic chart:', error);

      const container = document.getElementById(canvasId)?.parentElement;
      if (container) {
        container.innerHTML = `
          <div class="empty-state">
            <div class="empty-state__icon">&#x1f5fa;&#xfe0f;</div>
            <div class="empty-state__message">Geographic visualization unavailable</div>
            <div class="empty-state__suggestion">${error.message}</div>
          </div>
        `;
      }

      return null;
    }
  },

  /**
   * Update map with new data
   * @param {Array} countryData - Array of {label: country, value: count}
   */
  async updateMap(countryData) {
    const topCountries = countryData.slice(0, 15);
    this._countryData = topCountries;

    const canvas = document.getElementById('chart-countries');
    if (canvas) {
      const container = canvas.parentElement;
      container.style.height = `${Math.max(300, topCountries.length * 36 + 16)}px`;
      ChartManager.createIconBarChart('chart-countries', topCountries, 'country', countryData.reduce((sum, c) => sum + c.value, 0));
    }
  },

  /**
   * Initialize view toggle functionality
   * @param {Array} countryData - Initial country data
   */
  initViewToggle(countryData) {
    const toggle = document.getElementById('geo-view-toggle');
    if (!toggle) return;

    // Load saved preference — migrate old 'map' preference to 'chart'
    const savedView = localStorage.getItem('geo-view-preference') || 'chart';
    this.currentView = (savedView === 'map') ? 'chart' : savedView;

    const buttons = toggle.querySelectorAll('.view-toggle__btn');

    // Set initial state
    buttons.forEach((btn) => {
      const view = btn.dataset.view;
      if (view === this.currentView) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Apply initial view
    if (this.currentView === 'globe') {
      this.switchView('globe', countryData);
    }

    // Add click handlers
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.view;
        this.switchView(view, countryData);

        // Update button states
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        // Save preference
        localStorage.setItem('geo-view-preference', view);
      });
    });
  },

  /**
   * Switch between chart and globe views
   * @param {string} view - 'chart' or 'globe'
   * @param {Array} countryData - Country data
   */
  switchView(view, countryData) {
    const chartCanvas = document.getElementById('chart-countries');
    const chartContainer = chartCanvas?.parentElement;
    const iconBarChart = chartContainer?.querySelector('.icon-bar-chart');
    const mapContainer = document.getElementById('map-countries');
    const globeContainer = document.getElementById('globe-container');

    if (view === 'globe') {
      // Hide chart (canvas + icon bar chart) and old map, show globe
      chartCanvas.style.display = 'none';
      if (iconBarChart) iconBarChart.style.display = 'none';
      mapContainer.classList.add('hidden');
      if (globeContainer) globeContainer.classList.remove('hidden');

      // Initialize globe lazily
      if (!GlobeManager.instance) {
        GlobeManager.init('globe-canvas', []).then(() => {
          const projectId = typeof Dashboard !== 'undefined' && Dashboard.state
            ? Dashboard.state.currentProjectId : null;
          if (projectId) {
            GlobeManager.startPolling(projectId, GlobeManager.currentRange);
          }
        });
      } else {
        // Globe already initialized — ensure polling
        const projectId = typeof Dashboard !== 'undefined' && Dashboard.state
          ? Dashboard.state.currentProjectId : null;
        if (projectId && !GlobeManager.pollInterval) {
          GlobeManager.startPolling(projectId, GlobeManager.currentRange);
        }
      }

      // Setup range selector event handlers
      this.setupGlobeRangeSelector();

      // The first range is the dashboard's own period, and carries its name
      const period = document.getElementById('globe-range-period');
      const chosen = document.getElementById('time-filter')?.selectedOptions[0];
      if (period && chosen) period.textContent = chosen.textContent;
    } else {
      // Show chart (icon bar chart), hide globe and old map
      if (iconBarChart) iconBarChart.style.display = '';
      mapContainer.classList.add('hidden');
      if (globeContainer) globeContainer.classList.add('hidden');

      // Stop globe polling when not visible
      GlobeManager.stopPolling();
    }

    this.currentView = view;
  },

  /**
   * Setup globe range selector button handlers
   */
  setupGlobeRangeSelector() {
    const selector = document.getElementById('globe-range-selector');
    if (!selector || selector.dataset.initialized) return;
    selector.dataset.initialized = 'true';

    const rangeButtons = selector.querySelectorAll('.globe-range-btn');
    rangeButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        rangeButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const range = btn.dataset.range;
        const projectId = typeof Dashboard !== 'undefined' && Dashboard.state
          ? Dashboard.state.currentProjectId : null;
        if (projectId) {
          GlobeManager.startPolling(projectId, range);
        }
      });
    });
  },

  /**
   * Destroy map instance
   */
  destroy() {
    if (this.instance) {
      this.instance.destroy();
      this.instance = null;
    }
  },
};

