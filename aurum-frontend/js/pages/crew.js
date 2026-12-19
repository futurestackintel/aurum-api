
/* ============================================
   AURUM — Standalone Crew Destination
   Discovery, creation and recruitment.
============================================ */

window.CrewPage = {
  container: null,
  initialized: false,
  crews: [],
  pendingInvites: [],
  activeApplicationCrew: null,
  activeDirectoryTab: 'all',
  activePublicCrewProfile: null,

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
      this.ensureProfessionalStyles();
      this.bindEvents();
      this.initialized = true;
    }

    this.loadCrews();
  },

	  ensureProfessionalStyles() {
    if (document.getElementById('crew-professional-styles')) return;

    const style = document.createElement('style');
    style.id = 'crew-professional-styles';

    style.textContent = `
      .crew-directory-tabs {
        display:flex;
        gap:9px;
        flex-wrap:wrap;
        margin:0 0 18px;
      }

      .crew-directory-tab {
        padding:9px 15px;
        border:1px solid var(--color-border);
        border-radius:30px;
        background:var(--color-surface);
        color:var(--color-text-muted);
        font-size:12px;
        font-weight:700;
        cursor:pointer;
      }

      .crew-directory-tab.active {
        border-color:var(--color-gold);
        background:rgba(212,175,55,.12);
        color:var(--color-gold);
      }

      .crew-professional-card {
        position:relative;
        overflow:hidden;
        border:1px solid var(--color-border);
        border-radius:18px;
        background:var(--color-surface);
        transition:transform .2s ease,border-color .2s ease;
      }

      .crew-professional-card:hover {
        transform:translateY(-3px);
        border-color:rgba(212,175,55,.5);
      }

      .crew-professional-card-cover {
        height:105px;
        background:
          radial-gradient(circle at 80% 20%,rgba(212,175,55,.25),transparent 35%),
          linear-gradient(135deg,rgba(212,175,55,.16),var(--color-bg));
        background-position:center;
        background-size:cover;
      }

      .crew-professional-card-body {
        padding:0 17px 17px;
      }

      .crew-professional-card-logo {
        width:54px;
        height:54px;
        margin-top:-27px;
        display:grid;
        place-items:center;
        overflow:hidden;
        border:3px solid var(--color-surface);
        border-radius:15px;
        background:var(--color-bg);
        color:var(--color-gold);
        font-size:21px;
        font-weight:800;
      }

      .crew-professional-card-logo img {
        width:100%;
        height:100%;
        object-fit:cover;
      }

      .crew-professional-card h3 {
        margin:12px 0 5px;
        font-size:17px;
      }

      .crew-professional-card p {
        color:var(--color-text-muted);
        font-size:12px;
        line-height:1.6;
      }

      .crew-professional-profile {
        width:min(920px,96vw);
        max-height:92vh;
        overflow-y:auto;
        padding:0;
      }

      .crew-profile-banner {
        min-height:180px;
        display:flex;
        align-items:flex-end;
        padding:22px;
        background:
          radial-gradient(circle at 80% 20%,rgba(212,175,55,.28),transparent 35%),
          linear-gradient(135deg,#242019,#111);
        background-position:center;
        background-size:cover;
      }

      .crew-profile-identity {
        display:flex;
        align-items:flex-end;
        gap:15px;
        width:100%;
      }

      .crew-profile-logo {
        width:76px;
        height:76px;
        flex-shrink:0;
        display:grid;
        place-items:center;
        overflow:hidden;
        border:3px solid var(--color-bg);
        border-radius:19px;
        background:var(--color-surface);
        color:var(--color-gold);
        font-size:28px;
        font-weight:800;
      }

      .crew-profile-logo img {
        width:100%;
        height:100%;
        object-fit:cover;
      }

      .crew-profile-heading {
        min-width:0;
        color:#fff;
      }

      .crew-profile-heading h2 {
        margin:0 0 5px;
        font-size:clamp(21px,4vw,29px);
        overflow-wrap:anywhere;
      }

      .crew-profile-heading p {
        margin:0;
        color:rgba(255,255,255,.75);
        font-size:12px;
      }

      .crew-profile-content {
        padding:22px;
      }

      .crew-profile-actions {
  display: grid;
  grid-template-columns: repeat(
    auto-fit,
    minmax(min(100%, 145px), 1fr)
  );
  gap: 10px;
  width: 100%;
  margin-bottom: 20px;
  align-items: stretch;
}

.crew-profile-actions button {
  width: 100%;
  min-width: 0;
  min-height: 42px;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.35;
}

      .crew-profile-stats {
        display:grid;
        grid-template-columns:repeat(3,minmax(0,1fr));
        gap:10px;
        margin:20px 0;
      }

      .crew-profile-stat {
        padding:15px;
        border:1px solid var(--color-border);
        border-radius:13px;
        background:var(--color-bg);
      }

      .crew-profile-stat strong {
        display:block;
        font-size:21px;
        color:var(--color-gold);
      }

      .crew-profile-stat span {
        display:block;
        margin-top:4px;
        color:var(--color-text-muted);
        font-size:11px;
      }

      .crew-profile-section {
        margin-top:25px;
      }

      .crew-profile-section h3 {
        margin:0 0 13px;
        font-size:17px;
      }

      .crew-profile-tags {
        display:flex;
        flex-wrap:wrap;
        gap:8px;
      }

      .crew-profile-tag {
        padding:7px 11px;
        border:1px solid var(--color-border);
        border-radius:30px;
        color:var(--color-text-muted);
        font-size:11px;
      }

      .crew-portfolio-grid {
        display:grid;
        grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));
        gap:13px;
      }

      .crew-portfolio-card {
        overflow:hidden;
        border:1px solid var(--color-border);
        border-radius:15px;
        background:var(--color-bg);
      }

      .crew-portfolio-cover {
        height:145px;
        display:grid;
        place-items:center;
        overflow:hidden;
        background:linear-gradient(135deg,rgba(212,175,55,.15),var(--color-surface));
        color:var(--color-gold);
        font-size:30px;
      }

      .crew-portfolio-cover img {
        width:100%;
        height:100%;
        object-fit:cover;
      }

      .crew-portfolio-body {
        padding:14px;
      }

      .crew-portfolio-body h4 {
        margin:0 0 7px;
        font-size:15px;
      }

      .crew-portfolio-body p {
        margin:0;
        color:var(--color-text-muted);
        font-size:12px;
        line-height:1.6;
      }

      .crew-portfolio-card-actions {
        display:flex;
        gap:7px;
        margin-top:12px;
      }

      .crew-portfolio-card-actions button {
        flex:1;
      }

      .crew-profile-member {
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
        padding:11px 0;
        border-bottom:1px solid var(--color-border);
      }

      .crew-profile-member span {
        color:var(--color-text-muted);
        font-size:12px;
      }

      .crew-profile-editor {
        width:min(620px,94vw);
        max-height:90vh;
        overflow-y:auto;
      }

      .crew-profile-editor .input-group {
        margin-bottom:13px;
      }

      .crew-profile-editor textarea {
        resize:vertical;
      }

      .crew-profile-editor-actions {
        display:flex;
        gap:9px;
        margin-top:18px;
      }

      @media(max-width:520px) {
        .crew-profile-banner {
          min-height:155px;
          padding:15px;
        }

        .crew-profile-content {
          padding:16px;
        }

        .crew-profile-identity {
          align-items:flex-start;
          flex-direction:column;
        }

        .crew-profile-stats {
          gap:7px;
        }

        .crew-profile-stat {
          padding:11px;
        }

        .crew-profile-stat strong {
          font-size:17px;
        }

        .crew-profile-actions {
          justify-content:stretch;
        }

        .crew-profile-actions button {
          flex:1;
        }

        .crew-profile-editor-actions {
          flex-direction:column;
        }
      }
    `;

    document.head.appendChild(style);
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

		        <nav class="crew-directory-tabs" aria-label="Crew directory">
          <button class="crew-directory-tab active"
            data-crew-directory-tab="all">
            Discover Crews
          </button>

          <button class="crew-directory-tab"
            data-crew-directory-tab="mine">
            My Crews
          </button>
        </nav>
		
        <section class="crew-invitations-section" id="crew-invitations-section" style="display:none;">
          <h2>My Crew Invitations</h2>
          <div id="crew-invitations-list"></div>
        </section>

        <div class="crew-page-count" id="crew-page-count"></div>
        <section class="crew-discovery-grid" id="crew-page-list">
          <div class="empty-state">Loading crews...</div>
        </section>
      </div>

      <div class="modal-overlay" id="crew-page-create-modal" style="display:none;">
  <div class="modal crew-page-modal crew-creation-wizard">

    <div class="modal-handle"></div>

    <div class="crew-wizard-heading">
      <span class="crew-wizard-eyebrow">BUILD YOUR TEAM</span>
      <h2>Create your Crew</h2>
      <p>Give your professional team a clear identity.</p>
    </div>

    <div class="crew-wizard-progress">
      <div class="crew-wizard-progress-track">
        <span id="crew-wizard-progress-bar"></span>
      </div>

      <div class="crew-wizard-progress-label">
        <span id="crew-wizard-step-label">Step 1 of 5</span>
        <span id="crew-wizard-step-name">Identity</span>
      </div>
    </div>

    <!-- STEP 1: IDENTITY -->
    <section class="crew-wizard-step" data-crew-step="0">

      <h3>Give your Crew an identity</h3>
      <p class="crew-wizard-description">
        Start with the name and purpose of your professional team.
      </p>

      <div class="input-group">
        <label class="input-label" for="crew-page-name">Crew name *</label>
        <input class="input" id="crew-page-name"
          maxlength="50"
          placeholder="e.g. FutureStack Developers" />
      </div>

      <div class="input-group">
        <label class="input-label" for="crew-page-description">
          About your Crew *
        </label>

        <textarea class="input"
          id="crew-page-description"
          rows="4"
          maxlength="2000"
          placeholder="What does your team do? What problem does it solve?"></textarea>
      </div>

    </section>

    <!-- STEP 2: EXPERTISE -->
    <section class="crew-wizard-step" data-crew-step="1" hidden>

      <h3>What does your Crew do?</h3>
      <p class="crew-wizard-description">
        Help clients and professionals understand your team's capabilities.
      </p>

      <div class="input-group">
        <label class="input-label" for="crew-page-tagline">
          Professional tagline
        </label>

        <input class="input"
          id="crew-page-tagline"
          maxlength="160"
          placeholder="e.g. Building powerful digital experiences" />
      </div>

      <div class="input-group">
        <label class="input-label" for="crew-page-expertise">
          Areas of expertise
        </label>

        <textarea class="input"
          id="crew-page-expertise"
          rows="3"
          placeholder="Software development, UI/UX design, cybersecurity"></textarea>

        <small class="crew-field-hint">
          Separate each expertise with a comma.
        </small>
      </div>

      <div class="input-group">
        <label class="input-label" for="crew-page-services">
          Services offered
        </label>

        <textarea class="input"
          id="crew-page-services"
          rows="3"
          placeholder="Web development, mobile applications, consulting"></textarea>

        <small class="crew-field-hint">
          Separate each service with a comma.
        </small>
      </div>

    </section>

    <!-- STEP 3: APPEARANCE -->
    <section class="crew-wizard-step" data-crew-step="2" hidden>

      <h3>Make your Crew recognizable</h3>
      <p class="crew-wizard-description">
        Add your team's visual identity and professional links.
        These details are optional and can be updated later.
      </p>

            <div class="input-group">
        <label class="input-label" for="crew-page-logo">
          Crew logo
        </label>

        <input
          class="input"
          id="crew-page-logo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
        >

        <small class="crew-field-hint">
          Upload a JPEG, PNG or WebP logo. Maximum 8 MB.
        </small>
      </div>

      <div class="input-group">
        <label class="input-label" for="crew-page-banner">
          Crew cover image
        </label>

        <input
          class="input"
          id="crew-page-banner"
          type="file"
          accept="image/jpeg,image/png,image/webp"
        >

        <small class="crew-field-hint">
          Upload a JPEG, PNG or WebP cover. Maximum 8 MB.
        </small>
      </div>
      <div class="input-group">
        <label class="input-label" for="crew-page-website">
          Website or portfolio URL
        </label>
        <input class="input" id="crew-page-website"
          type="url" maxlength="1000"
          placeholder="https://..." />
      </div>

      <div class="input-group">
        <label class="input-label" for="crew-page-location">
          Location
        </label>
        <input class="input" id="crew-page-location"
          maxlength="120"
          placeholder="e.g. Lagos, Nigeria" />
      </div>

    </section>

    <!-- STEP 4: RECRUITMENT -->
    <section class="crew-wizard-step" data-crew-step="3" hidden>

      <h3>How should people join?</h3>
      <p class="crew-wizard-description">
        Choose how new members can become part of your Crew.
      </p>

      <div class="crew-recruitment-options">

        <label class="crew-recruitment-option">
          <input type="radio" name="crew-page-mode"
            value="request" checked />

          <span>
            <strong>Request to join</strong>
            <small>People request membership and your team reviews them.</small>
          </span>
        </label>

        <label class="crew-recruitment-option">
          <input type="radio" name="crew-page-mode"
            value="open" />

          <span>
            <strong>Open membership</strong>
            <small>People can join without waiting for approval.</small>
          </span>
        </label>

        <label class="crew-recruitment-option">
          <input type="radio" name="crew-page-mode"
            value="application" />

          <span>
            <strong>Application with evidence</strong>
            <small>Applicants provide selected professional evidence.</small>
          </span>
        </label>

      </div>

      <div id="crew-page-create-evidence"
        class="crew-evidence-settings" style="display:none;">

        <p class="input-label">Required application evidence</p>

        <label>
          <input type="checkbox" id="crew-create-portfolio">
          Portfolio link
        </label>

        <label>
          <input type="checkbox" id="crew-create-work">
          Work sample link
        </label>

        <label>
          <input type="checkbox" id="crew-create-certificate">
          Certificate link
        </label>

        <label>
          <input type="checkbox" id="crew-create-video">
          Video introduction link
        </label>

      </div>

    </section>

    <!-- STEP 5: REVIEW -->
    <section class="crew-wizard-step" data-crew-step="4" hidden>

      <h3>Review your Crew</h3>
      <p class="crew-wizard-description">
        Check your details before creating your professional team.
      </p>

      <div id="crew-page-review" class="crew-wizard-review"></div>

    </section>

    <div class="crew-wizard-actions">

      <button type="button"
        class="btn btn-ghost"
        id="crew-wizard-cancel">
        Cancel
      </button>

      <button type="button"
        class="btn btn-outline"
        id="crew-wizard-back"
        style="display:none;">
        Back
      </button>

      <button type="button"
        class="btn btn-primary"
        id="crew-wizard-next">
        Continue
      </button>

      <button type="button"
        class="btn btn-primary"
        id="crew-page-create-submit"
        style="display:none;">
        Create Crew
      </button>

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
      .crew-card-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: auto;
  width: 100%;
}

.crew-card-actions button {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 9px 8px;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.3;
}

@media (max-width: 420px) {
  .crew-card-actions {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .crew-professional-card {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .crew-professional-card-body {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  .crew-professional-card .crew-card-actions {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    gap: 10px;
  }

  .crew-professional-card .crew-card-actions button {
    display: block;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    min-height: 46px;
    box-sizing: border-box;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: center;
  }
}
      .crew-recruitment-label{font-size:11px;border:1px solid var(--color-border);border-radius:20px;padding:4px 9px;color:var(--color-text-muted);white-space:nowrap}
      .crew-page-modal{max-height:88vh;overflow-y:auto}
      .crew-modal-description,.crew-field-hint{font-size:var(--text-sm);color:var(--color-text-muted);line-height:1.6}
      .crew-evidence-settings{display:grid;gap:10px;padding:12px;border:1px solid var(--color-border);border-radius:10px}
      .crew-evidence-settings label{display:flex;gap:9px;align-items:center;font-size:var(--text-sm)}
      .crew-modal-actions{display:flex;gap:10px;margin-top:18px}
	  .crew-creation-wizard{
  width:min(620px,96vw);
  max-height:90vh;
  overflow-y:auto;
  padding:24px;
}

.crew-wizard-heading{
  margin-bottom:22px;
}

.crew-wizard-eyebrow{
  display:inline-block;
  color:var(--color-gold);
  font-size:10px;
  font-weight:800;
  letter-spacing:2px;
  margin-bottom:8px;
}

.crew-wizard-heading h2{
  margin:0;
  font-size:clamp(23px,4vw,30px);
  font-weight:800;
}

.crew-wizard-heading p{
  margin:7px 0 0;
  color:var(--color-text-muted);
  font-size:var(--text-sm);
  line-height:1.6;
}

.crew-wizard-progress{
  margin-bottom:25px;
}

.crew-wizard-progress-track{
  height:5px;
  overflow:hidden;
  border-radius:20px;
  background:var(--color-border);
}

.crew-wizard-progress-track span{
  display:block;
  height:100%;
  width:20%;
  border-radius:20px;
  background:var(--color-gold);
  transition:width .25s ease;
}

.crew-wizard-progress-label{
  display:flex;
  justify-content:space-between;
  gap:12px;
  margin-top:9px;
  color:var(--color-text-muted);
  font-size:11px;
}

.crew-wizard-progress-label span:last-child{
  color:var(--color-gold);
  font-weight:700;
}

.crew-wizard-step h3{
  margin:0 0 7px;
  font-size:19px;
}

.crew-wizard-description{
  margin:0 0 20px;
  color:var(--color-text-muted);
  font-size:var(--text-sm);
  line-height:1.6;
}

.crew-wizard-step[hidden]{
  display:none!important;
}

.crew-wizard-step .input-group{
  margin-bottom:17px;
}

.crew-wizard-step textarea{
  resize:vertical;
}

.crew-recruitment-options{
  display:grid;
  gap:11px;
  margin:18px 0;
}

.crew-recruitment-option{
  display:flex;
  align-items:flex-start;
  gap:12px;
  padding:15px;
  border:1px solid var(--color-border);
  border-radius:13px;
  cursor:pointer;
  transition:border-color .2s,background .2s;
}

.crew-recruitment-option:has(input:checked){
  border-color:var(--color-gold);
  background:rgba(212,175,55,.08);
}

.crew-recruitment-option input{
  margin-top:3px;
  accent-color:var(--color-gold);
}

.crew-recruitment-option strong,
.crew-recruitment-option small{
  display:block;
}

.crew-recruitment-option strong{
  font-size:13px;
  margin-bottom:5px;
}

.crew-recruitment-option small{
  color:var(--color-text-muted);
  font-size:11px;
  line-height:1.5;
}

.crew-wizard-review{
  display:grid;
  gap:12px;
}

.crew-wizard-review-card{
  padding:14px;
  border:1px solid var(--color-border);
  border-radius:12px;
  background:var(--color-surface,transparent);
}

.crew-wizard-review-card span{
  display:block;
  margin-bottom:5px;
  color:var(--color-gold);
  font-size:10px;
  font-weight:800;
  text-transform:uppercase;
  letter-spacing:1px;
}

.crew-wizard-review-card strong{
  display:block;
  font-size:14px;
  overflow-wrap:anywhere;
}

.crew-wizard-review-card p{
  margin:6px 0 0;
  color:var(--color-text-muted);
  font-size:12px;
  line-height:1.6;
  overflow-wrap:anywhere;
}

.crew-wizard-actions{
  display:flex;
  gap:9px;
  margin-top:24px;
  padding-top:17px;
  border-top:1px solid var(--color-border);
}

.crew-wizard-actions button{
  flex:1;
  min-width:0;
}

@media(max-width:520px){
  .crew-creation-wizard{
    padding:19px;
  }

  .crew-wizard-actions{
    flex-wrap:wrap;
  }

  .crew-wizard-actions button{
    min-height:43px;
  }
}
	        .crew-invitations-section{margin:0 0 24px;padding:16px;border:1px solid var(--color-border);border-radius:14px}
      .crew-invitations-section h2{font-size:18px;margin:0 0 12px}
      .crew-invite-card{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 0;border-top:1px solid var(--color-border)}
      .crew-invite-card:first-child{border-top:0}
      .crew-invite-card p{font-size:var(--text-sm);color:var(--color-text-muted);margin:4px 0 0}
      .crew-invite-actions{display:flex;gap:8px;flex-shrink:0}
      .crew-detail-section{margin-top:24px;padding-top:18px;border-top:1px solid var(--color-border)}
      .crew-detail-section h3{font-size:17px;margin:0 0 12px}
      .crew-detail-member{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--color-border)}
      .crew-detail-member span{color:var(--color-text-muted);font-size:var(--text-sm)}
      .crew-review-card{padding:14px 0;border-bottom:1px solid var(--color-border)}
      .crew-review-card p{font-size:var(--text-sm);line-height:1.6;overflow-wrap:anywhere}
      .crew-review-links{display:flex;gap:10px;flex-wrap:wrap;font-size:var(--text-sm)}
      .crew-review-actions{display:flex;gap:8px;margin-top:12px}
      .crew-review-actions button{flex:1}
      .crew-detail-form{display:grid;gap:12px}
      .crew-detail-form .input-group{margin:0}
      .crew-detail-form .crew-evidence-settings{margin-top:4px}
      .crew-detail-empty{font-size:var(--text-sm);color:var(--color-text-muted)}
      @media(max-width:520px){.crew-invite-card{align-items:flex-start;flex-direction:column}.crew-invite-actions{width:100%}.crew-invite-actions button{flex:1}}
      @media(max-width:520px){.crew-page-header{flex-direction:column}.crew-page-header button{width:100%}.crew-discovery-tools{flex-direction:column}.crew-modal-actions{flex-direction:column}}
	  .crew-chat-launch-card{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:16px;
  padding:18px;
  margin-top:22px;
  border:1px solid var(--color-border);
  border-radius:16px;
  background:linear-gradient(135deg,rgba(212,175,55,.10),var(--color-surface));
}
.crew-chat-launch-copy{
  display:flex;
  align-items:center;
  gap:13px;
  min-width:0;
}
.crew-chat-launch-icon{
  display:grid;
  place-items:center;
  width:42px;
  height:42px;
  flex-shrink:0;
  border-radius:13px;
  background:rgba(212,175,55,.15);
  color:var(--color-gold);
  font-size:22px;
}
.crew-chat-launch-copy strong{display:block;font-size:14px}
.crew-chat-launch-copy p{
  margin:4px 0 0;
  color:var(--color-text-muted);
  font-size:12px;
  line-height:1.5;
}
.crew-native-chat{
  width:min(680px,96vw);
  height:min(760px,90vh);
  display:flex;
  flex-direction:column;
  overflow:hidden;
  border:1px solid var(--color-border);
  border-radius:20px;
  background:var(--color-bg,var(--color-surface));
  box-shadow:0 24px 80px rgba(0,0,0,.35);
}
.crew-native-chat-header{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:12px;
  padding:18px;
  border-bottom:1px solid var(--color-border);
}
.crew-native-chat-header h2{font-size:19px;margin:4px 0}
.crew-native-chat-header p{
  color:var(--color-text-muted);
  font-size:12px;
  margin:0;
}
.crew-native-chat-online{
  display:flex;
  gap:12px;
  padding:10px 16px;
  overflow-x:auto;
  border-bottom:1px solid var(--color-border);
}
.crew-native-chat-online-person{
  display:flex;
  align-items:center;
  gap:6px;
  white-space:nowrap;
  font-size:11px;
}
.crew-native-chat-online-dot{
  width:8px;
  height:8px;
  border-radius:50%;
  background:#35c979;
}
.crew-native-chat-messages{
  flex:1;
  min-height:0;
  overflow-y:auto;
  display:flex;
  flex-direction:column;
  gap:12px;
  padding:18px;
}
.crew-native-message{
  max-width:85%;
  padding:11px 13px;
  border:1px solid var(--color-border);
  border-radius:14px 14px 14px 4px;
  background:var(--color-surface);
  overflow-wrap:anywhere;
}
.crew-native-message.mine{
  align-self:flex-end;
  border-color:rgba(212,175,55,.35);
  border-radius:14px 14px 4px 14px;
  background:rgba(212,175,55,.09);
}
.crew-native-message strong{
  display:block;
  margin-bottom:5px;
  font-size:11px;
  color:var(--color-gold);
}
.crew-native-message p{
  margin:0;
  font-size:13px;
  line-height:1.6;
  white-space:pre-wrap;
}
.crew-native-message time{
  display:block;
  margin-top:6px;
  color:var(--color-text-muted);
  font-size:10px;
}
.crew-native-quoted-message {
  margin: 8px 0;
  padding: 8px 10px;
  border-left: 3px solid var(--color-gold);
  border-radius: 7px;
  background: rgba(212,175,55,.08);
}

.crew-native-quoted-message span,
.crew-native-reply-preview strong {
  display: block;
  color: var(--color-gold);
  font-size: 11px;
  font-weight: 700;
}

.crew-native-quoted-message p,
.crew-native-reply-preview p {
  margin: 3px 0 0;
  color: var(--color-text-muted);
  font-size: 11px;
}

.crew-native-message-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 9px;
  padding-top: 7px;
  border-top: 1px solid var(--color-border);
}

.crew-native-message-actions > button {
  border: 0;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 10px;
  cursor: pointer;
}

.crew-native-message-actions > button:hover {
  color: var(--color-gold);
}

.crew-native-emoji-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  margin-left: auto;
}

