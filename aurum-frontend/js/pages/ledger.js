/* ============================================
   AURUM — The Ledger (Main Feed)
   FIX (stake colors): stakeColor map previously checked for
   'verified'/'pending'/'disputed', which never matched the real
   stake_status values ('locked'/'returned'/'appeal_pending'/
   'slashed') — every post fell through to the same dull grey
   default regardless of actual state. Fixed to match real values.

   FIX (media): postHTML read post.media_url (singular) but the
   backend writes and returns media_urls (plural) — images never
   rendered. Fixed to read the real field name.

   NEW (comments — full-screen detail view): tapping the comment
   icon on a post no longer expands an inline dropdown under the
   card. Instead it swaps the whole Ledger container into a
   full-screen "post detail" view — the original post pinned at
   the top, the full threaded comment list below it, and a
   composer at the bottom — with a back arrow to return to the
   feed. Matches the Instagram/Threads pattern the user asked for,
   and keeps the main feed clean regardless of comment volume.
============================================ */

/* ---- Aurum-branded amount formatter (₳ not $) ---- */
function formatAurum(amount) {
  const n = parseFloat(amount) || 0;
  if (n >= 1000000) return `₳${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000)    return `₳${(n / 1000).toFixed(1)}K`;
  return `₳${n.toFixed(2)}`;
}

const COMMENT_MAX_LENGTH = 180;

window.LedgerPage = {
  container:   null,
  offset:      0,
  pageSize:    20,
  loading:     false,
  initialized: false,
  hasMore:     true,
  feedMode:    'all',

  /* Full post objects keyed by id, populated as the feed loads,
     so the detail view can pin the correct post at the top
     without a dedicated "get single post" endpoint. */
  postsCache: new Map(),

   /* Which post's detail view is currently open, if any. */
  currentDetailPostId: null,

  /* Prevents older comment requests from overwriting a newer
     post's discussion after rapid navigation. */
  commentLoadToken: 0,
	
  init(containerId) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;
    if (!this.initialized) {
      this.render();
      this.loadPosts(false);
      this.initialized = true;

      /* FIX: browser back button used to exit the app entirely
         while viewing post detail, since opening it never pushed a
         history entry. Now popping our own history entry (pushed in
         openPostDetail) just closes the detail view instead. */
           window.addEventListener('popstate', (event) => {

        const detailState = event.state;

        /* Browser Forward can return the user to a previously
           opened post. Restore it without creating another
           browser-history entry. */
        if (
          detailState?.aurumPostDetail &&
          detailState.postId
        ) {
          this.restorePostDetail(detailState.postId);
          return;
        }

        /* Browser Back has left the post-detail history entry. */
        if (this.currentDetailPostId) {
          this.closePostDetail(true);
        }

      });
    }
  },

    render() {
    this.container.innerHTML = `
      <div class="ledger-wrap">

        <div id="ledger-main">

          <!-- LEDGER HERO -->
          <section class="ledger-hero">
            <div class="ledger-hero-content">

              <div class="ledger-eyebrow">
                AURUM · THE SOCIAL NETWORK
              </div>

              <h1 class="ledger-title">
                The <span>Ledger.</span>
              </h1>

              <p class="ledger-description">
                Discover ideas, share your journey, celebrate
                achievements and connect with people building
                meaningful things across AURUM.
              </p>

              <div class="ledger-hero-actions">
                <button
                  class="btn btn-primary ledger-create-btn"
                  id="ledger-create-post"
                >
                  + Share a Win
                </button>
              </div>

            </div>
          </section>

          <!-- QUICK COMPOSER -->
          <section class="ledger-composer">

            <div class="ledger-composer-heading">
              <div class="ledger-composer-mark">✦</div>

              <div>
                <strong>Share something meaningful</strong>
                <small>
                  Your ideas, updates and discussions belong here.
                </small>
              </div>
            </div>

            <textarea
              id="social-post-content"
              maxlength="5000"
              rows="3"
              placeholder="What's happening in your world?"
            ></textarea>

            <div class="ledger-composer-footer">

              <span class="ledger-composer-hint">
                Ordinary posts are free. No stake required.
              </span>

              <button
                class="btn btn-primary ledger-publish-btn"
                id="social-post-submit"
              >
                Publish
              </button>

            </div>

          </section>

          <!-- FEED HEADING -->
          <div class="ledger-feed-heading">
            <h3>Explore the Ledger</h3>
            <span>Your AURUM community</span>
          </div>

          <!-- FEED FILTERS -->
          <nav class="feed-modes" aria-label="Feed filters">

            <button
              class="btn btn-primary"
              data-feed-mode="all"
              aria-pressed="true"
            >
              For You
            </button>

            <button
              class="btn btn-outline"
              data-feed-mode="following"
              aria-pressed="false"
            >
              Following
            </button>

            <button
              class="btn btn-outline"
              data-feed-mode="community"
              aria-pressed="false"
            >
              Community
            </button>

            <button
              class="btn btn-outline"
              data-feed-mode="proof"
              aria-pressed="false"
            >
              Proof & Wins
            </button>

          </nav>

          <!-- FEED -->
          <div class="feed" id="ledger-feed"></div>

          <!-- LOAD MORE -->
          <div
            style="padding:24px;text-align:center;"
            id="load-more-wrap"
          >
            <button
              class="btn btn-ghost btn-sm"
              id="btn-load-more"
            >
              Load More
            </button>
          </div>

        </div>

        <!-- POST DETAIL -->
        <div id="post-detail-view" style="display:none;">

          <div class="detail-header">

            <button class="detail-back-btn" id="btn-detail-back">

              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
              >
                <path d="M19 12H5M12 19l-7-7 7-7"/>
              </svg>

              <span>Back</span>

            </button>

            <span class="detail-header-title">
              Discussion
            </span>

          </div>

          <div class="detail-scroll">

            <div id="detail-pinned-post"></div>

            <div class="detail-comments-divider">
              Comments & Discussion
            </div>

            <div
              class="detail-comments-list"
              id="detail-comments-list"
            ></div>

          </div>

          <div class="detail-composer" id="detail-composer">

            <textarea
              class="comment-input"
              id="detail-comment-input"
              maxlength="${COMMENT_MAX_LENGTH}"
              placeholder="Add to the discussion..."
              rows="1"
            ></textarea>

            <div class="comment-input-footer">

              <span
                class="comment-char-count"
                data-max="${COMMENT_MAX_LENGTH}"
              >
                0/${COMMENT_MAX_LENGTH}
              </span>

              <button
                class="btn btn-primary btn-sm"
                id="btn-detail-comment-submit"
              >
                Reply
              </button>

            </div>

          </div>

        </div>

        <!-- PROOF-OF-STAKE WIN MODAL -->
        <div
          class="modal-overlay"
          id="full-post-modal"
          style="display:none;"
        >

          <div class="modal">

            <div class="modal-handle"></div>

            <h3 class="modal-title">
              Publish a Verified Win
            </h3>

            <p class="input-hint">
              Share an achievement and optionally stake on its
              authenticity.
            </p>

            <div class="input-group">

              <label class="input-label">
                Title
              </label>

              <input
                class="input"
                type="text"
                id="fp-title"
                placeholder="What did you achieve?"
              />

            </div>

            <div class="input-group">

              <label class="input-label">
                Category
              </label>

              <select class="input" id="fp-category">

                <option value="">Select category</option>
                <option value="cybersecurity">Cybersecurity</option>
                <option value="gaming">Gaming</option>
                <option value="technology">Technology</option>
                <option value="business">Business</option>
                <option value="fitness">Fitness</option>
                <option value="creativity">Creativity</option>
                <option value="education">Education</option>

              </select>

            </div>

            <div class="input-group">

              <label class="input-label">
                Description
              </label>

              <textarea
                class="input"
                id="fp-description"
                rows="4"
                placeholder="Tell the story behind this achievement..."
              ></textarea>

            </div>

            <div class="input-group">

              <label class="input-label">
                Evidence link
              </label>

              <input
                class="input"
                type="url"
                id="fp-evidence"
                placeholder="https://..."
              />

              <p class="input-hint">
                Optional evidence supporting your achievement.
              </p>

            </div>

            <div class="input-group">

              <label
                class="input-label"
                for="fp-tip-currency"
              >
                Stake and tip currency
              </label>

              <select
                class="input"
                id="fp-tip-currency"
              >
                <option value="">
                  Loading supported currencies...
                </option>
              </select>

            </div>

            <div class="input-group">

              <label
                class="input-label"
                for="fp-stake"
              >
                Proof stake amount
              </label>

              <input
                class="input"
                id="fp-stake"
                type="number"
                min="5"
                step="any"
                value="5"
              />

              <small class="input-hint">
                Minimum 5 units of the selected currency.
              </small>

            </div>

            <div
              style="
                display:flex;
                gap:12px;
                margin-top:20px;
              "
            >

              <button
                class="btn btn-ghost btn-full"
                id="btn-fp-cancel"
              >
                Cancel
              </button>

              <button
                class="btn btn-primary btn-full"
                id="btn-fp-submit"
              >
                Publish Win
              </button>

            </div>

          </div>

        </div>

      </div>
    `;

    this.applyStyles();
    this.bindEvents();

    this.container
      .querySelectorAll('[data-feed-mode]')
      .forEach(button => {

        button.addEventListener('click', () => {

          this.feedMode = button.dataset.feedMode;

          this.container
            .querySelectorAll('[data-feed-mode]')
            .forEach(item => {

              const active = item === button;

              item.classList.toggle('btn-primary', active);
              item.classList.toggle('btn-outline', !active);

              item.setAttribute(
                'aria-pressed',
                String(active)
              );

            });

          this.loadPosts(false);

        });

      });

    this.container
      .querySelector('#social-post-submit')
      ?.addEventListener(
        'click',
        () => this.submitSocialPost()
      );

    // Currency loading is needed only for proof-staked wins.
    // Wallet currencies are loaded only when the proof-stake
// creation experience is opened.
  },

  bindEvents() {
    /* Create Post action belongs to Ledger. */
    document.getElementById('ledger-create-post')
      ?.addEventListener('click', () => this.openFullPostSheet());
	  /* Load more */
    document.getElementById('btn-load-more')
      ?.addEventListener('click', () => {
        if (!this.loading && this.hasMore) {
          this.loadPosts(true);
        }
      });

    /* Full post sheet */
    document.getElementById('btn-fp-cancel')
      ?.addEventListener('click', () => this.closeFullPostSheet());
    document.getElementById('btn-fp-submit')
      ?.addEventListener('click', () => this.submitFullPost());
    document.getElementById('full-post-modal')
      ?.addEventListener('click', (e) => {
        if (e.target.id === 'full-post-modal') this.closeFullPostSheet();
      });

    /* Detail view — back button — triggers browser history.back()
       instead of calling closePostDetail() directly, so the browser's
       native back button and this button stay in sync (both go
       through the same popstate handler below). */
    document.getElementById('btn-detail-back')
      ?.addEventListener('click', () => history.back());

    /* Detail view — comment composer */
    document.getElementById('detail-comment-input')
      ?.addEventListener('input', (e) => this.updateCharCount(e.target));

    document.getElementById('btn-detail-comment-submit')
      ?.addEventListener('click', (e) => this.submitComment(null, e.target));
  },

  async loadPosts(append = false) {
    if (this.loading) return;
    this.loading = true;

    const feed       = document.getElementById('ledger-feed');
    const loadMoreWrap = document.getElementById('load-more-wrap');
    if (!feed) { this.loading = false; return; }

    if (!append) {
      this.offset = 0;
      this.hasMore = true;
      feed.innerHTML = this.skeletons(3);
    } else {
      feed.insertAdjacentHTML('beforeend',
        `<div id="append-skeleton">${this.skeletons(2)}</div>`);
    }

    try {
      const data  = await AURUM.LedgerAPI.getFeed(this.offset, this.feedMode);
      const posts = data.posts || [];

      document.getElementById('append-skeleton')?.remove();

      if (!append) feed.innerHTML = '';

      if (!posts.length && !append) {
  feed.innerHTML = `
    <div class="ledger-empty-state">

      <div class="ledger-empty-icon">✦</div>

      <h4>Your community starts here.</h4>

      <p>
        Share an idea, start a discussion, publish an update
        or celebrate something you've achieved.
        Your contribution could be the first.
      </p>

      <button
        class="btn btn-primary btn-sm"
        id="ledger-empty-create"
      >
        Create a post
      </button>

    </div>
  `;

  document
    .getElementById('ledger-empty-create')
    ?.addEventListener('click', () => {
      document
        .getElementById('social-post-content')
        ?.focus();

      document
        .getElementById('social-post-content')
        ?.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });
    });

  if (loadMoreWrap) {
    loadMoreWrap.style.display = 'none';
  }

  this.loading = false;
  return;
	  }
        if (loadMoreWrap) loadMoreWrap.style.display = 'none';
        this.loading = false;
        return;
      }

      posts.forEach(post => {
        this.postsCache.set(String(post.id), post);
        feed.insertAdjacentHTML('beforeend', this.postHTML(post));
      });

      this.offset  += posts.length;
      this.hasMore  = posts.length >= this.pageSize;

      if (loadMoreWrap) {
        loadMoreWrap.style.display = this.hasMore ? 'block' : 'none';
      }

    } catch (err) {
      document.getElementById('append-skeleton')?.remove();

            if (!append) {
        feed.innerHTML = `
          <div class="ledger-error-state">

            <div class="ledger-empty-icon">
              !
            </div>

            <h4>Unable to load the Ledger</h4>

            <p>
              We couldn't retrieve the latest AURUM activity.
              Your posts are safe. Please try again.
            </p>

            <button
              class="btn btn-primary btn-sm"
              id="ledger-retry-feed"
            >
              Try Again
            </button>

          </div>
        `;

        if (loadMoreWrap) {
          loadMoreWrap.style.display = 'none';
        }

        document
          .getElementById('ledger-retry-feed')
          ?.addEventListener('click', () => {
            this.loadPosts(false);
          });

      } else {
        feed.insertAdjacentHTML(
          'beforeend',
          `
            <div class="ledger-error-state">
              <p>Couldn't load more posts.</p>
              <button
                class="btn btn-ghost btn-sm"
                id="ledger-retry-more"
              >
                Retry
              </button>
            </div>
          `
        );

        document
          .getElementById('ledger-retry-more')
          ?.addEventListener('click', () => {
            document
              .getElementById('ledger-retry-more')
              ?.closest('.ledger-error-state')
              ?.remove();

            this.loadPosts(true);
          });
      }
    } finally {
      this.loading = false;
      this.bindPostEvents();
    }
  },

  openFullPostSheet() {
  const modal = document.getElementById('full-post-modal');

  if (modal) {
    modal.style.display = 'flex';
    this.loadTipCurrencies();
  }
},

	async loadTipCurrencies() {
  const socialSelect = document.getElementById('social-tip-currency');
  const proofSelect = document.getElementById('fp-tip-currency');

  try {
    const account = await AURUM.WalletAPI.getAccount();
    const currencies = account.supported_wallet_currencies || [];

    this.tipCurrencyMap = new Map(
      currencies.map(currency => [
        currency.currency_code,
        Number(currency.minor_unit_exponent),
      ])
    );

    const options = currencies.map(currency => `
      <option value="${this.escapeHTML(currency.currency_code)}">
        ${this.escapeHTML(currency.currency_code)}
      </option>
    `).join('');

    const placeholder = '<option value="">Select currency</option>';

    if (socialSelect) {
      socialSelect.innerHTML = placeholder + options;
      if (currencies.some(c => c.currency_code === 'NGN')) {
        socialSelect.value = 'NGN';
      } else if (currencies.length) {
        socialSelect.value = currencies[0].currency_code;
      }
    }

    if (proofSelect) {
      proofSelect.innerHTML = placeholder + options;
      if (currencies.some(c => c.currency_code === 'NGN')) {
        proofSelect.value = 'NGN';
      } else if (currencies.length) {
        proofSelect.value = currencies[0].currency_code;
      }
    }

    if (!currencies.length) {
      AURUM.showToast('No supported wallet currencies are currently enabled.', 'error');
    }
  } catch (error) {
    if (socialSelect) {
      socialSelect.innerHTML = '<option value="">Currencies unavailable</option>';
    }
    if (proofSelect) {
      proofSelect.innerHTML = '<option value="">Currencies unavailable</option>';
    }
    AURUM.showToast('Could not load supported currencies. Please try again.', 'error');
  }
},

  async submitSocialPost() {

    const input = document.getElementById(
      'social-post-content'
    );

    const button = document.getElementById(
      'social-post-submit'
    );

    const content = input?.value.trim();

    if (!content) {
      return AURUM.showToast(
        'Write something before posting.',
        'error'
      );
    }

    if (content.length > 5000) {
      return AURUM.showToast(
        'Your post must be 5000 characters or fewer.',
        'error'
      );
    }

    if (!button || button.disabled) return;

    button.disabled = true;
    button.textContent = 'Publishing...';

    try {

      await AURUM.LedgerAPI.createSocialPost({
        content,
      });

      input.value = '';

      AURUM.showToast(
        'Your update is now live.',
        'gold'
      );

      this.feedMode = 'all';

      this.container
        .querySelectorAll('[data-feed-mode]')
        .forEach(item => {

          const active = item.dataset.feedMode === 'all';

          item.classList.toggle('btn-primary', active);
          item.classList.toggle('btn-outline', !active);

          item.setAttribute(
            'aria-pressed',
            String(active)
          );

        });

      this.loadPosts(false);

    } catch (error) {

      AURUM.showToast(
        error.message || 'Could not publish your post.',
        'error'
      );

    } finally {

      button.disabled = false;
      button.textContent = 'Publish';

    }

  },

  async submitFullPost() {
  const title = document.getElementById('fp-title')?.value.trim();
  const category = document.getElementById('fp-category')?.value;
  const description = document.getElementById('fp-description')?.value.trim();
  const evidence = document.getElementById('fp-evidence')?.value.trim();
  const stakeAmount = Number(document.getElementById('fp-stake')?.value);
  const currencyCode = document.getElementById('fp-tip-currency')?.value;
  const button = document.getElementById('btn-fp-submit');

  if (!description) {
    return AURUM.showToast('Add a description of your win.', 'error');
  }

  if (!currencyCode || !this.tipCurrencyMap?.has(currencyCode)) {
    return AURUM.showToast('Choose a supported post currency.', 'error');
  }

  if (!Number.isFinite(stakeAmount) || stakeAmount < 5) {
    return AURUM.showToast('The minimum proof stake is 5 currency units.', 'error');
  }

  const exponent = this.tipCurrencyMap.get(currencyCode);
  const amountMinor = Math.round(stakeAmount * (10 ** exponent));

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    Math.abs(amountMinor / (10 ** exponent) - stakeAmount) > 0.00000001
  ) {
    return AURUM.showToast('Enter a valid amount for this currency.', 'error');
  }

  button.textContent = 'Posting...';
  button.disabled = true;

  try {
    await AURUM.LedgerAPI.createPost({
      content: description,
      amount_minor: amountMinor,
      currency_code: currencyCode,
      tip_currency_code: currencyCode,
      title: title || undefined,
      achievement_category: category || undefined,
      media_urls: evidence || undefined,
    });

    document.getElementById('fp-title').value = '';
    document.getElementById('fp-category').value = '';
    document.getElementById('fp-description').value = '';
    document.getElementById('fp-evidence').value = '';
    document.getElementById('fp-stake').value = '5';

    AURUM.showToast('Win posted. Stake locked in escrow.', 'gold');
    this.closeFullPostSheet();
    this.loadPosts(false);
  } catch (error) {
    AURUM.showToast(error.message || 'Post failed.', 'error');
  } finally {
    button.textContent = 'Post Win';
    button.disabled = false;
  }
},
  bindPostEvents() {
    document.querySelectorAll('.btn-post-profile').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => App.openPublicProfile(btn.dataset.username));
    });
    /* ---- Tip buttons ---- */
document.querySelectorAll('.btn-tip').forEach(btn => {
  if (btn.dataset.bound) return;
  btn.dataset.bound = '1';

  btn.addEventListener('click', async () => {
    const postId = btn.dataset.postId;
    const receiverId = btn.dataset.receiverId;
    const currencyCode = btn.dataset.currency;
    const exponent = this.tipCurrencyMap?.get(currencyCode);

    if (!receiverId) {
      AURUM.showToast('Could not identify post author for tip.', 'error');
      return;
    }

    if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) {
      AURUM.showToast('Tip currency information is unavailable. Reload and try again.', 'error');
      return;
    }

    const amountInput = prompt(`Enter tip amount in ${currencyCode}:`);

    if (amountInput === null) return;

    const amount = Number(amountInput.trim());

    if (!Number.isFinite(amount) || amount <= 0) {
      AURUM.showToast('Enter a valid positive tip amount.', 'error');
      return;
    }

    const amountMinor = Math.round(amount * (10 ** exponent));

    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      AURUM.showToast('Tip amount is invalid or too large.', 'error');
      return;
    }

    btn.disabled = true;

    try {
      await AURUM.TipsAPI.send({
        post_id: postId,
        receiver_id: receiverId,
        currency_code: currencyCode,
        amount_minor: amountMinor,
      });

      AURUM.showToast(`Tip sent in ${currencyCode}!`, 'gold');
    } catch (error) {
      AURUM.showToast(error.message || 'Tip failed.', 'error');
    } finally {
      btn.disabled = false;
    }
  });
});
	  /* ---- Cheer (Gold Button on posts) ---- */
    document.querySelectorAll('.btn-cheer').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', async () => {
        const postId    = btn.dataset.postId;
        const countEl   = btn.querySelector('.cheer-count');
        const prevCount = parseInt(countEl?.textContent || '0', 10);

        btn.classList.add('cheered');
        btn.disabled = true;
        if (countEl) countEl.textContent = prevCount + 1;

        try {
          await AURUM.LedgerAPI.cheer(postId);
        } catch (err) {
          btn.classList.remove('cheered');
          btn.disabled = false;
          if (countEl) countEl.textContent = prevCount;
          AURUM.showToast(err.message || 'Could not cheer post.', 'error');
        }
      });
    });

	  /* ---- Delete post ---- */
    document.querySelectorAll('.btn-delete-post').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const postId = btn.dataset.postId;
        if (!confirm('Delete this post? This cannot be undone.')) return;
        btn.disabled = true;
        try {
          await AURUM.LedgerAPI.deletePost(postId);
          const card = btn.closest('.post-card');
          if (card) card.remove();
          AURUM.showToast('Post deleted.', 'gold');
        } catch (err) {
          btn.disabled = false;
          AURUM.showToast(err.message || 'Could not delete post.', 'error');
        }
      });
    });

    /* ---- Flag / report post ---- */
    document.querySelectorAll('.btn-flag-post').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        this.openFlagReasonPicker(btn, btn.dataset.postId);
      });
    });
	  
    /* ---- Comment icon — opens full-screen detail view ---- */
    document.querySelectorAll('.btn-comment-toggle').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', () => {
        this.openPostDetail(btn.dataset.postId);
      });
    });
  },

  /* -----------------------------------------
     POST DETAIL VIEW — full-screen swap
  ----------------------------------------- */
    openPostDetail(
    postId,
    suppliedPost = null,
    { pushHistory = true } = {}
  ) {

    const post = suppliedPost ||
      this.postsCache.get(String(postId));

    if (!post) {
      AURUM.showToast(
        'Could not open this post.',
        'error'
      );
      return;
    }

    const normalizedPostId = String(postId);

    this.currentDetailPostId = normalizedPostId;

    if (pushHistory) {

      const query = new URLSearchParams(location.search);
      query.set('post', normalizedPostId);

      history.pushState(
        {
          ...(history.state || {}),
          aurumPostDetail: true,
          postId: normalizedPostId
        },
        '',
        `${location.pathname}?${query.toString()}${location.hash}`
      );

    }

    const mainView = document.getElementById('ledger-main');
    const detailView = document.getElementById('post-detail-view');

    if (!mainView || !detailView) return;

    mainView.style.display = 'none';
    detailView.style.display = 'flex';

    const pinnedWrap = document.getElementById(
      'detail-pinned-post'
    );

    if (pinnedWrap) {
      pinnedWrap.innerHTML = this.postHTML(
        post,
        { inDetail: true }
      );
    }

    /* Bind actions on the pinned post. */
    this.bindPostEvents();

    /* Reset the discussion composer. */
    const input = document.getElementById(
      'detail-comment-input'
    );

    if (input) {
      input.value = '';
      this.updateCharCount(input);
    }

    this.loadComments(normalizedPostId);

    document.querySelector('.detail-scroll')?.scrollTo({
      top: 0,
      behavior: 'instant'
    });

  },


  async restorePostDetail(postId) {

    const normalizedPostId = String(postId);

    let post = this.postsCache.get(normalizedPostId);

    if (!post) {

      try {

        const result = await AURUM.LedgerAPI.getPost(
          normalizedPostId
        );

        post = result.post;

        /* Do not restore a stale request if the user has
           already navigated somewhere else. */
        if (
          !history.state?.aurumPostDetail ||
          String(history.state.postId) !== normalizedPostId
        ) {
          return;
        }

        if (!post) {
          throw new Error('This post is no longer available.');
        }

        this.postsCache.set(normalizedPostId, post);

      } catch (error) {

        if (
          history.state?.aurumPostDetail &&
          String(history.state.postId) === normalizedPostId
        ) {
          this.closePostDetail(true);

          AURUM.showToast(
            error.message || 'This post is no longer available.',
            'error'
          );
        }

        return;
      }

    }

    this.openPostDetail(
      normalizedPostId,
      post,
      { pushHistory: false }
    );

  },


  async openPostById(postId) {

    try {

      const result = await AURUM.LedgerAPI.getPost(postId);
      const post = result.post;

      if (!post) {
        throw new Error('This post is no longer available.');
      }

      /* Avoid pushing a redundant Ledger navigation entry
         when the user is already viewing the Ledger. */
      if (App.currentView !== 'ledger') {
        App.navigate('ledger');
      }

      this.postsCache.set(String(post.id), post);

      requestAnimationFrame(() => {
        this.openPostDetail(post.id, post);
      });

    } catch (error) {

      AURUM.showToast(
        error.message || 'This post is no longer available.',
        'error'
      );

    }

  },

    closePostDetail(fromPopstate = false) {

    this.currentDetailPostId = null;

    /* Invalidate any comment request still in progress. */
    this.commentLoadToken++;

    const detailView = document.getElementById(
      'post-detail-view'
    );

    const mainView = document.getElementById('ledger-main');

    if (detailView) {
      detailView.style.display = 'none';
    }

    if (mainView) {
      mainView.style.display = 'block';
    }

    /* When called by popstate, history has already moved.
       Otherwise, return to the previous history entry. */
    if (
      !fromPopstate &&
      history.state?.aurumPostDetail
    ) {
      history.back();
    }

  },

    async loadComments(postId) {

    const listEl = document.getElementById(
      'detail-comments-list'
    );

    if (!listEl) return;

    const normalizedPostId = String(postId);
    const requestToken = ++this.commentLoadToken;

    listEl.innerHTML = `
      <div class="comment-loading-state">
        <div class="skeleton"></div>
        <div class="skeleton"></div>
        <div class="skeleton"></div>
      </div>
    `;

    try {

      const data = await AURUM.CommentsAPI.getForPost(
        normalizedPostId
      );

      /* Ignore responses belonging to an older post or
         an already-closed detail view. */
      if (
        requestToken !== this.commentLoadToken ||
        this.currentDetailPostId !== normalizedPostId
      ) {
        return;
      }

      const comments = data.comments || [];

      this.renderCommentList(comments);

    } catch (error) {

      if (
        requestToken !== this.commentLoadToken ||
        this.currentDetailPostId !== normalizedPostId
      ) {
        return;
      }

      listEl.innerHTML = `
        <div class="comment-error-state">

          <p>
            We couldn't load this discussion.
          </p>

          <button
            class="btn btn-outline btn-sm"
            id="ledger-retry-comments"
          >
            Try Again
          </button>

        </div>
      `;

      document
        .getElementById('ledger-retry-comments')
        ?.addEventListener('click', () => {
          this.loadComments(normalizedPostId);
        });

    }

  },

  renderCommentList(comments) {
    const listEl = document.getElementById('detail-comments-list');
    if (!listEl) return;

    if (!comments.length) {
      listEl.innerHTML = `<p style="font-size:var(--text-sm);color:var(--color-text-muted);
        padding:var(--space-3) 0;">No comments yet. Be the first to say something.</p>`;
      return;
    }

    listEl.innerHTML = comments.map(c => this.commentHTML(c, 0)).join('');
    this.bindCommentEvents();
  },

  /* Recursive — a comment renders itself, then all of its
     replies indented one level further. */
  commentHTML(comment, depth) {
    const initials     = this.escapeHTML(comment.username?.charAt(0).toUpperCase() || '?');
    const indent        = Math.min(depth, 4) * 20;
    const isOwnComment  = window.App?.user?.id === comment.user_id;

    const repliesHTML = (comment.replies || [])
      .map(reply => this.commentHTML(reply, depth + 1))
      .join('');

    return `
      <div class="comment-item" style="margin-left:${indent}px;" data-comment-id="${this.escapeHTML(comment.id)}">
        <div class="comment-row">
          <div class="avatar avatar-sm" style="width:24px;height:24px;font-size:11px;flex-shrink:0;">
            ${AURUM.avatarInnerHTML(comment.avatar_url, initials)}
          </div>
          <div class="comment-body">
            <div class="comment-meta">
              ${comment.profile_username ? `<button class="comment-username btn-comment-profile" data-username="${this.escapeHTML(comment.profile_username)}">${this.escapeHTML(comment.username || 'Anonymous')}</button>` : `<span class="comment-username">${this.escapeHTML(comment.username || 'Member')}</span>`}
              <span class="comment-time">${AURUM.timeAgo(comment.created_at)}</span>
            </div>
            <p class="comment-text">${this.escapeHTML(comment.content)}</p>
            <div class="comment-actions">
              <button class="comment-action-link btn-reply-toggle" data-comment-id="${this.escapeHTML(comment.id)}">
                Reply
              </button>
              ${isOwnComment ? `
                <button class="comment-action-link comment-action-danger btn-comment-delete"
                  data-comment-id="${this.escapeHTML(comment.id)}">
                  Delete
                </button>
              ` : ''}
            </div>
            <div class="reply-input-wrap" id="reply-wrap-${this.escapeHTML(comment.id)}" style="display:none;">
              <textarea class="comment-input reply-input" maxlength="${COMMENT_MAX_LENGTH}"
                data-parent-id="${this.escapeHTML(comment.id)}" placeholder="Write a reply..." rows="1"></textarea>
              <div class="comment-input-footer">
                <span class="comment-char-count" data-max="${COMMENT_MAX_LENGTH}">0/${COMMENT_MAX_LENGTH}</span>
                <button class="btn btn-primary btn-sm btn-reply-submit"
                  data-comment-id="${this.escapeHTML(comment.id)}">Reply</button>
              </div>
            </div>
          </div>
        </div>
        ${repliesHTML}
      </div>
    `;
  },

  bindCommentEvents() {
    document.querySelectorAll('.btn-comment-profile').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => App.openPublicProfile(btn.dataset.username));
    });
    document.querySelectorAll('.btn-reply-toggle').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', () => {
        const commentId = btn.dataset.commentId;
        const wrap = document.getElementById(`reply-wrap-${commentId}`);
        if (wrap) {
          const showing = wrap.style.display !== 'none';
          wrap.style.display = showing ? 'none' : 'block';
          if (!showing) wrap.querySelector('textarea')?.focus();
        }
      });
    });

    document.querySelectorAll('.btn-reply-submit').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', () => {
        this.submitComment(btn.dataset.commentId, btn);
      });
    });

    document.querySelectorAll('.reply-input').forEach(input => {
      if (input.dataset.bound) return;
      input.dataset.bound = '1';

      input.addEventListener('input', () => this.updateCharCount(input));
    });

    document.querySelectorAll('.btn-comment-delete').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', () => {
        this.deleteComment(btn.dataset.commentId);
      });
    });
  },

  updateCharCount(input) {
    const wrap    = input.closest('.reply-input-wrap') || input.closest('.detail-composer');
    const counter = wrap?.querySelector('.comment-char-count');
    if (!counter) return;
    const max = parseInt(counter.dataset.max || COMMENT_MAX_LENGTH, 10);
    const len = input.value.length;
    counter.textContent = `${len}/${max}`;
    counter.style.color = len >= max ? 'var(--color-danger)' : 'var(--color-text-muted)';
  },

  async submitComment(parentId, triggerBtn) {
    const postId = this.currentDetailPostId;
    if (!postId) return;

    const input = parentId
      ? document.querySelector(`#reply-wrap-${parentId} .reply-input`)
      : document.getElementById('detail-comment-input');
    if (!input) return;

    const content = input.value.trim();
    if (!content) {
      AURUM.showToast('Write something before posting.', 'error');
      return;
    }
    if (content.length > COMMENT_MAX_LENGTH) {
      AURUM.showToast(`Comments are limited to ${COMMENT_MAX_LENGTH} characters.`, 'error');
      return;
    }

    const originalText = triggerBtn.textContent;
    triggerBtn.textContent = 'Posting...';
    triggerBtn.disabled    = true;

    try {
      await AURUM.CommentsAPI.create(postId, {
        content,
        parent_comment_id: parentId ?? undefined,
      });
      input.value = '';
      this.updateCharCount(input);

      this.bumpCommentCount(postId, 1);

      if (parentId) {
        const wrap = document.getElementById(`reply-wrap-${parentId}`);
        if (wrap) wrap.style.display = 'none';
      }

      await this.loadComments(postId);

      AURUM.showToast(parentId ? 'Reply posted.' : 'Comment posted.', 'gold');
    } catch (err) {
      AURUM.showToast(err.message || 'Could not post comment.', 'error');
    } finally {
      triggerBtn.textContent = originalText;
      triggerBtn.disabled    = false;
    }
  },

  async deleteComment(commentId) {
    const postId = this.currentDetailPostId;
    if (!postId) return;
    if (!confirm('Delete this comment? This cannot be undone.')) return;

    try {
      await AURUM.CommentsAPI.remove(commentId);
      this.bumpCommentCount(postId, -1);
      await this.loadComments(postId);
      AURUM.showToast('Comment deleted.', 'default');
    } catch (err) {
      AURUM.showToast(err.message || 'Could not delete comment.', 'error');
    }
  },

  /* Keeps the comment count in sync in three places at once:
     the cached post object, the (hidden) feed card, and the
     pinned post card inside the open detail view. */
  bumpCommentCount(postId, delta) {
    const post = this.postsCache.get(String(postId));
    if (post) {
      post.comment_count = Math.max((post.comment_count || 0) + delta, 0);
    }
    document.querySelectorAll(`[data-comment-count="${postId}"]`).forEach(el => {
      const current = parseInt(el.textContent, 10) || 0;
      el.textContent = Math.max(current + delta, 0);
    });
  },

  openFlagReasonPicker(anchorEl, postId) {
    document.querySelectorAll('.flag-reason-popup').forEach(p => p.remove());
    const reasons = [
      { value: 'fake_claim',  label: 'Fake claim' },
      { value: 'no_evidence', label: 'No evidence' },
      { value: 'misleading',  label: 'Misleading' },
      { value: 'spam',        label: 'Spam' },
    ];
    const popup = document.createElement('div');
    popup.className = 'flag-reason-popup';
    popup.innerHTML = `
      <p class="flag-reason-popup-title">Report this post</p>
      ${reasons.map(r => `<button class="flag-reason-option" data-reason="${r.value}">${r.label}</button>`).join('')}
    `;
    document.body.appendChild(popup);
    const rect = anchorEl.getBoundingClientRect();
    popup.style.top  = `${window.scrollY + rect.bottom + 6}px`;
    popup.style.left = `${Math.max(8, window.scrollX + rect.left - 100)}px`;

    popup.querySelectorAll('.flag-reason-option').forEach(optBtn => {
      optBtn.addEventListener('click', async () => {
        popup.remove();
        anchorEl.disabled = true;
        try {
          const result = await AURUM.LedgerAPI.flagPost(postId, { reason: optBtn.dataset.reason });
          AURUM.showToast(
            result.suspended
              ? 'Post flagged. It has enough reports to enter moderation review.'
              : 'Post flagged. Thanks for helping keep AURUM honest.',
            'gold'
          );
        } catch (err) {
          anchorEl.disabled = false;
          AURUM.showToast(err.message || 'Could not flag this post.', 'error');
        }
      });
    });

    setTimeout(() => {
      document.addEventListener('click', function closePopup(ev) {
        if (!popup.contains(ev.target) && ev.target !== anchorEl) {
          popup.remove();
          document.removeEventListener('click', closePopup);
        }
      });
    }, 0);
  },

  escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  },

  /* opts.inDetail = true renders the pinned copy at the top of
     the detail view — visually the same card, but its comment
     icon is inert (you're already viewing the thread). */
 postHTML(post, opts = {}) {
  const escape = value => this.escapeHTML(String(value ?? ''));

  const username = post.username || 'Anonymous';
  const initials = escape(username.charAt(0).toUpperCase() || '?');
  const league = post.league || null;
  const isSocial = post.post_type === 'social';
  const stakeStatus = post.stake_status || 'locked';

  const stakeColor = {
    locked: 'var(--color-gold)',
    returned: 'var(--color-success)',
    appeal_pending: 'var(--color-danger)',
    slashed: 'var(--color-danger)',
  }[stakeStatus] || 'var(--color-text-muted)';

  const stakeStatusLabel = {
    locked: 'Stake locked',
    returned: 'Verified',
    appeal_pending: 'Under appeal',
    slashed: 'Claim ruled fake',
  }[stakeStatus] || stakeStatus;

  const tipsEnabled = stakeStatus !== 'slashed';
  const cheers = Number(post.cheers || 0);
  const commentCount = Number(post.comment_count ?? post.comments ?? 0);

  const canOpenProfile =
    !post.stealth_mode &&
    username !== 'Anonymous' &&
    Boolean(post.username);

  /* Safely resolve the existing single-media field.
     Multiple media and video support are handled in Batch 7.3. */
  const mediaCandidate = post.media_urls || post.media_url || null;
  let mediaUrl = null;

  if (typeof mediaCandidate === 'string' && mediaCandidate.trim()) {
    try {
      const parsed = new URL(
        mediaCandidate.trim(),
        window.location.origin
      );

      if (
        parsed.protocol === 'https:' ||
        parsed.protocol === 'http:'
      ) {
        mediaUrl = parsed.href;
      }
    } catch (_) {
      mediaUrl = null;
    }
  }

  const stakeExponent = Number(post.stake_currency_exponent ?? 2);

  const stakeDisplay = post.legacy_usd_record === 1
    ? `$${Number(post.stake_amount_usd ?? 0).toFixed(2)}`
    : `${escape(post.stake_currency_code || 'USD')} ${
        (
          Number(post.stake_amount_minor || 0) /
          (10 ** stakeExponent)
        ).toFixed(stakeExponent)
      }`;

  const authorHTML = canOpenProfile
    ? `
      <button
        class="post-identity-link btn-post-profile"
        data-username="${escape(username)}"
        aria-label="View ${escape(username)}'s profile"
      >
        ${escape(username)}
      </button>
    `
    : `<span class="post-identity-name">${escape(username)}</span>`;

  const commentButton = opts.inDetail
    ? `
      <div class="post-action-btn post-action-comment">
        <span class="post-action-icon">◯</span>
        <span data-comment-count="${escape(post.id)}">
          ${commentCount}
        </span>
      </div>
    `
    : `
      <button
        class="post-action-btn btn-comment-toggle"
        data-post-id="${escape(post.id)}"
        aria-label="Open discussion"
      >
        <span class="post-action-icon">◯</span>
        <span data-comment-count="${escape(post.id)}">
          ${commentCount}
        </span>
        <span class="post-action-label">Discuss</span>
      </button>
    `;

  const titleHTML = post.title
    ? `<h3 class="post-card-title">${escape(post.title)}</h3>`
    : '';

  const categoryHTML = post.achievement_category
    ? `
      <span class="post-category-tag">
        ${escape(post.achievement_category)}
      </span>
    `
    : '';

  const mediaHTML = mediaUrl
    ? `
      <div class="post-media-frame">
        <img
          src="${escape(mediaUrl)}"
          class="post-media"
          alt="${post.title ? escape(post.title) : 'Post attachment'}"
          loading="lazy"
          decoding="async"
        />
      </div>
    `
    : '';

  return `
    <article
      class="post-card card fade-in ${isSocial ? 'post-card-social' : 'post-card-proof'}"
      data-post-id="${escape(post.id)}"
    >

      <!-- AUTHOR IDENTITY -->
      <header class="post-header">

        <div class="post-avatar-wrap ${league === 'sovereign' ? 'post-avatar-premium' : ''}">
          ${
            canOpenProfile
              ? `
                <button
                  class="btn-post-profile post-avatar-button"
                  data-username="${escape(username)}"
                  aria-label="View profile"
                >
                  ${AURUM.avatarInnerHTML(post.avatar_url, initials)}
                </button>
              `
              : AURUM.avatarInnerHTML(post.avatar_url, initials)
          }
        </div>

        <div class="post-meta">

          <div class="post-author-line">
            ${authorHTML}

            ${
              post.verified
                ? '<span class="post-verified-mark" title="Verified">✦</span>'
                : ''
            }
          </div>

          <div class="post-sub">

            ${
              league
                ? `
                  <span class="badge ${AURUM.getLeagueBadge(league)}">
                    ${escape(league)}
                  </span>
                `
                : ''
            }

            <span class="post-time">
              ${AURUM.timeAgo(post.created_at || new Date())}
            </span>

          </div>

        </div>

        <div class="post-type-indicator ${isSocial ? 'social' : 'proof'}">

          ${
            isSocial
              ? `
                <span class="post-type-dot"></span>
                <span>Social</span>
              `
              : `
                <span>✦</span>
                <span>Proof</span>
              `
          }

        </div>

      </header>

      <!-- POST CONTENT -->
      <div class="post-card-body">

        ${titleHTML}

        ${categoryHTML}

        <div class="post-content">
          ${escape(post.content || '')}
        </div>

      </div>

      <!-- MEDIA -->
      ${mediaHTML}

      <!-- PROOF INFORMATION -->
      ${
        !isSocial
          ? `
            <div class="post-proof-information">

              <div class="post-proof-amount">
                <span class="post-proof-label">Proof stake</span>

                <strong>${stakeDisplay}</strong>
              </div>

              <div
                class="post-proof-status"
                style="color:${stakeColor};"
              >
                <span class="post-proof-status-dot"></span>
                ${escape(stakeStatusLabel)}
              </div>

            </div>
          `
          : ''
      }

      <!-- ENGAGEMENT -->
      <footer class="post-actions">

        <button
          class="btn-cheer post-action-btn ${post.user_cheered ? 'cheered' : ''}"
          data-post-id="${escape(post.id)}"
          ${post.user_cheered ? 'disabled' : ''}
          aria-label="Celebrate this post"
        >

          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="${post.user_cheered ? 'var(--color-gold)' : 'none'}"
            stroke="var(--color-gold)"
            stroke-width="1.8"
          >
            <polygon points="
              12 2 15.09 8.26 22 9.27
              17 14.14 18.18 21.02
              12 17.77 5.82 21.02
              7 14.14 2 9.27 8.91 8.26 12 2
            "/>
          </svg>

          <span class="cheer-count post-action-value">
            ${cheers}
          </span>

          <span class="post-action-label">Celebrate</span>

        </button>

        ${commentButton}

        <button
          class="btn-tip post-action-btn"
          data-post-id="${escape(post.id)}"
          data-receiver-id="${escape(post.user_id || '')}"
          data-currency="${escape(post.tip_currency_code || 'USD')}"
          ${tipsEnabled ? '' : 'disabled'}
          title="${
            tipsEnabled
              ? 'Send a tip'
              : 'Tipping disabled for this post'
          }"
        >

          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/>
          </svg>

          <span class="post-action-label">Tip</span>

        </button>

        ${
          window.App?.user?.id &&
          post.user_id === window.App.user.id
            ? `
              <button
                class="btn-delete-post post-action-btn"
                data-post-id="${escape(post.id)}"
                title="Delete post"
              >
                <span class="post-action-label">Delete</span>
              </button>
            `
            : ''
        }

        ${
          window.App?.user?.id &&
          post.user_id !== window.App.user.id
            ? `
              <button
                class="btn-flag-post post-action-btn"
                data-post-id="${escape(post.id)}"
                title="Report post"
              >
                <span class="post-action-label">Report</span>
              </button>
            `
            : ''
        }

      </footer>

      <div class="post-card-bottom-line"></div>

    </article>
  `;
},

  skeletons(count) {
    return Array(count).fill(`
      <div class="post-card card">
        <div class="post-header">
          <div class="skeleton" style="width:32px;height:32px;border-radius:50%;flex-shrink:0;"></div>
          <div style="flex:1;display:flex;flex-direction:column;gap:6px;">
            <div class="skeleton" style="height:14px;width:120px;"></div>
            <div class="skeleton" style="height:10px;width:80px;"></div>
          </div>
          <div class="skeleton" style="width:48px;height:40px;border-radius:8px;"></div>
        </div>
        <div class="skeleton" style="height:14px;width:100%;margin-top:12px;"></div>
        <div class="skeleton" style="height:14px;width:80%;margin-top:6px;"></div>
        <div class="skeleton" style="height:14px;width:60%;margin-top:6px;"></div>
        <div style="display:flex;gap:16px;margin-top:12px;padding-top:12px;
          border-top:1px solid var(--color-border);">
          <div class="skeleton" style="height:20px;width:60px;border-radius:4px;"></div>
          <div class="skeleton" style="height:20px;width:40px;border-radius:4px;"></div>
        </div>
      </div>
    `).join('');
  },

  applyStyles() {
    if (document.getElementById('ledger-styles')) return;
    const style = document.createElement('style');
    style.id = 'ledger-styles';
    style.textContent = `
      .ledger-wrap {
        display: flex;
        flex-direction: column;
        height: 100%;
      }

      #ledger-main {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        padding: var(--space-4);
      }

      .composer {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .composer-top {
        display: flex;
        gap: var(--space-3);
        align-items: flex-start;
      }

      .composer-input-wrap { flex: 1; }

      .composer-input {
        width: 100%;
        background: transparent;
        border: none;
        color: var(--color-text);
        font-size: var(--text-base);
        resize: none;
        outline: none;
        line-height: 1.6;
        min-height: 40px;
        font-family: var(--font-body);
      }

      .composer-input::placeholder { color: var(--color-text-dim); }

      .composer-bottom {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: var(--space-3);
        border-top: 1px solid var(--color-border);
      }

      .stake-selector {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .stake-label {
        font-size: var(--text-xs);
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .stake-select {
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        color: var(--color-gold);
        font-family: var(--font-mono);
        font-size: var(--text-sm);
        padding: var(--space-1) var(--space-2);
        cursor: pointer;
      }

      .feed {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .post-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .post-header {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3);
      }

      .post-meta {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }

      .post-username {
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        color: var(--color-text);
        display: flex;
        align-items: center;
        gap: var(--space-1);
      }

      .post-sub {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .post-time {
        font-size: 10px;
        color: var(--color-text-muted);
        letter-spacing: 0.04em;
      }

      .post-stake {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--space-2) var(--space-3);
        border: 1px solid;
        border-radius: var(--radius-md);
        flex-shrink: 0;
      }

      .post-stake-amount {
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        line-height: 1;
      }

      .post-stake-label {
        font-size: 9px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .post-content {
        font-size: var(--text-base);
        color: var(--color-text);
        line-height: 1.6;
      }

      .post-media {
        width: 100%;
        border-radius: var(--radius-md);
        border: 1px solid var(--color-border);
        max-height: 240px;
        object-fit: cover;
      }

      .post-actions {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        padding-top: var(--space-2);
        border-top: 1px solid var(--color-border);
      }

      .post-action-btn {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        color: var(--color-text-muted);
        font-size: var(--text-xs);
        transition: color var(--transition-base);
        background: none;
        border: none;
        cursor: pointer;
        padding: 0;
      }

      .post-action-btn:hover { color: var(--color-gold); }
      .post-action-btn:disabled { opacity: 0.4; cursor: not-allowed; }
      .post-action-btn:disabled:hover { color: var(--color-text-muted); }

      .post-action-value { font-size: var(--text-xs); }

      .btn-cheer.cheered { color: var(--color-gold); }
      .btn-cheer:not(:disabled):hover { color: var(--color-gold); }

      /* ---- Full-screen post detail view ---- */
      #post-detail-view {
        display: none;
        flex-direction: column;
        height: auto;
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: var(--bottom-nav-h);
        background: var(--color-bg);
        z-index: 5;
      }

      .detail-header {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-4);
        border-bottom: 1px solid var(--color-border);
        flex-shrink: 0;
      }

      .detail-back-btn {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        background: none;
        border: none;
        color: var(--color-text-muted);
        font-size: var(--text-sm);
        cursor: pointer;
        padding: 0;
        transition: color var(--transition-base);
      }

      .detail-back-btn:hover { color: var(--color-text); }

      .detail-header-title {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--weight-light);
        letter-spacing: 0.08em;
        color: var(--color-text);
      }

      .detail-scroll {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4);
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }

      .detail-comments-divider {
        font-size: var(--text-xs);
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        padding-top: var(--space-2);
        border-top: 1px solid var(--color-border);
      }

      .detail-comments-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }

      .detail-composer {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-4);
        border-top: 1px solid var(--color-border);
        background: var(--color-surface);
        flex-shrink: 0;
      }

      /* ---- Comments (shared between detail view + replies) ---- */
      .comment-item {
        display: flex;
        flex-direction: column;
      }

      .comment-row {
        display: flex;
        gap: var(--space-2);
        align-items: flex-start;
      }

      .comment-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .comment-meta {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .comment-username {
        font-size: var(--text-xs);
        font-weight: var(--weight-medium);
        color: var(--color-text);
      }

      .comment-time {
        font-size: 10px;
        color: var(--color-text-muted);
      }

      .comment-text {
        font-size: var(--text-sm);
        color: var(--color-text);
        line-height: 1.5;
        word-break: break-word;
      }

      .comment-actions {
        display: flex;
        gap: var(--space-3);
        margin-top: 2px;
      }

      .comment-action-link {
        font-size: 10px;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        background: none;
        border: none;
        cursor: pointer;
        padding: 0;
        transition: color var(--transition-base);
      }

      .comment-action-link:hover { color: var(--color-gold); }
      .comment-action-danger:hover { color: var(--color-danger); }

      .reply-input-wrap {
        margin-top: var(--space-2);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .comment-input {
        width: 100%;
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        color: var(--color-text);
        font-size: var(--text-sm);
        padding: var(--space-2) var(--space-3);
        resize: none;
        outline: none;
        font-family: var(--font-body);
        line-height: 1.5;
      }

      .comment-input:focus { border-color: var(--color-gold-dim); }
      .comment-input::placeholder { color: var(--color-text-dim); }

      .comment-input-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .comment-char-count {
        font-size: 10px;
        color: var(--color-text-muted);
        font-family: var(--font-mono);
      }

      .btn-flag-post:hover { color: var(--color-danger); }
      .btn-flag-post:disabled { opacity: 0.4; cursor: not-allowed; }

      .flag-reason-popup {
        position: absolute;
        z-index: 1000;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        padding: var(--space-2);
        box-shadow: 0 8px 24px rgba(0,0,0,0.4);
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 160px;
      }
      .flag-reason-popup-title {
        font-size: 10px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        padding: var(--space-1) var(--space-2);
      }
      .flag-reason-option {
        background: none;
        border: none;
        text-align: left;
        color: var(--color-text);
        font-size: var(--text-sm);
        padding: var(--space-2);
        border-radius: 4px;
        cursor: pointer;
        transition: background var(--transition-fast);
      }
      .flag-reason-option:hover {
        background: var(--color-surface-2);
        color: var(--color-danger);
      }
    `;
    document.head.appendChild(style);
  },
};

