/**
 * Connect guide: how to send data to one project, from a website or from an app.
 *
 * Four tabs: Website (the script line) and Android, iOS and Flutter (the three calls that matter, filled in with
 * this server's address and the project's key, plus the one file to copy from the sample apps in `samples/`).
 * Used by the New project dialog (step 2) and Settings → Connect, so the code can always be found again.
 */
const ConnectGuide = {
  SAMPLES_URL: 'https://github.com/OneManStudioDotSe/mini-numbers/blob/main/samples/',

  platforms(origin, key) {
    const appAfter = 'Call <code>screen</code> when a screen appears and <code>event</code> when something happens. '
      + "The file's comments cover purchases, refunds, outbound links and the heartbeat that keeps a visit live.";
    return [
      {
        id: 'website', label: 'Website', icon: 'ri-global-line',
        intro: "Paste this into your website's <code>&lt;head&gt;</code>:",
        code: `<script async src="${origin}/tracker/tracker.min.js"\n  data-project-key="${key}"></script>`,
      },
      {
        id: 'android', label: 'Android', icon: 'ri-android-line',
        file: 'android/app/src/main/java/se/onemanstudio/mininumbers/sample/MiniNumbers.kt',
        intro: "Copy {file} from the sample app into your app and change its first line to your package. Then:",
        code: `MiniNumbers.configure("${origin}", "${key}")\nMiniNumbers.screen("/home")\n`
          + 'MiniNumbers.event("signup", mapOf("plan" to "free"))',
        after: appAfter,
      },
      {
        id: 'ios', label: 'iOS', icon: 'ri-apple-line',
        file: 'ios/CornerShop/MiniNumbers.swift',
        intro: 'Copy {file} from the sample app into your app. Then:',
        code: `MiniNumbers.shared.configure(baseUrl: "${origin}", projectKey: "${key}")\n`
          + 'MiniNumbers.shared.screen("/home")\nMiniNumbers.shared.event("signup", properties: ["plan": "free"])',
        after: appAfter,
      },
      {
        id: 'flutter', label: 'Flutter', icon: 'ri-flutter-line',
        file: 'flutter/lib/mini_numbers.dart',
        intro: 'Copy {file} from the sample app into your <code>lib</code> folder. Then:',
        code: `tracker.configure('${origin}', '${key}');\ntracker.screen('/home');\n`
          + "tracker.event('signup', {'plan': 'free'});",
        after: appAfter,
      },
    ];
  },

  /**
   * Fill a container with the guide.
   * @param {HTMLElement} container - emptied and filled
   * @param {{ key: string, tab?: string, idPrefix: string }} options - the project's key, the tab to open first,
   *   and a prefix that keeps element ids unique on the page
   */
  render(container, { key, tab = 'website', idPrefix }) {
    const platforms = this.platforms(window.location.origin, key);
    const fileLink = (path) => {
      const name = path.split('/').pop();
      return `<a href="${this.SAMPLES_URL}${path}" target="_blank" rel="noopener"><code>${name}</code></a>`;
    };

    container.innerHTML = `
      <div class="tabs" role="tablist" aria-label="Where you send data from">
        ${platforms.map(p => `
          <button type="button" class="tabs__btn" role="tab" id="${idPrefix}-tab-${p.id}" data-connect-tab="${p.id}"
                  aria-controls="${idPrefix}-panel-${p.id}"><i class="${p.icon}"></i> ${p.label}</button>`).join('')}
      </div>
      <div class="tab-panels">
        ${platforms.map(p => `
          <div class="tab-panel" role="tabpanel" id="${idPrefix}-panel-${p.id}" data-connect-panel="${p.id}"
               aria-labelledby="${idPrefix}-tab-${p.id}">
            <p class="text-muted text-sm mb-sm">${p.intro.replace('{file}', p.file ? fileLink(p.file) : '')}</p>
            <div class="snippet-block">
              <pre id="${idPrefix}-code-${p.id}"></pre>
              <button type="button" class="btn btn-ghost btn-icon snippet-copy" data-connect-copy="${p.id}"
                      title="Copy" aria-label="Copy the ${p.label} code"><i class="ri-file-copy-line"></i></button>
            </div>
            ${p.after ? `<p class="text-muted text-sm mt-sm">${p.after}</p>` : ''}
          </div>`).join('')}
      </div>`;

    platforms.forEach(p => {
      container.querySelector(`#${idPrefix}-code-${p.id}`).textContent = p.code;
    });

    const show = (id) => {
      container.querySelectorAll('[data-connect-tab]').forEach(btn => {
        const on = btn.dataset.connectTab === id;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-selected', String(on));
      });
      container.querySelectorAll('[data-connect-panel]').forEach(panel => {
        panel.classList.toggle('active', panel.dataset.connectPanel === id);
      });
    };
    container.querySelectorAll('[data-connect-tab]').forEach(btn => {
      btn.addEventListener('click', () => show(btn.dataset.connectTab));
    });
    container.querySelectorAll('[data-connect-copy]').forEach(btn => {
      btn.addEventListener('click', () => {
        const platform = platforms.find(p => p.id === btn.dataset.connectCopy);
        navigator.clipboard.writeText(platform.code);
        Utils.toast.success(`${platform.label} code copied!`);
      });
    });
    show(tab);
  },
};
