/**
 * Chart Management
 * Centralized chart creation, updates, and theme management
 */

// Axis labels and tooltips are drawn on canvas, so they get the interface typeface from the token here
Chart.defaults.font.family = Utils.token('--font-family-base');

const ChartManager = {
  // Store chart instances
  instances: {},

  // Default chart options
  defaults: {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      intersect: false,
      mode: 'index',
    },
    plugins: {
      legend: {
        display: true,
        position: 'bottom',
        labels: {
          usePointStyle: true,
          padding: 15,
          font: {
            family: Utils.token('--font-family-base'),
            size: 12,
          },
        },
      },
      tooltip: {
        backgroundColor: Utils.token('--chart-tooltip-bg'),
        padding: 12,
        titleFont: {
          size: 13,
          weight: '600',
        },
        bodyFont: {
          size: 12,
        },
        borderColor: Utils.token('--chart-tooltip-border'),
        borderWidth: 1,
        displayColors: true,
        callbacks: {
          label: function (context) {
            let label = context.dataset.label || '';
            if (label) {
              label += ': ';
            }
            
            // Axis-aware value extraction to avoid [object Object] and mismatched data
            let value;
            const parsed = context.parsed;
            const options = context.chart.config.options;
            
            if (parsed && typeof parsed === 'object') {
              // If horizontal bar chart (indexAxis: 'y'), value is in x. Else in y.
              value = (options.indexAxis === 'y') ? parsed.x : (parsed.y !== undefined ? parsed.y : parsed.v);
            } else {
              value = parsed;
            }
            
            label += Utils.format.number(value);
            return label;
          },
        },
      },
    },
  },

  /**
   * Get theme-aware colors
   * @returns {Object} Color configuration
   */
  getColors() {
    const root = getComputedStyle(document.documentElement);

    return {
      primary: root.getPropertyValue('--color-primary').trim(),
      text: root.getPropertyValue('--color-text-primary').trim(),
      textSecondary: root.getPropertyValue('--color-text-secondary').trim(),
      textMuted: root.getPropertyValue('--color-text-muted').trim(),
      border: root.getPropertyValue('--color-border').trim(),
      bgSecondary: root.getPropertyValue('--color-bg-secondary').trim(),
      chart: [
        root.getPropertyValue('--chart-color-1').trim(),
        root.getPropertyValue('--chart-color-2').trim(),
        root.getPropertyValue('--chart-color-3').trim(),
        root.getPropertyValue('--chart-color-4').trim(),
        root.getPropertyValue('--chart-color-5').trim(),
        root.getPropertyValue('--chart-color-6').trim(),
        root.getPropertyValue('--chart-color-7').trim(),
        root.getPropertyValue('--chart-color-8').trim(),
        root.getPropertyValue('--chart-color-9').trim(),
        root.getPropertyValue('--chart-color-10').trim(),
      ],
      chartBg: [
        root.getPropertyValue('--chart-bg-1').trim(),
        root.getPropertyValue('--chart-bg-2').trim(),
        root.getPropertyValue('--chart-bg-3').trim(),
        root.getPropertyValue('--chart-bg-4').trim(),
        root.getPropertyValue('--chart-bg-5').trim(),
      ],
    };
  },

  /**
   * Create or update a chart
   * @param {string} id - Canvas element ID
   * @param {string} type - Chart type
   * @param {Object} data - Chart data
   * @param {Object} options - Chart options
   * @returns {Chart} Chart instance
   */
  create(id, type, data, options = {}, inlinePlugins = []) {
    // Destroy existing chart if it exists
    if (this.instances[id]) {
      this.instances[id].destroy();
      delete this.instances[id];
    }

    const canvas = document.getElementById(id);
    if (!canvas) {
      console.error(`Canvas element #${id} not found`);
      return null;
    }

    // Reset canvas dimensions to prevent accumulation
    const parent = canvas.parentElement;
    if (parent) {
      const computedStyle = getComputedStyle(parent);
      canvas.width = parseInt(computedStyle.width);
      canvas.height = parseInt(computedStyle.height);
    }

    const ctx = canvas.getContext('2d');
    const colors = this.getColors();

    // Merge options with defaults
    const mergedOptions = this.mergeDeep(this.defaults, options);

    // Apply theme-aware colors to scales if they exist
    if (mergedOptions.scales) {
      Object.keys(mergedOptions.scales).forEach((axis) => {
        if (mergedOptions.scales[axis].grid) {
          mergedOptions.scales[axis].grid.color = colors.border;
        }
        if (mergedOptions.scales[axis].ticks) {
          mergedOptions.scales[axis].ticks.color = colors.textSecondary;
        }
      });
    }

    // Update legend colors
    if (mergedOptions.plugins?.legend?.labels) {
      mergedOptions.plugins.legend.labels.color = colors.text;
    }

    // Destroy existing chart instance if it exists
    if (this.instances[id]) {
      this.instances[id].destroy();
      delete this.instances[id];
    }

    const chartConfig = { type, data, options: mergedOptions };
    if (inlinePlugins.length) chartConfig.plugins = inlinePlugins;
    const chart = new Chart(ctx, chartConfig);

    this.instances[id] = chart;
    return chart;
  },

  /**
   * Create sparkline chart
   * @param {string} id - Canvas element ID
   * @param {Array} data - Data points
   * @returns {Chart} Chart instance
   */
  createSparkline(id, data) {
    const colors = this.getColors();

    return this.create(
      id,
      'line',
      {
        labels: data.map((_, i) => i),
        datasets: [
          {
            data: data,
            borderColor: colors.primary,
            backgroundColor: colors.chartBg[0],
            borderWidth: 2,
            fill: true,
            tension: 0.4,
            pointRadius: 0,
            pointHoverRadius: 0,
          },
        ],
      },
      {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false },
        },
        scales: {
          x: { display: false },
          y: { display: false },
        },
      }
    );
  },

  /**
   * Create activity heatmap chart with optional peak highlighting
   * @param {string} id - Canvas element ID
   * @param {Array} heatmapData - Array of {dayOfWeek, hourOfDay, count} objects
   * @param {number} peakHour - Peak hour (0-23) for highlighting (optional)
   * @param {number} peakDay - Peak day (0-6) for highlighting (optional)
   * @returns {Chart} Chart instance
   */
  createHeatmap(id, heatmapData, peakHour = null, peakDay = null, dateLabels = null) {
    const colors = this.getColors();

    // Transform to matrix format
    const dataPoints = [];
    const maxValue = Math.max(...heatmapData.map(cell => cell.count), 1);

    heatmapData.forEach(cell => {
      dataPoints.push({
        x: cell.hourOfDay,
        y: cell.dayOfWeek,
        v: cell.count
      });
    });

    // Get heatmap color from settings
    const heatmapColor = typeof SettingsManager !== 'undefined'
      ? SettingsManager.get('heatmapColors') || 'ember'
      : 'ember';

    // The scheme's colour for the current theme, from the --heatmap-<scheme>-rgb token
    const scheme = ['ember', 'green', 'purple', 'orange'].includes(heatmapColor) ? heatmapColor : 'ember';
    const baseColor = Utils.token(`--heatmap-${scheme}-rgb`).split(',').map(Number);

    // Update legend gradient to match selected color
    const legendEl = document.querySelector('.legend-gradient');
    if (legendEl) {
      legendEl.style.background = `linear-gradient(to right, rgba(${baseColor.join(',')}, 0.1), rgba(${baseColor.join(',')}, 1))`;
    }

    // Day labels
    const defaultLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const yLabels = dateLabels || defaultLabels;

    // Cell gap (pixels) to prevent overlap
    const cellGap = 4;

    return this.create(
      id,
      'matrix',
      {
        datasets: [{
          label: 'Activity',
          data: dataPoints,
          backgroundColor: (context) => {
            const value = context.dataset.data[context.dataIndex]?.v || 0;
            const alpha = value / maxValue;
            return `rgba(${baseColor[0]}, ${baseColor[1]}, ${baseColor[2]}, ${Math.max(alpha, 0.08)})`;
          },
          borderColor: Utils.token('--heatmap-cell-border'),
          borderWidth: 1,
          borderRadius: 3,
          width: (ctx) => {
            const area = ctx.chart.chartArea;
            return area ? (area.width / 24) - cellGap : 10;
          },
          height: (ctx) => {
            const area = ctx.chart.chartArea;
            return area ? (area.height / 7) - cellGap : 10;
          }
        }]
      },
      {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'nearest',
          intersect: true,
        },
        layout: {
          padding: {
            bottom: 10
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (items) => {
                const dayIndex = items[0].raw.y;
                const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                const day = days[dayIndex] || 'Unknown';
                const hour = items[0].raw.x;
                return `${day} at ${String(hour).padStart(2, '0')}:00`;
              },
              label: (context) => `${context.raw.v} visits`
            }
          }
        },
        scales: {
          x: {
            type: 'linear',
            min: -0.5,
            max: 23.5,
            // Chart.js starts the steps at min (-0.5), so no tick would land on an hour: one per cell centre
            afterBuildTicks: (axis) => { axis.ticks = Array.from({ length: 24 }, (_, value) => ({ value })); },
            ticks: {
              stepSize: 1,
              autoSkip: false,
              maxRotation: 0,
              color: colors.textSecondary,
              font: { size: 9, weight: '600' },
              padding: 8,
              callback: (val) => {
                if (val < 0 || val > 23 || val !== Math.floor(val)) return '';
                return `${String(val).padStart(2, '0')}:00`;
              }
            },
            grid: { 
              display: true,
              color: colors.border,
              drawBorder: true,
              drawOnChartArea: true,
              tickLength: 4,
              offset: true // lines on the cell borders, between the labels
            }
          },
          y: {
            type: 'linear',
            min: -0.5,
            max: 6.5,
            reverse: true,
            afterBuildTicks: (axis) => { axis.ticks = Array.from({ length: 7 }, (_, value) => ({ value })); },
            ticks: {
              stepSize: 1,
              autoSkip: false,
              color: colors.textSecondary,
              font: { size: 11, weight: '600' },
              padding: 8,
              callback: (val) => {
                if (val < 0 || val > 6 || val !== Math.floor(val)) return '';
                return yLabels[val] || '';
              }
            },
            grid: { 
              display: true,
              color: colors.border,
              drawBorder: true,
              drawOnChartArea: true,
              tickLength: 4,
              offset: true // lines on the cell borders, between the labels
            }
          }
        }
      }
    );
  },

  /**
   * Create radar chart for multi-dimensional data
   * @param {string} id - Canvas element ID
   * @param {Array} data - Array of {label, value} objects
   * @returns {Chart} Chart instance
   */
  createRadarChart(id, data) {
    const colors = this.getColors();

    // Transform data for radar chart
    const labels = data.map(item => item.label);
    const values = data.map(item => item.value);

    return this.create(
      id,
      'radar',
      {
        labels: labels,
        datasets: [{
          label: 'Activity',
          data: values,
          backgroundColor: `${colors.primary}33`,  // 20% opacity
          borderColor: colors.primary,
          borderWidth: 2,
          pointBackgroundColor: colors.primary,
          pointBorderColor: colors.background,
          pointBorderWidth: 2,
          pointRadius: 4,
          pointHoverRadius: 6
        }]
      },
      {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          r: {
            beginAtZero: true,
            angleLines: {
              display: true,
              color: colors.border
            },
            grid: {
              color: colors.border
            },
            ticks: {
              display: true,
              color: colors.textSecondary,
              backdropColor: 'transparent',
              font: { size: 10 }
            },
            pointLabels: {
              display: true,
              color: colors.text,
              font: {
                family: Utils.token('--font-family-base'),
                size: 11,
                weight: '500'
              }
            }
          }
        },
        plugins: {
          legend: {
            display: false
          },
          tooltip: {
            enabled: true,
            callbacks: {
              label: (context) => `${context.parsed.r} visits`
            }
          }
        }
      }
    );
  },

  /**
   * Create horizontal bar chart
   * @param {string} id - Canvas element ID
   * @param {Array} items - Array of {label, value} objects
   * @param {Object} options - Additional options
   * @returns {Chart} Chart instance
   */
  createBarChart(id, items, options = {}) {
    const colors = this.getColors();
    const { labels, values, barColors } = this.barData(items);

    return this.create(
      id,
      'bar',
      {
        labels: labels,
        datasets: [
          {
            data: values,
            backgroundColor: barColors,
            borderRadius: 6,
            barThickness: 20,
          },
        ],
      },
      {
        indexAxis: 'y',
        interaction: {
          mode: 'nearest',
          axis: 'y',
          intersect: true,
        },
        plugins: {
          legend: { display: false },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: {
              display: true,
              drawBorder: false,
              color: colors.border,
            },
            ticks: {
              maxTicksLimit: 8,
              callback: function (value) {
                return Utils.format.compact(value);
              },
            },
          },
          y: {
            grid: {
              display: false,
            },
            ticks: {
              padding: 8,
              autoSkip: true,
            },
          },
        },
        elements: {
          bar: {
            borderRadius: 6,
            categoryPercentage: 0.7,
            barPercentage: 0.75,
          },
        },
        onClick: (event, activeElements, chart) => {
          if (activeElements.length > 0) {
            const index = activeElements[0].index;
            const label = chart.data.labels[index];
            const value = chart.data.datasets[0].data[index];

            window.dispatchEvent(new CustomEvent('chartBarClick', {
              detail: { label, value, chartId: chart.canvas.id }
            }));
          }
        },
        onHover: (event, activeElements, chart) => {
          chart.canvas.style.cursor = activeElements.length > 0 ? 'pointer' : 'default';
        },
        ...options,
      }
    );
  },

  /**
   * Labels, values and colours of a horizontal bar chart: quiet bars with the largest one in the accent
   * @param {Array} items - Array of {label, value} objects
   */
  barData(items) {
    const values = items.map((item) => item.value);
    const top = Math.max(...values);
    const bar = Utils.token('--color-bar');
    return {
      labels: items.map((item) => item.label.replace(/^https?:\/\//, '')),
      values,
      barColors: values.map((v) => (v === top ? this.getColors().primary : bar)),
    };
  },

  /**
   * Show other rows in a bar chart without building it again, so the bars already on screen stay put.
   * Set the container's new height first: the chart takes it in the same frame.
   * @param {string} id - Canvas element ID
   * @param {Array} items - Array of {label, value} objects
   */
  setBarItems(id, items) {
    const chart = this.instances[id];
    if (!chart) return;
    // While the bars still grow in, Chart.js puts a resize off to the next frame, which would squeeze every row
    // into the old height for that frame; stopping lets the bars finish at once and the resize happen now
    chart.stop();
    const { labels, values, barColors } = this.barData(items);
    chart.data.labels = labels;
    chart.data.datasets[0].data = values;
    chart.data.datasets[0].backgroundColor = barColors;
    chart.update('none');
    chart.resize();
  },

  /**
   * Create HTML-based horizontal bar chart with icons
   * Replaces Canvas chart with styled HTML bars for icon support
   * @param {string} id - Canvas element ID (canvas will be hidden, HTML placed alongside)
   * @param {Array} items - Array of {label, value} objects
   * @param {string} iconType - Icon category: 'browser', 'os', 'device', 'referrer', 'country'
   * @param {number} [total] - What the percentages are shares of; pass the whole list's total when only part is shown
   */
  createIconBarChart(id, items, iconType, total = items.reduce((sum, d) => sum + d.value, 0)) {
    const canvas = document.getElementById(id);
    if (!canvas) return;

    const container = canvas.parentElement;

    // Destroy any existing Chart.js instance on this canvas
    if (this.instances[id]) {
      this.instances[id].destroy();
      delete this.instances[id];
    }

    // Hide canvas
    canvas.style.display = 'none';

    // Remove any existing icon bar chart
    const existingChart = container.querySelector('.icon-bar-chart');
    if (existingChart) existingChart.remove();

    if (!items || items.length === 0) return;

    const maxValue = Math.max(...items.map(d => d.value));

    const chartEl = document.createElement('div');
    chartEl.className = 'icon-bar-chart';

    chartEl.innerHTML = items.map(item => {
      const pctOfTotal = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0';
      const displayLabel = iconType === 'country' ? Utils.icons.countryName(item.label) : item.label.replace(/^https?:\/\//, '');
      let iconHtml = '';

      if (iconType === 'country') {
        const flag = Utils.icons.countryFlag(item.label);
        iconHtml = flag ? `<span class="icon-bar-chart__flag">${flag}</span>` : '';
      } else if (iconType && Utils.icons[iconType]) {
        const iconClass = Utils.icons[iconType](item.label);
        iconHtml = `<i class="${iconClass} icon-bar-chart__icon"></i>`;
      }

      return `
        <div class="icon-bar-chart__item" data-label="${Utils.escapeHtml(item.label)}" data-value="${item.value}">
          <div class="icon-bar-chart__label">
            ${iconHtml}
            <span class="icon-bar-chart__name" title="${Utils.escapeHtml(displayLabel)}">${Utils.escapeHtml(displayLabel)}</span>
          </div>
          <div class="icon-bar-chart__bar-wrap">
            <div class="icon-bar-chart__bar" style="width: ${pctOfTotal}%"></div>
          </div>
          <div class="icon-bar-chart__value">
            ${Utils.format.compact(item.value)}<span class="icon-bar-chart__pct">${pctOfTotal}%</span>
          </div>
        </div>`;
    }).join('');

    // Make items clickable (dispatch chartBarClick for country drill-down etc.)
    chartEl.addEventListener('click', (e) => {
      const item = e.target.closest('.icon-bar-chart__item');
      if (item) {
        window.dispatchEvent(new CustomEvent('chartBarClick', {
          detail: { label: item.dataset.label, value: parseInt(item.dataset.value), chartId: id }
        }));
      }
    });

    container.appendChild(chartEl);
  },

  /**
   * Create a gauge: the shares as segments of an open arc, the total in its opening, and an HTML legend
   * with each item's icon and percentage
   * @param {string} id - Canvas element ID
   * @param {Array} items - Array of {label, value} objects
   * @param {string} iconType - Icon category for legend: 'browser', 'os', 'device'
   * @param {Object} options - Additional options
   * @returns {Chart} Chart instance
   */
  createGaugeChart(id, items, iconType, options = {}) {
    const colors = this.getColors();
    const labels = items.map(item => item.label);
    const values = items.map(item => item.value);
    const total = values.reduce((a, b) => a + b, 0);

    const backgroundColors = labels.map(
      (_, index) => colors.chart[index % colors.chart.length]
    );

    // The total sits in the opening of the arc
    const centre = {
      id: 'gaugeCentre',
      afterDraw(chart) {
        const arc = chart.getDatasetMeta(0).data[0];
        if (!arc) return;
        const { ctx } = chart;
        const family = Utils.token('--font-family-base');
        const size = Math.max(20, Math.min(34, arc.outerRadius * 0.34));
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = Utils.token('--color-text-primary');
        ctx.font = `600 ${size}px ${family}`;
        ctx.fillText(Utils.format.number(total), arc.x, arc.y - size * 0.1);
        ctx.fillStyle = Utils.token('--color-text-muted');
        ctx.font = `400 ${Math.round(size * 0.42)}px ${family}`;
        ctx.fillText('Total', arc.x, arc.y + size * 0.75);
        ctx.restore();
      },
    };

    const chart = this.create(
      id,
      'doughnut',
      {
        labels,
        datasets: [{
          data: values,
          backgroundColor: backgroundColors,
          borderWidth: 0,
          borderRadius: 999,
          spacing: 4,
        }],
      },
      {
        // An open arc: 240 degrees, starting at the lower left
        rotation: -120,
        circumference: 240,
        cutout: '88%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => {
                const label = context.label || '';
                const value = context.parsed || 0;
                const percentage = ((value / total) * 100).toFixed(1);
                return `${label}: ${Utils.format.number(value)} (${percentage}%)`;
              },
            },
          },
        },
        ...options,
      },
      [centre]
    );

    // Build custom HTML legend with icons — placed outside the chart container
    // so Chart.js keeps its fixed height constraint
    const canvas = document.getElementById(id);
    if (canvas) {
      const chartContainer = canvas.parentElement;        // .chart-card__container
      const card = chartContainer.parentElement;           // .card.chart-card

      // Remove any existing legend from both container and card
      [chartContainer, card].forEach(el => {
        const old = el?.querySelector('.icon-legend');
        if (old) old.remove();
      });

      const legendEl = document.createElement('div');
      legendEl.className = 'icon-legend';
      legendEl.innerHTML = items.map((item, i) => {
        const color = backgroundColors[i % backgroundColors.length];
        const iconClass = Utils.icons[iconType] ? Utils.icons[iconType](item.label) : '';
        const pct = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0';
        return `
          <div class="icon-legend__item">
            <span class="icon-legend__color" style="background: ${color}"></span>
            ${iconClass ? `<i class="${iconClass} icon-legend__icon"></i>` : ''}
            <span class="icon-legend__label" title="${Utils.escapeHtml(item.label)}">${Utils.escapeHtml(item.label)}</span>
            <span class="icon-legend__value">${pct}%</span>
          </div>`;
      }).join('');

      card.appendChild(legendEl);
    }

    return chart;
  },

  /**
   * "Views over time": a smooth line with a soft fill, the look of the stat cards' sparklines, with axes and a tooltip.
   * The server sends only the hours, days or weeks that had views, so the empty ones are added as zeros first.
   * @param {string} id - Canvas element ID
   * @param {Array} data - Array of {timestamp, count} objects
   * @param {string} granularity - 'hour', 'day' or 'week': how the server buckets the period
   * @param {Date} from - The start of the period shown
   * @param {Array} notes - The project's notes ({date: 'YYYY-MM-DD', text}); each one in the period gets a dashed line on
   *   its day or week (on hourly charts, the day's first hour shown) and a line in that point's tooltip
   * @returns {Chart} Chart instance
   */
  createTimeSeriesChart(id, data, granularity, from, notes = []) {
    const colors = this.getColors();
    const points = this.fillTimeSeries(data, granularity, from);
    const notesAt = new Map(); // point index → the texts of its notes
    notes.forEach((note) => {
      const [y, m, d] = note.date.split('-').map(Number);
      const start = new Date(y, m - 1, d);
      const index = granularity === 'hour'
        ? points.findIndex((p) => p.date >= start && p.date - start < 86400000)
        : points.findIndex((p) => p.date.getTime() === this.bucketOf(start, granularity).getTime());
      if (index >= 0) notesAt.set(index, [...(notesAt.get(index) || []), note.text]);
    });
    const notePlugin = {
      id: 'notes',
      afterDatasetsDraw: (chart) => {
        const { ctx, chartArea, scales } = chart;
        const color = this.getColors().textSecondary; // read at draw time, so a theme switch repaints in the new colour
        chart.$notes = [];
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1;
        notesAt.forEach((texts, index) => {
          const x = scales.x.getPixelForValue(index);
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(x, chartArea.top + 8);
          ctx.lineTo(x, chartArea.bottom);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(x, chartArea.top + 4, 4, 0, Math.PI * 2);
          ctx.fill();
          chart.$notes.push({ index, x, texts });
        });
        ctx.restore();
      },
    };
    const day = { month: 'short', day: 'numeric' };
    const tick = (d) => d.toLocaleString('en-US', granularity === 'hour' ? { hour: 'numeric' } : day);
    const title = (d) => {
      if (granularity === 'hour') return d.toLocaleString('en-US', { ...day, hour: 'numeric' });
      if (granularity === 'week') return `Week of ${d.toLocaleDateString('en-US', day)}`;
      return d.toLocaleDateString('en-US', { weekday: 'short', ...day });
    };

    return this.create(
      id,
      'line',
      {
        labels: points.map((p) => tick(p.date)),
        datasets: [
          {
            label: 'Page views',
            data: points.map((p) => p.count),
            borderColor: colors.primary,
            backgroundColor: colors.chartBg[0],
            borderWidth: 2,
            fill: true,
            cubicInterpolationMode: 'monotone', // smooth, without dipping below zero next to an empty day
            pointRadius: 0,
            pointHoverRadius: 5,
            pointHoverBackgroundColor: colors.primary,
            pointHoverBorderColor: colors.bgSecondary,
            pointHoverBorderWidth: 2,
          },
        ],
      },
      {
        plugins: {
          legend: { display: false },
          tooltip: {
            displayColors: false,
            callbacks: {
              title: (items) => title(points[items[0].dataIndex].date),
              afterBody: (items) => (notesAt.get(items[0].dataIndex) || []).map((text) => `Note: ${text}`),
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { maxRotation: 0, autoSkipPadding: 16 },
          },
          y: {
            beginAtZero: true,
            grace: '10%',
            border: { display: false },
            grid: {},
            ticks: {
              precision: 0,
              maxTicksLimit: 5,
              callback: (value) => Utils.format.compact(value),
            },
          },
        },
      },
      [notePlugin]
    );
  },

  /** The start of the hour, day or week (weeks start on Monday) that `time` falls in */
  bucketOf(time, granularity) {
    const d = new Date(time);
    if (granularity === 'hour') {
      d.setMinutes(0, 0, 0);
    } else {
      d.setHours(0, 0, 0, 0);
      if (granularity === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    }
    return d;
  },

  /**
   * Every hour, day or week (weeks start on Monday) from `from` to now, with the server's count or 0.
   * A point outside that span (the server's clock in another time zone) widens it instead of being dropped.
   */
  fillTimeSeries(data, granularity, from) {
    const bucket = (time) => this.bucketOf(time, granularity);
    const next = (d) => {
      if (granularity === 'hour') return new Date(d.getTime() + 3600000);
      const n = new Date(d);
      n.setDate(n.getDate() + (granularity === 'week' ? 7 : 1));
      return n;
    };

    const counts = new Map();
    data.forEach((p) => {
      const key = bucket(p.timestamp).getTime();
      counts.set(key, (counts.get(key) || 0) + p.count);
    });
    const known = [...counts.keys()];
    const last = Math.max(bucket(Date.now()).getTime(), ...known);
    const points = [];
    for (let d = bucket(Math.min(from.getTime(), ...known)); d.getTime() <= last; d = next(d)) {
      points.push({ date: d, count: counts.get(d.getTime()) || 0 });
    }
    return points;
  },

  /**
   * Update existing chart with new data
   * @param {string} id - Chart ID
   * @param {Object} newData - New chart data
   */
  update(id, newData) {
    const chart = this.instances[id];
    if (!chart) {
      console.warn(`Chart #${id} not found`);
      return;
    }

    chart.data = newData;
    chart.update();
  },

  /**
   * Destroy chart instance
   * @param {string} id - Chart ID
   */
  destroy(id) {
    const chart = this.instances[id];
    if (chart) {
      chart.destroy();
      delete this.instances[id];
    }
  },

  /**
   * Update all charts for theme change
   */
  updateTheme() {
    const colors = this.getColors();

    Object.entries(this.instances).forEach(([id, chart]) => {
      // Update scales colors
      if (chart.options.scales) {
        Object.keys(chart.options.scales).forEach((axis) => {
          if (chart.options.scales[axis].grid) {
            chart.options.scales[axis].grid.color = colors.border;
          }
          if (chart.options.scales[axis].ticks) {
            chart.options.scales[axis].ticks.color = colors.textSecondary;
          }
        });
      }

      // Update legend colors
      if (chart.options.plugins?.legend?.labels) {
        chart.options.plugins.legend.labels.color = colors.text;
      }

      // Update dataset colors for specific chart types
      if (chart.config.type === 'doughnut' || chart.config.type === 'pie') {
        chart.data.datasets.forEach((dataset) => {
          dataset.borderColor = colors.bgSecondary;
        });
      }

      chart.update();
    });
  },

  /**
   * Deep merge objects (for options)
   * @param {Object} target - Target object
   * @param {Object} source - Source object
   * @returns {Object} Merged object
   */
  mergeDeep(target, source) {
    const output = Object.assign({}, target);
    if (this.isObject(target) && this.isObject(source)) {
      Object.keys(source).forEach((key) => {
        if (this.isObject(source[key])) {
          if (!(key in target)) {
            Object.assign(output, { [key]: source[key] });
          } else {
            output[key] = this.mergeDeep(target[key], source[key]);
          }
        } else {
          Object.assign(output, { [key]: source[key] });
        }
      });
    }
    return output;
  },

  /**
   * Check if value is object
   * @param {*} item - Value to check
   * @returns {boolean} True if object
   */
  isObject(item) {
    return item && typeof item === 'object' && !Array.isArray(item);
  },

};

// Listen for theme changes and update all charts
window.addEventListener('themeChange', () => {
  ChartManager.updateTheme();
});