.crew-native-emoji-picker button {
  border: 0;
  border-radius: 6px;
  padding: 3px 5px;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
}

.crew-native-emoji-picker button:hover {
  background: rgba(212,175,55,.13);
}

.crew-native-reactions {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 8px;
}

.crew-native-reaction {
  border: 1px solid var(--color-border);
  border-radius: 20px;
  padding: 4px 8px;
  background: var(--color-bg);
  color: var(--color-text);
  font-size: 11px;
  cursor: pointer;
}

.crew-native-reaction.selected {
  border-color: var(--color-gold);
  background: rgba(212,175,55,.16);
}

.crew-native-reply-preview {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-left: 3px solid var(--color-gold);
  background: rgba(212,175,55,.08);
}

.crew-native-reply-preview button {
  border: 0;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.crew-native-pinned-list {
  padding: 10px 14px;
  border-bottom: 1px solid var(--color-border);
  background: rgba(212,175,55,.045);
}

.crew-native-pinned-heading {
  display: flex;
  justify-content: space-between;
  margin-bottom: 7px;
  color: var(--color-gold);
  font-size: 11px;
}

.crew-native-pinned-heading span {
  color: var(--color-text-muted);
}

.crew-native-pinned-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.crew-native-pinned-item:hover {
  background: rgba(212,175,55,.10);
}

.crew-native-pinned-item strong {
  color: var(--color-gold);
  font-size: 10px;
}

.crew-native-pinned-item span {
  color: var(--color-text-muted);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.crew-native-message-highlight {
  outline: 2px solid var(--color-gold);
  box-shadow: 0 0 20px rgba(212,175,55,.22);
  transition: box-shadow .2s ease;
}

@media(max-width:520px) {
  .crew-native-message-actions {
    gap: 5px;
  }

  .crew-native-emoji-picker {
    margin-left: 0;
  }

  .crew-native-emoji-picker button {
    padding: 5px;
  }
}
.crew-native-chat-empty{
  margin:auto;
  text-align:center;
  color:var(--color-text-muted);
  font-size:13px;
}
.crew-native-chat-form{
  display:flex;
  gap:9px;
  padding:13px;
  border-top:1px solid var(--color-border);
}
.crew-native-chat-form input{
  flex:1;
  min-width:0;
  border:1px solid var(--color-border);
  border-radius:12px;
  padding:12px;
  background:var(--color-surface);
  color:var(--color-text);
}
.crew-native-chat-form button{flex-shrink:0}
.crew-native-chat-reply{
  padding:9px 14px;
  border-left:3px solid var(--color-gold);
  background:rgba(212,175,55,.08);
  font-size:12px;
}
.crew-native-chat-reply button{
  float:right;
  border:0;
  background:transparent;
  color:var(--color-text-muted);
}
@media(max-width:520px){
  .crew-chat-launch-card{align-items:flex-start;flex-direction:column}
  .crew-chat-launch-card button{width:100%}
  .crew-native-chat{width:100%;height:92vh;border-radius:16px}
  .crew-native-message{max-width:94%}
}
.crew-native-chat-online {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 10px 16px;
  border-bottom: 1px solid var(--color-border);
}

.crew-native-online-member {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.crew-native-online-avatar {
  width: 25px;
  height: 25px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  font-weight: 700;
}

.crew-native-online-avatar i {
  position: absolute;
  right: -2px;
  bottom: -1px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #25c77a;
  border: 2px solid var(--color-bg);
}

.crew-native-typing-indicator {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  color: var(--color-text-muted);
  font-size: 12px;
}

.crew-native-typing-dots {
  display: inline-flex;
  gap: 3px;
}

.crew-native-typing-dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--color-gold);
  animation: crewNativeTyping 1s infinite ease-in-out;
}

.crew-native-typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.crew-native-typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes crewNativeTyping {
  0%, 60%, 100% {
    opacity: 0.35;
    transform: translateY(0);
  }

  30% {
    opacity: 1;
    transform: translateY(-4px);
  }
}
/* =========================================
   CREW CHAT — VISUAL POLISH
========================================= */

.crew-native-chat-messages {
  scroll-behavior: smooth;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--color-border) transparent;
}

.crew-native-message {
  position: relative;
  max-width: min(82%, 520px);
  padding: 12px 14px;
  margin-bottom: 2px;
  transition:
    border-color .18s ease,
    background .18s ease,
    box-shadow .18s ease;
}

.crew-native-message:hover {
  border-color: rgba(212,175,55,.28);
}

.crew-native-message.grouped {
  margin-top: -8px;
  padding-top: 9px;
  border-top-color: transparent;
}

.crew-native-message:not(.grouped) {
  margin-top: 5px;
}

.crew-native-message.mine.grouped {
  border-top-color: transparent;
}

.crew-native-message-sender {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 7px;
}

.crew-native-message-sender strong {
  margin: 0;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .2px;
}

.crew-native-message.mine .crew-native-message-sender strong {
  color: var(--color-gold);
}

.crew-native-message p.deleted {
  color: var(--color-text-muted);
  font-style: italic;
}

.crew-native-message time {
  text-align: right;
  font-size: 10px;
  opacity: .8;
}

.crew-native-date-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin: 12px 0 8px;
}

.crew-native-date-divider::before,
.crew-native-date-divider::after {
  content: "";
  height: 1px;
  flex: 1;
  background: var(--color-border);
}

.crew-native-date-divider span {
  padding: 5px 11px;
  border: 1px solid var(--color-border);
  border-radius: 20px;
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: 10px;
  font-weight: 700;
}

.crew-native-message-actions {
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  padding-top: 8px;
}

.crew-native-message-actions > button {
  min-height: 30px;
  padding: 5px 9px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-bg);
  font-size: 10px;
  font-weight: 700;
  transition: .18s ease;
}

.crew-native-message-actions > button:hover {
  border-color: var(--color-gold);
  background: rgba(212,175,55,.10);
}

.crew-native-emoji-picker {
  gap: 4px;
}

.crew-native-emoji-picker button {
  min-width: 29px;
  min-height: 29px;
  border-radius: 8px;
}

.crew-native-reaction {
  min-height: 29px;
  padding: 5px 10px;
  transition: .18s ease;
}

.crew-native-reaction:hover {
  border-color: var(--color-gold);
  transform: translateY(-1px);
}

#crew-native-chat-presence {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 9px;
  border: 1px solid var(--color-border);
  border-radius: 20px;
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: 10px;
  font-weight: 700;
}

.crew-native-chat-form {
  align-items: center;
  gap: 10px;
  padding: 14px;
  background: var(--color-surface);
}

.crew-native-chat-form input {
  min-height: 44px;
  border-radius: 13px;
  transition: border-color .18s ease, box-shadow .18s ease;
}

.crew-native-chat-form input:focus {
  outline: none;
  border-color: var(--color-gold);
  box-shadow: 0 0 0 3px rgba(212,175,55,.10);
}

.crew-native-chat-form button {
  min-height: 44px;
  min-width: 88px;
  border-radius: 12px;
}

