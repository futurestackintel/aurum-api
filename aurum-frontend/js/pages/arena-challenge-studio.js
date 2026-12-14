/* =========================================================
   AURUM ARENA — CHALLENGE STUDIO
   Uses the existing Arena challenge creation contract.
========================================================= */

window.ArenaChallengeStudio = {
  currentStep: 0,
  initialized: false,
  draftKey: 'aurum_arena_challenge_draft_v1',

  steps: [
    {
      title: 'Challenge Identity',
      description: 'Define what this competition is about, who it serves and how participants demonstrate their skills.'
    },
    {
      title: 'Rules & Participation',
      description: 'Explain the challenge requirements, verification method and participation window.'
    },
    {
      title: 'Prize & Funding',
      description: 'Configure the settlement currency, entry fee, prize target and reward allocation.'
    },
    {
      title: 'Review & Submit',
      description: 'Review the information before sending your challenge to AURUM moderation.'
    }
  ],

  fieldSteps: {
    'ch-title': 0,
    'ch-type': 0,
    'ch-arena-category': 0,
    'ch-primary-skill': 0,
    'ch-skill-tags': 0,
    'ch-competition-format': 0,

    'ch-description': 1,
    'ch-rules': 1,
    'ch-verification': 1,
    'ch-starts-at': 1,
    'ch-max-entries': 1,

    'ch-currency': 2,
    'ch-prize-target': 2,
    'ch-funding-deadline': 2,
    'ch-creator-reward': 2,
    'ch-judge-reward': 2,
    'ch-fee': 2,
    'ch-duration': 2
  },

  open() {
    const modal = document.getElementById('create-modal');
    if (!modal) return;

    this.initialize();

    modal.classList.add('arena-studio-overlay');
    modal.style.display = 'flex';

    this.restoreDraft();
    this.goTo(0);
    this.updateReview();
  },

  initialize() {
    if (this.initialized) return;

    const modal = document.getElementById('create-modal');
    const panel = modal?.querySelector('.modal');
    const formStack = panel?.querySelector(
      ':scope > div:last-child'
    );

    if (!panel || !formStack) return;

    const handle = panel.querySelector('.modal-handle');
    const oldTitle = panel.querySelector('.modal-title');

    if (oldTitle) oldTitle.style.display = 'none';

    const heading = document.createElement('div');
    heading.className = 'arena-studio-heading';
    heading.innerHTML = `
      <div>
        <div class="arena-studio-kicker">
          AURUM ARENA / CHALLENGE STUDIO
        </div>
        <h2>Create a Challenge</h2>
        <p>
          Build a competition with clear objectives, transparent
          rules and a properly configured prize structure.
        </p>
      </div>
    `;

    const progress = document.createElement('div');
    progress.className = 'arena-studio-progress';
    progress.innerHTML = this.steps.map((step, index) => `
      <div class="arena-studio-progress-item"
           data-studio-progress="${index}">
        <span class="arena-studio-progress-number">
          0${index + 1}
        </span>
        <span class="arena-studio-progress-label">
          ${step.title}
        </span>
      </div>
    `).join('');

    const stepSections = this.steps.map((step, index) => {
      const section = document.createElement('section');
      section.className = 'arena-studio-step';
      section.dataset.studioStep = index;

      section.innerHTML = `
        <div class="arena-studio-step-heading">
          <h3>${step.title}</h3>
          <p>${step.description}</p>
        </div>
        <div class="arena-studio-fields"></div>
      `;

      return section;
    });

    const review = document.createElement('div');
    review.className = 'arena-studio-review';
    review.innerHTML = `
      <div class="arena-studio-review-card">
        <h4>Challenge Preview</h4>
        <div class="arena-studio-review-title"
             id="studio-review-title">Untitled Challenge</div>
        <div class="arena-studio-review-description"
             id="studio-review-description">
          Your challenge description will appear here.
        </div>
        <div class="arena-studio-review-notice">
          Your challenge will be submitted for moderation.
          Submission does not mean immediate publication.
        </div>
      </div>

      <div class="arena-studio-review-card">
        <h4>Competition Details</h4>
        <div id="studio-review-details"></div>
      </div>
    `;

    stepSections[3].querySelector('.arena-studio-fields')
      .appendChild(review);

    const footer = document.createElement('div');
    footer.className = 'arena-studio-footer';

    footer.innerHTML = `
      <div class="arena-studio-footer-left">
        <button type="button"
                class="btn btn-ghost"
                id="studio-cancel">
          Cancel
        </button>
        <span class="arena-studio-save-status"
              id="studio-save-status">
          Draft saving enabled
        </span>
      </div>

      <div class="arena-studio-footer-right">
        <button type="button"
                class="btn btn-ghost"
                id="studio-back"
                style="display:none;">
          Back
        </button>

        <button type="button"
                class="btn btn-primary"
                id="studio-continue">
          Continue
        </button>
      </div>
    `;

    const originalActions = [...formStack.children].find(node =>
      node.querySelector?.('#btn-submit-challenge')
    );

    const fields = [...formStack.children].filter(node =>
      node !== originalActions
    );

    fields.forEach(node => {
      const field = node.querySelector?.('[id]');
      const id = field?.id;

      let step = this.fieldSteps[id];

      if (step === undefined) {
        const text = node.textContent || '';

        if (text.includes('Reward disclosure')) {
          step = 2;
        } else {
          step = 0;
        }
      }

      stepSections[step]
        .querySelector('.arena-studio-fields')
        .appendChild(node);
    });

    if (originalActions) {
      const oldCancel = originalActions.querySelector(
        '#btn-cancel-challenge'
      );

      if (oldCancel) oldCancel.remove();

      const submit = originalActions.querySelector(
        '#btn-submit-challenge'
      );

      if (submit) {
        submit.textContent = 'Submit for Review';
        footer.querySelector('.arena-studio-footer-right')
          .appendChild(submit);
      }

      originalActions.remove();
    }

    const error = document.createElement('div');
    error.className = 'arena-studio-error';
    error.id = 'studio-error';
    error.setAttribute('role', 'alert');

    formStack.innerHTML = '';
    formStack.className = 'arena-studio-form';

    if (handle) handle.after(heading);
    else panel.prepend(heading);

    heading.after(progress);

    stepSections.forEach(section =>
      formStack.appendChild(section)
    );

    formStack.after(error);
    error.after(footer);

    this.bindStudioEvents();
    this.initialized = true;
  },

  bindStudioEvents() {
    const modal = document.getElementById('create-modal');

    modal.querySelectorAll(
      'input, select, textarea'
    ).forEach(field => {
      field.addEventListener('input', () => {
        this.saveDraft();
        this.updateReview();
      });

      field.addEventListener('change', () => {
        this.saveDraft();
        this.updateReview();
      });
    });

    document.getElementById('studio-continue')
      ?.addEventListener('click', () => this.next());

    document.getElementById('studio-back')
      ?.addEventListener('click', () => {
        this.goTo(this.currentStep - 1);
      });

    document.getElementById('studio-cancel')
      ?.addEventListener('click', () => {
        modal.style.display = 'none';
      });
  },

  goTo(step) {
    if (step < 0 || step > 3) return;

    this.currentStep = step;

    document.querySelectorAll('[data-studio-step]')
      .forEach(section => {
        section.classList.toggle(
          'active',
          Number(section.dataset.studioStep) === step
        );
      });

    document.querySelectorAll('[data-studio-progress]')
      .forEach(item => {
        const index = Number(item.dataset.studioProgress);

        item.classList.toggle('active', index === step);
        item.classList.toggle('complete', index < step);
      });

    const back = document.getElementById('studio-back');
    const next = document.getElementById('studio-continue');
    const submit = document.getElementById('btn-submit-challenge');

    if (back) back.style.display = step === 0 ? 'none' : 'inline-flex';
    if (next) next.style.display = step === 3 ? 'none' : 'inline-flex';
    if (submit) submit.style.display = step === 3 ? 'inline-flex' : 'none';

    this.hideError();

    document.querySelector('#create-modal .modal')
      ?.scrollTo({ top: 0, behavior: 'smooth' });

    this.updateReview();
  },

  next() {
    if (!this.validateStep(this.currentStep)) return;
    this.goTo(this.currentStep + 1);
  },

  validateStep(step) {
    const get = id => document.getElementById(id);

    if (step === 0) {
      if (!get('ch-title')?.value.trim()) {
        return this.showError('Enter a challenge title.');
      }

      if (!get('ch-type')?.value) {
        return this.showError('Select a competition objective.');
      }

      if (!get('ch-arena-category')?.value) {
        return this.showError('Select an Arena category.');
      }
    }

    if (step === 1) {
      if (!get('ch-rules')?.value.trim()) {
        return this.showError(
          'Competition rules are required before continuing.'
        );
      }

      const start = get('ch-starts-at')?.value;

      if (start && new Date(start) <= new Date()) {
        return this.showError(
          'The scheduled start must be in the future.'
        );
      }
    }

    if (step === 2) {
      const fee = Number(get('ch-fee')?.value || 0);
      const target = Number(get('ch-prize-target')?.value || 0);

      if (!Number.isFinite(fee) || fee < 0 ||
          !Number.isFinite(target) || target < 0) {
        return this.showError(
          'Enter valid non-negative monetary amounts.'
        );
      }

      if (fee > 0 && target <= 0) {
        return this.showError(
          'Paid challenges must have a guaranteed prize target.'
        );
      }

      if (target > 0) {
        const deadline = get('ch-funding-deadline')?.value;

        if (!deadline || new Date(deadline) <= new Date()) {
          return this.showError(
            'A future sponsorship funding deadline is required.'
          );
        }
      }

      const creator = Number(get('ch-creator-reward')?.value || 0);
      const judge = Number(get('ch-judge-reward')?.value || 0);

      if (
        creator < 0 || judge < 0 ||
        creator + judge > 99.99
      ) {
        return this.showError(
          'Creator and judge rewards must leave at least 0.01% for participants.'
        );
      }
    }

    this.hideError();
    return true;
  },

  showError(message) {
    const box = document.getElementById('studio-error');

    if (box) {
      box.textContent = message;
      box.style.display = 'block';
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    return false;
  },

  hideError() {
    const box = document.getElementById('studio-error');

    if (box) {
      box.textContent = '';
      box.style.display = 'none';
    }
  },

  saveDraft() {
    const modal = document.getElementById('create-modal');
    if (!modal) return;

    const values = {};

    modal.querySelectorAll('input, select, textarea')
      .forEach(field => {
        if (field.id) values[field.id] = field.value;
      });

    try {
      localStorage.setItem(this.draftKey, JSON.stringify(values));

      const status = document.getElementById('studio-save-status');
      if (status) status.textContent = 'Draft saved on this device';
    } catch (_) {}
  },

  restoreDraft() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(this.draftKey) || '{}'
      );

      Object.entries(saved).forEach(([id, value]) => {
        const field = document.getElementById(id);
        if (field) field.value = value;
      });
    } catch (_) {}

    this.updateReview();
  },

  clearDraft() {
    try {
      localStorage.removeItem(this.draftKey);
    } catch (_) {}
  },

  updateReview() {
    const get = id => document.getElementById(id)?.value || '';

    const title = document.getElementById('studio-review-title');
    const description = document.getElementById(
      'studio-review-description'
    );

    if (title) {
      title.textContent = get('ch-title').trim() ||
        'Untitled Challenge';
    }

    if (description) {
      description.textContent = get('ch-description').trim() ||
        'Your challenge description will appear here.';
    }

    const labels = {
      revenue: 'Revenue Competition',
      deals_closed: 'Deals Closed',
      growth: 'Growth',
      savings: 'Cost Savings',
      custom: 'Custom Competition',
      charity_brawl: 'Charity Challenge'
    };

    const categories = {
      technology_programming: 'Technology & Programming',
      business_entrepreneurship: 'Business & Entrepreneurship',
      design_creativity: 'Design & Creativity',
      gaming: 'Gaming',
      education_knowledge: 'Education & Knowledge',
      sports_fitness: 'Sports & Fitness',
      social_impact: 'Social Impact',
      other: 'Other'
    };

    const formats = {
      practical_task: 'Practical Task',
      project_submission: 'Project Submission',
      live_demonstration: 'Live Demonstration',
      timed_challenge: 'Timed Challenge',
      head_to_head: 'Head-to-Head',
      team_challenge: 'Team Challenge'
    };

    const rows = [
      ['Objective', labels[get('ch-type')] || 'Not selected'],
      ['Category', categories[get('ch-arena-category')] || 'Not selected'],
      ['Format', formats[get('ch-competition-format')] || 'Not selected'],
      ['Currency', get('ch-currency') || 'NGN'],
      ['Entry fee', `${get('ch-fee') || '0'} ${get('ch-currency') || 'NGN'}`],
      ['Prize target', `${get('ch-prize-target') || '0'} ${get('ch-currency') || 'NGN'}`],
      ['Duration', `${get('ch-duration') || '24'} hours`],
      ['Verification', get('ch-verification') || 'proof_upload']
    ];

    const container = document.getElementById(
      'studio-review-details'
    );

    if (container) {
      container.replaceChildren();

      rows.forEach(([label, value]) => {
        const row = document.createElement('div');
        row.className = 'arena-studio-review-row';

        const left = document.createElement('span');
        left.textContent = label;

        const right = document.createElement('strong');
        right.textContent = value;

        row.append(left, right);
        container.appendChild(row);
      });
    }
  }
};
