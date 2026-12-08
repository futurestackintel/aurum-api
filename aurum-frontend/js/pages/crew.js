
/* ============================================
   AURUM — Standalone Crew Destination
   Discovery, creation and recruitment.
============================================ */

window.CrewPage = {
  container: null,
  initialized: false,
  crews: [],
  activeApplicationCrew: null,

  escape(value) {
    const el = document.createElement('div');
    el.textContent = value == null ? '' : String(value);
    return el.innerHTML;
  },

  init(containerId) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;

    if (!this.initialized) {
      this.render();
      this.bindEvents();
      this.initialized = true;
    }

    this.loadCrews();
  },

  render() {
    this.container.innerHTML = `
      <div class="crew-page-wrap">
        <header class="crew-page-header">
          <div>
            <p class="section-eyebrow">AURUM NETWORK</p>
            <h1 class="crew-page-title">Crews</h1>
            <p class="crew-page-subtitle">
              Find your people. Build together. Make your work count.
            </p>
          </div>
          <button class="btn btn-primary" id="crew-page-create">
            + Create Crew
          </button>
        </header>

        <section class="crew-discovery-tools">
          <input
            id="crew-page-search"
            class="input"
            type="search"
            maxlength="80"
            placeholder="Search crews by name or description..."
            aria-label="Search crews"
          />
          <button class="btn btn-outline" id="crew-page-refresh">
            Refresh
          </button>
        </section>

        <div class="crew-page-count" id="crew-page-count"></div>
        <section class="crew-discovery-grid" id="crew-page-list">
          <div class="empty-state">Loading crews...</div>
        </section>
      </div>

      <div class="modal-overlay" id="crew-page-create-modal" style="display:none;">
        <div class="modal crew-page-modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Create a Crew</h3>
          <p class="crew-modal-description">
            Give your team a clear identity and choose how new members can join.
          </p>

          <div class="input-group">
            <label class="input-label" for="crew-page-name">Crew name</label>
            <input class="input" id="crew-page-name" maxlength="50"
              placeholder="Your crew's name" />
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-page-description">Description</label>
            <textarea class="input" id="crew-page-description" rows="3"
              maxlength="1000"
              placeholder="What does your crew do? What expertise or services do you bring together?"></textarea>
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-page-mode">Recruitment method</label>
            <select class="input" id="crew-page-mode">
              <option value="request">Request to join</option>
              <option value="open">Open membership</option>
              <option value="application">Application with evidence</option>
            </select>
            <small class="crew-field-hint">
              You can change recruitment settings later.
            </small>
          </div>

          <div id="crew-page-create-evidence" class="crew-evidence-settings" style="display:none;">
            <p class="input-label">Required application evidence</p>
            <label><input type="checkbox" id="crew-create-portfolio"> Portfolio link</label>
            <label><input type="checkbox" id="crew-create-work"> Work sample link</label>
            <label><input type="checkbox" id="crew-create-certificate"> Certificate link</label>
            <label><input type="checkbox" id="crew-create-video"> Video introduction link</label>
          </div>

          <div class="crew-modal-actions">
            <button class="btn btn-ghost btn-full" id="crew-page-create-cancel">Cancel</button>
            <button class="btn btn-primary btn-full" id="crew-page-create-submit">Create Crew</button>
          </div>
        </div>
      </div>

      <div class="modal-overlay" id="crew-page-application-modal" style="display:none;">
        <div class="modal crew-page-modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Crew Application</h3>
          <p class="crew-modal-description" id="crew-application-heading"></p>

          <div class="input-group">
            <label class="input-label" for="crew-application-intro">Introduction</label>
            <textarea class="input" id="crew-application-intro" rows="4"
              maxlength="1000"
              placeholder="Tell the crew about yourself and what you can contribute."></textarea>
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-application-portfolio">Portfolio URL</label>
            <input class="input" id="crew-application-portfolio" type="url"
              placeholder="https://..." />
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-application-work">Work sample URL</label>
            <input class="input" id="crew-application-work" type="url"
              placeholder="https://..." />
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-application-certificate">Certificate URL</label>
            <input class="input" id="crew-application-certificate" type="url"
              placeholder="https://..." />
          </div>

          <div class="input-group">
            <label class="input-label" for="crew-application-video">Video introduction URL</label>
            <input class="input" id="crew-application-video" type="url"
              placeholder="https://..." />
          </div>

          <div class="crew-modal-actions">
            <button class="btn btn-ghost btn-full" id="crew-application-cancel">Cancel</button>
            <button class="btn btn-primary btn-full" id="crew-application-submit">
              Submit Application
            </button>
          </div>
        </div>
      </div>
    `;

    const style = document.createElement('style');
    style.id = 'crew-page-styles';
    style.textContent = `
      .crew-page-wrap{max-width:1100px;margin:0 auto;padding:8px 0 40px}
      .crew-page-header{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:24px}
      .crew-page-title{font-size:clamp(26px,4vw,36px);font-weight:800;margin:4px 0}
      .crew-page-subtitle{color:var(--color-text-muted);font-size:var(--text-sm);line-height:1.6}
      .crew-discovery-tools{display:flex;gap:10px;margin-bottom:18px}
      .crew-discovery-tools input{flex:1;min-width:0}
      .crew-page-count{font-size:var(--text-xs);color:var(--color-text-muted);margin-bottom:12px}
      .crew-discovery-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:14px}
      .crew-discovery-card{border:1px solid var(--color-border);border-radius:14px;padding:18px;background:var(--color-surface,transparent);display:flex;flex-direction:column;gap:12px;min-width:0}
      .crew-discovery-card h3{font-size:17px;margin:0;overflow-wrap:anywhere}
      .crew-discovery-card p{font-size:var(--text-sm);color:var(--color-text-muted);line-height:1.6;margin:0;overflow-wrap:anywhere}
      .crew-card-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
      .crew-card-meta{display:flex;gap:8px;flex-wrap:wrap}
      .crew-card-actions{display:flex;gap:8px;margin-top:auto}
      .crew-card-actions button{flex:1}
      .crew-recruitment-label{font-size:11px;border:1px solid var(--color-border);border-radius:20px;padding:4px 9px;color:var(--color-text-muted);white-space:nowrap}
      .crew-page-modal{max-height:88vh;overflow-y:auto}
      .crew-modal-description,.crew-field-hint{font-size:var(--text-sm);color:var(--color-text-muted);line-height:1.6}
      .crew-evidence-settings{display:grid;gap:10px;padding:12px;border:1px solid var(--color-border);border-radius:10px}
      .crew-evidence-settings label{display:flex;gap:9px;align-items:center;font-size:var(--text-sm)}
      .crew-modal-actions{display:flex;gap:10px;margin-top:18px}
      @media(max-width:520px){.crew-page-header{flex-direction:column}.crew-page-header button{width:100%}.crew-discovery-tools{flex-direction:column}.crew-modal-actions{flex-direction:column}}
    `;
    document.getElementById('crew-page-styles')?.remove();
    document.head.appendChild(style);
  },

  bindEvents() {
    document.getElementById('crew-page-create')
      ?.addEventListener('click', () => this.openCreateModal());

    document.getElementById('crew-page-create-cancel')
      ?.addEventListener('click', () => this.closeModal('crew-page-create-modal'));

    document.getElementById('crew-page-create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-create-modal') {
          this.closeModal('crew-page-create-modal');
        }
      });

    document.getElementById('crew-page-mode')
      ?.addEventListener('change', e => {
        document.getElementById('crew-page-create-evidence').style.display =
          e.target.value === 'application' ? 'grid' : 'none';
      });

    document.getElementById('crew-page-create-submit')
      ?.addEventListener('click', () => this.createCrew());

    document.getElementById('crew-page-refresh')
      ?.addEventListener('click', () => this.loadCrews());

    document.getElementById('crew-page-search')
      ?.addEventListener('input', () => this.renderCrews());

    document.getElementById('crew-application-cancel')
      ?.addEventListener('click', () => this.closeModal('crew-page-application-modal'));

    document.getElementById('crew-application-submit')
      ?.addEventListener('click', () => this.submitApplication());

    document.getElementById('crew-page-application-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-application-modal') {
          this.closeModal('crew-page-application-modal');
        }
      });
  },

  closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.style.display = 'none';
  },

  openCreateModal() {
    document.getElementById('crew-page-name').value = '';
    document.getElementById('crew-page-description').value = '';
    document.getElementById('crew-page-mode').value = 'request';
    document.getElementById('crew-page-create-evidence').style.display = 'none';
    ['portfolio', 'work', 'certificate', 'video'].forEach(key => {
      const el = document.getElementById(`crew-create-${key}`);
      if (el) el.checked = false;
    });
    document.getElementById('crew-page-create-modal').style.display = 'flex';
  },

  async loadCrews() {
    const list = document.getElementById('crew-page-list');
    if (!list) return;

    list.innerHTML = '<div class="empty-state">Loading crews...</div>';

    try {
      const result = await AURUM.CrewAPI.getCrews(50, 0);
      this.crews = Array.isArray(result) ? result : (result.crews || []);
      this.renderCrews();
    } catch (error) {
      list.innerHTML = `
        <div class="empty-state">
          <h4>Could not load crews</h4>
          <p>${this.escape(error.message || 'Please try again.')}</p>
          <button class="btn btn-outline btn-sm" id="crew-page-retry">Try Again</button>
        </div>`;
      document.getElementById('crew-page-retry')
        ?.addEventListener('click', () => this.loadCrews());
    }
  },

  renderCrews() {
    const list = document.getElementById('crew-page-list');
    if (!list) return;

    const query = (document.getElementById('crew-page-search')?.value || '')
      .trim().toLowerCase();

    const filtered = this.crews.filter(crew =>
      `${crew.name || ''} ${crew.description || ''}`.toLowerCase().includes(query)
    );

    const count = document.getElementById('crew-page-count');
    if (count) count.textContent = `${filtered.length} ${filtered.length === 1 ? 'crew' : 'crews'}`;

    if (!filtered.length) {
      list.innerHTML = `
        <div class="empty-state">
          <h4>${query ? 'No matching crews' : 'No crews yet'}</h4>
          <p>${query ? 'Try another search.' : 'Create the first crew and start building together.'}</p>
        </div>`;
      return;
    }

    list.innerHTML = filtered.map(crew => {
      const mode = crew.recruitment_mode || 'request';
      const modeLabel = {
        open: 'Open membership',
        request: 'Request to join',
        application: 'Application required'
      }[mode] || 'Request to join';

      let action = '';
      if (crew.user_member) {
  action = `<button class="btn btn-outline btn-sm" data-crew-open="${this.escape(crew.id)}">View Crew</button>`;
} else if (crew.is_locked) {
        action = '<button class="btn btn-outline btn-sm" disabled>Not accepting members</button>';
      } else if (mode === 'open') {
        action = `<button class="btn btn-primary btn-sm" data-crew-join="${this.escape(crew.id)}">Join Crew</button>`;
      } else if (mode === 'application') {
        action = `<button class="btn btn-primary btn-sm" data-crew-apply="${this.escape(crew.id)}">Apply to Join</button>`;
      } else {
        action = `<button class="btn btn-primary btn-sm" data-crew-request="${this.escape(crew.id)}">Request to Join</button>`;
      }

      return `
        <article class="crew-discovery-card">
          <div class="crew-card-top">
            <h3>${this.escape(crew.name)}</h3>
            <span class="crew-recruitment-label">${modeLabel}</span>
          </div>
          <p>${this.escape(crew.description || 'This crew has not added a description yet.')}</p>
          <div class="crew-card-meta">
            <span class="badge badge-muted">${Number(crew.member_count) || 0} members</span>
          </div>
          <div class="crew-card-actions">${action}</div>
        </article>
      `;
    }).join('');

    list.querySelectorAll('[data-crew-join]').forEach(button => {
      button.addEventListener('click', () => this.joinCrew(button.dataset.crewJoin, button));
    });

	  list.querySelectorAll('[data-crew-open]').forEach(button => {
  button.addEventListener('click', () => {
    this.openCrewDetail(button.dataset.crewOpen);
  });
});		  

    list.querySelectorAll('[data-crew-request]').forEach(button => {
      button.addEventListener('click', () => this.requestToJoin(button.dataset.crewRequest, button));
    });

    list.querySelectorAll('[data-crew-apply]').forEach(button => {
      button.addEventListener('click', () => this.openApplication(button.dataset.crewApply));
    });
  },

	
  async openCrewDetail(crewId) {
    if (!crewId) return;

    try {
      const result = await AURUM.CrewAPI.getCrew(crewId);
      const crew = result.crew || result;

      if (!crew || !Array.isArray(crew.members)) {
        throw new Error('Crew details could not be loaded.');
      }

      document.getElementById('crew-detail-modal')?.remove();

      const modal = document.createElement('div');
      modal.id = 'crew-detail-modal';
      modal.className = 'modal-overlay';
      modal.style.display = 'flex';

      const membersHTML = crew.members.length
        ? crew.members.map(member => `
            <div class="crew-detail-member">
              <strong>${this.escape(member.username || 'AURUM member')}</strong>
              <span>${this.escape(member.role || 'Member')}</span>
            </div>
          `).join('')
        : '<p>No members found.</p>';

      modal.innerHTML = `
        <div class="modal crew-page-modal">
          <div class="modal-handle"></div>

          <button type="button"
            class="btn btn-ghost btn-sm"
            id="crew-detail-close">
            Close
          </button>

          <h2 class="modal-title">${this.escape(crew.name)}</h2>

          <p class="crew-modal-description">
            ${this.escape(crew.description || 'No crew description yet.')}
          </p>

          <h3>Members (${crew.members.length})</h3>

          <div class="crew-detail-members">
            ${membersHTML}
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      modal.querySelector('#crew-detail-close')
        ?.addEventListener('click', () => modal.remove());

      modal.addEventListener('click', event => {
        if (event.target === modal) modal.remove();
      });

    } catch (error) {
      AURUM.showToast(
        error.message || 'Could not open this crew.',
        'error'
      );
    }
  },


  async joinCrew(crewId, button) {
    button.disabled = true;
    button.textContent = 'Joining...';

    try {
      await AURUM.CrewAPI.joinCrew(crewId);
      AURUM.showToast('You joined the crew.', 'gold');
      await this.loadCrews();
    } catch (error) {
      AURUM.showToast(error.message || 'Could not join this crew.', 'error');
      button.disabled = false;
      button.textContent = 'Join Crew';
    }
  },

  async requestToJoin(crewId, button) {
    button.disabled = true;
    button.textContent = 'Sending...';

    try {
      await AURUM.CrewAPI.requestToJoin(crewId, {});
      AURUM.showToast('Your join request has been sent.', 'gold');
      button.textContent = 'Request Sent';
    } catch (error) {
      AURUM.showToast(error.message || 'Could not send your request.', 'error');
      button.disabled = false;
      button.textContent = 'Request to Join';
    }
  },

  openApplication(crewId) {
    const crew = this.crews.find(item => String(item.id) === String(crewId));
    if (!crew) return;

    this.activeApplicationCrew = crew;
    document.getElementById('crew-application-heading').textContent =
      `Apply to join ${crew.name}`;

    [
      'crew-application-intro',
      'crew-application-portfolio',
      'crew-application-work',
      'crew-application-certificate',
      'crew-application-video'
    ].forEach(id => {
      document.getElementById(id).value = '';
    });

    document.getElementById('crew-page-application-modal').style.display = 'flex';
  },

  async submitApplication() {
    const crew = this.activeApplicationCrew;
    if (!crew) return;

    const button = document.getElementById('crew-application-submit');
    const application = {
      introduction: document.getElementById('crew-application-intro').value.trim(),
      portfolio_url: document.getElementById('crew-application-portfolio').value.trim(),
      work_sample_url: document.getElementById('crew-application-work').value.trim(),
      certificate_url: document.getElementById('crew-application-certificate').value.trim(),
      video_url: document.getElementById('crew-application-video').value.trim()
    };

    button.disabled = true;
    button.textContent = 'Submitting...';

    try {
      await AURUM.CrewAPI.requestToJoin(crew.id, application);
      this.closeModal('crew-page-application-modal');
      AURUM.showToast('Your application has been submitted.', 'gold');
    } catch (error) {
      AURUM.showToast(error.message || 'Could not submit your application.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Submit Application';
    }
  },

  async createCrew() {
    const name = document.getElementById('crew-page-name').value.trim();
    const description = document.getElementById('crew-page-description').value.trim();
    const mode = document.getElementById('crew-page-mode').value;
    const button = document.getElementById('crew-page-create-submit');

    if (!name) {
      AURUM.showToast('Enter a crew name.', 'error');
      return;
    }

    const config = {
      require_portfolio: document.getElementById('crew-create-portfolio').checked,
      require_work_sample: document.getElementById('crew-create-work').checked,
      require_certificate: document.getElementById('crew-create-certificate').checked,
      require_video_intro: document.getElementById('crew-create-video').checked
    };

    button.disabled = true;
    button.textContent = 'Creating...';

    try {
      const result = await AURUM.CrewAPI.createCrew({ name, description });
      const crewId = result.crew?.id || result.id;

      if (!crewId) {
        throw new Error('Crew was created, but its ID was not returned. Refresh the page before retrying.');
      }

      await AURUM.CrewAPI.updateRecruitment(crewId, mode, config);

      this.closeModal('crew-page-create-modal');
      AURUM.showToast('Crew created successfully.', 'gold');
      await this.loadCrews();
    } catch (error) {
      AURUM.showToast(error.message || 'Could not create crew.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Create Crew';
    }
  }
};
