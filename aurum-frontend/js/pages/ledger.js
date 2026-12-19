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
	  // General Ledger activity pagination is independent of post pagination.
  activityCursor: null,
  activityQueue: [],
  activityHasMore: true,
  activitySeen: new Set(),
  postHasMore: true,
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
      this.loadTipCurrencies();
      this.initialized = true;

		      // Restore a social post opened from an external share link.
      const sharedPostId = new URLSearchParams(
        window.location.search
      ).get('post');

      if (sharedPostId) {
        setTimeout(() => {
          this.openPostById(sharedPostId);
        }, 300);
	  }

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

          <!-- LEDGER COMPOSER ENTRY -->
<section class="ledger-composer">

  <button
    type="button"
    class="ledger-composer-entry"
    id="ledger-open-composer"
    aria-label="Create a new post"
  >
    <span class="ledger-composer-entry-icon">＋</span>

    <span class="ledger-composer-entry-copy">
      <strong>Create a post</strong>
      <small>Share an update.</small>
    </span>

    <span class="ledger-composer-entry-action">
      Get started <span aria-hidden="true">→</span>
    </span>
  </button>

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
        /* Ledger Composer — resilient delegated click handling. */
    if (!this.composerClickHandler) {
      this.composerClickHandler = (event) => {
        if (!(event.target instanceof Element)) return;

        const button = event.target.closest(
          '#ledger-create-post, #ledger-open-composer'
        );

        if (!button || !this.container?.contains(button)) return;

        event.preventDefault();
        event.stopPropagation();

        const composer = window.LedgerComposer;

        if (!composer) {
          console.error('[AURUM Ledger] Composer script unavailable.');

          AURUM.showToast(
            'The post composer is temporarily unavailable.',
            'error'
          );

          return;
        }

        composer.open();
      };

      document.addEventListener(
        'click',
        this.composerClickHandler,
        true
      );
	}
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

  const feed = document.getElementById('ledger-feed');
  const loadMoreWrap = document.getElementById('load-more-wrap');

  if (!feed) {
    this.loading = false;
    return;
  }

  if (!append) {
    this.offset = 0;
    this.hasMore = true;

    this.postHasMore = true;
this.pendingPostQueue = [];
this.activityCursor = null;
this.activityQueue = [];
this.activityHasMore = true;
this.activitySeen = new Set();

    feed.innerHTML = this.skeletons(3);
  } else {
    feed.insertAdjacentHTML(
      'beforeend',
      `<div id="append-skeleton">${this.skeletons(2)}</div>`
    );
  }

  try {
    const includeActivities = this.feedMode === 'all';

    const postQueue = [];

    let postRequestFailed = false;
    let activityRequestFailed = false;

    let attempts = 0;

    // Fill a page while retaining unrendered records in their queues.
    while (
  (
    (postQueue.length < this.pageSize && this.postHasMore) ||
    (
      includeActivities &&
      this.activityQueue.length < this.pageSize &&
      this.activityHasMore
    )
  ) &&
  attempts < 8
) {
      attempts += 1;

		      if (this.pendingPostQueue?.length) {
        postQueue.push(...this.pendingPostQueue);
        this.pendingPostQueue = [];
			  }

      const requests = [];

      const shouldFetchPosts =
  postQueue.length < this.pageSize &&
  this.postHasMore;
		
      const shouldFetchActivities =
  includeActivities &&
  this.activityQueue.length < this.pageSize &&
  this.activityHasMore;

      if (shouldFetchPosts) {
        requests.push(
          AURUM.LedgerAPI.getFeed(this.offset, this.feedMode)
            .then(data => {
              const posts = Array.isArray(data.posts)
                ? data.posts
                : [];

              postQueue.push(...posts);

              this.offset += posts.length;
              this.postHasMore = posts.length >= this.pageSize;
            })
            .catch(error => {
              postRequestFailed = true;
              console.error('[AURUM Ledger] Post stream failed:', error);
            })
        );
      }

      if (shouldFetchActivities) {
        requests.push(
          AURUM.LedgerAPI.getActivities(
            this.activityCursor,
            this.pageSize
          )
            .then(data => {
              const activities = Array.isArray(data.activities)
                ? data.activities
                : [];

              activities.forEach(activity => {
                const id = String(activity.id);

                if (this.activitySeen.has(id)) return;

                this.activitySeen.add(id);
                this.activityQueue.push(activity);
              });

              const pagination = data.pagination || {};

              this.activityHasMore =
                pagination.has_more === true;

              this.activityCursor =
                pagination.next_cursor || null;
            })
            .catch(error => {
              activityRequestFailed = true;
              console.error(
                '[AURUM Ledger] Activity stream failed:',
                error
              );
            })
        );
      }

      if (!requests.length) break;

      await Promise.all(requests);

      // Do not silently advance past a failed stream.
      if (postRequestFailed || activityRequestFailed) break;

      if (
        !postQueue.length &&
        !this.activityQueue.length &&
        !this.postHasMore &&
        !this.activityHasMore
      ) {
        break;
      }
    }

    document.getElementById('append-skeleton')?.remove();

    if (!append) {
      feed.innerHTML = '';
    }

    // Merge the two independent queues by timestamp.
    const merged = [];

    while (merged.length < this.pageSize) {
      const post = postQueue[0] || null;
      const activity = this.activityQueue[0] || null;

      if (!post && !activity) break;

      if (!post) {
        merged.push({
          type: 'activity',
          record: this.activityQueue.shift(),
        });

        continue;
      }

      if (!activity) {
        merged.push({
          type: 'post',
          record: postQueue.shift(),
        });

        continue;
      }

      const postTime = Date.parse(post.created_at || '') || 0;
      const activityTime = Date.parse(activity.occurred_at || '') || 0;

      if (activityTime >= postTime) {
        merged.push({
          type: 'activity',
          record: this.activityQueue.shift(),
        });
      } else {
        merged.push({
          type: 'post',
          record: postQueue.shift(),
        });
      }
    }

    // Keep posts that did not fit on this page.
    // They are restored to the front of the next page's queue.
    if (!this.pendingPostQueue) {
      this.pendingPostQueue = [];
    }

    this.pendingPostQueue.unshift(...postQueue);

    // Render chronological records.
    merged.forEach(item => {
      if (item.type === 'activity') {
        feed.insertAdjacentHTML(
          'beforeend',
          this.activityHTML(item.record)
        );

        return;
      }

      const post = item.record;

      this.postsCache.set(String(post.id), post);

      feed.insertAdjacentHTML(
        'beforeend',
        this.postHTML(post)
      );
    });

    // If the post queue has leftovers, preserve them.
    // The next request consumes these before requesting another page.
    this.hasMore =
      this.pendingPostQueue.length > 0 ||
      postQueue.length > 0 ||
      this.activityQueue.length > 0 ||
      this.postHasMore ||
      (includeActivities && this.activityHasMore);

    if (!merged.length && !append && !postRequestFailed && !activityRequestFailed) {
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
          window.LedgerComposer?.open();
        });
    }

    if (postRequestFailed || activityRequestFailed) {
      feed.insertAdjacentHTML(
        'beforeend',
        `
          <div class="ledger-error-state">
            <p>Some Ledger activity could not be loaded.</p>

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

    // Hydrate authenticated post media only.
    window.LedgerMediaStudio?.hydrate(feed);

    if (loadMoreWrap) {
      loadMoreWrap.style.display = this.hasMore
        ? 'block'
        : 'none';
    }

  } catch (err) {
    document.getElementById('append-skeleton')?.remove();

    console.error('[AURUM Ledger] Feed loading failed:', err);

    if (!append) {
      feed.innerHTML = `
        <div class="ledger-error-state">
          <div class="ledger-empty-icon">!</div>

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

      document
        .getElementById('ledger-retry-feed')
        ?.addEventListener('click', () => {
          this.loadPosts(false);
        });
    }

  } finally {
    this.loading = false;
    this.bindPostEvents();
    this.bindActivityEvents();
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
        String(currency.currency_code || '').trim().toUpperCase(),
        Number(currency.minor_unit_exponent),
      ])
    );

    const options = currencies.map(currency => `
      <option value="${this.escapeHTML(currency.currency_code)}">
        ${this.escapeHTML(currency.currency_code)}
      </option>
    `).join('');

    const placeholder = '<option value="">Select currency</option>';

        const preferred = window.App?.walletPreferredCurrency;

    const defaultCurrency = currencies.some(
      c => c.currency_code === preferred
    )
      ? preferred
      : currencies[0]?.currency_code || '';

    if (socialSelect) {
      socialSelect.innerHTML = placeholder + options;
      socialSelect.value = defaultCurrency;
    }

    if (proofSelect) {
      proofSelect.innerHTML = placeholder + options;
      proofSelect.value = defaultCurrency;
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
    const currencyCode = String(btn.dataset.currency || '')
      .trim()
      .toUpperCase();

    if (!receiverId) {
      AURUM.showToast('Could not identify post author for tip.', 'error');
      return;
    }

    if (!currencyCode) {
      AURUM.showToast('This post has no valid tip currency configured.', 'error');
      return;
    }

    let exponent = this.tipCurrencyMap?.get(currencyCode);

    if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) {
      await this.loadTipCurrencies();
      exponent = this.tipCurrencyMap?.get(currencyCode);
    }

    if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) {
      AURUM.showToast(
        'Tip currency information is unavailable. Please try again later.',
        'error'
      );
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
        /* ---- Celebrate ---- */
    document.querySelectorAll('.btn-cheer').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', async () => {
        const postId = btn.dataset.postId;
        const countEl = btn.querySelector('.cheer-count');
        const icon = btn.querySelector('svg');
        const previousCount = parseInt(countEl?.textContent || '0', 10);
        const previousFill = icon?.getAttribute('fill');

        if (btn.disabled) return;

        btn.disabled = true;
        btn.classList.add('cheered');
        btn.setAttribute('aria-pressed', 'true');

        if (countEl) countEl.textContent = previousCount + 1;
        if (icon) icon.setAttribute('fill', 'var(--color-gold)');

        try {
          await AURUM.LedgerAPI.cheer(postId);
          AURUM.showToast('Celebration sent!', 'gold');
        } catch (error) {
          btn.classList.remove('cheered');
          btn.disabled = false;
          btn.setAttribute('aria-pressed', 'false');

          if (countEl) countEl.textContent = previousCount;
          if (icon) icon.setAttribute('fill', previousFill || 'none');

          AURUM.showToast(error.message || 'Could not celebrate this post.', 'error');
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

	      /* ---- Share ordinary Ledger social post ---- */
    document.querySelectorAll('.btn-share-post').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', async () => {
        const postId = btn.dataset.postId;

        if (!postId) return;

        const shareUrl =
          `https://aurum-api.futurestack001.workers.dev/share/posts/${encodeURIComponent(postId)}`;

        const shareData = {
          title: 'AURUM',
          text: 'View this post on AURUM.',
          url: shareUrl,
        };

        try {
          if (navigator.share) {
            await navigator.share(shareData);
          } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
            AURUM.showToast('Post link copied!', 'gold');
          } else {
            window.prompt('Copy this post link:', shareUrl);
          }
        } catch (error) {
          if (error.name === 'AbortError') return;

          try {
            await navigator.clipboard.writeText(shareUrl);
            AURUM.showToast('Post link copied!', 'gold');
          } catch {
            window.prompt('Copy this post link:', shareUrl);
          }
        }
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

   bindActivityEvents() {
    // Public activity profile links
    document
      .querySelectorAll('[data-activity-profile]')
      .forEach(button => {
        if (button.dataset.bound) return;

        button.dataset.bound = '1';

        button.addEventListener('click', () => {
          const username = button.dataset.activityProfile;

          if (username) {
            App.openPublicProfile(username);
          }
        });
      });

    // Public activity sharing
    document
      .querySelectorAll('[data-activity-share]')
      .forEach(button => {
        if (button.dataset.bound) return;

        button.dataset.bound = '1';

        button.addEventListener('click', async () => {
          const activityId = button.dataset.activityShare;

          if (!activityId) return;

          const shareUrl =
            `${location.origin}/share/ledger/${encodeURIComponent(activityId)}`;

          const title = button.dataset.shareTitle || 'AURUM activity';

          try {
            if (navigator.share) {
              await navigator.share({
                title: `${title} | AURUM`,
                text: 'Discover this activity on AURUM.',
                url: shareUrl
              });
            } else if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(shareUrl);

              AURUM.showToast(
                'Share link copied.',
                'gold'
              );
            } else {
              throw new Error('Sharing is unavailable on this device.');
            }
          } catch (error) {
            if (error.name === 'AbortError') return;

            AURUM.showToast(
              error.message || 'Could not share this activity.',
              'error'
            );
          }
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

		    // The pinned post has its own media elements.
    window.LedgerMediaStudio?.hydrate(pinnedWrap);
		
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

  async openActivityById(activityId) {
    if (!activityId) return;

    try {
      const result = await AURUM.LedgerAPI.getActivity(activityId);
      const activity = result.activity;

      if (!activity) {
        throw new Error('This activity is no longer available.');
      }

      if (App.currentView !== 'ledger') {
        App.navigate('ledger');
      }

      const feed = document.getElementById('ledger-feed');

      if (!feed) {
        throw new Error('The Ledger could not be opened.');
      }

      const existing = [...feed.querySelectorAll('[data-activity-id]')]
        .find(element =>
          element.dataset.activityId === String(activity.id)
        );

      if (existing) {
        existing.scrollIntoView({
          behavior: 'smooth',
          block: 'center'
        });

        existing.classList.add('ledger-activity-highlight');

        setTimeout(() => {
          existing.classList.remove('ledger-activity-highlight');
        }, 2200);

        return;
      }

      feed.insertAdjacentHTML(
        'afterbegin',
        this.activityHTML(activity)
      );

      this.bindActivityEvents();

      const card = feed.querySelector(
        `[data-activity-id="${CSS.escape(String(activity.id))}"]`
      );

      card?.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });

      card?.classList.add('ledger-activity-highlight');

      setTimeout(() => {
        card?.classList.remove('ledger-activity-highlight');
      }, 2200);

    } catch (error) {
      AURUM.showToast(
        error.message || 'This activity is unavailable.',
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
    const initials = this.escapeHTML(
      comment.username?.charAt(0).toUpperCase() || '?'
    );

    const indent = Math.min(depth, 4) * 18;
    const isOwnComment = window.App?.user?.id === comment.user_id;

    const repliesHTML = (comment.replies || [])
      .map(reply => this.commentHTML(reply, depth + 1))
      .join('');

    return `
      <article
        class="comment-item ${depth ? 'comment-reply' : 'comment-root'}"
        style="--comment-depth:${depth};margin-left:${indent}px;"
        data-comment-id="${this.escapeHTML(comment.id)}"
      >
        <div class="comment-row">

          <button
            type="button"
            class="comment-avatar btn-comment-profile"
            data-username="${this.escapeHTML(comment.profile_username || '')}"
            aria-label="View ${this.escapeHTML(comment.username || 'member')}'s profile"
            ${comment.profile_username ? '' : 'disabled'}
          >
            ${AURUM.avatarInnerHTML(comment.profile_photo_url, initials)}
          </button>

          <div class="comment-body">

            <div class="comment-meta">
              ${
                comment.profile_username
                  ? `<button class="comment-username btn-comment-profile"
                       data-username="${this.escapeHTML(comment.profile_username)}">
                       ${this.escapeHTML(comment.username || 'Anonymous')}
                     </button>`
                  : `<span class="comment-username">${this.escapeHTML(comment.username || 'Member')}</span>`
              }

              <span class="comment-time">${AURUM.timeAgo(comment.created_at)}</span>
            </div>

            <p class="comment-text">${this.escapeHTML(comment.content)}</p>

            <div class="comment-actions">
              <button
                type="button"
                class="comment-action-link btn-reply-toggle"
                data-comment-id="${this.escapeHTML(comment.id)}"
              >Reply</button>

              ${
                isOwnComment
                  ? `<button
                      type="button"
                      class="comment-action-link comment-action-danger btn-comment-delete"
                      data-comment-id="${this.escapeHTML(comment.id)}"
                    >Delete</button>`
                  : ''
              }
            </div>

            <div
              class="reply-input-wrap"
              id="reply-wrap-${this.escapeHTML(comment.id)}"
              style="display:none;"
            >
              <textarea
                class="comment-input reply-input"
                maxlength="${COMMENT_MAX_LENGTH}"
                placeholder="Write a reply..."
                rows="2"
              ></textarea>

              <div class="comment-input-footer">
                <span class="comment-char-count" data-max="${COMMENT_MAX_LENGTH}">
                  0/${COMMENT_MAX_LENGTH}
                </span>

                <button
                  class="btn btn-primary btn-sm btn-reply-submit"
                  data-comment-id="${this.escapeHTML(comment.id)}"
                >Reply</button>
              </div>
            </div>

          </div>
        </div>

        ${repliesHTML}
      </article>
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

	  activityHTML(activity) {
    const escape = value => this.escapeHTML(String(value ?? ''));

    const types = {
      challenge: {
        icon: '🏆',
        label: 'ARENA ACHIEVEMENT',
        tone: 'challenge',
      },
      duel: {
        icon: '⚔',
        label: 'DUEL VICTORY',
        tone: 'duel',
      },
      work: {
        icon: '✦',
        label: 'WORK MILESTONE',
        tone: 'work',
      },
      crew: {
        icon: '◆',
        label: 'CREW UPDATE',
        tone: 'crew',
      },
      achievement: {
        icon: '🏅',
        label: 'ACHIEVEMENT',
        tone: 'achievement',
      },
      arena: {
        icon: '✧',
        label: 'ARENA UPDATE',
        tone: 'challenge',
      },
      professional_update: {
        icon: '◈',
        label: 'PROFESSIONAL UPDATE',
        tone: 'work',
      },
    };

    const config = types[activity.activity_type] || {
      icon: '✦',
      label: 'AURUM ACTIVITY',
      tone: 'achievement',
    };

    const name =
      activity.actor_display_name ||
      activity.actor_username ||
      'AURUM Member';

    const initials = escape(name.charAt(0).toUpperCase());

    const timestamp = activity.occurred_at
      ? AURUM.timeAgo(activity.occurred_at)
      : 'Recently';

    const profileButton = activity.actor_username
      ? `
        <button
          class="ledger-activity-author"
          data-activity-profile="${escape(activity.actor_username)}"
        >
          ${escape(name)}
        </button>
      `
      : `<span class="ledger-activity-author">${escape(name)}</span>`;

    return `
      <article
  class="ledger-activity-card ${config.tone}"
  data-activity-id="${escape(activity.id)}"
>

        <div class="ledger-activity-topline">
          <span class="ledger-activity-label">
            <span class="ledger-activity-symbol">${config.icon}</span>
            ${config.label}
          </span>

          <span class="ledger-activity-time">
            ${escape(timestamp)}
          </span>
        </div>

        <div class="ledger-activity-main">

          <div class="ledger-activity-avatar">
            ${
              AURUM.avatarInnerHTML(
  activity.actor_profile_photo_url,
  initials
)
            }
          </div>

          <div class="ledger-activity-content">

            <div class="ledger-activity-author-line">
              ${profileButton}

              ${
                activity.actor_verified
  ? `<span
       class="ledger-activity-verified"
       title="${activity.actor_account_type === 'organization'
         ? 'Verified AURUM organization'
         : 'Verified AURUM member'}"
     >✓</span>`
  : ''
              }
            </div>

            <h3 class="ledger-activity-title">
              ${escape(activity.title)}
            </h3>

            ${
              activity.summary
                ? `
                  <p class="ledger-activity-summary">
                    ${escape(activity.summary)}
                  </p>
                `
                : ''
            }

          </div>

        </div>

        <div class="ledger-activity-footer">
  <span>✦ AURUM GENERAL LEDGER</span>

  <div class="ledger-activity-footer-actions">
    <span class="ledger-activity-status">
      ${activity.visibility === 'public' ? 'PUBLIC ACTIVITY' : 'MEMBERS ACTIVITY'}
    </span>

    ${
      activity.visibility === 'public'
        ? `
          <button
            type="button"
            class="ledger-activity-share"
            data-activity-share="${escape(activity.id)}"
            data-share-title="${escape(activity.title)}"
            aria-label="Share this AURUM activity"
          >
            ↗ Share
          </button>
        `
        : ''
    }
  </div>
</div>

      </article>
    `;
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
	 // App is declared as a global lexical binding in app.html,
// not as window.App.
const currentUserId =
  typeof App !== 'undefined'
    ? App.user?.id
    : null;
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

    const tipCurrencyCode = String(post.tip_currency_code || '')
    .trim()
    .toUpperCase();

  const tipsEnabled =
    stakeStatus !== 'slashed' &&
    /^[A-Z]{3}$/.test(tipCurrencyCode);
  const cheers = Number(post.cheers || 0);
  const commentCount = Number(post.comment_count ?? post.comments ?? 0);

  const canOpenProfile =
    !post.stealth_mode &&
    username !== 'Anonymous' &&
    Boolean(post.username);

    /* Published media:
     Supports multiple images, videos and legacy external URLs.
     Protected API media is hydrated separately using Clerk auth. */

  const mediaItems = window.LedgerMediaStudio
    ? LedgerMediaStudio.parsePostMedia(post)
    : [];

  const mediaHTML = mediaItems.length
    ? `
      <div
        class="post-media-gallery post-media-count-${mediaItems.length}"
        data-media-gallery
      >

        ${mediaItems.map((item, index) => {

          if (item.protected) {
            return `
              <div
                class="post-media-slot post-media-loading"
                data-protected-media
                data-media-url="${escape(item.url)}"
                data-media-alt="${escape(post.title || 'Post attachment')}"
                aria-label="Loading attachment"
              >
                <div class="post-media-loader">
                  <span></span>
                  <small>Loading media</small>
                </div>
              </div>
            `;
          }

          const extension = item.url
            .split('?')[0]
            .split('.')
            .pop()
            .toLowerCase();

          const isVideo = [
            'mp4',
            'webm'
          ].includes(extension);

          if (isVideo) {
            return `
              <div class="post-media-slot">
                <video
                  class="post-media post-video"
                  src="${escape(item.url)}"
                  controls
                  playsinline
                  preload="metadata"
                ></video>
              </div>
            `;
          }

          return `
            <div class="post-media-slot">
              <img
                class="post-media post-image"
                src="${escape(item.url)}"
                alt="${escape(post.title || 'Post attachment')}"
                loading="lazy"
                decoding="async"
              />
            </div>
          `;

        }).join('')}

      </div>
    `
    : '';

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

	   const shareButton = isSocial
    ? `
      <button
        type="button"
        class="post-action-btn btn-share-post"
        data-post-id="${escape(post.id)}"
        aria-label="Share this post"
        title="Share this post"
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="18" cy="5" r="3"></circle>
          <circle cx="6" cy="12" r="3"></circle>
          <circle cx="18" cy="19" r="3"></circle>
          <path d="M8.7 10.7l6.6-3.9M8.7 13.3l6.6 3.9"></path>
        </svg>
        <span class="post-action-label">Share</span>
      </button>
    `
    : '';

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
                  ${AURUM.avatarInnerHTML(post.profile_photo_url, initials)}
                </button>
              `
              : AURUM.avatarInnerHTML(post.profile_photo_url, initials)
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
          aria-pressed="${post.user_cheered ? 'true' : 'false'}"
          title="${post.user_cheered ? 'You celebrated this post' : 'Celebrate this post'}"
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
		        ${shareButton}

        <button
          class="btn-tip post-action-btn"
          data-post-id="${escape(post.id)}"
          data-receiver-id="${escape(post.user_id || '')}"
          data-currency="${escape(tipCurrencyCode)}"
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
  currentUserId &&
  post.user_id === currentUserId
    ? `
      <button
        type="button"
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
  currentUserId &&
  post.user_id !== currentUserId
    ? `
      <button
        type="button"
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
/*
* Stage 7.2:
* Ledger styling now lives in css/ledger.css.
*
* Remove the old dynamically injected stylesheet so it
* cannot override the premium Ledger design.
*/
document.getElementById('ledger-styles')?.remove();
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
