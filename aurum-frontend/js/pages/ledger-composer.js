/* ============================================================
   AURUM — FULL-SCREEN LEDGER COMPOSER

   A dedicated social publishing workspace.
   Ordinary social publishing is free.
   Proof staking remains a separate experience.
============================================================ */

window.LedgerComposer = {

  root: null,
  opened: false,
  publishing: false,
  previousScroll: 0,
    visibility: 'public',
  draftKey: 'aurum_ledger_draft_v1',

  tipCurrencies: [],
  tipCurrenciesLoaded: false,
  tipCurrenciesLoading: null,
  tipCurrencyCode: '',
  draftTipCurrencyCode: '',

  media: null,
	
  init() {
    this.media = window.LedgerMediaStudio;

    if (!this.media) {
      console.error('[Ledger Composer] Media Studio unavailable.');
      return;
    }

    this.createRoot();
  },

  createRoot() {
    if (this.root) return;

    this.root = document.createElement('div');

    this.root.id = 'ledger-composer-overlay';

    this.root.className = 'ledger-composer-overlay';

    this.root.setAttribute('aria-hidden', 'true');

    this.root.innerHTML = `
      <div class="lc-shell">

        <header class="lc-header">

          <button
            type="button"
            class="lc-icon-button"
            id="lc-close"
            aria-label="Close composer"
          >
            ←
          </button>

          <div class="lc-heading">
            <span class="lc-eyebrow">AURUM SOCIAL</span>
            <h2>Create a post</h2>
          </div>

          <button
            type="button"
            class="lc-draft-button"
            id="lc-save-draft"
          >
            Save draft
          </button>

        </header>

        <main class="lc-content">

          <section class="lc-author-panel">

            <div class="lc-author-avatar" id="lc-avatar">
              ✦
            </div>

            <div class="lc-author-info">
              <strong id="lc-author-name">Your AURUM profile</strong>
              <span>Sharing with the community</span>
            </div>

            <label class="lc-visibility">
              <span>Visibility</span>

              <select id="lc-visibility">
                <option value="public">Public</option>
                <option value="members_only">Members only</option>
              </select>
            </label>

          </section>

		            <section class="lc-tip-currency-section">

            <div class="lc-tip-currency-copy">
              <span class="lc-section-kicker">POST SETTINGS</span>
              <h3>Tipping currency</h3>
              <p>
                Choose the currency people will use when tipping this post.
                This does not convert or change your wallet balance.
              </p>
            </div>

            <label class="lc-tip-currency-control">
              <span>Receive tips in</span>

              <select id="lc-tip-currency" disabled>
                <option value="">Loading currencies...</option>
              </select>
            </label>

          </section>

          <section class="lc-writing-area">

            <input
              id="lc-title"
              type="text"
              maxlength="200"
              placeholder="Give your post a title (optional)"
              autocomplete="off"
            />

            <textarea
              id="lc-content"
              maxlength="5000"
              placeholder="What's happening in your world?"
              rows="7"
            ></textarea>

            <div class="lc-writing-footer">
              <span>Share an idea. Tell your story. Start a conversation.</span>
              <span id="lc-character-count">0 / 5000</span>
            </div>

          </section>

          <section class="lc-media-section">

            <div class="lc-section-heading">
              <div>
                <span class="lc-section-kicker">MEDIA STUDIO</span>
                <h3>Bring your story to life</h3>
                <p>Add up to four images or one video.</p>
              </div>

              <span class="lc-media-count" id="lc-media-count">
                0 / 4
              </span>
            </div>

            <div class="lc-media-tools">

              <button
                type="button"
                class="lc-media-tool"
                id="lc-add-images"
              >
                <span>▧</span>
                <strong>Photos</strong>
                <small>JPEG · PNG · WebP</small>
              </button>

              <button
                type="button"
                class="lc-media-tool"
                id="lc-add-video"
              >
                <span>▷</span>
                <strong>Video</strong>
                <small>MP4 · WebM</small>
              </button>

            </div>

            <input
              type="file"
              id="lc-image-input"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
            />

            <input
              type="file"
              id="lc-video-input"
              accept="video/mp4,video/webm"
              hidden
            />

            <div
              class="lc-media-grid"
              id="lc-media-grid"
              aria-live="polite"
            ></div>

            <div class="lc-media-guidance">
              Images up to 8 MB each · Videos up to 40 MB.
              Your uploads are stored privately.
            </div>

          </section>

          <section class="lc-preview-section">

            <button
              type="button"
              class="lc-preview-toggle"
              id="lc-preview-toggle"
            >
              <span>Preview your post</span>
              <span>↗</span>
            </button>

            <div
              class="lc-preview-card"
              id="lc-preview-card"
              hidden
            >
              <div class="lc-preview-label">POST PREVIEW</div>
              <h3 id="lc-preview-title"></h3>
              <p id="lc-preview-content"></p>
              <div id="lc-preview-media"></div>
            </div>

          </section>

        </main>

        <footer class="lc-footer">

          <div class="lc-footer-note">
            <span class="lc-free-mark">✦</span>
            <span>Publishing is free. No stake required.</span>
          </div>

          <button
            type="button"
            class="lc-publish-button"
            id="lc-publish"
          >
            <span>Publish to Ledger</span>
            <span>→</span>
          </button>

        </footer>

      </div>
    `;

    document.body.appendChild(this.root);

    this.bindEvents();
  },

  bindEvents() {
    const el = id => this.root.querySelector(`#${id}`);

    el('lc-close').addEventListener(
      'click',
      () => this.close()
    );

    el('lc-save-draft').addEventListener(
      'click',
      () => this.saveDraft()
    );

    el('lc-add-images').addEventListener(
      'click',
      () => el('lc-image-input').click()
    );

    el('lc-add-video').addEventListener(
      'click',
      () => el('lc-video-input').click()
    );

    el('lc-image-input').addEventListener(
      'change',
      event => this.addFiles(event.target.files)
    );

    el('lc-video-input').addEventListener(
      'change',
      event => this.addFiles(event.target.files)
    );

    el('lc-content').addEventListener(
      'input',
      () => this.updateCharacterCount()
    );

    el('lc-preview-toggle').addEventListener(
      'click',
      () => this.togglePreview()
    );

    el('lc-publish').addEventListener(
      'click',
      () => this.publish()
    );

    el('lc-visibility').addEventListener(
      'change',
      event => {
        this.visibility = event.target.value;
      }
    );

    el('lc-media-grid').addEventListener(
      'click',
      event => this.handleMediaAction(event)
    );

    this.root.addEventListener('keydown', event => {
      if (
        event.key === 'Escape' &&
        !this.publishing
      ) {
        this.close();
      }
    });
  },

	  async loadTipCurrencies() {
    if (this.tipCurrenciesLoaded) return true;

    if (this.tipCurrenciesLoading) {
      return this.tipCurrenciesLoading;
    }

    const select = this.root?.querySelector('#lc-tip-currency');

    if (!select) return false;

    select.disabled = true;
    select.innerHTML = '<option value="">Loading currencies...</option>';

    this.tipCurrenciesLoading = (async () => {
      try {
        const response = await AURUM.WalletAPI.getAccount();

        const currencies = Array.isArray(
          response.supported_wallet_currencies
        )
          ? response.supported_wallet_currencies
              .filter(currency =>
                /^[A-Z]{3}$/.test(
                  String(currency.currency_code || '').toUpperCase()
                )
              )
              .map(currency => ({
                currency_code: String(currency.currency_code).toUpperCase(),
                minor_unit_exponent: Number(currency.minor_unit_exponent),
              }))
          : [];

        if (!currencies.length) {
          throw new Error('No supported tipping currencies were returned.');
        }

        this.tipCurrencies = currencies;

        const walletPreference = String(
          response.account?.currency_preference || ''
        ).toUpperCase();

        const availableCodes = currencies.map(
          currency => currency.currency_code
        );

        const preferredCode = availableCodes.includes(
          this.draftTipCurrencyCode
        )
          ? this.draftTipCurrencyCode
          : availableCodes.includes(walletPreference)
            ? walletPreference
            : availableCodes[0];

        select.innerHTML = currencies.map(currency => `
          <option value="${currency.currency_code}">
            ${currency.currency_code}
          </option>
        `).join('');

        this.tipCurrencyCode = preferredCode;
        select.value = preferredCode;
        select.disabled = false;

        this.tipCurrenciesLoaded = true;

        return true;

      } catch (error) {
        console.error(
          '[Ledger Composer] Could not load tipping currencies:',
          error
        );

        select.innerHTML =
          '<option value="">Currencies unavailable</option>';

        select.disabled = true;

        return false;

      } finally {
        this.tipCurrenciesLoading = null;
      }
    })();

    return this.tipCurrenciesLoading;
  },

    open() {
    if (!this.root) this.init();

    if (!this.root) {
      console.error(
        '[Ledger Composer] Could not initialize the composer.',
        {
          mediaStudio: !!window.LedgerMediaStudio,
          root: this.root
        }
      );

      AURUM.showToast(
        'The post composer could not initialize. Please refresh and try again.',
        'error'
      );

      return;
	}
		
    this.previousScroll = window.scrollY;

    this.media.create(() => this.renderMedia());

    this.loadDraft();
	    this.loadTipCurrencies();

    this.root.classList.add('is-open');

    this.root.setAttribute('aria-hidden', 'false');

    document.body.classList.add('lc-open');

    this.opened = true;

    setTimeout(() => {
      this.root.querySelector('#lc-content')?.focus();
    }, 150);
  },

  async close() {
    if (!this.opened || this.publishing) return;

    const hasContent =
      this.getContent() ||
      this.media.items.length;

    if (hasContent) {
      const leave = confirm(
        'Close the Composer? Your saved text draft will remain available, but selected media attachments will be discarded.'
      );

      if (!leave) return;
    }

    await this.media.cleanup();

    this.root.classList.remove('is-open');

    this.root.setAttribute('aria-hidden', 'true');

    document.body.classList.remove('lc-open');

    this.opened = false;

    window.scrollTo({
      top: this.previousScroll,
      behavior: 'instant'
    });
  },

  getContent() {
    return this.root
      ?.querySelector('#lc-content')
      ?.value.trim() || '';
  },

  addFiles(files) {
    try {
      this.media.addFiles(files);
    } catch (error) {
      AURUM.showToast(error.message, 'error');
    }

    this.root.querySelector('#lc-image-input').value = '';
    this.root.querySelector('#lc-video-input').value = '';
  },

  renderMedia() {
    const grid = this.root.querySelector('#lc-media-grid');

    const count = this.root.querySelector('#lc-media-count');

    if (!grid || !count) return;

    const items = this.media.items;

    count.textContent = `${items.length} / 4`;

    grid.innerHTML = items.map((item, index) => {

      const preview = item.type === 'video'
        ? `
          <video
            src="${item.url}"
            controls
            playsinline
            preload="metadata"
          ></video>
        `
        : `
          <img
            src="${item.url}"
            alt="Selected image ${index + 1}"
          />
        `;

      return `
        <article class="lc-media-item">

          <div class="lc-media-preview">
            ${preview}

            <span class="lc-media-type">
              ${item.type === 'video' ? 'VIDEO' : 'IMAGE'}
            </span>
          </div>

          <div class="lc-media-item-footer">

            <span>${this.escapeHTML(item.file.name)}</span>

            <div class="lc-media-actions">

              <button
                type="button"
                data-action="up"
                data-index="${index}"
                aria-label="Move earlier"
               ${index === 0 || item.status === 'uploading' ? 'disabled' : ''}
              >↑</button>

              <button
                type="button"
                data-action="down"
                data-index="${index}"
                aria-label="Move later"
                ${index === items.length - 1 || item.status === 'uploading' ? 'disabled' : ''}
              >↓</button>

              <button
                type="button"
                data-action="remove"
                data-index="${index}"
                aria-label="Remove attachment"
					 ${item.status === 'uploading' ? 'disabled' : ''}
              >×</button>

            </div>

          </div>

          <div class="lc-upload-track">
            <span style="width:${item.progress}%"></span>
          </div>

          <small class="lc-upload-status">
            ${
              item.status === 'uploaded'
                ? 'Uploaded'
                : item.status === 'uploading'
                  ? `Uploading ${item.progress}%`
                  : item.status === 'error'
                    ? this.escapeHTML(item.error || 'Upload failed')
                    : 'Ready to upload'
            }
          </small>

        </article>
      `;
    }).join('');

    const hasVideo = items.some(
      item => item.type === 'video'
    );

    this.root.querySelector('#lc-add-images').disabled =
      hasVideo || items.length >= 4;

    this.root.querySelector('#lc-add-video').disabled =
      items.length > 0;
  },

  handleMediaAction(event) {
  const button = event.target.closest('[data-action]');

  if (!button || button.disabled) return;

  const index = Number(button.dataset.index);

  const item = this.media.items[index];

  if (!item || item.status === 'uploading') return;

  if (button.dataset.action === 'remove') {
    this.media.remove(index);
    return;
  }

  if (button.dataset.action === 'up') {
    this.media.move(index, -1);
    return;
  }

  if (button.dataset.action === 'down') {
    this.media.move(index, 1);
  }
},

  updateCharacterCount() {
    const input = this.root.querySelector('#lc-content');

    this.root.querySelector(
      '#lc-character-count'
    ).textContent = `${input.value.length} / 5000`;
  },

  togglePreview() {
    const card = this.root.querySelector('#lc-preview-card');

    const title = this.root.querySelector('#lc-title').value.trim();

    const content = this.getContent();

    const media = this.root.querySelector('#lc-preview-media');

    this.root.querySelector('#lc-preview-title').textContent = title;

    this.root.querySelector('#lc-preview-content').textContent = content;

    media.innerHTML = this.media.items.map(item => {
      return item.type === 'video'
        ? `<video src="${item.url}" controls playsinline></video>`
        : `<img src="${item.url}" alt="Post preview" />`;
    }).join('');

    card.hidden = !card.hidden;

    this.root.querySelector('#lc-preview-toggle')
      .querySelector('span:first-child').textContent =
        card.hidden ? 'Preview your post' : 'Hide preview';
  },

  saveDraft() {
    const draft = {
      title: this.root.querySelector('#lc-title').value,
      content: this.getContent(),
      visibility: this.visibility,
		tip_currency_code:
        this.root.querySelector('#lc-tip-currency')?.value ||
        this.tipCurrencyCode,
      saved_at: new Date().toISOString(),
    };

    localStorage.setItem(
      this.draftKey,
      JSON.stringify(draft)
    );

    AURUM.showToast('Your text draft has been saved.', 'gold');
  },

  loadDraft() {
    try {
      const raw = localStorage.getItem(this.draftKey);

      if (!raw) return;

      const draft = JSON.parse(raw);
		      this.draftTipCurrencyCode = String(
        draft.tip_currency_code || ''
      ).toUpperCase();

      this.root.querySelector('#lc-title').value =
        draft.title || '';

      this.root.querySelector('#lc-content').value =
        draft.content || '';

      this.visibility = draft.visibility || 'public';

      this.root.querySelector('#lc-visibility').value =
        this.visibility;

      this.updateCharacterCount();

    } catch (_) {}
  },

  async publish() {
    if (this.publishing) return;

    const content = this.getContent();

    const title = this.root
      .querySelector('#lc-title')
      .value.trim();

    if (!content) {
      AURUM.showToast(
        'Write something before publishing.',
        'error'
      );

      return;
    }

    if (content.length > 5000) {
      AURUM.showToast(
        'Your post must be 5000 characters or fewer.',
        'error'
      );

      return;
    }

    const button = this.root.querySelector('#lc-publish');

    this.publishing = true;

    button.disabled = true;

    button.innerHTML = '<span>Preparing your post…</span>';

    try {
      const mediaIds = await this.media.uploadAll();

      button.innerHTML = '<span>Publishing…</span>';

            const currenciesReady = await this.loadTipCurrencies();

      if (!currenciesReady) {
        throw new Error(
          'Unable to load supported tipping currencies. Please try again.'
        );
      }

      const selectedTipCurrency = String(
        this.root.querySelector('#lc-tip-currency')?.value || ''
      ).toUpperCase();

      if (!this.tipCurrencies.some(
        currency => currency.currency_code === selectedTipCurrency
      )) {
        throw new Error('Please select a valid tipping currency.');
      }

      const mediaIds = await this.media.uploadAll();

      button.innerHTML = '<span>Publishing…</span>';

      await AURUM.LedgerAPI.createSocialPost({
        title: title || undefined,
        content,
        visibility: this.visibility,
        tip_currency_code: selectedTipCurrency,
        media_ids: mediaIds,
      });

      localStorage.removeItem(this.draftKey);

      this.media.clear();

      this.root.querySelector('#lc-title').value = '';
      this.root.querySelector('#lc-content').value = '';

      this.root.classList.remove('is-open');

      this.root.setAttribute('aria-hidden', 'true');

      document.body.classList.remove('lc-open');

      this.opened = false;

      this.publishing = false;

      button.disabled = false;

      button.innerHTML = `
        <span>Publish to Ledger</span>
        <span>→</span>
      `;

      AURUM.showToast(
        'Your post is now live on the Ledger.',
        'gold'
      );

      if (window.LedgerPage) {
        LedgerPage.feedMode = 'all';

        LedgerPage.container
          ?.querySelectorAll('[data-feed-mode]')
          .forEach(item => {
            const active = item.dataset.feedMode === 'all';

            item.classList.toggle('btn-primary', active);
            item.classList.toggle('btn-outline', !active);

            item.setAttribute(
              'aria-pressed',
              String(active)
            );
          });

        await LedgerPage.loadPosts(false);
      }

      window.scrollTo({
        top: 0,
        behavior: 'smooth'
      });

    } catch (error) {
      AURUM.showToast(
        error.message || 'Unable to publish your post.',
        'error'
      );

      this.publishing = false;

      button.disabled = false;

      button.innerHTML = `
        <span>Try publishing again</span>
        <span>→</span>
      `;
    }
  },

  escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    })[char]);
  },

};

document.addEventListener('DOMContentLoaded', () => {
  window.LedgerComposer.init();
});
