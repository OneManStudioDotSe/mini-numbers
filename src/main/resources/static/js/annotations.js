/**
 * Notes on the views chart (annotations): a release, a campaign, an outage, on the day it happened.
 * Everyone who can see the project reads them, on the chart and in the list under it; admins add and delete them.
 */
const AnnotationsManager = {
  notes: [],
  projectId: null, // the project whose notes `notes` holds

  /** The project's notes, oldest first; none when they cannot be loaded */
  async load(projectId) {
    let notes = [];
    try {
      notes = await Utils.api.fetch(`/admin/projects/${projectId}/annotations`, { useCache: false, retries: 0 });
    } catch (e) {
      console.error('Failed to load notes:', e);
    }
    this.notes = notes;
    this.projectId = projectId;
    return notes;
  },

  /** The notes to draw for a project: none while another project's are loaded */
  notesFor(projectId) {
    return this.projectId === projectId ? this.notes : [];
  },

  /** A local date as the API writes it: 2026-12-20 */
  dayKey(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  },

  formatDay(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  },

  /**
   * List the notes of the days the chart covers under it: from the day, or the week, `from` falls in until today.
   * A viewer gets no delete buttons (data-admin-only).
   */
  renderList(projectId, from, granularity) {
    const list = document.getElementById('chart-notes');
    if (!list) return;
    const first = this.dayKey(ChartManager.bucketOf(from, granularity));
    const today = this.dayKey(new Date());
    const shown = this.notesFor(projectId).filter((note) => note.date >= first && note.date <= today);
    list.hidden = !shown.length;
    list.innerHTML = shown.map((note) => `
      <li class="chart-note">
        <i class="ri-sticky-note-line" aria-hidden="true"></i>
        <time datetime="${note.date}">${this.formatDay(note.date)}</time>
        <span>${Utils.escapeHtml(note.text)}</span>
        <button type="button" class="chart-note__delete" data-admin-only data-note-id="${Utils.escapeHtml(note.id)}"
          aria-label="Delete the note: ${Utils.escapeHtml(note.text)}"><i class="ri-close-line" aria-hidden="true"></i></button>
      </li>`).join('');
  },

  /** Wire the Add note button, its form and the delete buttons, once */
  init() {
    const button = document.getElementById('add-note-btn');
    const form = document.getElementById('note-form');
    const text = document.getElementById('note-text');
    const date = document.getElementById('note-date');
    if (!button || !form) return;

    const close = () => {
      form.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    };
    button.addEventListener('click', () => {
      if (!form.hidden) return close();
      form.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      date.value = this.dayKey(new Date());
      text.focus();
    });
    document.getElementById('note-cancel')?.addEventListener('click', close);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const projectId = Dashboard.state.currentProjectId;
      if (!projectId || !date.value || !text.value.trim()) return;
      const response = await fetch(`/admin/projects/${projectId}/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: date.value, text: text.value.trim() }),
      });
      if (!response.ok) {
        Utils.toast.error((await response.json().catch(() => ({}))).error || 'Could not save the note');
        return;
      }
      text.value = '';
      close();
      await this.reload(projectId);
    });

    document.getElementById('chart-notes')?.addEventListener('click', async (e) => {
      const remove = e.target.closest('[data-note-id]');
      const projectId = Dashboard.state.currentProjectId;
      if (!remove || !projectId) return;
      const response = await fetch(`/admin/projects/${projectId}/annotations/${remove.dataset.noteId}`, { method: 'DELETE' });
      if (!response.ok) {
        Utils.toast.error('Could not delete the note');
        return;
      }
      await this.reload(projectId);
    });
  },

  /** Load the notes again and redraw the chart with them, unless another project was opened meanwhile */
  async reload(projectId) {
    await this.load(projectId);
    if (Dashboard.state.currentProjectId === projectId) Dashboard.renderTimeSeries();
  },
};
