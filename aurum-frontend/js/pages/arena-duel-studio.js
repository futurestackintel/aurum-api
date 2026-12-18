/* =========================================================
   AURUM ARENA — DUEL STUDIO
   Dedicated full-screen Duel creation experience.
   Preserves the existing Duel API contract.
========================================================= */

window.ArenaDuelStudio = {

  currentStep: 0,

  initialized: false,

  draftKey: 'aurum_arena_duel_draft_v1',

  steps: [
    'Opponent',
    'Duel Brief',
    'Stakes',
    'Review'
  ],


  open() {
    const modal = document.getElementById('create-duel-modal');

    if (!modal) return;

    this.initialize();

    modal.style.display = 'flex';

    this.restoreDraft();

    this.goTo(0);

    this.updateReview();
  },

    close() {
    const modal = document.getElementById('create-duel-modal');
    const choice = document.getElementById('arena-create-choice');

    if (modal) modal.style.display = 'none';

    if (choice) choice.style.display = 'flex';
  },

  initialize() {
    if (this.initialized) return;

    const currency = document.getElementById('duel-currency');

    currency?.addEventListener('change', () => {
      this.updateStakeMinimum();
      this.updateReview();
    });

    document.getElementById('duel-stake')
      ?.addEventListener('input', () => {
        this.updateReview();
      });

    const description = document.getElementById('duel-description');

    description?.addEventListener('input', () => {
      const counter = document.getElementById(
        'duel-description-count'
      );

      if (counter) {
        counter.textContent =
          `${description.value.length} / 2000`;
      }
    });

    this.updateStakeMinimum();

    this.initialized = true;
  },

  goTo(step) {
    if (step < 0 || step > 3) return;

    this.currentStep = step;

    document.querySelectorAll('[data-duel-step]')
      .forEach(section => {
        section.classList.toggle(
          'active',
          Number(section.dataset.duelStep) === step
        );
      });

    document.querySelectorAll('[data-duel-progress]')
      .forEach(item => {
        const index = Number(item.dataset.duelProgress);

        item.classList.toggle('active', index === step);

        item.classList.toggle('complete', index < step);
      });

    const progress = document.getElementById(
      'duel-studio-progress-fill'
    );

    if (progress) {
      progress.style.width = `${(step / 3) * 100}%`;
    }

    const back = document.getElementById('duel-studio-back');

    const next = document.getElementById(
      'duel-studio-continue'
    );

    const submit = document.getElementById('btn-submit-duel');

    if (back) {
      back.style.display = step === 0 ? 'none' : 'inline-flex';
    }

    if (next) {
      next.style.display = step === 3 ? 'none' : 'inline-flex';
    }

    if (submit) {
      submit.style.display = step === 3 ? 'inline-flex' : 'none';
    }

    this.hideError();

    document.querySelector('.aurum-duel-studio')
      ?.scrollTo({
        top: 0,
        behavior: 'smooth'
      });

    this.updateReview();
  },

  next() {
    if (!this.validateStep(this.currentStep)) return;

    this.saveDraft();

    this.goTo(this.currentStep + 1);
  },

  back() {
    this.goTo(this.currentStep - 1);
  },

  validateStep(step) {
  const get = id => document.getElementById(id);

  if (step === 0) {
    const opponent = get('duel-opponent')?.value.trim();

    if (!opponent) {
      return this.showError(
        'Enter the username of the person you want to challenge.'
      );
    }

    if (/\s/.test(opponent)) {
      return this.showError(
        'A username cannot contain spaces.'
      );
    }
  }

  if (step === 1) {
    const title = get('duel-title')?.value.trim();

    if (!title) {
      return this.showError(
        'Give your Duel a title before continuing.'
      );
    }

    if (title.length < 5) {
      return this.showError(
        'Your Duel title must contain at least 5 characters.'
      );
    }
  }

  if (step === 2) {
    const currencyCode = get('duel-currency')?.value;

    const amount = Number(get('duel-stake')?.value);

    const currency = (
      window.ArenaPage?.arenaCurrencies?.duel || []
    ).find(item => item.currency_code === currencyCode);

    if (!currency) {
      return this.showError(
        'This currency is not available for Duels.'
      );
    }

    const exponent = Number(currency.minor_unit_exponent);

    const minimumMinor = Number(currency.minimum_stake_minor);

    const multiplier = Math.pow(10, exponent);

    const minimum = minimumMinor / multiplier;

    const amountMinor = Math.round(amount * multiplier);

    if (
      !Number.isInteger(exponent) ||
      exponent < 0 ||
      !Number.isSafeInteger(minimumMinor) ||
      minimumMinor <= 0 ||
      !Number.isFinite(amount) ||
      amount < minimum
    ) {
      return this.showError(
        `The minimum stake is ${minimum} ${currencyCode}.`
      );
    }

    if (
      !Number.isSafeInteger(amountMinor) ||
      Math.abs(amount - amountMinor / multiplier) > 0.0000001
    ) {
      return this.showError(
        `Enter a valid amount with no more than ${exponent} decimal places.`
      );
    }
  }

  this.hideError();

  return true;
},
	
  showError(message) {
    const error = document.getElementById('duel-studio-error');

    if (error) {
      error.textContent = message;
      error.style.display = 'block';

      error.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest'
      });
    }

    return false;
  },

  hideError() {
    const error = document.getElementById('duel-studio-error');

    if (error) {
      error.textContent = '';
      error.style.display = 'none';
    }
  },

  updateStakeMinimum() {
  const currencyCode =
    document.getElementById('duel-currency')?.value;

  const input = document.getElementById('duel-stake');

  const hint = document.getElementById('duel-stake-minimum');

  if (!input) return;

  const currency = (
    window.ArenaPage?.arenaCurrencies?.duel || []
  ).find(item => item.currency_code === currencyCode);

  if (!currency) {
    input.disabled = true;

    if (hint) {
      hint.textContent = 'Currency unavailable';
    }

    return;
  }

  const exponent = Number(currency.minor_unit_exponent);

  const minimumMinor = Number(currency.minimum_stake_minor);

  if (
    !Number.isInteger(exponent) ||
    exponent < 0 ||
    !Number.isSafeInteger(minimumMinor) ||
    minimumMinor <= 0
  ) {
    input.disabled = true;

    if (hint) {
      hint.textContent = 'Minimum stake unavailable';
    }

    return;
  }

  const multiplier = Math.pow(10, exponent);

  const minimum = minimumMinor / multiplier;

  input.disabled = false;
  input.min = String(minimum);
  input.step = String(1 / multiplier);

  if (
    !Number.isFinite(Number(input.value)) ||
    Number(input.value) < minimum
  ) {
    input.value = String(minimum);
  }

  if (hint) {
    hint.textContent =
      `Minimum stake: ${minimum.toLocaleString()} ${currencyCode}`;
  }

  this.updateReview();
},

  updateReview() {
    const get = id => document.getElementById(id)?.value || '';

    const title = document.getElementById('duel-review-title');

    const description = document.getElementById(
      'duel-review-description'
    );

    const opponent = document.getElementById(
      'duel-review-opponent'
    );

    const stake = document.getElementById(
      'duel-review-stake'
    );

    const preview = document.getElementById(
      'duel-studio-stake-preview'
    );

    const currency = get('duel-currency') || 'USD';

const currencyMetadata = (
  window.ArenaPage?.arenaCurrencies?.duel || []
).find(item => item.currency_code === currency);

const exponent = Number.isInteger(
  Number(currencyMetadata?.minor_unit_exponent)
)
  ? Number(currencyMetadata.minor_unit_exponent)
  : 2;

const amount = Number(get('duel-stake') || 0);

const formattedAmount =
  `${amount.toLocaleString(undefined, {
    minimumFractionDigits: exponent,
    maximumFractionDigits: exponent
  })} ${currency}`;

    const amount = Number(get('duel-stake') || 0);

    const formattedAmount =
      `${amount.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })} ${currency}`;

    if (title) {
      title.textContent =
        get('duel-title').trim() || 'Your Duel title';
    }

    if (description) {
      description.textContent =
        get('duel-description').trim() ||
        'Your competition brief will appear here.';
    }

    if (opponent) {
      const username = get('duel-opponent').trim();

      opponent.textContent = username
        ? `@${username.replace(/^@/, '')}`
        : 'Not selected';
    }

    if (stake) stake.textContent = formattedAmount;

    if (preview) preview.textContent = formattedAmount;
  },

  saveDraft(showMessage = false) {
    const fields = [
      'duel-opponent',
      'duel-title',
      'duel-description',
      'duel-currency',
      'duel-stake'
    ];

    const values = {};

    fields.forEach(id => {
      const field = document.getElementById(id);

      if (field) values[id] = field.value;
    });

    try {
      localStorage.setItem(
        this.draftKey,
        JSON.stringify(values)
      );

      const status = document.getElementById(
        'duel-studio-save-status'
      );

      if (status && showMessage) {
        status.textContent = 'Draft saved successfully.';
      }
    } catch (error) {
      if (showMessage) {
        this.showError(
          'Unable to save your draft on this device.'
        );
      }
    }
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

    const description = document.getElementById(
      'duel-description'
    );

    const counter = document.getElementById(
      'duel-description-count'
    );

    if (description && counter) {
      counter.textContent =
        `${description.value.length} / 2000`;
    }

    this.updateStakeMinimum();

    this.updateReview();
  },

  clearDraft() {
    try {
      localStorage.removeItem(this.draftKey);
    } catch (_) {}
  }

};
