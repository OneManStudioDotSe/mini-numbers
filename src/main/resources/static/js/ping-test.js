/**
 * Ping test: checks on the spot that a project's tracker reaches this server.
 *
 * It asks for the project's newest page view and heartbeat (GET /admin/projects/{id}/ping-test) every few seconds for
 * up to two minutes. One that arrived in the last five minutes counts, the same window as Real-Time. A website can be
 * opened from the dialog to send one; for an app the admin opens the app. When nothing arrives, the dialog lists what
 * to check, and it warns when this browser itself asks not to be tracked, since the tracker then ignores it.
 */
const PingTest = {
  RECENT_SECONDS: 300,
  WAIT_MS: 120000,
  POLL_MS: 3000,
  timer: null,
  run: 0, // changes on every start and close, so an answer that comes back for an earlier run is dropped

  init() {
    const modal = document.getElementById('ping-test-modal');
    const button = document.getElementById('ping-test-btn');
    if (!modal || !button) return;
    const close = () => {
      this.stop();
      modal.classList.remove('show');
    };
    button.addEventListener('click', () => {
      this.start();
      modal.classList.add('show');
      Utils.focusTrap.openModal(modal, close);
    });
    document.getElementById('close-ping-test').addEventListener('click', close);
    document.getElementById('ping-test-close').addEventListener('click', close);
    modal.querySelector('.modal-backdrop').addEventListener('click', close);
    document.getElementById('ping-test-again').addEventListener('click', () => this.start());
  },

  stop() {
    clearTimeout(this.timer);
    this.run++;
  },

  start() {
    this.stop();
    const run = this.run;
    const projectId = Dashboard.state.currentProjectId;
    const app = Dashboard.state.currentProjectKind === 'app';
    const domain = document.querySelector('.project-menu__item.active')?.dataset.domain || '';
    const started = Date.now();

    document.getElementById('ping-test-intro').textContent = app
      ? 'Checks that your app sends data to this server. Open the app and move between a couple of screens.'
      : `Checks that ${domain || 'your website'} sends data to this server. Open it in another tab or window, `
        + 'or reload it if it is already open, and keep it in front for half a minute.';
    const dnt = navigator.doNotTrack || window.doNotTrack;
    document.getElementById('ping-test-privacy').hidden = app || !(navigator.globalPrivacyControl === true || dnt === '1' || dnt === 'yes');
    const site = document.getElementById('ping-test-open-site');
    site.hidden = app || !domain;
    if (!app && domain) {
      site.href = `https://${domain}`;
      site.querySelector('span').textContent = `Open ${domain}`;
    }
    document.getElementById('ping-test-again').hidden = true;
    document.getElementById('ping-test-help').hidden = true;
    this.render(null, { app, finished: false });

    const tick = async () => {
      let data = null;
      try {
        data = await Utils.api.fetch(`/admin/projects/${projectId}/ping-test`, { useCache: false });
      } catch (e) {
        console.error('Ping test request failed:', e); // counts as nothing yet; the next one tries again
      }
      if (run !== this.run) return;
      const finished = Date.now() - started >= this.WAIT_MS;
      const passed = this.render(data, { app, finished });
      if (passed || finished) {
        if (!passed) this.renderHelp(data, app);
        document.getElementById('ping-test-again').hidden = false;
        return;
      }
      this.timer = setTimeout(tick, this.POLL_MS);
    };
    tick();
  },

  /** Draw both checks and the verdict; returns true once both have passed. */
  render(data, { app, finished }) {
    const recent = (event) => !!event && event.secondsAgo <= this.RECENT_SECONDS;
    const view = data?.pageview;
    const beat = data?.heartbeat;
    const viewOk = recent(view);
    const beatOk = recent(beat);
    const last = (event) => (event ? ` The last one arrived ${this.ago(event.secondsAgo)}.` : '');
    const where = (event) => [event.path, app ? event.browser : [event.browser, event.os].filter(Boolean).join(' on ')]
      .filter(Boolean).join(' · ');

    this.renderCheck('ping-test-pageview', {
      label: app ? 'Screen view' : 'Page view',
      state: viewOk ? 'pass' : (finished ? 'fail' : 'waiting'),
      detail: viewOk
        ? `Arrived ${this.ago(view.secondsAgo)} · ${where(view)}`
        : (finished ? `None in the last 2 minutes.${last(view)}` : `Waiting for one…${last(view)}`),
    });
    this.renderCheck('ping-test-heartbeat', {
      label: 'Heartbeat',
      state: beatOk ? 'pass' : (finished ? 'fail' : 'waiting'),
      detail: beatOk
        ? `Arrived ${this.ago(beat.secondsAgo)}, so time on ${app ? 'screen' : 'page'} and bounce rate are measured.`
        : (finished
          ? `None arrived, so time on ${app ? 'screen' : 'page'} and bounce rate can't be measured.`
          : `Sent every 30 seconds while ${app ? 'the app is open' : 'the page is open and in front'}.`),
    });

    const status = document.getElementById('ping-test-status');
    let text = 'Listening for up to 2 minutes…';
    let state = 'waiting';
    if (viewOk && beatOk) {
      text = 'Tracking works: page views and heartbeats reach this server.';
      state = 'pass';
    } else if (viewOk) {
      text = finished
        ? `${app ? 'Screen' : 'Page'} views arrive, but no heartbeat did. Keep ${app ? 'the app' : 'the page'} open and in front for 30 seconds, then run the test again.`
        : `${app ? 'Screen' : 'Page'} views arrive. Waiting for a heartbeat…`;
      state = finished ? 'fail' : 'waiting';
    } else if (finished) {
      text = 'Nothing arrived in 2 minutes.';
      state = 'fail';
    }
    if (status.textContent !== text) status.textContent = text; // the same text again is not announced again
    status.dataset.state = state;
    return viewOk && beatOk;
  },

  renderCheck(id, { label, state, detail }) {
    const row = document.getElementById(id);
    row.dataset.state = state;
    row.querySelector('.ping-test__icon').className = `ping-test__icon ${
      { pass: 'ri-checkbox-circle-fill', fail: 'ri-close-circle-fill', waiting: 'ri-loader-4-line' }[state]}`;
    row.querySelector('.ping-test__label').textContent = label;
    row.querySelector('.ping-test__detail').textContent = detail;
  },

  /** What to check when no page view came; a missing heartbeat alone is explained in the verdict. */
  renderHelp(data, app) {
    if (data?.pageview && data.pageview.secondsAgo <= this.RECENT_SECONDS) return;
    const origin = Utils.escapeHtml(window.location.origin);
    const hints = app
      ? [
        "The MiniNumbers file in your app has this server's address and the project's tracking ID, as in Settings → Connect.",
        `The phone or emulator can reach <code>${origin}</code>.`,
        'You opened the app after adding the file, and it calls <code>screen()</code> when a screen opens.',
      ]
      : [
        "The tracking code from Settings → Connect is in the page's <code>&lt;head&gt;</code>, with this project's tracking ID.",
        `The script loads from this server: <code>${origin}/tracker/tracker.min.js</code>.`,
        'You reloaded the page after adding the code.',
        'No ad blocker or privacy extension blocks the script. Try another browser or your phone.',
      ];
    document.getElementById('ping-test-hints').innerHTML = hints.map(h => `<li>${h}</li>`).join('');
    document.getElementById('ping-test-help').hidden = false;
  },

  ago(seconds) {
    if (seconds < 5) return 'just now';
    const unit = (n, word) => `${n} ${word}${n === 1 ? '' : 's'} ago`;
    if (seconds < 60) return unit(seconds, 'second');
    if (seconds < 3600) return unit(Math.floor(seconds / 60), 'minute');
    if (seconds < 86400) return unit(Math.floor(seconds / 3600), 'hour');
    return unit(Math.floor(seconds / 86400), 'day');
  },
};