@media(max-width:520px) {
  .crew-native-message {
    max-width: 92%;
    padding: 11px 12px;
  }

  .crew-native-message-actions {
    gap: 5px;
  }

  .crew-native-message-actions > button {
    min-height: 34px;
    padding: 6px 10px;
  }

  .crew-native-emoji-picker button {
    min-width: 32px;
    min-height: 32px;
  }

  .crew-native-chat-form {
    padding: 10px;
  }

  .crew-native-chat-form button {
    min-width: 72px;
  }
}
    `;
	  
    document.getElementById('crew-page-styles')?.remove();
    document.head.appendChild(style);
  },

  bindEvents() {
    document.getElementById('crew-page-create')
      ?.addEventListener('click', () => this.openCreateModal());

        document.getElementById('crew-wizard-cancel')
      ?.addEventListener('click', () =>
        this.closeModal('crew-page-create-modal')
      );

    document.getElementById('crew-page-create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-create-modal') {
          this.closeModal('crew-page-create-modal');
        }
      });

    document.querySelectorAll('input[name="crew-page-mode"]')
      .forEach(input => {
        input.addEventListener('change', () => {
          const mode = document.querySelector(
            'input[name="crew-page-mode"]:checked'
          )?.value;

          document.getElementById('crew-page-create-evidence').style.display =
            mode === 'application' ? 'grid' : 'none';
        });
      });

    document.getElementById('crew-wizard-next')
      ?.addEventListener('click', () => this.nextCrewWizardStep());

    document.getElementById('crew-wizard-back')
      ?.addEventListener('click', () => this.previousCrewWizardStep());

    document.getElementById('crew-page-create-submit')
      ?.addEventListener('click', () => this.createCrew());
    document.getElementById('crew-page-create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-create-modal') {
          this.closeModal('crew-page-create-modal');
        }
      });

        document.getElementById('crew-wizard-cancel')
      ?.addEventListener('click', () =>
        this.closeModal('crew-page-create-modal')
      );

    document.getElementById('crew-page-create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-create-modal') {
          this.closeModal('crew-page-create-modal');
        }
      });

    document.querySelectorAll('input[name="crew-page-mode"]')
      .forEach(input => {
        input.addEventListener('change', () => {
          const mode = document.querySelector(
            'input[name="crew-page-mode"]:checked'
          )?.value;

          document.getElementById('crew-page-create-evidence').style.display =
            mode === 'application' ? 'grid' : 'none';
        });
      });

    document.getElementById('crew-wizard-next')
      ?.addEventListener('click', () => this.nextCrewWizardStep());

    document.getElementById('crew-wizard-back')
      ?.addEventListener('click', () => this.previousCrewWizardStep());

        document.getElementById('crew-wizard-cancel')
      ?.addEventListener('click', () =>
        this.closeModal('crew-page-create-modal')
      );

    document.getElementById('crew-page-create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-page-create-modal') {
          this.closeModal('crew-page-create-modal');
        }
      });

    document.querySelectorAll('input[name="crew-page-mode"]')
      .forEach(input => {
        input.addEventListener('change', () => {
          const mode = document.querySelector(
            'input[name="crew-page-mode"]:checked'
          )?.value;

          document.getElementById('crew-page-create-evidence').style.display =
            mode === 'application' ? 'grid' : 'none';
        });
      });

    document.getElementById('crew-wizard-next')
      ?.addEventListener('click', () => this.nextCrewWizardStep());

    document.getElementById('crew-wizard-back')
      ?.addEventListener('click', () => this.previousCrewWizardStep());

    document.getElementById('crew-page-create-submit')
      ?.addEventListener('click', () => this.createCrew());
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
	  document.getElementById('crew-native-chat-modal')
  ?.addEventListener('click', event => {
    if (event.target.id === 'crew-native-chat-modal') {
      this.closeNativeCrewChat();
    }
  });
	      document.querySelectorAll('[data-crew-directory-tab]')
      .forEach(button => {
        button.addEventListener('click', () => {
          this.activeDirectoryTab =
            button.dataset.crewDirectoryTab;

          document.querySelectorAll('[data-crew-directory-tab]')
            .forEach(tab => {
              tab.classList.toggle(
                'active',
                tab === button
              );
            });

          this.renderCrews();
        });
      });
  },

  closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.style.display = 'none';
  },

    openCreateModal() {
    const fields = [
      'crew-page-name',
      'crew-page-description',
      'crew-page-tagline',
      'crew-page-expertise',
      'crew-page-services',
      'crew-page-logo',
      'crew-page-banner',
      'crew-page-website',
      'crew-page-location'
    ];

    fields.forEach(id => {
      const field = document.getElementById(id);
      if (field) field.value = '';
    });

    document.querySelector(
      'input[name="crew-page-mode"][value="request"]'
    ).checked = true;

    document.getElementById('crew-page-create-evidence').style.display = 'none';

    ['portfolio', 'work', 'certificate', 'video'].forEach(key => {
      const field = document.getElementById(`crew-create-${key}`);
      if (field) field.checked = false;
    });

    this.crewWizardStep = 0;
    this.renderCrewWizardStep();

    document.getElementById('crew-page-create-modal').style.display = 'flex';
  },

  renderCrewWizardStep() {
    const step = this.crewWizardStep || 0;

    const names = [
      'Identity',
      'Expertise',
      'Appearance',
      'Recruitment',
      'Review'
    ];

    document.querySelectorAll('[data-crew-step]').forEach(section => {
      section.hidden = Number(section.dataset.crewStep) !== step;
    });

    document.getElementById('crew-wizard-step-label').textContent =
      `Step ${step + 1} of 5`;

    document.getElementById('crew-wizard-step-name').textContent =
      names[step];

    document.getElementById('crew-wizard-progress-bar').style.width =
      `${((step + 1) / 5) * 100}%`;

    document.getElementById('crew-wizard-back').style.display =
      step === 0 ? 'none' : '';

    document.getElementById('crew-wizard-next').style.display =
      step === 4 ? 'none' : '';

    document.getElementById('crew-page-create-submit').style.display =
      step === 4 ? '' : 'none';

    if (step === 4) {
      this.renderCrewWizardReview();
    }
  },

  validateCrewWizardStep() {
    const step = this.crewWizardStep || 0;

    if (step === 0) {
      const name = document.getElementById('crew-page-name').value.trim();
      const description = document.getElementById('crew-page-description').value.trim();

      if (!name) {
        AURUM.showToast('Enter a name for your Crew.', 'error');
        return false;
      }

      if (!description) {
        AURUM.showToast('Tell people what your Crew does.', 'error');
        return false;
      }
    }

    if (step === 2) {
      const urls = [
        ['crew-page-logo', 'Logo'],
        ['crew-page-banner', 'Banner'],
        ['crew-page-website', 'Website']
      ];

      for (const [id, label] of urls) {
        const value = document.getElementById(id).value.trim();

        if (!value) continue;

        try {
          const parsed = new URL(value);

          if (!['http:', 'https:'].includes(parsed.protocol)) {
            throw new Error();
          }
        } catch {
          AURUM.showToast(`${label} must be a valid HTTP or HTTPS URL.`, 'error');
          return false;
        }
      }
    }

    return true;
  },

  nextCrewWizardStep() {
    if (!this.validateCrewWizardStep()) return;

    this.crewWizardStep = Math.min(
      (this.crewWizardStep || 0) + 1,
      4
    );

    this.renderCrewWizardStep();
  },

  previousCrewWizardStep() {
    this.crewWizardStep = Math.max(
      (this.crewWizardStep || 0) - 1,
      0
    );

    this.renderCrewWizardStep();
  },

  renderCrewWizardReview() {
    const get = id =>
      document.getElementById(id)?.value.trim() || '';
	  const logoFile =
  document.getElementById('crew-page-logo')?.files?.[0] || null;

const bannerFile =
  document.getElementById('crew-page-banner')?.files?.[0] || null;

    const mode = document.querySelector(
      'input[name="crew-page-mode"]:checked'
    )?.value || 'request';

    const modeLabels = {
      request: 'Request to join',
      open: 'Open membership',
      application: 'Application with evidence'
    };

    const list = value =>
      value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);

    const expertise = list(get('crew-page-expertise'));
    const services = list(get('crew-page-services'));

    const escape = value => this.escape(value || '');

    const review = document.getElementById('crew-page-review');

    review.innerHTML = `
      <div class="crew-wizard-review-card">
        <span>Crew identity</span>
        <strong>${escape(get('crew-page-name'))}</strong>
        <p>${escape(get('crew-page-description'))}</p>
      </div>

      <div class="crew-wizard-review-card">
        <span>Professional profile</span>
        <strong>${escape(get('crew-page-tagline') || 'No tagline added')}</strong>
        <p>
          Expertise: ${expertise.length
            ? expertise.map(escape).join(', ')
            : 'Not specified'}
        </p>
        <p>
          Services: ${services.length
            ? services.map(escape).join(', ')
            : 'Not specified'}
        </p>
      </div>

      <div class="crew-wizard-review-card">
        <span>Appearance and location</span>
        <strong>${escape(get('crew-page-location') || 'Location not specified')}</strong>
        <p>${get('crew-page-logo') ? 'Logo added' : 'No logo added'} ·
           ${get('crew-page-banner') ? 'Banner added' : 'No banner added'}</p>
        <p>${escape(get('crew-page-website') || 'No website added')}</p>
      </div>

      <div class="crew-wizard-review-card">
        <span>Recruitment</span>
        <strong>${escape(modeLabels[mode])}</strong>
        <p>
          ${mode === 'application'
            ? 'Applicants will provide the evidence selected for this Crew.'
            : 'Recruitment settings can be managed later.'}
        </p>
      </div>
    `;
  },

    async loadCrews() {
    const list = document.getElementById('crew-page-list');
    if (!list) return;

    list.innerHTML = '<div class="empty-state">Loading crews...</div>';

    try {
      const [crewResult, inviteResult] = await Promise.all([
        AURUM.CrewAPI.getCrews(50, 0),
        AURUM.CrewAPI.getMyPendingInvites().catch(() => ({ invites: [] }))
      ]);

      this.crews = Array.isArray(crewResult)
        ? crewResult
        : (crewResult.crews || []);

      this.pendingInvites = Array.isArray(inviteResult?.invites)
        ? inviteResult.invites
        : [];

      this.renderInvitations();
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

  renderInvitations() {
    const section = document.getElementById('crew-invitations-section');
    const list = document.getElementById('crew-invitations-list');

    if (!section || !list) return;

    if (!this.pendingInvites.length) {
      section.style.display = 'none';
      list.innerHTML = '';
      return;
    }

    section.style.display = 'block';

    list.innerHTML = this.pendingInvites.map(invite => `
      <article class="crew-invite-card">
        <div>
          <strong>${this.escape(invite.crew_name || 'AURUM Crew')}</strong>
          <p>${this.escape(invite.crew_description || 'You have been invited to join this crew.')}</p>
        </div>
        <div class="crew-invite-actions">
          <button class="btn btn-primary btn-sm"
            data-crew-invite-accept="${this.escape(invite.id)}">
            Accept
          </button>
          <button class="btn btn-outline btn-sm"
            data-crew-invite-decline="${this.escape(invite.id)}">
            Decline
          </button>
        </div>
      </article>
    `).join('');

    list.querySelectorAll('[data-crew-invite-accept]').forEach(button => {
      button.addEventListener('click', () =>
        this.respondToInvitation(button.dataset.crewInviteAccept, true, button)
      );
    });

    list.querySelectorAll('[data-crew-invite-decline]').forEach(button => {
      button.addEventListener('click', () =>
        this.respondToInvitation(button.dataset.crewInviteDecline, false, button)
      );
    });
  },

  async respondToInvitation(inviteId, accept, button) {
    if (!inviteId || !button) return;

    button.disabled = true;
    button.textContent = accept ? 'Accepting...' : 'Declining...';

    try {
      await AURUM.CrewAPI.respondToJoinRequest(inviteId, accept);

      AURUM.showToast(
        accept ? 'You joined the crew.' : 'Invitation declined.',
        'gold'
      );

      await this.loadCrews();
    } catch (error) {
      AURUM.showToast(error.message || 'Could not respond to this invitation.', 'error');
      button.disabled = false;
      button.textContent = accept ? 'Accept' : 'Decline';
    }
  },
	
    renderCrews() {
    const list = document.getElementById('crew-page-list');
    if (!list) return;

    const query = (
      document.getElementById('crew-page-search')?.value || ''
    ).trim().toLowerCase();

    let filtered = this.crews.filter(crew =>
      `${crew.name || ''} ${crew.description || ''}`
        .toLowerCase()
        .includes(query)
    );

    if (this.activeDirectoryTab === 'mine') {
      filtered = filtered.filter(crew => crew.user_member);
    }

    const count = document.getElementById('crew-page-count');

    if (count) {
      count.textContent =
        `${filtered.length} ${filtered.length === 1 ? 'crew' : 'crews'}`;
    }

    if (!filtered.length) {
      const mine = this.activeDirectoryTab === 'mine';

      list.innerHTML = `
        <div class="empty-state">
          <h4>${query ? 'No matching crews' : mine ? 'No joined crews yet' : 'No crews yet'}</h4>
          <p>
            ${query
              ? 'Try another search.'
              : mine
                ? 'Crews you join will appear here.'
                : 'Create the first crew and start building together.'}
          </p>
        </div>
      `;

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
        action = `
          <button class="btn btn-outline btn-sm"
            type="button"
            data-crew-open="${this.escape(crew.id)}">
            Open Crew
          </button>
        `;
      } else if (crew.user_pending_request) {
        action = `
          <button class="btn btn-outline btn-sm"
            type="button"
            disabled>
            Request Sent
          </button>
        `;
      } else if (crew.is_locked) {
        action = `
          <button class="btn btn-outline btn-sm"
            type="button"
            disabled>
            Currently Closed
          </button>
        `;
      } else if (mode === 'open') {
        action = `
          <button class="btn btn-primary btn-sm"
            type="button"
            data-crew-join="${this.escape(crew.id)}">
            Join Crew
          </button>
        `;
      } else if (mode === 'application') {
        action = `
          <button class="btn btn-primary btn-sm"
            type="button"
            data-crew-apply="${this.escape(crew.id)}">
            Apply to Join
          </button>
        `;
      } else {
        action = `
          <button class="btn btn-primary btn-sm"
            type="button"
            data-crew-request="${this.escape(crew.id)}">
            Request to Join
          </button>
        `;
      }
		
      return `
        <article class="crew-professional-card">

                    <div class="crew-professional-card-cover">
            ${crew.banner_url
              ? `<img
                  src="${this.escape(crew.banner_url)}"
                  alt=""
                  loading="lazy"
                  style="width:100%;height:100%;object-fit:cover;display:block;">`
              : ''}
          </div>

          <div class="crew-professional-card-body">

                        <div class="crew-professional-card-logo">
              ${crew.logo_url
                ? `<img
                    src="${this.escape(crew.logo_url)}"
                    alt="${this.escape(crew.name || 'Crew logo')}"
                    loading="lazy"
                    style="width:100%;height:100%;object-fit:cover;border-radius:inherit;">`
                : this.escape((crew.name || 'A').charAt(0).toUpperCase())}
            </div>

            <div class="crew-card-top">
              <h3>${this.escape(crew.name || 'AURUM Crew')}</h3>
              <span class="crew-recruitment-label">
                ${modeLabel}
              </span>
            </div>

            <p>
              ${this.escape(
                (crew.description || 'This Crew is building something together.')
                  .slice(0, 150)
              )}
            </p>

            <div class="crew-card-meta">
              <span class="badge badge-muted">
                ${Number(crew.member_count) || 0} members
              </span>
            </div>

            <div class="crew-card-actions">
              <button class="btn btn-outline btn-sm"
                data-crew-public-profile="${this.escape(crew.id)}">
                View Profile
              </button>

              ${action}
            </div>

          </div>
        </article>
      `;
    }).join('');

    list.querySelectorAll('[data-crew-join]').forEach(button => {
      button.addEventListener('click', () =>
        this.joinCrew(button.dataset.crewJoin, button)
      );
    });

    list.querySelectorAll('[data-crew-open]').forEach(button => {
      button.addEventListener('click', () =>
        this.openCrewDetail(button.dataset.crewOpen)
      );
    });

    list.querySelectorAll('[data-crew-request]').forEach(button => {
      button.addEventListener('click', () =>
        this.requestToJoin(button.dataset.crewRequest, button)
      );
    });

    list.querySelectorAll('[data-crew-apply]').forEach(button => {
      button.addEventListener('click', () =>
        this.openApplication(button.dataset.crewApply)
      );
    });

    list.querySelectorAll('[data-crew-public-profile]').forEach(button => {
      button.addEventListener('click', () =>
        this.openPublicCrewProfile(button.dataset.crewPublicProfile)
      );
    });
  },

	  async openPublicCrewProfile(crewId) {
    if (!crewId) return;

    const existing = document.getElementById('crew-public-profile-modal');
    existing?.remove();

    const modal = document.createElement('div');
    modal.id = 'crew-public-profile-modal';
    modal.className = 'modal-overlay';
    modal.style.display = 'flex';

    modal.innerHTML = `
      <div class="modal crew-professional-profile">
        <div class="crew-profile-content">
          <p class="crew-detail-empty">Loading professional Crew profile...</p>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', event => {
      if (event.target === modal) modal.remove();
    });

    try {
      const result = await AURUM.CrewAPI.getPublicProfile(crewId);
      const profile = result.profile;

      if (!profile) {
        throw new Error('This Crew profile is unavailable.');
      }

      this.activePublicCrewProfile = profile;
      this.renderPublicCrewProfile(profile, modal);

    } catch (error) {
      modal.querySelector('.crew-profile-content').innerHTML = `
        <button class="btn btn-ghost btn-sm"
          id="crew-public-profile-close">
          Close
        </button>

        <div class="empty-state">
          <h4>Profile unavailable</h4>
          <p>${this.escape(error.message || 'Could not load this profile.')}</p>
        </div>
      `;

      modal.querySelector('#crew-public-profile-close')
        ?.addEventListener('click', () => modal.remove());
    }
  },

  renderPublicCrewProfile(profile, modal) {
    const content = modal.querySelector('.crew-professional-profile');

    if (!content) return;

    const members = profile.members || [];
    const projects = profile.projects || [];
    const expertise = profile.expertise || [];
    const services = profile.services || [];
    const reputation = profile.reputation || {};

    const canManage = [
  'captain',
  'vice_captain'
].includes(profile.viewer_role);

    const logo = profile.logo_url
      ? `<img src="${this.escape(profile.logo_url)}" alt="">`
      : this.escape((profile.name || 'A').charAt(0).toUpperCase());

    const bannerStyle = profile.banner_url
      ? `background-image:linear-gradient(90deg,rgba(0,0,0,.55),rgba(0,0,0,.12)),url("${this.escape(profile.banner_url)}")`
      : '';

    const tags = values => values.length
      ? `<div class="crew-profile-tags">
          ${values.map(value => `
            <span class="crew-profile-tag">${this.escape(value)}</span>
          `).join('')}
        </div>`
      : '<p class="crew-detail-empty">Nothing added yet.</p>';

    const projectHTML = projects.length
      ? projects.map(project => `
          <article class="crew-portfolio-card">

            <div class="crew-portfolio-cover">
              ${project.cover_image_url
                ? `<img src="${this.escape(project.cover_image_url)}" alt="${this.escape(project.title)}" loading="lazy">`
                : '✦'}
            </div>

            <div class="crew-portfolio-body">
              <h4>${this.escape(project.title)}</h4>

              <p>
                ${this.escape((project.description || '').slice(0, 125))}
                ${(project.description || '').length > 125 ? '…' : ''}
              </p>

              <div class="crew-portfolio-card-actions">
                <button class="btn btn-outline btn-sm"
                  data-crew-project-view="${this.escape(project.id)}">
                  View Project
                </button>
              </div>
            </div>
          </article>
        `).join('')
      : `
        <div class="empty-state">
          <h4>Portfolio coming together</h4>
          <p>This Crew has not published any portfolio projects yet.</p>
        </div>
      `;

    content.innerHTML = `
      <div class="crew-profile-banner" style="${bannerStyle}">
        <div class="crew-profile-identity">

          <div class="crew-profile-logo">${logo}</div>

          <div class="crew-profile-heading">
            <h2>
  ${this.escape(profile.name)}
  ${
    profile.creator_account_type === 'organization' &&
    profile.creator_verified
      ? '<span class="organization-verified-mark" title="Created by a verified AURUM organization">✓</span>'
      : ''
  }
</h2>
            <p>${this.escape(profile.tagline || 'Professional AURUM Crew')}</p>
          </div>

        </div>
      </div>

      <div class="crew-profile-content">

                <div class="crew-profile-actions">

          <button class="btn btn-ghost btn-sm"
            id="crew-public-profile-close">
            Close
          </button>

          ${profile.is_public !== 0 ? `
            <button class="btn btn-outline btn-sm"
              id="crew-public-profile-share">
              ↗ Share Crew
            </button>
          ` : ''}

          ${canManage ? `
            <button class="btn btn-outline btn-sm"
              id="crew-profile-edit">
              Edit Profile
            </button>

            <button class="btn btn-primary btn-sm"
              id="crew-portfolio-add">
              + Add Project
            </button>
          ` : ''}
        </div>

        <p class="crew-modal-description">
          ${this.escape(profile.description || 'No Crew description has been added.')}
        </p>

        <div class="crew-profile-stats">

          <div class="crew-profile-stat">
            <strong>${Number(profile.member_count) || members.length}</strong>
            <span>Crew Members</span>
          </div>

          <div class="crew-profile-stat">
            <strong>${Number(reputation.completed_projects) || 0}</strong>
            <span>Completed Work</span>
          </div>

          <div class="crew-profile-stat">
            <strong>
              ${reputation.average_rating == null
                ? '—'
                : Number(reputation.average_rating).toFixed(1)}
            </strong>
            <span>Client Rating (${Number(reputation.review_count) || 0})</span>
          </div>

        </div>

        ${profile.location || profile.website_url ? `
          <div class="crew-profile-section">
            <h3>Professional Details</h3>

            <div class="crew-card-meta">
              ${profile.location ? `
                <span class="badge badge-muted">
                  ${this.escape(profile.location)}
                </span>
              ` : ''}

              ${profile.website_url ? `
                <a class="btn btn-outline btn-sm"
                  href="${this.escape(profile.website_url)}"
                  target="_blank"
                  rel="noopener noreferrer">
                  Visit Website ↗
                </a>
              ` : ''}
            </div>
          </div>
        ` : ''}

        <section class="crew-profile-section">
          <h3>Expertise</h3>
          ${tags(expertise)}
        </section>

        <section class="crew-profile-section">
          <h3>Services</h3>
          ${tags(services)}
        </section>

        <section class="crew-profile-section">
          <h3>Portfolio & Selected Work</h3>
          <div class="crew-portfolio-grid">
            ${projectHTML}
          </div>
        </section>

        <section class="crew-profile-section">
          <h3>Our Team</h3>

          ${members.length ? members.map(member => `
            <div class="crew-profile-member">
              <strong>${this.escape(member.username || 'AURUM Member')}</strong>
              <span>
                ${this.escape(
                  String(member.role || 'member')
                    .replaceAll('_', ' ')
                    .replace(/\b\w/g, letter => letter.toUpperCase())
                )}
              </span>
            </div>
          `).join('') : '<p class="crew-detail-empty">No public members listed.</p>'}
        </section>

      </div>
    `;

    modal.querySelector('#crew-public-profile-close')
      ?.addEventListener('click', () => modal.remove());

	      modal.querySelector('#crew-public-profile-share')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;

        const shareURL =
          `${window.location.origin}/share/crew/${encodeURIComponent(profile.id)}`;

        const shareData = {
          title: `${profile.name} | AURUM Crew`,
          text: `Discover ${profile.name}, a professional Crew on AURUM.`,
          url: shareURL,
        };

        try {
          if (navigator.share) {
            await navigator.share(shareData);
          } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareURL);
            AURUM.showToast('Crew sharing link copied!', 'gold');
          } else {
            window.prompt('Copy this Crew sharing link:', shareURL);
          }
        } catch (error) {
          if (error.name !== 'AbortError') {
            AURUM.showToast(
              'Unable to share this Crew right now.',
              'error'
            );
          }
        }
      });

    modal.querySelector('#crew-profile-edit')
      ?.addEventListener('click', () =>
        this.openCrewProfileEditor(profile, modal)
      );

    modal.querySelector('#crew-portfolio-add')
      ?.addEventListener('click', () =>
        this.openPortfolioProjectEditor(profile, modal)
      );

    modal.querySelectorAll('[data-crew-project-view]')
      .forEach(button => {
        button.addEventListener('click', () => {
          const project = projects.find(item =>
            String(item.id) === String(button.dataset.crewProjectView)
          );

          if (project) this.viewPortfolioProject(project);
        });
      });
  },

  openCrewProfileEditor(profile, parentModal) {
    const editor = document.createElement('div');
    editor.className = 'modal-overlay';
    editor.style.display = 'flex';

    editor.innerHTML = `
      <div class="modal crew-profile-editor">

        <h3 class="modal-title">Edit Professional Profile</h3>

        <form id="crew-professional-profile-form">

          <div class="input-group">
            <label class="input-label">Professional tagline</label>
            <input class="input" name="tagline"
              maxlength="160"
              value="${this.escape(profile.tagline || '')}">
          </div>

                    <div class="input-group">
  <label class="input-label">Crew logo</label>

  ${profile.logo_url ? `
    <img
      src="${this.escape(profile.logo_url)}"
      alt="Current Crew logo"
      style="width:76px;height:76px;object-fit:cover;border-radius:14px;margin-bottom:10px"
    >
  ` : ''}

  <input
    class="input"
    name="logo_file"
    type="file"
    accept="image/jpeg,image/png,image/webp"
  >

  <small>
    Choose a logo image. JPEG, PNG or WebP. Maximum 8 MB.
    Leave empty to keep the current logo.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Crew cover image</label>

  ${profile.banner_url ? `
    <img
      src="${this.escape(profile.banner_url)}"
      alt="Current Crew cover"
      style="width:100%;max-height:130px;object-fit:cover;border-radius:12px;margin-bottom:10px"
    >
  ` : ''}

  <input
    class="input"
    name="banner_file"
    type="file"
    accept="image/jpeg,image/png,image/webp"
  >

  <small>
    Choose a cover image. JPEG, PNG or WebP. Maximum 8 MB.
    Leave empty to keep the current cover.
  </small>
</div>
          <div class="input-group">
            <label class="input-label">Website</label>
            <input class="input" name="website_url" type="url"
              value="${this.escape(profile.website_url || '')}"
              placeholder="https://...">
          </div>

          <div class="input-group">
            <label class="input-label">Location</label>
            <input class="input" name="location"
              maxlength="120"
              value="${this.escape(profile.location || '')}">
          </div>

          <div class="input-group">
            <label class="input-label">Expertise (comma separated)</label>
            <input class="input" name="expertise"
              value="${this.escape((profile.expertise || []).join(', '))}"
              placeholder="Software, Design, Marketing">
          </div>

          <div class="input-group">
            <label class="input-label">Services (comma separated)</label>
            <textarea class="input" name="services" rows="3"
              placeholder="Web development, UI/UX design">${this.escape((profile.services || []).join(', '))}</textarea>
          </div>

          <label class="crew-profile-tag">
            <input type="checkbox" name="is_public"
              ${profile.is_public === 0 ? '' : 'checked'}>
            Make this Crew profile publicly visible
          </label>

          <div class="crew-profile-editor-actions">
            <button type="button" class="btn btn-ghost"
              id="crew-profile-editor-cancel">
              Cancel
            </button>

            <button type="submit" class="btn btn-primary">
              Save Profile
            </button>
          </div>

        </form>
      </div>
    `;

    parentModal.appendChild(editor);

    editor.addEventListener('click', event => {
      if (event.target === editor) editor.remove();
    });

    editor.querySelector('#crew-profile-editor-cancel')
      .addEventListener('click', () => editor.remove());

    editor.querySelector('form')
      .addEventListener('submit', async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const button = form.querySelector('[type="submit"]');
        const data = new FormData(form);

        button.disabled = true;
        button.textContent = 'Saving...';

                try {
          let logoUrl = profile.logo_url || '';
let bannerUrl = profile.banner_url || '';
          const logoFile = form.elements.logo_file.files[0];
          const bannerFile = form.elements.banner_file.files[0];

          if (logoFile) {
            const uploaded = await AURUM.CrewAPI.uploadBranding(
              profile.id,
              logoFile,
              'logo'
            );

            logoUrl = uploaded.asset.media_url;
          }

          if (bannerFile) {
            const uploaded = await AURUM.CrewAPI.uploadBranding(
              profile.id,
              bannerFile,
              'banner'
            );

            bannerUrl = uploaded.asset.media_url;
          }

          await AURUM.CrewAPI.updateProfessionalProfile(profile.id, {
            tagline: data.get('tagline'),
            logo_url: logoUrl,
            banner_url: bannerUrl,
            website_url: data.get('website_url'),
            location: data.get('location'),

            expertise: String(data.get('expertise') || '')
              .split(',')
              .map(item => item.trim())
              .filter(Boolean),

            services: String(data.get('services') || '')
              .split(',')
              .map(item => item.trim())
              .filter(Boolean),

            is_public: form.elements.is_public.checked
          });

          AURUM.showToast('Professional profile updated.', 'gold');

          editor.remove();

          await this.openPublicCrewProfile(profile.id);

        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not update profile.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Save Profile';
        }
      });
  },

  openPortfolioProjectEditor(profile, parentModal) {
    const editor = document.createElement('div');
    editor.className = 'modal-overlay';
    editor.style.display = 'flex';

    editor.innerHTML = `
      <div class="modal crew-profile-editor">

        <h3 class="modal-title">Add Portfolio Project</h3>

        <form id="crew-portfolio-project-form">

          <div class="input-group">
            <label class="input-label">Project title</label>
            <input class="input" name="title"
              maxlength="100" required>
          </div>

          <div class="input-group">
            <label class="input-label">Description</label>
            <textarea class="input" name="description"
              rows="4" maxlength="3000" required></textarea>
          </div>

          <div class="input-group">
  <label class="input-label">Project cover image</label>

  <input
    class="input"
    name="cover_file"
    type="file"
    accept="image/jpeg,image/png,image/webp"
  >

  <small>
    Upload a project cover image. JPEG, PNG or WebP.
    Maximum 8 MB. Optional.
  </small>
</div>

          <div class="input-group">
            <label class="input-label">Project URL</label>
            <input class="input" name="project_url"
              type="url" placeholder="https://...">
          </div>

          <div class="input-group">
            <label class="input-label">Technologies (comma separated)</label>
            <input class="input" name="technologies"
              placeholder="JavaScript, Cloudflare, React">
          </div>

          <div class="input-group">
            <label class="input-label">Outcome / Result</label>
            <textarea class="input" name="outcome"
              rows="2" maxlength="500"></textarea>
          </div>

          <div class="crew-profile-editor-actions">
            <button type="button" class="btn btn-ghost"
              id="crew-portfolio-editor-cancel">
              Cancel
            </button>

            <button type="submit" class="btn btn-primary">
              Publish Project
            </button>
          </div>

        </form>
      </div>
    `;

    parentModal.appendChild(editor);

    editor.addEventListener('click', event => {
      if (event.target === editor) editor.remove();
    });

    editor.querySelector('#crew-portfolio-editor-cancel')
      .addEventListener('click', () => editor.remove());

    editor.querySelector('form')
      .addEventListener('submit', async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const button = form.querySelector('[type="submit"]');
        const data = new FormData(form);

        button.disabled = true;
        button.textContent = 'Publishing...';

        try {
  let coverImageUrl = '';

  const coverFile = form.elements.cover_file.files[0];

  if (coverFile) {
    const uploaded = await AURUM.CrewAPI.uploadBranding(
      profile.id,
      coverFile,
      'project-cover'
    );

    coverImageUrl = uploaded.asset.media_url;
  }

  await AURUM.CrewAPI.addPortfolioProject(profile.id, {
    title: data.get('title'),
    description: data.get('description'),
    cover_image_url: coverImageUrl,
    project_url: data.get('project_url'),
    technologies: String(data.get('technologies') || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
    outcome: data.get('outcome')
  });

  AURUM.showToast('Portfolio project published.', 'gold');
  editor.remove();
  await this.openPublicCrewProfile(profile.id);

} catch (error) {
  AURUM.showToast(
    error.message || 'Could not publish project.',
    'error'
  );

  button.disabled = false;
  button.textContent = 'Publish Project';
}
      });
  },

  viewPortfolioProject(project) {
    const modal = document.createElement('div');
    modal.className = 'modal-overlay';
    modal.style.display = 'flex';

    modal.innerHTML = `
      <div class="modal crew-profile-editor">

        <button type="button" class="btn btn-ghost btn-sm"
          id="crew-project-detail-close">
          Close
        </button>

        ${project.cover_image_url ? `
          <img src="${this.escape(project.cover_image_url)}"
            alt="${this.escape(project.title)}"
            style="width:100%;max-height:260px;object-fit:cover;border-radius:14px;margin:12px 0">
        ` : ''}

        <h2>${this.escape(project.title)}</h2>

        <p class="crew-modal-description">
          ${this.escape(project.description)}
        </p>

        ${project.outcome ? `
          <section class="crew-profile-section">
            <h3>Project Outcome</h3>
            <p>${this.escape(project.outcome)}</p>
          </section>
        ` : ''}

        <section class="crew-profile-section">
          <h3>Technologies</h3>
          <div class="crew-profile-tags">
            ${(project.technologies || []).map(item => `
              <span class="crew-profile-tag">${this.escape(item)}</span>
            `).join('')}
          </div>
        </section>

        ${project.project_url ? `
          <a class="btn btn-primary btn-full"
            href="${this.escape(project.project_url)}"
            target="_blank"
            rel="noopener noreferrer">
            View Live Project ↗
          </a>
        ` : ''}

      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', event => {
      if (event.target === modal) modal.remove();
    });

    modal.querySelector('#crew-project-detail-close')
      ?.addEventListener('click', () => modal.remove());
  },
	
    async openCrewDetail(crewId) {
    if (!crewId) return;

    try {
      const result = await AURUM.CrewAPI.getCrew(crewId);
      const crew = result.crew || result;

      if (!crew || !Array.isArray(crew.members)) {
        throw new Error('Crew details could not be loaded.');
      }

		this.activeCrewMembers = crew.members;

      document.getElementById('crew-detail-modal')?.remove();

      let recruitmentConfig = {};
      try {
        recruitmentConfig = typeof crew.recruitment_config_json === 'string'
          ? JSON.parse(crew.recruitment_config_json || '{}')
          : (crew.recruitment_config_json || {});
      } catch {
        recruitmentConfig = {};
      }

      const mode = ['open', 'request', 'application'].includes(crew.recruitment_mode)
        ? crew.recruitment_mode
        : 'request';

      const membersHTML = crew.members.length
        ? crew.members.map(member => `
            <div class="crew-detail-member">
              <strong>${this.escape(member.username || 'AURUM member')}</strong>
              <span>${this.escape(member.role || 'Member')}</span>
            </div>
          `).join('')
        : '<p class="crew-detail-empty">No members found.</p>';

		this.activeCrewMembers = crew.members;

      const modal = document.createElement('div');
      modal.id = 'crew-detail-modal';
      modal.className = 'modal-overlay';
      modal.style.display = 'flex';

      modal.innerHTML = `
        <div class="modal crew-page-modal">
          <div class="modal-handle"></div>

          <button type="button" class="btn btn-ghost btn-sm" id="crew-detail-close">
            Close
          </button>

          <h2 class="modal-title">${this.escape(crew.name)}</h2>

          <p class="crew-modal-description">
  ${this.escape(crew.description || 'No crew description yet.')}
</p>

<section class="crew-chat-launch-card">
  <div class="crew-chat-launch-copy">
    <span class="crew-chat-launch-icon">✦</span>
    <div>
      <strong>Crew conversation</strong>
      <p>Discuss ideas, coordinate projects and stay connected.</p>
    </div>
  </div>
  <button type="button" class="btn btn-primary" id="crew-open-chat">
    Open Chat →
  </button>
</section>

<section class="crew-detail-section">
  <h3>Members (${crew.members.length})</h3>
            <div class="crew-detail-members">${membersHTML}</div>
          </section>

		  
<section class="crew-detail-section" id="crew-governance-panel">
  <h3>Crew Governance</h3>
  <div id="crew-governance-content">
    <p class="crew-detail-empty">Loading your role workspace...</p>
  </div>
</section>

<section class="crew-detail-section" id="crew-treasury-panel">
  <h3>Crew Treasury</h3>
  <div id="crew-treasury-content">
    <p class="crew-detail-empty">Loading Treasury...</p>
  </div>
</section>

          <section class="crew-detail-section">
            <h3>Invite a Member</h3>
            <form id="crew-detail-invite-form" class="crew-detail-form">
              <div class="input-group">
                <label class="input-label" for="crew-detail-invite-username">
                  AURUM username
                </label>
                <input class="input" id="crew-detail-invite-username"
                  maxlength="50" autocomplete="off"
                  placeholder="Enter their username" required />
              </div>
              <button class="btn btn-primary" id="crew-detail-invite-submit" type="submit">
                Send Invitation
              </button>
              <small class="crew-field-hint">
                Invitations are available to members with the required crew permission.
              </small>
            </form>
          </section>

          <section class="crew-detail-section" id="crew-recruitment-management"
            style="display:none;">
            <h3>Recruitment Settings</h3>

            <form id="crew-recruitment-form" class="crew-detail-form">
              <div class="input-group">
                <label class="input-label" for="crew-detail-recruitment-mode">
                  How can people join?
                </label>
                <select class="input" id="crew-detail-recruitment-mode">
                  <option value="request">Request to join</option>
                  <option value="open">Open membership</option>
                  <option value="application">Application with evidence</option>
                </select>
              </div>

              <div class="crew-evidence-settings" id="crew-detail-evidence-settings">
                <p class="input-label">Required application evidence</p>
                <label>
                  <input type="checkbox" id="crew-detail-require-portfolio">
                  Portfolio link
                </label>
                <label>
                  <input type="checkbox" id="crew-detail-require-work">
                  Work sample link
                </label>
                <label>
                  <input type="checkbox" id="crew-detail-require-certificate">
                  Certificate link
                </label>
                <label>
                  <input type="checkbox" id="crew-detail-require-video">
                  Video introduction link
                </label>
              </div>

              <button class="btn btn-primary" id="crew-detail-recruitment-save" type="submit">
                Save Recruitment Settings
              </button>
            </form>

            <div class="crew-detail-section">
              <h3>Pending Applications</h3>
              <div id="crew-pending-applications">
                <p class="crew-detail-empty">Loading applications...</p>
              </div>
            </div>
          </section>
        </div>
      `;

      document.body.appendChild(modal);

		document.getElementById('crew-native-chat-modal')?.remove();
		const chatModal = document.createElement('div');
chatModal.id = 'crew-native-chat-modal';
chatModal.className = 'modal-overlay';
chatModal.style.display = 'none';

chatModal.innerHTML = `
  <div class="crew-native-chat">
    <header class="crew-native-chat-header">
      <div>
        <span class="section-eyebrow">AURUM CREW</span>
        <h2>${this.escape(crew.name)} Chat</h2>
        <p id="crew-native-chat-presence">Connecting...</p>
      </div>
      <button type="button" class="btn btn-ghost" id="crew-native-chat-close">
        ✕
      </button>
    </header>

    <div id="crew-native-chat-online" class="crew-native-chat-online"></div>
    <div id="crew-native-chat-pinned"></div>

    <main id="crew-native-chat-messages" class="crew-native-chat-messages">
      <p class="crew-native-chat-empty">Loading conversation...</p>
    </main>

    <div id="crew-native-chat-typing"></div>

    <div id="crew-native-chat-reply"></div>

    <form id="crew-native-chat-form" class="crew-native-chat-form">
      <input
        id="crew-native-chat-input"
        type="text"
        maxlength="3000"
        autocomplete="off"
        placeholder="Write something to your crew..."
        required
      />
      <button type="submit" class="btn btn-primary">Send</button>
    </form>
  </div>
`;

document.body.appendChild(chatModal);

		await this.loadCrewGovernance(crewId, modal);
		await this.loadCrewTreasury(crewId, modal);

      modal.querySelector('#crew-detail-close')
  ?.addEventListener('click', () => modal.remove());

modal.addEventListener('click', event => {
  if (event.target === modal) modal.remove();
});

modal.querySelector('#crew-open-chat')
  ?.addEventListener('click', () => {
    this.openNativeCrewChat(crewId, crew.name);
  });

document.getElementById('crew-native-chat-close')
  ?.addEventListener('click', () => this.closeNativeCrewChat());

document.getElementById('crew-native-chat-form')
  ?.addEventListener('submit', event => this.sendNativeCrewMessage(event));

document.getElementById('crew-native-chat-input')
  ?.addEventListener('input', () => this.handleNativeCrewChatTyping());

		document.getElementById('crew-native-chat-messages')
  ?.addEventListener('click', event =>
    this.handleNativeCrewMessageAction(event)
  );

document.getElementById('crew-native-chat-reply')
  ?.addEventListener('click', event =>
    this.handleNativeCrewMessageAction(event)
  );

document.getElementById('crew-native-chat-pinned')
  ?.addEventListener('click', event =>
    this.handleNativeCrewMessageAction(event)
  );
      
	 const modeSelect = modal.querySelector('#crew-detail-recruitment-mode');
      const evidenceSettings = modal.querySelector('#crew-detail-evidence-settings');

      modeSelect.value = mode;

      modal.querySelector('#crew-detail-require-portfolio').checked =
        Boolean(recruitmentConfig.require_portfolio);
      modal.querySelector('#crew-detail-require-work').checked =
        Boolean(recruitmentConfig.require_work_sample);
      modal.querySelector('#crew-detail-require-certificate').checked =
        Boolean(recruitmentConfig.require_certificate);
      modal.querySelector('#crew-detail-require-video').checked =
        Boolean(recruitmentConfig.require_video_intro);

      const updateEvidenceVisibility = () => {
        evidenceSettings.style.display =
          modeSelect.value === 'application' ? 'grid' : 'none';
      };

      modeSelect.addEventListener('change', updateEvidenceVisibility);
      updateEvidenceVisibility();

      modal.querySelector('#crew-detail-invite-form')
        ?.addEventListener('submit', event => {
          event.preventDefault();
          this.inviteCrewMember(crewId, modal);
        });

      modal.querySelector('#crew-recruitment-form')
        ?.addEventListener('submit', event => {
          event.preventDefault();
          this.saveCrewRecruitment(crewId, modal);
        });

      // The API authorizes this request using manage_join_requests.
      // If the user lacks that permission, keep the management panel hidden.
      try {
        const pendingResult = await AURUM.CrewAPI.getPendingJoinRequests(crewId);

        if (!modal.isConnected) return;

        const requests = Array.isArray(pendingResult?.requests)
          ? pendingResult.requests
          : [];

        modal.querySelector('#crew-recruitment-management').style.display = 'block';
        this.renderPendingApplications(crewId, requests, modal);
      } catch {
        // Not authorized to manage recruitment; ordinary crew members
        // still retain access to the member list and invitation form.
      }

    } catch (error) {
      AURUM.showToast(error.message || 'Could not open this crew.', 'error');
    }
  },

	
  async loadCrewGovernance(crewId, modal) {
    const container = modal.querySelector('#crew-governance-content');
    if (!container) return;

    try {
      const result = await AURUM.CrewAPI.getGovernanceWorkspace(crewId);
      if (!modal.isConnected) return;

      const workspace = result.workspace;
      const member = workspace.member;
      const permissions = workspace.permissions || [];
      const canManageRoles = permissions.includes('manage_roles');
		      const isCaptain = member.role === 'captain';

      let currentDelegations = [];

      if (isCaptain) {
        const delegationResult =
          await AURUM.CrewAPI.getRoleDelegations(crewId);

        currentDelegations = delegationResult.delegations || [];
      }

      const viceCaptainPermissions = [
        ['manage_invites', 'Manage crew invitations'],
        ['manage_join_requests', 'Review join requests'],
        ['remove_members', 'Remove crew members'],
        ['manage_crew_lock', 'Lock or unlock the crew'],
        ['edit_crew_rules', 'Edit crew rules'],
        ['moderate_discussions', 'Moderate discussions'],
        ['submit_work_proposals', 'Submit crew Work proposals'],
      ];

      const grantedPermissions = new Set(
        currentDelegations.map(item =>
          `${item.vice_captain_user_id}:${item.permission}`
        )
      );

      const permissionLabels = {
        view_treasury: 'View Crew Treasury',
        manage_treasury_reports: 'Manage Treasury Reports',
        initiate_crew_spend: 'Prepare Spending Requests',
        approve_crew_spend: 'Approve Spending Requests',
        cosign_crew_spend: 'Co-sign Spending Requests',
        veto_crew_spend: 'Veto Spending Requests',
        manage_members: 'Manage Members',
        manage_roles: 'Manage Officer Roles',
        manage_delegations: 'Manage Vice Captain Permissions',
        manage_crew_rules: 'Manage Crew Rules',
        view_governance_history: 'View Governance History',
        manage_recruitment: 'Manage Recruitment',
        moderate_discussions: 'Moderate Crew Discussions',
        report_crew_spend: 'Report a Financial Concern',
        manage_invites: 'Manage Crew Invitations',
        manage_join_requests: 'Review Join Requests',
        remove_members: 'Remove Crew Members',
        manage_crew_lock: 'Lock or Unlock Crew',
        edit_crew_rules: 'Edit Crew Rules',
        moderate_discussions: 'Moderate Crew Discussions',
        submit_work_proposals: 'Submit Crew Work Proposals'
      };

      const roleLabel = String(member.role || 'member')
        .replaceAll('_', ' ')
        .replace(/\b\w/g, letter => letter.toUpperCase());

      const permissionsHTML = permissions.length
        ? permissions.map(permission => `
            <span class="badge badge-muted">
              ${this.escape(permissionLabels[permission] || permission)}
            </span>
          `).join('')
        : '<p class="crew-detail-empty">No additional permissions are assigned.</p>';

      let appointmentHTML = '';

      if (workspace.pending_appointment) {
        const appointment = workspace.pending_appointment;

        appointmentHTML = `
          <div class="crew-review-card">
            <strong>Officer appointment awaiting your response</strong>
            <p>
              The Captain has invited you to serve as
              ${this.escape(String(appointment.role).replaceAll('_', ' '))}.
            </p>
            <div class="crew-review-actions">
              <button class="btn btn-primary btn-sm"
                id="crew-officer-appointment-accept"
                data-appointment-id="${this.escape(appointment.id)}">
                Accept Appointment
              </button>
              <button class="btn btn-outline btn-sm"
                id="crew-officer-appointment-decline"
                data-appointment-id="${this.escape(appointment.id)}">
                Decline
              </button>
            </div>
          </div>
        `;
      }

      let appointHTML = '';

      if (canManageRoles) {
        const eligibleMembers = (this.activeCrewMembers || [])
          .filter(item => item.role === 'member');

        appointHTML = `
          <div class="crew-detail-section">
            <h3>Appoint an Officer</h3>
            <p class="crew-detail-empty">
              An appointment only becomes active after the selected member accepts it.
            </p>

            <form id="crew-officer-appointment-form" class="crew-detail-form">
              <div class="input-group">
                <label class="input-label" for="crew-officer-target">
                  Select a crew member
                </label>
                <select class="input" id="crew-officer-target" required>
                  <option value="">Choose a member</option>
                  ${eligibleMembers.map(item => `
                    <option value="${this.escape(item.user_id)}">
                      ${this.escape(item.username || 'AURUM member')}
                    </option>
                  `).join('')}
                </select>
              </div>

              <div class="input-group">
                <label class="input-label" for="crew-officer-role">
                  Officer position
                </label>
                <select class="input" id="crew-officer-role" required>
                  <option value="vice_captain">Vice Captain</option>
                  <option value="moderator">Moderator</option>
                  <option value="treasurer">Treasurer</option>
                </select>
              </div>

              <button class="btn btn-primary" type="submit"
                id="crew-officer-appointment-submit">
                Send Appointment
              </button>
            </form>
          </div>
        `;
      }

		      let officerManagementHTML = '';

      if (isCaptain) {
        const officers = (this.activeCrewMembers || [])
          .filter(item =>
            ['vice_captain', 'moderator', 'treasurer'].includes(item.role)
          );

        officerManagementHTML = `
          <div class="crew-detail-section">
            <h3>Officer Management</h3>
            <p class="crew-detail-empty">
              Manage appointed officers and their responsibilities.
              Removing an officer returns them to ordinary membership.
            </p>

            ${
              officers.length
                ? officers.map(officer => {
                    const officerRole = String(officer.role)
                      .replaceAll('_', ' ');

                    const delegationControls =
                      officer.role === 'vice_captain'
                        ? `
                          <div class="crew-detail-section">
                            <strong>Delegated permissions</strong>

                            ${viceCaptainPermissions.map(([permission, label]) => {
                              const checked = grantedPermissions.has(
                                `${officer.user_id}:${permission}`
                              );

                              return `
                                <label class="input-group">
                                  <span>
                                    <input
                                      type="checkbox"
                                      data-vc-permission="${this.escape(permission)}"
                                      data-vc-user="${this.escape(officer.user_id)}"
                                      ${checked ? 'checked' : ''}
                                    >
                                    ${this.escape(label)}
                                  </span>
                                </label>
                              `;
                            }).join('')}
                          </div>
                        `
                        : '';

                    return `
                      <article class="crew-review-card">
                        <div class="crew-card-top">
                          <strong>
                            ${this.escape(officer.username || 'Crew officer')}
                          </strong>
                          <span class="badge badge-muted">
                            ${this.escape(officerRole)}
                          </span>
                        </div>

                        ${delegationControls}

                        <button
                          type="button"
                          class="btn btn-outline btn-sm"
                          data-remove-officer="${this.escape(officer.user_id)}"
                          data-officer-name="${this.escape(officer.username || 'this officer')}"
                        >
                          Remove Officer Role
                        </button>
                      </article>
                    `;
                  }).join('')
                : '<p class="crew-detail-empty">No officers have been appointed yet.</p>'
            }
          </div>
        `;
      }

      const historyHTML = `
        <div class="crew-detail-section">
          <h3>Recent Governance Activity</h3>
          <div id="crew-governance-history">
            <p class="crew-detail-empty">Loading governance history...</p>
          </div>
        </div>
      `;

      container.innerHTML = `
        <div class="crew-card-meta">
          <span class="badge badge-muted">${this.escape(roleLabel)}</span>
        </div>

        <p class="crew-detail-empty">
          Your role-based tools and responsibilities are shown below.
        </p>

        <div class="crew-card-meta">
          ${permissionsHTML}
        </div>

        ${appointmentHTML}
        ${appointHTML}
        ${officerManagementHTML}
        ${historyHTML}
      `;

      const acceptButton = container.querySelector(
        '#crew-officer-appointment-accept'
      );

      const declineButton = container.querySelector(
        '#crew-officer-appointment-decline'
      );

      acceptButton?.addEventListener('click', () => {
        this.respondToOfficerAppointment(
          acceptButton.dataset.appointmentId,
          true,
          crewId,
          modal,
          acceptButton
        );
      });

      declineButton?.addEventListener('click', () => {
        this.respondToOfficerAppointment(
          declineButton.dataset.appointmentId,
          false,
          crewId,
          modal,
          declineButton
        );
      });

      container.querySelector('#crew-officer-appointment-form')
        ?.addEventListener('submit', event => {
          event.preventDefault();
          this.proposeOfficerAppointment(crewId, modal);
        });

		      container.querySelectorAll('[data-vc-permission]')
        .forEach(checkbox => {
          checkbox.addEventListener('change', async () => {
            const targetUserId = checkbox.dataset.vcUser;
            const permission = checkbox.dataset.vcPermission;
            const shouldGrant = checkbox.checked;

            checkbox.disabled = true;

            try {
              if (shouldGrant) {
                await AURUM.CrewAPI.grantRoleDelegation(
                  crewId,
                  targetUserId,
                  permission
                );
              } else {
                await AURUM.CrewAPI.revokeRoleDelegation(
                  crewId,
                  targetUserId,
                  permission
                );
              }

              AURUM.showToast(
                shouldGrant
                  ? 'Vice Captain permission granted.'
                  : 'Vice Captain permission revoked.',
                'gold'
              );

              await this.openCrewDetail(crewId);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not update this permission.',
                'error'
              );

              checkbox.checked = !shouldGrant;
              checkbox.disabled = false;
            }
          });
        });

      container.querySelectorAll('[data-remove-officer]')
        .forEach(button => {
          button.addEventListener('click', async () => {
            const targetUserId = button.dataset.removeOfficer;
            const officerName = button.dataset.officerName || 'this officer';

            if (!confirm(
              `Remove the officer role from ${officerName}? They will remain a crew member.`
            )) {
              return;
            }

            button.disabled = true;
            button.textContent = 'Removing...';

            try {
              await AURUM.CrewAPI.removeOfficerRole(
                crewId,
                targetUserId
              );

              AURUM.showToast(
                'Officer role removed. The member remains in the crew.',
                'gold'
              );

              await this.openCrewDetail(crewId);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not remove the officer role.',
                'error'
              );

              button.disabled = false;
              button.textContent = 'Remove Officer Role';
            }
          });
        });

      await this.loadCrewGovernanceHistory(crewId, modal);
    } catch (error) {
      if (!modal.isConnected) return;

      container.innerHTML = `
        <p class="crew-detail-empty">
          ${this.escape(error.message || 'Governance workspace is unavailable.')}
        </p>
      `;
    }
  },

	
  formatTreasuryAmount(minorUnits, currencyCode, exponent = 2) {
    const amount = Number(minorUnits || 0) / (10 ** Number(exponent || 0));

    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: currencyCode,
        minimumFractionDigits: Number(exponent || 0),
        maximumFractionDigits: Number(exponent || 0),
      }).format(amount);
    } catch {
      return `${currencyCode} ${amount.toFixed(Number(exponent || 0))}`;
    }
  },

  async loadCrewTreasury(crewId, modal) {
    const container = modal.querySelector('#crew-treasury-content');
    if (!container) return;

    try {
      const workspaceResult = await AURUM.CrewAPI.getGovernanceWorkspace(crewId);
      if (!modal.isConnected) return;

      const workspace = workspaceResult.workspace;
      const member = workspace.member;
      const permissions = workspace.permissions || [];

      if (!permissions.includes('view_treasury')) {
        container.innerHTML = `
          <p class="crew-detail-empty">
            You do not currently have permission to view this Treasury.
          </p>
        `;
        return;
      }

            const [treasuryResult, auditResult, crewResult] = await Promise.all([
        AURUM.CrewAPI.getTreasury(crewId),
        AURUM.CrewAPI.getTreasuryAuditHistory(crewId, 50),
        AURUM.CrewAPI.getCrew(crewId),
      ]);

      if (!modal.isConnected) return;

      const treasury = treasuryResult.treasury || {};
      const balances = treasury.balances || [];
      const requests = treasury.spend_requests || [];
	  const distributions = treasury.distributions || [];
	  const contributions = treasury.contributions || [];
      const auditEvents = auditResult.events || [];
	             const crew = crewResult.crew || {};
      const crewMembers = crew.members || [];

      const currentUserId = String(member.user_id);
      const currentRole = member.role;

      const canManageTreasury =
        ['captain', 'treasurer'].includes(currentRole) &&
        !treasury.is_frozen;

      const memberOptions = crewMembers.map(person => `
        <option value="${this.escape(person.user_id || person.id)}">
          ${this.escape(person.username || 'Crew member')}
        </option>
      `).join('');

      const subscriptionFrequencies = [
        'weekly',
        'monthly',
        'quarterly',
        'yearly',
      ];

      const subscriptionStatusLabels = {
        active: 'Active',
        paused: 'Paused',
        cancelled: 'Cancelled',
      };

      const assetStatusLabels = {
        active: 'Active',
        under_maintenance: 'Under maintenance',
        lost: 'Lost',
        retired: 'Retired',
        disposed: 'Disposed',
      };

      const canInitiate = permissions.includes('initiate_crew_spend');
      const canCosign = permissions.includes('cosign_crew_spend');
      const canVeto = permissions.includes('veto_crew_spend');

      const balancesHTML = balances.length
        ? balances.map(balance => `
            <article class="crew-review-card">
              <div class="crew-card-top">
                <strong>${this.escape(balance.currency_code)}</strong>
                <span class="badge badge-muted">Separate balance</span>
              </div>
              <p>
                Available:
                <strong>
                  ${this.escape(this.formatTreasuryAmount(
                    balance.available_minor,
                    balance.currency_code,
                    balance.minor_unit_exponent
                  ))}
                </strong>
              </p>
              <p>
                Reserved:
                <strong>
                  ${this.escape(this.formatTreasuryAmount(
                    balance.held_minor,
                    balance.currency_code,
                    balance.minor_unit_exponent
                  ))}
                </strong>
              </p>
            </article>
          `).join('')
        : `
          <p class="crew-detail-empty">
            No launch currencies are currently enabled for Treasury operations.
          </p>
        `;

      const statusLabels = {
        pending_approval: 'Awaiting independent approval',
        pending_cosign: 'Awaiting Moderator co-signatures',
        approved: 'Approved — funds reserved, not yet paid',
        releasing: 'Processing reservation release',
        rejected: 'Rejected',
        cancelled: 'Cancelled',
      };

      const requestHTML = requests.length
        ? requests.map(request => {
            const exponent = balances.find(
              item => item.currency_code === request.currency_code
            )?.minor_unit_exponent ?? 2;

            const amount = this.formatTreasuryAmount(
              request.amount_minor,
              request.currency_code,
              exponent
            );

            const isRequester =
  String(request.requested_by_user_id) === currentUserId;
            const isDesignatedApprover =
              String(request.independent_approver_user_id) === currentUserId;

            const isPending = [
              'pending_approval',
              'pending_cosign',
            ].includes(request.status);

            let actionsHTML = '';

            if (
              isPending &&
              isDesignatedApprover &&
              !isRequester
            ) {
              actionsHTML += `
                <button class="btn btn-primary btn-sm"
                  data-treasury-approve="${this.escape(request.id)}">
                  Approve
                </button>
              `;
            }

            if (
              isPending &&
              canCosign &&
              currentRole === 'moderator' &&
              !isRequester
            ) {
              actionsHTML += `
                <button class="btn btn-primary btn-sm"
                  data-treasury-cosign="${this.escape(request.id)}">
                  Co-sign
                </button>
              `;
            }

            if (
              isPending &&
              canVeto &&
              currentRole === 'moderator' &&
              !isRequester
            ) {
              actionsHTML += `
                <button class="btn btn-outline btn-sm"
                  data-treasury-veto="${this.escape(request.id)}">
                  Veto
                </button>
              `;
            }

            return `
              <article class="crew-review-card">
                <div class="crew-card-top">
                  <strong>${this.escape(amount)}</strong>
                  <span class="badge badge-muted">
                    ${this.escape(statusLabels[request.status] || request.status)}
                  </span>
                </div>

                <p>${this.escape(request.reason)}</p>

                <p class="crew-detail-empty">
                  Requested by ${this.escape(request.requested_by_username || 'Crew member')}
                  (${this.escape(request.requested_by_role || 'member')})
                </p>

                <p class="crew-detail-empty">
                  Independent approver:
                  ${this.escape(request.approver_username || 'Assigned officer')}
                </p>

                <p class="crew-detail-empty">
                  Moderator co-signatures:
                  ${Number(request.cosigns_received || 0)}
                  / ${Number(request.required_cosigns || 0)}
                </p>

                <div class="crew-review-actions">
                  ${actionsHTML || `
                    <span class="crew-detail-empty">
                      No action required from your role.
                    </span>
                  `}
                </div>
              </article>
            `;
          }).join('')
        : `
          <p class="crew-detail-empty">
            No Treasury spending requests have been submitted.
          </p>
        `;

      const currencyOptions = balances.map(balance => `
  <option
    value="${this.escape(balance.currency_code)}"
    data-exponent="${Number(balance.minor_unit_exponent || 0)}"
    data-available-minor="${Number(balance.available_minor || 0)}"
  >
    ${this.escape(balance.currency_code)}
  </option>
`).join('');

		      // --------------------------------------------------
      // CREW MEMBER TREASURY CONTRIBUTION FORM
      // --------------------------------------------------

      const contributionFormHTML =
        balances.length && !treasury.is_frozen
          ? `
            <form
              id="crew-treasury-contribution-form"
              class="crew-detail-form"
            >

              <h4>Contribute to Crew Treasury</h4>

              <p class="crew-detail-empty">
                Support your Crew by contributing directly
                from your personal AURUM wallet.
                Contributions are transferred into the
                Crew's available Treasury balance.
              </p>

              <label class="input-label">
                Settlement currency
              </label>

              <select
                class="input"
                name="currency_code"
                required
              >
                ${currencyOptions}
              </select>

              <label class="input-label">
                Contribution amount
              </label>

              <input
                class="input"
                type="number"
                name="amount"
                min="1"
step="1"
placeholder="Enter contribution amount"
required
              />

              <p class="crew-detail-empty">
                The amount will be deducted from your
                personal available wallet and credited
                to your Crew Treasury in the same currency.
                No currency conversion or additional
                contribution fee applies.
              </p>

              <button
                class="btn btn-primary"
                type="submit"
              >
                Contribute to Treasury
              </button>

            </form>
          `
          : `
            <p class="crew-detail-empty">
              Contributions are unavailable while the
              Treasury is frozen or no launch currencies
              are enabled.
            </p>
          `;

            const requestFormHTML =
        canInitiate && balances.length && !treasury.is_frozen
          ? `
            <div class="crew-detail-section">

              <h3>Prepare a Spending Request</h3>

              <p class="crew-detail-empty">
                Requests require independent approval and the required
                Moderator co-signatures. Submitting a request reserves
                the funds; it does not pay a recipient.
              </p>

              <form id="crew-treasury-request-form"
                class="crew-detail-form">

                <div class="input-group">
                  <label class="input-label"
                    for="crew-treasury-currency">
                    Settlement currency
                  </label>

                  <select class="input"
                    id="crew-treasury-currency"
                    required>
                    ${currencyOptions}
                  </select>
                </div>

                <div class="input-group">
                  <label class="input-label"
                    for="crew-treasury-amount">
                    Amount
                  </label>

                  <input class="input"
                    id="crew-treasury-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    placeholder="Enter amount"
                    required />
                </div>

                <div class="input-group">
                  <label class="input-label"
                    for="crew-treasury-category">
                    Spending category
                  </label>

                  <select class="input"
                    id="crew-treasury-category"
                    required>

                    <option value="operations">Operations</option>
                    <option value="software_subscriptions">
                      Software subscriptions
                    </option>
                    <option value="equipment_assets">
                      Equipment and assets
                    </option>
                    <option value="project_expenses">
                      Project expenses
                    </option>
                    <option value="training_development">
                      Training and development
                    </option>
                    <option value="emergency">Emergency</option>

                  </select>
                </div>

                <div class="input-group">
                  <label class="input-label"
                    for="crew-treasury-purchaser">
                    Designated purchaser
                  </label>

                  <select class="input"
                    id="crew-treasury-purchaser"
                    required>

                    <option value="">
                      Select the Crew member who will make the purchase
                    </option>

                    ${memberOptions}

                  </select>
                </div>

                <div class="input-group">
                  <label class="input-label"
                    for="crew-treasury-reason">
                    Reason for spending
                  </label>

                  <textarea class="input"
                    id="crew-treasury-reason"
                    rows="3"
                    maxlength="1000"
                    placeholder="Explain what the Crew needs the funds for..."
                    required></textarea>
                </div>

                <button class="btn btn-primary"
                  type="submit"
                  id="crew-treasury-request-submit">
                  Submit Spending Request
                </button>

              </form>
            </div>
          `
          : '';

		      const distributionHistoryHTML = distributions.length
        ? distributions.map(distribution => {
            const exponent = balances.find(
              item => item.currency_code === distribution.currency_code
            )?.minor_unit_exponent ?? 2;

            const recipientHTML = (distribution.allocations || [])
              .map(allocation => `
                <p>
                  ${this.escape(allocation.recipient_username || 'Crew member')}:
                  <strong>
                    ${this.escape(this.formatTreasuryAmount(
                      allocation.amount_minor,
                      allocation.currency_code,
                      exponent
                    ))}
                  </strong>
                </p>
              `).join('');

            const canApprove =
              distribution.status === 'pending_approval' &&
              String(distribution.independent_approver_user_id) === currentUserId &&
              String(distribution.requested_by_user_id) !== currentUserId;

            return `
              <article class="crew-review-card">
                <div class="crew-card-top">
                  <strong>
                    ${this.escape(this.formatTreasuryAmount(
                      distribution.total_amount_minor,
                      distribution.currency_code,
                      exponent
                    ))}
                  </strong>
                  <span class="badge badge-muted">
                    ${this.escape(distribution.status)}
                  </span>
                </div>

                <p>${this.escape(distribution.reason)}</p>

                <p class="crew-detail-empty">
                  Prepared by:
                  ${this.escape(distribution.requester_username || 'Crew officer')}
                </p>

                <p class="crew-detail-empty">
                  Independent approver:
                  ${this.escape(distribution.approver_username || 'Crew officer')}
                </p>

                <div>${recipientHTML}</div>

                ${distribution.distribution_transaction_id ? `
                  <p class="crew-detail-empty">
                    Transaction reference:
                    ${this.escape(distribution.distribution_transaction_id)}
                  </p>
                ` : ''}

                ${canApprove ? `
                  <button class="btn btn-primary btn-sm"
                    data-earnings-distribution-approve="${this.escape(distribution.id)}">
                    Approve and Pay Members
                  </button>
                ` : ''}
              </article>
            `;
          }).join('')
        : `
          <p class="crew-detail-empty">
            No earnings distributions have been created.
          </p>
        `;

      const distributionFormHTML =
  canManageTreasury && balances.length && !treasury.is_frozen
    ? `
      <form id="crew-earnings-distribution-form"
        class="crew-detail-form">

        <h3>Allocate Crew Earnings</h3>

        <p class="crew-detail-empty">
          Allocate available Crew earnings to active members.
          A different Captain or Treasurer must approve before
          actual wallet payments are made.
        </p>

        <label class="input-label">Settlement currency</label>

        <select class="input" name="currency_code" required>
          ${currencyOptions}
        </select>

        <label class="input-label">Distribution reason</label>

        <textarea class="input"
          name="reason"
          maxlength="1000"
          rows="3"
          placeholder="Describe the earnings being distributed"
          required></textarea>

        <h4>Member allocations</h4>

        ${crewMembers.map(person => `
          <div class="input-group">
            <label class="input-label">
              ${this.escape(person.username || 'Crew member')}
            </label>

            <input class="input"
              type="number"
              min="0"
              step="0.01"
              data-distribution-recipient="${this.escape(person.user_id || person.id)}"
              placeholder="Enter allocation (optional)" />
          </div>
        `).join('')}

        <div class="crew-detail-section">
          <p id="crew-distribution-total">
            Total allocation: 0
          </p>

          <p id="crew-distribution-remaining">
            Remaining Treasury balance: 0
          </p>

          <p id="crew-distribution-balance-warning"
            class="crew-detail-empty"
            role="alert"
            aria-live="polite">
          </p>
        </div>

        <button class="btn btn-primary" type="submit">
          Submit for Independent Approval
        </button>

      </form>
    `
    : '';

		      // --------------------------------------------------
      // CREW TREASURY CONTRIBUTION HISTORY
      // --------------------------------------------------

      const contributionHistoryHTML = contributions.length
        ? contributions.map(contribution => {
            const exponent = balances.find(
              item =>
                item.currency_code === contribution.currency_code
            )?.minor_unit_exponent ?? 2;

            return `
              <article class="crew-review-card">

                <div class="crew-card-top">

                  <strong>
                    ${this.escape(
                      this.formatTreasuryAmount(
                        contribution.amount_minor,
                        contribution.currency_code,
                        exponent
                      )
                    )}
                  </strong>

                  <span class="badge badge-muted">
                    ${this.escape(contribution.status)}
                  </span>

                </div>

                <p>
                  Contributed by:
                  <strong>
                    ${this.escape(
                      contribution.contributor_username ||
                      'Crew member'
                    )}
                  </strong>
                </p>

                <p class="crew-detail-empty">
                  Currency:
                  ${this.escape(contribution.currency_code)}
                </p>

                <p class="crew-detail-empty">
                  Transaction reference:
                  ${this.escape(contribution.transaction_id)}
                </p>

                <small class="crew-field-hint">
                  ${this.escape(
                    new Date(
                      contribution.created_at
                    ).toLocaleString()
                  )}
                </small>

              </article>
            `;
          }).join('')
        : `
          <p class="crew-detail-empty">
            No member contributions have been recorded yet.
          </p>
        `;

      const legacyHTML = treasury.legacy_reconciliation
        ? `
          <div class="crew-detail-section">
            <h3>Legacy Wallet Reconciliation</h3>
            <p class="crew-detail-empty">
              Previous USD wallet records are preserved for reconciliation.
              They are not included in the new ledger balances.
            </p>
            <span class="badge badge-muted">
              ${this.escape(treasury.legacy_reconciliation.status || 'Pending reconciliation')}
            </span>
          </div>
        `
        : '';

      const auditLabels = {
        spend_request_created: 'Spending request submitted',
        spend_request_independently_approved: 'Independent approval recorded',
        spend_request_moderator_cosigned: 'Moderator co-signature recorded',
        spend_reservation_release_started: 'Reservation release started',
        spend_reservation_released: 'Reserved funds released',
      };

      const auditHTML = auditEvents.length
        ? auditEvents.map(event => `
            <article class="crew-review-card">
              <strong>
                ${this.escape(auditLabels[event.event_type] || event.event_type)}
              </strong>
              <p>
                ${this.escape(event.actor_username || 'Crew member')}
              </p>
              <small class="crew-field-hint">
                ${this.escape(new Date(event.created_at).toLocaleString())}
              </small>
            </article>
          `).join('')
        : `
          <p class="crew-detail-empty">
            No Treasury audit activity has been recorded yet.
          </p>
        `;

      // --------------------------------------------------
      // SHARED CREW SUBSCRIPTIONS
      // --------------------------------------------------

      const subscriptions = treasury.subscriptions || [];

      const subscriptionHTML = subscriptions.length
        ? subscriptions.map(subscription => {
            const exponent = balances.find(
              item => item.currency_code === subscription.currency_code
            )?.minor_unit_exponent ?? 2;

            const beneficiaries = subscription.beneficiaries || [];

            const beneficiaryNames = beneficiaries.length
              ? beneficiaries.map(person =>
                  this.escape(person.username || 'Crew member')
                ).join(', ')
              : 'No beneficiaries assigned';

            const beneficiaryOptions = crewMembers.map(person => {
              const userId = String(person.user_id || person.id);

              const selected = beneficiaries.some(
                beneficiary => String(beneficiary.user_id) === userId
              );

              return `
                <option value="${this.escape(userId)}"
                  ${selected ? 'selected' : ''}>
                  ${this.escape(person.username || 'Crew member')}
                </option>
              `;
            }).join('');

            const renewalDate = subscription.renewal_date || '';

            const managementHTML = canManageTreasury &&
              subscription.status !== 'cancelled'
              ? `
                <form class="crew-detail-form"
                  data-subscription-update="${this.escape(subscription.id)}">

                  <label class="input-label">Renewal date</label>
                  <input class="input"
                    type="date"
                    name="renewal_date"
                    value="${this.escape(renewalDate)}"
                    required />

                  <label class="input-label">Subscription status</label>
                  <select class="input" name="status">
                    ${Object.entries(subscriptionStatusLabels).map(
                      ([value, label]) => `
                        <option value="${value}"
                          ${subscription.status === value ? 'selected' : ''}>
                          ${label}
                        </option>
                      `
                    ).join('')}
                  </select>

                  <label class="input-label">Beneficiary members</label>
                  <select class="input"
                    name="beneficiary_user_ids"
                    multiple
                    size="4">
                    ${beneficiaryOptions}
                  </select>

                  <small class="crew-field-hint">
                    Hold Ctrl or use your device's selection controls
                    to select multiple members.
                  </small>

                  <button class="btn btn-primary btn-sm" type="submit">
                    Save Subscription
                  </button>
                </form>
              `
              : '';

            return `
              <article class="crew-review-card">
                <div class="crew-card-top">
                  <strong>${this.escape(subscription.name)}</strong>
                  <span class="badge badge-muted">
                    ${this.escape(
                      subscriptionStatusLabels[subscription.status] ||
                      subscription.status
                    )}
                  </span>
                </div>

                <p>
                  Provider:
                  ${this.escape(subscription.provider_name || 'Not specified')}
                </p>

                <p>
                  Cost:
                  <strong>
                    ${this.escape(this.formatTreasuryAmount(
                      subscription.amount_minor,
                      subscription.currency_code,
                      exponent
                    ))}
                  </strong>
                  / ${this.escape(subscription.billing_frequency)}
                </p>

                <p>
                  Administrator:
                  ${this.escape(
                    subscription.administrator_username || 'Unassigned'
                  )}
                </p>

                <p>
                  Next renewal:
                  <strong>${this.escape(renewalDate || 'Not scheduled')}</strong>
                </p>

                <p>
                  Beneficiaries:
                  ${beneficiaryNames}
                </p>

                ${subscription.notes ? `
                  <p>${this.escape(subscription.notes)}</p>
                ` : ''}

                ${managementHTML}
              </article>
            `;
          }).join('')
        : `
          <p class="crew-detail-empty">
            No shared Crew subscriptions have been registered.
          </p>
        `;

      const subscriptionFormHTML = canManageTreasury
        ? `
          <form id="crew-subscription-create-form"
            class="crew-detail-form">

            <h4>Register a Shared Subscription</h4>

            <label class="input-label">Subscription name</label>
            <input class="input" name="name"
              maxlength="150"
              placeholder="e.g. Crew ChatGPT Subscription"
              required />

            <label class="input-label">Provider</label>
            <input class="input" name="provider_name"
              maxlength="150"
              placeholder="e.g. OpenAI" />

            <label class="input-label">Administrator</label>
            <select class="input" name="administrator_user_id" required>
              <option value="">Select administrator</option>
              ${memberOptions}
            </select>

            <label class="input-label">Settlement currency</label>
            <select class="input" name="currency_code" required>
              ${balances.map(balance => `
                <option value="${this.escape(balance.currency_code)}">
                  ${this.escape(balance.currency_code)}
                </option>
              `).join('')}
            </select>

            <label class="input-label">Subscription cost</label>
            <input class="input" name="amount"
              type="number" min="0.01" step="0.01"
              placeholder="Enter subscription cost"
              required />

            <label class="input-label">Billing frequency</label>
            <select class="input" name="billing_frequency" required>
              ${subscriptionFrequencies.map(frequency => `
                <option value="${frequency}">${frequency}</option>
              `).join('')}
            </select>

            <label class="input-label">Next renewal date</label>
            <input class="input" name="renewal_date"
              type="date" required />

            <label class="input-label">Beneficiary members</label>
            <select class="input"
              name="beneficiary_user_ids"
              multiple
              size="4">
              ${memberOptions}
            </select>

            <label class="input-label">Notes</label>
            <textarea class="input" name="notes"
              rows="3" maxlength="2000"
              placeholder="Explain what this subscription provides"></textarea>

            <button class="btn btn-primary" type="submit">
              Register Subscription
            </button>
          </form>
        `
        : '';

		      // --------------------------------------------------
      // CREW ASSET REGISTER
      // --------------------------------------------------

      const assets = treasury.assets || [];
      const custodyHistory = treasury.asset_custody_history || [];

      const assetFormHTML =
        canManageTreasury && balances.length
          ? `
            <form id="crew-asset-create-form"
              class="crew-detail-form">

              <h4>Register Crew Asset</h4>

              <label class="input-label">Asset name</label>
              <input class="input"
                name="name"
                maxlength="150"
                placeholder="e.g. Crew Development Laptop"
                required />

              <label class="input-label">Description</label>
              <textarea class="input"
                name="description"
                rows="3"
                maxlength="2000"
                placeholder="Describe the asset"></textarea>

              <label class="input-label">Category</label>
              <input class="input"
                name="category"
                maxlength="80"
                value="equipment"
                required />

              <label class="input-label">Purchase currency</label>
              <select class="input"
                name="currency_code"
                required>
                ${currencyOptions}
              </select>

              <label class="input-label">Purchase amount</label>
              <input class="input"
                name="purchase_amount"
                type="number"
                min="0"
                step="0.01"
                placeholder="Optional" />

              <label class="input-label">Purchase date</label>
              <input class="input"
                name="purchased_at"
                type="date" />

              <label class="input-label">Initial custodian</label>
              <select class="input"
                name="custodian_user_id">
                <option value="">No custodian assigned</option>
                ${memberOptions}
              </select>

              <button class="btn btn-primary" type="submit">
                Register Asset
              </button>
            </form>
          `
          : '';

      const assetHTML = assets.length
        ? assets.map(asset => {
            const exponent = balances.find(
              balance =>
                balance.currency_code === asset.currency_code
            )?.minor_unit_exponent ?? 2;

            const purchaseAmount =
              Number(asset.purchase_amount_minor || 0) > 0
                ? this.formatTreasuryAmount(
                    asset.purchase_amount_minor,
                    asset.currency_code,
                    exponent
                  )
                : 'Not recorded';

            const custodianOptions = crewMembers.map(person => {
              const userId = String(person.user_id);

              return `
                <option value="${this.escape(userId)}"
                  ${String(asset.custodian_user_id || '') === userId
                    ? 'selected'
                    : ''}>
                  ${this.escape(person.username || 'Crew member')}
                </option>
              `;
            }).join('');

            const updateHTML =
              canManageTreasury && asset.status !== 'disposed'
                ? `
                  <form class="crew-detail-form"
                    data-asset-update="${this.escape(asset.id)}">

                    <label class="input-label">Asset status</label>
                    <select class="input" name="status">
                      ${Object.entries(assetStatusLabels).map(
                        ([value, label]) => `
                          <option value="${value}"
                            ${asset.status === value ? 'selected' : ''}>
                            ${label}
                          </option>
                        `
                      ).join('')}
                    </select>

                    <label class="input-label">Assigned custodian</label>
                    <select class="input" name="custodian_user_id">
                      <option value="">Unassigned</option>
                      ${custodianOptions}
                    </select>

                    <label class="input-label">
                      Reason for custody change
                    </label>
                    <input class="input"
                      name="custody_reason"
                      maxlength="500"
                      placeholder="Explain the reassignment if applicable" />

                    <button class="btn btn-primary btn-sm"
                      type="submit">
                      Update Asset
                    </button>
                  </form>
                `
                : '';

            return `
              <article class="crew-review-card">

                <div class="crew-card-top">
                  <strong>${this.escape(asset.name)}</strong>

                  <span class="badge badge-muted">
                    ${this.escape(
                      assetStatusLabels[asset.status] || asset.status
                    )}
                  </span>
                </div>

                <p>
                  Category:
                  ${this.escape(asset.category || 'Uncategorised')}
                </p>

                <p>
                  Purchase value:
                  <strong>${this.escape(purchaseAmount)}</strong>
                </p>

                <p>
                  Purchase date:
                  ${this.escape(asset.purchased_at || 'Not recorded')}
                </p>

                <p>
                  Current custodian:
                  ${this.escape(
                    asset.custodian_username || 'Unassigned'
                  )}
                </p>

                ${asset.description ? `
                  <p>${this.escape(asset.description)}</p>
                ` : ''}

                ${updateHTML}

              </article>
            `;
          }).join('')
        : `
          <p class="crew-detail-empty">
            No Crew assets have been registered yet.
          </p>
        `;

      const custodyHistoryHTML = custodyHistory.length
        ? custodyHistory.map(history => `
            <article class="crew-review-card">

              <strong>
                ${this.escape(
                  history.previous_custodian_username || 'Unassigned'
                )}
                →
                ${this.escape(
                  history.new_custodian_username || 'Unassigned'
                )}
              </strong>

              <p>
                Asset ID:
                ${this.escape(history.asset_id)}
              </p>

              <p>
                Changed by:
                ${this.escape(
                  history.changed_by_username || 'Crew officer'
                )}
              </p>

              ${history.reason ? `
                <p>${this.escape(history.reason)}</p>
              ` : ''}

              <small class="crew-field-hint">
                ${this.escape(
                  new Date(history.created_at).toLocaleString()
                )}
              </small>

            </article>
          `).join('')
        : `
          <p class="crew-detail-empty">
            No asset custody changes have been recorded.
          </p>
        `;
		
      container.innerHTML = `
        <p class="crew-detail-empty">
          Each currency has its own real ledger balance.
          No automatic currency conversion is performed.
        </p>

        ${treasury.is_frozen ? `
          <p class="crew-detail-empty">
            Treasury operations are currently restricted because this crew is frozen.
          </p>
        ` : ''}

                <div class="crew-detail-section">
          <h3>Currency Balances</h3>
          ${balancesHTML}
        </div>

        <div class="crew-detail-section">

          <h3>Crew Member Contributions</h3>

          ${contributionFormHTML}

          <h4>Contribution History</h4>

          ${contributionHistoryHTML}

        </div>

                ${requestFormHTML}

        <div class="crew-detail-section">
          <h3>Spending Requests</h3>
          ${requestHTML}
        </div>

        <div class="crew-detail-section">
          <h3>Crew Earnings Distribution</h3>
          ${distributionFormHTML}
          ${distributionHistoryHTML}
        </div>

		        <div class="crew-detail-section">
          <h3>Shared Crew Subscriptions</h3>

          <p class="crew-detail-empty">
            Track shared services, administrators, beneficiaries,
            subscription costs and renewal dates.
            Registration does not automatically charge Treasury.
          </p>

          ${subscriptionFormHTML}
          ${subscriptionHTML}
        </div>

        <div class="crew-detail-section">
          <h3>Crew Asset Register</h3>

          <p class="crew-detail-empty">
            Record equipment and other Crew-owned assets.
            Custodian assignment does not transfer asset ownership.
          </p>

          ${assetFormHTML}
          ${assetHTML}
        </div>

        <div class="crew-detail-section">
          <h3>Asset Custody History</h3>
          ${custodyHistoryHTML}
        </div>

        ${legacyHTML}

        <div class="crew-detail-section">
          <h3>Treasury Audit History</h3>
          ${auditHTML}
        </div>
      `;

		      // --------------------------------------------------
      // CREATE CREW TREASURY MEMBER CONTRIBUTION
      // --------------------------------------------------

      const contributionForm = container.querySelector(
        '#crew-treasury-contribution-form'
      );

		// Keep the contribution input aligned with the
// selected currency's actual minor-unit precision.

if (contributionForm) {
  const currencySelect = contributionForm.querySelector(
    '[name="currency_code"]'
  );

  const amountInput = contributionForm.querySelector(
    '[name="amount"]'
  );

  const updateContributionPrecision = () => {
    const selectedOption =
      currencySelect.selectedOptions[0];

    const exponent = Math.max(
      0,
      Math.min(
        3,
        Number(selectedOption?.dataset.exponent || 0)
      )
    );

    const minimumUnit = 1 / (10 ** exponent);

    amountInput.min = String(minimumUnit);
    amountInput.step = String(minimumUnit);
  };

  currencySelect.addEventListener(
    'change',
    updateContributionPrecision
  );

  updateContributionPrecision();
}

      contributionForm?.addEventListener(
        'submit',
        async event => {
          event.preventDefault();

          const form = event.currentTarget;

          const currencyCode = form.querySelector(
            '[name="currency_code"]'
          ).value;

          const amount = form.querySelector(
            '[name="amount"]'
          ).value.trim();

          if (!amount || Number(amount) <= 0) {
            AURUM.showToast(
              'Enter a valid contribution amount.',
              'error'
            );
            return;
          }

          const confirmed = confirm(
            `Contribute ${amount} ${currencyCode} to this Crew's Treasury? This amount will be transferred from your personal AURUM wallet.`
          );

          if (!confirmed) return;

          const button = form.querySelector(
            'button[type="submit"]'
          );

          // Reuse the same key when retrying an identical
          // request after a network interruption.

          const requestSnapshot =
            `${currencyCode}:${amount}`;

          if (
            form.dataset.contributionSnapshot !==
            requestSnapshot
          ) {
            form.dataset.contributionSnapshot =
              requestSnapshot;

            form.dataset.contributionRequestKey =
              crypto.randomUUID();
          }

          const idempotencyKey =
            form.dataset.contributionRequestKey;

          button.disabled = true;
          button.textContent = 'Processing contribution...';

          try {
            await AURUM.CrewAPI.createTreasuryContribution(
              crewId,
              {
                currency_code: currencyCode,
                amount,
                idempotency_key: idempotencyKey,
              }
            );

            AURUM.showToast(
              'Contribution successful. Your Crew Treasury has been credited.',
              'gold'
            );

            await this.loadCrewTreasury(
              crewId,
              modal
            );

          } catch (error) {
            AURUM.showToast(
              error.message ||
              'Could not complete your contribution.',
              'error'
            );

            button.disabled = false;

            button.textContent =
              'Contribute to Treasury';
          }
        }
      );

	  // --------------------------------------------------
      // CREATE SHARED SUBSCRIPTION
      // --------------------------------------------------

      const subscriptionCreateForm = container.querySelector(
        '#crew-subscription-create-form'
      );

      subscriptionCreateForm?.addEventListener('submit', async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const data = new FormData(form);

        const beneficiaryIds = [
          ...form.querySelector('[name="beneficiary_user_ids"]').selectedOptions
        ].map(option => option.value);

        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = 'Registering...';

        try {
          await AURUM.CrewAPI.createCrewSubscription(crewId, {
            name: data.get('name'),
            provider_name: data.get('provider_name'),
            administrator_user_id: data.get('administrator_user_id'),
            currency_code: data.get('currency_code'),
            amount: data.get('amount'),
            billing_frequency: data.get('billing_frequency'),
            renewal_date: data.get('renewal_date'),
            beneficiary_user_ids: beneficiaryIds,
            notes: data.get('notes'),
          });

          AURUM.showToast('Shared subscription registered.', 'gold');
          await this.loadCrewTreasury(crewId, modal);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not register subscription.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Register Subscription';
        }
      });


      // --------------------------------------------------
      // UPDATE SUBSCRIPTION
      // --------------------------------------------------

      container.querySelectorAll('[data-subscription-update]')
        .forEach(form => {
          form.addEventListener('submit', async event => {
            event.preventDefault();

            const data = new FormData(form);

            const beneficiaryIds = [
              ...form.querySelector(
                '[name="beneficiary_user_ids"]'
              ).selectedOptions
            ].map(option => option.value);

            const button = form.querySelector('button[type="submit"]');
            button.disabled = true;
            button.textContent = 'Saving...';

            try {
              await AURUM.CrewAPI.updateCrewSubscription(
                form.dataset.subscriptionUpdate,
                {
                  renewal_date: data.get('renewal_date'),
                  status: data.get('status'),
                  beneficiary_user_ids: beneficiaryIds,
                }
              );

              AURUM.showToast('Subscription updated.', 'gold');
              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not update subscription.',
                'error'
              );

              button.disabled = false;
              button.textContent = 'Save Subscription';
            }
          });
        });


      // --------------------------------------------------
      // CREATE CREW ASSET
      // --------------------------------------------------

      const assetCreateForm = container.querySelector(
        '#crew-asset-create-form'
      );

      assetCreateForm?.addEventListener('submit', async event => {
        event.preventDefault();

        const form = event.currentTarget;
        const data = new FormData(form);

        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = 'Registering...';

        try {
          await AURUM.CrewAPI.createCrewAsset(crewId, {
            name: data.get('name'),
            description: data.get('description'),
            category: data.get('category'),
            currency_code: data.get('currency_code'),
            purchase_amount: data.get('purchase_amount'),
            purchased_at: data.get('purchased_at'),
            custodian_user_id: data.get('custodian_user_id') || null,
          });

          AURUM.showToast('Crew asset registered.', 'gold');
          await this.loadCrewTreasury(crewId, modal);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not register asset.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Register Asset';
        }
      });


      // --------------------------------------------------
      // UPDATE ASSET AND CUSTODIAN
      // --------------------------------------------------

      container.querySelectorAll('[data-asset-update]')
        .forEach(form => {
          form.addEventListener('submit', async event => {
            event.preventDefault();

            const data = new FormData(form);

            const button = form.querySelector('button[type="submit"]');
            button.disabled = true;
            button.textContent = 'Updating...';

            try {
              await AURUM.CrewAPI.updateCrewAsset(
                form.dataset.assetUpdate,
                {
                  status: data.get('status'),
                  custodian_user_id:
                    data.get('custodian_user_id') || null,
                  custody_reason: data.get('custody_reason') || '',
                }
              );

              AURUM.showToast('Crew asset updated.', 'gold');
              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not update asset.',
                'error'
              );

              button.disabled = false;
              button.textContent = 'Update Asset';
            }
          });
        });

		      const distributionForm = container.querySelector(
        '#crew-earnings-distribution-form'
      );

		      const distributionCurrencySelect =
        distributionForm?.querySelector('[name="currency_code"]');

      const distributionInputs =
        distributionForm?.querySelectorAll(
          '[data-distribution-recipient]'
        );

      const distributionTotalElement =
        distributionForm?.querySelector('#crew-distribution-total');

      const distributionRemainingElement =
        distributionForm?.querySelector('#crew-distribution-remaining');

      const distributionWarningElement =
        distributionForm?.querySelector('#crew-distribution-balance-warning');

      const getDistributionCurrencyDetails = () => {
        const option = distributionCurrencySelect
          ?.selectedOptions?.[0];

        return {
          currencyCode: option?.value || '',
          exponent: Number(option?.dataset.exponent || 0),
          availableMinor: BigInt(
            option?.dataset.availableMinor || '0'
          ),
        };
      };

      const parseDistributionAmount = (value, exponent) => {
        const normalized = String(value || '').trim();

        if (!normalized) return 0n;

        if (!/^\d+(\.\d+)?$/.test(normalized)) {
          throw new Error('Enter a valid positive amount.');
        }

        const [whole, fraction = ''] = normalized.split('.');

        if (fraction.length > exponent) {
          throw new Error(
            `This currency allows only ${exponent} decimal places.`
          );
        }

        const multiplier = 10n ** BigInt(exponent);

        const paddedFraction = fraction.padEnd(exponent, '0');

        return (
          BigInt(whole) * multiplier +
          BigInt(paddedFraction || '0')
        );
      };

      const formatDistributionAmount = (
        minorUnits,
        currencyCode,
        exponent
      ) => {
        const amount =
          Number(minorUnits) / (10 ** exponent);

        return new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: currencyCode,
          minimumFractionDigits: exponent,
          maximumFractionDigits: exponent,
        }).format(amount);
      };

      const updateDistributionSummary = () => {
        if (!distributionForm) return true;

        const {
          currencyCode,
          exponent,
          availableMinor,
        } = getDistributionCurrencyDetails();

        let totalMinor = 0n;
        let invalid = false;
        let errorMessage = '';

        distributionInputs.forEach(input => {
          input.step = String(1 / (10 ** exponent));

          try {
            const amountMinor = parseDistributionAmount(
              input.value,
              exponent
            );

            totalMinor += amountMinor;
          } catch (error) {
            invalid = true;
            errorMessage = error.message;
          }
        });

        const remainingMinor = availableMinor - totalMinor;

        distributionTotalElement.textContent =
          `Total allocation: ${formatDistributionAmount(
            totalMinor,
            currencyCode,
            exponent
          )}`;

        distributionRemainingElement.textContent =
          `Remaining Treasury balance: ${
            formatDistributionAmount(
              remainingMinor < 0n ? 0n : remainingMinor,
              currencyCode,
              exponent
            )
          }`;

        if (invalid) {
          distributionWarningElement.textContent = errorMessage;
          return false;
        }

        if (totalMinor > availableMinor) {
          distributionWarningElement.textContent =
            'Your total allocation exceeds the available Treasury balance.';
          return false;
        }

        distributionWarningElement.textContent = '';

        return true;
      };

      distributionInputs?.forEach(input => {
        input.addEventListener(
          'input',
          updateDistributionSummary
        );
      });

      distributionCurrencySelect?.addEventListener(
        'change',
        updateDistributionSummary
      );

      updateDistributionSummary();

      distributionForm?.addEventListener('submit', async event => {
        event.preventDefault();

        const form = event.currentTarget;
	 if (!updateDistributionSummary()) {
          AURUM.showToast(
            'Correct the allocation amounts before submitting.',
            'error'
          );
          return;
				  }
        const currencyCode = form.querySelector(
          '[name="currency_code"]'
        ).value;

        const reason = form.querySelector(
          '[name="reason"]'
        ).value.trim();

        const allocations = [
          ...form.querySelectorAll('[data-distribution-recipient]')
        ]
          .filter(input => input.value.trim() !== '')
          .map(input => ({
            user_id: input.dataset.distributionRecipient,
            amount: input.value.trim(),
          }));

        if (!allocations.length || !reason) {
          AURUM.showToast(
            'Enter a reason and at least one member allocation.',
            'error'
          );
          return;
        }

        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = 'Submitting...';

        try {
          await AURUM.CrewAPI.createEarningsDistribution(crewId, {
            currency_code: currencyCode,
            reason,
            allocations,
          });

          AURUM.showToast(
            'Distribution submitted for independent approval. Funds are reserved.',
            'gold'
          );

          await this.loadCrewTreasury(crewId, modal);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not submit the distribution.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Submit for Independent Approval';
        }
      });

      container.querySelectorAll('[data-earnings-distribution-approve]')
        .forEach(button => {
          button.addEventListener('click', async () => {
            if (!confirm(
              'Approve this distribution and credit the allocated amounts to each member’s actual wallet?'
            )) return;

            button.disabled = true;
            button.textContent = 'Processing payments...';

            try {
              await AURUM.CrewAPI.approveEarningsDistribution(
                button.dataset.earningsDistributionApprove
              );

              AURUM.showToast(
                'Distribution completed. Member wallets have been credited.',
                'gold'
              );

              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Distribution approval failed.',
                'error'
              );

              button.disabled = false;
              button.textContent = 'Approve and Pay Members';
            }
          });
        });
		
      const requestForm = container.querySelector(
        '#crew-treasury-request-form'
      );

      requestForm?.addEventListener('submit', async event => {
        event.preventDefault();

        const button = requestForm.querySelector(
          '#crew-treasury-request-submit'
        );

        const currencyCode = requestForm.querySelector(
          '#crew-treasury-currency'
        ).value;

        const amount = requestForm.querySelector(
          '#crew-treasury-amount'
        ).value;

        const reason = requestForm.querySelector(
          '#crew-treasury-reason'
        ).value.trim();

		const category = requestForm.querySelector(
          '#crew-treasury-category'
        ).value;

        const purchaserUserId = requestForm.querySelector(
          '#crew-treasury-purchaser'
        ).value;

                if (
          !amount ||
          Number(amount) <= 0 ||
          !reason ||
          !category ||
          !purchaserUserId
        ) {
          AURUM.showToast(
            'Complete the amount, category, purchaser and reason.',
            'error'
          );
          return;
        }

        button.disabled = true;
        button.textContent = 'Submitting...';

        try {
        await AURUM.CrewAPI.createSpendRequest(
            crewId,
            amount,
            currencyCode,
            reason,
            category,
            purchaserUserId
          );

          AURUM.showToast('Spending request submitted.', 'gold');
          await this.loadCrewTreasury(crewId, modal);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not submit the spending request.',
            'error'
          );
          button.disabled = false;
          button.textContent = 'Submit Spending Request';
        }
      });

      container.querySelectorAll('[data-treasury-approve]')
        .forEach(button => {
          button.addEventListener('click', async () => {
            if (!confirm('Approve this spending request?')) return;

            button.disabled = true;
            button.textContent = 'Approving...';

            try {
              await AURUM.CrewAPI.approveSpendRequest(
                button.dataset.treasuryApprove
              );

              AURUM.showToast('Independent approval recorded.', 'gold');
              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(error.message || 'Approval failed.', 'error');
              button.disabled = false;
              button.textContent = 'Approve';
            }
          });
        });

      container.querySelectorAll('[data-treasury-cosign]')
        .forEach(button => {
          button.addEventListener('click', async () => {
            if (!confirm('Co-sign this spending request?')) return;

            button.disabled = true;
            button.textContent = 'Recording...';

            try {
              await AURUM.CrewAPI.cosignSpendRequest(
                button.dataset.treasuryCosign
              );

              AURUM.showToast('Moderator co-signature recorded.', 'gold');
              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(error.message || 'Co-signature failed.', 'error');
              button.disabled = false;
              button.textContent = 'Co-sign';
            }
          });
        });

      container.querySelectorAll('[data-treasury-veto]')
        .forEach(button => {
          button.addEventListener('click', async () => {
            const reason = window.prompt(
              'Provide a reason for vetoing this spending request:'
            );

            if (!reason || !reason.trim()) return;

            button.disabled = true;
            button.textContent = 'Submitting...';

            try {
              await AURUM.CrewAPI.vetoSpendRequest(
                button.dataset.treasuryVeto,
                reason.trim()
              );

              AURUM.showToast('Spending request vetoed.', 'gold');
              await this.loadCrewTreasury(crewId, modal);
            } catch (error) {
              AURUM.showToast(error.message || 'Veto failed.', 'error');
              button.disabled = false;
              button.textContent = 'Veto';
            }
          });
        });

    } catch (error) {
      if (!modal.isConnected) return;

      container.innerHTML = `
        <p class="crew-detail-empty">
          ${this.escape(error.message || 'Treasury could not be loaded.')}
        </p>
      `;
    }
  },


  async loadCrewGovernanceHistory(crewId, modal) {
    const container = modal.querySelector('#crew-governance-history');
    if (!container) return;

    try {
      const result = await AURUM.CrewAPI.getGovernanceHistory(crewId, 20);
      if (!modal.isConnected) return;

      const events = result.events || [];

      if (!events.length) {
        container.innerHTML = `
          <p class="crew-detail-empty">
            No governance activity has been recorded yet.
          </p>
        `;
        return;
      }

            const labels = {
        officer_appointment_proposed: 'Officer appointment proposed',
        officer_appointment_accepted: 'Officer appointment accepted',
        officer_appointment_declined: 'Officer appointment declined',
        officer_role_removed: 'Officer role removed',
        officer_role_changed: 'Officer role changed',
        vice_captain_permission_granted: 'Vice Captain permission granted',
        vice_captain_permission_revoked: 'Vice Captain permission revoked',
      };

      container.innerHTML = events.map(event => {
        const details = event.details || {};
        const role = details.role
          ? ` · ${String(details.role).replaceAll('_', ' ')}`
          : '';

        return `
          <article class="crew-review-card">
            <strong>
              ${this.escape(labels[event.event_type] || event.event_type)}
            </strong>
            <p>
              ${this.escape(event.actor_username || 'Crew member')}
              ${event.target_username
                ? ` → ${this.escape(event.target_username)}`
                : ''}
              ${this.escape(role)}
            </p>
            <small class="crew-field-hint">
              ${this.escape(new Date(event.created_at).toLocaleString())}
            </small>
          </article>
        `;
      }).join('');
    } catch {
      container.innerHTML = `
        <p class="crew-detail-empty">
          Governance history could not be loaded.
        </p>
      `;
    }
  },

  async proposeOfficerAppointment(crewId, modal) {
    const targetUserId = modal.querySelector('#crew-officer-target')?.value;
    const role = modal.querySelector('#crew-officer-role')?.value;
    const button = modal.querySelector('#crew-officer-appointment-submit');

    if (!targetUserId || !role || !button) {
      AURUM.showToast('Select a member and officer position.', 'error');
      return;
    }

    button.disabled = true;
    button.textContent = 'Sending...';

    try {
      await AURUM.CrewAPI.setRole(crewId, targetUserId, role);

      AURUM.showToast(
        'Officer appointment sent. The member must accept it.',
        'gold'
      );

      await this.openCrewDetail(crewId);
    } catch (error) {
      AURUM.showToast(
        error.message || 'Could not send officer appointment.',
        'error'
      );
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = 'Send Appointment';
      }
    }
  },

  async respondToOfficerAppointment(
    appointmentId,
    accept,
    crewId,
    modal,
    button
  ) {
    if (!appointmentId || !button) return;

    button.disabled = true;
    button.textContent = accept ? 'Accepting...' : 'Declining...';

    try {
      await AURUM.CrewAPI.respondToOfficerAppointment(
        appointmentId,
        accept
      );

      AURUM.showToast(
        accept
          ? 'Officer appointment accepted. Your role is now active.'
          : 'Officer appointment declined.',
        'gold'
      );

      await this.openCrewDetail(crewId);
    } catch (error) {
      AURUM.showToast(
        error.message || 'Could not respond to the appointment.',
        'error'
      );

      button.disabled = false;
      button.textContent = accept ? 'Accept Appointment' : 'Decline';
    }
  },


  safeExternalUrl(value) {
    if (!value) return '';

    try {
      const url = new URL(String(value));
      if (!['http:', 'https:'].includes(url.protocol)) return '';
      return url.href;
    } catch {
      return '';
    }
  },

  renderPendingApplications(crewId, requests, modal) {
    const container = modal.querySelector('#crew-pending-applications');
    if (!container) return;

    if (!requests.length) {
      container.innerHTML = '<p class="crew-detail-empty">There are no pending applications.</p>';
      return;
    }

    container.innerHTML = requests.map(request => {
      const application = request.application || {};
      const links = [
        ['Portfolio', application.portfolio_url],
        ['Work sample', application.work_sample_url],
        ['Certificate', application.certificate_url],
        ['Video introduction', application.video_url]
      ].map(([label, value]) => {
        const url = this.safeExternalUrl(value);
        return url
          ? `<a href="${this.escape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`
          : '';
      }).filter(Boolean).join('');

      return `
        <article class="crew-review-card">
          <strong>${this.escape(request.username || 'AURUM member')}</strong>
          <p>${this.escape(application.introduction || 'No introduction was provided.')}</p>
          ${links ? `<div class="crew-review-links">${links}</div>` : ''}
          <div class="crew-review-actions">
            <button class="btn btn-primary btn-sm"
              data-crew-request-accept="${this.escape(request.id)}">
              Accept
            </button>
            <button class="btn btn-outline btn-sm"
              data-crew-request-decline="${this.escape(request.id)}">
              Decline
            </button>
          </div>
        </article>
      `;
    }).join('');

    container.querySelectorAll('[data-crew-request-accept]').forEach(button => {
      button.addEventListener('click', () =>
        this.respondToCrewApplication(crewId, button.dataset.crewRequestAccept, true, modal, button)
      );
    });

    container.querySelectorAll('[data-crew-request-decline]').forEach(button => {
      button.addEventListener('click', () =>
        this.respondToCrewApplication(crewId, button.dataset.crewRequestDecline, false, modal, button)
      );
    });
  },

  async respondToCrewApplication(crewId, requestId, accept, modal, button) {
    if (!requestId || !button) return;

    button.disabled = true;
    button.textContent = accept ? 'Accepting...' : 'Declining...';

    try {
      await AURUM.CrewAPI.respondToJoinRequest(requestId, accept);

      AURUM.showToast(
        accept ? 'Application accepted. The member has joined.' : 'Application declined.',
        'gold'
      );

      await this.openCrewDetail(crewId);
    } catch (error) {
      AURUM.showToast(error.message || 'Could not process this application.', 'error');
      button.disabled = false;
      button.textContent = accept ? 'Accept' : 'Decline';
    }
  },

  async saveCrewRecruitment(crewId, modal) {
    const button = modal.querySelector('#crew-detail-recruitment-save');
    if (!button) return;

    const recruitmentMode = modal.querySelector('#crew-detail-recruitment-mode').value;

    const config = {
      require_portfolio: modal.querySelector('#crew-detail-require-portfolio').checked,
      require_work_sample: modal.querySelector('#crew-detail-require-work').checked,
      require_certificate: modal.querySelector('#crew-detail-require-certificate').checked,
      require_video_intro: modal.querySelector('#crew-detail-require-video').checked
    };

    button.disabled = true;
    button.textContent = 'Saving...';

    try {
      await AURUM.CrewAPI.updateRecruitment(crewId, recruitmentMode, config);

      AURUM.showToast('Recruitment settings updated.', 'gold');

      const crew = this.crews.find(item => String(item.id) === String(crewId));
      if (crew) crew.recruitment_mode = recruitmentMode;

      await this.loadCrews();
    } catch (error) {
      AURUM.showToast(error.message || 'Could not update recruitment settings.', 'error');
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.textContent = 'Save Recruitment Settings';
      }
    }
  },

  async inviteCrewMember(crewId, modal) {
    const input = modal.querySelector('#crew-detail-invite-username');
    const button = modal.querySelector('#crew-detail-invite-submit');
    const username = input?.value.trim();

    if (!username) {
      AURUM.showToast('Enter the member username.', 'error');
      return;
    }

    button.disabled = true;
    button.textContent = 'Sending...';

    try {
      await AURUM.CrewAPI.inviteToCrew(crewId, username);

      input.value = '';
      AURUM.showToast('Crew invitation sent.', 'gold');
    } catch (error) {
      AURUM.showToast(error.message || 'Could not send the invitation.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Send Invitation';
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

      const crew = this.crews.find(
        item => String(item.id) === String(crewId)
      );

      if (crew) {
        crew.user_pending_request = true;
      }

      button.textContent = 'Request Sent';
      button.disabled = true;

      AURUM.showToast(
        'Your join request has been sent.',
        'gold'
      );

    } catch (error) {
      AURUM.showToast(
        error.message || 'Could not send your request.',
        'error'
      );

      // Refresh server state if the request already exists.
      if (/already have a pending|already requested/i.test(error.message || '')) {
        await this.loadCrews();
        return;
      }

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
		      crew.user_pending_request = true;
      this.renderCrews();
      this.closeModal('crew-page-application-modal');
      AURUM.showToast('Your application has been submitted.', 'gold');
    } catch (error) {
  const alreadyRequested =
    /already have a pending|already requested|pending request/i
      .test(error.message || '');

  if (alreadyRequested) {
    await this.loadCrews();

    const refreshedCrew = this.crews.find(
      item => String(item.id) === String(crew.id)
    );

    if (refreshedCrew?.user_pending_request) {
      this.closeModal('crew-page-application-modal');

      AURUM.showToast(
        'Your application is already pending. You do not need to submit it again.',
        'gold'
      );

      return;
    }
  }

  AURUM.showToast(
    error.message || 'Could not submit your application.',
    'error'
  );
} finally {
      button.disabled = false;
      button.textContent = 'Submit Application';
    }
  },

    async createCrew() {
    const button = document.getElementById('crew-page-create-submit');

    const get = id =>
      document.getElementById(id)?.value.trim() || '';
		    const logoFile =
      document.getElementById('crew-page-logo')?.files?.[0] || null;

    const bannerFile =
      document.getElementById('crew-page-banner')?.files?.[0] || null;

    const splitList = value =>
      value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);

    const mode = document.querySelector(
      'input[name="crew-page-mode"]:checked'
    )?.value || 'request';

    const recruitmentConfig = {
      require_portfolio:
        document.getElementById('crew-create-portfolio').checked,

      require_work_sample:
        document.getElementById('crew-create-work').checked,

      require_certificate:
        document.getElementById('crew-create-certificate').checked,

      require_video_intro:
        document.getElementById('crew-create-video').checked
    };

    const payload = {
      name: get('crew-page-name'),
      description: get('crew-page-description'),

      recruitment_mode: mode,
      recruitment_config: recruitmentConfig,

      professional_profile: {
        tagline: get('crew-page-tagline'),
        logo_url: '',
        banner_url: '',
        website_url: get('crew-page-website'),
        location: get('crew-page-location'),
        expertise: splitList(get('crew-page-expertise')),
        services: splitList(get('crew-page-services'))
      }
    };

    button.disabled = true;
    button.textContent = 'Creating your Crew...';

        let crewCreated = false;

    try {
      const created = await AURUM.CrewAPI.createCrew(payload);
      crewCreated = true;

      const crewId = created?.crew?.id;

      if (!crewId) {
        throw new Error(
          'Crew created, but its ID was not returned. Check My Crews before trying again.'
        );
      }

      let logoUrl = '';
      let bannerUrl = '';

      if (logoFile) {
        const uploaded = await AURUM.CrewAPI.uploadBranding(
          crewId,
          logoFile,
          'logo'
        );

        logoUrl = uploaded.asset.media_url;
      }

      if (bannerFile) {
        const uploaded = await AURUM.CrewAPI.uploadBranding(
          crewId,
          bannerFile,
          'banner'
        );

        bannerUrl = uploaded.asset.media_url;
      }

      if (logoFile || bannerFile) {
        await AURUM.CrewAPI.updateProfessionalProfile(crewId, {
          ...payload.professional_profile,
          logo_url: logoUrl,
          banner_url: bannerUrl,
          is_public: true
        });
      }

      this.closeModal('crew-page-create-modal');

      await this.loadCrews();

      AURUM.showToast(
        'Your Crew has been created successfully.',
        'gold'
      );

    } catch (error) {
      if (crewCreated) {
        this.closeModal('crew-page-create-modal');
        await this.loadCrews();

        AURUM.showToast(
          'Your Crew was created, but image upload could not finish. You can add the images from Edit Professional Profile.',
          'error'
        );
      } else {
        AURUM.showToast(
          error.message || 'Could not create your Crew.',
          'error'
        );
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Create Crew';
    }
  },

  async openNativeCrewChat(crewId, crewName) {
    const modal = document.getElementById('crew-native-chat-modal');
    if (!modal) return;

    this.nativeChatCrewId = crewId;
this.nativeChatMembers = {};
this.nativeChatReply = null;
this.nativeChatClosing = false;
this.nativeChatReconnectAttempts = 0;

if (this.nativeChatReconnectTimer) {
  clearTimeout(this.nativeChatReconnectTimer);
  this.nativeChatReconnectTimer = null;
}

    modal.style.display = 'flex';

    const list = document.getElementById('crew-native-chat-messages');
    list.innerHTML = '<p class="crew-native-chat-empty">Loading conversation...</p>';

    try {
      const result = await AURUM.CrewAPI.getCrew(crewId);
      const crew = result.crew || result;
      const members = crew.members || [];
      members.forEach(member => {
  const memberId = member.user_id || member.id;

  if (memberId) {
    this.nativeChatMembers[String(memberId)] = {
  username: member.username || 'AURUM Member',
  profilePhoto: member.profile_photo_url || null,
  role: member.role || 'member'
};
  }
});

const myId = String(AURUM.ProfileCache.get()?.id || '');

this.nativeChatCanPin = members.some(member =>
  String(member.user_id || member.id) === myId &&
  member.role === 'captain'
);

this.nativeChatPinnedMessages = [];
this.nativeChatReactions = {};
		
      const messageResult = await AURUM.CrewAPI.getMessages(crewId);
      const messages = (messageResult.messages || []).slice().reverse();

      this.nativeChatMessages = messages;
this.renderNativeCrewMessages();

await this.loadNativeCrewReactions();
		
      document.getElementById('crew-native-chat-presence').textContent =
        `${members.length} crew members`;

      this.loadNativeCrewPinned(crewId);
	this.connectNativeCrewChatSocket(crewId);

    } catch (error) {
      list.innerHTML = `
        <p class="crew-native-chat-empty">
          ${this.escape(error.message || 'Could not load this conversation.')}
        </p>`;
    }
  },

    renderNativeCrewMessages() {
  const list = document.getElementById('crew-native-chat-messages');
  if (!list) return;

  const messages = this.nativeChatMessages || [];

  const wasNearBottom =
    list.scrollHeight - list.scrollTop - list.clientHeight < 100;

  const previousScrollHeight = list.scrollHeight;
  const previousScrollTop = list.scrollTop;

  if (!messages.length) {
    list.innerHTML = `
      <p class="crew-native-chat-empty">
        No messages yet. Start the conversation.
      </p>`;
    return;
  }

  const myId = String(AURUM.ProfileCache.get()?.id || '');
  const emojiOptions = ['🔥', '👑', '💰', '⚔️', '😂', '🖤'];

  let previousSenderId = null;
  let previousTimestamp = null;
  let previousDateKey = null;

  const renderedMessages = messages.map(message => {
    const senderId = String(
      message.sender_id ||
      message.senderId ||
      message.user_id ||
      ''
    );

    const member = this.nativeChatMembers?.[senderId];
    const isMine = senderId === myId;
    const username = isMine ? 'You' : (member?.username || 'Crew member');

    const content = message.deleted
      ? 'Message removed'
      : this.escape(message.content || '');

    const date = message.created_at
      ? new Date(message.created_at)
      : null;

    const validDate = date && !Number.isNaN(date.getTime());

    const timestamp = validDate
      ? date.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit'
        })
      : '';

    const fullDate = validDate ? date.toLocaleString() : '';

    const dateKey = validDate
      ? date.toLocaleDateString()
      : '';

    const currentTimestamp = validDate ? date.getTime() : null;

    const isGrouped =
      senderId === previousSenderId &&
      currentTimestamp !== null &&
      previousTimestamp !== null &&
      currentTimestamp - previousTimestamp < 5 * 60 * 1000 &&
      currentTimestamp >= previousTimestamp;

    const showDateDivider =
      dateKey && dateKey !== previousDateKey;

    const reply = message.reply_to ||
      (message.reply_to_message_id
        ? messages.find(item =>
            String(item.id) === String(message.reply_to_message_id)
          )
        : null);

    const replyContent = reply
      ? (reply.deleted
          ? 'Message removed'
          : reply.content || reply.reply_content || '')
      : '';

    const replyUsername = reply
      ? (reply.sender_username ||
         this.nativeChatMembers?.[String(reply.sender_id)]?.username ||
         'Crew member')
      : '';

    const reactions = this.nativeChatReactions?.[message.id] || {};

    const reactionButtons = emojiOptions.map(emoji => {
      const reaction = reactions[emoji];
      if (!reaction || !reaction.count) return '';

      return `
        <button
          type="button"
          class="crew-native-reaction ${reaction.reacted_by_me ? 'selected' : ''}"
          data-native-action="react"
          data-message-id="${this.escape(message.id)}"
          data-emoji="${emoji}">
          ${emoji} <span>${Number(reaction.count)}</span>
        </button>
      `;
    }).join('');

    const isPinned = (this.nativeChatPinnedMessages || [])
      .some(item => String(item.id) === String(message.id));

    const pinAction = this.nativeChatCanPin && !message.deleted
      ? `
        <button
          type="button"
          data-native-action="pin"
          data-message-id="${this.escape(message.id)}">
          ${isPinned ? 'Unpin' : 'Pin'}
        </button>
      `
      : '';

    const emojiPicker = !message.deleted
      ? emojiOptions.map(emoji => `
          <button
            type="button"
            data-native-action="react"
            data-message-id="${this.escape(message.id)}"
            data-emoji="${emoji}"
            aria-label="React ${emoji}">
            ${emoji}
          </button>
        `).join('')
      : '';

    const dateDivider = showDateDivider
      ? `
        <div class="crew-native-date-divider">
          <span>${this.escape(
            validDate && date.toDateString() === new Date().toDateString()
              ? 'Today'
              : date.toLocaleDateString([], {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                })
          )}</span>
        </div>
      `
      : '';

    const html = `
      ${dateDivider}

      <article
        class="crew-native-message ${isMine ? 'mine' : ''} ${isGrouped ? 'grouped' : ''}"
        data-native-message-id="${this.escape(message.id)}">

        ${!isGrouped ? `
          <div class="crew-native-message-sender">
            <strong>${this.escape(username)}</strong>
          </div>
        ` : ''}

        ${reply ? `
          <div class="crew-native-quoted-message">
            <span>${this.escape(replyUsername)}</span>
            <p>${this.escape(replyContent)}</p>
          </div>
        ` : ''}

        <p class="${message.deleted ? 'deleted' : ''}">${content}</p>

        <time title="${this.escape(fullDate)}">
          ${this.escape(timestamp)}
        </time>

        ${reactionButtons
          ? `<div class="crew-native-reactions">${reactionButtons}</div>`
          : ''}

        ${!message.deleted ? `
          <div class="crew-native-message-actions">
            <button
              type="button"
              data-native-action="reply"
              data-message-id="${this.escape(message.id)}">
              Reply
            </button>

            ${pinAction}

            <div class="crew-native-emoji-picker">
              ${emojiPicker}
            </div>
          </div>
        ` : ''}
      </article>
    `;

    previousSenderId = senderId;
    previousTimestamp = currentTimestamp;
    previousDateKey = dateKey || previousDateKey;

    return html;
  });

  list.innerHTML = renderedMessages.join('');

  if (wasNearBottom) {
    list.scrollTop = list.scrollHeight;
  } else {
    list.scrollTop =
      previousScrollTop + (list.scrollHeight - previousScrollHeight);
  }
},

  async loadNativeCrewReactions() {
    const messages = this.nativeChatMessages || [];
    const messageIds = messages
      .filter(message => message.id)
      .map(message => message.id);

    if (!messageIds.length) {
      this.nativeChatReactions = {};
      return;
    }

    try {
      const result = await AURUM.CrewAPI.getReactions(messageIds);
      this.nativeChatReactions = result.reactions || {};
      this.renderNativeCrewMessages();
    } catch (error) {
      console.warn('Could not load Crew Chat reactions:', error);
    }
  },

	  async syncNativeCrewChatHistory() {
    const crewId = this.nativeChatCrewId;
    if (!crewId) return;

    try {
      const result = await AURUM.CrewAPI.getMessages(crewId);

      if (
        !this.nativeChatCrewId ||
        String(this.nativeChatCrewId) !== String(crewId)
      ) return;

      const latest = (result.messages || []).slice().reverse();
      const merged = new Map();

      [
        ...(this.nativeChatMessages || []),
        ...latest
      ].forEach(message => {
        merged.set(String(message.id), message);
      });

      this.nativeChatMessages = [...merged.values()].sort(
        (a, b) =>
          new Date(a.created_at).getTime() -
          new Date(b.created_at).getTime()
      );

      this.renderNativeCrewMessages();
      await this.loadNativeCrewReactions();

    } catch (error) {
      console.warn('Could not synchronize Crew Chat history:', error);
    }
  },

  async jumpToNativeCrewMessage(messageId) {
    const crewId = this.nativeChatCrewId;
    if (!crewId || !messageId) return false;

    let target = (this.nativeChatMessages || []).find(
      message => String(message.id) === String(messageId)
    );

    let attempts = 0;

    while (!target && attempts < 50) {
      const messages = this.nativeChatMessages || [];

      if (!messages.length) break;

      const oldest = messages[0];
      if (!oldest?.created_at) break;

      const result = await AURUM.CrewAPI.getMessages(
        crewId,
        oldest.created_at
      );

      const older = (result.messages || []).slice().reverse();

      if (!older.length) break;

      const merged = new Map();

      [...messages, ...older].forEach(message => {
        merged.set(String(message.id), message);
      });

      this.nativeChatMessages = [...merged.values()].sort(
        (a, b) =>
          new Date(a.created_at).getTime() -
          new Date(b.created_at).getTime()
      );

      target = this.nativeChatMessages.find(
        message => String(message.id) === String(messageId)
      );

      attempts++;

      if (older.length < 50) break;
    }

    if (!target) return false;

    this.renderNativeCrewMessages();

    const element = [...document.querySelectorAll(
      '[data-native-message-id]'
    )].find(node =>
      node.dataset.nativeMessageId === String(messageId)
    );

    if (!element) return false;

    element.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });

    element.classList.add('crew-native-message-highlight');

    setTimeout(() => {
      element.classList.remove('crew-native-message-highlight');
    }, 1800);

    return true;
  },
	
  async handleNativeCrewMessageAction(event) {
    const button = event.target.closest('[data-native-action]');
    if (!button) return;

    const action = button.dataset.nativeAction;
    const messageId = button.dataset.messageId;

    if (action === 'cancel-reply') {
  this.nativeChatReply = null;

  const preview = document.getElementById('crew-native-chat-reply');
  if (preview) preview.innerHTML = '';

  return;
}

if (!messageId) return;

const message = (this.nativeChatMessages || []).find(
  item => String(item.id) === String(messageId)
);

if (!message) return;

if (action === 'reply') {
      this.nativeChatReply = message;

      const preview = document.getElementById('crew-native-chat-reply');

      if (preview) {
        preview.innerHTML = `
          <div class="crew-native-reply-preview">
            <div>
              <strong>Replying to ${
                this.escape(
                  this.nativeChatMembers?.[
                    String(message.sender_id)
                  ]?.username || 'Crew member'
                )
              }</strong>
              <p>${this.escape(
                message.deleted
                  ? 'Message removed'
                  : (message.content || '').slice(0, 120)
              )}</p>
            </div>
            <button type="button" data-native-action="cancel-reply">
              ✕
            </button>
          </div>
        `;
      }

      document.getElementById('crew-native-chat-input')?.focus();
      return;
    }

    if (action === 'react') {
      const emoji = button.dataset.emoji;
      if (!emoji) return;

      const current = this.nativeChatReactions?.[messageId]?.[emoji];

      try {
        if (current?.reacted_by_me) {
          await AURUM.CrewAPI.removeReaction(messageId);
        } else {
          await AURUM.CrewAPI.reactToMessage(messageId, emoji);
        }

        await this.loadNativeCrewReactions();
      } catch (error) {
        AURUM.showToast(
          error.message || 'Could not update reaction.',
          'error'
        );
      }

      return;
    }

    if (action === 'pin') {
      if (!this.nativeChatCanPin) return;

      const isPinned = (this.nativeChatPinnedMessages || [])
        .some(item => String(item.id) === String(messageId));

      try {
        if (isPinned) {
          await AURUM.CrewAPI.unpinMessage(messageId);
          AURUM.showToast('Message unpinned.', 'gold');
        } else {
          await AURUM.CrewAPI.pinMessage(messageId);
          AURUM.showToast('Message pinned.', 'gold');
        }

        await this.loadNativeCrewPinned(this.nativeChatCrewId);
        this.renderNativeCrewMessages();
      } catch (error) {
        AURUM.showToast(
          error.message || 'Could not update pinned message.',
          'error'
        );
      }

      return;
    }

            if (action === 'jump-pinned') {
      try {
        const found = await this.jumpToNativeCrewMessage(messageId);

        if (!found) {
          AURUM.showToast(
            'Could not locate this pinned message.',
            'default'
          );
        }
      } catch (error) {
        AURUM.showToast(
          error.message || 'Could not open this pinned message.',
          'error'
        );
      }

      return;
    }
  },

  async sendNativeCrewMessage(event) {
    event.preventDefault();

    const input = document.getElementById('crew-native-chat-input');
    const content = input?.value.trim();

    if (!content || !this.nativeChatCrewId) return;

    const button = event.submitter;
    if (button) button.disabled = true;

    try {
      await AURUM.CrewAPI.sendMessage(
  this.nativeChatCrewId,
  content,
  this.nativeChatReply?.id || null
);

this.stopNativeCrewChatTyping();

input.value = '';
this.nativeChatReply = null;

document.getElementById('crew-native-chat-reply').innerHTML = '';

if (
  !this.nativeChatSocket ||
  this.nativeChatSocket.readyState !== WebSocket.OPEN
) {
  const result = await AURUM.CrewAPI.getMessages(
    this.nativeChatCrewId
  );

  this.nativeChatMessages =
    (result.messages || []).slice().reverse();

  this.renderNativeCrewMessages();
}

    } catch (error) {
      AURUM.showToast(error.message || 'Message could not be sent.', 'error');
    } finally {
      if (button) button.disabled = false;
      input?.focus();
    }
  },
  connectNativeCrewChatSocket(crewId) {
    if (this.nativeChatSocket) {
      this.nativeChatSocket.close();
      this.nativeChatSocket = null;
    }

    const token = AURUM.Auth.getToken();

    if (!token) {
      document.getElementById('crew-native-chat-presence').textContent =
        'Authentication required';
      return;
    }

    const wsBase = API_BASE
      .replace('https://', 'wss://')
      .replace('http://', 'ws://');

    const socket = new WebSocket(
      `${wsBase}/api/crews/${encodeURIComponent(crewId)}/ws?token=${encodeURIComponent(token)}`
    );

    this.nativeChatSocket = socket;

    const status = document.getElementById('crew-native-chat-presence');

    if (status) status.textContent = 'Connecting...';

        socket.addEventListener('open', () => {
      if (this.nativeChatSocket !== socket) return;

      this.nativeChatReconnectAttempts = 0;

      const currentStatus =
        document.getElementById('crew-native-chat-presence');

      if (currentStatus) currentStatus.textContent = 'Connected';

      this.syncNativeCrewChatHistory();
    });

    socket.addEventListener('message', event => {
      if (this.nativeChatSocket !== socket) return;

      try {
        const payload = JSON.parse(event.data);

        if (payload.type === 'presence') {
          this.nativeChatOnlineUserIds =
            (payload.onlineUserIds || []).map(String);

          this.renderNativeCrewPresence();
          return;
        }

        if (payload.type === 'typing') {
          this.updateNativeCrewTyping(
            payload.userId,
            payload.isTyping
          );
          return;
        }

        if (payload.type === 'reaction') {
  this.loadNativeCrewReactions();
  return;
}

        if (payload.id && payload.content !== undefined) {
          this.appendNativeCrewMessage(payload);
        }

      } catch (error) {
        console.warn('Invalid Crew Chat event:', error);
      }
    });

    socket.addEventListener('close', () => {
      if (this.nativeChatSocket !== socket) return;

      this.nativeChatSocket = null;
      this.nativeChatOnlineUserIds = [];
      this.nativeChatTypingUsers = {};

      this.renderNativeCrewPresence();
      this.renderNativeCrewTyping();

      if (
        this.nativeChatClosing ||
        !this.nativeChatCrewId ||
        String(this.nativeChatCrewId) !== String(crewId)
      ) {
        return;
      }

      const currentStatus =
        document.getElementById('crew-native-chat-presence');

      if (currentStatus) currentStatus.textContent = 'Reconnecting...';

      const delay = Math.min(
        1000 * Math.pow(2, this.nativeChatReconnectAttempts || 0),
        15000
      );

      this.nativeChatReconnectAttempts =
        (this.nativeChatReconnectAttempts || 0) + 1;

      this.nativeChatReconnectTimer = setTimeout(() => {
        if (
          !this.nativeChatClosing &&
          String(this.nativeChatCrewId) === String(crewId) &&
          document.getElementById('crew-native-chat-modal')?.style.display !== 'none'
        ) {
          this.connectNativeCrewChatSocket(crewId);
        }
      }, delay);
    });

    socket.addEventListener('error', () => {
      if (this.nativeChatSocket !== socket) return;

      const currentStatus =
        document.getElementById('crew-native-chat-presence');

      if (currentStatus) currentStatus.textContent =
        'Connection interrupted';
    });
  },

  appendNativeCrewMessage(payload) {
    if (!payload || !payload.id) return;

    if (!this.nativeChatMessages) {
      this.nativeChatMessages = [];
    }

    const messageId = String(payload.id);

    const alreadyExists = this.nativeChatMessages.some(
      message => String(message.id) === messageId
    );

    if (alreadyExists) return;

    this.nativeChatMessages.push({
      id: payload.id,
      sender_id: payload.senderId || payload.sender_id || payload.user_id,
      content: payload.content,
      reply_to_message_id:
        payload.replyToMessageId || payload.reply_to_message_id || null,
      created_at: payload.createdAt || payload.created_at || new Date().toISOString()
    });

    this.renderNativeCrewMessages();
  },

  renderNativeCrewPresence() {
    const status =
      document.getElementById('crew-native-chat-presence');

    const container =
      document.getElementById('crew-native-chat-online');

    if (!status || !container) return;

    const onlineIds = this.nativeChatOnlineUserIds || [];

    status.textContent = onlineIds.length
      ? `${onlineIds.length} member${onlineIds.length === 1 ? '' : 's'} online`
      : 'No members online';

    container.innerHTML = onlineIds.map(userId => {
      const member = this.nativeChatMembers?.[String(userId)];

      const username = member?.username || 'Crew member';

      const initial = username.charAt(0).toUpperCase();

      return `
  <span class="crew-native-online-member"
    title="${this.escape(username)}">
    <span class="crew-native-online-avatar">
      ${
        member?.profilePhoto
          ? `<img src="${this.escape(member.profilePhoto)}" alt="" loading="lazy">`
          : this.escape(initial)
      }
      <i></i>
    </span>
    ${this.escape(username)}
  </span>
`;
    }).join('');
  },

  handleNativeCrewChatTyping() {
    const socket = this.nativeChatSocket;

    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    const input = document.getElementById('crew-native-chat-input');

    const isTyping = Boolean(input?.value.trim());

    if (this.nativeChatTypingTimer) {
      clearTimeout(this.nativeChatTypingTimer);
    }

    if (isTyping && !this.nativeChatLocalTyping) {
      this.nativeChatLocalTyping = true;

      socket.send(JSON.stringify({
        type: 'typing',
        isTyping: true
      }));
    }

    if (!isTyping) {
      this.stopNativeCrewChatTyping();
      return;
    }

    this.nativeChatTypingTimer = setTimeout(() => {
      this.stopNativeCrewChatTyping();
    }, 1800);
  },

  stopNativeCrewChatTyping() {
    if (this.nativeChatTypingTimer) {
      clearTimeout(this.nativeChatTypingTimer);
      this.nativeChatTypingTimer = null;
    }

    const socket = this.nativeChatSocket;

    if (
      this.nativeChatLocalTyping &&
      socket &&
      socket.readyState === WebSocket.OPEN
    ) {
      socket.send(JSON.stringify({
        type: 'typing',
        isTyping: false
      }));
    }

    this.nativeChatLocalTyping = false;
  },

  updateNativeCrewTyping(userId, isTyping) {
    if (!userId) return;

    if (!this.nativeChatTypingUsers) {
      this.nativeChatTypingUsers = {};
    }

    const id = String(userId);

    if (isTyping) {
      this.nativeChatTypingUsers[id] = true;
    } else {
      delete this.nativeChatTypingUsers[id];
    }

    this.renderNativeCrewTyping();
  },

  renderNativeCrewTyping() {
    const container =
      document.getElementById('crew-native-chat-typing');

    if (!container) return;

    const myId = String(AURUM.ProfileCache.get()?.id || '');

    const typingIds = Object.keys(
      this.nativeChatTypingUsers || {}
    ).filter(id => id !== myId);

    if (!typingIds.length) {
      container.innerHTML = '';
      return;
    }

    const names = typingIds.map(id =>
      this.nativeChatMembers?.[id]?.username || 'A teammate'
    );

    let label;

    if (names.length === 1) {
      label = `${this.escape(names[0])} is typing`;
    } else if (names.length === 2) {
      label = `${this.escape(names[0])} and ${this.escape(names[1])} are typing`;
    } else {
      label = `${names.length} teammates are typing`;
    }

    container.innerHTML = `
      <div class="crew-native-typing-indicator">
        <span>${label}</span>
        <span class="crew-native-typing-dots">
          <i></i><i></i><i></i>
        </span>
      </div>
    `;
  },
	
  async loadNativeCrewPinned(crewId) {
  const container = document.getElementById('crew-native-chat-pinned');
  if (!container) return;

  try {
    const result = await AURUM.CrewAPI.getPinnedMessages(crewId);
    const pinned = result.pinned || [];

    this.nativeChatPinnedMessages = pinned;

    container.innerHTML = pinned.length
      ? `
        <div class="crew-native-pinned-list">
          <div class="crew-native-pinned-heading">
            <strong>📌 Pinned messages</strong>
            <span>${pinned.length}/3</span>
          </div>

          ${pinned.map(item => `
            <button
              type="button"
              class="crew-native-pinned-item"
              data-native-action="jump-pinned"
              data-message-id="${this.escape(item.id)}">
              <strong>${this.escape(item.sender_username || 'Crew member')}</strong>
              <span>${this.escape((item.content || '').slice(0, 100))}</span>
            </button>
          `).join('')}
        </div>
      `
      : '';

  } catch (error) {
    console.warn('Could not load pinned Crew messages:', error);
    container.innerHTML = '';
  }
},
		
  closeNativeCrewChat() {
  this.nativeChatClosing = true;

  this.stopNativeCrewChatTyping();

  if (this.nativeChatReconnectTimer) {
    clearTimeout(this.nativeChatReconnectTimer);
    this.nativeChatReconnectTimer = null;
  }

  if (this.nativeChatSocket) {
    const socket = this.nativeChatSocket;

    this.nativeChatSocket = null;
    socket.close();
  }

  const modal = document.getElementById('crew-native-chat-modal');

  if (modal) modal.style.display = 'none';

  this.nativeChatCrewId = null;
  this.nativeChatReply = null;
  this.nativeChatMessages = [];
  this.nativeChatOnlineUserIds = [];
  this.nativeChatTypingUsers = {};

  this.renderNativeCrewTyping();
}
};
