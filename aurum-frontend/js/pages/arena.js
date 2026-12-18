/* ============================================
   AURUM — The Arena — Final Fix Chat (continued)
   FIX (this pass) — Duel creation:
   The create-duel modal was sending { opponent_username,
   stake_amount, type, duration_hours } to POST /api/duels, but
   the backend (services/duel.js createDuel) requires
   { target_username, title, duel_tip_amount } — it has no concept
   of "type" or "duration" for duels at all (those fields were
   silently ignored even if sent), and "title" was never collected
   or sent, which is why creation failed with "target_username is
   required" / title-related 400s.
   Fixed: added a required Title field, removed the Type and
   Duration selectors (they did nothing on the backend), and
   renamed the submit payload to match the real contract.
============================================ */

window.ArenaPage = {
  container:   null,
  initialized: false,
  activeTab:   'discover',
  activeQuickDuelId: null,

  TRIVIA_QUESTIONS: [
    { q: 'What is the capital of France?', options: ['Berlin', 'Madrid', 'Paris', 'Rome'], correct: 2 },
    { q: 'How many continents are there?', options: ['5', '6', '7', '8'], correct: 2 },
    { q: '2 + 2 × 2 = ?', options: ['6', '8', '4', '2'], correct: 0 },
    { q: 'Largest planet in our solar system?', options: ['Earth', 'Jupiter', 'Saturn', 'Mars'], correct: 1 },
    { q: 'HTML stands for?', options: ['Hyper Trainer Marking Language', 'Hyper Text Markup Language', 'Hyper Text Marketing Language', 'Hyperlink Text Markup Language'], correct: 1 },
  ],

  async init(containerId) {
  this.container = document.getElementById(containerId);
  if (!this.container) return;

  if (this.initialized) return;

  this.render();

  try {
    await this.populateCurrencySelectors();

    this.loadChallenges('active');
    this.loadDuels();

    this.initialized = true;
  } catch (error) {
    console.error('Arena currency loading failed:', error);

    AURUM.showToast(
      'Unable to load Arena currencies. Please try again.',
      'error'
    );
  }
},

async populateCurrencySelectors(forcePreferred = false) {
  const currencyNames = {
    NGN: 'Nigerian Naira',
    USD: 'US Dollar',
    GHS: 'Ghanaian Cedi',
    KES: 'Kenyan Shilling',
    ZAR: 'South African Rand',
  };

  const response =
    await AURUM.ArenaAPI.getSupportedCurrencies();

  const challengeCurrencies =
    response.challenge_currencies || [];

  const duelCurrencies =
    response.duel_currencies || [];

  const preferred =
    window.App?.walletPreferredCurrency || 'NGN';

  const populate = (id, currencies) => {
    const select = document.getElementById(id);
    if (!select) return;

    const previous = select.value;

    const available = currencies.filter(item =>
      Object.prototype.hasOwnProperty.call(
        currencyNames,
        item.currency_code
      )
    );

    select.innerHTML = available.map(item => `
      <option value="${item.currency_code}">
        ${item.currency_code} — ${
          currencyNames[item.currency_code]
        }
      </option>
    `).join('');

    const codes = available.map(item => item.currency_code);

    if (!forcePreferred && codes.includes(previous)) {
      select.value = previous;
    } else if (codes.includes(preferred)) {
      select.value = preferred;
    } else if (codes.length) {
      select.value = codes[0];
    }

    select.disabled = codes.length === 0;
  };

  populate('ch-currency', challengeCurrencies);
  populate('duel-currency', duelCurrencies);

  this.arenaCurrencies = {
    challenge: challengeCurrencies,
    duel: duelCurrencies,
  };

  if (
    challengeCurrencies.length === 0 ||
    duelCurrencies.length === 0
  ) {
    AURUM.showToast(
      'Some Arena currency options are currently unavailable.',
      'error'
    );
  }
},

  const preferred = window.App?.walletPreferredCurrency || 'NGN';

  ['ch-currency', 'duel-currency'].forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;

        const previous = select.value;

    const available = supported.filter(code =>
      Object.prototype.hasOwnProperty.call(currencyNames, code)
    );

    select.innerHTML = available.map(code => `
      <option value="${code}">
        ${code} — ${currencyNames[code]}
      </option>
    `).join('');

    if (!forcePreferred && available.includes(previous)) {
      select.value = previous;
    } else if (available.includes(preferred)) {
      select.value = preferred;
    } else if (available.length) {
      select.value = available[0];
    }

    select.disabled = available.length === 0;
    if (available.includes(previous)) {
      select.value = previous;
    } else if (available.includes(preferred)) {
      select.value = preferred;
    } else if (available.length) {
      select.value = available[0];
    }

    select.disabled = available.length === 0;
  });

  if (!supported.length) {
    AURUM.showToast(
      'Unable to load supported currencies. Please reload.',
      'error'
    );
  }
},

  render() {
    this.container.innerHTML = `
      <div class="arena-wrap">

        <!-- Header -->
<div class="arena-header">
  <div>
    <p class="section-eyebrow">DROP CIRCLES</p>
    <h2 class="arena-title">The Arena</h2>
    <p class="arena-header-description">
      Discover competitions. Challenge abilities. Prove excellence.
    </p>
  </div>

  <button
    class="btn btn-primary btn-sm"
    id="btn-create-challenge"
    type="button"
  >
    + Create
  </button>
</div>

<!-- Unified Competition Creation Selector -->
<div
  class="modal-overlay arena-create-choice"
  id="arena-create-choice"
  style="display:none;"
>
  <div
    class="modal arena-create-choice-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="arena-create-choice-title"
  >
    <div class="modal-handle"></div>

    <div class="arena-create-choice-heading">
      <div>
        <p class="arena-create-choice-eyebrow">AURUM ARENA</p>
        <h3 id="arena-create-choice-title">
          What would you like to create?
        </h3>
        <p>
          Choose your competition format to continue.
        </p>
      </div>

      <button
        type="button"
        class="arena-create-choice-close"
        id="btn-close-create-choice"
        aria-label="Close"
      >
        ×
      </button>
    </div>

    <div class="arena-create-choice-grid">

      <button
        type="button"
        class="arena-create-choice-card"
        id="btn-create-challenge-studio"
      >
        <span class="arena-create-choice-icon">🏆</span>

        <span class="arena-create-choice-copy">
          <strong>Create a Challenge</strong>
          <span>
            Build an open competition with objectives,
            rules, participants and a prize structure.
          </span>
        </span>

        <span class="arena-create-choice-arrow">→</span>
      </button>

      <button
        type="button"
        class="arena-create-choice-card"
        id="btn-create-duel"
      >
        <span class="arena-create-choice-icon">⚔️</span>

        <span class="arena-create-choice-copy">
          <strong>Create a Duel</strong>
          <span>
            Challenge a specific opponent to a
            head-to-head competition.
          </span>
        </span>

        <span class="arena-create-choice-arrow">→</span>
      </button>

    </div>
  </div>
</div>

        <!-- Stats bar -->
        <div class="arena-stats">
          <div class="arena-stat">
            <span class="arena-stat-value mono" id="arena-total-pool">—</span>
            <span class="arena-stat-label">Total Pooled</span>
          </div>
          <div class="arena-stat-divider"></div>
          <div class="arena-stat">
            <span class="arena-stat-value mono" id="arena-active">—</span>
            <span class="arena-stat-label">Active</span>
          </div>
          <div class="arena-stat-divider"></div>
          <div class="arena-stat">
            <span class="arena-stat-value mono" id="arena-ending">—</span>
            <span class="arena-stat-label">Ending Soon</span>
          </div>
                </div>

        <!-- Arena Main Navigation -->
        <nav
          class="arena-view-nav"
          aria-label="Arena sections"
        >
          <button
            type="button"
            class="arena-view-tab active"
            data-arena-view="discover"
            aria-pressed="true"
          >
            Discover
          </button>

          <button
            type="button"
            class="arena-view-tab"
            data-arena-view="live-now"
            aria-pressed="false"
          >
            <span class="arena-live-nav-dot"></span>
            Live Now
          </button>

		  <button
  type="button"
  class="arena-view-tab"
  data-arena-view="my-activities"
  aria-pressed="false"
>
  My Activities
</button>

        </nav>

        <!-- Arena Discovery -->
<section
  class="arena-discovery"
  id="panel-challenges"
>

  <div class="arena-discovery-heading">
    <div>
      <p class="arena-discovery-eyebrow">EXPLORE THE ARENA</p>
      <h3>Discover Competitions</h3>
      <p>
        Find challenges, face opponents and discover competitions
        happening across AURUM.
      </p>
    </div>
  </div>

  <!-- Competition type selector -->
  <div class="arena-discovery-switch" role="group"
       aria-label="Competition type">

    <button type="button"
            class="arena-discovery-filter active"
            data-discovery-type="all"
            aria-pressed="true">
      All
    </button>

    <button type="button"
            class="arena-discovery-filter"
            data-discovery-type="challenges"
            aria-pressed="false">
      <span>🏆</span> Challenges
    </button>

    <button type="button"
            class="arena-discovery-filter"
            data-discovery-type="duels"
            aria-pressed="false">
      <span>⚔️</span> Duels
    </button>

  </div>

  <!-- Unified discovery layout -->
  <div class="arena-discovery-grid">

    <!-- Challenges -->
    <section class="arena-discovery-column"
             id="arena-discovery-challenges"
             aria-labelledby="arena-discovery-challenges-title">

      <div class="arena-discovery-column-heading">
        <div>
          <span class="arena-discovery-column-icon">🏆</span>
          <div>
            <h4 id="arena-discovery-challenges-title">
              Challenges
            </h4>
            <p>Open competitions and skill contests</p>
          </div>
        </div>
      </div>

      <div class="arena-challenge-controls">

        <div class="arena-tabs">
          <button class="arena-tab active"
                  data-status="active"
                  type="button">Active</button>

          <button class="arena-tab"
                  data-status="upcoming"
                  type="button">Upcoming</button>

          <button class="arena-tab"
                  data-status="completed"
                  type="button">Completed</button>
        </div>

        <input
          id="arena-skill-filter"
          class="form-input"
          type="search"
          maxlength="80"
          placeholder="Search by skill..."
        />

        <select id="arena-challenge-type" class="form-input">
          <option value="">All objectives</option>
          <option value="revenue">Revenue</option>
          <option value="deals_closed">Deals Closed</option>
          <option value="growth">Growth</option>
          <option value="savings">Savings</option>
          <option value="custom">Custom</option>
          <option value="charity_brawl">Charity Brawl</option>
        </select>

        <select id="arena-category-filter" class="form-input">
          <option value="">All categories</option>
          <option value="technology_programming">Technology & Programming</option>
          <option value="business_entrepreneurship">Business & Entrepreneurship</option>
          <option value="design_creativity">Design & Creativity</option>
          <option value="gaming">Gaming</option>
          <option value="education_knowledge">Education & Knowledge</option>
          <option value="sports_fitness">Sports & Fitness</option>
          <option value="social_impact">Social Impact</option>
          <option value="other">Other</option>
        </select>

        <select id="arena-format-filter" class="form-input">
          <option value="">All formats</option>
          <option value="practical_task">Practical Task</option>
          <option value="project_submission">Project Submission</option>
          <option value="live_demonstration">Live Demonstration</option>
          <option value="timed_challenge">Timed Challenge</option>
          <option value="head_to_head">Head-to-Head</option>
          <option value="team_challenge">Team Challenge</option>
        </select>

      </div>

      <div class="challenge-list"
           id="challenge-list"></div>

    </section>

    <!-- Duels -->
    <section class="arena-discovery-column arena-discovery-duels"
             id="arena-discovery-duels"
             aria-labelledby="arena-duels-heading">

      <div class="arena-discovery-column-heading">
        <div>
          <span class="arena-discovery-column-icon">⚔️</span>
          <div>
            <h4 id="arena-duels-heading">Duels</h4>
            <p>Head-to-head competitions</p>
          </div>
        </div>

        <span class="arena-discovery-duel-badge">
          DUEL ARENA
        </span>
      </div>

      <div class="challenge-list"
           id="duel-list"></div>

    </section>

  </div>

</section>
		      <!-- AURUM ARENA — LIVE NOW -->
      <section
        id="panel-live-now"
        class="arena-live-now-panel"
        style="display:none;"
      >

        <div class="arena-live-now-heading">
          <div>
            <p class="arena-discovery-eyebrow">
              BROADCAST DISCOVERY
            </p>

            <h3>Live Now</h3>

            <p>
              Watch competitions and duels happening
              across AURUM right now.
            </p>
          </div>

          <button
            type="button"
            class="btn btn-outline btn-sm"
            id="btn-refresh-live-now"
          >
            ↻ Refresh
          </button>
        </div>

        <div
          id="arena-live-now-list"
          class="arena-live-now-list"
          aria-live="polite"
        ></div>

      </section>

	  <!-- MY ARENA ACTIVITIES -->

<section
  id="panel-my-activities"
  class="arena-my-activities"
  style="display:none;"
>

  <div class="arena-my-activities-heading">

    <div>
      <p class="arena-discovery-eyebrow">
        YOUR COMPETITION JOURNEY
      </p>

      <h3>My Activities</h3>

      <p>
        Follow your challenges, manage your competitions
        and keep track of your duels.
      </p>
    </div>

    <button
      type="button"
      class="btn btn-outline btn-sm"
      id="btn-refresh-my-activities"
    >
      ↻ Refresh
    </button>

  </div>

  <div
    class="arena-activity-stats"
    id="arena-activity-stats"
  ></div>

  <div
    class="arena-activity-filters"
    role="group"
    aria-label="Filter activities"
  >

    <button
      type="button"
      class="arena-activity-filter active"
      data-activity-filter="all"
      aria-pressed="true"
    >
      All
    </button>

    <button
      type="button"
      class="arena-activity-filter"
      data-activity-filter="challenges"
      aria-pressed="false"
    >
      Challenges
    </button>

    <button
      type="button"
      class="arena-activity-filter"
      data-activity-filter="duels"
      aria-pressed="false"
    >
      Duels
    </button>

  </div>

  <div
    id="arena-my-activities-list"
    class="arena-my-activities-list"
    aria-live="polite"
  ></div>

</section>

      <!-- Create Crew Battle Modal -->
      <div class="modal-overlay" id="create-crew-battle-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Challenge a Crew</h3>
          <div style="display:flex;flex-direction:column;gap:var(--space-4);">
            <div class="input-group">
              <label class="input-label">Battle Title</label>
              <input class="input" id="crew-battle-title" placeholder="e.g. Most Revenue This Week" />
            </div>
            <div class="input-group">
              <label class="input-label">Target Crew Name</label>
              <input class="input" id="crew-battle-target" placeholder="Exact crew name" />
            </div>
            <div class="input-group">
              <label class="input-label">Entry Contribution</label>
              <select class="input" id="crew-battle-entry">
                <option value="10">$10</option>
                <option value="25">$25</option>
                <option value="50">$50</option>
                <option value="100">$100</option>
                <option value="250">$250</option>
              </select>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:var(--space-1);">
                Deducted from your personal wallet as your crew's entry into the prize pool.
              </p>
            </div>
            <div class="input-group">
              <label class="input-label">Battle Duration</label>
              <select class="input" id="crew-battle-duration">
                <option value="24">24 Hours</option>
                <option value="48">48 Hours</option>
                <option value="168">7 Days</option>
              </select>
            </div>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);line-height:1.5;">
              The target crew's captain must accept and match your stake before this battle goes live. Non-participant members vote on a winner once the window ends.
            </p>
            <div style="display:flex;gap:var(--space-3);">
              <button class="btn btn-ghost btn-full" id="btn-cancel-crew-battle">Cancel</button>
              <button class="btn btn-primary btn-full" id="btn-submit-crew-battle">Launch Battle</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Create Challenge Modal -->
      <div class="modal-overlay" id="create-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">New Challenge</h3>
          <div style="display:flex;flex-direction:column;gap:var(--space-4);">
            <div class="input-group">
              <label class="input-label">Challenge Title</label>
              <input class="input" id="ch-title" placeholder="e.g. Most Revenue This Month" />
            </div>
            <div class="input-group">
              <label class="input-label">Challenge Type</label>
              <select class="input" id="ch-type">
                <option value="revenue">Most Revenue</option>
                <option value="deals_closed">Most Deals Closed</option>
                <option value="growth">Best Growth %</option>
                <option value="savings">Most Saved</option>
                <option value="charity_brawl">Charity Brawl</option>
				<option value="custom">Custom Competition</option>
              </select>
            </div>
			<div class="input-group">
  <label class="input-label">Arena Category</label>
  <select class="input" id="ch-arena-category">
    <option value="technology_programming">
      Technology & Programming
    </option>
    <option value="business_entrepreneurship">
      Business & Entrepreneurship
    </option>
    <option value="design_creativity">
      Design & Creativity
    </option>
    <option value="gaming">Gaming</option>
    <option value="education_knowledge">
      Education & Knowledge
    </option>
    <option value="sports_fitness">
      Sports & Fitness
    </option>
    <option value="social_impact">
      Social Impact
    </option>
    <option value="other">Other</option>
  </select>
</div>

<div class="input-group">
  <label class="input-label">Primary Skill</label>
  <input
    class="input"
    id="ch-primary-skill"
    maxlength="80"
    placeholder="e.g. Frontend Development, Graphic Design, Sales"
  />
  <small style="color:var(--color-text-muted);">
    What ability will participants demonstrate?
  </small>
</div>

<div class="input-group">
  <label class="input-label">Skill Tags</label>
  <input
    class="input"
    id="ch-skill-tags"
    maxlength="400"
    placeholder="e.g. React, UI Design, JavaScript"
  />
  <small style="color:var(--color-text-muted);">
    Separate tags with commas. Add up to 8.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Competition Format</label>
  <select class="input" id="ch-competition-format">
    <option value="practical_task">Practical Task</option>
    <option value="project_submission">Project Submission</option>
    <option value="live_demonstration">Live Demonstration</option>
    <option value="timed_challenge">Timed Challenge</option>
    <option value="head_to_head">Head-to-Head</option>
    <option value="team_challenge">Team Challenge</option>
  </select>
  <small style="color:var(--color-text-muted);">
    How participants are expected to demonstrate their ability.
  </small>
</div>
            <div class="input-group">
              <label class="input-label">Description</label>
              <textarea class="input" id="ch-description"
                placeholder="Describe what participants need to prove..."
                rows="3"
                style="resize:none;font-family:var(--font-body);"></textarea>
            </div>
			<div class="input-group">
  <label class="input-label">Competition Rules</label>
  <textarea class="input" id="ch-rules"
    placeholder="Explain the rules, requirements, judging expectations and what counts as valid evidence..."
    rows="4"
    maxlength="10000"
    style="resize:vertical;font-family:var(--font-body);"></textarea>
</div>

<div class="input-group">
  <label class="input-label">Verification Method</label>
  <select class="input" id="ch-verification">
    <option value="proof_upload">Evidence / Proof Required</option>
    <option value="admin_verified">AURUM Admin Verification</option>
    <option value="honor_system">Honor System</option>
  </select>
</div>

<div class="input-group">
  <label class="input-label">Start Date (optional)</label>
  <input class="input" id="ch-starts-at" type="datetime-local" />
  <small style="color:var(--color-text-muted);">
    Leave blank to start immediately after approval.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Maximum Participants (optional)</label>
  <input class="input" id="ch-max-entries"
    type="number" min="1" max="100000"
    placeholder="Leave blank for unlimited participants" />
</div>
            <div class="input-group">
  <label class="input-label">Prize currency</label>
  <select class="input" id="ch-currency">
    <option value="NGN" selected>NGN — Nigerian Naira</option>
    <option value="USD">USD — US Dollar</option>
    <option value="GHS">GHS — Ghanaian Cedi</option>
    <option value="KES">KES — Kenyan Shilling</option>
    <option value="ZAR">ZAR — South African Rand</option>
  </select>
  <small style="color:var(--color-text-muted);">
    All entry payments, sponsorship and prize settlement use this currency.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Minimum guaranteed prize pool</label>
  <input
    class="input"
    id="ch-prize-target"
    type="number"
    min="0"
    step="0.01"
    value="0"
    placeholder="0.00"
  />
  <small style="color:var(--color-text-muted);">
    Set a target to invite monetary sponsors. Paid Challenges must set a target.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Sponsorship funding deadline</label>
  <input
    class="input"
    id="ch-funding-deadline"
    type="datetime-local"
  />
  <small style="color:var(--color-text-muted);">
    Required when a prize target is set. Participation remains closed until the target is secured.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Creator reward (% of post-fee pool)</label>
  <input
    class="input"
    id="ch-creator-reward"
    type="number"
    min="0"
    max="99.99"
    step="0.01"
    value="0"
  />
  <small style="color:var(--color-text-muted);">
    Your declared share is calculated after AURUM's 10% platform fee.
  </small>
</div>

<div class="input-group">
  <label class="input-label">Judge reward (% of post-fee pool)</label>
  <input
    class="input"
    id="ch-judge-reward"
    type="number"
    min="0"
    max="99.99"
    step="0.01"
    value="0"
  />
  <small style="color:var(--color-text-muted);">
    This pool is shared equally among eligible registered judges who lock their scores.
    External judges can receive recognition but not cash rewards.
  </small>
</div>

<div style="
  padding:var(--space-3);
  border:1px solid var(--color-border-gold);
  border-radius:var(--radius-md);
  background:var(--color-surface-2);
  font-size:var(--text-xs);
  color:var(--color-text-muted);
  line-height:1.7;
">
  <strong style="color:var(--color-gold);">Reward disclosure</strong><br>
  AURUM receives 10% of the gross prize pool. Creator and judge rewards
  are percentages of the remaining 90%. The participant prize pool receives
  the remainder and is distributed according to the declared placement shares.
  These terms are locked after funding or launch.
</div>

<div class="input-group">
  <label class="input-label">Entry fee</label>
  <input
    class="input"
    id="ch-fee"
    type="number"
    min="0"
    step="0.01"
    value="0"
    placeholder="0.00"
  />
  <small style="color:var(--color-text-muted);">
    Enter zero for free participation.
  </small>
</div>
            <div class="input-group">
              <label class="input-label">Duration</label>
              <select class="input" id="ch-duration">
                <option value="24">24 Hours</option>
                <option value="48">48 Hours</option>
                <option value="168">7 Days</option>
                <option value="720">30 Days</option>
              </select>
            </div>
            <div style="display:flex;gap:var(--space-3);">
              <button class="btn btn-ghost btn-full" id="btn-cancel-challenge">Cancel</button>
              <button class="btn btn-primary btn-full" id="btn-submit-challenge">Launch</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Challenge Detail Modal -->
      <div class="modal-overlay" id="challenge-detail-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <div id="challenge-detail-content"></div>
        </div>
      </div>

<!-- AURUM DUEL STUDIO -->
<div
  class="modal-overlay aurum-duel-studio-overlay"
  id="create-duel-modal"
  style="display:none;"
>
  <div
    class="aurum-duel-studio"
    role="dialog"
    aria-modal="true"
    aria-labelledby="duel-studio-title"
  >

    <div class="duel-studio-topbar">
      <button
        type="button"
        class="duel-studio-exit"
        id="duel-studio-close"
      >
        <span>←</span> Exit Studio
      </button>

      <div class="duel-studio-brand">
        <span class="duel-studio-brand-mark">A</span>
        <span>AURUM <small>DUEL STUDIO</small></span>
      </div>

      <span class="duel-studio-secure">
        PRIVATE INVITATION
      </span>
    </div>

    <div class="duel-studio-layout">

      <main class="duel-studio-main">

        <header class="duel-studio-heading">
          <div class="duel-studio-eyebrow">
            THE ARENA / CREATE A DUEL
          </div>

          <h2 id="duel-studio-title">
            Make your <em>challenge.</em>
          </h2>

          <p>
            Every great contest begins with a worthy opponent.
            Define the competition, commit your stakes and send
            the invitation.
          </p>
        </header>

        <div
          class="duel-studio-progress"
          aria-label="Duel creation progress"
        >
          <div class="duel-studio-progress-track">
            <span id="duel-studio-progress-fill"></span>
          </div>

          <div class="duel-studio-progress-steps">
            <div class="duel-studio-progress-item active"
                 data-duel-progress="0">
              <span>01</span>
              <small>Opponent</small>
            </div>

            <div class="duel-studio-progress-item"
                 data-duel-progress="1">
              <span>02</span>
              <small>Duel Brief</small>
            </div>

            <div class="duel-studio-progress-item"
                 data-duel-progress="2">
              <span>03</span>
              <small>Stakes</small>
            </div>

            <div class="duel-studio-progress-item"
                 data-duel-progress="3">
              <span>04</span>
              <small>Review</small>
            </div>
          </div>
        </div>

        <!-- STEP 1: OPPONENT -->
        <section class="duel-studio-step active"
                 data-duel-step="0">

          <div class="duel-studio-step-heading">
            <span class="duel-studio-step-kicker">
              FIRST THINGS FIRST
            </span>

            <h3>Who are you challenging?</h3>

            <p>
              Select the AURUM member you want to compete against.
              Your invitation will be sent directly to them.
            </p>
          </div>

          <div class="duel-studio-field">
            <label for="duel-opponent">
              Opponent username
            </label>

            <div class="duel-studio-input-shell">
              <span>@</span>

              <input
                id="duel-opponent"
                type="text"
                maxlength="40"
                autocomplete="off"
                placeholder="Enter their AURUM username"
              />
            </div>

            <small>
              Enter the username without spaces.
            </small>
          </div>

          <div class="duel-studio-info-card">
            <span class="duel-studio-info-icon">⚔</span>

            <div>
              <strong>A contest between two competitors</strong>

              <p>
                The person you invite must accept the Duel
                before it becomes active.
              </p>
            </div>
          </div>

        </section>

        <!-- STEP 2: DUEL BRIEF -->
        <section class="duel-studio-step"
                 data-duel-step="1">

          <div class="duel-studio-step-heading">
            <span class="duel-studio-step-kicker">
              DEFINE THE CONTEST
            </span>

            <h3>What are you competing for?</h3>

            <p>
              Give your Duel an identity. Make the objective
              clear enough for both competitors to understand
              what is being contested.
            </p>
          </div>

          <div class="duel-studio-field">
            <label for="duel-title">
              Duel title
            </label>

            <input
              id="duel-title"
              type="text"
              maxlength="120"
              placeholder="e.g. Who can close the most deals?"
            />

            <small>
              Give your competition a memorable title.
            </small>
          </div>

          <div class="duel-studio-field">
            <label for="duel-description">
              Competition brief
            </label>

            <textarea
              id="duel-description"
              maxlength="2000"
              rows="6"
              placeholder="Explain what both competitors are expected to achieve, how performance will be demonstrated and what counts as winning..."
            ></textarea>

            <div class="duel-studio-character-count">
              <span>Make the rules clear and fair.</span>
              <span id="duel-description-count">0 / 2000</span>
            </div>
          </div>

          <div class="duel-studio-format-card">
            <div class="duel-studio-format-icon">◆</div>

            <div>
              <span>COMPETITION FORMAT</span>
              <strong>Proof Duel</strong>

              <p>
                Competitors provide evidence of their performance.
                The existing AURUM judging and resolution process
                determines the outcome.
              </p>
            </div>

            <span class="duel-studio-format-status">
              ACTIVE
            </span>
          </div>

          <div class="duel-studio-live-note">
            <span>●</span>

            <p>
              <strong>Want to compete live?</strong>
              Once the Duel is accepted and active, either
              competitor can initiate an AURUM Live session.
              The other competitor can join the live stage,
              while the community watches through Live Now.
            </p>
          </div>

        </section>

        <!-- STEP 3: STAKES -->
        <section class="duel-studio-step"
                 data-duel-step="2">

          <div class="duel-studio-step-heading">
            <span class="duel-studio-step-kicker">
              COMMIT TO THE CONTEST
            </span>

            <h3>Set your stakes.</h3>

            <p>
              Choose the currency and amount you are committing
              to this Duel.
            </p>
          </div>

          <div class="duel-studio-stake-card">

            <div class="duel-studio-stake-heading">
              <span>YOUR COMMITMENT</span>
              <span>01 / 02 COMPETITORS</span>
            </div>

            <div class="duel-studio-field">
              <label for="duel-currency">
                Settlement currency
              </label>

              <select id="duel-currency">
                <option value="USD" selected>
                  USD — US Dollar
                </option>

                <option value="NGN">
                  NGN — Nigerian Naira
                </option>

                <option value="GHS">
                  GHS — Ghanaian Cedi
                </option>

                <option value="KES">
                  KES — Kenyan Shilling
                </option>

                <option value="ZAR">
                  ZAR — South African Rand
                </option>
              </select>
            </div>

            <div class="duel-studio-field">
              <label for="duel-stake">
                Your stake amount
              </label>

              <input
                id="duel-stake"
                type="number"
                min="5"
                step="0.01"
                value="10"
                required
              />

              <small id="duel-stake-minimum">
                Minimum stake: 5 USD
              </small>
            </div>

            <div class="duel-studio-stake-summary">
              <span>Your commitment</span>
              <strong id="duel-studio-stake-preview">
                10.00 USD
              </strong>
            </div>

          </div>

          <div class="duel-studio-financial-notice">
            <span>ⓘ</span>

            <p>
              Your stake is funded through your AURUM wallet.
              Your opponent must accept the invitation and fund
              their corresponding stake before the Duel becomes
              active. The existing Duel settlement process applies.
            </p>
          </div>

        </section>

        <!-- STEP 4: FINAL REVIEW -->
        <section class="duel-studio-step"
                 data-duel-step="3">

          <div class="duel-studio-step-heading">
            <span class="duel-studio-step-kicker">
              BEFORE YOU SEND IT
            </span>

            <h3>Review your challenge.</h3>

            <p>
              Make sure everything is correct before sending
              your invitation.
            </p>
          </div>

          <div class="duel-studio-review-card">

            <div class="duel-studio-review-banner">
              <span>⚔</span>

              <div>
                <small>AURUM ARENA</small>
                <strong>DUEL INVITATION</strong>
              </div>
            </div>

            <div class="duel-studio-review-title"
                 id="duel-review-title">
              Your Duel title
            </div>

            <div class="duel-studio-review-description"
                 id="duel-review-description">
              Your competition brief will appear here.
            </div>

            <div class="duel-studio-review-divider"></div>

            <div class="duel-studio-review-row">
              <span>Opponent</span>
              <strong id="duel-review-opponent">
                Not selected
              </strong>
            </div>

            <div class="duel-studio-review-row">
              <span>Competition</span>
              <strong>Proof Duel</strong>
            </div>

            <div class="duel-studio-review-row">
              <span>Your stake</span>
              <strong id="duel-review-stake">
                10.00 USD
              </strong>
            </div>

            <div class="duel-studio-review-row">
              <span>Invitation status</span>
              <strong class="duel-studio-review-pending">
                Awaiting acceptance
              </strong>
            </div>

          </div>

          <div class="duel-studio-final-notice">
            By sending this invitation, you are committing
            to the displayed stake. Check the details carefully
            before proceeding.
          </div>

        </section>

        <div
          class="duel-studio-error"
          id="duel-studio-error"
          role="alert"
          style="display:none;"
        ></div>

        <footer class="duel-studio-footer">

          <div class="duel-studio-footer-left">
            <button
              type="button"
              class="duel-studio-save"
              id="duel-studio-save"
            >
              Save draft
            </button>

            <span id="duel-studio-save-status">
              Your progress is saved on this device.
            </span>
          </div>

          <div class="duel-studio-footer-actions">

            <button
              type="button"
              class="btn btn-ghost"
              id="duel-studio-back"
              style="display:none;"
            >
              Back
            </button>

            <button
              type="button"
              class="btn btn-primary"
              id="duel-studio-continue"
            >
              Continue →
            </button>

            <button
              type="button"
              class="btn btn-primary"
              id="btn-submit-duel"
              style="display:none;"
            >
              Send Duel Invitation
            </button>

          </div>

        </footer>

      </main>

      <aside class="duel-studio-side">

        <div class="duel-studio-side-glow"></div>

        <div class="duel-studio-side-content">

          <span class="duel-studio-side-kicker">
            THE SPIRIT OF COMPETITION
          </span>

          <div class="duel-studio-emblem">
            <span>⚔</span>
          </div>

          <h3>
            Greatness<br />
            meets <em>greatness.</em>
          </h3>

          <p>
            A Duel is more than a contest.
            It is a commitment to demonstrate your ability,
            challenge another competitor and earn recognition
            through performance.
          </p>

          <div class="duel-studio-side-rule"></div>

          <div class="duel-studio-side-feature">
            <span>01</span>
            <div>
              <strong>Direct competition</strong>
              <small>Challenge a specific AURUM member.</small>
            </div>
          </div>

          <div class="duel-studio-side-feature">
            <span>02</span>
            <div>
              <strong>Transparent commitment</strong>
              <small>Both competitors fund their stakes.</small>
            </div>
          </div>

          <div class="duel-studio-side-feature">
            <span>03</span>
            <div>
              <strong>Live competition supported</strong>
              <small>Take an active Duel onto AURUM Live.</small>
            </div>
          </div>

        </div>

      </aside>

    </div>

  </div>
</div>

      <!-- Duel Win Badge Modal -->
      <div class="modal-overlay" id="duel-win-badge-modal" style="display:none;">
        <div class="modal" style="text-align:center;">
          <div class="modal-handle"></div>
          <div id="win-badge-area"></div>
        </div>
      </div>

      <!-- Quick Duel Play Modal -->
      <div class="modal-overlay" id="quick-duel-play-modal" style="display:none;">
        <div class="modal" style="text-align:center;">
          <div class="modal-handle"></div>
          <h3 class="modal-title" id="qd-play-title">Quick Duel</h3>
          <div id="qd-play-area"></div>
        </div>
      </div>

      <!-- Create Crew Modal -->

      <!-- Create Crew Modal -->
      <div class="modal-overlay" id="create-crew-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Create Crew</h3>
          <div style="display:flex;flex-direction:column;gap:var(--space-4);">
            <div class="input-group">
              <label class="input-label">Crew Name</label>
              <input class="input" id="crew-name" placeholder="e.g. The Builders" />
            </div>
            <div class="input-group">
              <label class="input-label">Description</label>
              <textarea class="input" id="crew-desc"
                placeholder="What your crew is about..." rows="3"
                style="resize:none;font-family:var(--font-body);"></textarea>
            </div>
            <div style="display:flex;gap:var(--space-3);">
              <button class="btn btn-ghost btn-full" id="btn-cancel-crew">Cancel</button>
              <button class="btn btn-primary btn-full" id="btn-submit-crew">Create Crew</button>
            </div>
          </div>
        </div>
      </div>

      <!-- My Crew Invites Modal -->
      <div class="modal-overlay" id="my-crew-invites-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Your Crew Invites</h3>
          <div id="my-crew-invites-list"></div>
        </div>
      </div>

      
<!-- Crew Chat Modal -->
<div class="modal-overlay" id="crew-chat-modal" style="display:none;">
  <div class="modal crew-chat-modal">
    <div class="crew-chat-header">
      <div class="crew-chat-heading">
        <div class="crew-chat-heading-icon">✦</div>
        <div class="crew-chat-heading-copy">
          <h3 class="modal-title" id="crew-chat-title">Crew Chat</h3>
          <div class="crew-chat-live-line">
            <span class="crew-chat-live-dot"></span>
            <span id="crew-chat-presence">Connecting to your crew...</span>
          </div>
        </div>
      </div>

      <button
        class="btn btn-ghost btn-sm"
        id="btn-open-crew-profile-from-chat"
      >
        Crew Profile ›
      </button>
    </div>

    <div id="crew-chat-online-members" class="crew-chat-online-members"></div>

    <div id="crew-chat-pinned-bar"></div>

    <div
      id="crew-chat-messages"
      class="crew-chat-messages"
    ></div>

    <div id="crew-chat-typing" class="crew-chat-typing" aria-live="polite"></div>

    <div id="crew-chat-reply-bar-container"></div>
    <div id="crew-mention-autocomplete"></div>

    <div class="crew-chat-composer">
      <input
        class="input"
        id="crew-chat-input"
        placeholder="Write something to your crew..."
        autocomplete="off"
        maxlength="5000"
      />
      <button
        class="btn btn-primary btn-sm"
        id="btn-send-crew-message"
      >
        Send
      </button>
    </div>

    <div class="crew-chat-composer-hint">
      Enter to send · Mention a teammate with @
    </div>
  </div>
</div>


      <!-- Request Spend Modal (Crew Wallet) -->
      <div class="modal-overlay" id="request-spend-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Request Spend</h3>
          <div style="display:flex;flex-direction:column;gap:var(--space-4);">
            <div class="input-group">
              <label class="input-label">Amount (USD)</label>
              <input class="input" id="spend-amount-input" type="number" min="0.01" step="0.01" placeholder="0.00" />
            </div>
            <div class="input-group">
              <label class="input-label">Reason</label>
              <input class="input" id="spend-reason-input" placeholder="What is this spend for?" />
            </div>
            <div style="display:flex;gap:var(--space-3);">
              <button class="btn btn-ghost btn-full" id="btn-cancel-spend">Cancel</button>
              <button class="btn btn-primary btn-full" id="btn-submit-spend">Submit</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Co-Sign Request Modal (Crew Wallet) -->
      <div class="modal-overlay" id="cosign-request-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title">Co-Sign Request</h3>
          <div class="card" style="margin-bottom:var(--space-3);">
            <div style="display:flex;justify-content:space-between;margin-bottom:var(--space-2);">
              <span style="color:var(--color-text-muted);">Requested by</span>
              <span style="font-weight:700;" id="cosign-requested-by">—</span>
            </div>
            <div style="display:flex;justify-content:space-between;margin-bottom:var(--space-2);">
              <span style="color:var(--color-text-muted);">Reason</span>
              <span style="font-weight:700;" id="cosign-reason">—</span>
            </div>
            <div style="display:flex;justify-content:space-between;">
              <span style="color:var(--color-text-muted);">Amount</span>
              <span style="font-weight:700;color:var(--color-gold);" id="cosign-amount">—</span>
            </div>
          </div>
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin-bottom:var(--space-3);" id="cosign-status-note"></p>
          <div class="input-group" style="margin-bottom:var(--space-3);">
            <label class="input-label">Reason (if rejecting)</label>
            <input class="input" id="cosign-veto-reason-input" placeholder="Optional" />
          </div>
          <div style="display:flex;gap:var(--space-3);">
            <button class="btn btn-ghost btn-full" id="btn-reject-cosign">Reject</button>
            <button class="btn btn-primary btn-full" id="btn-approve-cosign">Approve (Co-Sign)</button>
          </div>
        </div>
      </div>

            <!-- Battle Vote Modal -->
      <div class="modal-overlay" id="battle-vote-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title" id="battle-vote-title">Crew Battle</h3>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);margin-bottom:var(--space-3);">Pick the crew you think should win this battle.</p>
          <div class="card" id="battle-vote-option-a" style="cursor:pointer;margin-bottom:var(--space-2);display:flex;justify-content:space-between;align-items:center;">
            <span id="battle-vote-option-a-label" style="font-weight:700;">—</span>
            <span class="badge badge-muted" id="battle-vote-option-a-pct">—</span>
          </div>
          <div class="card" id="battle-vote-option-b" style="cursor:pointer;margin-bottom:var(--space-2);display:flex;justify-content:space-between;align-items:center;">
            <span id="battle-vote-option-b-label" style="font-weight:700;">—</span>
            <span class="badge badge-muted" id="battle-vote-option-b-pct">—</span>
          </div>
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);" id="battle-vote-status"></p>
        </div>
      </div>

      <!-- Member Action Modal -->
      <div class="modal-overlay" id="member-action-modal" style="display:none;">
        <div class="modal">
          <div class="modal-handle"></div>
          <h3 class="modal-title" id="member-action-title">Member</h3>
          <div style="display:flex;flex-direction:column;gap:var(--space-3);">
            <button class="btn btn-outline btn-full" id="btn-action-promote" style="display:none;">Manage Crew Role</button>
            <button class="btn btn-outline btn-full" id="btn-action-mute" style="display:none;">Mute in Crew Chat</button>
            <button class="btn btn-danger btn-full" id="btn-action-kick" style="display:none;">Remove from Crew</button>
          </div>
        </div>
      </div>

      <div class="modal-overlay" id="crew-detail-modal" style="display:none;">
        <div class="modal" style="display:flex;flex-direction:column;max-height:80vh;overflow-y:auto;">
          <div class="modal-handle"></div>
          <h3 class="modal-title" id="crew-detail-title">Crew</h3>
          <div id="crew-detail-body"></div>
        </div>
      </div>
    `;
    this.applyStyles();
    this.bindEvents();
  },

  bindEvents() {
	      /* Arena main navigation */
    this.container
      .querySelectorAll('.arena-view-tab')
      .forEach(tab => {
        tab.addEventListener('click', () => {
          this.switchSection(tab.dataset.arenaView);
        });
      });

    /* Refresh Live Now */
    document.getElementById('btn-refresh-live-now')
      ?.addEventListener('click', () => {
        this.loadLiveNow();
      });

	  // My Activities refresh.
document.getElementById('btn-refresh-my-activities')
  ?.addEventListener('click', () => {
    this.loadMyActivities();
  });

// My Activities filters.
this.container
  .querySelectorAll('[data-activity-filter]')
  .forEach(button => {
    button.addEventListener('click', () => {
      this.container
        .querySelectorAll('[data-activity-filter]')
        .forEach(item => {
          const active = item === button;

          item.classList.toggle('active', active);

          item.setAttribute(
            'aria-pressed',
            String(active)
          );
        });

      this.renderMyActivities();
    });
  });
	

    /* Live Now watch controls */
    document.getElementById('arena-live-now-list')
      ?.addEventListener('click', async event => {

        const button = event.target.closest(
          '[data-live-now-watch]'
        );

        if (!button) return;

        const card = button.closest(
          '[data-live-now-card]'
        );

        const player = card?.querySelector(
          '.arena-live-now-player'
        );

        const panel = player?.querySelector(
          '.arena-live-panel'
        );

        if (!card || !player || !panel) return;

        const isOpen = player.style.display === 'block';

        if (isOpen) {
          this.closeLivePeer(panel);

          panel.querySelectorAll('video').forEach(video => {
            video.pause();
            video.srcObject = null;
          });

          player.style.display = 'none';

          button.textContent = 'Watch Live';
          button.setAttribute('aria-expanded', 'false');

          return;
        }

        player.style.display = 'block';

        button.textContent = 'Close Player';
        button.setAttribute('aria-expanded', 'true');

        button.disabled = true;

        try {
          await this.mountLivePanel(
  panel,
  button.dataset.contextType,
  button.dataset.contextId,
  false
);

/* Start playback immediately after mounting the viewer. */
const watchAction = panel.querySelector(
  '[data-live-action="watch"]'
);

if (watchAction) {
  watchAction.click();
}
        } catch (error) {
          AURUM.showToast(
            'Unable to connect to this broadcast.',
            'error'
          );
        } finally {
          button.disabled = false;
        }
      });
	  
    /* Section tabs */
    document.querySelectorAll('.arena-section-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.arena-section-tab')
          .forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.switchSection(tab.dataset.section);
      });
    });

    /* Challenge status filter tabs */
    document.querySelectorAll('.arena-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.arena-tab')
          .forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.loadChallenges(tab.dataset.status);
      });
    });

    /* Challenge discovery filters */
const reloadChallengeFilters = () => {
  const activeTab =
    document.querySelector('.arena-tab.active')?.dataset.status || 'active';

  this.loadChallenges(activeTab);
};

	  document.getElementById('arena-category-filter')
  ?.addEventListener('change', reloadChallengeFilters);

document.getElementById('arena-challenge-type')
  ?.addEventListener('change', reloadChallengeFilters);

document.getElementById('arena-format-filter')
  ?.addEventListener('change', reloadChallengeFilters);

let skillFilterTimer;

document.getElementById('arena-skill-filter')
  ?.addEventListener('input', () => {
    clearTimeout(skillFilterTimer);
    skillFilterTimer = setTimeout(reloadChallengeFilters, 350);
  });
	      /* Discover competition type selector */
    this.container
      .querySelectorAll('[data-discovery-type]')
      .forEach(button => {
        button.addEventListener('click', () => {
          const selected = button.dataset.discoveryType;

          this.container
            .querySelectorAll('[data-discovery-type]')
            .forEach(item => {
              const active = item === button;

              item.classList.toggle('active', active);
              item.setAttribute(
                'aria-pressed',
                String(active)
              );
            });

          const challenges = document.getElementById(
            'arena-discovery-challenges'
          );

          const duels = document.getElementById(
            'arena-discovery-duels'
          );

          if (challenges) {
            challenges.style.display =
              selected === 'duels' ? 'none' : '';
          }

          if (duels) {
            duels.style.display =
              selected === 'challenges' ? 'none' : '';
          }

          const grid = this.container.querySelector(
            '.arena-discovery-grid'
          );

          if (grid) {
            grid.dataset.discoveryMode = selected;
          }
        });
      });

    /* Open existing Challenge detail flow */
    document.getElementById('challenge-list')
      ?.addEventListener('click', event => {
        const button = event.target.closest(
          '[data-challenge-id]'
        );

        if (!button) return;

        const challengeId = button.dataset.challengeId;

        if (challengeId) {
          this.openChallengeDetail(challengeId);
        }
      });
    /* Create challenge modal */
    /* AURUM Challenge Studio */
/* Unified Arena creation selector */
document.getElementById('btn-create-challenge')
  ?.addEventListener('click', () => {
    const choice = document.getElementById('arena-create-choice');
    if (choice) choice.style.display = 'flex';
  });

/* Open Challenge Studio */
document.getElementById('btn-create-challenge-studio')
  ?.addEventListener('click', () => {
    const choice = document.getElementById('arena-create-choice');
    if (choice) choice.style.display = 'none';

    window.ArenaChallengeStudio?.open();
  });

/* Close creation selector */
document.getElementById('btn-close-create-choice')
  ?.addEventListener('click', () => {
    const choice = document.getElementById('arena-create-choice');
    if (choice) choice.style.display = 'none';
  });

document.getElementById('arena-create-choice')
  ?.addEventListener('click', e => {
    if (e.target.id === 'arena-create-choice') {
      e.currentTarget.style.display = 'none';
    }
  });
    document.getElementById('btn-cancel-challenge')
      ?.addEventListener('click', () => {
        document.getElementById('create-modal').style.display = 'none';
      });
    document.getElementById('create-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'create-modal')
          e.target.style.display = 'none';
      });
    document.getElementById('btn-submit-challenge')
      ?.addEventListener('click', () => this.submitChallenge());

    /* Challenge detail modal close */
    document.getElementById('challenge-detail-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'challenge-detail-modal')
          e.target.style.display = 'none';
      });

    /* AURUM Duel Studio */
document.getElementById('btn-create-duel')
  ?.addEventListener('click', () => {
    const choice = document.getElementById('arena-create-choice');

    if (choice) choice.style.display = 'none';

    window.ArenaDuelStudio?.open();
  });

/* Duel Studio submission */
document.getElementById('btn-submit-duel')
  ?.addEventListener('click', () => this.submitDuel());

/* Duel Studio keyboard and overlay handling */
document.getElementById('create-duel-modal')
  ?.addEventListener('click', e => {
    if (e.target.id === 'create-duel-modal') {
      window.ArenaDuelStudio?.close();
    }
  });

document.getElementById('duel-studio-close')
  ?.addEventListener('click', () => {
    window.ArenaDuelStudio?.close();
  });

/* Duel Studio navigation */
document.getElementById('duel-studio-continue')
  ?.addEventListener('click', () => {
    window.ArenaDuelStudio?.next();
  });

document.getElementById('duel-studio-back')
  ?.addEventListener('click', () => {
    window.ArenaDuelStudio?.back();
  });

document.getElementById('duel-studio-save')
  ?.addEventListener('click', () => {
    window.ArenaDuelStudio?.saveDraft(true);
  });

/* Update financial preview */
[
  'duel-opponent',
  'duel-title',
  'duel-description',
  'duel-currency',
  'duel-stake'
].forEach(id => {
  const field = document.getElementById(id);

  field?.addEventListener('input', () => {
    window.ArenaDuelStudio?.updateReview();
  });

  field?.addEventListener('change', () => {
    window.ArenaDuelStudio?.updateReview();
  });
});

    /* Crew chat modal close */
    document.getElementById('crew-chat-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-chat-modal') {
          e.target.style.display = 'none';
          this.closeCrewChat();
        }
      });
    document.getElementById('crew-detail-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'crew-detail-modal')
          e.target.style.display = 'none';
      });
    /* Crew chat send */
        document.getElementById('btn-send-crew-message')
      ?.addEventListener('click', () => this.sendCrewMessage());
    document.getElementById('crew-chat-input')
      ?.addEventListener('keydown', e => {
        const dropdown = document.getElementById('crew-mention-autocomplete');
        const dropdownOpen = dropdown && dropdown.style.display === 'block';
        if (e.key === 'Enter' && dropdownOpen) {
          e.preventDefault();
          const first = dropdown.querySelector('.mention-option');
          if (first) this.insertCrewMention(first.dataset.username);
          return;
        }
        if (e.key === 'Enter') this.sendCrewMessage();
      });
    document.getElementById('crew-chat-input')
  ?.addEventListener('input', (e) => {
    this.handleCrewMentionInput(e.target);
    this.handleCrewChatTyping();
  });

    document.getElementById('btn-create-crew')
      ?.addEventListener('click', () => {
        document.getElementById('create-crew-modal').style.display = 'flex';
      });
    document.getElementById('btn-cancel-crew')
      ?.addEventListener('click', () => {
        document.getElementById('create-crew-modal').style.display = 'none';
      });
    document.getElementById('create-crew-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'create-crew-modal')
          e.target.style.display = 'none';
      });
    document.getElementById('btn-submit-crew')
      ?.addEventListener('click', () => this.submitCrew());

    document.getElementById('btn-my-crew-invites')
      ?.addEventListener('click', () => this.openMyCrewInvites());
    document.getElementById('my-crew-invites-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'my-crew-invites-modal')
          e.target.style.display = 'none';
      });

    /* Create crew battle modal */
    document.getElementById('btn-cancel-crew-battle')
      ?.addEventListener('click', () => {
        document.getElementById('create-crew-battle-modal').style.display = 'none';
      });
    document.getElementById('create-crew-battle-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'create-crew-battle-modal')
          e.target.style.display = 'none';
      });document.getElementById('btn-submit-crew-battle')
      ?.addEventListener('click', () => this.submitCrewBattle());

    /* Request Spend modal (Crew Wallet) */
    document.getElementById('btn-cancel-spend')
      ?.addEventListener('click', () => {
        document.getElementById('request-spend-modal').style.display = 'none';
      });
    document.getElementById('request-spend-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'request-spend-modal')
          e.target.style.display = 'none';
      });
    document.getElementById('btn-submit-spend')
      ?.addEventListener('click', () => this.submitSpendRequest());

    /* Co-Sign Request modal (Crew Wallet) */
    document.getElementById('btn-reject-cosign')
      ?.addEventListener('click', () => this.rejectCosignRequest());
    document.getElementById('cosign-request-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'cosign-request-modal')
          e.target.style.display = 'none';
      });
        document.getElementById('btn-approve-cosign')
      ?.addEventListener('click', () => this.approveCosignRequest());

    /* Battle Vote modal */
    document.getElementById('battle-vote-option-a')
      ?.addEventListener('click', (e) => this.castBattleVote(e.currentTarget.dataset.crewId));
    document.getElementById('battle-vote-option-b')
      ?.addEventListener('click', (e) => this.castBattleVote(e.currentTarget.dataset.crewId));
    document.getElementById('battle-vote-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'battle-vote-modal')
          e.target.style.display = 'none';
      });

    /* Member Action modal */
    document.getElementById('member-action-modal')
      ?.addEventListener('click', e => {
        if (e.target.id === 'member-action-modal')
          e.target.style.display = 'none';
      });
    document.getElementById('btn-action-promote')
  ?.addEventListener('click', async () => {
    const currentRole = this.activeActionRole;

    const availableRoles = [
      'vice_captain',
      'moderator',
      'treasurer',
      'member',
    ];

    const choices = availableRoles.filter(role => role !== currentRole);

    const selectedRole = prompt(
      `Current role: ${currentRole}\n\nChoose the new role:\n${choices.join('\n')}`,
      choices[0]
    );

    if (!selectedRole) return;

    if (!availableRoles.includes(selectedRole)) {
      return AURUM.showToast('Invalid crew role.', 'error');
    }

    if (selectedRole === currentRole) {
      return AURUM.showToast('That member already has this role.', 'error');
    }

    try {
      await AURUM.CrewAPI.setRole(
        this.activeActionCrewId,
        this.activeActionUserId,
        selectedRole
      );

      document.getElementById('member-action-modal').style.display = 'none';

      AURUM.showToast(
        `Member role updated to ${selectedRole.replace('_', ' ')}.`,
        'default'
      );

      this.openCrewDetail(this.activeActionCrewId);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not update role.', 'error');
    }
  });
    document.getElementById('btn-action-mute')
      ?.addEventListener('click', async () => {
        const reason = prompt(`Reason for muting ${this.activeActionUsername}:`);
        if (!reason || !reason.trim()) return;
        const durationInput = prompt('Mute duration in hours (e.g. 24):', '24');
        const duration = parseFloat(durationInput);
        if (!duration || duration <= 0) return AURUM.showToast('Invalid duration.', 'error');
        try {
          await AURUM.CrewAPI.muteMember(this.activeActionCrewId, this.activeActionUserId, duration, reason.trim());
          document.getElementById('member-action-modal').style.display = 'none';
          AURUM.showToast(`${this.activeActionUsername} muted.`, 'default');
          this.openCrewDetail(this.activeActionCrewId);
        } catch (err) {
          AURUM.showToast(err.message || 'Could not mute member.', 'error');
        }
      });
    document.getElementById('btn-action-kick')
      ?.addEventListener('click', async () => {
        if (!confirm(`Remove ${this.activeActionUsername} from the crew?`)) return;
        try {
          await AURUM.CrewAPI.kickMember(this.activeActionCrewId, this.activeActionUserId);
          document.getElementById('member-action-modal').style.display = 'none';
          AURUM.showToast('Member removed.', 'default');
          this.openCrewDetail(this.activeActionCrewId);
        } catch (err) {
          AURUM.showToast(err.message || 'Could not remove member.', 'error');
        }
      });
  },

	async loadMyActivities() {
  const list = document.getElementById(
    'arena-my-activities-list'
  );

  if (!list) return;

  list.innerHTML = this.skeletons(3);

  try {
    const data = await AURUM.ArenaAPI.getMyActivities();

    this.myActivities = {
      challenges: Array.isArray(data.challenges)
        ? data.challenges
        : [],

      duels: Array.isArray(data.duels)
        ? data.duels
        : [],
    };

    this.renderMyActivities();

  } catch (error) {
    console.error('My Activities loading error:', error);

    list.innerHTML = `
      <div class="arena-activity-empty">
        <h4>Unable to load your activities</h4>
        <p>Please refresh and try again.</p>
      </div>
    `;
  }
},

renderMyActivities() {
  const list = document.getElementById(
    'arena-my-activities-list'
  );

  const stats = document.getElementById(
    'arena-activity-stats'
  );

  if (!list) return;

  const activities = this.myActivities || {
    challenges: [],
    duels: [],
  };

  const challenges = activities.challenges;
  const duels = activities.duels;

  if (stats) {
    stats.innerHTML = `
      <div class="arena-activity-stat">
        <strong>${challenges.length}</strong>
        <span>Challenges</span>
      </div>

      <div class="arena-activity-stat">
        <strong>${duels.length}</strong>
        <span>Duels</span>
      </div>

      <div class="arena-activity-stat">
        <strong>${challenges.length + duels.length}</strong>
        <span>Total activities</span>
      </div>
    `;
  }

  const filter = this.container.querySelector(
    '[data-activity-filter].active'
  )?.dataset.activityFilter || 'all';

  const challengeCards = filter !== 'duels'
    ? challenges.map(challenge => {
        const title = this.escapeHTML(
          challenge.title || 'Untitled Challenge'
        );

        const status = this.escapeHTML(
          challenge.status || 'unknown'
        );

        const moderation = challenge.moderation_status;

        const relationship =
          challenge.relationship === 'creator'
            ? 'Created by you'
            : challenge.relationship === 'creator_and_participant'
              ? 'Created and joined by you'
              : 'Joined by you';

        const entryStatus = challenge.entry_status
          ? this.escapeHTML(challenge.entry_status)
          : '';

        const statusLabel = moderation === 'pending'
          ? 'Awaiting moderation'
          : moderation === 'rejected'
            ? 'Not approved'
            : status.replace(/_/g, ' ');

        return `
          <article class="arena-activity-card">

            <div class="arena-activity-card-top">
              <span class="arena-activity-type">
                CHALLENGE
              </span>

              <span class="arena-activity-status">
                ${this.escapeHTML(statusLabel)}
              </span>
            </div>

            <h4>${title}</h4>

            <p class="arena-activity-relationship">
              ${this.escapeHTML(relationship)}
            </p>

            <div class="arena-activity-meta">
              ${challenge.category
                ? `<span>${this.escapeHTML(
                    String(challenge.category).replace(/_/g, ' ')
                  )}</span>`
                : ''}

              ${challenge.primary_skill
                ? `<span>${this.escapeHTML(challenge.primary_skill)}</span>`
                : ''}

              ${entryStatus
                ? `<span>Entry: ${entryStatus.replace(/_/g, ' ')}</span>`
                : ''}
            </div>

            <button
              type="button"
              class="btn btn-outline btn-full"
              data-open-my-challenge="${this.escapeHTML(challenge.id)}"
            >
              Open Challenge
            </button>

          </article>
        `;
      })
    : [];

  const duelCards = filter !== 'challenges'
  ? duels.map((duel, index) => `
      <div class="arena-activity-duel">
        ${this.duelHTML(duel, index, {
          includeLivePanel: false,
        })}
      </div>
    `)
  : [];
	
  const cards = [
    ...challengeCards,
    ...duelCards,
  ];

  if (!cards.length) {
    list.innerHTML = `
      <div class="arena-activity-empty">
        <div class="arena-discovery-empty-icon">🏆</div>

        <h4>No activities here yet</h4>

        <p>
          Your created and joined competitions
          will appear here.
        </p>
      </div>
    `;

    return;
  }

  list.innerHTML = cards.join('');

  this.bindDuelEvents();

  list.querySelectorAll('[data-open-my-challenge]')
    .forEach(button => {
      button.addEventListener('click', () => {
        this.openChallengeDetail(
          button.dataset.openMyChallenge
        );
      });
    });
},

  switchSection(section) {
  const allowedSections = [
    'discover',
    'live-now',
    'my-activities',
  ];

  if (!allowedSections.includes(section)) {
    return;
  }

  this.activeTab = section;

  const panels = {
    discover: document.getElementById('panel-challenges'),
    'live-now': document.getElementById('panel-live-now'),
    'my-activities': document.getElementById('panel-my-activities'),
  };

  Object.entries(panels).forEach(([key, panel]) => {
    if (panel) {
      panel.style.display =
        key === section ? 'block' : 'none';
    }
  });

  this.container
    .querySelectorAll('.arena-view-tab')
    .forEach(tab => {
      const active = tab.dataset.arenaView === section;

      tab.classList.toggle('active', active);

      tab.setAttribute(
        'aria-pressed',
        String(active)
      );
    });

  // Stop hidden Live Now viewers from consuming resources.
  if (section !== 'live-now') {
    this.container
      .querySelectorAll('.arena-live-now-player')
      .forEach(player => {
        if (player.style.display !== 'block') return;

        const panel = player.querySelector(
          '.arena-live-panel'
        );

        if (panel) {
          this.closeLivePeer(panel);

          panel.querySelectorAll('video').forEach(video => {
            video.pause();
            video.srcObject = null;
          });
        }

        player.style.display = 'none';

        const button = player
          .closest('[data-live-now-card]')
          ?.querySelector('[data-live-now-watch]');

        if (button) {
          button.textContent = 'Watch Live';
          button.setAttribute('aria-expanded', 'false');
        }
      });
  }

  if (section === 'discover') {
    this.loadChallenges('active');
    this.loadDuels();
  }

  if (section === 'live-now') {
    this.loadLiveNow();
  }

  if (section === 'my-activities') {
    this.loadMyActivities();
  }
},

	async loadLiveNow() {
  const list = document.getElementById(
    'arena-live-now-list'
  );

  const refreshButton = document.getElementById(
    'btn-refresh-live-now'
  );

  if (!list) return;

  if (refreshButton) {
    refreshButton.disabled = true;
  }

  list.innerHTML = this.skeletons(3);

  try {
    const data = await AURUM.LiveAPI.getLiveNow();

    const sessions = data.sessions || [];

    if (!sessions.length) {
      list.innerHTML = `
        <div class="arena-live-now-empty">
          <div class="arena-live-now-empty-icon">◉</div>

          <h4>No broadcasts are live right now</h4>

          <p>
            When a Challenge or Duel goes live,
            you'll find it here.
          </p>

          <button
            type="button"
            class="btn btn-outline btn-sm"
            id="btn-live-now-empty-refresh"
          >
            Refresh broadcasts
          </button>
        </div>
      `;

      document.getElementById(
        'btn-live-now-empty-refresh'
      )?.addEventListener('click', () => {
        this.loadLiveNow();
      });

      return;
    }

    list.innerHTML = sessions.map(session => {

      const title = this.escapeHTML(
        session.title || 'Untitled Competition'
      );

      const hostName = this.escapeHTML(
        session.host_display_name ||
        session.host_username ||
        'AURUM Host'
      );

      const username = this.escapeHTML(
        session.host_username || ''
      );

      const contextType = this.escapeHTML(
        session.context_type
      );

      const contextId = this.escapeHTML(
        session.context_id
      );

      const isChallenge =
        session.context_type === 'challenge';

      const typeLabel = isChallenge
        ? 'CHALLENGE LIVE'
        : 'DUEL LIVE';

      const avatar = AURUM.avatarInnerHTML(
        session.host_avatar_url,
        (session.host_display_name ||
          session.host_username ||
          'A').charAt(0).toUpperCase()
      );

      const participantCount =
        Number(session.participant_count) || 0;

      const viewerCount =
        Number(session.viewer_count) || 0;

      const startedDate = session.started_at
        ? new Date(session.started_at)
        : null;

      const startedLabel =
        startedDate && !Number.isNaN(startedDate.getTime())
          ? startedDate.toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit'
            })
          : 'Recently';

      const objective = isChallenge &&
        session.challenge_type
          ? this.escapeHTML(
              session.challenge_type.replace(/_/g, ' ')
            )
          : '';

      return `
        <article
          class="arena-live-now-card"
          data-live-now-card
          data-session-id="${this.escapeHTML(session.session_id)}"
        >

          <div class="arena-live-now-card-top">

            <span class="arena-live-now-badge">
              <i></i>
              LIVE NOW
            </span>

            <span class="arena-live-now-type">
              ${typeLabel}
            </span>

          </div>

          <h4 class="arena-live-now-title">
            ${title}
          </h4>

          ${
            objective
              ? `<span class="arena-live-now-objective">
                   ${objective}
                 </span>`
              : ''
          }

          <div class="arena-live-now-host">

            <div class="arena-live-now-avatar">
              ${avatar}
            </div>

            <div>
              <span>Hosted by</span>

              <strong>${hostName}</strong>

              ${
                username
                  ? `<small>@${username}</small>`
                  : ''
              }
            </div>

          </div>

          <div class="arena-live-now-stats">

            <div>
              <strong>${participantCount}</strong>
              <span>On stage</span>
            </div>

            <div>
              <strong>${viewerCount}</strong>
              <span>Watching</span>
            </div>

            <div>
              <strong>${startedLabel}</strong>
              <span>Started</span>
            </div>

          </div>

          <button
            type="button"
            class="btn btn-primary btn-full arena-live-now-watch"
            data-live-now-watch
            data-context-type="${contextType}"
            data-context-id="${contextId}"
            aria-expanded="false"
          >
            Watch Live →
          </button>

          <div
            class="arena-live-now-player"
            style="display:none;"
          >
            <div
              class="arena-live-panel"
              data-live-context="${contextType}"
              data-live-id="${contextId}"
              data-live-can-host="0"
            ></div>
          </div>

        </article>
      `;
    }).join('');

  } catch (error) {
    console.error(
      '[AURUM Arena] Live Now loading failed:',
      error
    );

    list.innerHTML = `
      <div class="arena-live-now-empty">
        <h4>Unable to load live broadcasts</h4>

        <p>
          Please refresh and try again.
        </p>

        <button
          type="button"
          class="btn btn-outline btn-sm"
          id="btn-live-now-retry"
        >
          Try Again
        </button>
      </div>
    `;

    document.getElementById(
      'btn-live-now-retry'
    )?.addEventListener('click', () => {
      this.loadLiveNow();
    });

  } finally {
    if (refreshButton) {
      refreshButton.disabled = false;
    }
  }
},
	
  /* --------------------------------------------------
     CHALLENGES
  -------------------------------------------------- */

    async loadChallenges(tab = 'active') {
    const list = document.getElementById('challenge-list');
    if (!list) return;

    list.innerHTML = this.skeletons(3);

    const statusMap = {
      active: 'open',
      upcoming: 'upcoming',
      completed: 'completed',
    };

    const backendStatus = statusMap[tab] || 'open';
    const challengeType =
  document.getElementById('arena-challenge-type')?.value || undefined;

const skill =
  document.getElementById('arena-skill-filter')?.value.trim() || undefined;

const format =
  document.getElementById('arena-format-filter')?.value || undefined;
		const category =
  document.getElementById('arena-category-filter')?.value || undefined;

    try {
      const data = await AURUM.ArenaAPI.getChallenges(
  20,
  0,
  backendStatus,
  challengeType,
  skill,
  format,
  category
);

      const challenges = data.challenges || [];

      this.renderChallenges(challenges);
      this.updateStats(challenges);
    } catch (err) {
      this.renderChallenges([]);
      this.updateStats([]);
      AURUM.showToast('Could not load challenges.', 'error');
    }
  },

	  renderChallenges(challenges = []) {
    const list = document.getElementById('challenge-list');
    if (!list) return;

    if (!Array.isArray(challenges) || !challenges.length) {
      list.innerHTML = `
        <div class="arena-discovery-empty">
          <div class="arena-discovery-empty-icon">🏆</div>
          <h4>No challenges found</h4>
          <p>
            There are no competitions matching these filters.
            Try another category or check back soon.
          </p>
        </div>
      `;
      return;
    }

    const escape = value => {
      const element = document.createElement('div');
      element.textContent = value == null ? '' : String(value);
      return element.innerHTML;
    };

    const categoryLabels = {
      technology_programming: 'Technology & Programming',
      business_entrepreneurship: 'Business & Entrepreneurship',
      design_creativity: 'Design & Creativity',
      gaming: 'Gaming',
      education_knowledge: 'Education & Knowledge',
      sports_fitness: 'Sports & Fitness',
      social_impact: 'Social Impact',
      other: 'Other'
    };

    const objectiveLabels = {
      revenue: 'Revenue Competition',
      deals_closed: 'Deals Closed',
      growth: 'Growth',
      savings: 'Cost Savings',
      custom: 'Custom Competition',
      charity_brawl: 'Charity Challenge'
    };

    const formatLabels = {
      practical_task: 'Practical Task',
      project_submission: 'Project Submission',
      live_demonstration: 'Live Demonstration',
      timed_challenge: 'Timed Challenge',
      head_to_head: 'Head-to-Head',
      team_challenge: 'Team Challenge'
    };

    list.innerHTML = challenges.map((challenge, index) => {
      const id = escape(challenge.id);
      const title = escape(challenge.title || 'Untitled Challenge');

      const category = categoryLabels[challenge.category]
        || 'Other';

      const objectiveType =
  challenge.challenge_type || challenge.type || 'custom';

const objective = objectiveLabels[objectiveType]
  || escape(String(objectiveType).replace(/_/g, ' '));

      const format = formatLabels[challenge.competition_format]
        || 'Competition';

      const status = escape(
        String(challenge.status || 'open').replace(/_/g, ' ')
      );

      const participants = Number(
        challenge.entries ?? challenge.participant_count ?? 0
      ) || 0;

      const currency = challenge.currency_code || 'USD';

      const pool = this.formatChallengeMoney(
        challenge.pool_amount || 0,
        currency
      );

      const skill = escape(
        challenge.primary_skill || 'Open to skilled participants'
      );

      const description = escape(
        challenge.description || 'Explore the competition details.'
      );

      const timeLeft = this.getTimeLeft(challenge.ends_at);

      const tags = (() => {
  try {
    const parsed = Array.isArray(challenge.skill_tags)
      ? challenge.skill_tags
      : JSON.parse(challenge.skill_tags || '[]');

    return Array.isArray(parsed)
      ? parsed
          .filter(tag => typeof tag === 'string' && tag.trim())
          .slice(0, 4)
      : [];
  } catch {
    return [];
  }
})();
      return `
        <article class="challenge-card arena-challenge-card card fade-in"
                 data-challenge-card="${id}"
                 style="animation-delay:${index * 55}ms;">

          <div class="arena-challenge-card-top">

            <span class="arena-challenge-type-badge">
              🏆 CHALLENGE
            </span>

            <span class="arena-challenge-status">
              ${status}
            </span>

          </div>

          <div class="arena-challenge-card-heading">

            <div class="arena-challenge-card-icon">
              🏆
            </div>

                        <div class="arena-challenge-card-copy">
              <h4>${title}</h4>
              <p>${skill}</p>

              <div class="arena-challenge-creator">
                <span>Created by @${escape(challenge.creator_username || 'aurum')}</span>
                ${
                  challenge.creator_account_type === 'organization' &&
                  Number(challenge.creator_verified) === 1
                    ? '<span class="organization-verified-mark" title="Created by a verified AURUM organization">✓</span>'
                    : ''
                }
              </div>
            </div>

          </div>

          <p class="arena-challenge-description">
            ${description}
          </p>

          <div class="arena-challenge-tags">
            <span>${escape(category)}</span>
            <span>${escape(objective)}</span>
            <span>${escape(format)}</span>
          </div>

          ${tags.length ? `
            <div class="arena-challenge-skills">
              ${tags.map(tag => `
                <span>${escape(tag)}</span>
              `).join('')}
            </div>
          ` : ''}

          <div class="arena-challenge-prize">

            <div>
              <span>PRIZE POOL</span>
              <strong>${escape(pool)}</strong>
            </div>

            <div>
              <span>PARTICIPANTS</span>
              <strong>${participants}</strong>
            </div>

            <div>
              <span>TIME LEFT</span>
              <strong>${escape(timeLeft)}</strong>
            </div>

          </div>

          <button
            type="button"
            class="btn btn-primary btn-full arena-open-challenge"
            data-challenge-id="${id}">
            View Challenge →
          </button>

        </article>
      `;
    }).join('');
  },
	
  async openChallengeDetail(id) {
    const modal   = document.getElementById('challenge-detail-modal');
    const content = document.getElementById('challenge-detail-content');
	const previousSponsorPanel = content.querySelector(
      '#arena-sponsor-media-management'
    );

    if (previousSponsorPanel) {
      clearInterval(previousSponsorPanel._sponsorOpeningTimer);
      clearInterval(previousSponsorPanel._sponsorSideTimer);
      clearInterval(previousSponsorPanel._sponsorLowerTimer);
	  clearInterval(previousSponsorPanel._sponsorBreakPollTimer);
      previousSponsorPanel._sponsorBreakPollTimer = null;
	}
    modal.style.display = 'flex';

    content.innerHTML = this.skeletons(1);

    try {
      const data = await AURUM.ArenaAPI.getChallenge(id);
      const ch   = data.challenge || data;
      content.innerHTML = this.detailHTML(ch);
		      if (
        Number(ch.entry_fee_minor || 0) > 0 &&
        ['open', 'active'].includes(ch.status)
      ) {
        const livePanel = document.createElement('section');
        livePanel.className = 'arena-live-panel';
        content.appendChild(livePanel);

        this.mountLivePanel(
          livePanel,
          'challenge',
          ch.id,
          Boolean(ch.is_creator)
        );
      }
            this.bindDetailEvents(ch);
		    this.bindParticipantCorrectionForm(ch);

		      const sponsorPanel = document.createElement('div');
      sponsorPanel.id = 'arena-sponsor-media-management';
      content.appendChild(sponsorPanel);

      this.mountSponsorMediaPanel(
        ch,
        sponsorPanel,
        content.querySelector('.arena-live-panel')
      );


      if (ch.is_creator) {
        this.loadCreatorSubmissions(ch.id);
        this.bindCreatorJudgeEvents(ch);
        this.loadCreatorJudges(ch.id, ch.status);
      }

      this.loadJudgingWorkspace(ch.id, ch.is_creator);
		
    } catch (err) {
      content.innerHTML = `
        <p style="color:var(--color-text-muted);text-align:center;
          padding:var(--space-8);">Could not load challenge.</p>`;
    }
  },
	  bindParticipantCorrectionForm(ch) {
    if (ch.is_creator || !ch.user_joined) return;

    const content = document.getElementById('challenge-detail-content');
    if (!content) return;

    const section = document.createElement('section');
    section.id = 'arena-participant-correction';
    section.style.cssText = `
      margin-top:var(--space-4);
      padding:var(--space-4);
      border:1px solid var(--color-border);
      border-radius:var(--radius-md);
    `;

    section.innerHTML = `
      <h4 style="font-size:var(--text-sm);font-weight:600;">
        Dispute an official result
      </h4>

      <p style="font-size:var(--text-xs);color:var(--color-text-muted);
        line-height:1.6;margin:8px 0 14px;">
        If you believe the approved winner is incorrect, you can request
        an independent administrator review. Your request must identify
        the submitted entry you believe should have won.
      </p>

      <div class="input-group">
  <label class="input-label">Proposed winning entry</label>
  <select class="input" id="arena-correction-winner">
    <option value="">Select the entry you believe should have won</option>
  </select>
</div>

      <div class="input-group" style="margin-top:12px;">
        <label class="input-label">Reason for the correction</label>
        <textarea class="input" id="arena-correction-reason"
          rows="4" maxlength="3000"
          placeholder="Explain why the approved result should be reviewed. Minimum 20 characters."></textarea>
      </div>

      <div class="input-group" style="margin-top:12px;">
        <label class="input-label">Evidence links (optional)</label>
        <textarea class="input" id="arena-correction-evidence"
          rows="2" maxlength="5000"
          placeholder="Add HTTPS links, one per line. Up to five links."></textarea>
      </div>

      <button type="button" id="btn-submit-arena-correction"
        class="btn btn-outline btn-full" style="margin-top:12px;">
        Submit result correction request
      </button>
    `;

    content.appendChild(section);

    const winnerSelect = section.querySelector(
      '#arena-correction-winner'
    );

    (ch.submitted_entries || []).forEach(entry => {
      const option = document.createElement('option');
      option.value = entry.entry_id;
      option.textContent =
        entry.display_name || entry.username || 'Participant';

      winnerSelect.appendChild(option);
    });
		  
    section.querySelector('#btn-submit-arena-correction')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const proposedWinnerEntryId =
          section.querySelector('#arena-correction-winner').value;
        const reason =
          section.querySelector('#arena-correction-reason').value.trim();
        const evidenceText =
          section.querySelector('#arena-correction-evidence').value.trim();

        const evidenceUrls = evidenceText
          ? evidenceText.split(/\r?\n/).map(url => url.trim()).filter(Boolean)
          : [];

        if (!proposedWinnerEntryId) {
          AURUM.showToast('Enter the proposed winning entry ID.', 'error');
          return;
        }

        if (reason.length < 20 || reason.length > 3000) {
          AURUM.showToast(
            'Your explanation must contain between 20 and 3000 characters.',
            'error'
          );
          return;
        }

        if (
          evidenceUrls.length > 5 ||
          evidenceUrls.some(url => !/^https:\/\/\S+$/i.test(url) || url.length > 1000)
        ) {
          AURUM.showToast(
            'Provide up to five valid HTTPS evidence links.',
            'error'
          );
          return;
        }

        if (!confirm(
          'Submit this official-result correction request for administrator review?'
        )) return;

        button.disabled = true;
        button.textContent = 'Submitting request...';

        try {
          await AURUM.ArenaAPI.submitJudgingCorrection(ch.id, {
            correction_type: 'result',
            proposed_winner_entry_id: proposedWinnerEntryId,
            reason,
            evidence_urls: evidenceUrls,
          });

          AURUM.showToast(
            'Your correction request has been submitted for review.',
            'default'
          );

          section.innerHTML = `
            <p style="font-size:var(--text-sm);font-weight:600;">
              Correction request submitted
            </p>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              margin-top:6px;">
              Your request is awaiting administrator review. The original
              approved result remains unchanged while it is reviewed.
            </p>
          `;
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not submit your correction request.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Submit result correction request';
        }
      });
  },

	  formatChallengeMoney(amount, currencyCode = 'USD') {
    const value = Number(amount || 0);

    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: currencyCode,
      }).format(value);
    } catch {
      return `${currencyCode} ${value.toFixed(2)}`;
    }
  },

	sponsorshipHTML(ch) {
  if (Number(ch.prize_target_minor || 0) <= 0) return '';

  const sponsorships = Array.isArray(ch.sponsorships)
    ? ch.sponsorships
    : [];

  const mySponsorship = sponsorships.find(item =>
    item.is_current_user &&
    ['proposed', 'accepted'].includes(item.status)
  );

  const accepted = sponsorships.filter(
    item => item.status === 'accepted'
  );

  const proposals = ch.is_creator
    ? sponsorships.filter(item => item.status === 'proposed')
    : [];

  const secured = Number(ch.pool_amount || 0);
  const target = Number(ch.prize_target || 0);
  const progress = target > 0
    ? Math.min(100, Math.round((secured / target) * 100))
    : 0;

  const deadline = ch.funding_deadline_at
    ? new Date(ch.funding_deadline_at)
    : null;

  const deadlineLabel =
    deadline && !Number.isNaN(deadline.getTime())
      ? deadline.toLocaleString()
      : 'Not specified';

  return `
    <section style="
      padding:var(--space-4);
      margin-bottom:var(--space-4);
      border:1px solid var(--color-border-gold);
      border-radius:var(--radius-lg);
      background:var(--color-surface-2);
    ">
      <p style="
        color:var(--color-gold);
        font-size:var(--text-xs);
        letter-spacing:.1em;
        text-transform:uppercase;
        font-weight:600;
        margin-bottom:var(--space-2);
      ">Prize sponsorship</p>

      <div style="display:flex;justify-content:space-between;gap:12px;">
        <div>
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
            Secured prize pool
          </p>
          <p style="font-size:var(--text-xl);font-weight:600;color:var(--color-gold);">
            ${this.formatChallengeMoney(secured, ch.currency_code)}
          </p>
        </div>
        <div style="text-align:right;">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
            Required target
          </p>
          <p style="font-size:var(--text-xl);font-weight:600;">
            ${this.formatChallengeMoney(target, ch.currency_code)}
          </p>
        </div>
      </div>

      <div style="
        height:7px;
        margin:12px 0 8px;
        border-radius:20px;
        background:var(--color-border);
        overflow:hidden;
      ">
        <div style="
          height:100%;
          width:${progress}%;
          border-radius:20px;
          background:var(--color-gold);
        "></div>
      </div>

      <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
        ${progress}% funded · Funding deadline: ${this.escapeHTML(deadlineLabel)}
      </p>

      <p style="
        font-size:var(--text-xs);
        color:var(--color-text-muted);
        line-height:1.6;
        margin-top:10px;
      ">
        Sponsorship contributions go entirely to the prize pool.
        Sponsorship does not grant judging rights or influence results.
      </p>

      ${accepted.length ? `
        <div style="margin-top:16px;">
          <p style="font-size:var(--text-xs);font-weight:600;margin-bottom:8px;">
            Supporting sponsors
          </p>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${accepted.map(item => `
              <div style="
                display:flex;
                justify-content:space-between;
                align-items:center;
                gap:12px;
                padding:10px;
                border:1px solid var(--color-border);
                border-radius:var(--radius-md);
              ">
                <div>
                  <p style="font-size:var(--text-sm);font-weight:600;">
  ${this.escapeHTML(item.sponsor_name)}
  ${
    item.sponsor_is_verified_organization
      ? '<span class="organization-verified-mark" title="Sponsored by a verified AURUM organization">✓</span>'
      : ''
  }
</p>
                  <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
                    Contributed ${this.formatChallengeMoney(
                      item.funded_amount,
                      item.currency_code
                    )}
                  </p>
                </div>
                <p style="font-size:var(--text-sm);color:var(--color-gold);font-weight:600;">
                  ${this.formatChallengeMoney(
                    item.agreed_amount || item.proposed_amount,
                    item.currency_code
                  )}
                </p>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      ${proposals.length ? `
        <div style="margin-top:16px;">
          <p style="font-size:var(--text-sm);font-weight:600;">
  ${this.escapeHTML(item.sponsor_name)}
  ${
    item.sponsor_is_verified_organization
      ? '<span class="organization-verified-mark" title="Sponsored by a verified AURUM organization">✓</span>'
      : ''
  }
</p>
          ${proposals.map(item => `
            <div style="
              padding:12px;
              margin-bottom:8px;
              border:1px solid var(--color-border);
              border-radius:var(--radius-md);
            ">
              <p style="font-size:var(--text-sm);font-weight:600;">
                ${this.escapeHTML(item.sponsor_name)}
              </p>
              <p style="font-size:var(--text-sm);color:var(--color-gold);margin-top:4px;">
                ${this.formatChallengeMoney(
                  item.proposed_amount,
                  item.currency_code
                )}
              </p>
              ${item.message ? `
                <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:6px;">
                  ${this.escapeHTML(item.message)}
                </p>
              ` : ''}
              <button
                type="button"
                class="btn btn-primary btn-sm btn-accept-sponsorship"
                data-sponsorship-id="${this.escapeHTML(item.id)}"
                style="margin-top:10px;width:100%;"
              >Accept proposal</button>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${mySponsorship?.status === 'proposed' ? `
        <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin-top:14px;">
          Your sponsorship proposal is awaiting the creator's decision.
        </p>
      ` : ''}

      ${mySponsorship?.status === 'accepted' &&
        Number(mySponsorship.remaining_amount || 0) > 0 ? `
        <div style="margin-top:16px;">
          <p style="font-size:var(--text-xs);font-weight:600;margin-bottom:8px;">
            Complete your sponsorship contribution
          </p>
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin-bottom:8px;">
            Remaining agreed amount:
            ${this.formatChallengeMoney(
              mySponsorship.remaining_amount,
              ch.currency_code
            )}
          </p>
          <input
            class="input"
            id="arena-sponsorship-contribution"
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Contribution amount (${this.escapeHTML(ch.currency_code)})"
          />
          <button
            type="button"
            class="btn btn-primary btn-full"
            id="btn-submit-sponsorship-contribution"
            data-sponsorship-id="${this.escapeHTML(mySponsorship.id)}"
            style="margin-top:8px;"
          >Contribute from wallet</button>
        </div>
      ` : ''}

      ${!mySponsorship &&
        ch.funding_status === 'seeking_sponsorship' ? `
        <div style="margin-top:16px;">
          <p style="font-size:var(--text-xs);font-weight:600;margin-bottom:8px;">
            ${ch.is_creator
              ? 'Guarantee part of the prize from your wallet'
              : 'Propose a sponsorship'}
          </p>
          <input
            class="input"
            id="arena-sponsorship-proposal-amount"
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Amount (${this.escapeHTML(ch.currency_code)})"
          />
          <textarea
            class="input"
            id="arena-sponsorship-proposal-message"
            rows="2"
            maxlength="1000"
            placeholder="Optional message"
            style="margin-top:8px;resize:vertical;"
          ></textarea>
          <button
            type="button"
            class="btn btn-primary btn-full"
            id="btn-submit-sponsorship-proposal"
            style="margin-top:8px;"
          >${ch.is_creator ? 'Create my prize guarantee' : 'Submit sponsorship proposal'}</button>
        </div>
      ` : ''}

      ${ch.is_creator &&
        ch.funding_status === 'seeking_sponsorship' ? `
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--color-border);">
          <p style="font-size:var(--text-xs);font-weight:600;margin-bottom:8px;">
            Extend funding deadline
          </p>
          <input
            class="input"
            type="datetime-local"
            id="arena-funding-new-deadline"
          />
          <input
            class="input"
            id="arena-funding-extension-reason"
            maxlength="500"
            placeholder="Reason for extension (optional)"
            style="margin-top:8px;"
          />
          <button
            type="button"
            class="btn btn-outline btn-full"
            id="btn-extend-funding-deadline"
            style="margin-top:8px;"
          >Extend funding deadline</button>
        </div>
      ` : ''}

      ${ch.is_creator &&
        ch.funding_status === 'funding_secured' ? `
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--color-border);">
          <p style="font-size:var(--text-sm);font-weight:600;">
            Prize target secured
          </p>
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);margin:6px 0 10px;">
            Choose the new public start date. Participation will open only after you confirm.
          </p>
          <input
            class="input"
            type="datetime-local"
            id="arena-funded-challenge-start"
          />
          <button
            type="button"
            class="btn btn-primary btn-full"
            id="btn-open-funded-challenge"
            style="margin-top:8px;"
          >Open participation</button>
        </div>
      ` : ''}
    </section>
  `;
},

  detailHTML(ch) {
  const typeIcons = {
      revenue: '💰',
      deals_closed: '🤝',
      growth: '📈',
      savings: '🏦',
      custom: '⚔️',
      charity_brawl: '🏆',
    };
    const displayStatus = this.getDisplayStatus(ch);
const canShowEntry = displayStatus === 'open';
    const canManage =
      ch.is_creator &&
      ['draft', 'open'].includes(ch.status) &&
      Number(ch.entries || ch.participant_count || 0) === 0 &&
      Number(ch.pool_funded_minor || 0) === 0;

    const localDateTime = (value) => {
      if (!value) return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';

      return new Date(
        date.getTime() - date.getTimezoneOffset() * 60000
      ).toISOString().slice(0, 16);
    };

 const challengeType = ch.challenge_type || ch.type || 'custom';

    const formatLabels = {
      practical_task: 'Practical Task',
      project_submission: 'Project Submission',
      live_demonstration: 'Live Demonstration',
      timed_challenge: 'Timed Challenge',
      head_to_head: 'Head-to-Head',
      team_challenge: 'Team Challenge',
    };

    const formatLabel =
      formatLabels[ch.competition_format] || 'Practical Task';

    const skillTags = (() => {
      try {
        const parsed = Array.isArray(ch.skill_tags)
          ? ch.skill_tags
          : JSON.parse(ch.skill_tags || '[]');

        return Array.isArray(parsed)
          ? parsed.filter(tag => typeof tag === 'string' && tag.trim())
          : [];
      } catch {
        return [];
      }
    })();

    const formatDate = value => {
      if (!value) return 'Not specified';
      const date = new Date(value);

      return Number.isNaN(date.getTime())
        ? 'Not specified'
        : date.toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          });
    };

    const participantCount = Number(
  ch.entries ?? ch.participant_count ?? 0
);

const parsedLimit = ch.max_participants == null
  ? null
  : Number(ch.max_participants);

const participantLimit =
  parsedLimit !== null && Number.isFinite(parsedLimit) && parsedLimit > 0
    ? parsedLimit
    : null;

const isFull =
  participantLimit !== null &&
  participantCount >= participantLimit;

const canEnter = canShowEntry && !isFull;
	  const creatorRewardBps = Number(ch.creator_reward_bps || 0);
const judgeRewardBps = Number(ch.judge_reward_bps || 0);

const participantRewardBps = Math.max(
  0,
  10000 - creatorRewardBps - judgeRewardBps
);

const creatorRewardPercent = (creatorRewardBps / 100).toFixed(2);
const judgeRewardPercent = (judgeRewardBps / 100).toFixed(2);
const participantRewardPercent = (participantRewardBps / 100).toFixed(2);

const remainingPlaces = participantLimit === null
  ? null
  : Math.max(0, participantLimit - participantCount);
    return `
      <div style="display:flex;align-items:center;gap:var(--space-3);
        margin-bottom:var(--space-5);">
        <div style="font-size:2rem;">${typeIcons[ch.type] || '⚔️'}</div>
        <div>
          <h3 style="font-family:var(--font-display);font-size:var(--text-2xl);
            font-weight:300;color:var(--color-text);">${this.escapeHTML(ch.title || 'Untitled Challenge')}</h3>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
          ${this.escapeHTML(ch.type || 'Challenge')} · ${participantCount} participants
          </p>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;
        gap:var(--space-3);margin-bottom:var(--space-5);">
        <div class="card card-sm" style="text-align:center;">
          <p class="mono" style="font-size:var(--text-xl);color:var(--color-gold);">
            ${this.formatChallengeMoney(ch.pool_amount, ch.currency_code)}
          </p>
          <p style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;
            color:var(--color-text-muted);">Pool</p>
        </div>
        <div class="card card-sm" style="text-align:center;">
          <p class="mono" style="font-size:var(--text-xl);color:var(--color-text);">
            ${this.formatChallengeMoney(ch.entry_fee, ch.currency_code)}
          </p>
          <p style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;
            color:var(--color-text-muted);">Entry</p>
        </div>
        <div class="card card-sm" style="text-align:center;">
          <p class="mono" style="font-size:var(--text-xl);
            color:var(--color-danger);" id="detail-countdown">
            ${this.getTimeLeft(ch.ends_at)}
          </p>
          <p style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;
            color:var(--color-text-muted);">Remaining</p>
        </div>
      </div>

	  <section style="
  padding:var(--space-4);
  margin-bottom:var(--space-4);
  border:1px solid var(--color-border-gold);
  border-radius:var(--radius-lg);
  background:var(--color-surface-2);
">
  <p style="
    color:var(--color-gold);
    font-size:var(--text-xs);
    letter-spacing:0.1em;
    text-transform:uppercase;
    font-weight:600;
    margin-bottom:var(--space-3);
  ">Prize pool distribution</p>

  <div style="
    display:flex;
    flex-direction:column;
    gap:10px;
    font-size:var(--text-sm);
  ">
    <div style="display:flex;justify-content:space-between;gap:12px;">
      <span style="color:var(--color-text-muted);">AURUM platform fee</span>
      <strong>10% of gross pool</strong>
    </div>

    <div style="display:flex;justify-content:space-between;gap:12px;">
      <span style="color:var(--color-text-muted);">Creator reward</span>
      <strong>${creatorRewardPercent}%</strong>
    </div>

    <div style="display:flex;justify-content:space-between;gap:12px;">
      <span style="color:var(--color-text-muted);">Judge reward pool</span>
      <strong>${judgeRewardPercent}%</strong>
    </div>

    <div style="
      display:flex;
      justify-content:space-between;
      gap:12px;
      padding-top:10px;
      border-top:1px solid var(--color-border);
    ">
      <span style="color:var(--color-text-muted);">Participant prize pool</span>
      <strong style="color:var(--color-gold);">
        ${participantRewardPercent}%
      </strong>
    </div>
  </div>

  <p style="
    margin-top:var(--space-3);
    font-size:var(--text-xs);
    color:var(--color-text-muted);
    line-height:1.6;
  ">
    Creator, judge and participant percentages are calculated from the
    pool remaining after AURUM's 10% fee. Participant prizes are divided
    according to the declared placement distribution. Judge rewards are
    shared equally among eligible registered judges who lock their scores.
  </p>
</section>

            ${ch.description ? `
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);
          line-height:1.7;margin-bottom:var(--space-4);">${this.escapeHTML(ch.description)}</p>
      ` : ''}

      <section style="
        padding:var(--space-4);
        margin-bottom:var(--space-4);
        border:1px solid var(--color-border);
        border-radius:var(--radius-lg);
        background:var(--color-surface-2);
      ">
        <p style="
          color:var(--color-gold);
          font-size:var(--text-xs);
          letter-spacing:0.1em;
          text-transform:uppercase;
          margin-bottom:var(--space-3);
          font-weight:600;
        ">What this challenge demonstrates</p>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--space-3);">
          <div>
            <p style="font-size:10px;color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;">Primary skill</p>
            <p style="font-size:var(--text-sm);font-weight:600;
              color:var(--color-text);margin-top:4px;">
              ${this.escapeHTML(ch.primary_skill || 'General Challenge')}
            </p>
          </div>

          <div>
            <p style="font-size:10px;color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;">Format</p>
            <p style="font-size:var(--text-sm);font-weight:600;
              color:var(--color-text);margin-top:4px;">
              ${formatLabel}
            </p>
          </div>
        </div>

        ${skillTags.length ? `
          <div style="margin-top:var(--space-3);">
            <p style="font-size:10px;color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;
              margin-bottom:var(--space-2);">Skills and tools</p>

            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              ${skillTags.map(tag => `
                <span style="
                  padding:5px 10px;
                  border:1px solid var(--color-border-gold);
                  border-radius:var(--radius-full);
                  color:var(--color-gold);
                  font-size:var(--text-xs);
                  background:var(--color-gold-glow);
                ">${this.escapeHTML(tag)}</span>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </section>

      <section style="
        display:grid;
        grid-template-columns:1fr 1fr;
        gap:var(--space-3);
        margin-bottom:var(--space-4);
      ">
        <div class="card card-sm">
          <p style="font-size:10px;color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;">Starts</p>
          <p style="font-size:var(--text-sm);color:var(--color-text);
            margin-top:5px;">${formatDate(ch.starts_at)}</p>
        </div>

        <div class="card card-sm">
          <p style="font-size:10px;color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;">Ends</p>
          <p style="font-size:var(--text-sm);color:var(--color-text);
            margin-top:5px;">${formatDate(ch.ends_at)}</p>
        </div>

        <div class="card card-sm">
          <p style="font-size:10px;color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;">Participants</p>
          <p style="font-size:var(--text-sm);color:var(--color-text);
            margin-top:5px;">
            ${participantCount}${participantLimit === null
              ? ' / Unlimited'
              : ` / ${participantLimit}`}
          </p>
        </div>

        <div class="card card-sm">
          <p style="font-size:10px;color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;">Availability</p>
          <p style="font-size:var(--text-sm);color:var(--color-text);
            margin-top:5px;">
            ${remainingPlaces === null
              ? 'Open participation'
              : `${remainingPlaces} places left`}
          </p>
        </div>
      </section>

      ${ch.rules ? `
        <section style="
          padding:var(--space-4);
          margin-bottom:var(--space-5);
          border:1px solid var(--color-border);
          border-radius:var(--radius-lg);
        ">
          <p style="font-size:var(--text-xs);color:var(--color-gold);
            text-transform:uppercase;letter-spacing:0.08em;
            font-weight:600;margin-bottom:var(--space-2);">
            Challenge rules and requirements
          </p>

          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            line-height:1.75;white-space:pre-wrap;">${this.escapeHTML(ch.rules)}</p>
        </section>
      ` : ''}

	        ${canManage ? `
        <section style="
          margin-bottom:var(--space-5);
          padding:var(--space-4);
          border:1px solid var(--color-border-gold);
          border-radius:var(--radius-lg);
          background:linear-gradient(145deg,
            var(--color-surface-2),
            var(--color-surface));
        ">
          <div style="
            display:flex;
            justify-content:space-between;
            align-items:center;
            gap:var(--space-3);
            margin-bottom:var(--space-3);
          ">
            <div>
              <p style="
                font-size:var(--text-xs);
                color:var(--color-gold);
                letter-spacing:0.1em;
                text-transform:uppercase;
                font-weight:600;
              ">Creator controls</p>
              <p style="
                font-size:var(--text-xs);
                color:var(--color-text-muted);
                margin-top:4px;
              ">Manage your challenge before it begins.</p>
            </div>
            <span class="badge badge-muted">Creator</span>
          </div>

          <div style="display:flex;gap:var(--space-2);">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              id="btn-edit-challenge"
              style="flex:1;"
            >✎ Edit challenge</button>

            <button
              type="button"
              class="btn btn-ghost btn-sm"
              id="btn-cancel-owned-challenge"
              style="color:var(--color-danger);"
            >Cancel challenge</button>
          </div>

          <div id="challenge-edit-panel" style="display:none;margin-top:var(--space-4);">
            <div style="
              display:flex;
              flex-direction:column;
              gap:var(--space-3);
            ">
              <div class="input-group">
                <label class="input-label">Challenge title</label>
                <input
                  class="input"
                  id="edit-ch-title"
                  maxlength="120"
                  value="${this.escapeHTML(ch.title || '')}"
                />
              </div>

              <div class="input-group">
                <label class="input-label">Challenge type</label>
                <select class="input" id="edit-ch-type">
                  <option value="revenue" ${challengeType === 'revenue' ? 'selected' : ''}>Most Revenue</option>
                  <option value="deals_closed" ${challengeType === 'deals_closed' ? 'selected' : ''}>Most Deals Closed</option>
                  <option value="growth" ${challengeType === 'growth' ? 'selected' : ''}>Best Growth</option>
                  <option value="savings" ${challengeType === 'savings' ? 'selected' : ''}>Most Saved</option>
                  <option value="custom" ${challengeType === 'custom' ? 'selected' : ''}>Custom Challenge</option>
                  <option value="charity_brawl" ${challengeType === 'charity_brawl' ? 'selected' : ''}>Charity Brawl</option>
                </select>
              </div>

			  <div class="input-group">
  <label class="input-label">Primary Skill</label>
  <input
    class="input"
    id="edit-ch-primary-skill"
    maxlength="80"
    value="${this.escapeHTML(ch.primary_skill || '')}"
    placeholder="e.g. Frontend Development"
  />
</div>

<div class="input-group">
  <label class="input-label">Skill Tags</label>
  <input
    class="input"
    id="edit-ch-skill-tags"
    maxlength="400"
    value="${this.escapeHTML(
      Array.isArray(ch.skill_tags)
        ? ch.skill_tags.join(', ')
        : (() => {
            try {
              return JSON.parse(ch.skill_tags || '[]').join(', ');
            } catch {
              return '';
            }
          })()
    )}"
    placeholder="React, UI Design, JavaScript"
  />
</div>

<div class="input-group">
  <label class="input-label">Competition Format</label>
  <select class="input" id="edit-ch-competition-format">
    ${[
      ['practical_task', 'Practical Task'],
      ['project_submission', 'Project Submission'],
      ['live_demonstration', 'Live Demonstration'],
      ['timed_challenge', 'Timed Challenge'],
      ['head_to_head', 'Head-to-Head'],
      ['team_challenge', 'Team Challenge'],
    ].map(([value, label]) => `
      <option value="${value}"
        ${(ch.competition_format || 'practical_task') === value ? 'selected' : ''}>
        ${label}
      </option>
    `).join('')}
  </select>
</div>

              <div class="input-group">
                <label class="input-label">Description</label>
                <textarea
                  class="input"
                  id="edit-ch-description"
                  rows="3"
                  style="resize:vertical;font-family:var(--font-body);"
                >${this.escapeHTML(ch.description || '')}</textarea>
              </div>

              <div class="input-group">
                <label class="input-label">Challenge rules</label>
                <textarea
                  class="input"
                  id="edit-ch-rules"
                  rows="3"
                  placeholder="Explain the rules and what participants must do..."
                  style="resize:vertical;font-family:var(--font-body);"
                >${this.escapeHTML(ch.rules || '')}</textarea>
              </div>

              <div class="input-group">
                <label class="input-label">Verification method</label>
                <select class="input" id="edit-ch-verification">
                  <option value="proof_upload" ${(ch.verification_method || 'proof_upload') === 'proof_upload' ? 'selected' : ''}>Evidence / Proof Upload</option>
                  <option value="honor_system" ${ch.verification_method === 'honor_system' ? 'selected' : ''}>Honor System</option>
                  <option value="admin_verified" ${ch.verification_method === 'admin_verified' ? 'selected' : ''}>Admin Verified</option>
                </select>
              </div>

              <div class="input-group">
                <label class="input-label">Start date and time</label>
                <input
                  class="input"
                  type="datetime-local"
                  id="edit-ch-starts"
                  value="${localDateTime(ch.starts_at)}"
                  required
                />
              </div>

              <div class="input-group">
                <label class="input-label">End date and time</label>
                <input
                  class="input"
                  type="datetime-local"
                  id="edit-ch-ends"
                  value="${localDateTime(ch.ends_at)}"
                  required
                />
              </div>

              <div class="input-group">
                <label class="input-label">Maximum participants</label>
                <input
                  class="input"
                  type="number"
                  min="1"
                  step="1"
                  id="edit-ch-max-entries"
                  placeholder="Unlimited"
                  value="${ch.max_participants ?? ''}"
                />
              </div>
			                <div class="input-group">
                <label class="input-label">Creator reward (%)</label>
                <input
                  class="input"
                  type="number"
                  id="edit-ch-creator-reward"
                  min="0"
                  max="99.99"
                  step="0.01"
                  value="${((Number(ch.creator_reward_bps) || 0) / 100).toFixed(2)}"
                />
              </div>

              <div class="input-group">
                <label class="input-label">Judge reward pool (%)</label>
                <input
                  class="input"
                  type="number"
                  id="edit-ch-judge-reward"
                  min="0"
                  max="99.99"
                  step="0.01"
                  value="${((Number(ch.judge_reward_bps) || 0) / 100).toFixed(2)}"
                />
              </div>

              <div style="
                padding:var(--space-3);
                border-radius:var(--radius-md);
                background:var(--color-surface-2);
                font-size:var(--text-xs);
                color:var(--color-text-muted);
                line-height:1.6;
              ">
                Rewards are calculated from the remaining 90% after AURUM's
                10% fee. Creator and judge rewards must be declared before
                funding or participation begins. The judge pool is shared
                equally among eligible judges who complete and lock their scores.
              </div>

              <div style="
                padding:var(--space-3);
                border-radius:var(--radius-md);
                background:var(--color-surface-2);
                font-size:var(--text-xs);
                color:var(--color-text-muted);
                line-height:1.6;
              ">
                Your entry fee and currency cannot be changed here. Saving changes sends the challenge back for moderation review.
              </div>

              <div style="display:flex;gap:var(--space-2);">
                <button
                  type="button"
                  class="btn btn-ghost btn-full"
                  id="btn-close-challenge-edit"
                >Close</button>

                <button
                  type="button"
                  class="btn btn-primary btn-full"
                  id="btn-save-challenge-edit"
                >Save changes</button>
              </div>
            </div>
          </div>
        </section>
      ` : ''}

      <!-- Boost section -->
      <div style="padding:var(--space-4);background:var(--color-surface-2);
        border-radius:var(--radius-md);border:1px solid var(--color-border);
        margin-bottom:var(--space-5);">
        <p style="font-size:var(--text-xs);letter-spacing:0.08em;text-transform:uppercase;
          color:var(--color-text-muted);margin-bottom:var(--space-3);">⚡ Boost This Challenge</p>
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);
          margin-bottom:var(--space-3);line-height:1.6;">
          Pin this challenge to the top of The Arena for 24h.
          Deducted from your Aurum Balance.
        </p>
        <div style="display:flex;gap:var(--space-2);margin-bottom:var(--space-3);">
          ${[5, 10, 25].map(amt => `
            <button class="btn-boost-amount btn btn-ghost btn-sm"
              data-amount="${amt}"
              style="flex:1;">₳${amt}</button>
          `).join('')}
        </div>
        <button class="btn btn-outline btn-full btn-sm" id="btn-boost-challenge"
          data-challenge-id="${ch.id}" data-boost-amount="5">
          Boost for ₳<span id="boost-amount-display">5</span>
        </button>
      </div>

      ${ch.user_joined ? `
  <section style="
    padding:var(--space-4);
    margin-bottom:var(--space-4);
    border:1px solid var(--color-border-gold);
    border-radius:var(--radius-lg);
    background:var(--color-surface-2);
  ">
    <div style="display:flex;justify-content:space-between;
      align-items:center;gap:var(--space-2);margin-bottom:var(--space-3);">
      <div>
        <p style="font-size:var(--text-xs);color:var(--color-gold);
          text-transform:uppercase;letter-spacing:.08em;font-weight:600;">
          Your participation
        </p>
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);
          margin-top:4px;">
          ${ch.user_entry?.status === 'submitted'
            ? 'Your work has been submitted.'
            : 'You are registered for this challenge.'}
        </p>
      </div>
      <span class="badge badge-gold">
        ${ch.user_entry?.status === 'submitted' ? 'Submitted' : 'Entered'}
      </span>
    </div>

${this.sponsorshipHTML(ch)}

    ${ch.user_entry && ['entered', 'submitted'].includes(ch.user_entry.status)
      && ch.status === 'open'
      && ch.ends_at
      && new Date(ch.ends_at).getTime() > Date.now() ? `
      <div style="display:flex;flex-direction:column;gap:var(--space-3);">
        <div class="input-group">
          <label class="input-label" for="arena-submission-url">
            Project / Evidence Link
          </label>
          <input
            class="input"
            type="url"
            id="arena-submission-url"
            maxlength="2000"
            placeholder="https://..."
            value="${this.escapeHTML(ch.user_entry.achievement_proof_urls || '')}"
          />
        </div>

        <div class="input-group">
          <label class="input-label" for="arena-submission-description">
            Describe Your Work
          </label>
          <textarea
            class="input"
            id="arena-submission-description"
            rows="5"
            maxlength="5000"
            placeholder="Explain what you built, accomplished, or demonstrated..."
            style="resize:vertical;font-family:var(--font-body);"
          >${this.escapeHTML(ch.user_entry.proof_description || '')}</textarea>
        </div>

        <button
          type="button"
          class="btn btn-primary btn-full"
          id="btn-submit-arena-evidence"
        >
          ${ch.user_entry.status === 'submitted'
            ? 'Update Submission'
            : 'Submit Your Work'}
        </button>

        <p style="font-size:var(--text-xs);color:var(--color-text-muted);
          line-height:1.6;">
          You can update your submission before the challenge deadline.
        </p>
      </div>
    ` : ''}
  </section>
` : canShowEntry ? `
  <button
    class="btn ${canEnter ? 'btn-primary' : 'btn-ghost'} btn-full btn-enter-challenge-detail"
    data-challenge-id="${this.escapeHTML(ch.id)}"
    data-entry-fee="${Number(ch.entry_fee || 0)}"
    ${isFull ? 'disabled' : ''}
  >
    ${isFull
      ? 'Challenge Full'
      : 'Enter — ' + this.formatChallengeMoney(ch.entry_fee, ch.currency_code)}
  </button>
` : ''}

      ${ch.is_creator ? `
        <section
          id="arena-judging-admin"
          class="card"
          style="margin-top:var(--space-4);padding:var(--space-4);"
        >
          <div style="margin-bottom:var(--space-4);">
            <p style="font-size:var(--text-xs);color:var(--color-gold);
              text-transform:uppercase;letter-spacing:.08em;font-weight:600;">
              Judging administration
            </p>
            <h3 style="font-size:var(--text-lg);margin-top:5px;">
              Configure your judging panel
            </h3>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              line-height:1.6;margin-top:5px;">
              Establish the evaluation rules and appoint the people
              responsible for assessing submissions.
            </p>
          </div>

          <div id="arena-judging-config-form">
            <div class="form-group">
              <label class="input-label">Judging arrangement</label>
              <select id="arena-judging-mode" class="input">
                <option value="creator_only">Creator judges alone</option>
                <option value="invited_panel">Independent judging panel</option>
                <option value="creator_and_panel">Creator + judging panel</option>
                <option value="aurum_assigned">AURUM-appointed judges</option>
                <option value="hybrid">Hybrid judging</option>
              </select>
            </div>

            <div class="form-group">
              <label class="input-label">Evaluation method</label>
              <select id="arena-evaluation-method" class="input">
                <option value="rubric">Criteria-based scoring</option>
                <option value="practical">Practical evaluation</option>
                <option value="rubric_and_practical">Rubric + practical evaluation</option>
              </select>
            </div>

            <div class="form-group">
              <label class="input-label">Result determination</label>
              <select id="arena-scoring-method" class="input">
                <option value="weighted_average">Weighted average</option>
                <option value="consensus">Panel consensus</option>
                <option value="lead_judge_decision">Lead judge decision</option>
              </select>
            </div>

            <div class="form-group">
              <label class="input-label">Individual scoring scale</label>
              <select id="arena-score-scale" class="input">
                <option value="100">0–100</option>
                <option value="10">0–10</option>
              </select>
            </div>

            <div class="form-group">
              <label class="input-label">Tie-breaking procedure</label>
              <select id="arena-tie-break" class="input">
                <option value="lead_judge_review">Lead judge review</option>
                <option value="additional_panel_review">Additional panel review</option>
                <option value="creator_review">Creator review</option>
              </select>
            </div>

            <div class="form-group">
              <label class="input-label">Judging criteria and weights</label>
              <textarea
                id="arena-judging-criteria"
                class="input"
                rows="5"
                maxlength="5000"
                placeholder="Code quality | 40 | Quality and maintainability&#10;Functionality | 35 | Meets the challenge requirements&#10;Creativity | 25 | Originality and problem-solving"
              ></textarea>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);
                line-height:1.6;margin-top:5px;">
                One criterion per line: Name | Weight | Description.
                Weights must total 100%.
              </p>
            </div>

            <label style="display:flex;align-items:center;gap:9px;
              font-size:var(--text-sm);margin:12px 0;">
              <input type="checkbox" id="arena-disclose-judges" checked>
              Disclose judges to participants
            </label>

            <label style="display:flex;align-items:center;gap:9px;
              font-size:var(--text-sm);margin:12px 0;">
              <input type="checkbox" id="arena-disclose-individual-scores">
              Publish individual judge scores after finalization
            </label>

            <button type="button" class="btn btn-primary btn-full"
              id="btn-save-arena-judging-config">
              Save judging framework
            </button>
          </div>

          <div style="height:1px;background:var(--color-border);
            margin:var(--space-5) 0;"></div>

          <div>
            <h3 style="font-size:var(--text-base);">
              Appoint judges
            </h3>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              line-height:1.6;margin-top:5px;">
              Invite AURUM members or qualified external professionals.
              External judges must pass AURUM identity and professional
              verification before receiving judging access.
            </p>

            <div id="arena-judge-invitation-form"
              style="margin-top:var(--space-3);">

              <div class="form-group">
                <label class="input-label">Judge's full name</label>
                <input id="arena-judge-name" class="input"
                  maxlength="120" placeholder="Full name">
              </div>

              <div class="form-group">
                <label class="input-label">Email address</label>
                <input id="arena-judge-email" type="email"
                  class="input" maxlength="254"
                  placeholder="judge@example.com">
              </div>

              <div class="form-group">
                <label class="input-label">
                  Professional profile URL
                </label>
                <input id="arena-judge-profile" type="url"
                  class="input" maxlength="1000"
                  placeholder="LinkedIn, company profile or portfolio">
              </div>

              <div class="form-group">
                <label class="input-label">
                  Professional background
                </label>
                <textarea id="arena-judge-summary" class="input"
                  rows="3" maxlength="1000"
                  placeholder="Describe the person's relevant experience and expertise..."></textarea>
              </div>

              <div class="form-group">
                <label class="input-label">Panel responsibility</label>
                <select id="arena-judge-role" class="input">
                  <option value="judge">Panel judge</option>
                  <option value="lead_judge">Lead judge</option>
                </select>
              </div>

              <button type="button" class="btn btn-outline btn-full"
                id="btn-invite-arena-judge">
                Send judge invitation
              </button>
            </div>

            <div id="arena-judge-invitation-token"
              style="display:none;margin-top:var(--space-3);">
            </div>
          </div>

          <div style="height:1px;background:var(--color-border);
            margin:var(--space-5) 0;"></div>

          <div>
            <div style="display:flex;justify-content:space-between;
              align-items:center;gap:10px;">
              <h3 style="font-size:var(--text-base);">
                Appointed judging panel
              </h3>
              <button type="button" class="btn btn-ghost btn-sm"
                id="btn-refresh-arena-judges">
                Refresh
              </button>
            </div>

            <div id="arena-judges-list"
              style="margin-top:var(--space-3);">
              <p style="font-size:var(--text-xs);
                color:var(--color-text-muted);">
                Loading appointed judges...
              </p>
            </div>
          </div>
        </section>
      ` : ''}

      ${ch.is_creator ? `
        <section
          id="arena-creator-submissions"
          class="card"
          style="margin-top:var(--space-4);padding:var(--space-4);"
        >
          <div style="display:flex;justify-content:space-between;
            align-items:center;gap:var(--space-3);flex-wrap:wrap;">
            <div>
              <p style="font-size:var(--text-xs);color:var(--color-gold);
                text-transform:uppercase;letter-spacing:.08em;font-weight:600;">
                Challenge submissions
              </p>
              <p style="font-size:var(--text-sm);color:var(--color-text-muted);
                margin-top:4px;">
                Review participant entries and submitted evidence.
              </p>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              id="btn-refresh-arena-submissions"
            >Refresh</button>
          </div>

          <div id="arena-creator-submissions-content"
            style="margin-top:var(--space-4);">
            <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
              Loading submissions...
            </p>
          </div>
        </section>
      ` : ''}
    `;
  },

	  bindCreatorJudgeEvents(ch) {
    const saveButton = document.getElementById(
      'btn-save-arena-judging-config'
    );

    const inviteButton = document.getElementById(
      'btn-invite-arena-judge'
    );

    const refreshButton = document.getElementById(
      'btn-refresh-arena-judges'
    );

    saveButton?.addEventListener('click', async () => {
      const criteriaText = document.getElementById(
        'arena-judging-criteria'
      ).value.trim();

      const criteria = criteriaText.split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
          const parts = line.split('|').map(value => value.trim());

          return {
            name: parts[0],
            weight: Number(parts[1]),
            description: parts.slice(2).join(' | '),
          };
        });

      if (
        criteria.length < 1 ||
        criteria.length > 12 ||
        criteria.some(item =>
          !item.name ||
          !Number.isInteger(item.weight) ||
          item.weight < 1 ||
          item.weight > 100
        ) ||
        criteria.reduce((total, item) => total + item.weight, 0) !== 100
      ) {
        AURUM.showToast(
          'Provide 1–12 valid criteria whose weights total 100%.',
          'error'
        );
        return;
      }

      const payload = {
        judging_mode: document.getElementById(
          'arena-judging-mode'
        ).value,

        evaluation_method: document.getElementById(
          'arena-evaluation-method'
        ).value,

        scoring_method: document.getElementById(
          'arena-scoring-method'
        ).value,

        score_scale: Number(document.getElementById(
          'arena-score-scale'
        ).value),

        tie_break_method: document.getElementById(
          'arena-tie-break'
        ).value,

        criteria,

        disclose_judges: document.getElementById(
          'arena-disclose-judges'
        ).checked,

        disclose_individual_scores: document.getElementById(
          'arena-disclose-individual-scores'
        ).checked,
      };

      saveButton.disabled = true;
      saveButton.textContent = 'Saving framework...';

      try {
        await AURUM.ArenaAPI.saveJudgingConfig(ch.id, payload);

        AURUM.showToast('Judging framework saved.', 'success');

        await this.loadCreatorJudges(ch.id, ch.status);
      } catch (error) {
        AURUM.showToast(
          error.message || 'Could not save judging framework.',
          'error'
        );
      } finally {
        saveButton.disabled = false;
        saveButton.textContent = 'Save judging framework';
      }
    });

    inviteButton?.addEventListener('click', async () => {
      const payload = {
        display_name: document.getElementById(
          'arena-judge-name'
        ).value.trim(),

        email: document.getElementById(
          'arena-judge-email'
        ).value.trim(),

        professional_profile_url: document.getElementById(
          'arena-judge-profile'
        ).value.trim(),

        professional_summary: document.getElementById(
          'arena-judge-summary'
        ).value.trim(),

        judge_role: document.getElementById(
          'arena-judge-role'
        ).value,
      };

      if (!payload.display_name || !payload.email) {
        AURUM.showToast(
          'Provide the judge name and email address.',
          'error'
        );
        return;
      }

      inviteButton.disabled = true;
      inviteButton.textContent = 'Creating invitation...';

      try {
        const result = await AURUM.ArenaAPI.inviteChallengeJudge(
          ch.id,
          payload
        );

        const tokenPanel = document.getElementById(
          'arena-judge-invitation-token'
        );

        tokenPanel.style.display = 'block';
        tokenPanel.innerHTML = `
          <div style="padding:var(--space-3);
            border:1px solid var(--color-border-gold);
            border-radius:var(--radius-md);
            background:var(--color-surface-2);">

            <p style="font-size:var(--text-sm);font-weight:600;
              color:var(--color-gold);">
              Invitation created
            </p>

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin:7px 0;">
              Share this one-time invitation token securely with the judge.
              It will not be displayed again after this.
            </p>

            <code id="arena-judge-token-value"
              style="display:block;overflow-wrap:anywhere;
              padding:10px;background:var(--color-surface);
              border-radius:6px;font-size:var(--text-xs);">
              ${this.escapeHTML(result.invitation_token)}
            </code>

            <button type="button" class="btn btn-outline btn-sm"
              id="btn-copy-arena-judge-token"
              style="margin-top:10px;">
              Copy invitation token
            </button>

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin-top:8px;">
              Expires: ${this.escapeHTML(
                new Date(result.expires_at).toLocaleString()
              )}
            </p>
          </div>
        `;

        document.getElementById(
          'btn-copy-arena-judge-token'
        )?.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(result.invitation_token);
            AURUM.showToast('Invitation token copied.', 'success');
          } catch {
            AURUM.showToast(
              'Copy unavailable. Select and copy the token manually.',
              'error'
            );
          }
        });

        document.getElementById('arena-judge-name').value = '';
        document.getElementById('arena-judge-email').value = '';
        document.getElementById('arena-judge-profile').value = '';
        document.getElementById('arena-judge-summary').value = '';

        await this.loadCreatorJudges(ch.id, ch.status);

        AURUM.showToast('Judge invitation created.', 'success');
      } catch (error) {
        AURUM.showToast(
          error.message || 'Could not invite this judge.',
          'error'
        );
      } finally {
        inviteButton.disabled = false;
        inviteButton.textContent = 'Send judge invitation';
      }
    });

    refreshButton?.addEventListener('click', () => {
      this.loadCreatorJudges(ch.id, ch.status);
    });

    document.getElementById('arena-judges-list')
      ?.addEventListener('click', async event => {
        const button = event.target.closest('[data-revoke-judge]');
        if (!button) return;

        const judgeId = button.dataset.revokeJudge;

        if (!confirm('Revoke this judge appointment?')) return;

        button.disabled = true;

        try {
          await AURUM.ArenaAPI.revokeChallengeJudge(ch.id, judgeId);

          AURUM.showToast('Judge appointment revoked.', 'success');

          await this.loadCreatorJudges(ch.id, ch.status);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not revoke judge appointment.',
            'error'
          );
          button.disabled = false;
        }
      });
  },

  async loadCreatorJudges(challengeId, challengeStatus) {
    const list = document.getElementById('arena-judges-list');
    if (!list) return;

    list.innerHTML = `
      <p style="font-size:var(--text-xs);
        color:var(--color-text-muted);">
        Loading judging configuration and appointments...
      </p>
    `;

    try {
      const [configData, judgeData] = await Promise.all([
        AURUM.ArenaAPI.getJudgingConfig(challengeId),
        AURUM.ArenaAPI.getChallengeJudges(challengeId),
      ]);

      const config = configData.config || {};
      const judges = judgeData.judges || [];

      const fields = {
        'arena-judging-mode': config.judging_mode,
        'arena-evaluation-method': config.evaluation_method,
        'arena-scoring-method': config.scoring_method,
        'arena-score-scale': String(config.score_scale || 100),
        'arena-tie-break': config.tie_break_method,
      };

      Object.entries(fields).forEach(([id, value]) => {
        const field = document.getElementById(id);
        if (field && value) field.value = value;
      });

      document.getElementById('arena-disclose-judges').checked =
        config.disclose_judges !== false;

      document.getElementById(
        'arena-disclose-individual-scores'
      ).checked = Boolean(config.disclose_individual_scores);

      document.getElementById('arena-judging-criteria').value =
        (config.criteria || []).map(item =>
          `${item.name} | ${item.weight} | ${item.description || ''}`
        ).join('\n');

      const locked = Boolean(config.locked);
      const isDraft = challengeStatus === 'draft';

      document.querySelectorAll(
        '#arena-judging-config-form input, ' +
        '#arena-judging-config-form select, ' +
        '#arena-judging-config-form textarea, ' +
        '#btn-save-arena-judging-config'
      ).forEach(field => {
        field.disabled = locked || !isDraft;
      });

      const modeAllowsInvites = [
        'invited_panel',
        'creator_and_panel',
        'hybrid',
      ].includes(config.judging_mode);

      const inviteForm = document.getElementById(
        'arena-judge-invitation-form'
      );

      inviteForm.querySelectorAll('input, textarea, select, button')
        .forEach(field => {
          field.disabled = locked || !isDraft || !modeAllowsInvites;
        });

      if (!modeAllowsInvites) {
        inviteForm.insertAdjacentHTML('beforeend', `
          <p style="font-size:var(--text-xs);color:var(--color-warning);
            margin-top:10px;">
            Save a panel-based judging arrangement before appointing
            additional judges.
          </p>
        `);
      }

      if (!judges.length) {
        list.innerHTML = `
          <div style="padding:var(--space-4);text-align:center;
            border:1px dashed var(--color-border);
            border-radius:var(--radius-md);">
            <p style="font-size:var(--text-sm);">
              No judges appointed yet.
            </p>
            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin-top:5px;">
              Your appointed judges will appear here.
            </p>
          </div>
        `;
        return;
      }

      const statusLabel = value => ({
        pending: 'Invitation pending',
        accepted: 'Accepted',
        declined: 'Declined',
        revoked: 'Revoked',
        expired: 'Expired',
        verified: 'Identity verified',
        rejected: 'Verification rejected',
        not_required: 'Verification not required',
      }[value] || value || 'Unknown');

      list.innerHTML = judges.map(judge => {
        const active = ['pending', 'accepted'].includes(
          judge.invitation_status
        );

        const profile = judge.professional_profile_url || '';

        return `
          <article style="padding:var(--space-3);
            border:1px solid var(--color-border);
            border-radius:var(--radius-md);
            margin-bottom:var(--space-2);">

            <div style="display:flex;justify-content:space-between;
              align-items:flex-start;gap:10px;flex-wrap:wrap;">

              <div style="min-width:0;flex:1;">
                <p style="font-size:var(--text-sm);font-weight:600;">
                  ${this.escapeHTML(judge.display_name)}
                </p>

                <p style="font-size:var(--text-xs);
                  color:var(--color-text-muted);margin-top:4px;">
                  ${this.escapeHTML(judge.email)}
                </p>

                <p style="font-size:var(--text-xs);
                  color:var(--color-gold);margin-top:5px;">
                  ${judge.judge_role === 'lead_judge'
                    ? 'Lead judge'
                    : 'Panel judge'}
                  · ${judge.identity_type === 'external'
                    ? 'External professional'
                    : 'AURUM member'}
                </p>

                ${profile ? `
                  <a href="${this.escapeHTML(profile)}"
                    target="_blank" rel="noopener noreferrer"
                    style="display:inline-block;font-size:var(--text-xs);
                    color:var(--color-gold);margin-top:6px;">
                    Professional profile ↗
                  </a>
                ` : ''}

                <p style="font-size:var(--text-xs);
                  color:var(--color-text-muted);margin-top:7px;">
                  Invitation: ${this.escapeHTML(
                    statusLabel(judge.invitation_status)
                  )}
                </p>

                <p style="font-size:var(--text-xs);
                  color:var(--color-text-muted);margin-top:4px;">
                  Verification: ${this.escapeHTML(
                    statusLabel(judge.verification_status)
                  )}
                </p>
              </div>

              ${active && isDraft ? `
                <button type="button" class="btn btn-ghost btn-sm"
                  data-revoke-judge="${this.escapeHTML(judge.id)}">
                  Revoke
                </button>
              ` : ''}
            </div>

            ${judge.professional_summary ? `
              <p style="font-size:var(--text-xs);line-height:1.6;
                color:var(--color-text-muted);margin-top:10px;">
                ${this.escapeHTML(judge.professional_summary)}
              </p>
            ` : ''}

            ${judge.identity_type === 'external' &&
              judge.invitation_status === 'accepted' &&
              judge.verification_status !== 'verified' ? `
                <p style="font-size:var(--text-xs);
                  color:var(--color-warning);margin-top:10px;">
                  This external judge cannot access the judging workspace
                  until AURUM completes professional identity verification.
                </p>
              ` : ''}
          </article>
        `;
      }).join('');

    } catch (error) {
      list.innerHTML = `
        <p style="font-size:var(--text-xs);color:var(--color-danger);">
          Could not load judging appointments.
        </p>
      `;
      AURUM.showToast(
        error.message || 'Could not load judging configuration.',
        'error'
      );
    }
  },

  async loadCreatorSubmissions(challengeId) {
    const panel = document.getElementById(
      'arena-creator-submissions-content'
    );

    if (!panel) return;

    panel.innerHTML = `
      <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
        Loading submissions...
      </p>
    `;

    try {
      const data = await AURUM.ArenaAPI.getChallengeSubmissions(
        challengeId
      );

      const submissions = data.submissions || [];

      const submittedCount = Number(data.submitted_count || 0);
      const pendingCount = Number(data.pending_count || 0);

      const statusLabel = status => {
        if (status === 'entered') return 'Not submitted';
        if (status === 'submitted') return 'Submitted';
        if (status === 'verified') return 'Verified';
        if (status === 'disqualified') return 'Disqualified';
        if (status === 'won') return 'Winner';
        return 'Participant';
      };

      const formatDate = value => {
        if (!value) return 'Not available';

        const date = new Date(value);

        return Number.isNaN(date.getTime())
          ? 'Not available'
          : date.toLocaleString();
      };

      const safeEvidenceLink = value => {
        if (!value) return '';

        try {
          const url = new URL(value);

          if (!['http:', 'https:'].includes(url.protocol)) {
            return '';
          }

          return `
            <a
              href="${this.escapeHTML(url.href)}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-outline btn-sm"
              style="display:inline-flex;margin-top:var(--space-2);"
            >
              Open evidence ↗
            </a>
          `;
        } catch {
          return '';
        }
      };

      panel.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;
          gap:var(--space-2);margin-bottom:var(--space-4);">
          <div style="padding:var(--space-3);
            background:var(--color-surface-2);
            border-radius:var(--radius-md);">
            <p style="font-size:var(--text-xl);color:var(--color-gold);
              font-weight:600;">${submittedCount}</p>
            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);">Submitted</p>
          </div>

          <div style="padding:var(--space-3);
            background:var(--color-surface-2);
            border-radius:var(--radius-md);">
            <p style="font-size:var(--text-xl);color:var(--color-text);
              font-weight:600;">${pendingCount}</p>
            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);">Awaiting submission</p>
          </div>
        </div>

        ${submissions.length ? submissions.map(entry => {
          const name = entry.display_name || entry.username || 'AURUM Member';
          const username = entry.username
            ? `@${entry.username}`
            : '';

          return `
            <article style="
              padding:var(--space-3);
              margin-bottom:var(--space-2);
              border:1px solid var(--color-border);
              border-radius:var(--radius-md);
              background:var(--color-surface-2);
            ">
                            <div style="
                display:flex;
                align-items:center;
                flex-wrap:wrap;
                gap:var(--space-3);
                min-width:0;
              ">
                ${entry.avatar_url ? `
                  <img
                    src="${this.escapeHTML(entry.avatar_url)}"
                    alt=""
                    loading="lazy"
                    style="width:42px;height:42px;border-radius:50%;
                      object-fit:cover;"
                  />
                ` : `
                  <div style="width:42px;height:42px;border-radius:50%;
                    display:flex;align-items:center;justify-content:center;
                    background:var(--color-surface);
                    color:var(--color-gold);font-weight:600;">
                    ${this.escapeHTML(name.charAt(0).toUpperCase())}
                  </div>
                `}

                <div style="flex:1;min-width:0;">
                  <p style="font-size:var(--text-sm);font-weight:600;
                    color:var(--color-text);">
                    ${this.escapeHTML(name)}
                  </p>
                                    <a
                    href="/app.html?profile=${encodeURIComponent(username)}"
                    target="_blank"
                    rel="noopener"
                    style="font-size:var(--text-xs);
                      color:var(--color-gold);
                      text-decoration:none;">
                    @${this.escapeHTML(username)} · View Passport ↗
                  </a>
                </div>

                <span class="badge ${
                  entry.status === 'submitted'
                    ? 'badge-gold'
                    : 'badge-muted'
                }">
                  ${this.escapeHTML(statusLabel(entry.status))}
                </span>
              </div>

              <div style="margin-top:var(--space-3);
                font-size:var(--text-xs);color:var(--color-text-muted);">
                Entered: ${this.escapeHTML(formatDate(entry.entered_at))}
                ${entry.submitted_at ? `
                  <br>Submitted: ${this.escapeHTML(formatDate(entry.submitted_at))}
                ` : ''}
              </div>

              ${entry.status !== 'entered' ? `
                <details style="margin-top:var(--space-3);">
                  <summary style="cursor:pointer;color:var(--color-gold);
                    font-size:var(--text-sm);font-weight:600;">
                    View submission
                  </summary>

                  <div style="margin-top:var(--space-3);">
                    <p style="font-size:var(--text-xs);
                      color:var(--color-text-muted);
                      text-transform:uppercase;letter-spacing:.06em;">
                      Participant's description
                    </p>

                    <p style="font-size:var(--text-sm);
                      color:var(--color-text);line-height:1.7;
                      white-space:pre-wrap;overflow-wrap:anywhere;
                      margin-top:var(--space-2);">
                      ${this.escapeHTML(
                        entry.proof_description || 'No description provided.'
                      )}
                    </p>

                    ${safeEvidenceLink(entry.achievement_proof_urls)}
                  </div>
                </details>
              ` : ''}
            </article>
          `;
        }).join('') : `
          <p style="font-size:var(--text-sm);
            color:var(--color-text-muted);text-align:center;
            padding:var(--space-4);">
            Nobody has entered this challenge yet.
          </p>
        `}
      `;
    } catch (err) {
      panel.innerHTML = `
        <p style="font-size:var(--text-sm);color:var(--color-danger);">
          Could not load submissions. Please try again.
        </p>
      `;
    }
  },

	
  async loadJudgingWorkspace(challengeId, isCreator = false) {
    const content = document.getElementById('challenge-detail-content');
    if (!content) return;

    document.getElementById('arena-judging-workspace')?.remove();

    const section = document.createElement('section');
    section.id = 'arena-judging-workspace';
    section.className = 'card';
    section.style.cssText = 'margin-top:var(--space-4);padding:var(--space-4);';
    section.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;">
        <div style="width:42px;height:42px;border-radius:12px;
          display:grid;place-items:center;background:var(--color-surface-2);
          color:var(--color-gold);font-size:20px;">⚖</div>
        <div>
          <p style="font-size:var(--text-xs);text-transform:uppercase;
            letter-spacing:.08em;color:var(--color-gold);font-weight:600;">
            Judging workspace
          </p>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
            Secure evaluation area for the appointed judging team.
          </p>
        </div>
      </div>
      <div id="arena-judging-workspace-body" style="margin-top:var(--space-4);">
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
          Checking judging access...
        </p>
      </div>
    `;

    content.appendChild(section);

    const body = section.querySelector('#arena-judging-workspace-body');

    try {
            const workspaceData =
        await AURUM.ArenaAPI.getJudgingWorkspace(challengeId);

      const workspace = workspaceData.workspace;
      const config = workspaceData.config || {};

      const criteria = Array.isArray(config.criteria)
        ? config.criteria
        : (() => {
            try {
              return JSON.parse(config.criteria_json || '[]');
            } catch {
              return [];
            }
          })();

      if (!workspace) {
        if (!isCreator) {
          section.remove();
          return;
        }

        body.innerHTML = `
          <div style="padding:var(--space-3);border-radius:var(--radius-md);
            background:var(--color-surface-2);">
            <p style="font-size:var(--text-sm);font-weight:600;
              color:var(--color-text);">Workspace not opened yet</p>
            <p style="font-size:var(--text-xs);line-height:1.6;
              color:var(--color-text-muted);margin-top:6px;">
              Once the submission deadline has passed and all appointed
              judges have accepted and completed required verification,
              you can open the private evaluation room.
            </p>
            <button type="button" id="btn-open-judging-workspace"
              class="btn btn-primary btn-full" style="margin-top:var(--space-3);">
              Open judging workspace
            </button>
          </div>
        `;

        body.querySelector('#btn-open-judging-workspace')
          ?.addEventListener('click', async event => {
            const button = event.currentTarget;
            button.disabled = true;
            button.textContent = 'Opening workspace...';

            try {
              await AURUM.ArenaAPI.openJudgingWorkspace(challengeId);
              AURUM.showToast('Judging workspace opened.', 'default');
              await this.loadJudgingWorkspace(challengeId, true);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not open judging workspace.',
                'error'
              );
              button.disabled = false;
              button.textContent = 'Open judging workspace';
            }
          });

        return;
      }

      if (workspace.status !== 'open') {
        body.innerHTML = `
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
            This judging workspace is ${this.escapeHTML(workspace.status)}.
            Evaluation is currently unavailable.
          </p>
        `;
        return;
      }

            const submissions = workspaceData.submissions || [];
      const progress = workspaceData.progress || {};
      const judgeConflictStatus = workspaceData.judge_conflict_status;
      const judgeIsRecused =
        workspaceData.role === 'judge' &&
        judgeConflictStatus === 'recused';
	  const scoreLock = workspaceData.score_lock || null;
      const totalSubmissions = submissions.length;
      const allScoresSubmitted =
        totalSubmissions > 0 &&
        Number(progress.evaluated_entries || 0) === totalSubmissions;
		
      body.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));
          gap:var(--space-2);margin-bottom:var(--space-4);">
          <div style="padding:var(--space-3);border-radius:var(--radius-md);
            background:var(--color-surface-2);">
            <p style="font-size:var(--text-xl);font-weight:600;
              color:var(--color-gold);">${Number(progress.evaluated_entries || 0)}</p>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
              Evaluated by you
            </p>
          </div>
          <div style="padding:var(--space-3);border-radius:var(--radius-md);
            background:var(--color-surface-2);">
            <p style="font-size:var(--text-xl);font-weight:600;
              color:var(--color-text);">${submissions.length}</p>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
              Submitted entries
            </p>
          </div>
                </div>

        <div style="padding:var(--space-3);margin-bottom:var(--space-4);
          border:1px solid var(--color-border);border-radius:var(--radius-md);
          background:var(--color-surface-2);">
          <p style="font-size:var(--text-xs);text-transform:uppercase;
            letter-spacing:.06em;color:var(--color-gold);font-weight:600;">
            Official evaluation framework
          </p>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
            gap:var(--space-3);margin-top:12px;">
            <div>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
                Evaluation method
              </p>
              <p style="font-size:var(--text-sm);font-weight:600;margin-top:4px;">
                ${this.escapeHTML({
                  rubric: 'Criteria-based scoring',
                  practical: 'Practical evaluation',
                  rubric_and_practical: 'Rubric + practical'
                }[config.evaluation_method] || 'Criteria-based scoring')}
              </p>
            </div>

            <div>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
                Result method
              </p>
              <p style="font-size:var(--text-sm);font-weight:600;margin-top:4px;">
                ${this.escapeHTML({
                  weighted_average: 'Weighted average',
                  consensus: 'Panel consensus',
                  lead_judge_decision: 'Lead judge decision'
                }[config.scoring_method] || 'Weighted average')}
              </p>
            </div>

            <div>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
                Individual score scale
              </p>
              <p style="font-size:var(--text-sm);font-weight:600;margin-top:4px;">
                0–${Number(config.score_scale || 100)}
              </p>
            </div>
          </div>

          <p style="font-size:var(--text-xs);line-height:1.6;
            color:var(--color-text-muted);margin-top:12px;">
            Evaluate every submission independently using the published
            criteria. Your individual scores remain private until the
            authorized result-finalization process.
          </p>
        </div>

                ${workspaceData.role === 'judge' ? (
          judgeIsRecused ? `
            <div style="padding:var(--space-3);margin-bottom:var(--space-4);
              border:1px solid var(--color-warning);
              border-radius:var(--radius-md);
              background:var(--color-surface-2);">
              <p style="font-size:var(--text-sm);font-weight:600;
                color:var(--color-warning);">
                You are recused from this judging panel
              </p>
              <p style="font-size:var(--text-xs);line-height:1.6;
                color:var(--color-text-muted);margin-top:6px;">
                Your conflict declaration has been recorded. You can review
                the workspace, but cannot submit evaluations. Reinstatement
                requires review by the challenge creator or an authorized
                administrator.
              </p>
            </div>
          ` : `
            <div style="padding:var(--space-3);border:1px solid var(--color-border);
              border-radius:var(--radius-md);margin-bottom:var(--space-4);">
              <p style="font-size:var(--text-sm);font-weight:600;">
                Conflict of interest declaration
              </p>
              <p style="font-size:var(--text-xs);color:var(--color-text-muted);
                margin:6px 0 12px;">
                Declare any personal, professional or financial connection
                that could affect your impartiality.
              </p>
              ${judgeConflictStatus === 'clear' ? `
                <p style="font-size:var(--text-xs);color:var(--color-success);
                  margin-bottom:10px;">
                  ✓ You have declared no conflict of interest.
                </p>
                <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
                  If a conflict arises, contact the challenge creator or
                  an authorized administrator for review.
                </p>
              ` : `
                <textarea id="arena-conflict-details" class="input" rows="2"
                  maxlength="1000"
                  placeholder="Explain a conflict, if applicable..."></textarea>
                <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-outline btn-sm"
                    id="btn-declare-clear">No conflict</button>
                  <button type="button" class="btn btn-ghost btn-sm"
                    id="btn-declare-conflict">Declare conflict</button>
                </div>
              `}
            </div>
          `
        ) : ''}

        <div style="display:flex;align-items:center;justify-content:space-between;
          gap:10px;margin-bottom:var(--space-3);">
          <h4 style="font-size:var(--text-sm);font-weight:600;">
            Submissions for evaluation
          </h4>
          <span style="font-size:var(--text-xs);color:var(--color-text-muted);">
            Independent scoring
          </span>
        </div>

		        ${!judgeIsRecused && !scoreLock?.locked ? `
          <div style="padding:var(--space-3);margin-bottom:var(--space-3);
            border:1px solid var(--color-border);border-radius:var(--radius-md);">
            <p style="font-size:var(--text-sm);font-weight:600;">
              Finalize your independent evaluation
            </p>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              margin:6px 0 12px;">
              ${Number(progress.evaluated_entries || 0)} of
              ${totalSubmissions} submissions evaluated.
              Locking permanently finalizes your scores.
            </p>
            <button type="button" id="btn-lock-judge-scores"
              class="btn btn-primary btn-full"
              ${allScoresSubmitted ? '' : 'disabled'}>
              Lock my scores
            </button>
          </div>
        ` : scoreLock?.locked ? `
          <div style="padding:var(--space-3);margin-bottom:var(--space-3);
            border-radius:var(--radius-md);background:var(--color-surface-2);">
            <p style="font-size:var(--text-sm);font-weight:600;">
              Your scores are locked
            </p>
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
              Your ${Number(scoreLock.score_count)} independent evaluations
              have been finalized.
            </p>
          </div>
                ` : ''}

        ${scoreLock?.locked && !judgeIsRecused ? `
          <div style="padding:var(--space-3);margin-bottom:var(--space-3);
            border:1px solid var(--color-border-gold);
            border-radius:var(--radius-md);">
            <p style="font-size:var(--text-sm);font-weight:600;">
              Tie-break decision
            </p>
            <p style="font-size:var(--text-xs);line-height:1.6;
              color:var(--color-text-muted);margin:6px 0 12px;">
              If the official results identify a tie, select the winning
              submission according to the configured tie-break procedure.
              The server will only accept a submission that is actually tied.
            </p>

            <select id="arena-tie-break-entry" class="input">
              <option value="">Select tied submission</option>
              ${submissions.map(entry => `
                <option value="${this.escapeHTML(entry.entry_id)}">
                  ${this.escapeHTML(entry.display_name || entry.username || 'Participant')}
                </option>
              `).join('')}
            </select>

            <button type="button" id="btn-submit-arena-tie-break"
              class="btn btn-outline btn-full" style="margin-top:10px;">
              Submit tie-break decision
            </button>
          </div>
        ` : ''}

		        ${config.scoring_method === 'consensus' && scoreLock?.locked &&
          !judgeIsRecused ? `
          <section style="padding:var(--space-3);
            margin-bottom:var(--space-4);
            border:1px solid var(--color-border-gold);
            border-radius:var(--radius-md);">
            <h4 style="font-size:var(--text-sm);font-weight:600;">
              Consensus reconciliation
            </h4>
            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin:6px 0 12px;">
              Where independent scores differ, judges must submit
              separate consensus proposals. Original scores remain locked.
            </p>

            ${submissions.filter(entry => entry.consensus?.required)
              .map(entry => `
                <div style="padding:12px 0;
                  border-top:1px solid var(--color-border);">
                  <p style="font-size:var(--text-sm);font-weight:600;">
                    ${this.escapeHTML(entry.display_name || entry.username || 'Participant')}
                  </p>
                  <p style="font-size:var(--text-xs);
                    color:var(--color-text-muted);margin:5px 0;">
                    Round ${Number(entry.consensus.round_number || 1)}
                    · ${Number(entry.consensus.votes_received || 0)}
                    of ${Number(entry.consensus.eligible_judges || 0)}
                    proposals submitted
                    · ${this.escapeHTML(entry.consensus.round_status || 'Not started')}
                  </p>

                  ${entry.consensus.submitted_by_me ? `
                    <p style="font-size:var(--text-xs);
                      color:var(--color-success);">
                      Your proposal has been recorded for this round.
                    </p>
                  ` : `
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <input class="input arena-consensus-score"
                        type="number" min="0"
                        max="${Number(config.score_scale || 100)}"
                        step="0.01"
                        data-entry-id="${this.escapeHTML(entry.entry_id)}"
                        placeholder="Agreed score"
                        style="flex:1;min-width:120px;" />

                      <button type="button"
                        class="btn btn-outline btn-submit-consensus"
                        data-entry-id="${this.escapeHTML(entry.entry_id)}">
                        Submit proposal
                      </button>
                    </div>
                  `}
                </div>
              `).join('') || `
                <p style="font-size:var(--text-xs);
                  color:var(--color-text-muted);margin-top:10px;">
                  No unresolved score differences currently require consensus.
                </p>
              `}
          </section>
        ` : ''}

        <div id="arena-judging-entries">
          ${submissions.length ? submissions.map((entry, index) => {
            const name = entry.display_name || entry.username || 'Participant';
            const score = entry.my_score;
            const safeProof = (() => {
              if (!entry.achievement_proof_urls) return '';
              try {
                const url = new URL(entry.achievement_proof_urls);
                if (!['http:', 'https:'].includes(url.protocol)) return '';
                return `<a href="${this.escapeHTML(url.href)}" target="_blank"
                  rel="noopener noreferrer" class="btn btn-outline btn-sm">
                  View evidence ↗
                </a>`;
              } catch {
                return '';
              }
            })();

            return `
              <article style="padding:var(--space-3);margin-bottom:var(--space-3);
                border:1px solid var(--color-border);border-radius:var(--radius-md);">
                <div style="display:flex;justify-content:space-between;
                  align-items:center;gap:10px;flex-wrap:wrap;">
                  <div>
                    <p style="font-size:var(--text-sm);font-weight:600;">
                      ${index + 1}. ${this.escapeHTML(name)}
                    </p>
                    <p style="font-size:var(--text-xs);
                      color:var(--color-text-muted);">
                      Submitted ${this.escapeHTML(entry.submitted_at || 'recently')}
                    </p>
                  </div>
                  <span style="font-size:var(--text-xs);
                    color:${score ? 'var(--color-success)' : 'var(--color-text-muted)'};">
                    ${score ? `Scored: ${Number(score.score_total).toFixed(2)}` : 'Awaiting your score'}
                  </span>
                </div>

                <p style="font-size:var(--text-sm);line-height:1.6;
                  color:var(--color-text-muted);margin:12px 0;">
                  ${this.escapeHTML(entry.proof_description || 'No description provided.')}
                </p>

                ${safeProof}

                 ${judgeIsRecused ? `
                  <div style="margin-top:12px;padding:10px;
                    background:var(--color-surface-2);border-radius:8px;">
                    <p style="font-size:var(--text-xs);font-weight:600;
                      color:var(--color-warning);">
                      Evaluation unavailable — you are recused
                    </p>
                  </div>
                ` : score ? `
                  <div style="margin-top:12px;padding:10px;
                    background:var(--color-surface-2);border-radius:8px;">
                    <p style="font-size:var(--text-xs);font-weight:600;">
                      Your evaluation has been submitted
                    </p>
                    <p style="font-size:var(--text-xs);
                      color:var(--color-text-muted);margin-top:4px;">
                      Your independent score is saved and cannot be silently changed.
                    </p>
                  </div>
                ` : `
                  <details style="margin-top:var(--space-3);">
                    <summary style="cursor:pointer;font-size:var(--text-sm);
                      font-weight:600;color:var(--color-gold);">
                      Evaluate submission
                    </summary>
                    <div class="arena-score-fields" data-entry-id="${this.escapeHTML(entry.entry_id)}"
                      style="margin-top:var(--space-3);">
                      ${criteria.map((criterion, criterionIndex) => `
                        <div class="input-group" style="margin-bottom:12px;">
                          <label class="input-label">
                            ${this.escapeHTML(criterion.name)}
                            · ${Number(criterion.weight)}% weight
                          </label>
                          <input class="input arena-criterion-score"
                            type="number" min="0"
                            max="${Number(config.score_scale || 100)}"
                            step="0.1"
                            data-criterion="${this.escapeHTML(criterion.name)}"
                            placeholder="0–${Number(config.score_scale || 100)}" />
                          ${criterion.description ? `
                            <small style="color:var(--color-text-muted);">
                              ${this.escapeHTML(criterion.description)}
                            </small>
                          ` : ''}
                        </div>
                      `).join('')}

                      <div class="input-group">
                        <label class="input-label">Private judge notes</label>
                        <textarea class="input arena-private-notes" rows="2"
                          maxlength="3000"
                          placeholder="Only visible to the judging team..."></textarea>
                      </div>

                      <div class="input-group">
                        <label class="input-label">Feedback for participant</label>
                        <textarea class="input arena-participant-feedback" rows="2"
                          maxlength="2000"
                          placeholder="Constructive feedback that may be shared with the participant..."></textarea>
                      </div>

                      <button type="button" class="btn btn-primary btn-full
                        btn-submit-arena-score"
                        data-entry-id="${this.escapeHTML(entry.entry_id)}">
                        Submit independent score
                      </button>
                    </div>
                  </details>
                `}
              </article>
            `;
          }).join('') : `
            <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
              No submitted entries are available for evaluation.
            </p>
          `}
        </div>

		        ${isCreator ? `
          <section style="padding:var(--space-3);
            margin-bottom:var(--space-4);
            border:1px solid var(--color-border-gold);
            border-radius:var(--radius-md);">
            <h4 style="font-size:var(--text-sm);font-weight:600;">
              Official result review
            </h4>

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin:6px 0 12px;">
              Calculate the official result after all judging,
              consensus and tie-break requirements are satisfied.
            </p>

            <button type="button" id="btn-refresh-judging-results"
              class="btn btn-outline btn-full">
              Calculate official results
            </button>

            <div id="arena-official-results"
              style="margin-top:12px;"></div>

            <button type="button" id="btn-approve-judging-results"
              class="btn btn-primary btn-full"
              style="margin-top:12px;" disabled>
              Approve final result
            </button>
          </section>
        ` : ''}

        <div style="border-top:1px solid var(--color-border);
          margin-top:var(--space-4);padding-top:var(--space-4);">
          <h4 style="font-size:var(--text-sm);font-weight:600;margin-bottom:10px;">
            Private judge discussion
          </h4>
          <div id="arena-judge-discussion"
            style="max-height:260px;overflow:auto;margin-bottom:12px;">
            Loading discussion...
          </div>
          <textarea id="arena-judge-message" class="input" rows="2"
            maxlength="3000" placeholder="Message the judging team..."></textarea>
          <button type="button" id="btn-send-judge-message"
            class="btn btn-outline btn-full" style="margin-top:8px;">
            Send message
          </button>
        </div>
      `;

      const declare = async decision => {
        const details = body.querySelector('#arena-conflict-details')?.value || '';

        try {
          await AURUM.ArenaAPI.declareJudgeConflict(challengeId, {
            decision,
            details,
          });
          AURUM.showToast(
            decision === 'conflict'
              ? 'Conflict declared. You are recused from this challenge.'
              : 'No conflict declared.',
            'default'
          );
          await this.loadJudgingWorkspace(challengeId, isCreator);
        } catch (error) {
          AURUM.showToast(error.message || 'Could not save declaration.', 'error');
        }
      };

      body.querySelector('#btn-declare-clear')
        ?.addEventListener('click', () => declare('clear'));

      body.querySelector('#btn-declare-conflict')
        ?.addEventListener('click', () => declare('conflict'));

		      body.querySelector('#btn-lock-judge-scores')
        ?.addEventListener('click', async event => {
          const button = event.currentTarget;

          if (!confirm(
            'Lock your scores permanently? You will not be able to change them afterward.'
          )) return;

          button.disabled = true;
          button.textContent = 'Locking scores...';

          try {
            await AURUM.ArenaAPI.lockJudgeScores(challengeId);

            AURUM.showToast(
              'Your independent scores have been locked.',
              'default'
            );

            await this.loadJudgingWorkspace(challengeId, isCreator);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not lock your scores.',
              'error'
            );
            button.disabled = false;
            button.textContent = 'Lock my scores';
          }
        });

		      body.querySelector('#btn-submit-arena-tie-break')
        ?.addEventListener('click', async event => {
          const button = event.currentTarget;
          const entryId = body.querySelector(
            '#arena-tie-break-entry'
          )?.value;

          if (!entryId) {
            AURUM.showToast(
              'Select a submission first.',
              'error'
            );
            return;
          }

          if (!confirm(
            'Submit this tie-break decision? It cannot be changed afterward.'
          )) return;

          button.disabled = true;
          button.textContent = 'Submitting decision...';

          try {
            await AURUM.ArenaAPI.submitJudgingTieBreakVote(
              challengeId,
              entryId
            );

            AURUM.showToast(
              'Your tie-break decision has been recorded.',
              'default'
            );

            await this.loadJudgingWorkspace(challengeId, isCreator);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not submit tie-break decision.',
              'error'
            );

            button.disabled = false;
            button.textContent = 'Submit tie-break decision';
          }
        });

		      const refreshResultsButton = body.querySelector(
        '#btn-refresh-judging-results'
      );

      const approveResultsButton = body.querySelector(
        '#btn-approve-judging-results'
      );

      const resultsOutput = body.querySelector(
        '#arena-official-results'
      );

      let officialResultsReady = false;

      refreshResultsButton?.addEventListener('click', async () => {
        refreshResultsButton.disabled = true;
        refreshResultsButton.textContent = 'Calculating...';
        approveResultsButton.disabled = true;
        officialResultsReady = false;

        try {
          const results = await AURUM.ArenaAPI.getJudgingResults(challengeId);

          resultsOutput.replaceChildren();

          const message = document.createElement('p');
          message.style.cssText =
            'font-size:var(--text-sm);margin-bottom:10px;';

          message.textContent = results.ready
            ? 'All judging requirements are satisfied. The result is ready for your approval.'
            : results.message ||
              'The result is not ready. Resolve outstanding judging requirements.';

          resultsOutput.appendChild(message);

          if (Array.isArray(results.entries)) {
            results.entries.forEach((entry, index) => {
              const row = document.createElement('p');
              row.style.cssText =
                'font-size:var(--text-xs);padding:7px 0;' +
                'border-top:1px solid var(--color-border);';

              row.textContent =
                `${index + 1}. Entry ${entry.entry_id} · ` +
                (entry.final_score !== undefined
                  ? `Final score: ${Number(entry.final_score).toFixed(2)}`
                  : entry.consensus_required
                    ? 'Consensus required'
                    : 'Pending');

              resultsOutput.appendChild(row);
            });
          }

          if (results.winner) {
            const winner = document.createElement('p');
            winner.style.cssText =
              'font-size:var(--text-sm);font-weight:600;margin-top:10px;';

            winner.textContent =
              `Proposed winner: ${results.winner.entry_id}`;

            resultsOutput.appendChild(winner);
          }

          officialResultsReady = Boolean(results.ready);
          approveResultsButton.disabled = !officialResultsReady;
        } catch (error) {
          resultsOutput.textContent =
            error.message || 'Could not calculate official results.';
        } finally {
          refreshResultsButton.disabled = false;
          refreshResultsButton.textContent = 'Refresh official results';
        }
      });

      approveResultsButton?.addEventListener('click', async () => {
        if (!officialResultsReady) return;

        if (!confirm(
          'Approve these official judging results? This approval is permanent.'
        )) return;

        approveResultsButton.disabled = true;
        approveResultsButton.textContent = 'Approving...';

        try {
          await AURUM.ArenaAPI.approveJudgingResults(challengeId);

          AURUM.showToast(
            'Official judging results approved.',
            'default'
          );

          resultsOutput.textContent =
            'The official judging result has been approved and permanently recorded.';
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not approve judging results.',
            'error'
          );

          approveResultsButton.disabled = false;
          approveResultsButton.textContent = 'Approve final result';
        }
      });

		      body.querySelectorAll('.btn-submit-consensus')
        .forEach(button => {
          button.addEventListener('click', async () => {
            const entryId = button.dataset.entryId;

            const input = body.querySelector(
              `.arena-consensus-score[data-entry-id="${CSS.escape(entryId)}"]`
            );

            const proposedScore = Number(input?.value);

            if (
              !input?.value.trim() ||
              !Number.isFinite(proposedScore) ||
              proposedScore < 0 ||
              proposedScore > Number(config.score_scale || 100)
            ) {
              AURUM.showToast('Enter a valid consensus score.', 'error');
              return;
            }

            button.disabled = true;
            button.textContent = 'Submitting...';

            try {
              const result = await AURUM.ArenaAPI.submitJudgingConsensus(
                challengeId,
                entryId,
                proposedScore
              );

              AURUM.showToast(
                result.message || 'Consensus proposal recorded.',
                'default'
              );

              await this.loadJudgingWorkspace(challengeId, isCreator);
            } catch (error) {
              AURUM.showToast(
                error.message || 'Could not submit consensus proposal.',
                'error'
              );

              button.disabled = false;
              button.textContent = 'Submit proposal';
            }
          });
        });

      body.querySelectorAll('.btn-submit-arena-score')
        .forEach(button => {
          button.addEventListener('click', async () => {
            const entryId = button.dataset.entryId;
            const fields = body.querySelector(
              `.arena-score-fields[data-entry-id="${CSS.escape(entryId)}"]`
            );

            const criterionScores = {};
            fields.querySelectorAll('.arena-criterion-score')
              .forEach(input => {
                criterionScores[input.dataset.criterion] = Number(input.value);
              });

            if (
              Object.values(criterionScores).some(
                value => !Number.isFinite(value)
              ) ||
              Object.keys(criterionScores).length !== criteria.length ||
              [...fields.querySelectorAll('.arena-criterion-score')]
                .some(input => input.value.trim() === '')
            ) {
              AURUM.showToast('Complete every judging criterion first.', 'error');
              return;
            }

            button.disabled = true;
            button.textContent = 'Submitting...';

            try {
              await AURUM.ArenaAPI.submitJudgeScore(
                challengeId,
                entryId,
                {
                  criterion_scores: criterionScores,
                  private_notes: fields.querySelector('.arena-private-notes')?.value || '',
                  participant_feedback:
                    fields.querySelector('.arena-participant-feedback')?.value || '',
                }
              );

              AURUM.showToast('Your independent score has been submitted.', 'default');
              await this.loadJudgingWorkspace(challengeId, isCreator);
            } catch (error) {
              AURUM.showToast(error.message || 'Could not submit score.', 'error');
              button.disabled = false;
              button.textContent = 'Submit independent score';
            }
          });
        });

      const discussion = body.querySelector('#arena-judge-discussion');

      try {
        const discussionData = await AURUM.ArenaAPI.getJudgeDiscussion(challengeId);
        discussion.innerHTML = (discussionData.discussion || []).length
          ? discussionData.discussion.map(message => `
              <div style="padding:10px 0;border-bottom:1px solid var(--color-border);">
                <p style="font-size:var(--text-xs);font-weight:600;">
                  ${this.escapeHTML(message.display_name || 'Judge')}
                </p>
                <p style="font-size:var(--text-sm);line-height:1.5;margin-top:4px;">
                  ${this.escapeHTML(message.message)}
                </p>
              </div>
            `).join('')
          : `<p style="font-size:var(--text-xs);color:var(--color-text-muted);">
              No discussion yet.
            </p>`;
      } catch {
        discussion.textContent = 'Discussion is currently unavailable.';
      }

      body.querySelector('#btn-send-judge-message')
        ?.addEventListener('click', async () => {
          const input = body.querySelector('#arena-judge-message');
          const message = input.value.trim();

          if (!message) return;

          try {
            await AURUM.ArenaAPI.postJudgeDiscussion(challengeId, message);
            input.value = '';
            const updated = await AURUM.ArenaAPI.getJudgeDiscussion(challengeId);
            discussion.innerHTML = (updated.discussion || []).map(item => `
              <div style="padding:10px 0;border-bottom:1px solid var(--color-border);">
                <p style="font-size:var(--text-xs);font-weight:600;">
                  ${this.escapeHTML(item.display_name || 'Judge')}
                </p>
                <p style="font-size:var(--text-sm);margin-top:4px;">
                  ${this.escapeHTML(item.message)}
                </p>
              </div>
            `).join('');
          } catch (error) {
            AURUM.showToast(error.message || 'Could not send message.', 'error');
          }
        });
    } catch (error) {
      if (!isCreator && error.status === 403) {
        section.remove();
        return;
      }

      body.innerHTML = `
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
          ${this.escapeHTML(error.message || 'Judging workspace is not available.')}
        </p>
      `;
    }
  },
	
  bindDetailEvents(ch) {
	const refreshSubmissionsButton = document.getElementById(
      'btn-refresh-arena-submissions'
    );

    refreshSubmissionsButton?.addEventListener('click', () => {
      this.loadCreatorSubmissions(ch.id);
    });
    const editButton = document.getElementById('btn-edit-challenge');
    const editPanel = document.getElementById('challenge-edit-panel');
    const closeEditButton = document.getElementById('btn-close-challenge-edit');
    const saveEditButton = document.getElementById('btn-save-challenge-edit');
    const cancelButton = document.getElementById('btn-cancel-owned-challenge');

    editButton?.addEventListener('click', () => {
      if (!editPanel) return;

      const opening = editPanel.style.display === 'none';
      editPanel.style.display = opening ? 'block' : 'none';

      if (opening) {
        editPanel.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    });

    closeEditButton?.addEventListener('click', () => {
      editPanel.style.display = 'none';
    });

    saveEditButton?.addEventListener('click', async () => {
      const title = document.getElementById('edit-ch-title')?.value.trim();
      const startsValue = document.getElementById('edit-ch-starts')?.value;
      const endsValue = document.getElementById('edit-ch-ends')?.value;
      const maxEntriesValue = document.getElementById('edit-ch-max-entries')?.value.trim();

      if (!title) {
        AURUM.showToast('Challenge title is required.', 'error');
        return;
      }

      if (!startsValue || !endsValue) {
        AURUM.showToast('Choose the challenge start and end dates.', 'error');
        return;
      }

      const startsAt = new Date(startsValue);
      const endsAt = new Date(endsValue);

      if (
        Number.isNaN(startsAt.getTime()) ||
        Number.isNaN(endsAt.getTime()) ||
        startsAt <= new Date() ||
        endsAt <= startsAt
      ) {
        AURUM.showToast('Choose valid future challenge dates.', 'error');
        return;
      }

      const maxEntries = maxEntriesValue === ''
        ? null
        : Number(maxEntriesValue);

      if (
        maxEntries !== null &&
        (!Number.isInteger(maxEntries) || maxEntries < 1)
      ) {
        AURUM.showToast('Maximum participants must be a positive whole number.', 'error');
        return;
      }

		const editPrimarySkill =
  document.getElementById('edit-ch-primary-skill').value.trim();

const editSkillTags = [
  ...new Set(
    document.getElementById('edit-ch-skill-tags').value
      .split(',')
      .map(tag => tag.trim().toLowerCase())
      .filter(Boolean)
  )
];

if (
  editPrimarySkill.length > 80 ||
  editSkillTags.length > 8 ||
  editSkillTags.some(tag => tag.length > 40)
) {
  AURUM.showToast('Check the skill name and tags. Use up to 8 tags, maximum 40 characters each.', 'error');
  return;
}

		      const creatorRewardPercent = Number(
        document.getElementById('edit-ch-creator-reward')?.value || 0
      );

      const judgeRewardPercent = Number(
        document.getElementById('edit-ch-judge-reward')?.value || 0
      );

      if (
        !Number.isFinite(creatorRewardPercent) ||
        !Number.isFinite(judgeRewardPercent) ||
        creatorRewardPercent < 0 ||
        judgeRewardPercent < 0 ||
        creatorRewardPercent > 99.99 ||
        judgeRewardPercent > 99.99 ||
        creatorRewardPercent + judgeRewardPercent > 99.99
      ) {
        AURUM.showToast(
          'Creator and judge rewards must be valid percentages whose combined total does not exceed 99.99%.',
          'error'
        );
        return;
      }

      const creatorRewardBps = Math.round(creatorRewardPercent * 100);
      const judgeRewardBps = Math.round(judgeRewardPercent * 100);

      const payload = {
        title,
        type: document.getElementById('edit-ch-type').value,
        description: document.getElementById('edit-ch-description').value.trim(),
        rules: document.getElementById('edit-ch-rules').value.trim(),
        verification_method: document.getElementById('edit-ch-verification').value,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        max_entries: maxEntries,
		primary_skill:
  document.getElementById('edit-ch-primary-skill').value.trim(),

skill_tags: [
  ...new Set(
    document.getElementById('edit-ch-skill-tags').value
      .split(',')
      .map(tag => tag.trim().toLowerCase())
      .filter(Boolean)
  )
],

competition_format:
  document.getElementById('edit-ch-competition-format').value,
		          creator_reward_bps: creatorRewardBps,
        judge_reward_bps: judgeRewardBps,
      };

      saveEditButton.disabled = true;
      saveEditButton.textContent = 'Saving...';

      try {
        await AURUM.ArenaAPI.updateChallenge(ch.id, payload);

        AURUM.showToast(
          'Changes submitted. Your challenge is awaiting moderation again.',
          'default'
        );

        await this.openChallengeDetail(ch.id);
        this.loadChallenges('active');
      } catch (err) {
        AURUM.showToast(err.message || 'Could not update challenge.', 'error');
      } finally {
        saveEditButton.disabled = false;
        saveEditButton.textContent = 'Save changes';
      }
    });

    cancelButton?.addEventListener('click', async () => {
      const confirmed = window.confirm(
        'Cancel this challenge? It will no longer be available for participation.'
      );

      if (!confirmed) return;

      cancelButton.disabled = true;
      cancelButton.textContent = 'Cancelling...';

      try {
        await AURUM.ArenaAPI.cancelChallenge(ch.id);

        AURUM.showToast('Challenge cancelled.', 'default');

        document.getElementById('challenge-detail-modal').style.display = 'none';
        this.loadChallenges('active');
      } catch (err) {
        AURUM.showToast(err.message || 'Could not cancel challenge.', 'error');
        cancelButton.disabled = false;
        cancelButton.textContent = 'Cancel challenge';
      }
    });
	  
    /* Boost amount selector */
    let selectedBoost = 5;
    document.querySelectorAll('.btn-boost-amount').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.btn-boost-amount')
          .forEach(b => b.classList.replace('btn-primary', 'btn-ghost'));
        btn.classList.replace('btn-ghost', 'btn-primary');
        selectedBoost = parseInt(btn.dataset.amount, 10);
        const display = document.getElementById('boost-amount-display');
        if (display) display.textContent = selectedBoost;
        const boostBtn = document.getElementById('btn-boost-challenge');
        if (boostBtn) boostBtn.dataset.boostAmount = selectedBoost;
      });
    });

    /* Boost submit */
    document.getElementById('btn-boost-challenge')
      ?.addEventListener('click', async (e) => {
        const id     = e.currentTarget.dataset.challengeId;
        const amount = parseInt(e.currentTarget.dataset.boostAmount || '5', 10);
        const btn    = e.currentTarget;
        btn.textContent = 'Boosting...';
        btn.disabled    = true;
        try {
          await AURUM.ArenaAPI.boostChallenge(id, { amount });
          AURUM.showToast(`Challenge boosted for ₳${amount}!`, 'gold');
          document.getElementById('challenge-detail-modal').style.display = 'none';
          this.loadChallenges('active');
        } catch (err) {
          AURUM.showToast(err.message || 'Boost failed.', 'error');
          btn.textContent = `Boost for ₳${amount}`;
          btn.disabled    = false;
        }
      });

	  /* Submit or update challenge evidence */
document.getElementById('btn-submit-arena-evidence')
  ?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;

    const proofUrl = document
      .getElementById('arena-submission-url')
      ?.value.trim() || '';

    const proofDescription = document
      .getElementById('arena-submission-description')
      ?.value.trim() || '';

    if (!proofUrl && !proofDescription) {
      AURUM.showToast(
        'Add a description or evidence link before submitting.',
        'error'
      );
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Submitting...';

    try {
      await AURUM.ArenaAPI.submitProof(ch.id, {
        proof_url: proofUrl,
        proof_description: proofDescription
      });

      AURUM.showToast('Your work has been submitted successfully.', 'gold');

      await this.openChallengeDetail(ch.id);
    } catch (err) {
      AURUM.showToast(
        err.message || 'Could not submit your work.',
        'error'
      );

      btn.disabled = false;
      btn.textContent =
        ch.user_entry?.status === 'submitted'
          ? 'Update Submission'
          : 'Submit Your Work';
    }
  });

    /* Enter from detail */
    document.querySelector('.btn-enter-challenge-detail')
      ?.addEventListener('click', async (btn_el) => {
        const btn = document.querySelector('.btn-enter-challenge-detail');
        const id  = btn.dataset.challengeId;
        btn.textContent = 'Entering...';
        btn.disabled    = true;
        try {
          await AURUM.ArenaAPI.joinChallenge(id);
          AURUM.showToast('You\'re in the Arena.', 'gold');
          btn.textContent = 'Already Entered ✦';
          document.getElementById('challenge-detail-modal').style.display = 'none';
          this.loadChallenges('active');
        } catch (err) {
          AURUM.showToast(err.message || 'Entry failed.', 'error');
          btn.textContent = 'Enter — ' + this.formatChallengeMoney(ch.entry_fee, ch.currency_code);
          btn.disabled    = false;
        }
      });
	      // Stage 5.4: submit a sponsorship proposal or creator guarantee.
    document.getElementById('btn-submit-sponsorship-proposal')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const amount = document
          .getElementById('arena-sponsorship-proposal-amount')
          ?.value.trim();

        const message = document
          .getElementById('arena-sponsorship-proposal-message')
          ?.value.trim() || '';

        if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
          AURUM.showToast('Enter a valid sponsorship amount.', 'error');
          return;
        }

        button.disabled = true;
        button.textContent = 'Submitting...';

        try {
          await AURUM.ArenaAPI.createSponsorshipProposal(ch.id, {
            amount,
            message,
          });

          AURUM.showToast(
            ch.is_creator
              ? 'Your prize guarantee has been recorded. Fund it from your wallet to secure the target.'
              : 'Sponsorship proposal submitted to the creator.',
            'gold'
          );

          await this.openChallengeDetail(ch.id);
          this.loadChallenges('active');
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not submit sponsorship proposal.',
            'error'
          );
          button.disabled = false;
          button.textContent = ch.is_creator
            ? 'Create my prize guarantee'
            : 'Submit sponsorship proposal';
        }
      });

    // Creator accepts sponsor proposals.
    document.querySelectorAll('.btn-accept-sponsorship')
      .forEach(button => {
        button.addEventListener('click', async event => {
          const currentButton = event.currentTarget;
          const sponsorshipId = currentButton.dataset.sponsorshipId;

          currentButton.disabled = true;
          currentButton.textContent = 'Accepting...';

          try {
            await AURUM.ArenaAPI.acceptSponsorshipProposal(
              ch.id,
              sponsorshipId
            );

            AURUM.showToast('Sponsorship proposal accepted.', 'gold');
            await this.openChallengeDetail(ch.id);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not accept sponsorship proposal.',
              'error'
            );
            currentButton.disabled = false;
            currentButton.textContent = 'Accept proposal';
          }
        });
      });

    // Sponsor funds an accepted agreement from their wallet.
    document.getElementById('btn-submit-sponsorship-contribution')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const sponsorshipId = button.dataset.sponsorshipId;
        const amount = document
          .getElementById('arena-sponsorship-contribution')
          ?.value.trim();

        if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
          AURUM.showToast('Enter a valid contribution amount.', 'error');
          return;
        }

        if (!window.confirm(
          `Contribute ${this.formatChallengeMoney(amount, ch.currency_code)} from your ${ch.currency_code} wallet?`
        )) {
          return;
        }

        button.disabled = true;
        button.textContent = 'Processing...';

        try {
          await AURUM.ArenaAPI.contributeToSponsorship(
            ch.id,
            sponsorshipId,
            { amount }
          );

          AURUM.showToast(
            'Your contribution has been added to the Challenge prize pool.',
            'gold'
          );

          await this.openChallengeDetail(ch.id);
          this.loadChallenges('active');
        } catch (error) {
          AURUM.showToast(
            error.message || 'Sponsorship contribution failed.',
            'error'
          );
          button.disabled = false;
          button.textContent = 'Contribute from wallet';
        }
      });

    // Creator extends an underfunded Challenge's deadline.
    document.getElementById('btn-extend-funding-deadline')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const value = document
          .getElementById('arena-funding-new-deadline')
          ?.value;

        const reason = document
          .getElementById('arena-funding-extension-reason')
          ?.value.trim() || '';

        const deadline = new Date(value);

        if (!value || Number.isNaN(deadline.getTime()) || deadline <= new Date()) {
          AURUM.showToast('Choose a future funding deadline.', 'error');
          return;
        }

        button.disabled = true;
        button.textContent = 'Updating...';

        try {
          await AURUM.ArenaAPI.extendFundingDeadline(ch.id, {
            funding_deadline_at: deadline.toISOString(),
            reason,
          });

          AURUM.showToast(
            'Funding deadline extended. Accepted sponsors have been notified.',
            'gold'
          );

          await this.openChallengeDetail(ch.id);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not extend funding deadline.',
            'error'
          );
          button.disabled = false;
          button.textContent = 'Extend funding deadline';
        }
      });

    // Creator opens participation only after the full target is secured.
    document.getElementById('btn-open-funded-challenge')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const value = document
          .getElementById('arena-funded-challenge-start')
          ?.value;

        const startsAt = new Date(value);

        if (!value || Number.isNaN(startsAt.getTime()) || startsAt <= new Date()) {
          AURUM.showToast('Choose a future participation start date.', 'error');
          return;
        }

        button.disabled = true;
        button.textContent = 'Opening...';

        try {
          await AURUM.ArenaAPI.openChallengeForParticipation(ch.id, {
            starts_at: startsAt.toISOString(),
          });

          AURUM.showToast(
            'Prize secured. Your Challenge is now open for participation.',
            'gold'
          );

          await this.openChallengeDetail(ch.id);
          this.loadChallenges('active');
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not open Challenge participation.',
            'error'
          );
          button.disabled = false;
          button.textContent = 'Open participation';
        }
      });
  },

	  async mountSponsorMediaPanel(ch, panel, livePanel = null) {
    if (!panel || !ch?.id) return;

    panel.className = 'arena-sponsor-media-panel';
    panel.innerHTML = `
      <section style="
        padding:var(--space-4);
        margin:var(--space-4) 0;
        border:1px solid var(--color-border-gold);
        border-radius:var(--radius-lg);
        background:var(--color-surface-2);
      ">
        <div style="display:flex;justify-content:space-between;
          align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <p style="font-size:var(--text-xs);color:var(--color-gold);
              text-transform:uppercase;letter-spacing:.1em;font-weight:600;">
              AURUM Sponsor Studio
            </p>
            <h3 style="font-size:var(--text-lg);margin-top:5px;">
              Sponsor visibility
            </h3>
            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin-top:5px;">
              Approved sponsor media appears in designated Challenge placements.
            </p>
          </div>
          <span class="badge badge-muted">Creator controlled</span>
        </div>

        <div id="arena-sponsor-upload-area"
          style="margin-top:18px;"></div>

        <div id="arena-sponsor-assets"
          style="display:grid;gap:12px;margin-top:16px;">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);">
            Loading sponsor media…
          </p>
        </div>

        <div id="arena-sponsor-showcase"
          style="margin-top:18px;"></div>

        <div id="arena-sponsor-intermission"
          style="margin-top:12px;"></div>
      </section>
    `;

    const uploadArea = panel.querySelector('#arena-sponsor-upload-area');
    const assetsArea = panel.querySelector('#arena-sponsor-assets');

    try {
      const data = await AURUM.ArenaAPI.getSponsorMedia(ch.id);
      const assets = data.assets || [];

      panel._sponsorAssets = assets;
      panel._sponsorIndex = 0;
      panel._sponsorChallenge = ch;
      panel._sponsorLivePanel = livePanel;

      const sponsorships = Array.isArray(ch.sponsorships)
        ? ch.sponsorships
        : [];

      const mySponsorship = sponsorships.find(item =>
        item.is_current_user &&
        item.status === 'accepted'
      );

      if (mySponsorship) {
        uploadArea.innerHTML = `
          <div style="padding:14px;
            border:1px solid var(--color-border);
            border-radius:var(--radius-md);">
            <p style="font-size:var(--text-sm);font-weight:600;">
              Upload sponsor creative
            </p>

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin:6px 0 12px;">
              Accepted sponsors can submit a video, banner or image.
              The Challenge creator must approve it before display.
            </p>

            <input
              type="file"
              id="arena-sponsor-file"
              accept="video/mp4,video/webm,image/jpeg,image/png,image/webp"
              class="input"
            />

            <button
              type="button"
              class="btn btn-primary btn-full"
              id="btn-upload-arena-sponsor"
              data-sponsorship-id="${this.escapeHTML(mySponsorship.id)}"
              style="margin-top:10px;"
            >Upload for approval</button>
          </div>
        `;
      }

      if (!assets.length) {
        assetsArea.innerHTML = `
          <p style="font-size:var(--text-xs);
            color:var(--color-text-muted);">
            No sponsor media has been submitted yet.
            Sponsors can also receive name-only recognition.
          </p>
        `;
      } else {
        assetsArea.innerHTML = assets.map(asset =>
          this.sponsorAssetCardHTML(asset, ch)
        ).join('');
      }

      this.bindSponsorMediaPanel(panel);

      this.renderSponsorPlacements(panel);

      if (livePanel) {
        this.attachSponsorLivePlacements(panel, livePanel);
      }

    } catch (error) {
      assetsArea.innerHTML = `
        <p style="font-size:var(--text-xs);color:var(--color-danger);">
          Could not load sponsor media:
          ${this.escapeHTML(error.message || 'Please try again.')}
        </p>
      `;
    }
  },

    sponsorAssetCardHTML(asset, ch) {
    const approved = asset.status === 'approved';
    const creator = Boolean(ch.is_creator);

    const sponsorships = Array.isArray(ch.sponsorships)
      ? ch.sponsorships
      : [];

    const sponsorship = sponsorships.find(item =>
      item.sponsor_user_id === asset.sponsor_user_id
    );

    const sponsorName =
      sponsorship?.sponsor_name ||
      asset.sponsor_username ||
      'AURUM Sponsor';

    const sponsorProfile = asset.sponsor_username
      ? `/app.html?profile=${encodeURIComponent(asset.sponsor_username)}`
      : null;

    const sponsorOwnsAsset = sponsorships.some(item =>
      item.is_current_user &&
      item.sponsor_user_id === asset.sponsor_user_id
    );

    const canRemove = creator || sponsorOwnsAsset;

    const fundedAmount = sponsorship
      ? this.formatChallengeMoney(
          sponsorship.funded_amount,
          sponsorship.currency_code || ch.currency_code
        )
      : null;

    const mediaUrl = AURUM.ArenaAPI.getSponsorMediaUrl(asset.id);

    const preview = asset.media_type === 'video'
      ? `
        <video
          src="${mediaUrl}"
          controls
          playsinline
          preload="metadata"
          style="width:100%;max-height:220px;
            object-fit:contain;border-radius:8px;
            background:#080808;">
        </video>
      `
      : `
        <img
          src="${mediaUrl}"
          alt="Sponsor creative"
          loading="lazy"
          style="width:100%;max-height:220px;
            object-fit:contain;border-radius:8px;
            background:#080808;"
        />
      `;

    const placementLabels = {
      opening: 'Opening showcase',
      lower_third: 'Live lower-third',
      side_panel: 'Live side panel',
      intermission: 'Intermission',
      scoreboard: 'Scoreboard',
      closing: 'Closing recognition',
    };

    const placements = (asset.placements || [])
      .map(item => placementLabels[item] || item);

    return `
      <article data-sponsor-asset="${this.escapeHTML(asset.id)}"
        style="padding:14px;
          border:1px solid var(--color-border);
          border-radius:var(--radius-md);
          background:var(--color-surface);">

        <div style="display:flex;justify-content:space-between;
          align-items:center;gap:10px;margin-bottom:10px;">

          <div>
            ${
              sponsorProfile
                ? `<a href="${this.escapeHTML(sponsorProfile)}"
                    style="font-size:var(--text-sm);font-weight:600;">
                    ${this.escapeHTML(sponsorName)}
                  </a>`
                : `<p style="font-size:var(--text-sm);font-weight:600;">
                    ${this.escapeHTML(sponsorName)}
                  </p>`
            }

            ${
              fundedAmount
                ? `<p style="font-size:var(--text-xs);
                    color:var(--color-gold);margin-top:4px;">
                    Contributed: ${this.escapeHTML(fundedAmount)}
                  </p>`
                : ''
            }

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin-top:4px;">
              ${this.escapeHTML(asset.original_name || 'Sponsor media')}
            </p>
          </div>

          <span class="badge ${
            approved ? 'badge-gold' : 'badge-muted'
          }">
            ${this.escapeHTML(asset.status)}
          </span>
        </div>

        ${preview}

        ${asset.rejection_reason ? `
          <p style="font-size:var(--text-xs);
            color:var(--color-danger);margin-top:10px;">
            Reason: ${this.escapeHTML(asset.rejection_reason)}
          </p>
        ` : ''}

        ${placements.length ? `
          <p style="font-size:var(--text-xs);
            color:var(--color-text-muted);margin-top:10px;">
            Placements: ${this.escapeHTML(placements.join(' · '))}
          </p>
        ` : ''}

        ${creator && ['pending', 'rejected', 'paused'].includes(asset.status) ? `
          <div style="margin-top:12px;">
            <p style="font-size:var(--text-xs);font-weight:600;
              margin-bottom:8px;">
              Select approved placements
            </p>

            <div style="display:grid;grid-template-columns:1fr 1fr;
              gap:8px;">

              ${Object.entries({
                opening: 'Opening showcase',
                lower_third: 'Live lower-third',
                side_panel: 'Live side panel',
                intermission: 'Intermission',
                scoreboard: 'Scoreboard',
                closing: 'Closing recognition',
              }).map(([key, label]) => `
                <label style="font-size:var(--text-xs);
                  display:flex;align-items:center;gap:6px;">

                  <input
                    type="checkbox"
                    class="arena-sponsor-placement"
                    value="${key}"
                    ${asset.placements?.includes(key) ? 'checked' : ''}
                    ${
                      key === 'side_panel' && asset.media_type !== 'image'
                        ? 'disabled'
                        : ''
                    }>

                  ${label}
                  ${
                    key === 'side_panel' && asset.media_type !== 'image'
                      ? '(images only)'
                      : ''
                  }
                </label>
              `).join('')}
            </div>

            <button
              type="button"
              class="btn btn-primary btn-sm btn-approve-sponsor-media"
              data-asset-id="${this.escapeHTML(asset.id)}"
              style="margin-top:12px;width:100%;">
              Approve selected placements
            </button>

            <button
              type="button"
              class="btn btn-outline btn-sm btn-reject-sponsor-media"
              data-asset-id="${this.escapeHTML(asset.id)}"
              style="margin-top:8px;width:100%;">
              Reject media
            </button>
          </div>
        ` : ''}

        ${creator && approved ? `
          <button
            type="button"
            class="btn btn-outline btn-sm btn-pause-sponsor-media"
            data-asset-id="${this.escapeHTML(asset.id)}"
            style="margin-top:12px;width:100%;">
            Pause placement
          </button>
        ` : ''}

        ${canRemove && asset.status !== 'removed' ? `
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-remove-sponsor-media"
            data-asset-id="${this.escapeHTML(asset.id)}"
            style="margin-top:8px;width:100%;">
            Remove media
          </button>
        ` : ''}
      </article>
    `;
  },

  bindSponsorMediaPanel(panel) {
    const ch = panel._sponsorChallenge;
    if (!ch) return;

    panel.querySelector('#btn-upload-arena-sponsor')
      ?.addEventListener('click', async event => {
        const button = event.currentTarget;
        const file = panel.querySelector('#arena-sponsor-file')?.files?.[0];

        if (!file) {
          AURUM.showToast('Choose a sponsor media file first.', 'error');
          return;
        }

        button.disabled = true;
        button.textContent = 'Uploading…';

        try {
          await AURUM.ArenaAPI.uploadSponsorMedia(
            ch.id,
            button.dataset.sponsorshipId,
            file
          );

          AURUM.showToast(
            'Media uploaded. It is now awaiting creator approval.',
            'gold'
          );

          await this.openChallengeDetail(ch.id);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Sponsor media upload failed.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Upload for approval';
        }
      });

    panel.querySelectorAll('.btn-approve-sponsor-media')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const card = button.closest('[data-sponsor-asset]');
          const assetId = button.dataset.assetId;

          const placements = [
            ...card.querySelectorAll('.arena-sponsor-placement:checked')
          ].map(input => input.value);

          if (!placements.length) {
            AURUM.showToast(
              'Select at least one sponsor placement.',
              'error'
            );
            return;
          }

          button.disabled = true;
          button.textContent = 'Approving…';

          try {
            await AURUM.ArenaAPI.moderateSponsorMedia(
              ch.id,
              assetId,
              {
                action: 'approve',
                placements,
              }
            );

            AURUM.showToast('Sponsor media approved.', 'gold');
            await this.openChallengeDetail(ch.id);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not approve sponsor media.',
              'error'
            );
            button.disabled = false;
            button.textContent = 'Approve selected placements';
          }
        });
      });

    panel.querySelectorAll('.btn-reject-sponsor-media')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const reason = window.prompt(
            'Explain why this sponsor media is being rejected:'
          );

          if (!reason?.trim()) return;

          button.disabled = true;

          try {
            await AURUM.ArenaAPI.moderateSponsorMedia(
              ch.id,
              button.dataset.assetId,
              {
                action: 'reject',
                reason: reason.trim(),
              }
            );

            AURUM.showToast('Sponsor media rejected.', 'default');
            await this.openChallengeDetail(ch.id);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not reject sponsor media.',
              'error'
            );
            button.disabled = false;
          }
        });
      });

    panel.querySelectorAll('.btn-pause-sponsor-media')
      .forEach(button => {
        button.addEventListener('click', async () => {
          button.disabled = true;

          try {
            await AURUM.ArenaAPI.moderateSponsorMedia(
              ch.id,
              button.dataset.assetId,
              { action: 'pause' }
            );

            AURUM.showToast('Sponsor placement paused.', 'default');
            await this.openChallengeDetail(ch.id);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not pause placement.',
              'error'
            );
            button.disabled = false;
          }
        });
      });

    panel.querySelectorAll('.btn-remove-sponsor-media')
      .forEach(button => {
        button.addEventListener('click', async () => {
          if (!window.confirm('Remove this sponsor media from the Challenge?')) {
            return;
          }

          button.disabled = true;

          try {
            await AURUM.ArenaAPI.removeSponsorMedia(
              ch.id,
              button.dataset.assetId
            );

            AURUM.showToast('Sponsor media removed.', 'default');
            await this.openChallengeDetail(ch.id);
          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not remove sponsor media.',
              'error'
            );
            button.disabled = false;
          }
        });
      });
  },

  renderSponsorPlacements(panel) {
    if (!panel) return;

    clearInterval(panel._sponsorOpeningTimer);
    panel._sponsorOpeningTimer = null;

    const assets = (panel._sponsorAssets || []).filter(asset =>
      asset.status === 'approved'
    );

    const challenge = panel._sponsorChallenge || {};
    const liveSession = panel._sponsorLivePanel?._liveSession;

    const showcase = panel.querySelector('#arena-sponsor-showcase');
    const intermission = panel.querySelector('#arena-sponsor-intermission');

    if (!showcase) return;

    const sponsorships = Array.isArray(challenge.sponsorships)
      ? challenge.sponsorships.filter(item => item.status === 'accepted')
      : [];

        const sponsorRows = sponsorships.map(item => {
      const profileUrl = item.sponsor_username
        ? `/app.html?profile=${encodeURIComponent(item.sponsor_username)}`
        : null;

      const sponsorName = this.escapeHTML(
        item.sponsor_name || 'AURUM Sponsor'
      );

      const sponsorLabel = profileUrl
        ? `<a href="${this.escapeHTML(profileUrl)}"
             style="font-size:var(--text-sm);font-weight:600;">
             ${sponsorName}
           </a>`
        : `<span style="font-size:var(--text-sm);font-weight:600;">
             ${sponsorName}
           </span>`;

      return `
        <div style="display:flex;justify-content:space-between;
          align-items:center;gap:12px;flex-wrap:wrap;
          padding:9px 0;border-bottom:1px solid var(--color-border);">

          ${sponsorLabel}

          <span style="font-size:var(--text-xs);color:var(--color-gold);">
            ${this.escapeHTML(
              this.formatChallengeMoney(
                item.funded_amount,
                item.currency_code || challenge.currency_code
              )
            )}
          </span>
        </div>
      `;
    }).join('');
	  
    const scoreboardAssets = assets.filter(asset =>
      asset.placements?.includes('scoreboard')
    );

    const closingAssets = assets.filter(asset =>
      asset.placements?.includes('closing')
    );

    // Opening showcase is only shown while a Live Session is ready.
    const openingAssets =
      liveSession?.status === 'ready'
        ? assets.filter(asset => asset.placements?.includes('opening'))
        : [];

    showcase.innerHTML = `
      ${openingAssets.length ? `
        <div style="padding:14px;
          border:1px solid var(--color-border-gold);
          border-radius:var(--radius-md);">

          <p style="font-size:var(--text-xs);color:var(--color-gold);
            text-transform:uppercase;letter-spacing:.08em;">
            Before the broadcast
          </p>

          <div id="arena-sponsor-opening"
            style="margin-top:10px;"></div>
        </div>
      ` : ''}

      ${scoreboardAssets.length || sponsorships.length ? `
        <div style="margin-top:12px;padding:14px;
          border:1px solid var(--color-border);
          border-radius:var(--radius-md);">

          <p style="font-size:var(--text-xs);font-weight:600;">
            Challenge sponsors and contributions
          </p>

          <div style="margin-top:8px;">
            ${sponsorRows || ''}
          </div>
        </div>
      ` : ''}

      ${closingAssets.length ? `
        <div style="margin-top:12px;padding:14px;
          border:1px solid var(--color-border);
          border-radius:var(--radius-md);">

          <p style="font-size:var(--text-xs);color:var(--color-gold);
            text-transform:uppercase;letter-spacing:.08em;">
            With appreciation to our sponsors
          </p>

          <div style="display:flex;flex-wrap:wrap;
            gap:8px;margin-top:10px;">

            ${sponsorships.map(item => `
              <span class="badge badge-gold">
                ${this.escapeHTML(item.sponsor_name || 'AURUM Sponsor')}
              </span>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;

    // Intermission videos are approved here, but must not be
    // played locally as though they were broadcast to all viewers.
    const intermissionVideos = assets.filter(asset =>
      asset.media_type === 'video' &&
      asset.placements?.includes('intermission')
    );

        if (intermission) {
      const hostCanControl =
        liveSession?.is_host &&
        liveSession?.status === 'live';

      intermission.innerHTML = intermissionVideos.length
        ? `
          <div style="padding:12px;
            border:1px solid var(--color-border);
            border-radius:var(--radius-md);">

            <p style="font-size:var(--text-xs);font-weight:600;">
              Sponsor intermission
            </p>

            <p style="font-size:var(--text-xs);
              color:var(--color-text-muted);margin-top:6px;">
              Approved sponsor videos can be played for all connected
              Live viewers. Starting or ending playback is controlled
              by the Live host.
            </p>

            ${
              hostCanControl
                ? `
                  <div style="display:grid;gap:9px;margin-top:12px;">

                    <label for="arena-sponsor-break-asset"
                      style="font-size:var(--text-xs);font-weight:600;">
                      Choose approved intermission video
                    </label>

                    <select id="arena-sponsor-break-asset" class="input">
                      <option value="">Select a sponsor video</option>

                      ${intermissionVideos.map(asset => `
                        <option value="${this.escapeHTML(asset.id)}">
                          ${this.escapeHTML(
                            asset.original_name || 'Sponsor video'
                          )}
                        </option>
                      `).join('')}
                    </select>

                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button type="button"
                        class="btn btn-primary btn-sm"
                        id="btn-start-sponsor-break">
                        Start sponsor break
                      </button>

                      <button type="button"
                        class="btn btn-outline btn-sm"
                        id="btn-end-sponsor-break">
                        End sponsor break
                      </button>
                    </div>

                    <p id="arena-sponsor-break-feedback"
                      aria-live="polite"
                      style="font-size:var(--text-xs);
                        color:var(--color-text-muted);">
                    </p>
                  </div>
                `
                : ''
            }
          </div>
        `
        : '';
    }

    this.bindSponsorBreakControls(
      panel,
      panel._sponsorLivePanel,
      intermissionVideos
    );

        if (openingAssets.length) {
      const target = showcase.querySelector('#arena-sponsor-opening');

      const assetSignature = openingAssets
        .map(asset => asset.id)
        .join('|');

      if (panel._sponsorOpeningSignature !== assetSignature) {
        clearInterval(panel._sponsorOpeningTimer);
        panel._sponsorOpeningTimer = null;
        panel._sponsorOpeningSignature = assetSignature;
        panel._sponsorOpeningIndex = 0;
      }

      const showOpening = () => {
        if (!target || !target.isConnected) return;

        const index = panel._sponsorOpeningIndex || 0;
        const asset = openingAssets[index % openingAssets.length];

        panel._sponsorOpeningIndex =
          (index + 1) % openingAssets.length;

        const mediaUrl = AURUM.ArenaAPI.getSponsorMediaUrl(asset.id);

        const sponsorship = sponsorships.find(item =>
          item.sponsor_user_id === asset.sponsor_user_id
        );

        const sponsorName = this.escapeHTML(
          sponsorship?.sponsor_name ||
          asset.sponsor_username ||
          'AURUM Sponsor'
        );

        const profileUrl = sponsorship?.sponsor_username ||
          asset.sponsor_username;

        const sponsorLabel = profileUrl
          ? `<a href="/app.html?profile=${encodeURIComponent(profileUrl)}"
               style="font-size:var(--text-xs);font-weight:600;">
               ${sponsorName}
             </a>`
          : `<span style="font-size:var(--text-xs);font-weight:600;">
               ${sponsorName}
             </span>`;

        const amount = sponsorship
          ? this.formatChallengeMoney(
              sponsorship.funded_amount,
              sponsorship.currency_code || challenge.currency_code
            )
          : '';

        target.innerHTML = `
          ${
            asset.media_type === 'video'
              ? `<video src="${mediaUrl}"
                   muted autoplay playsinline
                   style="width:100%;max-height:180px;
                     object-fit:contain;border-radius:8px;">
                 </video>`
              : `<img src="${mediaUrl}"
                   alt="Sponsor"
                   style="width:100%;max-height:180px;
                     object-fit:contain;border-radius:8px;">`
          }

          <div style="display:flex;justify-content:space-between;
            align-items:center;gap:8px;margin-top:7px;flex-wrap:wrap;">
            ${sponsorLabel}
            ${
              amount
                ? `<span style="font-size:var(--text-xs);
                    color:var(--color-gold);">${this.escapeHTML(amount)}</span>`
                : ''
            }
          </div>
        `;

                this.trackSponsorDisplay(asset, target);
      };

      showOpening();

      if (openingAssets.length > 1 && !panel._sponsorOpeningTimer) {
        panel._sponsorOpeningTimer = setInterval(showOpening, 12000);
      }
    } else {
      clearInterval(panel._sponsorOpeningTimer);
      panel._sponsorOpeningTimer = null;
      panel._sponsorOpeningSignature = '';
            panel._sponsorOpeningIndex = 0;
    }
  },

  attachSponsorLivePlacements(panel, livePanel) {
    if (!panel || !livePanel) return;

    clearInterval(panel._sponsorSideTimer);
    clearInterval(panel._sponsorLowerTimer);

    panel._sponsorSideTimer = null;
    panel._sponsorLowerTimer = null;

    const assets = (panel._sponsorAssets || []).filter(asset =>
      asset.status === 'approved'
    );

    // Side-panel placements are image/banner cards only.
    const sideAssets = assets.filter(asset =>
      asset.media_type === 'image' &&
      asset.placements?.includes('side_panel')
    );
	  
const lowerAssets = assets.filter(asset =>
  asset.placements?.includes('lower_third')
);
        // Reuse the stage safely when rebuilding sponsor placements.
    const existingLayout = livePanel.querySelector(
      '.arena-live-sponsor-layout'
    );

    const stage = existingLayout?.querySelector(
      '.arena-live-stage-shell'
    ) || livePanel.querySelector(
      '.arena-live-stage-shell'
    );

    if (!stage) return;

    // Move the stage out before removing its previous wrapper.
    if (existingLayout) {
      existingLayout.parentNode.insertBefore(
        stage,
        existingLayout
      );

      existingLayout.remove();
	}

    const layout = document.createElement('div');
layout.className = 'arena-live-sponsor-layout';

layout.innerHTML = `
  <div class="arena-live-sponsor-stage-column"></div>

  <aside class="arena-live-sponsor-side">
    <p class="arena-live-sponsor-heading">
      Supporting sponsors
    </p>

    <div class="arena-live-sponsor-side-content"></div>
  </aside>
`;

    const styleId = 'arena-live-sponsor-placement-styles';

    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;

      style.textContent = `
        .arena-live-sponsor-layout {
          display:grid;
          grid-template-columns:minmax(0,1fr) minmax(160px,230px);
          gap:12px;
          align-items:start;
          margin-top:12px;
        }

        .arena-live-sponsor-stage-column {
          min-width:0;
        }

        .arena-live-sponsor-side {
          min-width:0;
          padding:12px;
          border:1px solid var(--color-border);
          border-radius:var(--radius-md);
          background:var(--color-surface-2);
        }

        .arena-live-sponsor-heading {
          font-size:10px;
          color:var(--color-gold);
          text-transform:uppercase;
          letter-spacing:.08em;
          margin-bottom:10px;
        }

        .arena-live-sponsor-side img {
          display:block;
          width:100%;
          max-height:150px;
          object-fit:contain;
          border-radius:6px;
        }

        .arena-live-sponsor-lower {
          position:absolute;
          z-index:5;
          left:12px;
          right:12px;
          bottom:12px;
          padding:10px 12px;
          border:1px solid var(--color-border-gold);
          border-radius:8px;
          background:rgba(8,8,8,.88);
          color:#fff;
          pointer-events:none;
        }

        @media(max-width:680px) {
          .arena-live-sponsor-layout {
            grid-template-columns:minmax(0,1fr);
          }

          .arena-live-sponsor-side {
            display:grid;
            grid-template-columns:1fr;
          }

          .arena-live-sponsor-side img {
            max-height:120px;
          }
        }
      `;

      document.head.appendChild(style);
    }

    stage.parentNode.insertBefore(layout, stage);
    layout.querySelector('.arena-live-sponsor-stage-column')
      .appendChild(stage);

    const side = layout.querySelector('.arena-live-sponsor-side');

    if (!sideAssets.length) {
      side.remove();
      layout.style.gridTemplateColumns = 'minmax(0,1fr)';
    }

    // The lower-third is positioned over the actual video stage.
    stage.style.position = 'relative';

    let lowerOverlay = stage.querySelector('.arena-live-sponsor-lower');

    if (!lowerOverlay) {
      lowerOverlay = document.createElement('div');
      lowerOverlay.className = 'arena-live-sponsor-lower';
      stage.appendChild(lowerOverlay);
    }

    let sideIndex = 0;
    let lowerIndex = 0;

    const renderSide = () => {
      const target = layout.querySelector(
        '.arena-live-sponsor-side-content'
      );

      if (!target || !target.isConnected || !sideAssets.length) return;

      const asset = sideAssets[sideIndex % sideAssets.length];
      sideIndex++;

      const sponsorship = (panel._sponsorChallenge?.sponsorships || [])
        .find(item => item.sponsor_user_id === asset.sponsor_user_id);

      const amount = sponsorship
        ? this.formatChallengeMoney(
            sponsorship.funded_amount,
            sponsorship.currency_code ||
              panel._sponsorChallenge.currency_code
          )
        : '';

      target.innerHTML = `
        <img
          src="${AURUM.ArenaAPI.getSponsorMediaUrl(asset.id)}"
          alt="Sponsor banner">

        <p style="font-size:var(--text-xs);
          font-weight:600;margin-top:7px;">
          ${this.escapeHTML(asset.sponsor_username || 'AURUM Sponsor')}
        </p>

        ${
          amount
            ? `<p style="font-size:var(--text-xs);
                color:var(--color-gold);margin-top:3px;">
                ${this.escapeHTML(amount)}
              </p>`
            : ''
        }
      `;

            this.trackSponsorDisplay(asset, target);
    };

    const renderLower = () => {
      if (!lowerOverlay || !lowerAssets.length) {
        lowerOverlay?.classList.add('is-hidden');
        return;
      }

      const asset = lowerAssets[lowerIndex % lowerAssets.length];
      lowerIndex++;

      const sponsorship = (panel._sponsorChallenge?.sponsorships || [])
        .find(item => item.sponsor_user_id === asset.sponsor_user_id);

      const amount = sponsorship
        ? this.formatChallengeMoney(
            sponsorship.funded_amount,
            sponsorship.currency_code ||
              panel._sponsorChallenge.currency_code
          )
        : '';

      lowerOverlay.classList.remove('is-hidden');

      lowerOverlay.innerHTML = `
        <span style="font-size:10px;color:var(--color-gold);
          text-transform:uppercase;letter-spacing:.08em;">
          Sponsored
        </span>

        <strong style="font-size:var(--text-xs);margin-left:10px;">
          ${this.escapeHTML(asset.sponsor_username || 'AURUM Sponsor')}
        </strong>

        ${
          amount
            ? `<span style="font-size:var(--text-xs);margin-left:8px;">
                ${this.escapeHTML(amount)}
              </span>`
            : ''
        }
      `;

      this.trackSponsorDisplay(asset, lowerOverlay);
    };

    renderSide();
    renderLower();

    if (sideAssets.length > 1) {
      panel._sponsorSideTimer = setInterval(renderSide, 15000);
    }

    if (lowerAssets.length > 1) {
      panel._sponsorLowerTimer = setInterval(renderLower, 12000);
    }
  },

	    startSponsorBreakPolling(sponsorPanel, livePanel) {
    const sessionId = livePanel?._liveSession?.id;

    if (!sessionId) return;

    if (
      sponsorPanel._sponsorBreakPollSessionId === sessionId &&
      sponsorPanel._sponsorBreakPollTimer
    ) {
      return;
    }

    clearInterval(sponsorPanel._sponsorBreakPollTimer);

    sponsorPanel._sponsorBreakPollSessionId = sessionId;

    this.pollSponsorBreak(sponsorPanel, livePanel);

    sponsorPanel._sponsorBreakPollTimer = setInterval(() => {
      this.pollSponsorBreak(sponsorPanel, livePanel);
    }, 2500);
  },

  stopSponsorBreakPolling(sponsorPanel, livePanel = null) {
    if (sponsorPanel) {
      clearInterval(sponsorPanel._sponsorBreakPollTimer);
      sponsorPanel._sponsorBreakPollTimer = null;
      sponsorPanel._sponsorBreakPollSessionId = null;
    }

    const stage = livePanel?.querySelector('.arena-live-stage');

    stage?.querySelector(
      '.arena-live-sponsor-break-overlay'
    )?.remove();
  },

  async pollSponsorBreak(sponsorPanel, livePanel) {
    if (
      !sponsorPanel?.isConnected ||
      !livePanel?.isConnected
    ) {
      this.stopSponsorBreakPolling(sponsorPanel, livePanel);
      return;
    }

    const session = livePanel._liveSession;

    if (!session?.id) return;

    try {
      const state = await AURUM.LiveAPI.getSponsorBreak(session.id);

      if (state.status !== 'live') {
        livePanel._liveSession.sponsor_break = null;
        this.stopSponsorBreakPolling(sponsorPanel, livePanel);
        return;
      }

      const sponsorBreak = state.sponsor_break || null;

      livePanel._liveSession.sponsor_break = sponsorBreak;

      const startedAt = sponsorBreak
        ? Date.parse(sponsorBreak.started_at)
        : 0;

      const joinedAt = livePanel._liveJoinedAt || Date.now();

      // Do not interrupt a viewer who opened the Live panel
      // after this sponsor break had already started.
      if (!sponsorBreak || !startedAt || startedAt <= joinedAt) {
        this.removeSponsorBreakOverlay(livePanel);
      } else {
        this.renderSponsorBreakOverlay(livePanel, sponsorBreak);
      }

      const endButton = sponsorPanel.querySelector(
        '#btn-end-sponsor-break'
      );

      const startButton = sponsorPanel.querySelector(
        '#btn-start-sponsor-break'
      );

      if (endButton) endButton.disabled = !sponsorBreak;
      if (startButton) startButton.disabled = Boolean(sponsorBreak);
    } catch (error) {
      // A temporary polling failure must not tear down the main broadcast.
      console.warn(
        '[AURUM Live] Sponsor break refresh failed',
        error.message
      );
    }
  },

	  applySponsorBreakMediaState(panel, paused) {
    if (!panel) return;

    const state = panel._sponsorBreakMediaState;

    if (paused) {
      if (!panel._sponsorBreakMediaState) {
        panel._sponsorBreakMediaState = {
          tracks: new Map(),
          videos: new Map(),
        };
      }

      const currentState = panel._sponsorBreakMediaState;

      // Only suspend received media.
      // Never disable the host's local publishing stream.
      const streams = [
        panel._liveRemoteStream,
        ...Array.from(
          panel.querySelectorAll('.arena-live-sfu-video')
        ).map(video => video.srcObject)
      ].filter(Boolean);

      streams.forEach(stream => {
        stream.getTracks().forEach(track => {
          if (!currentState.tracks.has(track)) {
            currentState.tracks.set(track, track.enabled);
          }

          track.enabled = false;
        });
      });

      // Pause received video elements only.
      panel.querySelectorAll(
        '.arena-live-sfu-video, .arena-live-video'
      ).forEach(video => {
        if (
          !video.srcObject ||
          video.srcObject === panel._livePreviewStream
        ) {
          return;
        }

        if (!currentState.videos.has(video)) {
          currentState.videos.set(video, {
            wasPaused: video.paused,
          });
        }

        video.pause();
      });

      panel.classList.add('is-sponsor-intermission');
      return;
    }

    if (state) {
      state.tracks.forEach((enabled, track) => {
        if (track.readyState === 'live') {
          track.enabled = enabled;
        }
      });

      state.videos.forEach((videoState, video) => {
        if (
          video.isConnected &&
          !videoState.wasPaused
        ) {
          video.play().catch(() => {});
        }
      });
    }

    panel._sponsorBreakMediaState = null;

    panel.classList.remove('is-sponsor-intermission');
  },
	
  removeSponsorBreakOverlay(livePanel) {
  if (!livePanel) return;

  livePanel.querySelector(
    '.arena-live-sponsor-break-overlay'
  )?.remove();

  this.applySponsorBreakMediaState(livePanel, false);
},

  renderSponsorBreakOverlay(livePanel, sponsorBreak) {
    const stage = livePanel.querySelector(
  '.arena-live-stage-shell'
);

    if (!stage || !sponsorBreak?.media_url) return;

    const elapsed = Math.max(
      0,
      (Date.now() - Date.parse(sponsorBreak.started_at)) / 1000
    );

    if (
      !Number.isFinite(elapsed) ||
      elapsed >= Number(sponsorBreak.duration_seconds)
    ) {
      this.removeSponsorBreakOverlay(livePanel);
      return;
    }

    let overlay = stage.querySelector(
      '.arena-live-sponsor-break-overlay'
    );

    if (
      overlay &&
      overlay.dataset.breakId === sponsorBreak.id
    ) {
      return;
    }

    overlay?.remove();

    overlay = document.createElement('div');
    overlay.className = 'arena-live-sponsor-break-overlay';
    overlay.dataset.breakId = sponsorBreak.id;

    overlay.style.cssText = `
      position:absolute;
      z-index:20;
      inset:0;
      display:flex;
      flex-direction:column;
      justify-content:center;
      align-items:center;
      padding:12px;
      background:rgba(0,0,0,.96);
      color:#fff;
    `;

    const sponsorName = this.escapeHTML(
      sponsorBreak.sponsor_username || 'AURUM Sponsor'
    );

    overlay.innerHTML = `
      <div style="width:100%;display:flex;
        justify-content:space-between;align-items:center;
        gap:8px;margin-bottom:8px;">

        <span style="font-size:10px;color:#d9b45b;
          text-transform:uppercase;letter-spacing:.1em;">
          Sponsor intermission
        </span>

        <strong style="font-size:12px;">
          ${sponsorName}
        </strong>
      </div>

      <video
        class="arena-live-sponsor-break-video"
        playsinline
        autoplay
        muted
        controls
        preload="auto"
        style="width:100%;height:100%;min-height:0;
          object-fit:contain;background:#000;">
      </video>

      <button type="button"
        class="btn btn-outline btn-sm"
        data-sponsor-break-sound
        style="margin-top:8px;">
        Enable sound
      </button>
    `;

    stage.appendChild(overlay);
	  this.applySponsorBreakMediaState(
  livePanel,
  true
);

    const video = overlay.querySelector(
      '.arena-live-sponsor-break-video'
    );

    const soundButton = overlay.querySelector(
      '[data-sponsor-break-sound]'
    );

    video.addEventListener('loadedmetadata', () => {
      if (!overlay.isConnected) return;

      const currentElapsed = Math.max(
        0,
        (Date.now() - Date.parse(sponsorBreak.started_at)) / 1000
      );

            if (currentElapsed >= video.duration) {
        this.removeSponsorBreakOverlay(livePanel);
        return;
      }
		
      try {
        video.currentTime = currentElapsed;
      } catch (error) {
        console.warn('[AURUM Live] Sponsor video seek failed', error);
      }

      video.play().catch(() => {
        soundButton.textContent = 'Tap to play sponsor video';
      });
    }, { once: true });

	  video.addEventListener('playing', () => {
  this.trackSponsorDisplay(
    { id: sponsorBreak.asset_id },
    video
  );
}, { once: true });

    video.addEventListener('ended', () => {
      this.removeSponsorBreakOverlay(livePanel);
    }, { once: true });

    soundButton.addEventListener('click', async () => {
      video.muted = false;

      try {
        await video.play();
        soundButton.textContent = 'Sound enabled';
        soundButton.disabled = true;
      } catch {
        soundButton.textContent = 'Playback unavailable';
      }
    });

    video.src = sponsorBreak.media_url;
    video.load();
  },

  trackSponsorView(asset) {
    if (!asset?.id) return;

    if (!this._sponsorTrackedViews) {
      this._sponsorTrackedViews = new Set();
    }

    if (this._sponsorTrackedViews.has(asset.id)) return;

    this._sponsorTrackedViews.add(asset.id);

    const impressionId = crypto.randomUUID();

    AURUM.ArenaAPI.trackSponsorImpression(
      asset.id,
      impressionId
    ).catch(() => {});
  },

	    trackSponsorDisplay(asset, element) {
    if (!asset?.id || !element) return;

    this.trackSponsorView(asset);

    if (element._sponsorDisplayTimer) {
      clearInterval(element._sponsorDisplayTimer);
      element._sponsorDisplayTimer = null;
    }

    const tracker = {
      accumulated: 0,
      lastCheck: performance.now(),
    };

    element._sponsorDisplayTimer = setInterval(() => {
      if (!element.isConnected) {
        clearInterval(element._sponsorDisplayTimer);
        element._sponsorDisplayTimer = null;
        return;
      }

      const now = performance.now();
      const elapsed = Math.min(
        now - tracker.lastCheck,
        1500
      );

      tracker.lastCheck = now;

      const rect = element.getBoundingClientRect();

      const visible =
        !document.hidden &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < window.innerHeight &&
        rect.left < window.innerWidth;

      if (visible) {
        tracker.accumulated += elapsed;
      }

      if (tracker.accumulated >= 10000) {
        tracker.accumulated -= 10000;

        AURUM.ArenaAPI.trackSponsorDisplay(
          asset.id,
          crypto.randomUUID(),
          10000
        ).catch(() => {});
      }
    }, 1000);
  },
	
  async mountLivePanel(panel, contextType, contextId, canHost) {
    if (!panel) return;
	    panel._liveJoinedAt = Date.now();

    panel.dataset.liveContext = contextType;
    panel.dataset.liveId = String(contextId);
    panel.dataset.liveCanHost = canHost ? '1' : '0';

    await this.refreshLivePanel(panel);
  },

    async refreshLivePanel(panel) {
    if (!panel) return;

    this.stopLiveRosterSync(panel);
    const contextType = panel.dataset.liveContext;
    const contextId = panel.dataset.liveId;
    const canHost = panel.dataset.liveCanHost === '1';

    panel.innerHTML = `
      <div class="arena-live-loading">
        <span class="arena-live-pulse"></span>
        Checking Live availability…
      </div>
    `;

    try {
      const data = await AURUM.LiveAPI.getForContext(
        contextType,
        contextId
      );

      const session = data.session || null;
      panel._liveSession = session;

      if (!session) {
        panel.innerHTML = `
          <div class="arena-live-panel-head">
            <div>
              <span class="arena-live-kicker">AURUM LIVE</span>
              <h4>Bring the moment to life</h4>
              <p>No Live Session has been created for this ${contextType} yet.</p>
            </div>
            <span class="arena-live-icon">◉</span>
          </div>
          ${
            canHost
              ? `<button class="btn btn-primary btn-sm" data-live-action="create">
                   Create Live Session
                 </button>`
              : `<span class="arena-live-muted">Waiting for a participant to host</span>`
          }
        `;

        this.bindLivePanelButtons(panel);
		        
        return;
      }

	        const sponsorBreakOwner =
  panel._sponsorBreakPollOwner ||
  document.getElementById('arena-sponsor-media-management') ||
  panel;

this.stopSponsorBreakPolling(
  sponsorBreakOwner,
  panel
);

panel._sponsorBreakPollOwner = null;

this.removeSponsorBreakOverlay(panel);
      const isHost = Boolean(session.is_host);
      const isLive = session.status === 'live';
      const isReady = session.status === 'ready';

      if (session.status === 'ended' || session.status === 'cancelled') {
		          const sponsorPanel = document.getElementById(
          'arena-sponsor-media-management'
        );

        this.stopSponsorBreakPolling(sponsorPanel, panel);
        panel.innerHTML = `
          <div class="arena-live-panel-head">
            <div>
              <span class="arena-live-kicker">AURUM LIVE</span>
              <h4>Session ended</h4>
              <p>This broadcast is no longer available. Replay is not enabled yet.</p>
            </div>
            <span class="arena-live-status is-ended">ENDED</span>
          </div>
        `;
        return;
      }

      panel.innerHTML = `
        <div class="arena-live-panel-head">
          <div>
            <span class="arena-live-kicker">AURUM LIVE</span>
            <h4>${isLive ? 'Live broadcast' : 'Session ready'}</h4>
            <p>
              ${
                isLive
                  ? 'Connect and watch the live demonstration.'
                  : 'The host can prepare their camera and microphone.'
              }
            </p>
          </div>
          <span class="arena-live-status ${isLive ? 'is-live' : 'is-ready'}">
            ${isLive ? '<i></i> LIVE' : 'READY'}
          </span>
        </div>

        <div class="arena-live-commandbar">
  <div class="arena-live-command-info">
    <span class="arena-live-command-indicator">
      <i></i> AURUM BROADCAST STUDIO
    </span>
    <strong>Interactive Live Stage</strong>
    <span>Professional broadcast experience</span>
  </div>

  <div class="arena-live-command-status">
    <span class="arena-live-status ${isLive ? 'is-live' : 'is-ready'}">
      ${isLive ? '<i></i> LIVE' : 'READY'}
    </span>
  </div>
</div>

<div class="arena-live-stage-shell">

  <div class="arena-live-stage">
    <video
      class="arena-live-video"
      playsinline
      autoplay
      ${isHost ? 'muted' : ''}
      controls
    ></video>

    <div class="arena-live-video-placeholder">
      <span>◉</span>
      <strong>${isLive ? 'Broadcast is ready' : 'Your studio awaits'}</strong>
      <p>
        ${isLive
          ? 'Connect to watch the live broadcast.'
          : 'Prepare your camera and microphone.'}
      </p>
    </div>
  </div>

  <div class="arena-live-sfu-stage">
    <div class="arena-live-sfu-empty">
      <span>◎</span>
      <strong>Interactive stage</strong>
      <p>Invited participants will appear here.</p>
    </div>
  </div>

</div>

        <section class="arena-live-participants">
          <div class="arena-live-participants-head">
            <div>
              <span class="arena-live-kicker">THE LIVE STAGE</span>
              <h5>Participants</h5>
              <p>Manage invitations and see who's taking the stage.</p>
            </div>
            <span class="arena-live-participant-count"
              data-live-participant-count>0 MEMBERS</span>
          </div>

          <div class="arena-live-invite-area"
            data-live-invite-area></div>

          <div class="arena-live-participant-list"
            data-live-participant-list>
            <div class="arena-live-participants-loading">
              Loading participants…
            </div>
          </div>
        </section>

                <div class="arena-live-actions">
          ${
            isHost && isReady
              ? `
                <button class="btn btn-outline btn-sm" data-live-action="preview">
                  Preview camera
                </button>
                <button class="btn btn-primary btn-sm" data-live-action="start">
                  Go Live
                </button>
                <button class="btn btn-ghost btn-sm" data-live-action="cancel">
                  Cancel session
                </button>
              `
              : ''
          }

          ${
            isHost && isLive
              ? `
                <button class="btn btn-outline btn-sm" data-live-action="reconnect">
                  Reconnect broadcast
                </button>
                <button class="btn btn-danger btn-sm" data-live-action="end">
                  End broadcast
                </button>
              `
              : ''
          }

          ${
            !isHost && isLive
              ? `
                <button class="btn btn-primary btn-sm" data-live-action="watch">
                  Watch Live
                </button>
                <button class="btn btn-outline btn-sm" data-live-action="reconnect">
                  Reconnect
                </button>
              `
              : ''
          }

          <button class="btn btn-ghost btn-sm" data-live-action="refresh">
            Refresh
          </button>
        </div>
		
        <p class="arena-live-feedback" aria-live="polite"></p>
      `;

      const video = panel.querySelector('.arena-live-video');
      const placeholder = panel.querySelector('.arena-live-video-placeholder');

            if (video && isHost && panel._livePreviewStream) {
        video.srcObject = panel._livePreviewStream;
        placeholder?.classList.add('is-hidden');
      } else if (video && !isHost && panel._liveRemoteStream) {
        video.srcObject = panel._liveRemoteStream;
        placeholder?.classList.add('is-hidden');
      }

      if (
        panel._livePeer &&
        ['failed', 'disconnected'].includes(
          panel._livePeer.connectionState
        )
      ) {
        const feedback = panel.querySelector('.arena-live-feedback');

        if (feedback) {
          feedback.textContent =
            'Connection interrupted. Use Reconnect to restore Live.';
        }
	  }

          this.bindLivePanelButtons(panel);
this.bindLiveParticipantControls(panel);

await this.loadLiveParticipantControls(panel);

/* Challenge sponsor intermissions */
if (
  isLive &&
  session.context_type === 'challenge'
) {
  const sponsorBreakOwner =
    document.getElementById('arena-sponsor-media-management') ||
    panel;

  panel._sponsorBreakPollOwner = sponsorBreakOwner;

  this.startSponsorBreakPolling(
    sponsorBreakOwner,
    panel
  );
}

this.startLiveRosterSync(panel);

            if (sponsorPanel?._sponsorChallenge?.id === contextId) {
        this.renderSponsorPlacements(sponsorPanel);
        this.attachSponsorLivePlacements(sponsorPanel, panel);
      }

    } catch (error) {
      panel.innerHTML = `
        <div class="arena-live-error">
          <strong>Live is temporarily unavailable</strong>
          <p>${this.escapeHTML(error.message || 'Could not load Live Session.')}</p>
          <button class="btn btn-outline btn-sm" data-live-action="refresh">
            Try again
          </button>
        </div>
      `;

            this.bindLivePanelButtons(panel);
    }
  },

		  async loadLiveParticipantControls(panel) {
    const list = panel.querySelector(
      '[data-live-participant-list]'
    );

    const inviteArea = panel.querySelector(
      '[data-live-invite-area]'
    );

    const count = panel.querySelector(
      '[data-live-participant-count]'
    );

    const session = panel._liveSession;

    if (!list || !session?.id) return;

    try {
      const data = await AURUM.LiveAPI.getParticipants(
        session.id
      );

      const participants = data.participants || [];

      if (count) {
        count.textContent =
          `${participants.length} MEMBER${participants.length === 1 ? '' : 'S'}`;
      }

      if (session.is_host && session.context_type === 'challenge') {
        inviteArea.innerHTML = `
          <form class="arena-live-invite-form"
            data-live-invite-form>
            <div class="arena-live-invite-input">
              <span>@</span>
              <input
                type="text"
                name="username"
                maxlength="30"
                placeholder="Enter participant username"
                autocomplete="off"
                required
              >
            </div>

            <button class="btn btn-primary btn-sm" type="submit">
              Invite to Spotlight
            </button>
          </form>
          <p class="arena-live-invite-hint">
            Only users who entered this Challenge can be invited.
          </p>
        `;
      } else {
        inviteArea.innerHTML = '';
      }

      if (!participants.length) {
        list.innerHTML = `
          <div class="arena-live-participants-empty">
            <span>◎</span>
            <strong>No participants yet</strong>
            <p>Participants will appear here when they join the stage.</p>
          </div>
        `;
      } else {
        list.innerHTML = participants.map(participant => {
          const name = this.escapeHTML(
            participant.display_name ||
            participant.username ||
            'AURUM Member'
          );

          const username = this.escapeHTML(
            participant.username || ''
          );

          const avatar = participant.avatar_url
            ? `<img src="${this.escapeHTML(participant.avatar_url)}"
                 alt="" loading="lazy">`
            : `<span>${name.charAt(0).toUpperCase()}</span>`;

          const role = participant.role === 'host'
            ? 'HOST'
            : participant.role === 'duel_competitor'
              ? 'DUEL COMPETITOR'
              : 'SPOTLIGHT GUEST';

          const status = participant.status.toUpperCase();

          let controls = '';

          if (participant.is_current_user &&
              participant.status === 'invited') {
            controls = `
              <div class="arena-live-participant-actions">
                <button class="btn btn-primary btn-sm"
                  data-live-participant-action="accept">
                  Accept
                </button>
                <button class="btn btn-ghost btn-sm"
                  data-live-participant-action="decline">
                  Decline
                </button>
              </div>
            `;
          } else if (
            participant.is_current_user &&
            participant.status === 'accepted'
          ) {
            controls = `
              <button class="btn btn-primary btn-sm"
                data-live-participant-action="join-stage">
                Join Stage
              </button>
            `;
                    } else if (
            participant.is_current_user &&
            participant.status === 'active'
          ) {
            controls = `
              <div class="arena-live-stage-actions">
                <span class="arena-live-stage-connected">
                  <i></i> ON STAGE
                </span>
                <button
                  class="arena-live-leave-button"
                  type="button"
                  data-live-participant-action="leave-stage">
                  Leave Stage
                </button>
              </div>
            `;
			  
          } else if (
            session.is_host &&
            participant.role !== 'host'
          ) {
            controls = `
              <button class="btn btn-ghost btn-sm"
                data-live-participant-action="remove"
                data-participant-id="${this.escapeHTML(participant.id)}">
                Remove
              </button>
            `;
          }

          return `
            <article class="arena-live-participant-card">
              <div class="arena-live-participant-avatar">
                ${avatar}
              </div>

              <div class="arena-live-participant-info">
                <strong>${name}</strong>
                <span>@${username}</span>
                <div class="arena-live-participant-meta">
                  <span>${role}</span>
                  <span class="arena-live-participant-status
                    is-${this.escapeHTML(participant.status)}">
                    ${status}
                  </span>
                </div>
              </div>

              <div class="arena-live-participant-control">
                ${controls}
              </div>
            </article>
          `;
        }).join('');
      }

    } catch (error) {
      console.error(
        '[AURUM Live] Participant roster failed:',
        error
      );

      list.innerHTML = `
        <div class="arena-live-participants-empty">
          <strong>Participants unavailable</strong>
          <p>Refresh the participant list to try again.</p>
        </div>
      `;
    }
  },

  startLiveRosterSync(panel) {
    if (!panel || panel._liveRosterSyncTimer) return;

    panel._liveSfuStageSignature = null;

    panel._liveRosterSyncTimer = setInterval(async () => {
      if (
        !panel.isConnected ||
        panel._liveRosterSyncInProgress ||
        !panel._liveSession?.id
      ) {
        return;
      }

      panel._liveRosterSyncInProgress = true;

      try {
        const data = await AURUM.LiveAPI.getParticipants(
          panel._liveSession.id
        );

        const participants = data.participants || [];

        const currentUser = participants.find(
          participant => participant.is_current_user
        );

        // If the host removed this user, stop their local media.
        if (
          panel._liveSfuPublisherPeer &&
          (!currentUser || currentUser.status !== 'active')
        ) {
          if (panel._livePreviewStream) {
            panel._livePreviewStream
              .getTracks()
              .forEach(track => track.stop());

            panel._livePreviewStream = null;
          }

          if (panel._liveSfuPublisherPeer) {
            panel._liveSfuPublisherPeer.ontrack = null;
            panel._liveSfuPublisherPeer.close();
            panel._liveSfuPublisherPeer = null;
          }

          panel._liveSfuPublisherSessionId = null;

          const video = panel.querySelector('.arena-live-video');

          if (video) {
            video.pause();
            video.srcObject = null;
          }

          panel.querySelector('.arena-live-video-placeholder')
            ?.classList.remove('is-hidden');

          const feedback = panel.querySelector('.arena-live-feedback');

          if (feedback) {
            feedback.textContent =
              'Your stage access has ended. Your camera and microphone are disconnected.';
          }
        }

        // Only active stage participants affect the viewer stage.
        const stageSignature = participants
          .filter(participant => participant.status === 'active')
          .map(participant => [
            participant.id,
            participant.stage_slot,
            participant.joined_at,
          ].join(':'))
          .sort()
          .join('|');

        const previousSignature = panel._liveSfuStageSignature;

        panel._liveSfuStageSignature = stageSignature;

        // Refresh only the interactive SFU subscription.
        // Keep the traditional Stream fallback untouched.
        if (
          previousSignature !== null &&
          previousSignature !== undefined &&
          previousSignature !== stageSignature &&
          panel._liveSfuViewerPeer &&
          panel._liveSfuViewerPeer.connectionState === 'connected'
        ) {
          const feedback = panel.querySelector('.arena-live-feedback');

          if (feedback) {
            feedback.textContent =
              'The stage has changed. Updating the live participants…';
          }

          await this.closeLiveSfuViewer(panel);

          try {
            await this.connectLiveSfuViewer(
              panel._liveSession.id,
              panel
            );

            if (feedback) {
              feedback.textContent =
                'The interactive stage is up to date.';
            }
          } catch (error) {
            console.warn(
              '[AURUM Live] Stage refresh failed:',
              error.message
            );

            if (feedback) {
              feedback.textContent =
                'The stage changed. Reconnect to refresh the interactive view.';
            }
          }
        }

        await this.loadLiveParticipantControls(panel);

      } catch (error) {
        console.warn(
          '[AURUM Live] Roster synchronization failed:',
          error.message
        );
      } finally {
        panel._liveRosterSyncInProgress = false;
      }
    }, 5000);
  },

  stopLiveRosterSync(panel) {
    if (!panel) return;

    clearInterval(panel._liveRosterSyncTimer);

    panel._liveRosterSyncTimer = null;
    panel._liveRosterSyncInProgress = false;
    panel._liveSfuStageSignature = null;
  },

  bindLiveParticipantControls(panel) {
    if (!panel || panel._liveParticipantControlsBound) return;

    panel._liveParticipantControlsBound = true;

    panel.addEventListener('submit', async event => {
      const form = event.target.closest(
        '[data-live-invite-form]'
      );

      if (!form) return;

      event.preventDefault();

      const input = form.querySelector('[name="username"]');
      const username = input?.value.trim();

      if (!username) return;

      const button = form.querySelector('button');
      const feedback = panel.querySelector('.arena-live-feedback');

      try {
        button.disabled = true;

        if (feedback) {
          feedback.textContent = 'Sending Spotlight invitation…';
        }

        await AURUM.LiveAPI.inviteParticipant(
          panel._liveSession.id,
          username
        );

        form.reset();

        if (feedback) {
          feedback.textContent =
            `Invitation sent to @${username.replace(/^@/, '')}.`;
        }

        await this.loadLiveParticipantControls(panel);

      } catch (error) {
        if (feedback) {
          feedback.textContent =
            error.message || 'Unable to send invitation.';
        }
      } finally {
        button.disabled = false;
      }
    });

    panel.addEventListener('click', async event => {
      const button = event.target.closest(
        '[data-live-participant-action]'
      );

      if (!button || !panel.contains(button)) return;

      const action = button.dataset.liveParticipantAction;
      const session = panel._liveSession;

      if (!session?.id) return;

      const feedback = panel.querySelector('.arena-live-feedback');

      const setFeedback = message => {
        if (feedback) feedback.textContent = message;
      };

      button.disabled = true;

      try {
        if (action === 'accept' || action === 'decline') {
          setFeedback(
            action === 'accept'
              ? 'Accepting your invitation…'
              : 'Declining invitation…'
          );

          await AURUM.LiveAPI.respondToInvitation(
            session.id,
            action
          );

          setFeedback(
            action === 'accept'
              ? 'Invitation accepted. You can now join the stage.'
              : 'Invitation declined.'
          );

        } else if (action === 'remove') {
          const participantId = button.dataset.participantId;

          if (!participantId) return;

          if (!window.confirm(
            'Remove this participant from the Live stage?'
          )) return;

          await AURUM.LiveAPI.removeParticipant(
            session.id,
            participantId
          );

          setFeedback(
            'Participant removed. You can now invite the next Spotlight guest.'
          );

        } else if (action === 'join-stage') {
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error(
              'Camera access requires a supported browser and secure connection.'
            );
          }

          setFeedback('Requesting camera and microphone access…');

          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: 'user',
            },
          });

          panel._livePreviewStream = stream;

          setFeedback('Connecting you to the interactive stage…');

          await this.connectLiveSfuPublisher(
            session.id,
            stream,
            panel
          );

          const video = panel.querySelector('.arena-live-video');
          const placeholder = panel.querySelector(
            '.arena-live-video-placeholder'
          );

          if (video) {
            video.srcObject = stream;
            video.muted = true;
            await video.play().catch(() => {});
          }

                    placeholder?.classList.add('is-hidden');

          setFeedback('You are connected to the interactive stage.');

        } else if (action === 'leave-stage') {
          setFeedback('Disconnecting you from the stage…');

          await AURUM.LiveAPI.leaveParticipant(session.id);

          if (panel._livePreviewStream) {
            panel._livePreviewStream
              .getTracks()
              .forEach(track => track.stop());

            panel._livePreviewStream = null;
          }

          if (panel._liveSfuPublisherPeer) {
            panel._liveSfuPublisherPeer.ontrack = null;
            panel._liveSfuPublisherPeer.onconnectionstatechange = null;
            panel._liveSfuPublisherPeer.close();
            panel._liveSfuPublisherPeer = null;
          }

          panel._liveSfuPublisherSessionId = null;

          const video = panel.querySelector('.arena-live-video');

          if (video) {
            video.pause();
            video.srcObject = null;
          }

          panel.querySelector('.arena-live-video-placeholder')
            ?.classList.remove('is-hidden');

          setFeedback('You have left the interactive stage.');
        }

        await this.loadLiveParticipantControls(panel);

      } catch (error) {
        console.error(
          '[AURUM Live] Participant action failed:',
          error
        );

        setFeedback(
          error.message || 'Unable to complete participant action.'
        );
      } finally {
        button.disabled = false;
      }
    });
  },

  bindLivePanelButtons(panel) {
    panel.querySelectorAll('[data-live-action]').forEach(button => {
      if (button.dataset.bound === '1') return;
      button.dataset.bound = '1';

      button.addEventListener('click', async () => {
        const action = button.dataset.liveAction;
		  if (action === 'watch' || action === 'reconnect') {
  clearTimeout(panel._liveReconnectTimer);
  panel._liveReconnectTimer = null;
  panel._liveReconnectAttempts = 0;
  panel._liveReconnectInProgress = false;
}
        const contextType = panel.dataset.liveContext;
        const contextId = panel.dataset.liveId;
        const session = panel._liveSession;

        const feedback = panel.querySelector('.arena-live-feedback');

        const setFeedback = message => {
          if (feedback) feedback.textContent = message;
        };

        button.disabled = true;

        try {
          if (action === 'create') {
            setFeedback('Creating your Live Session…');
            await AURUM.LiveAPI.create(contextType, contextId);
            await this.refreshLivePanel(panel);
            return;
          }

          if (action === 'refresh') {
            await this.refreshLivePanel(panel);
            return;
          }

          if (action === 'preview') {
            setFeedback('Requesting camera and microphone access…');

            if (!navigator.mediaDevices?.getUserMedia) {
              throw new Error('Camera access requires a supported browser and secure connection.');
            }

            const stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                facingMode: 'user',
              },
            });

            this.closeLiveConnection(panel);
            panel._livePreviewStream = stream;

            const video = panel.querySelector('.arena-live-video');

            if (video) {
              video.srcObject = stream;
              video.muted = true;
              await video.play().catch(() => {});
            }

            panel.querySelector('.arena-live-video-placeholder')
              ?.classList.add('is-hidden');

            setFeedback('Camera and microphone are ready.');
            return;
          }

          if (
  action === 'start' ||
  (action === 'reconnect' && session?.is_host)
) {
            if (!session?.is_host || !session.publish_url) {
              throw new Error('Host broadcast credentials are unavailable. Refresh and try again.');
            }

            let stream = panel._livePreviewStream;

            if (!stream || !stream.active) {
              setFeedback('Requesting camera and microphone access…');

              if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error('Camera access requires a supported browser and secure connection.');
              }

              stream = await navigator.mediaDevices.getUserMedia({
                audio: true,
                video: {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  facingMode: 'user',
                },
              });

              panel._livePreviewStream = stream;
            }

            this.closeLivePeer(panel);

            setFeedback(
              action === 'reconnect'
                ? 'Reconnecting your broadcast…'
                : 'Connecting to Cloudflare Stream…'
            );

            const peer = await this.connectLivePublisher(
              session.publish_url,
              stream,
              panel
            );

            panel._livePeer = peer;

                        if (action === 'start') {
              await AURUM.LiveAPI.start(session.id);

              setFeedback(
                'Broadcast is live. Connecting the interactive stage…'
              );

              try {
                await this.connectLiveSfuPublisher(
                  session.id,
                  stream,
                  panel
                );

                setFeedback(
                  'Your broadcast and interactive stage are connected.'
                );
              } catch (sfuError) {
                console.error(
                  '[AURUM Live SFU] Host publishing failed:',
                  sfuError
                );

                setFeedback(
                  'Your broadcast is live, but the interactive stage could not connect. The traditional broadcast remains available.'
                );
              }

              await this.refreshLivePanel(panel);
            } else {
              setFeedback('Broadcast connection established.');
            }

            return;
          }

          if (
  action === 'watch' ||
  (action === 'reconnect' && !session?.is_host)
) {
            if (!session?.playback_url) {
              throw new Error('The playback address is unavailable.');
            }

            this.closeLivePeer(panel);
            setFeedback('Connecting to the live broadcast…');

                        await this.connectLiveViewer(
              session.playback_url,
              panel
            );

            setFeedback(
              'Broadcast connected. Connecting to the interactive stage…'
            );

            try {
              await this.connectLiveSfuViewer(
                session.id,
                panel
              );

              setFeedback(
                'Connected to the broadcast and interactive stage.'
              );
            } catch (sfuError) {
              console.error(
                '[AURUM Live SFU] Viewer subscription failed:',
                sfuError
              );

              setFeedback(
                'Traditional broadcast connected. Interactive stage is temporarily unavailable.'
              );
            }

            return;
          }

          if (action === 'end') {
            if (!window.confirm('End this Live broadcast now?')) return;

            setFeedback('Ending broadcast…');

            await AURUM.LiveAPI.end(session.id);
            this.closeLiveConnection(panel);

            await this.refreshLivePanel(panel);
            return;
          }

          if (action === 'cancel') {
            if (!window.confirm('Cancel this Live Session?')) return;

            await AURUM.LiveAPI.cancel(session.id);
            this.closeLiveConnection(panel);

            await this.refreshLivePanel(panel);
          }
        } catch (error) {
          console.error('[AURUM Live] Browser session error:', error);

          setFeedback(
            error.message || 'Live could not be started. Please try again.'
          );

          if (action === 'start' || action === 'preview') {
            this.closeLiveConnection(panel);
          } else if (action === 'watch' || action === 'reconnect') {
            this.closeLivePeer(panel);
          }
        } finally {
          button.disabled = false;
        }
      });
    });
  },

		scheduleLiveReconnect(panel, role) {
  if (
    !panel?.isConnected ||
    !panel._liveEverConnected ||
    panel._liveReconnectTimer ||
    panel._liveReconnectInProgress
  ) {
    return;
  }

  const delays = [1500, 3000, 6000];
  const attempt = Number(panel._liveReconnectAttempts || 0);

  if (attempt >= delays.length) {
    const feedback = panel.querySelector('.arena-live-feedback');

    if (feedback) {
      feedback.textContent =
        'Automatic reconnect could not restore Live. Please reconnect manually.';
    }

    return;
  }

  panel._liveReconnectAttempts = attempt + 1;

  const feedback = panel.querySelector('.arena-live-feedback');

  if (feedback) {
    feedback.textContent =
      `Connection interrupted. Automatic reconnect attempt ${attempt + 1} of ${delays.length}…`;
  }

  panel._liveReconnectTimer = setTimeout(async () => {
    panel._liveReconnectTimer = null;

    if (!panel.isConnected) return;

    if (panel._livePeer?.connectionState === 'connected') {
      panel._liveReconnectAttempts = 0;
      return;
    }

    panel._liveReconnectInProgress = true;

    try {
      this.closeLivePeer(panel);

      // Wait for any previous viewer subscription cleanup.
      if (panel._liveSfuViewerCleanupPromise) {
        await panel._liveSfuViewerCleanupPromise;
      }

      const sessionId = panel._liveSession?.id;

      if (!sessionId) {
        throw new Error('Live Session is unavailable.');
      }

      if (role === 'host') {
        const latest = await AURUM.LiveAPI.get(sessionId);
        const session = latest.session;
        const publishUrl = session?.publish_url;
        const stream = panel._livePreviewStream;

        if (!publishUrl) {
          throw new Error('Fresh broadcast credentials are unavailable.');
        }

        if (!stream?.active) {
          throw new Error(
            'Camera or microphone is no longer available. Please reconnect manually.'
          );
        }

        const peer = await this.connectLivePublisher(
          publishUrl,
          stream,
          panel
        );

        panel._livePeer = peer;

        // Restore the interactive host stage when the session is live.
        if (session?.status === 'live') {
          try {
            await this.connectLiveSfuPublisher(
              sessionId,
              stream,
              panel
            );
          } catch (sfuError) {
            console.error(
              '[AURUM Live SFU] Host stage recovery failed:',
              sfuError
            );

            throw new Error(
              'Broadcast recovered, but the interactive stage could not reconnect: ' +
              sfuError.message
            );
          }
        }

      } else {
        const latest = await AURUM.LiveAPI.get(sessionId);
        const playbackUrl = latest.session?.playback_url;

        if (!playbackUrl) {
          throw new Error('Live playback is unavailable.');
        }

        const peer = await this.connectLiveViewer(
          playbackUrl,
          panel
        );

        panel._livePeer = peer;

        // Restore the interactive participant stage as well.
        try {
          await this.connectLiveSfuViewer(
            sessionId,
            panel
          );
        } catch (sfuError) {
          console.error(
            '[AURUM Live SFU] Viewer stage recovery failed:',
            sfuError
          );

          throw new Error(
            'Broadcast recovered, but the interactive stage could not reconnect: ' +
            sfuError.message
          );
        }
      }

      panel._liveReconnectInProgress = false;

      if (
        panel._livePeer?.connectionState === 'connected'
      ) {
        panel._liveReconnectAttempts = 0;

        const currentFeedback = panel.querySelector(
          '.arena-live-feedback'
        );

        if (currentFeedback) {
          currentFeedback.textContent =
            'Live broadcast and interactive stage reconnected.';
        }

      } else {
        this.scheduleLiveReconnect(panel, role);
      }

    } catch (error) {
      panel._liveReconnectInProgress = false;

      const currentFeedback = panel.querySelector(
        '.arena-live-feedback'
      );

      if (currentFeedback) {
        currentFeedback.textContent =
          `Automatic reconnect attempt failed: ${error.message}`;
      }

      this.scheduleLiveReconnect(panel, role);
    }

  }, delays[attempt]);
},

 async waitForLiveConnection(peer, timeout = 20000) {
    if (peer.connectionState === 'connected') {
      return;
    }

    await new Promise((resolve, reject) => {
      let finished = false;

      const cleanup = () => {
        clearTimeout(timer);
        peer.removeEventListener(
          'connectionstatechange',
          check
        );
      };

      const finish = (error = null) => {
        if (finished) return;

        finished = true;
        cleanup();

        if (error) reject(error);
        else resolve();
      };

      const check = () => {
        if (peer.connectionState === 'connected') {
          finish();
        } else if (
          ['failed', 'closed'].includes(peer.connectionState)
        ) {
          finish(
            new Error('The interactive Live connection failed.')
          );
        }
      };

      const timer = setTimeout(() => {
        finish(
          new Error('The interactive Live connection timed out.')
        );
      }, timeout);

      peer.addEventListener(
        'connectionstatechange',
        check
      );

      check();
    });
  },

		scheduleLiveSfuReconnect(panel, role) {
  if (
    !panel?.isConnected ||
    !panel._liveSession?.id ||
    panel._liveSfuReconnectTimer ||
    panel._liveSfuReconnectInProgress
  ) {
    return;
  }

  const delays = [1500, 3000, 6000];

  const attempt = Number(
    panel._liveSfuReconnectAttempts || 0
  );

  if (attempt >= delays.length) {
    const feedback = panel.querySelector(
      '.arena-live-feedback'
    );

    if (feedback) {
      feedback.textContent =
        'The interactive stage could not reconnect automatically. Please reconnect manually.';
    }

    return;
  }

  panel._liveSfuReconnectAttempts = attempt + 1;

  const feedback = panel.querySelector(
    '.arena-live-feedback'
  );

  if (feedback) {
    feedback.textContent =
      `Interactive stage reconnecting (${attempt + 1}/${delays.length})…`;
  }

  panel._liveSfuReconnectTimer = setTimeout(async () => {
    panel._liveSfuReconnectTimer = null;

    if (!panel.isConnected) return;

    panel._liveSfuReconnectInProgress = true;

let retry = false;
    try {
      const sessionId = panel._liveSession?.id;

      if (!sessionId) {
        throw new Error('Live Session is unavailable.');
      }

      if (role === 'host') {
        const stream = panel._livePreviewStream;

        if (!stream?.active) {
          throw new Error(
            'Your camera or microphone is unavailable.'
          );
        }

        const previousPeer = panel._liveSfuPublisherPeer;

        if (previousPeer) {
          previousPeer.onconnectionstatechange = null;
          previousPeer.ontrack = null;
          previousPeer.close();

          panel._liveSfuPublisherPeer = null;
          panel._liveSfuPublisherSessionId = null;
        }

        await this.connectLiveSfuPublisher(
          sessionId,
          stream,
          panel
        );

      } else {
        await this.closeLiveSfuViewer(panel);

        await this.connectLiveSfuViewer(
          sessionId,
          panel
        );
      }

      panel._liveSfuReconnectAttempts = 0;

      if (feedback) {
        feedback.textContent =
          'The interactive stage has reconnected successfully.';
      }

        } catch (error) {
      console.warn(
        '[AURUM Live SFU] Interactive stage reconnection failed:',
        error.message
      );

      if (feedback) {
        feedback.textContent =
          `Interactive stage recovery failed: ${error.message}`;
      }

      retry = true;

    } finally {
      panel._liveSfuReconnectInProgress = false;

      if (retry) {
        this.scheduleLiveSfuReconnect(panel, role);
      }
	}

  }, delays[attempt]);
},

  async connectLiveSfuPublisher(sessionId, stream, panel) {
    if (panel._liveSfuPublisherPeer) {
      throw new Error(
        'An interactive publishing connection already exists.'
      );
    }

    const peer = new RTCPeerConnection();

    panel._liveSfuPublisherPeer = peer;
	peer.onconnectionstatechange = () => {
  if (panel._liveSfuPublisherPeer !== peer) return;

  if (peer.connectionState === 'connected') {
    panel._liveSfuReconnectAttempts = 0;

    clearTimeout(panel._liveSfuReconnectTimer);
    panel._liveSfuReconnectTimer = null;

  } else if (
    ['failed', 'disconnected'].includes(peer.connectionState)
  ) {
    this.scheduleLiveSfuReconnect(panel, 'host');
  }
};

    try {
      const transceivers = [];

      stream.getTracks().forEach(track => {
        const transceiver = peer.addTransceiver(
          track,
          {
            direction: 'sendonly',
            streams: [stream],
          }
        );

        transceivers.push({
          transceiver,
          trackName: track.kind === 'video'
            ? 'camera'
            : 'audio',
        });
      });

      if (!transceivers.length) {
        throw new Error(
          'No camera or microphone tracks are available.'
        );
      }

      const offer = await peer.createOffer();

      await peer.setLocalDescription(offer);

      await this.waitForLiveIce(peer);

      const tracks = transceivers.map(item => {
        const mid = item.transceiver.mid;

        if (mid === null || mid === undefined) {
          throw new Error(
            'A media track could not be assigned to the interactive stage.'
          );
        }

        return {
          mid: String(mid),
          trackName: item.trackName,
        };
      });

      const result = await AURUM.LiveAPI.publishParticipant(
        sessionId,
        peer.localDescription,
        tracks
      );

      if (
        !result?.session_description ||
        result.session_description.type !== 'answer'
      ) {
        throw new Error(
          'The interactive stage returned an invalid publishing answer.'
        );
      }

      await peer.setRemoteDescription(
        result.session_description
      );

      await this.waitForLiveConnection(peer);

      panel._liveSfuPublisherSessionId =
        result.producer_session_id;

      return peer;

    } catch (error) {
	  peer.onconnectionstatechange = null;
      peer.close();

      if (panel._liveSfuPublisherPeer === peer) {
        panel._liveSfuPublisherPeer = null;
      }

      panel._liveSfuPublisherSessionId = null;

      throw error;
    }
  },

  async connectLiveSfuViewer(sessionId, panel) {
	      if (panel._liveSfuViewerCleanupPromise) {
      await panel._liveSfuViewerCleanupPromise;
		  }
    if (panel._liveSfuViewerPeer) {
      if (
        panel._liveSfuViewerPeer.connectionState === 'connected'
      ) {
        return panel._liveSfuViewerPeer;
      }

      await this.closeLiveSfuViewer(panel);
    }

    let subscription = null;

    // Give the host time to finish publishing.
    for (let attempt = 0; attempt < 6; attempt++) {
      subscription = await AURUM.LiveAPI.subscribe(sessionId);

      if (!subscription.waiting_for_publishers) {
        break;
      }

      if (attempt < 5) {
        await new Promise(resolve =>
          setTimeout(resolve, 1200)
        );
      }
    }

    if (
      !subscription ||
      subscription.waiting_for_publishers ||
      !subscription.session_description
    ) {
      if (subscription?.connection_id) {
        AURUM.LiveAPI.closeSubscription(
          sessionId,
          subscription.connection_id
        ).catch(() => {});
      }

      throw new Error(
        'The host has not published interactive stage media yet.'
      );
    }

    const stage = panel.querySelector(
      '.arena-live-sfu-stage'
    );

    if (!stage) {
      AURUM.LiveAPI.closeSubscription(
        sessionId,
        subscription.connection_id
      ).catch(() => {});

      throw new Error(
        'The interactive stage display is unavailable.'
      );
    }

    const peer = new RTCPeerConnection();

    panel._liveSfuViewerPeer = peer;
	peer.onconnectionstatechange = () => {
  if (panel._liveSfuViewerPeer !== peer) return;

  if (peer.connectionState === 'connected') {
    panel._liveSfuReconnectAttempts = 0;

    clearTimeout(panel._liveSfuReconnectTimer);
    panel._liveSfuReconnectTimer = null;

  } else if (
    ['failed', 'disconnected'].includes(peer.connectionState)
  ) {
    this.scheduleLiveSfuReconnect(panel, 'viewer');
  }
};

    const publications = new Map(
      (subscription.publications || []).map(publication => [
        String(publication.mid),
        publication,
      ])
    );

    const participantStreams = new Map();

    stage.innerHTML = '';

    try {
      // Register the media handler BEFORE applying the SFU offer.
      peer.ontrack = event => {
        const mid = String(
          event.transceiver?.mid ?? ''
        );

        const publication = publications.get(mid);

        const participantKey =
          publication?.participant_id ||
          publication?.user_id ||
          `track-${mid}`;

        let participant = participantStreams.get(
          participantKey
        );

        if (!participant) {
          const tile = document.createElement('article');
          tile.className = 'arena-live-sfu-tile';

          const video = document.createElement('video');

          video.autoplay = true;
          video.playsInline = true;
          video.controls = true;
          video.muted = false;
          video.className = 'arena-live-sfu-video';

          const identity = document.createElement('div');
          identity.className = 'arena-live-sfu-identity';

          const label = document.createElement('strong');
          label.className = 'arena-live-sfu-name';

          label.textContent =
            publication?.display_name ||
            publication?.username ||
            'Live participant';

          const liveBadge = document.createElement('span');
          liveBadge.className = 'arena-live-sfu-live-badge';
          liveBadge.textContent = 'LIVE';

          identity.append(label, liveBadge);
          tile.append(video, identity);
          stage.appendChild(tile);

          participant = {
            stream: new MediaStream(),
            video,
          };

          participantStreams.set(
            participantKey,
            participant
          );

          video.addEventListener('click', () => {
            video.play().catch(() => {});
          });
        }

        if (
          !participant.stream.getTracks().some(
            track => track.id === event.track.id
          )
        ) {
          participant.stream.addTrack(event.track);
        }

                participant.video.srcObject = participant.stream;

        // A participant may publish after a sponsor break begins.
        // Apply the active intermission state to newly received tracks.
        if (panel._sponsorBreakMediaState) {
          this.applySponsorBreakMediaState(panel, true);
        }

        participant.video.play().catch(() => {
          const identity =
            participant.video.nextElementSibling;

          if (identity) {
            identity.setAttribute(
              'aria-label',
              'Live video. Tap to enable playback.'
            );
          }
        });
      };

      // The handler is ready; now apply the SFU offer.
      await peer.setRemoteDescription(
        subscription.session_description
      );

      const answer = await peer.createAnswer();

      await peer.setLocalDescription(answer);

      await this.waitForLiveIce(peer);

      await AURUM.LiveAPI.answerSubscription(
        sessionId,
        subscription.connection_id,
        peer.localDescription
      );

      await this.waitForLiveConnection(peer);

      panel._liveSfuViewerConnectionId =
        subscription.connection_id;

      panel._liveSfuViewerSessionId = sessionId;

      return peer;

    } catch (error) {
      peer.close();

      if (panel._liveSfuViewerPeer === peer) {
        panel._liveSfuViewerPeer = null;
      }

      panel._liveSfuViewerConnectionId = null;
      panel._liveSfuViewerSessionId = null;

      if (subscription?.connection_id) {
        try {
          await AURUM.LiveAPI.closeSubscription(
            sessionId,
            subscription.connection_id
          );
        } catch (cleanupError) {
          console.warn(
            '[AURUM Live] Failed to close incomplete subscription:',
            cleanupError.message
          );
        }
      }

      stage.innerHTML = `
        <div class="arena-live-sfu-empty">
          Interactive stage connection unavailable.
        </div>
      `;

      throw error;
    }
  },
		
  waitForLiveIce(peer) {
    if (peer.iceGatheringState === 'complete') {
      return Promise.resolve();
    }

    return new Promise(resolve => {
      let finished = false;

      const finish = () => {
        if (finished) return;
        finished = true;
        peer.removeEventListener('icegatheringstatechange', check);
        resolve();
      };

      const check = () => {
        if (peer.iceGatheringState === 'complete') finish();
      };

      peer.addEventListener('icegatheringstatechange', check);
      setTimeout(finish, 10000);
    });
  },

    async connectLivePublisher(publishUrl, stream, panel) {
    const peer = new RTCPeerConnection();
		panel._livePeer = peer;

    try {
      stream.getTracks().forEach(track => {
        peer.addTrack(track, stream);
      });

      peer.onconnectionstatechange = () => {
  const state = peer.connectionState;
  const feedback = panel.querySelector('.arena-live-feedback');

  if (state === 'connected') {
    panel._liveEverConnected = true;
    panel._liveReconnectAttempts = 0;
    panel._liveReconnectInProgress = false;
    clearTimeout(panel._liveReconnectTimer);
    panel._liveReconnectTimer = null;

    if (feedback) {
      feedback.textContent = 'Your broadcast is connected.';
    }
  } else if (
    ['failed', 'disconnected'].includes(state)
  ) {
    if (feedback) {
      feedback.textContent =
        'Broadcast connection interrupted. Attempting automatic recovery…';
    }

    this.scheduleLiveReconnect(panel, 'host');
  }
};

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await this.waitForLiveIce(peer);

      const response = await fetch(publishUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
        },
        body: peer.localDescription.sdp,
      });

      if (!response.ok) {
        throw new Error(
          `Broadcast connection failed (${response.status}).`
        );
      }

      const answer = await response.text();

      await peer.setRemoteDescription({
        type: 'answer',
        sdp: answer,
      });

      const video = panel.querySelector('.arena-live-video');

      if (video) {
        video.srcObject = stream;
        video.muted = true;
        await video.play().catch(() => {});
      }

      panel.querySelector('.arena-live-video-placeholder')
        ?.classList.add('is-hidden');

      return peer;
    } catch (error) {
      peer.close();
      throw error;
    }
  },
	
    async connectLiveViewer(playbackUrl, panel) {
    const peer = new RTCPeerConnection();
		panel._livePeer = peer;

    try {
      peer.addTransceiver('video', { direction: 'recvonly' });
      peer.addTransceiver('audio', { direction: 'recvonly' });

      peer.ontrack = event => {
        const video = panel.querySelector('.arena-live-video');
        if (!video) return;

        const remoteStream = event.streams[0] ||
          new MediaStream([event.track]);

        panel._liveRemoteStream = remoteStream;
        video.srcObject = remoteStream;

        video.play().catch(() => {});

        panel.querySelector('.arena-live-video-placeholder')
          ?.classList.add('is-hidden');
      };

      peer.onconnectionstatechange = () => {
  const state = peer.connectionState;
  const feedback = panel.querySelector('.arena-live-feedback');

  if (state === 'connected') {
    panel._liveEverConnected = true;
    panel._liveReconnectAttempts = 0;
    panel._liveReconnectInProgress = false;
    clearTimeout(panel._liveReconnectTimer);
    panel._liveReconnectTimer = null;

    if (feedback) {
      feedback.textContent = 'Connected to the live broadcast.';
    }
  } else if (
    ['failed', 'disconnected'].includes(state)
  ) {
    if (feedback) {
      feedback.textContent =
        'Live connection interrupted. Attempting automatic recovery…';
    }

    this.scheduleLiveReconnect(panel, 'viewer');
  }
};

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await this.waitForLiveIce(peer);

      const response = await fetch(playbackUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
        },
        body: peer.localDescription.sdp,
      });

      if (!response.ok) {
        throw new Error(
          `Live playback connection failed (${response.status}).`
        );
      }

      const answer = await response.text();

      await peer.setRemoteDescription({
        type: 'answer',
        sdp: answer,
      });

      panel._livePeer = peer;
      return peer;
    } catch (error) {
      peer.close();
      throw error;
    }
  },

async closeLiveSfuViewer(panel) {
  if (!panel) return;

  // Prevent concurrent cleanup requests for the same subscription.
  if (panel._liveSfuViewerCleanupPromise) {
    return panel._liveSfuViewerCleanupPromise;
  }

  const connectionId =
    panel._liveSfuViewerConnectionId;

  const sessionId =
    panel._liveSfuViewerSessionId ||
    panel._liveSession?.id;

  const peer = panel._liveSfuViewerPeer;

  panel._liveSfuViewerPeer = null;
  panel._liveSfuViewerConnectionId = null;
  panel._liveSfuViewerSessionId = null;

  if (peer) {
    peer.ontrack = null;
    peer.onconnectionstatechange = null;
    peer.close();
  }

  panel.querySelector('.arena-live-sfu-stage')
    ?.replaceChildren();

  const cleanupPromise = (async () => {
    if (!connectionId || !sessionId) return;

    try {
      await AURUM.LiveAPI.closeSubscription(
        sessionId,
        connectionId
      );
    } catch (error) {
      // Preserve the identifiers so a later cleanup attempt
      // can retry closing this exact backend subscription.
      if (!panel._liveSfuViewerConnectionId) {
        panel._liveSfuViewerConnectionId = connectionId;
        panel._liveSfuViewerSessionId = sessionId;
      }

      console.warn(
        '[AURUM Live] Viewer subscription cleanup failed:',
        error.message
      );

      throw error;
    }
  })();

  panel._liveSfuViewerCleanupPromise = cleanupPromise;

  try {
    await cleanupPromise;
  } finally {
    if (
      panel._liveSfuViewerCleanupPromise === cleanupPromise
    ) {
      panel._liveSfuViewerCleanupPromise = null;
    }
  }
},

  closeLivePeer(panel) {
  if (!panel) return;

  if (panel._sponsorBreakPollOwner) {
    this.stopSponsorBreakPolling(
      panel._sponsorBreakPollOwner,
      panel
    );

    panel._sponsorBreakPollOwner = null;
  }

  this.removeSponsorBreakOverlay(panel);

  this.stopLiveRosterSync(panel);
	  clearTimeout(panel._liveSfuReconnectTimer);

panel._liveSfuReconnectTimer = null;
panel._liveSfuReconnectAttempts = 0;
panel._liveSfuReconnectInProgress = false;

    if (panel._liveSfuPublisherPeer) {
      panel._liveSfuPublisherPeer.ontrack = null;
      panel._liveSfuPublisherPeer.onconnectionstatechange = null;
      panel._liveSfuPublisherPeer.close();
      panel._liveSfuPublisherPeer = null;
    }

    // Start cleanup immediately; new subscriptions wait for it.
this.closeLiveSfuViewer(panel).catch(error => {
  console.warn(
    '[AURUM Live] Viewer cleanup did not complete:',
    error.message
  );
});

    panel._liveSfuPublisherSessionId = null;

    if (panel._livePeer) {
      panel._livePeer.ontrack = null;
      panel._livePeer.onconnectionstatechange = null;
      panel._livePeer.close();
      panel._livePeer = null;
    }

    panel._liveRemoteStream = null;

    const video = panel.querySelector('.arena-live-video');

    if (video && !panel._livePreviewStream) {
      video.pause();
      video.srcObject = null;
    }
  },

  closeLiveConnection(panel) {
    if (!panel) return;
	  clearTimeout(panel._liveReconnectTimer);
panel._liveReconnectTimer = null;
panel._liveReconnectAttempts = 0;
panel._liveReconnectInProgress = false;
panel._liveEverConnected = false;

    this.closeLivePeer(panel);

    if (panel._livePreviewStream) {
      panel._livePreviewStream.getTracks().forEach(track => track.stop());
      panel._livePreviewStream = null;
    }

    const video = panel.querySelector('.arena-live-video');

    if (video) {
      video.pause();
      video.srcObject = null;
    }
  },


  /* --------------------------------------------------
     DUELS
  -------------------------------------------------- */
  async loadDuels() {
    const list = document.getElementById('duel-list');
    if (!list) return;
    list.innerHTML = this.skeletons(3);

    try {
      const data  = await AURUM.DuelAPI.getDuels(20, 0);
      const duels = data.duels || [];
      if (!duels.length) {
        list.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">🥊</div>
            <h4>No active duels</h4>
            <p>Challenge someone to a duel.</p>
          </div>`;
        return;
      }
             list.innerHTML = duels.map((d, i) => this.duelHTML(d, i)).join('');
       this.bindDuelEvents();

       duels
         .filter(duel => duel.status === 'active')
         .forEach(duel => {
           const panel = list.querySelector(
             `.arena-live-panel[data-live-id="${CSS.escape(String(duel.id))}"]`
           );

           if (panel) {
             this.mountLivePanel(
               panel,
               'duel',
               duel.id,
               Boolean(duel.is_challenger || duel.is_opponent)
             );
           }
         });
    } catch (err) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">🥊</div>
          <h4>No active duels</h4>
          <p>Challenge someone to a duel.</p>
        </div>`;
    }
  },

  async openDuelById(duelId) {
    try {
      const { duel } = await AURUM.DuelAPI.getDuel(duelId);
      const list = document.getElementById('duel-list');
      if (!duel || !list) throw new Error('Duel is unavailable.');
      const existing = list.querySelector(`[data-duel-card-id="${CSS.escape(String(duelId))}"]`);
      if (existing) { existing.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      const detail = document.createElement('article');
      detail.className = 'challenge-card duel-card-v2 card';
      detail.innerHTML = `<span class="badge badge-muted">Duel</span><h3>${this.escapeHTML(duel.title || 'Duel')}</h3><p>${this.escapeHTML(duel.description || '')}</p><p>Status: ${this.escapeHTML(duel.status || 'unknown')}</p><button class="btn btn-ghost" type="button">Back to active duels</button>`;
      detail.querySelector('button').addEventListener('click', () => detail.remove());
      list.prepend(detail);
      detail.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (error) {
      AURUM.showToast(error.message || 'Could not open this duel.', 'error');
    }
  },

    duelHTML(duel, index, options = {}) {
    const isActive     = duel.status === 'active';
    const isPending     = duel.status === 'pending';
    const isResolved    = duel.status === 'resolved' || duel.status === 'tied';
    const isLoser       = !!duel.is_loser;
    const isQuick       = duel.duel_type === 'quick';

    const secondsLeft = duel.ends_at
      ? Math.max(0, Math.floor((new Date(duel.ends_at) - new Date()) / 1000))
      : 0;

    const challenger = duel.challenger_username || 'Challenger';
    const opponent   = duel.target_username     || 'Opponent';
    const winnerId   = duel.winner_id;
    const isResolved2 = duel.status === 'resolved';
    const amIWinner  = isResolved2 && winnerId &&
      ((duel.is_challenger && winnerId === duel.challenger_id) ||
       (duel.is_opponent   && winnerId === duel.target_id));

    const statusLabel = duel.status === 'tied' ? 'tied — under review' : (duel.status || 'pending');

    return `
      <div class="challenge-card duel-card-v2 card fade-in" data-duel-card-id="${this.escapeHTML(duel.id)}" style="animation-delay:${index * 80}ms;">

        <!-- Duel header -->
        <div class="duel-card-header">
          <span class="badge badge-muted" style="font-size:9px;">
            ${isQuick ? 'quick duel' : 'duel'}
          </span>
          <div style="display:flex;align-items:center;gap:var(--space-3);">
            <button class="duel-icon-btn btn-share-duel" data-duel-id="${duel.id}" title="Share this duel">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                <line x1="8.6" y1="10.6" x2="15.4" y2="6.4"/><line x1="8.6" y1="13.4" x2="15.4" y2="17.6"/>
              </svg>
            </button>
            <span style="font-size:10px;letter-spacing:0.06em;text-transform:uppercase;
              color:${isActive ? 'var(--color-success)' : isResolved
                ? 'var(--color-text-muted)' : 'var(--color-gold)'};">
              ${statusLabel}
            </span>
          </div>
        </div>

        <p class="challenge-title" style="margin: 0;">${duel.title || 'Untitled Duel'}</p>

        <!-- Combatants -->
        <div class="duel-vs-row-v2">
          <div class="duel-combatant ${winnerId === duel.challenger_id ? 'duel-combatant-winner' : ''}">
            <div class="avatar duel-avatar avatar-gold">${AURUM.avatarInnerHTML(duel.challenger_avatar_url, challenger.charAt(0).toUpperCase())}</div>
                        <p class="duel-combatant-name">
              ${challenger}
              ${
                duel.challenger_account_type === 'organization' &&
                Number(duel.challenger_verified) === 1
                  ? '<span class="organization-verified-mark" title="Verified AURUM organization">✓</span>'
                  : ''
              }
            </p>
            ${isActive ? `
              <div class="duel-mini-actions">
				  <button class="duel-icon-btn duel-icon-btn-gold btn-tip-challenger"
  data-duel-id="${duel.id}"
  data-participant-id="${duel.challenger_id}"
  data-currency-code="${duel.currency_code}"
                  title="Tip ${challenger} ₳1">₳</button>
                <button class="duel-icon-btn btn-vote-duel"
                  data-duel-id="${duel.id}" data-participant-id="${duel.challenger_id}"
                  title="Vote ${challenger}">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="10"/>
                  </svg>
                </button>
              </div>
            ` : ''}
          </div>
          <div class="duel-vs-badge">VS</div>
          <div class="duel-combatant ${winnerId === duel.target_id ? 'duel-combatant-winner' : ''}">
            <div class="avatar duel-avatar">${AURUM.avatarInnerHTML(duel.target_avatar_url, opponent.charAt(0).toUpperCase())}</div>
                        <p class="duel-combatant-name">
              ${opponent}
              ${
                duel.target_account_type === 'organization' &&
                Number(duel.target_verified) === 1
                  ? '<span class="organization-verified-mark" title="Verified AURUM organization">✓</span>'
                  : ''
              }
            </p>
            ${isActive ? `
              <div class="duel-mini-actions">
                <button class="duel-icon-btn duel-icon-btn-gold btn-tip-opponent"
  data-duel-id="${duel.id}"
  data-participant-id="${duel.target_id}"
  data-currency-code="${duel.currency_code}"
                  title="Tip ${opponent} ₳1">₳</button>
                <button class="duel-icon-btn btn-vote-duel"
                  data-duel-id="${duel.id}" data-participant-id="${duel.target_id}"
                  title="Vote ${opponent}">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="10"/>
                  </svg>
                </button>
              </div>
            ` : ''}
          </div>
        </div>
        ${isResolved && duel.winner_username ? `
          <div style="text-align:center;padding:var(--space-2);color:var(--color-gold);
            font-size:var(--text-sm);">
            🏆 Winner: @${duel.winner_username}
          </div>
        ` : ''}

        <!-- Stake + countdown -->
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-family:var(--font-mono);font-size:var(--text-sm);
            color:var(--color-gold);">
            ${this.formatChallengeMoney(
  duel.duel_tip_amount || 0,
  duel.currency_code || 'USD'
)} stake
          </span>
          ${isActive ? `
            <span class="duel-countdown mono" style="font-size:var(--text-xs);
              color:var(--color-danger);"
              data-ends="${duel.ends_at}">
              ${AURUM.formatCountdown(secondsLeft)}
            </span>
          ` : ''}
        </div>
		        ${isActive && options.includeLivePanel !== false ? `
  <section
    class="arena-live-panel"
    data-live-id="${this.escapeHTML(duel.id)}"
  ></section>
` : ''}

                ${isResolved && duel.winner_username ? `
          <div style="text-align:center;padding:var(--space-2);color:var(--color-gold);
            font-size:var(--text-sm);">
            🏆 Winner: @${duel.winner_username}
          </div>
        ` : ''}

        <!-- Stake + countdown -->
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-family:var(--font-mono);font-size:var(--text-sm);
            color:var(--color-gold);">
            ${this.formatChallengeMoney(
  duel.duel_tip_amount || 0,
  duel.currency_code || 'USD'
)} stake
          </span>
          ${isActive ? `
            <span class="duel-countdown mono" style="font-size:var(--text-xs);
              color:var(--color-danger);"
              data-ends="${duel.ends_at}">
              ${AURUM.formatCountdown(secondsLeft)}
            </span>
          ` : ''}
        </div>

        <!-- Bottom row: primary action + small icon actions -->
        <div class="duel-bottom-row">

          ${isPending && duel.is_opponent ? `
            <button class="btn btn-primary btn-full btn-sm btn-accept-duel"
              data-duel-id="${duel.id}">Accept</button>
            <button class="duel-icon-btn btn-decline-duel" data-duel-id="${duel.id}" title="Decline">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          ` : ''}

          ${isActive && isQuick && (duel.is_challenger || duel.is_opponent) ? `
            <button class="btn btn-primary btn-full btn-sm btn-play-quick-duel"
              data-duel-id="${duel.id}"
              data-game-type="${duel.quick_game_type}">
              ▶ Play Now
            </button>
          ` : ''}

          ${isLoser ? `
            <button class="duel-icon-btn duel-icon-btn-danger btn-report-duel"
              data-duel-id="${duel.id}" title="Report Cheating">🚩</button>
          ` : ''}

                    ${isActive && duel.is_challenger ? `
            <button class="duel-icon-btn duel-icon-btn-gold btn-announce-duel"
              data-duel-id="${duel.id}" title="Announce to platform">📣</button>
          ` : ''}

          ${amIWinner ? `
            <button class="btn btn-primary btn-full btn-sm btn-share-win"
              data-duel-id="${duel.id}">🏆 Share Your Win</button>
          ` : ''}

        </div>
      </div>
    `;
  },
	
  bindDuelEvents() {
    /* Accept duel */
    document.querySelectorAll('.btn-accept-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const id = btn.dataset.duelId;
        btn.textContent = 'Accepting...';
        btn.disabled    = true;
        try {
          await AURUM.DuelAPI.acceptDuel(id);
          AURUM.showToast('Duel accepted. Fight on.', 'gold');
          this.loadDuels();
        } catch (err) {
          AURUM.showToast(err.message || 'Could not accept.', 'error');
          btn.textContent = 'Accept';
          btn.disabled    = false;
        }
      });
    });

    /* Decline duel */
    document.querySelectorAll('.btn-decline-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const id = btn.dataset.duelId;
        try {
          await AURUM.DuelAPI.declineDuel(id);
          AURUM.showToast('Duel declined.', 'default');
          this.loadDuels();
        } catch (err) {
          AURUM.showToast(err.message || 'Could not decline.', 'error');
        }
      });
    });

        /* Audience tips */
    document.querySelectorAll(
      '.btn-tip-challenger, .btn-tip-opponent'
    ).forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';

      btn.addEventListener('click', async () => {
        const duelId = btn.dataset.duelId;
        const participantId = btn.dataset.participantId;
        const currencyCode = btn.dataset.currencyCode;

        btn.disabled = true;

        try {
          await AURUM.DuelAPI.tip(
            duelId,
            participantId,
            {
              currency_code: currencyCode,
              amount_minor: 100,
              idempotency_key: crypto.randomUUID(),
            }
          );

          AURUM.showToast(
            `Tip sent! 1.00 ${currencyCode}`,
            'gold'
          );

        } catch (err) {
          AURUM.showToast(
            err.message || 'Tip failed.',
            'error'
          );
        } finally {
          btn.disabled = false;
        }
      });
    });
    /* Vote */
    document.querySelectorAll('.btn-vote-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const duelId        = btn.dataset.duelId;
        const participantId = btn.dataset.participantId;
        btn.textContent = 'Voting...';
        btn.disabled    = true;
        try {
          await AURUM.DuelAPI.vote(duelId, participantId);
          AURUM.showToast('Vote cast.', 'gold');
          /* Disable all vote buttons for this duel */
          document.querySelectorAll(
            `.btn-vote-duel[data-duel-id="${duelId}"]`
          ).forEach(b => { b.disabled = true; });
        } catch (err) {
          AURUM.showToast(err.message || 'Vote failed.', 'error');
          btn.textContent = 'Vote';
          btn.disabled    = false;
        }
      });
    });

    /* Play Quick Duel */
    document.querySelectorAll('.btn-play-quick-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        this.openQuickDuelPlay(btn.dataset.duelId, btn.dataset.gameType);
      });
    });

            /* Share win badge */
    document.querySelectorAll('.btn-share-win').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => this.openWinBadge(btn.dataset.duelId));
    });

    /* Share duel */
    document.querySelectorAll('.btn-share-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => this.shareDuel(btn.dataset.duelId));
    });

    /* Report cheating — was previously unwired */
    document.querySelectorAll('.btn-report-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const reason = prompt('Why are you reporting this duel result?');
        if (!reason || !reason.trim()) return;
        try {
          await AURUM.DuelAPI.report(btn.dataset.duelId, reason.trim());
          AURUM.showToast('Report submitted for review.', 'default');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not submit report.', 'error');
        }
      });
    });

    /* Announce */
    document.querySelectorAll('.btn-announce-duel').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const id = btn.dataset.duelId;
        btn.textContent = 'Announcing...';
        btn.disabled    = true;
        try {
          await AURUM.DuelAPI.announce(id);
          AURUM.showToast('Duel announced to the platform!', 'gold');
          btn.textContent = 'Announced ✦';
        } catch (err) {
          AURUM.showToast(err.message || 'Announce failed.', 'error');
          btn.textContent = '📣 Announce';
          btn.disabled    = false;
        }
      });
    });

    /* Live countdown tickers */
    document.querySelectorAll('.duel-countdown[data-ends]').forEach(el => {
      const tick = () => {
        const secs = Math.max(
          0,
          Math.floor((new Date(el.dataset.ends) - new Date()) / 1000)
        );
        el.textContent = AURUM.formatCountdown(secs);
        if (secs > 0) setTimeout(tick, 60000);
        else el.textContent = 'Ended';
      };
      setTimeout(tick, 1000);
    });
  },

  /* FIX: submitDuel now sends the fields the backend actually
     expects — target_username, title, description, duel_tip_amount.
     Previously sent opponent_username, stake_amount, type,
     duration_hours, none of which matched the backend contract,
     and never sent a title at all despite it being required. */
   
        async submitDuel() {
    const title =
      document.getElementById('duel-title')?.value.trim();

    const opponent =
      document.getElementById('duel-opponent')?.value.trim();

    const stake =
      Number(document.getElementById('duel-stake')?.value);

    const currencyCode =
      document.getElementById('duel-currency')?.value || 'USD';

    const description =
      document.getElementById('duel-description')?.value.trim();

    const btn = document.getElementById('btn-submit-duel');

    const duelCurrency = (
  this.arenaCurrencies?.duel || []
).find(item => item.currency_code === currencyCode);

if (!duelCurrency) {
  window.ArenaDuelStudio?.showError(
    'This currency is not available for Duels.'
  );
  return;
}

const exponent = Number(
  duelCurrency.minor_unit_exponent
);

const minimumStakeMinor = Number(
  duelCurrency.minimum_stake_minor
);

const minimumStake =
  minimumStakeMinor / Math.pow(10, exponent);

    if (!title) {
      window.ArenaDuelStudio?.showError(
        'Add a Duel title before sending.'
      );
      return;
    }

    if (!opponent) {
      window.ArenaDuelStudio?.showError(
        'Enter the username of your opponent.'
      );
      return;
    }

    if (
      !minimumStake ||
      !Number.isFinite(stake) ||
      stake < minimumStake
    ) {
      window.ArenaDuelStudio?.showError(
        `The minimum stake is ${minimumStake || 0} ${currencyCode}.`
      );
      return;
    }

    const multiplier = Math.pow(10, exponent);

const stakeAmountMinor = Math.round(
  stake * multiplier
);

if (
  !Number.isSafeInteger(stakeAmountMinor) ||
  Math.abs(stake - stakeAmountMinor / multiplier) > 0.0000001
) {
  window.ArenaDuelStudio?.showError(
    `Enter a valid stake with no more than ${exponent} decimal places.`
  );
  return;
}

if (stakeAmountMinor < minimumStakeMinor) {
  window.ArenaDuelStudio?.showError(
    `The minimum stake is ${minimumStake} ${currencyCode}.`
  );
  return;
}
    btn.textContent = 'Sending invitation...';
    btn.disabled = true;

    try {
      await AURUM.DuelAPI.createDuel({
        target_username: opponent.replace(/^@/, ''),
        title,
        description: description || null,
        currency_code: currencyCode,
        stake_amount_minor: stakeAmountMinor,
        duel_type: 'proof',
        quick_game_type: null,
      });

      window.ArenaDuelStudio?.clearDraft();
      window.ArenaDuelStudio?.close();

      document.getElementById('duel-title').value = '';
      document.getElementById('duel-opponent').value = '';
      document.getElementById('duel-description').value = '';
      document.getElementById('duel-stake').value = '10';
      document.getElementById('duel-currency').value =
  window.App?.walletPreferredCurrency || 'NGN';

      window.ArenaDuelStudio?.updateStakeMinimum();

      AURUM.showToast(
        'Your Duel invitation has been sent!',
        'gold'
      );

      this.loadDuels();

    } catch (err) {
      window.ArenaDuelStudio?.showError(
        err.message || 'Could not create your Duel.'
      );

    } finally {
      btn.textContent = 'Send Duel Invitation';
      btn.disabled = false;
    }
  },

      /* --------------------------------------------------
     WIN BADGE
  -------------------------------------------------- */
  async openWinBadge(duelId) {
    document.getElementById('duel-win-badge-modal').style.display = 'flex';
    const area = document.getElementById('win-badge-area');
    area.innerHTML = `<p style="color:var(--color-text-muted);padding:var(--space-8) 0;">Loading...</p>`;

    try {
      const data = await AURUM.DuelAPI.getDuel(duelId);
      const duel = data.duel || data;
      this.activeWinBadgeDuel = duel;

      const winnerIsChallenger = duel.winner_id === duel.challenger_id;
      const winnerName   = winnerIsChallenger ? duel.challenger_username : duel.target_username;
      const winnerAvatar = winnerIsChallenger ? duel.challenger_avatar_url : duel.target_avatar_url;
      const loserName    = winnerIsChallenger ? duel.target_username : duel.challenger_username;
      const audiencePot  = (duel.audience_tips_challenger || 0) + (duel.audience_tips_target || 0);
      const totalWon     = (duel.duel_tip_amount || 0) * 2 + audiencePot;

      area.innerHTML = `
        <div class="win-badge-card">
          <div class="win-badge-bg-grid"></div>
          <div class="win-badge-content">
            <div class="win-badge-top">
              <span class="win-badge-logo">AURUM</span>
              <span class="win-badge-tag">DUEL WIN</span>
            </div>
            <div class="win-badge-trophy">🏆</div>
            <div class="avatar win-badge-avatar avatar-gold">${AURUM.avatarInnerHTML(winnerAvatar, winnerName.charAt(0).toUpperCase())}</div>
            <p class="win-badge-name">${winnerName}</p>
            <p class="win-badge-sub">defeated @${loserName}</p>
            <p class="win-badge-title">"${duel.title}"</p>
            <div class="win-badge-divider"></div>
            <div class="win-badge-stat-row">
              <div class="win-badge-stat">
                <span class="win-badge-stat-value">${AURUM.formatAmount(totalWon)}</span>
                <span class="win-badge-stat-label">Won</span>
              </div>
            </div>
            <div class="win-badge-footer">
              <span style="font-size:9px;letter-spacing:0.1em;color:rgba(201,168,76,0.5);">tryaurum.store</span>
            </div>
          </div>
        </div>
        <button class="btn btn-primary btn-full" style="margin-top:var(--space-4);" id="btn-share-win-badge">Share This Win</button>
        <button class="btn btn-ghost btn-full" style="margin-top:var(--space-2);" onclick="document.getElementById('duel-win-badge-modal').style.display='none';">Close</button>
      `;

      document.getElementById('btn-share-win-badge')
        ?.addEventListener('click', () => this.shareWinBadge(duel, winnerName, loserName));
    } catch (err) {
      area.innerHTML = `<p style="color:var(--color-danger);padding:var(--space-8) 0;">Could not load duel.</p>`;
    }
  },

  async shareWinBadge(duel, winnerName, loserName) {
    const url  = `https://tryaurum.store/duel/${duel.id}`;
    const text = `🏆 ${winnerName} just won a duel against @${loserName} on AURUM — "${duel.title}". Check it out: ${url}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'AURUM Duel Win', text, url });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      AURUM.showToast('Win copied — paste it anywhere!', 'gold');
    } catch (err) {
      AURUM.showToast(url, 'default', 5000);
    }
  },

  /* --------------------------------------------------
     SHARE DUEL
  -------------------------------------------------- */
  async shareDuel(duelId) {
    const url  = `https://tryaurum.store/duel/${duelId}`;
    const text = `⚔️ Check out this duel on AURUM — tip or vote for who you think wins: ${url}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'AURUM Duel', text, url });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      AURUM.showToast('Duel link copied!', 'gold');
    } catch (err) {
      AURUM.showToast(url, 'default', 5000);
    }
  },

  /* --------------------------------------------------
     QUICK DUEL — PLAY SCREEN
  -------------------------------------------------- */
  openQuickDuelPlay(duelId, gameType) {
    this.activeQuickDuelId = duelId;
    document.getElementById('qd-play-title').textContent =
      gameType === 'trivia' ? 'Trivia Duel' : 'Reflex Tap';
    document.getElementById('quick-duel-play-modal').style.display = 'flex';
    this.startQuickDuelCountdown(gameType);
  },

  startQuickDuelCountdown(gameType) {
    const area = document.getElementById('qd-play-area');
    const seq  = ['Ready', '3', '2', '1', 'GO'];
    let i = 0;
    area.innerHTML = `<div style="font-size:48px;font-weight:900;color:var(--color-gold);padding:var(--space-8) 0;" id="qd-countdown-num">${seq[0]}</div>`;
    const numEl = document.getElementById('qd-countdown-num');
    const iv = setInterval(() => {
      i++;
      if (i >= seq.length) {
        clearInterval(iv);
        if (gameType === 'trivia') this.runTriviaGame();
        else this.runReflexTapGame();
        return;
      }
      numEl.textContent = seq[i];
    }, 550);
  },

  runReflexTapGame() {
    const area = document.getElementById('qd-play-area');
    let taps = 0;
    let timeLeft = 5;
    area.innerHTML = `
      <p style="color:var(--color-text-muted);margin-bottom:var(--space-2);">Tap as fast as you can!</p>
      <div style="font-size:14px;color:var(--color-danger);margin-bottom:var(--space-3);" id="qd-timer">${timeLeft}s</div>
      <div style="font-size:40px;font-weight:900;color:var(--color-gold);margin-bottom:var(--space-4);" id="qd-tap-count">0</div>
      <button class="btn btn-primary btn-full" id="qd-tap-btn" style="padding:var(--space-6);font-size:18px;">TAP</button>
    `;
    const tapBtn  = document.getElementById('qd-tap-btn');
    const countEl = document.getElementById('qd-tap-count');
    const timerEl = document.getElementById('qd-timer');

    tapBtn.addEventListener('click', () => {
      taps++;
      countEl.textContent = taps;
    });

    const iv = setInterval(() => {
      timeLeft--;
      timerEl.textContent = `${timeLeft}s`;
      if (timeLeft <= 0) {
        clearInterval(iv);
        tapBtn.disabled = true;
        this.finishQuickDuelGame(taps);
      }
    }, 1000);
  },

  runTriviaGame() {
    this.qdTriviaIndex   = 0;
    this.qdTriviaCorrect = 0;
    this.qdTriviaStartTime = Date.now();
    this.renderTriviaQuestion();
  },

  renderTriviaQuestion() {
    const area = document.getElementById('qd-play-area');
    const q    = this.TRIVIA_QUESTIONS[this.qdTriviaIndex];
    area.innerHTML = `
      <p style="color:var(--color-text-muted);font-size:12px;margin-bottom:var(--space-2);">Question ${this.qdTriviaIndex + 1} of ${this.TRIVIA_QUESTIONS.length}</p>
      <p style="font-weight:700;font-size:15px;margin-bottom:var(--space-4);">${q.q}</p>
      <div style="display:flex;flex-direction:column;gap:var(--space-2);">
        ${q.options.map((opt, idx) => `
          <button class="btn btn-outline btn-full qd-trivia-option" data-idx="${idx}">${opt}</button>
        `).join('')}
      </div>
    `;
    document.querySelectorAll('.qd-trivia-option').forEach(btn => {
      btn.addEventListener('click', () => this.answerTriviaQuestion(parseInt(btn.dataset.idx, 10)));
    });
  },

  answerTriviaQuestion(idx) {
    const q = this.TRIVIA_QUESTIONS[this.qdTriviaIndex];
    if (idx === q.correct) this.qdTriviaCorrect++;
    this.qdTriviaIndex++;

    if (this.qdTriviaIndex >= this.TRIVIA_QUESTIONS.length) {
      const elapsedSeconds = (Date.now() - this.qdTriviaStartTime) / 1000;
      // Speed bonus baked into one score number: each correct answer is
      // worth 100 points, minus total seconds taken, floored at 0.
      const rawScore = this.qdTriviaCorrect * 100 - Math.floor(elapsedSeconds);
      this.finishQuickDuelGame(Math.max(0, rawScore));
    } else {
      this.renderTriviaQuestion();
    }
  },

  finishQuickDuelGame(score) {
    const area = document.getElementById('qd-play-area');
    area.innerHTML = `<p style="color:var(--color-text-muted);">Submitting your score...</p>`;
    this.submitQuickDuelScore(this.activeQuickDuelId, score);
  },

  async submitQuickDuelScore(duelId, score) {
    const area = document.getElementById('qd-play-area');
    try {
      const result = await AURUM.DuelAPI.submitScore(duelId, score);

      if (result.waiting_on_opponent) {
        area.innerHTML = `
          <div style="font-size:32px;margin-bottom:var(--space-2);">⏳</div>
          <p style="font-weight:700;">Score submitted: ${score}</p>
          <p style="color:var(--color-text-muted);font-size:13px;margin-top:var(--space-2);">Waiting on your opponent to finish...</p>
          <button class="btn btn-ghost btn-full" style="margin-top:var(--space-4);" onclick="document.getElementById('quick-duel-play-modal').style.display='none';">Close</button>
        `;
      } else if (result.tied) {
        area.innerHTML = `
          <div style="font-size:32px;margin-bottom:var(--space-2);">🤝</div>
          <p style="font-weight:700;">It's a tie!</p>
          <p style="color:var(--color-text-muted);font-size:13px;margin-top:var(--space-2);">Sent to admin review to decide the winner.</p>
          <button class="btn btn-primary btn-full" style="margin-top:var(--space-4);" onclick="document.getElementById('quick-duel-play-modal').style.display='none';">Close</button>
        `;
      } else {
        const myUserId = AURUM.ProfileCache.get()?.id;
        const won      = result.winner_id === myUserId;
        area.innerHTML = `
          <div style="font-size:32px;margin-bottom:var(--space-2);">${won ? '🏆' : '💔'}</div>
          <p style="font-weight:700;font-size:18px;color:${won ? 'var(--color-gold)' : 'var(--color-text)'};">${won ? 'You Won!' : 'You Lost'}</p>
          <p style="color:var(--color-text-muted);font-size:13px;margin-top:var(--space-2);">
            ${result.challenger_score} - ${result.target_score}
          </p>
          <button class="btn btn-primary btn-full" style="margin-top:var(--space-4);" onclick="document.getElementById('quick-duel-play-modal').style.display='none';">Close</button>
        `;
        this.loadDuels();
      }
    } catch (err) {
      area.innerHTML = `
        <p style="color:var(--color-danger);">${err.message || 'Could not submit score.'}</p>
        <button class="btn btn-ghost btn-full" style="margin-top:var(--space-4);" onclick="document.getElementById('quick-duel-play-modal').style.display='none';">Close</button>
      `;
    }
  },

  /* --------------------------------------------------
     CREWS
  -------------------------------------------------- */
  async loadCrews() {
    const list = document.getElementById('crew-list');
    if (!list) return;
    list.innerHTML = this.skeletons(3);

    try {
      const data  = await AURUM.CrewAPI.getCrews(20, 0);
      const crews = data.crews || [];
      if (!crews.length) {
        list.innerHTML = `
          <div class="empty-state">
            <div class="empty-state-icon">⚔️</div>
            <h4>No crews yet</h4>
            <p>Create the first crew.</p>
          </div>`;
        return;
      }
      list.innerHTML = crews.map((c, i) => this.crewHTML(c, i)).join('');
      this.bindCrewEvents();
    } catch (err) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">⚔️</div>
          <h4>No crews yet</h4>
          <p>Create the first crew.</p>
        </div>`;
    }
  },

  crewHTML(crew, index) {
    return `
      <div class="challenge-card card fade-in" style="animation-delay:${index * 80}ms;">
        <div class="challenge-top" ${crew.user_member ? `style="cursor:pointer;" data-crew-chat-id="${crew.id}" data-crew-chat-name="${this.escapeHTML(crew.name)}"` : ''}>
          <div class="challenge-icon">⚔️</div>
          <div class="challenge-info">
            <p class="challenge-title">${crew.name}</p>
			<div class="challenge-meta">
              <span class="badge badge-muted" style="font-size:9px;">
                ${crew.member_count || 0} members
              </span>
            </div>
          </div>
        </div>
        ${crew.description ? `
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            line-height:1.6;">${crew.description}</p>
        ` : ''}
                <div style="display:flex;gap:var(--space-2);">
          ${crew.user_member ? `
            <button class="btn btn-outline btn-full btn-sm" disabled>Member ✦</button>
          ` : crew.is_locked ? `
            <button class="btn btn-outline btn-full btn-sm btn-request-join-crew"
              data-crew-id="${crew.id}">Request to Join</button>
          ` : `
            <button class="btn btn-outline btn-full btn-sm btn-join-crew"
              data-crew-id="${crew.id}">Join Crew</button>
          `}
          ${crew.user_member ? `
            <button class="btn btn-ghost btn-sm btn-chat-crew"
              data-crew-id="${crew.id}"
              data-crew-name="${crew.name}"
              style="flex-shrink:0;">💬 Chat</button>
            <button class="btn btn-ghost btn-sm btn-battle-crew"
              data-crew-id="${crew.id}"
              style="flex-shrink:0;">⚔️ Battle</button>
          ` : ''}
        </div>
      </div>
    `;
  },

    bindCrewEvents() {
    document.querySelectorAll('.btn-join-crew').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const id = btn.dataset.crewId;
        btn.textContent = 'Joining...';
        btn.disabled    = true;
        try {
          await AURUM.CrewAPI.joinCrew(id);
          AURUM.showToast('Crew joined!', 'gold');
          btn.textContent = 'Member ✦';
        } catch (err) {
          AURUM.showToast(err.message || 'Could not join.', 'error');
          btn.textContent = 'Join Crew';
          btn.disabled    = false;
        }
      });
    });

    document.querySelectorAll('.btn-request-join-crew').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async () => {
        const id = btn.dataset.crewId;
        btn.textContent = 'Sending...';
        btn.disabled    = true;
        try {
          await AURUM.CrewAPI.requestToJoin(id);
          AURUM.showToast('Join request sent to the captain.', 'gold');
          btn.textContent = 'Requested';
        } catch (err) {
          AURUM.showToast(err.message || 'Could not send request.', 'error');
          btn.textContent = 'Request to Join';
          btn.disabled    = false;
        }
      });
    });

    document.querySelectorAll('.btn-battle-crew').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        this.activeBattleCrewId = btn.dataset.crewId;
        document.getElementById('crew-battle-title').value = '';
        document.getElementById('crew-battle-target').value = '';
        document.getElementById('create-crew-battle-modal').style.display = 'flex';
      });
    });

    document.querySelectorAll('.btn-chat-crew').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        this.openCrewChat(btn.dataset.crewId, btn.dataset.crewName);
      });
    });
    document.querySelectorAll('[data-crew-detail-id]').forEach(el => {
      if (el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('click', () => {
        this.openCrewDetail(el.dataset.crewDetailId);
      });
    });
	  document.querySelectorAll('[data-crew-chat-id]').forEach(el => {
      if (el.dataset.bound) return;
      el.dataset.bound = '1';
      el.addEventListener('click', () => {
        this.openCrewChat(el.dataset.crewChatId, el.dataset.crewChatName);
      });
    });
  },

/* --------------------------------------------------
     CREW CHAT
  -------------------------------------------------- */
  activeChatCrewId: null,
  chatSocket:       null,
  crewMemberNames:  {},
  async openCrewDetail(crewId) {
    const modal = document.getElementById('crew-detail-modal');
    const body  = document.getElementById('crew-detail-body');
    document.getElementById('crew-detail-title').textContent = 'Loading...';
    body.innerHTML = '';
    modal.style.display = 'flex';
    try {
      const { crew } = await AURUM.CrewAPI.getCrew(crewId);
      document.getElementById('crew-detail-title').textContent = crew.name;
      let me = AURUM.ProfileCache.get();
      if (!me) {
        try { me = (await AURUM.AuthAPI.me()).user; } catch { me = null; }
      }
      const myMembership = (crew.members || []).find(m => m.user_id === me?.id);
      const isCaptain = myMembership?.role === 'captain';
      const isModerator = myMembership?.role === 'moderator';
      this.activeDetailCrewId = crewId;
      const membersHTML = (crew.members || []).map(m => {
        const canPromote = isCaptain && m.user_id !== me?.id && m.role !== 'captain';
        const canMute    = (isCaptain || isModerator) && m.user_id !== me?.id && m.role !== 'captain';
        const canKick    = isCaptain && m.user_id !== me?.id && m.role !== 'captain';
        const actionable = canPromote || canMute || canKick;
        return `
        <div class="${actionable ? 'btn-member-row' : ''}"
          style="display:flex;justify-content:space-between;align-items:center;
            padding:var(--space-2) 0;border-bottom:1px solid var(--color-border);${actionable ? 'cursor:pointer;' : ''}"
          ${actionable ? `data-user-id="${m.user_id}" data-username="${this.escapeHTML(m.username)}" data-role="${m.role}" data-can-promote="${canPromote}" data-can-mute="${canMute}" data-can-kick="${canKick}"` : ''}>
          <div style="display:flex;align-items:center;gap:var(--space-2);">
            <div class="avatar avatar-sm" style="width:24px;height:24px;font-size:11px;">${AURUM.avatarInnerHTML(m.avatar_url, this.escapeHTML(m.username).charAt(0).toUpperCase())}</div>
            <span>${this.escapeHTML(m.username)}</span>
          </div>
          <div style="display:flex;gap:var(--space-2);align-items:center;">
            <span class="badge badge-muted" style="font-size:9px;">${m.role}</span>
            ${actionable ? `<span style="color:var(--color-text-muted);font-size:11px;">›</span>` : ''}
          </div>
        </div>
      `;
      }).join('');
      body.innerHTML = `
        ${crew.description ? `
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            line-height:1.6;margin-bottom:var(--space-3);">${this.escapeHTML(crew.description)}</p>
        ` : ''}
        <div class="crew-status-strip">
          <span class="crew-status-pill">${crew.member_count || 0} Members</span>
          <span class="crew-status-pill ${crew.is_locked ? 'crew-status-pill-locked' : 'crew-status-pill-open'}">
            ${crew.is_locked ? '🔒 Locked' : '🔓 Open'}
          </span>
          ${crew.is_frozen ? `<span class="crew-status-pill crew-status-pill-frozen">⚠ Frozen</span>` : ''}
        </div>

        <div class="crew-action-row">
          ${myMembership && !isCaptain ? `
            <button class="btn btn-outline btn-sm" id="btn-detail-leave">Leave Crew</button>
          ` : ''}
          ${isCaptain ? `
            <button class="btn btn-outline btn-sm" id="btn-detail-toggle-lock" data-locked="${crew.is_locked ? '1' : '0'}">
              ${crew.is_locked ? 'Unlock Crew' : 'Lock Crew'}
            </button>
          ` : ''}
        </div>

        ${isCaptain ? `
          <div class="crew-danger-zone">
            <p class="crew-danger-zone-label">Danger Zone</p>
            <button class="btn btn-danger btn-sm btn-full" id="btn-detail-disband">Disband Crew</button>
          </div>
        ` : ''}
        ${isCaptain ? `
          <div style="margin-bottom:var(--space-3);">
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Invite by Username</p>
            <div style="display:flex;gap:var(--space-2);">
              <input class="input" id="crew-invite-username-input" placeholder="@username" style="flex:1;" />
              <button class="btn btn-outline btn-sm" id="btn-send-crew-invite">Invite</button>
            </div>
          </div>
          <div style="margin-bottom:var(--space-3);">
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Invite Link</p>
            <button class="btn btn-outline btn-sm btn-full" id="btn-copy-crew-invite-link" data-invite-code="${crew.invite_code || ''}">🔗 Copy Invite Link</button>
          </div>
          <div id="crew-detail-requests-section" style="margin-bottom:var(--space-3);"></div>
		  <div id="crew-detail-delegations-section" style="margin-bottom:var(--space-3);"></div>
        ` : ''}
        <div style="margin-bottom:var(--space-3);">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Crew Wallet</p>
          <p class="mono" style="font-size:var(--text-lg);">$${(crew.balance_usd || 0).toFixed(2)}</p>
          ${isCaptain ? `<button class="btn btn-outline btn-sm" id="btn-detail-new-spend" style="margin-top:var(--space-1);">Request Spend</button>` : ''}
        </div>
                <div style="margin-bottom:var(--space-3);">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Wallet Activity</p>
          <div id="crew-detail-transactions"><p style="font-size:var(--text-sm);color:var(--color-text-muted);">Loading...</p></div>
        </div>
        <div id="crew-detail-battle-section"></div>
        <div class="crew-rules-block">
          <div class="crew-rules-header">
            <p class="crew-rules-label">✦ Crew Codex</p>
            ${isCaptain ? `<button class="btn btn-ghost btn-sm" id="btn-detail-edit-rules">Edit</button>` : ''}
          </div>
          ${crew.rules ? `<p class="crew-rules-text">${this.escapeHTML(crew.rules)}</p>` : `<p class="crew-rules-empty">No rules set yet.</p>`}
          <div id="crew-detail-rules-form" style="display:none;margin-top:var(--space-2);">
            <textarea class="input" id="rules-textarea" maxlength="2000" rows="4" style="width:100%;margin-bottom:var(--space-2);" placeholder="Crew rules (2000 char max)">${crew.rules ? this.escapeHTML(crew.rules) : ''}</textarea>
            <div style="display:flex;gap:var(--space-2);">
              <button class="btn btn-primary btn-sm" id="btn-save-rules">Save</button>
              <button class="btn btn-ghost btn-sm" id="btn-cancel-rules">Cancel</button>
            </div>
          </div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--space-1);">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;">Members</p>
          <button class="btn btn-ghost btn-sm" id="btn-detail-open-chat">💬 Chat</button>
        </div>
        <div>
          ${membersHTML}
        </div>
      `;
      document.getElementById('btn-detail-open-chat')
        ?.addEventListener('click', () => {
          modal.style.display = 'none';
          this.openCrewChat(crewId, crew.name);
        });
      document.querySelectorAll('.btn-member-row').forEach(row => {
        row.addEventListener('click', () => {
          this.activeActionCrewId = crewId;
this.activeActionUserId = row.dataset.userId;
this.activeActionUsername = row.dataset.username;
this.activeActionRole = row.dataset.role;

document.getElementById('member-action-title').textContent =
  row.dataset.username;

const promoteBtn = document.getElementById('btn-action-promote');

promoteBtn.style.display =
  row.dataset.canPromote === 'true' ? 'block' : 'none';
          document.getElementById('btn-action-mute').style.display = row.dataset.canMute === 'true' ? 'block' : 'none';
          document.getElementById('btn-action-kick').style.display = row.dataset.canKick === 'true' ? 'block' : 'none';
          document.getElementById('member-action-modal').style.display = 'flex';
        });
      });
      this.loadCrewWalletTransactions(crewId, myMembership?.role);
      this.loadCrewBattleSection(crewId, me?.id);
      if (isCaptain) {
        this.loadCrewRequestsSection(crewId);
		  this.loadCrewDelegationsSection(crewId, crew.members || []);
		  
                document.getElementById('btn-send-crew-invite')
          ?.addEventListener('click', async () => {
            const input = document.getElementById('crew-invite-username-input');
            const username = input?.value.trim().replace(/^@/, '');
            if (!username) return AURUM.showToast('Enter a username.', 'error');
            try {
              await AURUM.CrewAPI.inviteToCrew(crewId, username);
              AURUM.showToast(`Invite sent to @${username}.`, 'gold');
              input.value = '';
            } catch (err) {
              AURUM.showToast(err.message || 'Could not send invite.', 'error');
            }
          });
        document.getElementById('btn-copy-crew-invite-link')
          ?.addEventListener('click', async (e) => {
            const code = e.currentTarget.dataset.inviteCode;
            if (!code) return AURUM.showToast('No invite link available for this crew.', 'error');
            const url = `https://tryaurum.store/?crew=${code}`;
            try {
              await navigator.clipboard.writeText(url);
              AURUM.showToast('Invite link copied!', 'gold');
            } catch (err) {
              AURUM.showToast(url, 'default', 5000);
            }
          });
      }
      document.getElementById('btn-detail-new-spend')
        ?.addEventListener('click', () => {
          this.activeSpendCrewId = crewId;
          document.getElementById('spend-amount-input').value = '';
          document.getElementById('spend-reason-input').value = '';
          document.getElementById('request-spend-modal').style.display = 'flex';
        });
      document.getElementById('btn-detail-leave')
        ?.addEventListener('click', async () => {
          if (!confirm('Leave this crew?')) return;
          try {
            await AURUM.CrewAPI.leaveCrew(crewId);
            AURUM.showToast('You left the crew.', 'default');
            modal.style.display = 'none';
            this.loadCrews();
          } catch (err) {
            AURUM.showToast(err.message || 'Could not leave crew.', 'error');
          }
        });
      document.getElementById('btn-detail-toggle-lock')
        ?.addEventListener('click', async (e) => {
          const nowLocked = e.target.dataset.locked === '1';
          try {
            await AURUM.CrewAPI.setLocked(crewId, !nowLocked);
            AURUM.showToast(nowLocked ? 'Crew unlocked.' : 'Crew locked.', 'default');
            this.openCrewDetail(crewId);
          } catch (err) {
            AURUM.showToast(err.message || 'Could not update lock status.', 'error');
          }
        });
      document.getElementById('btn-detail-disband')
        ?.addEventListener('click', async () => {
          const typed = prompt(`This permanently deletes "${crew.name}" and splits the crew wallet among members. Type the crew name to confirm.`);
          if (typed !== crew.name) {
            if (typed !== null) AURUM.showToast('Crew name did not match. Disband cancelled.', 'error');
            return;
          }
          try {
            const result = await AURUM.CrewAPI.disbandCrew(crewId);
            AURUM.showToast(`Crew disbanded. $${(result.total_split_usd || 0).toFixed(2)} split among ${result.members_paid} member(s).`, 'default');
            modal.style.display = 'none';
            this.loadCrews();
          } catch (err) {
            AURUM.showToast(err.message || 'Could not disband crew.', 'error');
          }
        });
      document.getElementById('btn-detail-edit-rules')
        ?.addEventListener('click', () => {
          const form = document.getElementById('crew-detail-rules-form');
          form.style.display = form.style.display === 'none' ? 'block' : 'none';
        });
      document.getElementById('btn-cancel-rules')
        ?.addEventListener('click', () => {
          document.getElementById('crew-detail-rules-form').style.display = 'none';
        });
      document.getElementById('btn-save-rules')
        ?.addEventListener('click', async () => {
          const rules = document.getElementById('rules-textarea').value.trim();
          if (rules.length > 2000) return AURUM.showToast('Rules must be 2000 characters or less.', 'error');
          try {
            await AURUM.CrewAPI.setRules(crewId, rules);
            AURUM.showToast('Rules updated.', 'default');
            this.openCrewDetail(crewId);
          } catch (err) {
            AURUM.showToast(err.message || 'Could not update rules.', 'error');
          }
        });
      } catch (err) {
      body.innerHTML = `<p style="color:var(--color-danger);">Failed to load crew.</p>`;
      AURUM.showToast(err.message || 'Could not load crew.', 'error');
    }
  },
  async loadCrewWalletTransactions(crewId, myRole) {
    const container = document.getElementById('crew-detail-transactions');
    if (!container) return;
    try {
      const { transactions } = await AURUM.CrewAPI.getWalletTransactions(crewId);
      if (!transactions || !transactions.length) {
        container.innerHTML = `<p style="font-size:var(--text-sm);color:var(--color-text-muted);">No activity yet.</p>`;
        return;
      }
      container.innerHTML = transactions.map(t => {
        const statusColor = t.status === 'executed' ? 'var(--color-text-muted)'
          : t.status === 'vetoed' ? 'var(--color-danger)' : 'var(--color-gold, orange)';
        const canAct = myRole === 'moderator' && t.status === 'pending_cosign';
        const canFlag = myRole === 'member' && t.status === 'executed';
        return `
          <div style="padding:var(--space-2) 0;border-bottom:1px solid var(--color-border);${canAct ? 'cursor:pointer;' : ''}"
            ${canAct ? `class="btn-review-cosign" data-txn-id="${t.id}" data-amount="${t.amount_usd}" data-reason="${this.escapeHTML(t.reason || '')}" data-by="${this.escapeHTML(t.initiated_by_username || 'unknown')}" data-required="${t.required_cosigns}"` : ''}>
            <div style="display:flex;justify-content:space-between;">
              <span class="mono">-$${t.amount_usd.toFixed(2)}</span>
              <span style="font-size:10px;color:${statusColor};text-transform:uppercase;">${t.status.replace('_', ' ')}</span>
            </div>
            <p style="font-size:var(--text-sm);color:var(--color-text-muted);">${this.escapeHTML(t.reason || '')}</p>
            <p style="font-size:11px;color:var(--color-text-muted);">by ${this.escapeHTML(t.initiated_by_username || 'unknown')}${t.status === 'pending_cosign' ? ` · needs ${t.required_cosigns} co-sign(s)` : ''}</p>
            ${canAct ? `<p style="font-size:11px;color:var(--color-gold);margin-top:var(--space-1);">Tap to review ›</p>` : ''}
            ${canFlag ? `
              <button class="btn btn-ghost btn-sm btn-flag-spend" data-txn-id="${t.id}" style="margin-top:var(--space-1);">Flag this spend</button>
            ` : ''}
          </div>
        `;
      }).join('');
      document.querySelectorAll('.btn-review-cosign').forEach(row => {
        row.addEventListener('click', () => {
          this.activeCosignTxnId  = row.dataset.txnId;
          this.activeCosignCrewId = crewId;
          this.activeCosignMyRole = myRole;
          document.getElementById('cosign-requested-by').textContent = row.dataset.by;
          document.getElementById('cosign-reason').textContent = row.dataset.reason || '—';
          document.getElementById('cosign-amount').textContent = '$' + parseFloat(row.dataset.amount).toFixed(2);
          document.getElementById('cosign-veto-reason-input').value = '';
          document.getElementById('cosign-status-note').textContent =
            `Requires ${row.dataset.required} moderator co-sign(s) to release funds.`;
          document.getElementById('cosign-request-modal').style.display = 'flex';
        });
      });
      document.querySelectorAll('.btn-flag-spend').forEach(btn => {
        btn.addEventListener('click', async () => {
          const reason = prompt('Why are you flagging this spend?');
          if (!reason || !reason.trim()) return;
          try {
            await AURUM.CrewAPI.flagSpend(btn.dataset.txnId, reason.trim());
            AURUM.showToast('Spend flagged for admin review.', 'default');
            this.loadCrewWalletTransactions(crewId, myRole);
          } catch (err) {
            AURUM.showToast(err.message || 'Could not flag spend.', 'error');
          }
        });
      });
        } catch (err) {
      container.innerHTML = `<p style="color:var(--color-danger);font-size:var(--text-sm);">Failed to load activity.</p>`;
    }
  },
  async loadCrewDelegationsSection(crewId, members) {
    const container = document.getElementById('crew-detail-delegations-section');
    if (!container) return;

    const viceCaptain = members.find(member => member.role === 'vice_captain');

    container.innerHTML = `
      <p style="font-size:var(--text-xs);color:var(--color-text-muted);
        text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-2);">
        Vice Captain Permissions
      </p>
    `;

    if (!viceCaptain) {
      container.innerHTML += `
        <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
          Appoint a Vice Captain before delegating administrative permissions.
        </p>
      `;
      return;
    }

    const permissions = [
      { id: 'manage_invites', label: 'Manage member invitations' },
      { id: 'manage_join_requests', label: 'Manage join requests' },
      { id: 'remove_members', label: 'Remove crew members' },
      { id: 'manage_crew_lock', label: 'Lock and unlock the crew' },
      { id: 'edit_crew_rules', label: 'Edit crew rules' },
      { id: 'moderate_discussions', label: 'Moderate crew discussions' },
    ];

    try {
      const { delegations = [] } =
        await AURUM.CrewAPI.getRoleDelegations(crewId);

      const granted = new Set(
        delegations
          .filter(item => item.vice_captain_user_id === viceCaptain.user_id)
          .map(item => item.permission)
      );

      container.innerHTML = `
        <p style="font-size:var(--text-xs);color:var(--color-text-muted);
          text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">
          Vice Captain Permissions
        </p>
        <p style="font-size:var(--text-sm);margin-bottom:var(--space-2);">
          Delegating to <strong>${this.escapeHTML(viceCaptain.username)}</strong>.
          Each permission can be granted or revoked separately.
        </p>
        ${permissions.map(permission => {
          const isGranted = granted.has(permission.id);

          return `
            <div class="card card-sm" style="display:flex;justify-content:space-between;
              align-items:center;gap:var(--space-2);margin-bottom:var(--space-2);">
              <div style="font-size:var(--text-sm);">
                ${permission.label}
                <p style="font-size:11px;color:var(--color-text-muted);">
                  ${isGranted ? 'Currently delegated' : 'Not delegated'}
                </p>
              </div>
              <button
                class="btn ${isGranted ? 'btn-ghost' : 'btn-outline'} btn-sm btn-toggle-crew-delegation"
                data-permission="${permission.id}"
                data-granted="${isGranted}">
                ${isGranted ? 'Revoke' : 'Grant'}
              </button>
            </div>
          `;
        }).join('')}
      `;

      container.querySelectorAll('.btn-toggle-crew-delegation').forEach(button => {
        button.addEventListener('click', async () => {
          const permission = button.dataset.permission;
          const currentlyGranted = button.dataset.granted === 'true';

          button.disabled = true;

          try {
            if (currentlyGranted) {
              await AURUM.CrewAPI.revokeRoleDelegation(
                crewId,
                viceCaptain.user_id,
                permission
              );
              AURUM.showToast('Delegated permission revoked.', 'default');
            } else {
              await AURUM.CrewAPI.grantRoleDelegation(
                crewId,
                viceCaptain.user_id,
                permission
              );
              AURUM.showToast('Permission delegated.', 'gold');
            }

            this.loadCrewDelegationsSection(crewId, members);
          } catch (err) {
            button.disabled = false;
            AURUM.showToast(err.message || 'Could not update delegation.', 'error');
          }
        });
      });
    } catch (err) {
      container.innerHTML += `
        <p style="font-size:var(--text-sm);color:var(--color-danger);">
          Could not load delegation settings.
        </p>
      `;
    }
  },
	
      async loadCrewRequestsSection(crewId) {
    const container = document.getElementById('crew-detail-requests-section');
    if (!container) return;
    try {
      const { requests } = await AURUM.CrewAPI.getPendingJoinRequests(crewId);
      if (!requests || !requests.length) {
        container.innerHTML = '';
        return;
      }
      container.innerHTML = `
        <p style="font-size:var(--text-xs);color:var(--color-text-muted);
          text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Pending Join Requests</p>
        ${requests.map(r => `
          <div class="card card-sm" style="margin-bottom:var(--space-2);display:flex;justify-content:space-between;align-items:center;">
            <div style="display:flex;align-items:center;gap:var(--space-2);">
              <div class="avatar avatar-sm" style="width:24px;height:24px;font-size:11px;">${AURUM.avatarInnerHTML(r.avatar_url, this.escapeHTML(r.username).charAt(0).toUpperCase())}</div>
              <span>${this.escapeHTML(r.username)}</span>
            </div>
            <div style="display:flex;gap:var(--space-2);">
              <button class="duel-icon-btn btn-decline-join-request" data-request-id="${r.id}" data-crew-id="${crewId}" title="Decline">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
              <button class="duel-icon-btn duel-icon-btn-gold btn-accept-join-request" data-request-id="${r.id}" data-crew-id="${crewId}" title="Accept">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="10"/>
                </svg>
              </button>
            </div>
          </div>
        `).join('')}
      `;
      container.querySelectorAll('.btn-accept-join-request').forEach(btn => {
        btn.addEventListener('click', () => this.respondToPendingRequest(btn.dataset.requestId, true, btn.dataset.crewId));
      });
      container.querySelectorAll('.btn-decline-join-request').forEach(btn => {
        btn.addEventListener('click', () => this.respondToPendingRequest(btn.dataset.requestId, false, btn.dataset.crewId));
      });
    } catch (err) {
      container.innerHTML = '';
    }
  },

  async respondToPendingRequest(requestId, accept, crewId) {
    try {
      await AURUM.CrewAPI.respondToJoinRequest(requestId, accept);
      AURUM.showToast(accept ? 'Member added to crew.' : 'Request declined.', accept ? 'gold' : 'default');
      this.openCrewDetail(crewId);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not respond to request.', 'error');
    }
  },

  async loadCrewBattleSection(crewId, myUserId) {
    const container = document.getElementById('crew-detail-battle-section');
    if (!container) return;
    try {
      const { battle } = await AURUM.CrewAPI.getActiveBattle(crewId);
      if (!battle) { container.innerHTML = ''; return; }
      this.activeCrewBattle = battle;
      const isChallengerSide = battle.challenger_crew_id === crewId;
      const usName   = isChallengerSide ? battle.challenger_crew_name : battle.target_crew_name;
      const themName = isChallengerSide ? battle.target_crew_name     : battle.challenger_crew_name;
      const usPct    = isChallengerSide ? battle.challenger_pct       : battle.target_pct;
      const themPct  = isChallengerSide ? battle.target_pct           : battle.challenger_pct;

      // Pending battles need Accept/Decline, not a vote panel — voting
      // only opens once the target crew has matched the stake.
      if (battle.status === 'pending') {
        container.innerHTML = `
          <div style="margin-bottom:var(--space-3);">
            <p style="font-size:var(--text-xs);color:var(--color-text-muted);
              text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Crew Battle</p>
            <div class="card card-sm">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--space-2);">
                <span style="font-weight:700;">${this.escapeHTML(usName)} <span style="color:var(--color-text-muted);">vs</span> ${this.escapeHTML(themName)}</span>
                <span class="badge badge-muted" style="font-size:9px;">Awaiting Response</span>
              </div>
              <p style="font-size:var(--text-sm);color:var(--color-text-muted);margin-bottom:var(--space-3);">${this.escapeHTML(battle.title)}</p>
              ${battle.can_accept ? `
                <div style="display:flex;gap:var(--space-2);">
                  <button class="btn btn-ghost btn-full btn-sm" id="btn-decline-crew-battle">Decline</button>
                  <button class="btn btn-primary btn-full btn-sm" id="btn-accept-crew-battle">Accept & Stake</button>
                </div>
              ` : `<p style="font-size:11px;color:var(--color-text-muted);">Waiting for ${this.escapeHTML(themName)}'s captain to accept or decline.</p>`}
            </div>
          </div>
        `;
        document.getElementById('btn-accept-crew-battle')
          ?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.textContent = 'Staking...';
            btn.disabled = true;
            try {
              await AURUM.CrewAPI.acceptBattle(battle.id);
              AURUM.showToast('Battle accepted — prize pool is live!', 'gold');
              this.loadCrewBattleSection(crewId, myUserId);
            } catch (err) {
              AURUM.showToast(err.message || 'Could not accept battle.', 'error');
              btn.textContent = 'Accept & Stake';
              btn.disabled = false;
            }
          });
        document.getElementById('btn-decline-crew-battle')
          ?.addEventListener('click', async () => {
            if (!confirm('Decline this battle? The challenger will be refunded.')) return;
            try {
              await AURUM.CrewAPI.declineBattle(battle.id);
              AURUM.showToast('Battle declined.', 'default');
              this.loadCrewBattleSection(crewId, myUserId);
            } catch (err) {
              AURUM.showToast(err.message || 'Could not decline battle.', 'error');
            }
          });
        return;
      }

      container.innerHTML = `
        <div style="margin-bottom:var(--space-3);">
          <p style="font-size:var(--text-xs);color:var(--color-text-muted);
            text-transform:uppercase;letter-spacing:0.06em;margin-bottom:var(--space-1);">Crew Battle</p>
          <div class="card card-sm">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--space-2);">
              <span style="font-weight:700;">${this.escapeHTML(usName)} <span style="color:var(--color-text-muted);">vs</span> ${this.escapeHTML(themName)}</span>
              <span class="badge badge-muted" style="font-size:9px;">${battle.status === 'active' ? 'Voting Open' : battle.status}</span>
            </div>
            <p style="font-size:var(--text-sm);color:var(--color-text-muted);margin-bottom:var(--space-2);">${this.escapeHTML(battle.title)} · ${battle.total_votes} vote(s)</p>
            <div style="display:flex;gap:2px;height:8px;border-radius:4px;overflow:hidden;margin-bottom:var(--space-2);">
              <div style="width:${usPct}%;background:var(--color-gold);"></div>
              <div style="width:${themPct}%;background:var(--color-surface-2);"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--color-text-muted);margin-bottom:var(--space-3);">
              <span>${this.escapeHTML(usName)}: ${usPct}%</span>
              <span>${this.escapeHTML(themName)}: ${themPct}%</span>
            </div>
            ${battle.can_vote ? `
              <button class="btn btn-outline btn-full btn-sm" id="btn-open-battle-vote">
                ${battle.my_vote ? 'Change Your Vote' : 'Cast Your Vote'}
              </button>
            ` : `<p style="font-size:11px;color:var(--color-text-muted);">Members of either crew cannot vote on this battle.</p>`}
          </div>
        </div>
      `;
      document.getElementById('btn-open-battle-vote')
        ?.addEventListener('click', () => this.openBattleVoteSheet(crewId, myUserId));
    } catch (err) {
      container.innerHTML = '';
    }
  },

  openBattleVoteSheet(crewId, myUserId) {
    const battle = this.activeCrewBattle;
    if (!battle) return;
    this.activeVoteCrewId = crewId;
    this.activeVoteUserId = myUserId;
    document.getElementById('battle-vote-title').textContent = battle.title;
    document.getElementById('battle-vote-option-a').dataset.crewId = battle.challenger_crew_id;
    document.getElementById('battle-vote-option-a-label').textContent = battle.challenger_crew_name;
    document.getElementById('battle-vote-option-a-pct').textContent = battle.challenger_pct + '%';
    document.getElementById('battle-vote-option-b').dataset.crewId = battle.target_crew_id;
    document.getElementById('battle-vote-option-b-label').textContent = battle.target_crew_name;
    document.getElementById('battle-vote-option-b-pct').textContent = battle.target_pct + '%';
    document.getElementById('battle-vote-status').textContent =
      battle.my_vote ? 'You already voted — tap to change your vote' : 'Tap a crew to cast your vote';
    document.getElementById('battle-vote-modal').style.display = 'flex';
  },

  async castBattleVote(votedCrewId) {
    const battle = this.activeCrewBattle;
    if (!battle) return;
    try {
      await AURUM.CrewAPI.voteBattle(battle.id, votedCrewId);
      AURUM.showToast('Vote recorded.', 'gold');
      document.getElementById('battle-vote-modal').style.display = 'none';
      this.loadCrewBattleSection(this.activeVoteCrewId, this.activeVoteUserId);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not cast vote.', 'error');
    }
  },

  async openCrewChat(crewId, crewName) {
    this.activeChatCrewId = crewId;
	  this.onlineCrewUserIds = [];
this.typingCrewUsers = {};
this.localCrewTyping = false;
    document.getElementById('crew-chat-title').textContent = crewName || 'Crew Chat';
    document.getElementById('crew-chat-modal').style.display = 'flex';
    document.getElementById('btn-open-crew-profile-from-chat').onclick = () => {
      document.getElementById('crew-chat-modal').style.display = 'none';
      this.closeCrewChat();
      this.openCrewDetail(crewId);
    };

    const list = document.getElementById('crew-chat-messages');
    list.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);font-size:var(--text-sm);">Loading...</p>';

    /* Build id -> username lookup so messages can show real names */
    this.crewMemberNames = {};
    this.crewMemberAvatars = {};
    this.activeChatMyRole = null;
    try {
      const crewData = await AURUM.CrewAPI.getCrew(crewId);
      const members = crewData.crew?.members || [];
      const myId = AURUM.ProfileCache.get()?.id;
      members.forEach(m => {
        if (m.user_id && m.username) this.crewMemberNames[m.user_id] = m.username;
        if (m.user_id) this.crewMemberAvatars[m.user_id] = m.avatar_url;
        if (m.user_id === myId) this.activeChatMyRole = m.role;
      });
    } catch (err) {
      /* Non-fatal — chat still works, just shows raw IDs if this fails */
    }

    try {
      const data = await AURUM.CrewAPI.getMessages(crewId);
      const messages = (data.messages || []).slice().reverse();
      this.crewMessageReactions = {};
      try {
        const reactData = await AURUM.CrewAPI.getReactions(messages.map(m => m.id));
        this.crewMessageReactions = reactData.reactions || {};
      } catch (err) {
        /* Non-fatal — messages still show, just without reaction counts if this fails */
      }
      this.renderCrewMessages(messages);
    } catch (err) {
      list.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);font-size:var(--text-sm);">Could not load messages.</p>';
    }

    this.connectCrewChatSocket(crewId);
    this.wireCrewReactionHandlers();
    this.wireCrewSwipeToReply();
    this.wireCrewPinHandlers();
    this.loadPinnedMessages(crewId);
  },
  wireCrewReactionHandlers() {
    const list = document.getElementById('crew-chat-messages');
    if (!list || list.dataset.reactionsWired) return;
    list.dataset.reactionsWired = '1';
    list.addEventListener('click', async (e) => {
      const pill = e.target.closest('.reaction-pill');
      const addBtn = e.target.closest('.reaction-add-btn');
      if (pill) {
        const messageId = pill.dataset.messageId;
        const emoji = pill.dataset.emoji;
        const isActive = pill.classList.contains('reaction-pill-active');
        try {
          if (isActive) {
            await AURUM.CrewAPI.removeReaction(messageId);
          } else {
            await AURUM.CrewAPI.reactToMessage(messageId, emoji);
          }
          await this.refreshCrewReactions();
        } catch (err) {
          AURUM.showToast(err.message || 'Could not react.', 'error');
        }
        return;
      }
      if (addBtn) {
        const messageId = addBtn.dataset.messageId;
        this.openCrewEmojiPicker(addBtn, messageId);
      }
    });
  },
	wireCrewSwipeToReply() {
    const list = document.getElementById('crew-chat-messages');
    if (!list || list.dataset.swipeWired) return;
    list.dataset.swipeWired = '1';
    let swipe = null;
    list.addEventListener('touchstart', (e) => {
      const bubble = e.target.closest('.chat-message');
      if (!bubble) return;
      swipe = { bubble, startX: e.touches[0].clientX };
    }, { passive: true });
    list.addEventListener('touchmove', (e) => {
      if (!swipe) return;
      const dx = e.touches[0].clientX - swipe.startX;
      const clamped = Math.max(0, Math.min(dx, 70));
      swipe.currentX = clamped;
      swipe.bubble.style.transform = `translateX(${clamped}px)`;
      swipe.bubble.classList.toggle('swipe-armed', clamped > 45);
    }, { passive: true });
    const endSwipe = () => {
      if (!swipe) return;
      swipe.bubble.style.transform = '';
      swipe.bubble.classList.remove('swipe-armed');
      if (swipe.currentX > 45) {
        this.startCrewReply(swipe.bubble.dataset.messageId);
      }
      swipe = null;
    };
    list.addEventListener('touchend', endSwipe);
    list.addEventListener('touchcancel', endSwipe);
  },

  startCrewReply(messageId) {
    const bubble = document.querySelector(`#crew-chat-messages [data-message-id="${messageId}"]`);
    if (!bubble) return;
    const sender = bubble.querySelector('.chat-message-sender')?.textContent || 'Someone';
    const text = bubble.querySelector('.chat-message-text')?.textContent || '';
    this.replyingToCrewMessage = { id: messageId, sender, text: text.slice(0, 80) };
    this.renderCrewReplyBar();
  },

  renderCrewReplyBar() {
    const container = document.getElementById('crew-chat-reply-bar-container');
    if (!container) return;
    if (!this.replyingToCrewMessage) { container.innerHTML = ''; return; }
    const r = this.replyingToCrewMessage;
    container.innerHTML = `
      <div class="reply-preview-bar">
        <div class="reply-preview-content">
          <span class="reply-preview-label">Replying to ${this.escapeHTML(r.sender)}</span>
          <span class="reply-preview-text">${this.escapeHTML(r.text)}</span>
        </div>
        <button class="reply-preview-cancel" id="btn-cancel-crew-reply">&times;</button>
      </div>
    `;
        document.getElementById('btn-cancel-crew-reply')?.addEventListener('click', () => {
      this.replyingToCrewMessage = null;
      this.renderCrewReplyBar();
    });
  },

  /* --------------------------------------------------
     @MENTION AUTOCOMPLETE (crew chat)
  -------------------------------------------------- */
  handleCrewMentionInput(input) {
    const value = input.value;
    const cursorPos = input.selectionStart;
    const textBeforeCursor = value.slice(0, cursorPos);
    const match = textBeforeCursor.match(/@(\w*)$/);
    if (!match) return this.hideCrewMentionDropdown();

    const partial = match[1].toLowerCase();
    const usernames = Object.values(this.crewMemberNames || {});
    const matches = usernames.filter(u => u.toLowerCase().startsWith(partial));
    if (!matches.length) return this.hideCrewMentionDropdown();

    this.showCrewMentionDropdown(matches, match[0].length);
  },

  showCrewMentionDropdown(matches, matchLength) {
    const dropdown = document.getElementById('crew-mention-autocomplete');
    if (!dropdown) return;
    this.activeMentionMatchLength = matchLength;
    dropdown.innerHTML = matches.slice(0, 5).map(u => `
      <div class="mention-option" data-username="${this.escapeHTML(u)}">${this.escapeHTML(u)}</div>
    `).join('');
    dropdown.style.display = 'block';
    dropdown.querySelectorAll('.mention-option').forEach(opt => {
      opt.addEventListener('click', () => this.insertCrewMention(opt.dataset.username));
    });
  },

  hideCrewMentionDropdown() {
    const dropdown = document.getElementById('crew-mention-autocomplete');
    if (dropdown) dropdown.style.display = 'none';
  },

  insertCrewMention(username) {
    const input = document.getElementById('crew-chat-input');
    if (!input) return;
    const cursorPos = input.selectionStart;
    const value = input.value;
    const textBeforeCursor = value.slice(0, cursorPos);
    const textAfterCursor  = value.slice(cursorPos);
    const newTextBefore = textBeforeCursor.slice(0, textBeforeCursor.length - this.activeMentionMatchLength) + '@' + username + ' ';
    input.value = newTextBefore + textAfterCursor;
    const newCursorPos = newTextBefore.length;
    input.focus();
    input.setSelectionRange(newCursorPos, newCursorPos);
    this.hideCrewMentionDropdown();
  },

  /* --------------------------------------------------
     PINNED MESSAGES (crew chat, captain only)
  -------------------------------------------------- */
  async loadPinnedMessages(crewId) {
    try {
      const { pinned } = await AURUM.CrewAPI.getPinnedMessages(crewId);
      this.renderPinnedBar(pinned || []);
    } catch (err) {
      this.renderPinnedBar([]);
    }
  },

  renderPinnedBar(pinned) {
    const bar = document.getElementById('crew-chat-pinned-bar');
    if (!bar) return;
    if (!pinned.length) { bar.innerHTML = ''; return; }
    const canUnpin = this.activeChatMyRole === 'captain';
    bar.innerHTML = `
      <div class="pinned-bar">
        <p class="pinned-bar-label">📌 Pinned</p>
        ${pinned.map(p => `
          <div class="pinned-bar-item">
            <div class="pinned-bar-content">
              <span class="pinned-bar-sender">${this.escapeHTML(p.sender_username)}</span>
              <span class="pinned-bar-text">${this.escapeHTML((p.content || '').slice(0, 80))}</span>
            </div>
            ${canUnpin ? `<button class="pinned-bar-unpin" data-message-id="${p.id}">Unpin</button>` : ''}
          </div>
        `).join('')}
      </div>
    `;
    bar.querySelectorAll('.pinned-bar-unpin').forEach(btn => {
      btn.addEventListener('click', () => this.togglePinMessage(btn.dataset.messageId, false));
    });
  },

  wireCrewPinHandlers() {
    const list = document.getElementById('crew-chat-messages');
    if (!list || list.dataset.pinWired) return;
    list.dataset.pinWired = '1';
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-pin-message');
      if (!btn) return;
      this.togglePinMessage(btn.dataset.messageId, true);
    });
  },

  async togglePinMessage(messageId, pin) {
    try {
      if (pin) {
        await AURUM.CrewAPI.pinMessage(messageId);
        AURUM.showToast('Message pinned.', 'gold');
      } else {
        await AURUM.CrewAPI.unpinMessage(messageId);
        AURUM.showToast('Message unpinned.', 'default');
      }
      this.loadPinnedMessages(this.activeChatCrewId);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not update pin.', 'error');
    }
  },

  openCrewEmojiPicker(anchorEl, messageId) {
    document.querySelectorAll('.reaction-picker-popup').forEach(p => p.remove());
    const emojiList = ['🔥', '👑', '💰', '⚔️', '😂', '🖤'];
    const popup = document.createElement('div');
    popup.className = 'reaction-picker-popup';
    popup.style.cssText = 'position:absolute;background:var(--color-surface);border:1px solid var(--color-border);border-radius:8px;padding:4px 6px;display:flex;gap:4px;z-index:1000;';
    popup.innerHTML = emojiList.map(e => `<span data-emoji="${e}" style="cursor:pointer;font-size:16px;padding:2px;">${e}</span>`).join('');
    document.body.appendChild(popup);
    const rect = anchorEl.getBoundingClientRect();
    popup.style.top = `${window.scrollY + rect.bottom + 4}px`;
    popup.style.left = `${window.scrollX + rect.left}px`;
    popup.querySelectorAll('span').forEach(span => {
      span.addEventListener('click', async () => {
        popup.remove();
        try {
          await AURUM.CrewAPI.reactToMessage(messageId, span.dataset.emoji);
          await this.refreshCrewReactions();
        } catch (err) {
          AURUM.showToast(err.message || 'Could not react.', 'error');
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
  async refreshCrewReactions() {
    const list = document.getElementById('crew-chat-messages');
    if (!list) return;
    const messageIds = [...list.querySelectorAll('[data-message-id]')].map(el => el.dataset.messageId);
    if (!messageIds.length) return;
    try {
      const reactData = await AURUM.CrewAPI.getReactions(messageIds);
      this.crewMessageReactions = reactData.reactions || {};
      list.querySelectorAll('.reaction-bar').forEach(bar => {
        const messageId = bar.closest('[data-message-id]')?.dataset.messageId;
        if (messageId) bar.outerHTML = this.reactionBarHTML(messageId, (this.crewMessageReactions[messageId] || {}));
      });
    } catch (err) {
      /* Non-fatal — reaction counts just won't refresh */
    }
  },
	
    connectCrewChatSocket(crewId) {
    if (this.chatSocket) {
      this.chatSocket.close();
      this.chatSocket = null;
    }

    const token = AURUM.Auth.getToken();
    if (!token) return;

    const wsBase = API_BASE
      .replace('https://', 'wss://')
      .replace('http://', 'ws://');

    const socket = new WebSocket(
      `${wsBase}/api/crews/${crewId}/ws?token=${encodeURIComponent(token)}`
    );

    this.chatSocket = socket;

    socket.addEventListener('open', () => {
      if (this.chatSocket !== socket) return;

      this.renderCrewPresence();
    });

    socket.addEventListener('message', event => {
      if (this.chatSocket !== socket) return;

      try {
        const msg = JSON.parse(event.data);

        if (msg.type === 'presence') {
          this.onlineCrewUserIds = msg.onlineUserIds || [];
          this.renderCrewPresence();
          return;
        }

        if (msg.type === 'typing') {
          this.updateCrewTypingUser(msg.userId, msg.isTyping);
          return;
        }

        if (msg.type === 'reaction') {
          this.refreshCrewReactions();
          return;
        }

        this.appendCrewMessage(msg);
      } catch (err) {
        // Ignore malformed realtime messages.
      }
    });

    socket.addEventListener('close', () => {
      if (this.chatSocket !== socket) return;

      this.chatSocket = null;
      this.onlineCrewUserIds = [];
      this.typingCrewUsers = {};

      this.renderCrewPresence();
      this.renderCrewTyping();
    });

    socket.addEventListener('error', () => {
      if (this.chatSocket === socket) {
        const status = document.getElementById('crew-chat-presence');
        if (status) status.textContent = 'Connection interrupted';
      }
    });
  },

  handleCrewChatTyping() {
    if (!this.chatSocket || this.chatSocket.readyState !== WebSocket.OPEN) {
      return;
    }

    const input = document.getElementById('crew-chat-input');
    const isTyping = Boolean(input?.value.trim());

    if (this.crewTypingTimer) {
      clearTimeout(this.crewTypingTimer);
    }

    if (isTyping && !this.localCrewTyping) {
      this.localCrewTyping = true;

      this.chatSocket.send(JSON.stringify({
        type: 'typing',
        isTyping: true,
      }));
    }

    if (!isTyping) {
      this.stopCrewChatTyping();
      return;
    }

    this.crewTypingTimer = setTimeout(() => {
      this.stopCrewChatTyping();
    }, 1800);
  },

  stopCrewChatTyping() {
    if (this.crewTypingTimer) {
      clearTimeout(this.crewTypingTimer);
      this.crewTypingTimer = null;
    }

    if (
      this.localCrewTyping &&
      this.chatSocket &&
      this.chatSocket.readyState === WebSocket.OPEN
    ) {
      this.chatSocket.send(JSON.stringify({
        type: 'typing',
        isTyping: false,
      }));
    }

    this.localCrewTyping = false;
  },

  updateCrewTypingUser(userId, isTyping) {
    if (!userId) return;

    if (!this.typingCrewUsers) this.typingCrewUsers = {};

    if (isTyping) {
      this.typingCrewUsers[userId] = true;
    } else {
      delete this.typingCrewUsers[userId];
    }

    this.renderCrewTyping();
  },

  renderCrewPresence() {
    const status = document.getElementById('crew-chat-presence');
    const members = document.getElementById('crew-chat-online-members');

    if (!status || !members) return;

    const onlineIds = this.onlineCrewUserIds || [];
    const myId = String(AURUM.ProfileCache.get()?.id || '');

    status.textContent = onlineIds.length
      ? `${onlineIds.length} member${onlineIds.length === 1 ? '' : 's'} online`
      : 'No members online';

    members.innerHTML = onlineIds.map(userId => {
      const username = this.crewMemberNames?.[userId] || 'Member';
      const avatar = this.crewMemberAvatars?.[userId];
      const initial = username.charAt(0).toUpperCase();

      return `
        <div class="crew-chat-online-person" title="${this.escapeHTML(username)}">
          <div class="crew-chat-online-avatar">
            ${AURUM.avatarInnerHTML(avatar, initial)}
            <span class="crew-chat-online-indicator"></span>
          </div>
          <span>${this.escapeHTML(userId === myId ? 'You' : username)}</span>
        </div>
      `;
    }).join('');
  },

  renderCrewTyping() {
    const container = document.getElementById('crew-chat-typing');
    if (!container) return;

    const ids = Object.keys(this.typingCrewUsers || {})
      .filter(id => id !== String(AURUM.ProfileCache.get()?.id || ''));

    if (!ids.length) {
      container.innerHTML = '';
      return;
    }

    const names = ids.map(id =>
      this.crewMemberNames?.[id] || 'A teammate'
    );

    let label;

    if (names.length === 1) {
      label = `${this.escapeHTML(names[0])} is typing`;
    } else if (names.length === 2) {
      label = `${this.escapeHTML(names[0])} and ${this.escapeHTML(names[1])} are typing`;
    } else {
      label = `${names.length} teammates are typing`;
    }

    container.innerHTML = `
      <div class="crew-chat-typing-content">
        <span>${label}</span>
        <span class="crew-chat-typing-dots">
          <i></i><i></i><i></i>
        </span>
      </div>
    `;
  },

  closeCrewChat() {
    this.stopCrewChatTyping();

    if (this.chatSocket) {
      this.chatSocket.close();
      this.chatSocket = null;
    }

    if (this.crewTypingTimer) {
      clearTimeout(this.crewTypingTimer);
      this.crewTypingTimer = null;
    }

    this.activeChatCrewId = null;
    this.onlineCrewUserIds = [];
    this.typingCrewUsers = {};

    this.renderCrewPresence();
    this.renderCrewTyping();
  },


  renderCrewMessages(messages) {
    const list = document.getElementById('crew-chat-messages');
    if (!list) return;
    if (!messages.length) {
      list.innerHTML = '<p style="text-align:center;color:var(--color-text-muted);font-size:var(--text-sm);">No messages yet. Say something.</p>';
      return;
    }
    list.innerHTML = messages.map(m => this.crewMessageHTML(m)).join('');
    list.scrollTop = list.scrollHeight;
  },

    crewMessageHTML(m) {
    const text = m.deleted ? '<em>Message removed</em>' : this.highlightMentions(this.escapeHTML(m.content));
    const isMe = m.sender_id === AURUM.ProfileCache.get()?.id;
    const senderLabel = isMe ? 'You' : (this.crewMemberNames[m.sender_id] || m.sender_id);
    const senderAvatar = this.crewMemberAvatars?.[m.sender_id];
    const reactions = (this.crewMessageReactions && this.crewMessageReactions[m.id]) || {};
    const replyHTML = m.reply_to ? `
      <div class="reply-quote">
        <span class="reply-quote-sender">${this.escapeHTML(m.reply_to.sender_username || 'Someone')}</span>
        <span class="reply-quote-text">${m.reply_to.deleted ? 'Message removed' : this.escapeHTML(m.reply_to.content)}</span>
      </div>
    ` : '';
    return `
      <div class="chat-message${isMe ? ' chat-message-me' : ''}" data-message-id="${m.id}">
        <div class="avatar avatar-sm" style="width:22px;height:22px;font-size:10px;flex-shrink:0;">${AURUM.avatarInnerHTML(senderAvatar, senderLabel.charAt(0).toUpperCase())}</div>
        <div class="chat-message-body">
          ${replyHTML}
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="chat-message-sender mono">${senderLabel}</span>
            ${this.activeChatMyRole === 'captain' && !m.deleted ? `<button class="btn-pin-message" data-message-id="${m.id}" title="Pin message">📌</button>` : ''}
          </div>
          <span class="chat-message-text">${text}</span>
          ${this.reactionBarHTML(m.id, reactions)}
        </div>
      </div>
    `;
  },

  reactionBarHTML(messageId, reactions) {
    const emojiList = ['🔥', '👑', '💰', '⚔️', '😂', '🖤'];
    const pills = Object.entries(reactions).map(([emoji, data]) => `
      <button class="reaction-pill${data.reacted_by_me ? ' reaction-pill-active' : ''}" data-message-id="${messageId}" data-emoji="${emoji}" style="font-size:11px;padding:1px 6px;border-radius:10px;border:1px solid ${data.reacted_by_me ? 'var(--color-gold-dim)' : 'var(--color-border)'};background:${data.reacted_by_me ? 'var(--color-gold-glow)' : 'transparent'};color:${data.reacted_by_me ? 'var(--color-gold)' : 'var(--color-text-muted)'};cursor:pointer;margin-right:2px;">
        ${emoji} ${data.count}
      </button>
    `).join('');
    return `
      <div class="reaction-bar" style="margin-top:2px;display:flex;align-items:center;flex-wrap:wrap;">
        ${pills}
        <button class="reaction-add-btn" data-message-id="${messageId}" style="font-size:11px;padding:1px 6px;border-radius:10px;border:1px dashed var(--color-border);background:transparent;cursor:pointer;color:var(--color-text-muted);">+</button>
      </div>
    `;
  },

  appendCrewMessage(msg) {
    const list = document.getElementById('crew-chat-messages');
    if (!list) return;
    let replyTo = null;
    if (msg.replyToMessageId) {
      const originalBubble = list.querySelector(`[data-message-id="${msg.replyToMessageId}"]`);
      if (originalBubble) {
        replyTo = {
          sender_username: originalBubble.querySelector('.chat-message-sender')?.textContent || 'Someone',
          content: originalBubble.querySelector('.chat-message-text')?.textContent || '',
          deleted: false,
        };
      }
    }
    list.insertAdjacentHTML('beforeend', this.crewMessageHTML({
      id: msg.id,
      sender_id: msg.senderId,
      content: msg.content,
      deleted: false,
      reply_to: replyTo,
    }));
    list.scrollTop = list.scrollHeight;
  },

    escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  },

  highlightMentions(escapedText) {
    const usernames = Object.values(this.crewMemberNames || {});
    if (!usernames.length) return escapedText;
    return escapedText.replace(/@(\w+)/g, (full, name) => {
      const isMember = usernames.some(u => u.toLowerCase() === name.toLowerCase());
      return isMember ? `<span class="mention-highlight">@${name}</span>` : full;
    });
  },

  async sendCrewMessage() {
    const input = document.getElementById('crew-chat-input');
    const content = input?.value.trim();
    if (!content || !this.activeChatCrewId) return;
	  this.stopCrewChatTyping();

    const replyToId = this.replyingToCrewMessage?.id || null;
    input.value = '';
    this.replyingToCrewMessage = null;
    this.renderCrewReplyBar();
    try {
      await AURUM.CrewAPI.sendMessage(this.activeChatCrewId, content, replyToId);
    } catch (err) {
      AURUM.showToast(err.message || 'Message failed to send.', 'error');
    }
  },
	
    async openMyCrewInvites() {
    document.getElementById('my-crew-invites-modal').style.display = 'flex';
    const list = document.getElementById('my-crew-invites-list');
    list.innerHTML = '<p style="color:var(--color-text-muted);font-size:var(--text-sm);">Loading...</p>';

    try {
      const { invites } = await AURUM.CrewAPI.getMyPendingInvites();
      if (!invites || !invites.length) {
        list.innerHTML = '<p style="color:var(--color-text-muted);font-size:var(--text-sm);">No pending invites.</p>';
        return;
      }
      list.innerHTML = invites.map(inv => `
        <div class="card card-sm" style="margin-bottom:var(--space-2);">
          <p style="font-weight:700;margin-bottom:2px;">${this.escapeHTML(inv.crew_name)}</p>
          ${inv.crew_description ? `<p style="font-size:var(--text-sm);color:var(--color-text-muted);margin-bottom:var(--space-2);">${this.escapeHTML(inv.crew_description)}</p>` : ''}
          <div style="display:flex;gap:var(--space-2);">
            <button class="btn btn-ghost btn-full btn-sm btn-decline-crew-invite" data-request-id="${inv.id}">Decline</button>
            <button class="btn btn-primary btn-full btn-sm btn-accept-crew-invite" data-request-id="${inv.id}">Accept</button>
          </div>
        </div>
      `).join('');

      list.querySelectorAll('.btn-accept-crew-invite').forEach(btn => {
        btn.addEventListener('click', () => this.respondToCrewInvite(btn.dataset.requestId, true));
      });
      list.querySelectorAll('.btn-decline-crew-invite').forEach(btn => {
        btn.addEventListener('click', () => this.respondToCrewInvite(btn.dataset.requestId, false));
      });
    } catch (err) {
      list.innerHTML = '<p style="color:var(--color-danger);font-size:var(--text-sm);">Could not load invites.</p>';
    }
  },

  async respondToCrewInvite(requestId, accept) {
    try {
      await AURUM.CrewAPI.respondToJoinRequest(requestId, accept);
      AURUM.showToast(accept ? 'Crew joined!' : 'Invite declined.', accept ? 'gold' : 'default');
      document.getElementById('my-crew-invites-modal').style.display = 'none';
      this.loadCrews();
    } catch (err) {
      AURUM.showToast(err.message || 'Could not respond to invite.', 'error');
    }
  },

  async submitCrew() {
    const name = document.getElementById('crew-name')?.value.trim();
    const desc = document.getElementById('crew-desc')?.value.trim();
    const btn  = document.getElementById('btn-submit-crew');

    if (!name) {
      AURUM.showToast('Enter a crew name.', 'error'); return;
    }

    btn.textContent = 'Creating...';
    btn.disabled    = true;

    try {
      await AURUM.CrewAPI.createCrew({ name, description: desc });
      document.getElementById('create-crew-modal').style.display = 'none';
      document.getElementById('crew-name').value = '';
      document.getElementById('crew-desc').value = '';
      AURUM.showToast('Crew created!', 'gold');
      this.loadCrews();
    } catch (err) {
      AURUM.showToast(err.message || 'Could not create crew.', 'error');
    } finally {
      btn.textContent = 'Create Crew';
      btn.disabled    = false;
    }
  },

  async submitCrewBattle() {
    const title    = document.getElementById('crew-battle-title')?.value.trim();
    const target   = document.getElementById('crew-battle-target')?.value.trim();
    const entry    = document.getElementById('crew-battle-entry')?.value;
    const duration = document.getElementById('crew-battle-duration')?.value;
    const btn      = document.getElementById('btn-submit-crew-battle');

    if (!title) {
      AURUM.showToast('Add a battle title.', 'error'); return;
    }
    if (!target) {
      AURUM.showToast('Enter the target crew\'s exact name.', 'error'); return;
    }
    if (!this.activeBattleCrewId) {
      AURUM.showToast('Could not identify your crew.', 'error'); return;
    }

    btn.textContent = 'Launching...';
    btn.disabled    = true;

    try {
      const endsAt = new Date(
        Date.now() + parseInt(duration, 10) * 60 * 60 * 1000
      ).toISOString();

      await AURUM.CrewAPI.startBattle(this.activeBattleCrewId, {
        target_crew_name: target,
        title,
        entry_contribution_usd: parseFloat(entry),
        ends_at: endsAt,
      });
      document.getElementById('create-crew-battle-modal').style.display = 'none';
      AURUM.showToast('Crew battle launched!', 'gold');
    } catch (err) {
      AURUM.showToast(err.message || 'Could not launch crew battle.', 'error');
    } finally {
      btn.textContent = 'Launch Battle';
      btn.disabled    = false;
    }
  },

  async submitSpendRequest() {
    const crewId = this.activeSpendCrewId;
    const amount = parseFloat(document.getElementById('spend-amount-input').value);
    const reason = document.getElementById('spend-reason-input').value.trim();
    const btn    = document.getElementById('btn-submit-spend');

    if (!amount || amount <= 0) return AURUM.showToast('Enter a valid amount.', 'error');
    if (!reason) return AURUM.showToast('A reason is required.', 'error');
    if (!crewId) return AURUM.showToast('Could not identify crew.', 'error');

	  if (primarySkill.length > 80) {
  AURUM.showToast('Primary skill cannot exceed 80 characters.', 'error');
  return;
}

if (
  skillTags.length > 8 ||
  skillTags.some(tag => tag.length > 40)
) {
  AURUM.showToast('Use up to 8 skill tags, each no longer than 40 characters.', 'error');
  return;
}
	  
    btn.textContent = 'Submitting...';
    btn.disabled    = true;

    try {
      const result = await AURUM.CrewAPI.initiateSpend(crewId, amount, reason);
      document.getElementById('request-spend-modal').style.display = 'none';
      AURUM.showToast(
        result.spend?.status === 'executed' ? 'Spend executed.' : 'Spend submitted, awaiting co-sign.',
        'default'
      );
      this.openCrewDetail(crewId);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not submit spend.', 'error');
    } finally {
      btn.textContent = 'Submit';
      btn.disabled    = false;
    }
  },

  async approveCosignRequest() {
    const txnId  = this.activeCosignTxnId;
    const crewId = this.activeCosignCrewId;
    const myRole = this.activeCosignMyRole;
    const btn    = document.getElementById('btn-approve-cosign');

    btn.textContent = 'Co-signing...';
    btn.disabled    = true;

    try {
      await AURUM.CrewAPI.cosignSpend(txnId);
      document.getElementById('cosign-request-modal').style.display = 'none';
      AURUM.showToast('Co-signed.', 'default');
      this.loadCrewWalletTransactions(crewId, myRole);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not co-sign.', 'error');
    } finally {
      btn.textContent = 'Approve (Co-Sign)';
      btn.disabled    = false;
    }
  },

  async rejectCosignRequest() {
    const txnId  = this.activeCosignTxnId;
    const crewId = this.activeCosignCrewId;
    const myRole = this.activeCosignMyRole;
    const reason = document.getElementById('cosign-veto-reason-input').value.trim();

    try {
      await AURUM.CrewAPI.vetoSpend(txnId, reason);
      document.getElementById('cosign-request-modal').style.display = 'none';
      AURUM.showToast('Spend vetoed.', 'default');
      this.loadCrewWalletTransactions(crewId, myRole);
    } catch (err) {
      AURUM.showToast(err.message || 'Could not veto.', 'error');
    }
  },

  /* --------------------------------------------------
     CREATE CHALLENGE
  -------------------------------------------------- */
    async submitChallenge() {
    const title = document.getElementById('ch-title')?.value.trim();
    const type = document.getElementById('ch-type')?.value;
		    const arenaCategory =
      document.getElementById('ch-arena-category')?.value || 'other';
    const description = document.getElementById('ch-description')?.value.trim();
    const rules = document.getElementById('ch-rules')?.value.trim();
	const primarySkill =
  document.getElementById('ch-primary-skill')?.value.trim() || '';

const skillTags = [
  ...new Set(
    (document.getElementById('ch-skill-tags')?.value || '')
      .split(',')
      .map(tag => tag.trim().toLowerCase())
      .filter(Boolean)
  ),
];

const competitionFormat =
  document.getElementById('ch-competition-format')?.value;
    const fee =
  document.getElementById('ch-fee')?.value.trim() || '0';

const currencyCode =
  document.getElementById('ch-currency')?.value || 'NGN';

const prizeTarget =
  document.getElementById('ch-prize-target')?.value.trim() || '0';

const fundingDeadlineInput =
  document.getElementById('ch-funding-deadline')?.value || '';
		const creatorRewardPercent = Number(
  document.getElementById('ch-creator-reward')?.value || 0
);

const judgeRewardPercent = Number(
  document.getElementById('ch-judge-reward')?.value || 0
);

if (
  !Number.isFinite(creatorRewardPercent) ||
  !Number.isFinite(judgeRewardPercent) ||
  creatorRewardPercent < 0 ||
  judgeRewardPercent < 0 ||
  creatorRewardPercent > 99.99 ||
  judgeRewardPercent > 99.99 ||
  creatorRewardPercent + judgeRewardPercent > 99.99
) {
  AURUM.showToast(
    'Creator and judge rewards must leave at least 0.01% for participant prizes.',
    'error'
  );
  return;
}

const creatorRewardBps = Math.round(creatorRewardPercent * 100);
const judgeRewardBps = Math.round(judgeRewardPercent * 100);
    const duration = document.getElementById('ch-duration')?.value;
    const verificationMethod =
      document.getElementById('ch-verification')?.value;
    const startInput =
      document.getElementById('ch-starts-at')?.value;
    const maxEntriesInput =
      document.getElementById('ch-max-entries')?.value.trim();
    const btn = document.getElementById('btn-submit-challenge');

    if (!title) {
      AURUM.showToast('Add a challenge title.', 'error');
      return;
    }

    if (!rules) {
      AURUM.showToast('Competition rules are required.', 'error');
      return;
    }

    if (rules.length > 10000) {
      AURUM.showToast('Competition rules are too long.', 'error');
      return;
    }

    const startsAtDate = startInput
  ? new Date(startInput)
  : new Date();

if (Number.isNaN(startsAtDate.getTime())) {
  AURUM.showToast('Enter a valid start date.', 'error');
  return;
}

if (startInput && startsAtDate <= new Date()) {
  AURUM.showToast('Choose a future start date.', 'error');
  return;
}

    const maxEntries = maxEntriesInput
      ? Number(maxEntriesInput)
      : null;

    if (
      maxEntries !== null &&
      (!Number.isInteger(maxEntries) ||
        maxEntries < 1 ||
        maxEntries > 100000)
    ) {
      AURUM.showToast(
        'Maximum participants must be between 1 and 100,000.',
        'error'
      );
      return;
    }

		if (
  !Number.isFinite(Number(fee)) ||
  Number(fee) < 0 ||
  !Number.isFinite(Number(prizeTarget)) ||
  Number(prizeTarget) < 0
) {
  AURUM.showToast('Enter valid non-negative monetary amounts.', 'error');
  return;
}

if (Number(fee) > 0 && Number(prizeTarget) <= 0) {
  AURUM.showToast(
    'A paid Challenge must have a minimum guaranteed prize target.',
    'error'
  );
  return;
}

let fundingDeadlineAt = null;

if (Number(prizeTarget) > 0) {
  const deadline = new Date(fundingDeadlineInput);

  if (
    !fundingDeadlineInput ||
    Number.isNaN(deadline.getTime()) ||
    deadline <= new Date()
  ) {
    AURUM.showToast(
      'Choose a future sponsorship funding deadline.',
      'error'
    );
    return;
  }

  fundingDeadlineAt = deadline.toISOString();
}
		
    btn.textContent = 'Submitting...';
    btn.disabled = true;

    try {
      const endsAt = new Date(
        startsAtDate.getTime() +
        parseInt(duration, 10) * 60 * 60 * 1000
      ).toISOString();

      await AURUM.ArenaAPI.createChallenge({
        title,
        type,
		  arena_category: arenaCategory,
        description: description || null,
        rules,
        verification_method: verificationMethod,
        entry_fee: fee,
        starts_at: startsAtDate.toISOString(),
        ends_at: endsAt,
        max_entries: maxEntries,
		primary_skill: primarySkill,
		skill_tags: skillTags,
		competition_format: competitionFormat,
	    currency_code: currencyCode,
		prize_target: prizeTarget,
	    funding_deadline_at: fundingDeadlineAt,
		creator_reward_bps: creatorRewardBps,
        judge_reward_bps: judgeRewardBps,
      });

            document.getElementById('create-modal').style.display = 'none';

      window.ArenaChallengeStudio?.clearDraft();

      const resetValues = {
        'ch-title': '',
        'ch-type': 'revenue',
        'ch-arena-category': 'technology_programming',
        'ch-primary-skill': '',
        'ch-skill-tags': '',
        'ch-competition-format': 'practical_task',
        'ch-description': '',
        'ch-rules': '',
        'ch-verification': 'proof_upload',
        'ch-starts-at': '',
        'ch-max-entries': '',
        'ch-currency':
  this.arenaCurrencies?.challenge?.some(
    item => item.currency_code === window.App?.walletPreferredCurrency
  )
    ? window.App.walletPreferredCurrency
    : (
        this.arenaCurrencies?.challenge?.[0]?.currency_code || 'NGN'
      ),
        'ch-prize-target': '0',
        'ch-funding-deadline': '',
        'ch-creator-reward': '0',
        'ch-judge-reward': '0',
        'ch-fee': '0',
        'ch-duration': '24'
      };

      Object.entries(resetValues).forEach(([id, value]) => {
        const field = document.getElementById(id);
        if (field) field.value = value;
      });

      window.ArenaChallengeStudio?.goTo(0);
      window.ArenaChallengeStudio?.updateReview();

      AURUM.showToast(
        'Challenge submitted for review. You’ll be notified when approved.',
        'default'
      );

      this.loadChallenges('active');
    } catch (err) {
      AURUM.showToast(
        err.message || 'Failed to create challenge.',
        'error'
      );
    } finally {
            btn.textContent = 'Submit for Review';
      btn.disabled = false;
    }
  },
	
  /* --------------------------------------------------
     STATS BAR
  -------------------------------------------------- */
    updateStats(challenges) {
    const active = challenges.filter(c => c.status === 'open');

    const ending = active.filter(c => {
      const hours = this.hoursLeft(c.ends_at);
      return hours <= 24 && hours > 0;
    });

    const currencies = [
      ...new Set(
        active
          .map(c => c.currency_code)
          .filter(Boolean)
      ),
    ];

    let poolDisplay = '—';

    if (currencies.length === 1) {
      const currency = currencies[0];

      const totalPool = active
        .filter(c => c.currency_code === currency)
        .reduce(
          (sum, challenge) => sum + Number(challenge.pool_amount || 0),
          0
        );

      poolDisplay = this.formatChallengeMoney(
        totalPool,
        currency
      );
    } else if (currencies.length > 1) {
      poolDisplay = 'Multiple currencies';
    }

    const poolEl = document.getElementById('arena-total-pool');
    const activeEl = document.getElementById('arena-active');
    const endingEl = document.getElementById('arena-ending');

    if (poolEl) poolEl.textContent = poolDisplay;
    if (activeEl) activeEl.textContent = active.length;
    if (endingEl) endingEl.textContent = ending.length;
  },

  getTimeLeft(endsAt) {
    if (!endsAt) return '—';
    const hours = this.hoursLeft(endsAt);
    if (hours <= 0) return 'Ended';
    if (hours < 1)  return `${Math.floor(hours * 60)}m`;
    if (hours < 24) return `${Math.floor(hours)}h`;
    return `${Math.floor(hours / 24)}d`;
  },

  hoursLeft(endsAt) {
    if (!endsAt) return 0;
    return (new Date(endsAt) - new Date()) / 3600000;
  },

  skeletons(count) {
    return Array(count).fill(`
      <div class="card" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;gap:12px;align-items:center;">
          <div class="skeleton" style="width:40px;height:40px;border-radius:8px;flex-shrink:0;"></div>
          <div style="flex:1;display:flex;flex-direction:column;gap:6px;">
            <div class="skeleton" style="height:14px;width:60%;"></div>
            <div class="skeleton" style="height:10px;width:40%;"></div>
          </div>
          <div class="skeleton" style="width:60px;height:32px;border-radius:8px;"></div>
        </div>
        <div class="skeleton" style="height:40px;border-radius:8px;"></div>
        <div class="skeleton" style="height:36px;border-radius:8px;"></div>
      </div>
    `).join('');
  },

  applyStyles() {
    if (document.getElementById('arena-styles')) return;
    const style = document.createElement('style');
    style.id = 'arena-styles';
    style.textContent = `
      .arena-wrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        padding: var(--space-4);
        position: relative;
      }

      .arena-wrap::before {
        content: '';
        position: absolute;
        top: -40px;
        left: 50%;
        transform: translateX(-50%);
        width: 320px;
        height: 200px;
        background: radial-gradient(ellipse at center,
          rgba(201,168,76,0.08), transparent 70%);
        pointer-events: none;
        z-index: 0;
      }

      .arena-header {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        padding-top: var(--space-2);
      }

      .arena-title {
        font-family: var(--font-display);
        font-size: var(--text-3xl);
        font-weight: var(--weight-light);
        background: linear-gradient(135deg, var(--color-text) 40%, var(--color-gold) 100%);
        -webkit-background-clip: text;
        background-clip: text;
        -webkit-text-fill-color: transparent;
      }

      .arena-stats {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-4);
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
      }

      .arena-stat {
        display: flex;
        flex-direction: column;
        gap: 2px;
        flex: 1;
        align-items: center;
      }

      .arena-stat-value {
        font-size: var(--text-lg);
        font-weight: var(--weight-medium);
        color: var(--color-text);
      }

      .arena-stat-label {
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .arena-stat-divider {
        width: 1px;
        height: 32px;
        background: var(--color-border);
        flex-shrink: 0;
      }

      /* Section tabs */
      .arena-section-tabs {
        display: flex;
        gap: var(--space-2);
        border-bottom: 1px solid var(--color-border);
        padding-bottom: var(--space-3);
      }

      .arena-section-tab {
        padding: var(--space-2) var(--space-4);
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        letter-spacing: 0.06em;
        color: var(--color-text-muted);
        border-radius: var(--radius-md);
        transition: all var(--transition-base);
        cursor: pointer;
        background: none;
        border: none;
      }

      .arena-section-tab {
        position: relative;
      }

      .arena-section-tab.active {
        color: var(--color-gold);
        background: var(--color-gold-glow);
      }

      .arena-section-tab.active::after {
        content: '';
        position: absolute;
        bottom: -13px;
        left: 50%;
        transform: translateX(-50%);
        width: 60%;
        height: 2px;
        background: var(--color-gold);
        box-shadow: 0 0 8px rgba(201,168,76,0.6);
      }

      /* Status filter tabs */
      .arena-tabs {
        display: flex;
        gap: var(--space-2);
      }

      .arena-tab {
        padding: var(--space-2) var(--space-3);
        font-size: var(--text-xs);
        font-weight: var(--weight-medium);
        letter-spacing: 0.06em;
        color: var(--color-text-muted);
        border-radius: var(--radius-md);
        transition: all var(--transition-base);
        cursor: pointer;
        background: none;
        border: none;
      }

      .arena-tab.active {
        color: var(--color-gold);
        background: var(--color-gold-glow);
      }

      .challenge-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .challenge-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        position: relative;
        overflow: hidden;
        transition: transform var(--transition-base), box-shadow var(--transition-base);
      }

      .challenge-card::before {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 2px;
        background: linear-gradient(90deg, transparent, var(--color-gold), transparent);
        opacity: 0;
        transition: opacity var(--transition-base);
      }

      .challenge-card:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg), 0 0 16px rgba(201,168,76,0.08);
      }

      .challenge-card:hover::before {
        opacity: 1;
      }

      .challenge-top {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3);
      }

      .challenge-icon {
        width: 40px;
        height: 40px;
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.2rem;
        flex-shrink: 0;
      }

      .challenge-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
      }

      .challenge-title {
        font-size: var(--text-base);
        font-weight: var(--weight-medium);
        color: var(--color-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .challenge-meta {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .challenge-pool {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
        flex-shrink: 0;
      }

      .challenge-pool-amount {
        font-size: var(--text-lg);
        font-weight: var(--weight-medium);
        color: var(--color-gold);
      }

      .challenge-pool-label {
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .challenge-details {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-3);
        background: var(--color-surface-2);
        border-radius: var(--radius-md);
      }

      .challenge-detail {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        flex: 1;
      }

      .challenge-detail-value {
        font-size: var(--text-base);
        font-weight: var(--weight-medium);
        color: var(--color-text);
      }

      .challenge-detail-label {
        font-size: 10px;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      /* Gold Button */
      .btn-gold-button {
        display: flex;
        align-items: center;
        gap: 4px;
        padding: var(--space-2) var(--space-3);
        background: transparent;
        border: 1px solid var(--color-border-gold);
        border-radius: var(--radius-md);
        cursor: pointer;
        transition: all var(--transition-base);
        flex-shrink: 0;
      }

      .btn-gold-button:hover:not(:disabled) {
        background: var(--color-gold-glow);
      }

      .btn-gold-button.golded {
        background: var(--color-gold-glow);
        border-color: var(--color-gold);
      }

      .gold-count {
        font-family: var(--font-mono);
        font-size: var(--text-xs);
        color: var(--color-gold);
      }

      .win-badge-card {
        position: relative;
        background: linear-gradient(135deg, #0F0F0F, #1A1500);
        border: 1px solid var(--color-gold-dim);
        border-radius: var(--radius-xl);
        padding: var(--space-6);
        overflow: hidden;
        box-shadow: 0 0 48px rgba(201,168,76,0.25);
      }

      .win-badge-bg-grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(rgba(201,168,76,0.04) 1px, transparent 1px),
          linear-gradient(90deg, rgba(201,168,76,0.04) 1px, transparent 1px);
        background-size: 24px 24px;
        pointer-events: none;
      }

      .win-badge-content {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
      }

      .win-badge-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
      }

      .win-badge-logo {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        letter-spacing: 0.2em;
        color: var(--color-gold);
      }

      .win-badge-tag {
        font-size: 9px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--color-gold-dim);
        border: 1px solid var(--color-border-gold);
        padding: 2px var(--space-2);
        border-radius: var(--radius-full);
      }

      .win-badge-trophy {
        font-size: 2.5rem;
        margin-top: var(--space-2);
      }

      .win-badge-avatar {
        width: 64px;
        height: 64px;
        font-size: 24px;
      }

      .win-badge-name {
        font-family: var(--font-display);
        font-size: var(--text-2xl);
        font-weight: var(--weight-light);
        color: var(--color-text);
      }

      .win-badge-sub {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }

      .win-badge-title {
        font-size: var(--text-sm);
        color: var(--color-gold);
        font-style: italic;
      }

      .win-badge-divider {
        width: 100%;
        height: 1px;
        background: linear-gradient(90deg, transparent, rgba(201,168,76,0.3), transparent);
        margin: var(--space-2) 0;
      }

      .win-badge-stat-row {
        display: flex;
        justify-content: center;
      }

      .win-badge-stat-value {
        font-family: var(--font-mono);
        font-size: var(--text-2xl);
        color: var(--color-gold);
      }

      .win-badge-stat-label {
        font-size: 9px;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: rgba(201,168,76,0.5);
        display: block;
        text-align: center;
      }

      .win-badge-footer {
        margin-top: var(--space-2);
      }

      .duel-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

	        .organization-verified-mark {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 15px;
        height: 15px;
        margin-left: 4px;
        border-radius: 50%;
        background: rgba(201, 168, 76, 0.14);
        border: 1px solid rgba(201, 168, 76, 0.65);
        color: var(--color-gold);
        font-size: 10px;
        font-weight: 800;
        line-height: 1;
        vertical-align: middle;
        flex-shrink: 0;
      }

      .arena-challenge-creator {
        display: flex;
        align-items: center;
        gap: 3px;
        margin-top: 5px;
        color: var(--color-text-muted);
        font-size: 11px;
      }

      .duel-combatant-name .organization-verified-mark {
        margin-left: 3px;
      }

      .duel-vs-row-v2 {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-4) var(--space-3);
        background: var(--color-surface-2);
        border-radius: var(--radius-md);
      }

      .duel-combatant {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-1);
        flex: 1;
        min-width: 0;
      }

      .duel-avatar {
        width: 52px;
        height: 52px;
        font-size: 18px;
        margin: 0 auto;
      }

      .duel-combatant-winner .duel-avatar {
        box-shadow: 0 0 14px rgba(201,168,76,0.6);
        border-color: var(--color-gold);
      }

      .duel-combatant-name {
        font-size: var(--text-xs);
        color: var(--color-text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }

      .duel-mini-actions {
        display: flex;
        gap: 6px;
        margin-top: 2px;
      }

      .duel-icon-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        color: var(--color-text-muted);
        cursor: pointer;
        font-size: 12px;
        font-weight: 700;
        transition: all var(--transition-base);
        flex-shrink: 0;
        padding: 0;
      }

      .duel-icon-btn:hover {
        background: var(--color-gold-glow);
        border-color: var(--color-border-gold);
        color: var(--color-gold);
      }

      .duel-icon-btn-gold {
        border-color: var(--color-border-gold);
        color: var(--color-gold);
      }

      .duel-icon-btn-danger {
        border-color: rgba(201,75,75,0.4);
        color: var(--color-danger);
      }

      .duel-bottom-row {
        display: flex;
        gap: var(--space-2);
        align-items: center;
      }

      .duel-bottom-row .btn-play-quick-duel,
      .duel-bottom-row .btn-accept-duel {
        flex: 1;
      }

      .duel-vs-badge {
        position: relative;
        font-family: var(--font-mono);
        font-size: var(--text-lg);
        font-weight: var(--weight-bold);
        color: var(--color-gold);
        padding: 0 var(--space-3);
        text-shadow: 0 0 10px rgba(201,168,76,0.5);
        animation: vsPulse 2s ease-in-out infinite;
      }

            @keyframes vsPulse {
        0%, 100% { text-shadow: 0 0 6px rgba(201,168,76,0.35); }
        50%      { text-shadow: 0 0 16px rgba(201,168,76,0.75); }
      }

      .duel-marquee-wrap {
        overflow: hidden;
        white-space: nowrap;
        background: var(--color-gold-glow);
        border: 1px solid var(--color-border-gold);
        border-radius: var(--radius-md);
        padding: var(--space-2) 0;
        margin-bottom: var(--space-3);
      }

      .duel-marquee-track {
        display: inline-block;
        padding-left: 100%;
        font-size: var(--text-xs);
        font-weight: var(--weight-medium);
        color: var(--color-gold);
        letter-spacing: 0.02em;
        animation: duelMarqueeScroll 18s linear infinite;
      }

      @keyframes duelMarqueeScroll {
        0%   { transform: translateX(0); }
        100% { transform: translateX(-50%); }
      }

      /* Crew chat */
      .chat-message {
        display: flex;
        gap: var(--space-2);
        align-items: flex-start;
        max-width: 100%;
      }

      .chat-message-body {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: var(--space-2) var(--space-3);
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        max-width: 78%;
      }

      .chat-message-me {
        flex-direction: row-reverse;
      }

      .chat-message-me .chat-message-body {
        background: linear-gradient(135deg, rgba(201,168,76,0.10), var(--color-surface-2));
        border-color: var(--color-border-gold);
        align-items: flex-end;
        text-align: right;
      }

      .chat-message-sender {
        font-size: 10px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-gold);
      }

      .chat-message-text {
        font-size: var(--text-sm);
        color: var(--color-text);
        line-height: 1.5;
        word-break: break-word;
      }

      .chat-message {
        transition: transform 0.15s ease;
        position: relative;
        touch-action: pan-y;
      }
      .chat-message.swipe-armed::after {
        content: '↩';
        position: absolute;
        left: -26px;
        top: 50%;
        transform: translateY(-50%);
        color: var(--color-gold);
        font-size: 16px;
      }
      .reply-quote {
        display: flex;
        flex-direction: column;
        gap: 1px;
        padding: 4px 8px;
        margin-bottom: 4px;
        border-left: 2px solid var(--color-gold-dim);
        background: rgba(201,168,76,0.06);
        border-radius: 4px;
      }
      .reply-quote-sender {
        font-size: 10px;
        color: var(--color-gold);
        font-weight: var(--weight-medium);
      }
      .reply-quote-text {
        font-size: 11px;
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 220px;
      }
      .reply-preview-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
        padding: var(--space-2) var(--space-3);
        background: var(--color-surface-2);
        border-left: 2px solid var(--color-gold);
        border-radius: var(--radius-md);
        margin-bottom: var(--space-2);
      }
      .reply-preview-content {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .reply-preview-label {
        font-size: 10px;
        color: var(--color-gold);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      .reply-preview-text {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
            .reply-preview-cancel {
        background: none;
        border: none;
        color: var(--color-text-muted);
        font-size: 18px;
        cursor: pointer;
        flex-shrink: 0;
      }

      .mention-highlight {
        color: var(--color-gold);
        font-weight: 600;
        background: var(--color-gold-glow);
        padding: 0 2px;
        border-radius: 3px;
      }

      #crew-mention-autocomplete {
        display: none;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
        margin-bottom: var(--space-2);
        overflow: hidden;
      }

      .mention-option {
        padding: var(--space-2) var(--space-3);
        font-size: var(--text-sm);
        cursor: pointer;
        border-bottom: 1px solid var(--color-border);
      }

      .mention-option:last-child { border-bottom: none; }
      .mention-option:hover { background: var(--color-surface-2); color: var(--color-gold); }

      .pinned-bar {
        background: var(--color-gold-glow);
        border: 1px solid var(--color-border-gold);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        margin-bottom: var(--space-2);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .pinned-bar-label {
        font-size: 10px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-gold);
        margin-bottom: 2px;
      }

      .pinned-bar-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2);
      }

      .pinned-bar-content {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }

      .pinned-bar-sender {
        font-size: 10px;
        color: var(--color-gold);
        font-weight: 600;
      }

      .pinned-bar-text {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .pinned-bar-unpin {
        background: none;
        border: 1px solid var(--color-border);
        border-radius: var(--radius-full);
        color: var(--color-text-muted);
        font-size: 10px;
        padding: 2px 8px;
        cursor: pointer;
        flex-shrink: 0;
      }

      .pinned-bar-unpin:hover { color: var(--color-gold); border-color: var(--color-border-gold); }

      .btn-pin-message {
        background: none;
        border: none;
        cursor: pointer;
        font-size: 11px;
        padding: 0;
        opacity: 0.6;
      }

      .btn-pin-message:hover { opacity: 1; }
	  
/* =========================================
   AURUM CREW CHAT — PROFESSIONAL EXPERIENCE
========================================= */

.crew-chat-modal {
  display: flex;
  flex-direction: column;
  width: min(720px, 96vw);
  height: min(760px, 88vh);
  max-height: 88vh;
  padding: 20px;
  overflow: hidden;
  border: 1px solid var(--color-border-gold);
  background:
    radial-gradient(circle at top right, rgba(201,168,76,0.09), transparent 38%),
    var(--color-surface);
}

.crew-chat-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 15px;
  border-bottom: 1px solid var(--color-border);
}

.crew-chat-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.crew-chat-heading-icon {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  color: var(--color-gold);
  font-size: 21px;
  border: 1px solid var(--color-border-gold);
  border-radius: 14px;
  background: var(--color-gold-glow);
}

.crew-chat-heading-copy {
  min-width: 0;
}

.crew-chat-heading-copy .modal-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.crew-chat-live-line {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 4px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.crew-chat-live-dot,
.crew-chat-online-indicator {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #36c98b;
  box-shadow: 0 0 9px rgba(54,201,139,0.45);
}

.crew-chat-online-members {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 48px;
  padding: 9px 0;
  overflow-x: auto;
  border-bottom: 1px solid var(--color-border);
}

.crew-chat-online-person {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  color: var(--color-text-muted);
  font-size: 11px;
}

.crew-chat-online-avatar {
  position: relative;
  width: 27px;
  height: 27px;
}

.crew-chat-online-avatar .avatar {
  width: 27px;
  height: 27px;
  font-size: 11px;
}

.crew-chat-online-indicator {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 9px;
  height: 9px;
  border: 2px solid var(--color-surface);
}

.crew-chat-messages {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 13px;
  padding: 16px 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--color-border) transparent;
}

.crew-chat-messages .chat-message {
  animation: crewMessageIn 0.2s ease both;
}

@keyframes crewMessageIn {
  from {
    opacity: 0;
    transform: translateY(7px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.crew-chat-modal .chat-message-body {
  max-width: min(82%, 520px);
  padding: 10px 13px;
  border-radius: 15px;
  border-top-left-radius: 5px;
  box-shadow: 0 3px 12px rgba(0,0,0,0.08);
}

.crew-chat-modal .chat-message-me .chat-message-body {
  border-radius: 15px;
  border-top-right-radius: 5px;
}

.crew-chat-modal .chat-message-sender {
  font-size: 10px;
  letter-spacing: 0.04em;
}

.crew-chat-modal .chat-message-text {
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.crew-chat-typing {
  min-height: 24px;
  padding: 0 5px;
  color: var(--color-text-muted);
  font-size: 11px;
}

.crew-chat-typing-content {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.crew-chat-typing-dots {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.crew-chat-typing-dots i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--color-gold);
  animation: crewTypingPulse 1s infinite ease-in-out;
}

.crew-chat-typing-dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.crew-chat-typing-dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes crewTypingPulse {
  0%, 60%, 100% {
    opacity: 0.35;
    transform: translateY(0);
  }
  30% {
    opacity: 1;
    transform: translateY(-4px);
  }
}

.crew-chat-composer {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 10px;
  border: 1px solid var(--color-border-gold);
  border-radius: 15px;
  background: var(--color-surface-2);
}

.crew-chat-composer .input {
  min-width: 0;
  flex: 1;
  border: none;
  background: transparent;
  box-shadow: none;
}

.crew-chat-composer .input:focus {
  outline: none;
  box-shadow: none;
}

.crew-chat-composer-hint {
  padding: 7px 4px 0;
  color: var(--color-text-muted);
  font-size: 10px;
}

@media (max-width: 600px) {
  .crew-chat-modal {
    width: 100%;
    height: 100dvh;
    max-height: 100dvh;
    padding: 14px;
    border-radius: 0;
  }

  #crew-chat-modal {
    padding: 0;
    align-items: stretch;
  }

  .crew-chat-header {
    gap: 7px;
  }

  .crew-chat-header > button {
    font-size: 10px;
    padding: 7px;
  }

  .crew-chat-modal .chat-message-body {
    max-width: 88%;
  }

  .crew-chat-composer {
    padding: 7px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .crew-chat-modal *,
  .crew-chat-modal *::before,
  .crew-chat-modal *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}

      /* =========================================
         PREMIUM DISCOVER EXPERIENCE
      ========================================= */

      .arena-wrap,
      .arena-discovery,
      .arena-discovery-grid,
      .arena-discovery-column {
        min-width: 0;
        max-width: 100%;
      }

      .arena-discovery {
        display: flex;
        flex-direction: column;
        gap: 18px;
        width: 100%;
      }

      .arena-discovery-heading h3 {
        font-size: clamp(21px, 3vw, 29px);
        font-weight: 600;
        letter-spacing: -0.035em;
        margin: 4px 0;
      }

      .arena-discovery-heading p:last-child {
        max-width: 580px;
        color: var(--color-text-muted);
        font-size: 13px;
        line-height: 1.6;
      }

      .arena-discovery-switch {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 5px;
        width: fit-content;
        max-width: 100%;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: 14px;
      }

      .arena-discovery-filter {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        min-height: 39px;
        padding: 8px 15px;
        border: 1px solid transparent;
        border-radius: 10px;
        background: transparent;
        color: var(--color-text-muted);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
        cursor: pointer;
        transition: all .2s ease;
      }

      .arena-discovery-filter.active {
        color: var(--color-gold);
        background: var(--color-gold-glow);
        border-color: var(--color-border-gold);
      }

      .arena-discovery-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: start;
        gap: 18px;
        width: 100%;
      }

      .arena-discovery-column {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
        padding: 15px;
        border: 1px solid var(--color-border);
        border-radius: 17px;
        background: var(--color-surface);
      }

      .arena-discovery-column-heading,
      .arena-discovery-column-heading > div {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .arena-discovery-column-heading {
        justify-content: space-between;
        padding-bottom: 13px;
        border-bottom: 1px solid var(--color-border);
      }

      .arena-discovery-column-heading h4 {
        font-size: 15px;
        font-weight: 650;
        margin: 0;
      }

      .arena-discovery-column-heading p {
        color: var(--color-text-muted);
        font-size: 11px;
        margin-top: 3px;
      }

      .arena-discovery-column-icon {
        display: grid;
        place-items: center;
        width: 39px;
        height: 39px;
        flex-shrink: 0;
        border-radius: 12px;
        background: var(--color-gold-glow);
        border: 1px solid var(--color-border-gold);
        font-size: 18px;
      }

      .arena-discovery-duel-badge {
        color: var(--color-gold);
        border: 1px solid var(--color-border-gold);
        background: var(--color-gold-glow);
        border-radius: 20px;
        padding: 5px 8px;
        font-size: 8px;
        letter-spacing: .08em;
        white-space: nowrap;
      }

      .arena-challenge-controls {
        display: flex;
        flex-direction: column;
        gap: 9px;
        min-width: 0;
      }

      .arena-challenge-controls .form-input {
        width: 100%;
        min-width: 0;
        max-width: 100%;
      }

      .arena-challenge-controls .arena-tabs {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 4px;
        padding: 4px;
        background: var(--color-surface-2);
        border-radius: 10px;
      }

      .arena-challenge-controls .arena-tab {
        padding: 9px 5px;
        text-align: center;
        font-size: 11px;
        white-space: nowrap;
      }

      .arena-discovery-column .challenge-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-width: 0;
        width: 100%;
      }

      .arena-challenge-card {
        min-width: 0;
        width: 100%;
        padding: 15px;
        gap: 13px;
        border: 1px solid var(--color-border);
        border-radius: 14px;
        background: var(--color-surface-2);
      }

      .arena-challenge-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 7px;
      }

      .arena-challenge-type-badge,
      .arena-challenge-status {
        font-size: 9px;
        font-weight: 700;
        letter-spacing: .07em;
        text-transform: uppercase;
      }

      .arena-challenge-type-badge {
        color: var(--color-gold);
      }

      .arena-challenge-status {
        padding: 5px 8px;
        border-radius: 20px;
        background: var(--color-gold-glow);
        color: var(--color-gold);
      }

      .arena-challenge-card-heading {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }

      .arena-challenge-card-icon {
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        flex-shrink: 0;
        border-radius: 12px;
        background: var(--color-gold-glow);
        font-size: 20px;
      }

      .arena-challenge-card-copy {
        min-width: 0;
      }

      .arena-challenge-card-copy h4 {
        font-size: 14px;
        font-weight: 650;
        line-height: 1.4;
        overflow-wrap: anywhere;
      }

      .arena-challenge-card-copy p {
        margin-top: 3px;
        color: var(--color-text-muted);
        font-size: 11px;
      }

      .arena-challenge-description {
        color: var(--color-text-muted);
        font-size: 12px;
        line-height: 1.6;
        overflow-wrap: anywhere;
      }

      .arena-challenge-tags,
      .arena-challenge-skills {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .arena-challenge-tags span,
      .arena-challenge-skills span {
        max-width: 100%;
        padding: 5px 8px;
        border-radius: 7px;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        color: var(--color-text-muted);
        font-size: 9px;
        overflow-wrap: anywhere;
      }

      .arena-challenge-prize {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 7px;
        padding: 11px 8px;
        border-radius: 10px;
        background: var(--color-surface);
        border: 1px solid var(--color-border);
      }

      .arena-challenge-prize > div {
        display: flex;
        flex-direction: column;
        gap: 5px;
        min-width: 0;
        text-align: center;
      }

      .arena-challenge-prize span {
        color: var(--color-text-muted);
        font-size: 8px;
        letter-spacing: .05em;
      }

      .arena-challenge-prize strong {
        color: var(--color-text);
        font-size: 11px;
        overflow-wrap: anywhere;
      }

      .arena-challenge-prize > div:first-child strong {
        color: var(--color-gold);
      }

      .arena-discovery-empty {
        padding: 25px 14px;
        text-align: center;
        border: 1px dashed var(--color-border);
        border-radius: 13px;
      }

      .arena-discovery-empty-icon {
        font-size: 27px;
        margin-bottom: 9px;
      }

      .arena-discovery-empty h4 {
        font-size: 14px;
        margin-bottom: 5px;
      }

      .arena-discovery-empty p {
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.6;
      }

      .arena-discovery-grid[data-discovery-mode="challenges"] {
        grid-template-columns: minmax(0, 1fr);
      }

      .arena-discovery-grid[data-discovery-mode="duels"] {
        grid-template-columns: minmax(0, 1fr);
      }

      .arena-discovery-grid[data-discovery-mode="challenges"]
      #arena-discovery-duels,
      .arena-discovery-grid[data-discovery-mode="duels"]
      #arena-discovery-challenges {
        display: none;
      }

      .arena-wrap,
      .arena-wrap * {
        box-sizing: border-box;
      }

      @media (max-width: 760px) {
        .arena-wrap {
          padding: 12px;
          gap: 15px;
          width: 100%;
          overflow-x: clip;
        }

        .arena-header {
          align-items: center;
          gap: 10px;
        }

        .arena-title {
          font-size: 25px;
        }

        .arena-header-description {
          font-size: 11px;
          line-height: 1.5;
        }

        .arena-stats {
          gap: 7px;
          padding: 11px 7px;
        }

        .arena-stat-value {
          font-size: 13px;
        }

        .arena-stat-label {
          font-size: 8px;
          text-align: center;
        }

        .arena-discovery-grid {
          grid-template-columns: minmax(0, 1fr);
          gap: 13px;
        }

        .arena-discovery-column {
          padding: 12px;
          border-radius: 14px;
        }

        .arena-discovery-switch {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          width: 100%;
        }

        .arena-discovery-filter {
          min-width: 0;
          padding: 9px 4px;
          font-size: 11px;
        }

        .arena-challenge-card {
          padding: 12px;
        }

        .duel-vs-row-v2 {
          padding: 12px 7px;
        }

        .duel-combatant-name {
          max-width: 100px;
        }

        .arena-discovery-column .challenge-title {
          white-space: normal;
          overflow-wrap: anywhere;
        }
      }

      @media (max-width: 380px) {
        .arena-wrap {
          padding: 9px;
        }

        .arena-discovery-column {
          padding: 10px;
        }

        .arena-challenge-prize {
          gap: 3px;
          padding: 9px 4px;
        }

        .arena-challenge-prize span {
          font-size: 7px;
        }

        .arena-challenge-prize strong {
          font-size: 10px;
        }

        .arena-discovery-column-heading p {
          font-size: 10px;
        }
      }

	  /* =========================================
   MY ACTIVITIES
========================================= */

.arena-my-activities {
  width: 100%;
  min-width: 0;
  padding: 24px 0;
}

.arena-my-activities-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 28px;
}

.arena-my-activities-heading h3 {
  margin: 5px 0 8px;
  font-size: clamp(24px, 3vw, 34px);
  font-weight: 800;
}

.arena-my-activities-heading p {
  color: var(--color-text-muted);
  line-height: 1.65;
}

.arena-activity-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 26px;
}

.arena-activity-stat {
  padding: 20px;
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: 16px;
  background: var(--color-surface-2);
}

.arena-activity-stat strong,
.arena-activity-stat span {
  display: block;
}

.arena-activity-stat strong {
  font-size: 26px;
  color: var(--color-gold);
}

.arena-activity-stat span {
  margin-top: 5px;
  font-size: 13px;
  color: var(--color-text-muted);
}

.arena-activity-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 22px;
}

.arena-activity-filter {
  padding: 10px 18px;
  border: 1px solid var(--color-border);
  border-radius: 30px;
  background: var(--color-surface-2);
  color: var(--color-text-muted);
  cursor: pointer;
}

.arena-activity-filter.active {
  color: var(--color-gold);
  border-color: var(--color-gold);
  background: var(--color-surface);
}

.arena-my-activities-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  min-width: 0;
}

.arena-activity-card {
  min-width: 0;
  padding: 22px;
  border: 1px solid var(--color-border);
  border-radius: 18px;
  background: var(--color-surface-2);
  overflow-wrap: anywhere;
}

.arena-activity-card-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 18px;
}

.arena-activity-type {
  color: var(--color-gold);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .09em;
}

.arena-activity-status {
  padding: 6px 10px;
  border: 1px solid var(--color-border);
  border-radius: 30px;
  font-size: 11px;
  color: var(--color-text-muted);
  text-transform: capitalize;
}

.arena-activity-card h4 {
  margin: 0 0 10px;
  font-size: 18px;
  line-height: 1.4;
}

.arena-activity-relationship {
  color: var(--color-text-muted);
  font-size: 13px;
}

.arena-activity-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0;
}

.arena-activity-meta span {
  padding: 6px 9px;
  border-radius: 8px;
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: 11px;
}

.arena-activity-empty {
  grid-column: 1 / -1;
  padding: 48px 20px;
  text-align: center;
  border: 1px dashed var(--color-border);
  border-radius: 18px;
}

.arena-activity-empty p {
  color: var(--color-text-muted);
}

.arena-activity-duel {
  min-width: 0;
}

.arena-activity-duel .duel-card-v2 {
  height: 100%;
}

@media (max-width: 760px) {
  .arena-my-activities {
    padding: 18px 0;
  }

  .arena-my-activities-heading {
    flex-direction: column;
    gap: 16px;
  }

  .arena-activity-stats {
    gap: 10px;
  }

  .arena-activity-stat {
    padding: 14px;
  }

  .arena-activity-stat strong {
    font-size: 22px;
  }

  .arena-my-activities-list {
    grid-template-columns: minmax(0, 1fr);
  }

  .arena-activity-card {
    padding: 18px;
  }
}

@media (max-width: 380px) {
  .arena-activity-stats {
    grid-template-columns: minmax(0, 1fr);
  }
}

    `;
    document.head.appendChild(style);
  },
};
