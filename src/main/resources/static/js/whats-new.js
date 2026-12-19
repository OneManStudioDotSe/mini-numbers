/**
 * What's new: the running version in the sidebar, and a panel with the changelog that ships inside the app
 * (CHANGELOG.md, copied to /admin-panel/CHANGELOG.md by the build). The panel lists the running version and the
 * releases before it, newest first; each version links to its release on GitHub.
 *
 * After an upgrade (this browser last saw another version) the version gets a dot until the panel is opened, and for
 * an admin the panel opens by itself once. A browser that never saw a version only notes the running one.
 */
const WhatsNew = {
  RELEASE_URL: 'https://github.com/OneManStudioDotSe/mini-numbers/releases/tag/v',
  SEEN_KEY: 'mini-numbers-seen-version',
  version: null,
  loaded: false,

  /** @param {{autoOpen: boolean}} options - autoOpen: open the panel by itself after an upgrade (admins) */
  async init({ autoOpen }) {
    const button = document.getElementById('whats-new-btn');
    const modal = document.getElementById('whats-new-modal');
    if (!button || !modal) return;
    try {
      this.version = (await (await fetch('/health')).json()).version;
    } catch (e) {
      return; // without a version there is nothing to show
    }
    if (!this.version) return;
    document.getElementById('whats-new-version').textContent = `v${this.version}`;
    button.hidden = false;

    const close = () => modal.classList.remove('show');
    button.addEventListener('click', () => this.open(modal, close));
    document.getElementById('close-whats-new')?.addEventListener('click', close);
    modal.querySelector('.modal-backdrop')?.addEventListener('click', close);

    const seen = localStorage.getItem(this.SEEN_KEY);
    if (!seen) localStorage.setItem(this.SEEN_KEY, this.version);
    const updated = !!seen && seen !== this.version;
    document.getElementById('whats-new-dot').hidden = !updated;
    if (updated && autoOpen && !document.querySelector('.modal.show')) this.open(modal, close);
  },

  async open(modal, close) {
    if (!this.loaded) {
      let markdown;
      try {
        const res = await fetch('/admin-panel/CHANGELOG.md');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        markdown = await res.text();
      } catch (e) {
        console.error('Failed to load the changelog:', e);
        Utils.toast.error('Could not load the changelog');
        return;
      }
      document.getElementById('whats-new-list').innerHTML =
        this.releases(markdown, this.version).map(r => this.renderRelease(r)).join('');
      this.loaded = true;
    }
    modal.classList.add('show');
    document.getElementById('whats-new-list').scrollTop = 0; // a hidden dialog ignores it, so after showing
    Utils.focusTrap.openModal(modal, close);
    localStorage.setItem(this.SEEN_KEY, this.version);
    document.getElementById('whats-new-dot').hidden = true;
  },

  /** The changelog's releases from the running version down (every release if it is not listed), never Unreleased */
  releases(markdown, version) {
    const releases = [];
    let current = null;
    for (const line of markdown.split('\n')) {
      const heading = line.match(/^## \[([^\]]+)\](?: - (\S+))?/);
      if (heading) {
        current = heading[1] === 'Unreleased' ? null : { version: heading[1], date: heading[2] || '', lines: [] };
        if (current) releases.push(current);
      } else if (current) {
        current.lines.push(line);
      }
    }
    const from = releases.findIndex(r => r.version === version);
    return from >= 0 ? releases.slice(from) : releases;
  },

  renderRelease(release) {
    const version = Utils.escapeHtml(release.version);
    const date = release.date
      ? new Date(`${release.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    const installed = release.version === this.version ? '<span class="badge badge-primary whats-new__installed">Installed</span>' : '';
    return `
      <section class="whats-new__release">
        <div class="whats-new__head">
          <h3><a href="${this.RELEASE_URL}${encodeURIComponent(release.version)}" target="_blank" rel="noopener"
                 aria-label="${version} release notes on GitHub (opens in a new tab)">${version}<i class="ri-external-link-line" aria-hidden="true"></i></a></h3>
          ${installed}
          ${date ? `<time datetime="${Utils.escapeHtml(release.date)}">${Utils.escapeHtml(date)}</time>` : ''}
        </div>
        ${this.toHtml(release.lines)}
      </section>`;
  },

  /** The few Markdown blocks the changelog uses: paragraphs, ### headings and "- " lists with indented continuations */
  toHtml(lines) {
    const html = [];
    let paragraph = null;
    let list = null;
    const flush = () => {
      if (paragraph) html.push(`<p>${this.inline(paragraph.join(' '))}</p>`);
      if (list) html.push(`<ul>${list.map(item => `<li>${this.inline(item)}</li>`).join('')}</ul>`);
      paragraph = list = null;
    };
    for (const line of lines) {
      if (!line.trim()) {
        flush();
      } else if (line.startsWith('### ')) {
        flush();
        html.push(`<h4>${this.inline(line.slice(4))}</h4>`);
      } else if (line.startsWith('- ')) {
        if (paragraph) flush();
        (list ||= []).push(line.slice(2).trim());
      } else if (list && /^\s/.test(line)) {
        list[list.length - 1] += ` ${line.trim()}`;
      } else {
        if (list) flush();
        (paragraph ||= []).push(line.trim());
      }
    }
    flush();
    return html.join('');
  },

  /** Inline Markdown on escaped text: `code` (also ``a ` b``), **bold** and [links](https://…) */
  inline(text) {
    const codes = [];
    return Utils.escapeHtml(text)
      .replace(/``\s?(.+?)\s?``|`([^`]+)`/g, (_, double, single) => {
        codes.push(double ?? single);
        return `\u0000${codes.length - 1}\u0000`;
      })
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
  },
};
