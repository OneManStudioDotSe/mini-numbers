/**
 * Globe of visitor locations: a d3-geo vector globe on a canvas that unfolds into a flat map.
 * Drawn at the screen's real resolution, so it stays sharp at any zoom; markers and labels are sized in screen pixels,
 * so zooming spreads places apart without blowing them up.
 */

/** Whether two { x, y, w, h } boxes on the canvas touch */
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const GlobeManager = {
  instance: null,
  loaded: false,
  loading: null,
  pollInterval: null,
  currentRange: 'realtime',
  container: null,
  idleTimer: null,
  resizeObserver: null,
  /** What the last frame drew ({ mode, alpha, zoom, map, rotate, markers, labels, cities }); the e2e tests read it */
  lastFrame: null,

  // Pinned with SRI: an unpinned CDN script could change under us (update version and hash together).
  // d3-geo's browser build takes d3-array from the same global, so the order matters.
  SCRIPTS: [
    { src: 'https://cdn.jsdelivr.net/npm/d3-array@3.2.5/dist/d3-array.min.js', integrity: 'sha384-BQcSBHiQX+gXE8wzG8NneokXdVCXRZO4OoJJ9613PsDlz2l/6IEE+M+CJchnXowh' },
    { src: 'https://cdn.jsdelivr.net/npm/d3-geo@3.1.2/dist/d3-geo.min.js', integrity: 'sha384-dmE+Pdk7NZQ/5NXfVkXAaMoLjFU2VFp0AxoKiYKNVG0xoH9ziBwCHKBTDuDo5kqc' },
    { src: 'https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js', integrity: 'sha384-Ukv1p/xTma6P4/2bY5KzWBw+ydSpXmhCMtyciIQVDJ1RmOxtCYNMF1uXT9T63H67' },
  ],
  // world-atlas 2.0.2 (ISC, see data/world/LICENSE): the coarse map for the whole globe, the fine one once zoomed in
  MAPS: { coarse: '/admin-panel/data/world/countries-110m.json', fine: '/admin-panel/data/world/countries-50m.json' },
  // Natural Earth 5.1.2 populated places at 50m (public domain), as [name, lng, lat, min_zoom, capital] sorted by min_zoom
  CITIES: '/admin-panel/data/world/cities-50m.json',
  // ISO 3166 two-letter codes to the maps' country ids (numeric, or the name where a map has none), from Natural Earth
  COUNTRY_IDS: '/admin-panel/data/world/country-ids.json',
  // The flat map leaves out Antarctica and the far north (latitudes), so the lands with visitors fill the card
  FLAT_CROP: [-58, 84],
  FINE_ZOOM: 2,
  // The fine map takes about 25 ms to draw, too slow for every frame: it is drawn once the globe has been still this long
  SETTLE_MS: 200,
  MAX_ZOOM: 8,
  LABEL_SIZE: 12,
  UNFOLD_MS: 1200,
  FLY_MS: 600,
  FLASH_MS: 1500,
  SPIN_DEG_PER_MS: 0.004,
  // Natural Earth's x scale at the equator; sets how far the clip may open while the globe unfolds (see clipAngle)
  NATURAL_EARTH_K: 0.8707,

  maps: {},
  cities: [],
  citySprites: null,
  countryIds: {},
  countryCounts: new Map(),
  data: [],
  dataVersion: 0,
  // Real-time: each place's count at the last update, and when places that grew began to flash
  previous: null,
  flashes: new Map(),
  // Where the sun is overhead, worked out once a minute, and the night around the opposite point
  sun: null,
  sunMinute: null,
  night: null,
  hintTimer: null,
  view: { rotate: [-10, -25], zoom: 1, alpha: 0, panY: 0 },
  spinning: true,
  animation: null,
  raf: null,
  lastTime: null,
  lastMove: 0,
  settleTimer: null,
  colors: null,
  // The map is drawn on this hidden canvas and only again when the view changes; each frame copies it and adds the markers
  base: null,
  baseKey: null,

  loadScript({ src, integrity }) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.integrity = integrity;
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(script);
    });
  },

  async fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load ${url}`);
    return response.json();
  },

  async loadMap(url) {
    const topo = await this.fetchJson(url);
    return {
      land: topojson.feature(topo, topo.objects.land),
      countries: topojson.feature(topo, topo.objects.countries).features,
      borders: topojson.mesh(topo, topo.objects.countries, (a, b) => a !== b),
    };
  },

  /**
   * Load d3-geo, topojson-client, the coarse map, the cities and the country ids once
   * @returns {Promise} Resolves when the globe can draw
   */
  loadLibrary() {
    if (this.loaded) return Promise.resolve();
    if (!this.loading) {
      this.loading = (async () => {
        for (const script of this.SCRIPTS) await this.loadScript(script);
        [this.maps.coarse, this.cities, this.countryIds] = await Promise.all([
          this.loadMap(this.MAPS.coarse), this.fetchJson(this.CITIES), this.fetchJson(this.COUNTRY_IDS),
        ]);
        this.loaded = true;
      })().catch((error) => {
        this.loading = null;
        throw error;
      });
    }
    return this.loading;
  },

  get reducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  },

  /**
   * Initialize the globe in a container
   * @param {string} containerId - DOM element ID for the globe canvas
   * @param {Array} data - Initial visitor data array
   */
  async init(containerId, data) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;
    try {
      await this.loadLibrary();
    } catch (e) {
      this.container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon"><i class="ri-earth-line"></i></div>
          <div class="empty-state__message">Failed to load the globe</div>
          <div class="empty-state__suggestion">Check your internet connection or use Chart view</div>
        </div>`;
      return;
    }

    this.container.innerHTML = '';
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('role', 'img');
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.base = document.createElement('canvas');
    this.baseCtx = this.base.getContext('2d');

    // One raw projection that blends the globe (alpha 0) into Natural Earth (alpha 1)
    this.mutate = d3.geoProjectionMutator((t) => (x, y) => {
      const a = d3.geoOrthographicRaw(x, y);
      const b = d3.geoNaturalEarth1Raw(x, y);
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    });
    this.projection = this.mutate(0).precision(0.3);
    this.graticule = d3.geoGraticule10();
    this.view = { rotate: [-10, -25], zoom: 1, alpha: 0, panY: 0 };
    this.spinning = !this.reducedMotion;
    this.readColors();
    this.bindInteraction();
    this.bindKeyboard();
    this.bindZoomButtons();
    this.bindUnfold();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();

    this.instance = { canvas: this.canvas };
    this.update(data || []);
  },

  readColors() {
    this.colors = {
      ocean: Utils.token('--globe-ocean'),
      land: Utils.token('--globe-land'),
      border: Utils.token('--globe-border'),
      graticule: Utils.token('--globe-graticule'),
      accentRgb: Utils.token('--globe-ring-rgb'),
      point: Utils.token('--globe-point'),
      label: Utils.token('--globe-label'),
      halo: Utils.token('--globe-label-halo'),
      city: Utils.token('--globe-city'),
      cityGlow: Utils.token('--globe-city-glow'),
      cityDay: Utils.token('--globe-city-day'),
      cityLabel: Utils.token('--globe-city-label'),
      country: Utils.token('--globe-country'),
      night: Utils.token('--globe-night'),
      font: Utils.token('--font-family-base'),
    };
    this.baseKey = null;
    this.citySprites = null;
  },

  resize() {
    if (!this.canvas) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight || 500;
    if (!w) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = this.base.width = Math.round(w * dpr);
    this.canvas.height = this.base.height = Math.round(h * dpr);
    this.baseKey = null;
    this.citySprites = null; // drawn for the screen's pixel ratio
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const extent = [[12, 12], [w - 12, h - 12]];
    const globe = d3.geoOrthographic().fitExtent(extent, { type: 'Sphere' });
    // The flat map fits its crop: the full width at the equator and the latitudes in FLAT_CROP
    const [south, north] = this.FLAT_CROP;
    const flat = d3.geoNaturalEarth1()
      .fitExtent(extent, { type: 'MultiPoint', coordinates: [[-179.9, 0], [179.9, 0], [0, north], [0, south]] });
    this.size = {
      w, h, dpr,
      globeScale: globe.scale(),
      flatScale: flat.scale(),
      flatShift: flat.translate()[1] - h / 2, // how far below the middle the equator sits, so the crop is centred
      flatHeight: flat([0, south])[1] - flat([0, north])[1],
    };
    this.requestDraw();
  },

  /**
   * The clip around the centre of view: 90° shows one hemisphere; as the globe unfolds it opens only as far as the
   * blended projection still runs left to right, so the far side never folds over the near one; null cuts at the
   * antimeridian once the whole world fits
   */
  clipAngle(alpha) {
    if (alpha <= 0) return 90;
    const k = (alpha * this.NATURAL_EARTH_K) / (1 - alpha);
    return k >= 1 ? null : (Math.acos(-k) * 180) / Math.PI;
  },

  // ---- Interaction ----

  /**
   * Stop spinning while someone handles the globe; spin again 3 s after the last touch, unless zoomed in on a place
   * (it would turn away from it, and the fine map is too slow to draw every frame)
   */
  hold() {
    this.spinning = false;
    this.lastMove = performance.now();
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.requestDraw(), this.SETTLE_MS + 20); // the fine map, once still
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.view.alpha === 0 && this.view.zoom <= this.FINE_ZOOM && !this.reducedMotion) {
        this.spinning = true;
        this.requestDraw();
      }
    }, 3000);
  },

  setZoom(zoom) {
    this.view.zoom = this.clampZoom(zoom);
    this.loadFineMap();
    this.clampPan();
    this.requestDraw();
  },

  clampZoom(zoom) {
    return Math.max(1, Math.min(this.MAX_ZOOM, zoom));
  },

  /** The fine map loads the first time the zoom passes FINE_ZOOM */
  loadFineMap(zoom = this.view.zoom) {
    if (zoom <= this.FINE_ZOOM || this.maps.fine || this.loadingFine) return;
    this.loadingFine = this.loadMap(this.MAPS.fine)
      .then((map) => { this.maps.fine = map; this.requestDraw(); })
      .catch(() => { this.loadingFine = null; });
  },

  /** On the flat map you can move up and down once its crop is taller than the card */
  clampPan() {
    if (this.view.alpha < 1) return;
    this.view.panY = this.clampPanY(this.view.panY, this.view.zoom);
  },

  clampPanY(panY, zoom) {
    const max = Math.max(0, (this.size.flatHeight * zoom - this.size.h) / 2 + 12);
    return Math.max(-max, Math.min(max, panY));
  },

  /**
   * A mouse drags the globe round. On a touch screen one finger is left to scroll the page past the globe, and two
   * fingers turn it (by their middle) and pinch it. A click or tap on a place zooms in on it.
   */
  bindInteraction() {
    const pointers = new Map();
    let pinch = null; // two fingers' distance and middle at their last move
    let press = null; // a press that has not moved yet: a click when it ends

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.animation) return;
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      press = pointers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
      if (e.pointerType !== 'touch' || pointers.size > 1) this.hold();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const last = pointers.get(e.pointerId);
      if (!last) {
        // Not pressed: a hand over places, which zoom in when clicked
        this.canvas.style.cursor = this.placesAt(e.offsetX, e.offsetY).length ? 'pointer' : '';
        return;
      }
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press = null;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const now = { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) {
          this.setZoom(this.view.zoom * (now.distance / pinch.distance));
          this.turnBy(now.x - pinch.x, now.y - pinch.y);
        }
        pinch = now;
        return;
      }
      if (e.pointerType === 'touch') {
        if (!press) this.showTwoFingerHint();
        return;
      }
      this.turnBy(e.clientX - last.x, e.clientY - last.y);
    });
    const release = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
    };
    this.canvas.addEventListener('pointerup', (e) => {
      release(e);
      if (press && pointers.size === 0) this.zoomToPlaces(this.placesAt(e.offsetX, e.offsetY));
      press = null;
    });
    this.canvas.addEventListener('pointercancel', (e) => {
      // The browser took a lone finger to scroll the page
      if (e.pointerType === 'touch' && pointers.size === 1) this.showTwoFingerHint();
      release(e);
      press = null;
    });
    // A plain scroll moves the page past the globe; zooming takes ⌘ or Ctrl (a trackpad pinch sends Ctrl)
    this.canvas.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        this.showHint(`Hold ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} and scroll to zoom`);
        return;
      }
      e.preventDefault();
      if (this.animation) return;
      this.hold();
      this.setZoom(this.view.zoom * Math.exp(-e.deltaY * 0.002));
    }, { passive: false });
  },

  /** Turn the globe (or move the flat map up and down) by a drag of dx, dy screen pixels */
  turnBy(dx, dy) {
    const degPerPx = 0.25 / this.view.zoom;
    this.view.rotate[0] += dx * degPerPx;
    if (this.view.alpha === 0) {
      this.view.rotate[1] = Math.max(-80, Math.min(80, this.view.rotate[1] - dy * degPerPx));
    } else {
      this.view.panY += dy;
      this.clampPan();
    }
    this.hold();
    this.requestDraw();
  },

  showTwoFingerHint() {
    this.showHint('Use two fingers to move the globe');
  },

  showHint(text) {
    const hint = document.getElementById('globe-hint');
    if (!hint) return;
    hint.textContent = text;
    hint.hidden = false;
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => { hint.hidden = true; }, 1500);
  },

  /** Arrow keys turn the globe (or move the flat map); plus and minus zoom */
  bindKeyboard() {
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener('keydown', (e) => {
      if (this.animation || e.altKey || e.ctrlKey || e.metaKey) return;
      const { view } = this;
      const step = 10 / view.zoom;
      const tilt = (by) => {
        if (view.alpha === 0) view.rotate[1] = Math.max(-80, Math.min(80, view.rotate[1] + by));
        else view.panY -= by * 4; // the flat map moves 40 px a step at 1×
      };
      switch (e.key) {
        case 'ArrowLeft': view.rotate[0] += step; break;
        case 'ArrowRight': view.rotate[0] -= step; break;
        case 'ArrowUp': tilt(-step); break;
        case 'ArrowDown': tilt(step); break;
        case '+': case '=': view.zoom = this.clampZoom(view.zoom * 1.25); break;
        case '-': case '_': view.zoom = this.clampZoom(view.zoom / 1.25); break;
        default: return;
      }
      e.preventDefault();
      this.hold();
      this.setZoom(view.zoom); // loads the fine map if needed, keeps the flat map in bounds and draws
    });
  },

  bindZoomButtons() {
    const zoomBy = (factor) => {
      if (this.animation) return;
      this.hold();
      this.setZoom(this.view.zoom * factor);
    };
    const zoomIn = document.getElementById('globe-zoom-in');
    const zoomOut = document.getElementById('globe-zoom-out');
    if (zoomIn) zoomIn.onclick = () => zoomBy(1.5);
    if (zoomOut) zoomOut.onclick = () => zoomBy(1 / 1.5);
  },

  /** The place under a point of the canvas and the places drawn close around it (empty when there is none) */
  placesAt(x, y) {
    const markers = this.lastFrame?.markers || [];
    const hit = markers.find((m) => Math.hypot(m.x - x, m.y - y) <= m.r + 6);
    return hit ? markers.filter((m) => Math.hypot(m.x - hit.x, m.y - hit.y) <= 30) : [];
  },

  /** Zoom in on a place, or on the middle of a clump of places */
  zoomToPlaces(places) {
    if (!places.length) return;
    const lng = places.reduce((sum, m) => sum + m.lng, 0) / places.length;
    const lat = places.reduce((sum, m) => sum + m.lat, 0) / places.length;
    this.flyTo(lng, lat, this.view.zoom * (places.length > 1 ? 2.5 : 2));
  },

  /** Turn to a place and zoom to the given level, smoothly unless motion is reduced */
  flyTo(lng, lat, zoom) {
    const from = { ...this.view, rotate: [...this.view.rotate] };
    const turn = ((((-lng - from.rotate[0]) % 360) + 540) % 360) - 180; // the short way round
    const to = { alpha: from.alpha, zoom: this.clampZoom(zoom), panY: 0, rotate: [from.rotate[0] + turn, 0] };
    if (from.alpha === 0) {
      to.rotate[1] = Math.max(-80, Math.min(80, -lat));
    } else {
      // The flat map doesn't tilt: it moves so the place is in the middle (y is up in the raw projection)
      const y = d3.geoNaturalEarth1Raw(0, (lat * Math.PI) / 180)[1];
      to.panY = this.clampPanY(y * this.size.flatScale * to.zoom - this.size.flatShift * to.zoom, to.zoom);
    }
    this.hold();
    if (this.reducedMotion) {
      this.view = to;
    } else {
      this.animation = { from, to, start: null, ms: this.FLY_MS };
    }
    this.loadFineMap(to.zoom);
    this.requestDraw();
  },

  /** Face a place and hold still for a moment */
  lookAt(lng, lat) {
    this.view.rotate = [-lng, this.view.alpha === 0 ? -lat : 0];
    this.hold();
    this.requestDraw();
  },

  // ---- Unfold ----

  bindUnfold() {
    const button = document.getElementById('globe-unfold-btn');
    if (button) button.onclick = () => this.toggleUnfold();
    this.setUnfoldControls(false);
  },

  setUnfoldControls(flat) {
    const button = document.getElementById('globe-unfold-btn');
    const pill = document.getElementById('globe-flat-pill');
    if (button) {
      button.innerHTML = flat
        ? '<i class="ri-earth-line" aria-hidden="true"></i><span>Fold back</span>'
        : '<i class="ri-map-2-line" aria-hidden="true"></i><span>Unfold</span>';
      button.title = flat ? 'Fold the map back into a globe' : "Unfold the world. Flat-earthers, you're welcome.";
    }
    if (pill) pill.hidden = !flat;
  },

  toggleUnfold() {
    if (!this.instance || this.animation) return;
    const unfold = this.view.alpha === 0;
    this.spinning = false;
    clearTimeout(this.idleTimer);
    this.setUnfoldControls(unfold);

    // The globe turns to face the equator (and Greenwich when unfolding) while it opens; the zoom goes back to fit
    const from = { ...this.view, rotate: [...this.view.rotate] };
    const turn = unfold ? (((-from.rotate[0] + 540) % 360) - 180) : 0; // shortest way to 0°
    const to = { alpha: unfold ? 1 : 0, zoom: 1, panY: 0, rotate: [from.rotate[0] + turn, 0] };

    if (this.reducedMotion) {
      this.view = { ...to };
      this.draw();
      return;
    }
    this.animation = { from, to, start: null, ms: this.UNFOLD_MS };
    this.requestDraw();
  },

  stepAnimation(now) {
    const { from, to } = this.animation;
    if (this.animation.start === null) this.animation.start = now;
    const t = Math.min(1, (now - this.animation.start) / this.animation.ms);
    const e = t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
    const mix = (a, b) => a + (b - a) * e;
    this.view = {
      alpha: t === 1 ? to.alpha : mix(from.alpha, to.alpha),
      zoom: mix(from.zoom, to.zoom),
      panY: mix(from.panY, to.panY),
      rotate: [mix(from.rotate[0], to.rotate[0]), mix(from.rotate[1], to.rotate[1])],
    };
    if (t === 1) {
      this.animation = null;
      if (this.view.alpha === 0 && !this.reducedMotion) this.hold(); // spin again after a moment
    }
  },

  // ---- Drawing ----

  requestDraw() {
    if (!this.raf && this.canvas) this.raf = requestAnimationFrame((now) => this.frame(now));
  },

  frame(now) {
    this.raf = null;
    const dt = this.lastTime === null ? 0 : Math.min(now - this.lastTime, 100);
    this.lastTime = now;
    if (!this.size || this.container.offsetParent === null) { this.lastTime = null; return; } // hidden: wait
    if (this.animation) this.stepAnimation(now);
    else if (this.spinning && this.view.alpha === 0) this.view.rotate[0] += dt * this.SPIN_DEG_PER_MS;
    this.draw(now);
    const ringing = this.currentRange === 'realtime' && this.data.length > 0 && !this.reducedMotion;
    if (this.animation || (this.spinning && this.view.alpha === 0) || ringing) this.requestDraw();
    else this.lastTime = null;
  },

  /** Ocean, graticule, land, countries with visitors, borders and night, with the rim glow, on the hidden canvas */
  drawMap(projection, map) {
    const ctx = this.baseCtx;
    const { w, h, dpr } = this.size;
    const { alpha } = this.view;
    const c = this.colors;
    const path = d3.geoPath(projection, ctx);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // A soft rim of the accent around the globe; it is round, so it fades out while the globe is still nearly round
    const fade = Math.max(0, 1 - alpha * 4);
    if (fade > 0) {
      const r = projection.scale();
      const [cx, cy] = projection.translate();
      const glow = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.12);
      glow.addColorStop(0, `rgba(${c.accentRgb}, ${0.16 * fade})`);
      glow.addColorStop(1, `rgba(${c.accentRgb}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.beginPath(); path({ type: 'Sphere' }); ctx.fillStyle = c.ocean; ctx.fill();
    ctx.beginPath(); path(this.graticule); ctx.strokeStyle = c.graticule; ctx.lineWidth = 0.5; ctx.stroke();
    ctx.beginPath(); path(map.land); ctx.fillStyle = c.land; ctx.fill();

    // Countries with visitors, stronger with more (by square root, so one busy country doesn't wash out the rest)
    if (this.countryCounts.size) {
      const max = Math.max(...this.countryCounts.values());
      ctx.fillStyle = c.country;
      for (const country of map.countries) {
        const count = this.countryCounts.get(country.id) || this.countryCounts.get(country.properties.name);
        if (!count) continue;
        ctx.globalAlpha = 0.2 + 0.8 * Math.sqrt(count / max);
        ctx.beginPath(); path(country); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.beginPath(); path(map.borders); ctx.strokeStyle = c.border; ctx.lineWidth = 0.6; ctx.stroke();

    // Night, in layers that soften its edge (the twilight)
    ctx.fillStyle = c.night;
    ctx.globalAlpha = 1 / this.night.length;
    for (const shape of this.night) { ctx.beginPath(); path(shape); ctx.fill(); }
    ctx.globalAlpha = 1;
  },

  /**
   * Where the sun is overhead at a time, as [longitude, latitude], to a fraction of a degree (the low-precision
   * formulas of the Astronomical Almanac: the sun's ecliptic longitude, then its right ascension against sidereal time)
   */
  sunPosition(date) {
    const rad = Math.PI / 180;
    const d = date.getTime() / 864e5 - 10957.5; // days since noon UTC, 1 January 2000
    const g = (357.529 + 0.98560028 * d) * rad; // mean anomaly
    const q = 280.459 + 0.98564736 * d; // mean longitude
    const l = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad; // ecliptic longitude
    const e = (23.439 - 0.00000036 * d) * rad; // tilt of the Earth's axis
    const rightAscension = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / rad;
    const declination = Math.asin(Math.sin(e) * Math.sin(l)) / rad;
    const siderealHours = 18.697374558 + 24.06570982441908 * d; // at Greenwich
    const lng = ((((rightAscension - siderealHours * 15) % 360) + 540) % 360) - 180;
    return [lng, declination];
  },

  /** The sun, and the night as circles round the opposite point (90° is the edge of night, the smaller ones darker) */
  updateSun() {
    const minute = Math.floor(Date.now() / 60000);
    if (minute === this.sunMinute) return;
    this.sunMinute = minute;
    this.sun = this.sunPosition(new Date());
    const antipode = [this.sun[0] + 180, -this.sun[1]];
    this.night = [90, 88, 86, 84, 82, 80].map((radius) => d3.geoCircle().center(antipode).radius(radius)());
  },

  /** Whether it is night at a place */
  isNight(lng, lat) {
    return d3.geoDistance([lng, lat], [this.sun[0] + 180, -this.sun[1]]) < Math.PI / 2;
  },

  draw(now = performance.now()) {
    if (!this.size) return;
    const { ctx } = this;
    const { w, h, dpr, globeScale, flatScale, flatShift } = this.size;
    const { alpha, zoom, rotate, panY } = this.view;
    const c = this.colors;

    this.updateSun();
    this.mutate(alpha);
    // The circle limits how far round the globe you see. While it unfolds the view reaches past the far side, so the
    // meridian behind is cut as well (the flat map splits there); without that the outline jumps across the card
    const clip = this.clipAngle(alpha);
    const circle = clip === null ? null : d3.geoClipCircle((clip * Math.PI) / 180);
    const preclip = !circle ? d3.geoClipAntimeridian : alpha === 0 ? circle : (stream) => circle(d3.geoClipAntimeridian(stream));
    const projection = this.projection
      .scale(((1 - alpha) * globeScale + alpha * flatScale) * zoom)
      .translate([w / 2, h / 2 + panY + alpha * flatShift * zoom])
      .rotate([rotate[0], rotate[1]])
      .preclip(preclip)
      .clipExtent([[-2, -2], [w + 2, h + 2]]); // zoomed in, most of the world is off the card: don't paint it

    // The coarse map while anything moves, the fine one once zoomed in and still
    const moving = this.animation || (this.spinning && alpha === 0) || now - this.lastMove < this.SETTLE_MS;
    const fine = zoom > this.FINE_ZOOM && !!this.maps.fine && !moving;
    const key = [alpha, zoom, rotate[0], rotate[1], panY, fine, this.dataVersion, this.sunMinute].join();
    if (key !== this.baseKey) {
      this.drawMap(projection, fine ? this.maps.fine : this.maps.coarse);
      this.baseKey = key;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Visitors: sized in screen pixels, busiest first; those on the far side of the globe are skipped
    const centre = [-rotate[0], -rotate[1]];
    const limit = clip === null ? Infinity : (clip * Math.PI) / 180;
    const markers = [];
    for (const d of this.data) {
      if (d3.geoDistance([d.lng, d.lat], centre) > limit) continue;
      const [x, y] = projection([d.lng, d.lat]);
      markers.push({ d, x, y, r: Math.min(3 + Math.sqrt(d.count), 12) });
    }

    const ringing = this.currentRange === 'realtime' && !this.reducedMotion;
    for (const [key, start] of this.flashes) if (now - start >= this.FLASH_MS) this.flashes.delete(key);
    markers.forEach((m, i) => {
      // A place with a new visit bursts once
      const flashed = this.flashes.get(this.placeKey(m.d));
      if (flashed !== undefined) {
        const t = (now - flashed) / this.FLASH_MS;
        if (t >= 0) {
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r + t * 26, 0, 2 * Math.PI);
          ctx.fillStyle = `rgba(${c.accentRgb}, ${0.4 * (1 - t)})`;
          ctx.fill();
        }
      }
      if (ringing) {
        const phase = ((now / 1500) + i * 0.17) % 1;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r + phase * 14, 0, 2 * Math.PI);
        ctx.strokeStyle = `rgba(${c.accentRgb}, ${0.6 * (1 - phase)})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, 2 * Math.PI);
      ctx.fillStyle = c.point;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    // Labels at a fixed size, busiest first; each tries the right, left, top and bottom of its marker and is left out
    // when every side would cover a marker, a label already placed or a button over the card (zooming in makes room)
    ctx.font = `600 ${this.LABEL_SIZE}px ${c.font}`;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const placed = [...this.buttonBoxes(), ...markers.map((m) => ({ x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r }))];
    const labels = [];
    for (const m of markers) {
      const text = `${m.d.city || Utils.icons.countryName(m.d.country) || 'Unknown'} (${m.d.count})`;
      const tw = ctx.measureText(text).width;
      const th = this.LABEL_SIZE + 4;
      const gap = m.r + 4;
      const spots = [
        [m.x + gap, m.y - th / 2], [m.x - gap - tw, m.y - th / 2],
        [m.x - tw / 2, m.y - gap - th], [m.x - tw / 2, m.y + gap],
      ];
      const spot = spots.find(([x, y]) => x >= 0 && y >= 0 && x + tw <= w && y + th <= h
        && !placed.some((p) => overlaps({ x, y, w: tw, h: th }, p)));
      if (!spot) continue;
      const [x, y] = spot;
      placed.push({ x: x - 6, y, w: tw + 12, h: th }); // a gap, so two labels on one line don't read as one
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.halo;
      ctx.strokeText(text, x, y + th / 2);
      ctx.fillStyle = c.label;
      ctx.fillText(text, x, y + th / 2);
      labels.push({ text, x: Math.round(x), y: Math.round(y), w: Math.round(tw), size: this.LABEL_SIZE });
    }

    const cities = this.drawCities(projection, centre, limit, placed);

    this.lastFrame = {
      mode: alpha === 1 ? 'flat' : alpha === 0 ? 'globe' : 'unfolding',
      map: fine ? 'fine' : 'coarse',
      alpha,
      zoom,
      rotate: [rotate[0], rotate[1]],
      markers: markers.map((m) => ({ key: m.d.city || m.d.country, lng: m.d.lng, lat: m.d.lat, x: m.x, y: m.y, r: m.r })),
      labels,
      cities,
      sun: this.sun,
      countries: [...this.countryCounts],
      flashes: [...this.flashes.keys()],
    };
  },

  /** The range selector, zoom buttons, Unfold button and flat-earth tag over the card, as canvas boxes with room */
  buttonBoxes() {
    const canvas = this.canvas.getBoundingClientRect();
    return ['globe-range-selector', 'globe-zoom', 'globe-unfold-btn', 'globe-flat-pill']
      .map((id) => document.getElementById(id)?.getBoundingClientRect())
      .filter((r) => r && r.width) // the tag has no size while hidden
      .map((r) => ({ x: r.left - canvas.left - 4, y: r.top - canvas.top - 4, w: r.width + 8, h: r.height + 8 }));
  },

  /**
   * One city, drawn once per theme and pixel ratio: at night a light (a small dot inside a soft glow, none in the
   * light theme), by day a plain muted dot
   */
  makeCitySprite(lit) {
    const { dpr } = this.size;
    const r = 7;
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = Math.ceil(2 * r * dpr);
    const ctx = sprite.getContext('2d');
    ctx.scale(dpr, dpr);
    if (lit) {
      const glow = ctx.createRadialGradient(r, r, 0, r, r, r);
      glow.addColorStop(0, this.colors.cityGlow);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 2 * r, 2 * r);
    }
    ctx.beginPath();
    ctx.arc(r, r, 1.6, 0, 2 * Math.PI);
    ctx.fillStyle = lit ? this.colors.city : this.colors.cityDay;
    ctx.fill();
    return sprite;
  },

  /**
   * City lights: the places whose Natural Earth min_zoom the current scale has reached (min_zoom is a web-map zoom,
   * where the world is 256 × 2^zoom pixels round), so a few of the biggest show on the whole globe and more as you
   * zoom in. Visitor places and labels come first: a city is left out where it would touch them or a button. Cities
   * where it is night are lit; only capitals are named, beside their dot when there is room.
   */
  drawCities(projection, centre, limit, placed) {
    const { ctx } = this;
    const { w, h } = this.size;
    const webZoom = Math.log2((2 * Math.PI * projection.scale()) / 256) + 0.3;
    this.citySprites ||= { lit: this.makeCitySprite(true), plain: this.makeCitySprite(false) };
    ctx.font = `500 11px ${this.colors.font}`;
    const cities = [];
    for (const [name, lng, lat, minZoom, capital] of this.cities) {
      if (minZoom > webZoom) break; // the list is sorted by min_zoom
      if (d3.geoDistance([lng, lat], centre) > limit) continue;
      const [x, y] = projection([lng, lat]);
      const dot = { x: x - 3, y: y - 3, w: 6, h: 6 };
      if (x < 3 || y < 3 || x > w - 3 || y > h - 3 || placed.some((p) => overlaps(dot, p))) continue;
      const lit = this.isNight(lng, lat);
      ctx.drawImage(lit ? this.citySprites.lit : this.citySprites.plain, x - 7, y - 7, 14, 14);
      placed.push(dot);
      let label = null;
      if (capital) {
        const tw = ctx.measureText(name).width;
        label = [{ x: x + 5, y: y - 7, w: tw, h: 14 }, { x: x - 5 - tw, y: y - 7, w: tw, h: 14 }]
          .find((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h && !placed.some((p) => overlaps(b, p)))
          || null;
      }
      if (label) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = this.colors.halo;
        ctx.strokeText(name, label.x, label.y + 7);
        ctx.fillStyle = this.colors.cityLabel;
        ctx.fillText(name, label.x, label.y + 7);
        placed.push({ x: label.x - 4, y: label.y, w: label.w + 8, h: label.h });
      }
      cities.push({ name, x, y, lit, label });
    }
    return cities;
  },

  // ---- Data ----

  /**
   * Update globe with new visitor data
   * @param {Array} data - Visitor data array
   */
  update(data) {
    if (!this.instance) return;
    this.data = [...data].sort((a, b) => b.count - a.count);
    const places = this.data.slice(0, 10).map((d) => `${d.city || Utils.icons.countryName(d.country) || 'Unknown'} ${d.count}`);
    this.canvas.setAttribute('aria-label', `${places.length
      ? `Visitors by place: ${places.join(', ')}`
      : 'Globe of visitor locations; no visitors in this period'}. Arrow keys turn it; plus and minus zoom.`);

    // Visitors per country, for the shading: real visits carry an ISO code, demo ones a country name
    this.countryCounts = new Map();
    for (const d of this.data) {
      const code = d.country?.length === 2 ? d.country.toUpperCase() : Utils.icons._countryToCode(d.country || '');
      const id = this.countryIds[code];
      if (id) this.countryCounts.set(id, (this.countryCounts.get(id) || 0) + d.count);
    }
    this.dataVersion++;

    // Real-time: a place that is new or has more visitors since the last update flashes once
    const counts = new Map(this.data.map((d) => [this.placeKey(d), d.count]));
    if (this.previous && this.currentRange === 'realtime' && !this.reducedMotion) {
      const now = performance.now();
      for (const [key, count] of counts) if (count > (this.previous.get(key) || 0)) this.flashes.set(key, now);
    }
    this.previous = counts;
    this.requestDraw();
  },

  /** The server groups visits by rounded coordinates, so they name a place */
  placeKey(d) {
    return `${d.lat},${d.lng}`;
  },

  /**
   * Start polling for globe data
   * @param {string} projectId - Project UUID
   * @param {string} range - Time range: 'realtime', '1m', '1h', '1d'
   */
  startPolling(projectId, range) {
    this.stopPolling();
    this.currentRange = range;
    this.previous = null; // the first answer is what later ones are compared with, so nothing flashes at the start
    this.flashes.clear();

    // Fetch immediately
    this.fetchAndUpdate(projectId, range);

    // Only continuously poll for realtime mode
    if (range === 'realtime') {
      this.pollInterval = setInterval(() => {
        this.fetchAndUpdate(projectId, range);
      }, 5000);
    }
  },

  /**
   * Fetch globe data from API and update visualization
   */
  async fetchAndUpdate(projectId, range) {
    try {
      const data = await Utils.api.fetch(
        `/admin/projects/${projectId}/globe?range=${range}`,
        { useCache: false }
      );
      if (data && data.visitors && data.visitors.length > 0) {
        this.update(data.visitors);
      } else if (typeof Dashboard !== 'undefined' && Dashboard.isDemoProject()) {
        // Auto-show demo markers for demo project when no real live data
        this.showDemoMarkers();
      }
    } catch (error) {
      console.error('Failed to fetch globe data:', error);
    }
  },

  /**
   * Stop polling for data
   */
  stopPolling() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  },

  /**
   * Handle theme change: read the globe's colours again and redraw
   */
  updateTheme() {
    if (!this.instance) return;
    this.readColors();
    this.requestDraw();
  },

  /**
   * Demo marker data for demo project visualization
   */
  _demoMarkers: [
    { lat: 40.7128, lng: -74.0060, city: 'New York', country: 'United States', count: 12 },
    { lat: 51.5074, lng: -0.1278, city: 'London', country: 'United Kingdom', count: 8 },
    { lat: 35.6762, lng: 139.6503, city: 'Tokyo', country: 'Japan', count: 15 },
    { lat: -33.8688, lng: 151.2093, city: 'Sydney', country: 'Australia', count: 5 },
    { lat: 48.8566, lng: 2.3522, city: 'Paris', country: 'France', count: 7 },
    { lat: -23.5505, lng: -46.6333, city: 'São Paulo', country: 'Brazil', count: 9 },
    { lat: 55.7558, lng: 37.6173, city: 'Moscow', country: 'Russia', count: 4 },
    { lat: 19.0760, lng: 72.8777, city: 'Mumbai', country: 'India', count: 11 },
    { lat: 1.3521, lng: 103.8198, city: 'Singapore', country: 'Singapore', count: 6 },
    { lat: -1.2921, lng: 36.8219, city: 'Nairobi', country: 'Kenya', count: 3 },
  ],

  /**
   * Show demo markers with slight count variation to feel alive
   */
  showDemoMarkers() {
    const data = this._demoMarkers.map(d => ({
      ...d,
      count: Math.max(1, d.count + Math.floor(Math.random() * 5) - 2)
    }));
    this.update(data);
  },

  /**
   * Load 10 test markers spread across the world (legacy alias)
   */
  showTestMarkers() {
    this.showDemoMarkers();
  },

  /**
   * Destroy globe instance and clean up resources
   */
  destroy() {
    this.stopPolling();
    clearTimeout(this.idleTimer);
    clearTimeout(this.settleTimer);
    clearTimeout(this.hintTimer);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.lastTime = null;
    this.animation = null;

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.instance) {
      if (this.container) this.container.innerHTML = '';
      this.instance = null;
      this.canvas = null;
      this.base = null;
      this.baseKey = null;
      this.size = null;
      this.lastFrame = null;
      this.previous = null;
      this.flashes.clear();
      this.setUnfoldControls(false);
    }
  }
};

// Listen for theme changes
window.addEventListener('themeChange', () => {
  GlobeManager.updateTheme();
});