/* ---- Mock posts fallback ---- */
function getMockPosts() {
  return [
    {
      id: '1',
      username: 'ShadowKing',
      league: 'sovereign',
      verified: true,
      content: 'Just closed a $84K SaaS contract. Three months of cold outreach paid off.',
      stake_amount: 100,
      stake_status: 'returned',
      tips_received: 1240,
      cheers: 47,
      comment_count: 18,
      created_at: new Date(Date.now() - 3600000).toISOString(),
    },
    {
      id: '2',
      username: 'NovaBuild',
      league: 'gold',
      verified: true,
      content: 'Hit $10K MRR on my B2B tool. 8 months from zero. No investors. No co-founder.',
      stake_amount: 50,
      stake_status: 'returned',
      tips_received: 870,
      cheers: 31,
      comment_count: 31,
      created_at: new Date(Date.now() - 7200000).toISOString(),
    },
    {
      id: '3',
      username: 'IronFounder',
      league: 'gold',
      verified: false,
      content: 'First enterprise client signed. $2K/month recurring.',
      stake_amount: 25,
      stake_status: 'locked',
      tips_received: 340,
      cheers: 12,
      comment_count: 9,
      created_at: new Date(Date.now() - 14400000).toISOString(),
    },
    {
      id: '4',
      username: 'ZeroToOne',
      league: 'silver',
      verified: false,
      content: 'Crossed $1K saved for the first time. Small win. But it\'s on the board.',
      stake_amount: 5,
      stake_status: 'locked',
      tips_received: 95,
      cheers: 8,
      comment_count: 22,
      created_at: new Date(Date.now() - 86400000).toISOString(),
    },
  ];
}
