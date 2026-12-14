/* ============================================
   AURUM — Full Leaderboard Page — Module G
   Real data, stealth mode, skeleton loaders.
============================================ */

window.LeaderboardPage = {
  container:    null,
  initialized:  false,
  currentBoard: 'earners',
  cachedBoards: {},
  cachedUserRanks: {},
  loadRequestId: 0,
  init(containerId) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;
    if (!this.initialized) {
      this.render();
      this.loadBoard('earners');
		this.loadSkillCategories();
      this.initialized = true;
    }
  },

  render() {
    this.container.innerHTML = `
      <div class="lb-page-wrap">

        <!-- Header -->
        <div class="lb-page-header">
          <p class="section-eyebrow">Live Rankings</p>
          <h2 class="lb-page-title">The Leaderboard</h2>
          <span class="live-dot">
            <span class="live-pulse"></span>
            Live
          </span>
        </div>

        <!-- Your rank card -->
        <div class="your-rank-card card card-gold" id="your-rank-card">
          <div style="display:flex;align-items:center;gap:var(--space-3);">
            <div class="avatar avatar-sm avatar-gold" id="lb-user-avatar">—</div>
            <div style="flex:1;">
              <p style="font-size:var(--text-sm);font-weight:var(--weight-medium);
                color:var(--color-text);" id="lb-username">—</p>
              <div style="display:flex;align-items:center;gap:var(--space-2);
                margin-top:var(--space-1);">
                <span class="badge badge-muted" id="lb-league"
                  style="font-size:9px;">—</span>
                <span style="font-size:10px;color:var(--color-text-muted);">
                  Score: <span class="mono" id="lb-user-score">—</span>
                </span>
              </div>
            </div>
            <div style="text-align:right;">
  <p class="mono"
    style="font-size:var(--text-xl);color:var(--color-gold);"
    id="lb-your-rank">#—</p>
  <p id="lb-rank-caption"
    style="font-size:10px;letter-spacing:0.08em;text-transform:uppercase;
    color:var(--color-text-muted);">Your Rank</p>
</div>
          </div>
        </div>

        <!-- Board tabs -->
        <div class="board-tabs">
          <button class="board-tab active" data-board="earners">Top Earners</button>
          <button class="board-tab" data-board="generous">Most Generous</button>
          <button class="board-tab" data-board="champions">Challenge Wins</button>
        </div>

                <!-- Global leaderboard -->
        <div class="lb-full-list" id="lb-full-list"></div>

        <!-- Hybrid skill rankings -->
        <section class="skill-rankings-section" id="skill-rankings-section">
          <div class="skill-section-heading">
            <div>
              <p class="section-eyebrow">Talent recognition</p>
              <h3 class="skill-section-title">Skills &amp; Mastery</h3>
              <p class="skill-section-copy">
                Real ability. Demonstrated work. Recognised achievement.
              </p>
            </div>
            <span class="skill-section-mark">✦</span>
          </div>

          <div class="skill-ranking-panel">
            <div class="skill-ranking-toolbar">
              <div>
                <label class="skill-control-label" for="skill-ranking-select">
                  Explore a skill
                </label>
                <select id="skill-ranking-select" class="form-input">
                  <option value="">Loading skill categories...</option>
                </select>
              </div>
              <button class="btn btn-outline btn-sm" id="skill-evidence-toggle"
                type="button">
                + Submit evidence
              </button>
            </div>

            <div class="skill-method-note">
              <span>✦</span>
              Rankings prioritise official competition placements, followed
              by verified practical work and credentials.
            </div>

            <div id="skill-ranking-results" aria-live="polite">
              <div class="skill-empty-state">
                Loading recognised skills...
              </div>
            </div>

            <form id="skill-evidence-form" class="skill-evidence-form"
              style="display:none;">
              <div>
                <p class="skill-form-title">Show what you can do</p>
                <p class="skill-form-copy">
                  Submit a work sample or credential for admin verification.
                </p>
              </div>

              <label class="skill-control-label" for="skill-evidence-name">
                Skill
              </label>
              <input class="form-input" id="skill-evidence-name"
                name="skill" maxlength="80" required
                placeholder="e.g. Frontend Development" />

              <label class="skill-control-label" for="skill-evidence-type">
                Evidence type
              </label>
              <select class="form-input" id="skill-evidence-type"
                name="evidence_type" required>
                <option value="work_sample">Practical work sample</option>
                <option value="credential">Professional credential</option>
              </select>

              <label class="skill-control-label" for="skill-evidence-title">
                Evidence title
              </label>
              <input class="form-input" id="skill-evidence-title"
                name="title" minlength="3" maxlength="120" required
                placeholder="Give your evidence a clear title" />

              <label class="skill-control-label" for="skill-evidence-url">
                Secure evidence link (HTTPS)
              </label>
              <input class="form-input" id="skill-evidence-url"
                name="evidence_url" type="url" maxlength="1000"
                placeholder="https://..." required />

              <label class="skill-control-label" for="skill-evidence-description">
                Short explanation
              </label>
              <textarea class="form-input" id="skill-evidence-description"
                name="description" maxlength="1000" rows="3"
                placeholder="What does this work demonstrate?"></textarea>

              <div class="skill-form-actions">
                <button class="btn btn-ghost btn-sm" id="skill-evidence-cancel"
                  type="button">Cancel</button>
                <button class="btn btn-primary btn-sm" type="submit">
                  Submit for review
                </button>
              </div>
              <p class="skill-form-footnote">
                Submissions remain unverified until reviewed. Evidence does
                not guarantee a ranking position.
              </p>
            </form>
          </div>
        </section>
      </div>
    `;

    this.applyStyles();
    this.bindEvents();
    this.setUserCard();
  },

  setUserCard() {
    const user = window.App?.user;
    if (!user) return;

    const username = user.username || user.firstName || '?';
    const league   = user.league   || 'Bronze';
    const score    = user.aurum_score || 0;

    const avatar   = document.getElementById('lb-user-avatar');
    const nameEl   = document.getElementById('lb-username');
    const leagueEl = document.getElementById('lb-league');
    const scoreEl  = document.getElementById('lb-user-score');

    if (avatar)   avatar.textContent   = username.charAt(0).toUpperCase();
    if (nameEl)   nameEl.textContent   = username;
    if (scoreEl)  scoreEl.textContent  = AURUM.formatNumber(score);
    if (leagueEl) {
      leagueEl.textContent = league;
      leagueEl.className   = `badge ${AURUM.getLeagueBadge(league)}`;
      leagueEl.style.fontSize = '9px';
    }

    /* Rank is populated after board loads — set placeholder */
    const rankEl = document.getElementById('lb-your-rank');
    if (rankEl) rankEl.textContent = '#—';
  },

  bindEvents() {
    document.querySelectorAll('.board-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.board-tab')
          .forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.currentBoard = tab.dataset.board;
        this.loadBoard(tab.dataset.board);
      });
    });
	      document.getElementById('skill-ranking-select')
      ?.addEventListener('change', event => {
        this.loadSkillRankings(event.target.value);
      });

    document.getElementById('skill-evidence-toggle')
      ?.addEventListener('click', () => {
        const form = document.getElementById('skill-evidence-form');
        if (!form) return;

        form.style.display =
          form.style.display === 'none' ? 'grid' : 'none';
      });

    document.getElementById('skill-evidence-cancel')
      ?.addEventListener('click', () => {
        const form = document.getElementById('skill-evidence-form');
        if (form) form.style.display = 'none';
      });

    document.getElementById('skill-evidence-form')
      ?.addEventListener('submit', event => {
        this.submitSkillEvidence(event);
      });
  },

  
  async loadBoard(type) {
    const list = document.getElementById('lb-full-list');
    if (!list) return;

    const requestId = ++this.loadRequestId;
    const cached = this.cachedBoards[type];

    if (cached) {
      this.renderBoard(cached, type);
      this.updateUserRank(this.cachedUserRanks[type], type);
    } else {
      list.innerHTML = this.skeletons(7);
    }

    try {
      const data = await AURUM.LeaderboardAPI.getFull(type);

      // Prevent an older tab request from replacing the active board.
      if (
        requestId !== this.loadRequestId ||
        type !== this.currentBoard
      ) return;

      const entries = Array.isArray(data.entries)
        ? data.entries
        : [];

      const userRank = data.user_rank || null;

      this.cachedBoards[type] = entries;
      this.cachedUserRanks[type] = userRank;

      this.renderBoard(entries, type);
      this.updateUserRank(userRank, type);

    } catch (err) {
      console.error('[Leaderboard] Failed to load board:', err);

      if (
        requestId !== this.loadRequestId ||
        type !== this.currentBoard
      ) return;

      if (cached) {
        this.renderBoard(cached, type);
        this.updateUserRank(this.cachedUserRanks[type], type);
        return;
      }

      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">⚠️</div>
          <h4>Leaderboard unavailable</h4>
          <p>We couldn't retrieve the latest rankings. Please try again.</p>
          <button class="btn btn-secondary" id="lb-retry">
            Try again
          </button>
        </div>
      `;

      document.getElementById('lb-retry')
        ?.addEventListener('click', () => this.loadBoard(type));
    }
  },

  
  updateUserRank(userRank, type) {
    const rankEl = document.getElementById('lb-your-rank');
    const captionEl = document.getElementById('lb-rank-caption');

    if (!rankEl) return;

    const rank = userRank?.rank ?? null;
    const movement = userRank?.rank_delta ?? null;

    if (!rank) {
      rankEl.textContent = '#—';

      if (captionEl) {
        captionEl.textContent = userRank?.in_snapshot === false
          ? 'Outside top 100 snapshot'
          : 'Rank unavailable';
      }

      return;
    }

    rankEl.textContent = `#${rank}`;

    if (!captionEl) return;

    if (movement === null) {
      captionEl.textContent = 'Your Rank';
    } else if (movement > 0) {
      captionEl.textContent = `↑ ${movement} since previous snapshot`;
    } else if (movement < 0) {
      captionEl.textContent = `↓ ${Math.abs(movement)} since previous snapshot`;
    } else {
      captionEl.textContent = 'No movement';
    }
  },

  renderBoard(entries, type) {
    const list = document.getElementById('lb-full-list');
    if (!list) return;

    const labels = {
      earners:   'earned',
      generous:  'given',
      champions: 'wins',
    };
    const label = labels[type] || 'score';

    if (!entries.length) {
      list.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">📊</div>
          <h4>No data yet</h4>
          <p>The board fills as members compete.</p>
        </div>`;
      return;
    }

    list.innerHTML = entries.map((entry, index) => {
            const rank = Number.isInteger(entry.rank)
        ? entry.rank
        : index + 1;
      const isTop3   = rank <= 3;
      const isStealth = entry.stealth || entry.hide_identity || false;

      const rankDisplay = rank === 1 ? '🥇'
        : rank === 2 ? '🥈'
        : rank === 3 ? '🥉'
        : `#${rank}`;

      const displayName    = isStealth ? 'Anonymous' : (entry.username || '—');
      const displayInitial = isStealth ? '◈'
        : (entry.initials || entry.username?.charAt(0)?.toUpperCase() || '?');

      const value = entry.value
        || entry.total_earned
        || entry.total_given
        || entry.challenge_wins
        || 0;

      /* Highlight current user's row */
      const currentUser = window.App?.user?.username;
      const isMe = !isStealth
        && currentUser
        && entry.username?.toLowerCase() === currentUser.toLowerCase();

      return `
        <div class="lb-full-item fade-in
          ${isTop3 ? 'lb-full-item-top' : ''}
          ${isMe   ? 'lb-full-item-me'  : ''}"
          style="animation-delay:${index * 50}ms;">

          <div class="lb-full-rank">
            ${rankDisplay}
                        ${entry.rank_delta > 0
              ? `<span class="rank-move rank-move-up">▲${entry.rank_delta}</span>`
              : entry.rank_delta < 0
                ? `<span class="rank-move rank-move-down">▼${Math.abs(entry.rank_delta)}</span>`
                : ''}
          </div>

          <div class="avatar avatar-sm ${isTop3 || isMe ? 'avatar-gold' : ''}">
            ${isStealth ? displayInitial : AURUM.avatarInnerHTML(entry.profile_photo_url, displayInitial)}
          </div>

          <div class="lb-full-info">
            <p class="lb-full-name">
              ${displayName}
              ${entry.verified && !isStealth
                ? '<span style="color:var(--color-gold);font-size:10px;">✦</span>'
                : ''}
              ${isMe
                ? '<span style="font-size:9px;color:var(--color-gold);'
                  + 'letter-spacing:0.06em;"> (you)</span>'
                : ''}
            </p>
            <div style="display:flex;align-items:center;gap:var(--space-2);">
              ${!isStealth ? `
                <span class="badge ${AURUM.getLeagueBadge(entry.league)}"
                  style="font-size:9px;">
                  ${entry.league || 'Bronze'}
                </span>
              ` : `
                <span class="badge badge-muted" style="font-size:9px;">
                  Hidden
                </span>
              `}
              ${!isStealth ? `
                <span style="font-size:10px;color:var(--color-text-muted);">
                  Score: <span class="mono">
                    ${AURUM.formatNumber(entry.aurum_score || 0)}
                  </span>
                </span>
              ` : ''}
            </div>
          </div>

          <div class="lb-full-value">
            <span class="mono" style="font-size:var(--text-lg);
              color:${isTop3 || isMe
                ? 'var(--color-gold)' : 'var(--color-text)'};">
              ${type === 'champions'
                ? AURUM.formatNumber(value)
                : AURUM.formatAmount(value)}
            </span>
            <span style="font-size:10px;letter-spacing:0.08em;
              text-transform:uppercase;color:var(--color-text-muted);">
              ${label}
            </span>
          </div>

        </div>
      `;
    }).join('');
  },

	  async loadSkillCategories() {
    const select = document.getElementById('skill-ranking-select');
    const results = document.getElementById('skill-ranking-results');

    if (!select || !results) return;

    try {
      const data = await AURUM.SkillRankingAPI.getSkills();
      const skills = Array.isArray(data.skills) ? data.skills : [];

      select.replaceChildren();

      if (!skills.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'No recognised skills yet';
        select.appendChild(option);

        results.innerHTML = `
          <div class="skill-empty-state">
            <div class="skill-empty-icon">✦</div>
            <h4>Every great ranking starts somewhere</h4>
            <p>
              Skill rankings will appear as official competition results
              and verified evidence become available.
            </p>
          </div>
        `;
        return;
      }

      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Choose a skill';
      select.appendChild(placeholder);

      skills.forEach(skill => {
        const option = document.createElement('option');
        option.value = skill.skill_key;
        option.textContent = skill.skill_name;
        select.appendChild(option);
      });

      select.value = skills[0].skill_key;
      await this.loadSkillRankings(select.value);

    } catch (error) {
      console.error('[Skill Rankings] Category loading failed:', error);

      select.innerHTML = '<option value="">Unable to load skills</option>';

      results.innerHTML = `
        <div class="skill-empty-state">
          <h4>Skill rankings unavailable</h4>
          <p>Please refresh and try again.</p>
        </div>
      `;
    }
  },

  async loadSkillRankings(skill) {
    const results = document.getElementById('skill-ranking-results');
    if (!results) return;

    if (!skill) {
      results.textContent = 'Choose a skill to explore its rankings.';
      return;
    }

    results.innerHTML = `
      <div class="skill-empty-state">
        <span class="skill-loading-mark">✦</span>
        <p>Gathering verified talent...</p>
      </div>
    `;

    try {
      const data = await AURUM.SkillRankingAPI.getRankings(skill, 50, 0);
      this.renderSkillRankings(data);
    } catch (error) {
      console.error('[Skill Rankings] Ranking retrieval failed:', error);

      results.innerHTML = `
        <div class="skill-empty-state">
          <h4>Unable to retrieve this ranking</h4>
          <p>Please try selecting the skill again.</p>
        </div>
      `;
    }
  },

  renderSkillRankings(data) {
    const container = document.getElementById('skill-ranking-results');
    if (!container) return;

    const rankings = Array.isArray(data.rankings)
      ? data.rankings
      : [];

    container.replaceChildren();

    if (!rankings.length) {
      const empty = document.createElement('div');
      empty.className = 'skill-empty-state';

      const icon = document.createElement('div');
      icon.className = 'skill-empty-icon';
      icon.textContent = '✦';

      const heading = document.createElement('h4');
      heading.textContent = 'The next recognised talent could be you';

      const copy = document.createElement('p');
      copy.textContent =
        'No verified ranking records exist for this skill yet. Participate in relevant Challenges or submit evidence for review.';

      empty.append(icon, heading, copy);
      container.appendChild(empty);
      return;
    }

    const podium = document.createElement('div');
    podium.className = 'skill-podium';

    const podiumEntries = rankings.slice(0, 3);

    podiumEntries.forEach(entry => {
      const card = document.createElement('article');
      card.className = `skill-podium-card skill-podium-${entry.rank}`;

      const rank = document.createElement('span');
      rank.className = 'skill-podium-rank';
      rank.textContent = entry.rank === 1
        ? '🥇'
        : entry.rank === 2
          ? '🥈'
          : '🥉';

      const avatar = document.createElement('div');
      avatar.className = 'skill-podium-avatar';
      avatar.textContent =
        (entry.username || '?').charAt(0).toUpperCase();

      const name = document.createElement('strong');
      name.className = 'skill-podium-name';
      name.textContent = entry.username || 'AURUM member';

      const label = document.createElement('span');
      label.className = 'skill-podium-label';
      label.textContent = `Rank #${entry.rank}`;

      const stats = document.createElement('span');
      stats.className = 'skill-podium-stats';
      stats.textContent =
        `${Number(entry.first_places || 0)} first-place result${Number(entry.first_places || 0) === 1 ? '' : 's'}`;

      card.append(rank, avatar, name, label, stats);
      podium.appendChild(card);
    });

    container.appendChild(podium);

    const evidenceNote = document.createElement('p');
    evidenceNote.className = 'skill-ranking-footnote';
    evidenceNote.textContent =
      'Official placements lead the ranking. Verified practical work and credentials provide supporting evidence.';
    container.appendChild(evidenceNote);

    if (rankings.length > 3) {
      const listHeading = document.createElement('h4');
      listHeading.className = 'skill-list-heading';
      listHeading.textContent = 'More recognised talent';
      container.appendChild(listHeading);

      const list = document.createElement('div');
      list.className = 'skill-ranking-list';

      rankings.slice(3).forEach(entry => {
        const row = document.createElement('div');
        row.className = 'skill-ranking-row';

        const position = document.createElement('span');
        position.className = 'skill-ranking-position';
        position.textContent = `#${entry.rank}`;

        const identity = document.createElement('div');
        identity.className = 'skill-ranking-identity';

        const name = document.createElement('strong');
        name.textContent = entry.username || 'AURUM member';

        const evidence = document.createElement('span');
        evidence.textContent =
          `${Number(entry.verified_work || 0)} verified work samples · ${Number(entry.verified_credentials || 0)} credentials`;

        identity.append(name, evidence);

        const wins = document.createElement('span');
        wins.className = 'skill-ranking-wins';
        wins.textContent =
          `${Number(entry.first_places || 0)} wins`;

        row.append(position, identity, wins);
        list.appendChild(row);
      });

      container.appendChild(list);
    }
  },

  async submitSkillEvidence(event) {
    event.preventDefault();

    const form = event.currentTarget;
    const submitButton = form.querySelector('button[type="submit"]');

    if (!form.reportValidity() || !submitButton) return;

    const payload = {
      skill: document.getElementById('skill-evidence-name')?.value.trim(),
      evidence_type:
        document.getElementById('skill-evidence-type')?.value,
      title: document.getElementById('skill-evidence-title')?.value.trim(),
      evidence_url:
        document.getElementById('skill-evidence-url')?.value.trim(),
      description:
        document.getElementById('skill-evidence-description')?.value.trim(),
    };

    submitButton.disabled = true;
    submitButton.textContent = 'Submitting...';

    try {
      await AURUM.SkillRankingAPI.submitEvidence(payload);

      form.reset();
      form.style.display = 'none';

      AURUM.showToast(
        'Evidence submitted. It is awaiting verification.',
        'success'
      );

      await this.loadSkillCategories();

    } catch (error) {
      console.error('[Skill Rankings] Evidence submission failed:', error);

      AURUM.showToast(
        error.message || 'Unable to submit evidence. Please try again.',
        'error'
      );

    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Submit for review';
    }
  },

  skeletons(count) {
    return Array(count).fill(`
      <div style="display:flex;align-items:center;gap:12px;padding:12px;
        background:var(--color-surface);border:1px solid var(--color-border);
        border-radius:12px;">
        <div class="skeleton" style="width:28px;height:20px;border-radius:4px;"></div>
        <div class="skeleton" style="width:32px;height:32px;border-radius:50%;flex-shrink:0;"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:6px;">
          <div class="skeleton" style="height:14px;width:100px;"></div>
          <div class="skeleton" style="height:10px;width:70px;"></div>
        </div>
        <div class="skeleton" style="width:60px;height:24px;border-radius:4px;"></div>
      </div>
    `).join('');
  },

  applyStyles() {
    if (document.getElementById('lb-page-styles')) return;
    const style = document.createElement('style');
    style.id = 'lb-page-styles';
    style.textContent = `
      .lb-page-wrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-5);
        padding: var(--space-4);
        position: relative;
      }

      .lb-page-wrap::before {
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

      .lb-page-header {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        padding-top: var(--space-2);
      }

      .lb-page-title {
        font-family: var(--font-display);
        font-size: var(--text-3xl);
        font-weight: var(--weight-light);
        background: linear-gradient(135deg, var(--color-text) 40%, var(--color-gold) 100%);
        -webkit-background-clip: text;
        background-clip: text;
        -webkit-text-fill-color: transparent;
      }

      .your-rank-card {
        background: linear-gradient(135deg,
          var(--color-surface), rgba(201,168,76,0.05));
        position: relative;
        overflow: hidden;
        animation: rankCardGlow 3s ease-in-out infinite;
      }

      .your-rank-card::after {
        content: '';
        position: absolute;
        top: 0;
        left: -60%;
        width: 40%;
        height: 100%;
        background: linear-gradient(90deg,
          transparent, rgba(201,168,76,0.08), transparent);
        transform: skewX(-20deg);
        animation: rankCardSheen 5s ease-in-out infinite;
      }

      @keyframes rankCardGlow {
        0%, 100% { box-shadow: 0 0 0 1px var(--color-border-gold); }
        50%      { box-shadow: 0 0 20px rgba(201,168,76,0.12), 0 0 0 1px var(--color-gold-dim); }
      }

      @keyframes rankCardSheen {
        0%   { left: -60%; }
        45%  { left: 130%; }
        100% { left: 130%; }
      }

      .board-tabs {
        display: flex;
        gap: var(--space-2);
        border-bottom: 1px solid var(--color-border);
        padding-bottom: var(--space-3);
      }

      .board-tab {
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

      .board-tab.active {
        color: var(--color-gold);
        background: var(--color-gold-glow);
      }

      .lb-full-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .lb-full-item {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
        transition: border-color var(--transition-base);
      }

      .lb-full-item:hover {
        border-color: var(--color-border-gold);
      }

      .lb-full-item-top {
        background: linear-gradient(135deg,
          var(--color-surface), rgba(201,168,76,0.04));
        border-color: var(--color-border-gold);
        position: relative;
      }

      .lb-full-item-top::before {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: var(--radius-lg);
        padding: 1px;
        background: linear-gradient(135deg, var(--color-gold), transparent 60%);
        -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
        -webkit-mask-composite: xor;
        mask-composite: exclude;
        pointer-events: none;
      }

      .lb-full-rank {
        font-size: var(--text-xl);
        transition: transform var(--transition-base);
      }

      .lb-full-item-top .lb-full-rank {
        filter: drop-shadow(0 0 6px rgba(201,168,76,0.5));
      }

      /* Current user's row */
      .lb-full-item-me {
        border-color: var(--color-gold);
        background: linear-gradient(135deg,
          var(--color-surface), rgba(201,168,76,0.08));
      }

      .lb-full-rank {
        width: 32px;
        text-align: center;
        font-size: var(--text-lg);
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .rank-move {
        font-size: 9px;
        font-weight: var(--weight-semi);
        letter-spacing: 0.02em;
      }

      .rank-move-up   { color: var(--color-success); }
      .rank-move-down { color: var(--color-danger); }

      .lb-full-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
      }

      .lb-full-name {
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        color: var(--color-text);
        display: flex;
        align-items: center;
        gap: var(--space-1);
      }

      .lb-full-value {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
        flex-shrink: 0;
      }

      /* Live dot */
      .live-dot {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-xs);
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--color-success);
        margin-top: var(--space-1);
      }

      .live-pulse {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--color-success);
        animation: livePulse 1.5s ease-in-out infinite;
        flex-shrink: 0;
      }

      @keyframes livePulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50%       { opacity: 0.4; transform: scale(1.4); }
      }
		      /* Hybrid skill rankings */
      .skill-rankings-section {
        display: flex;
        flex-direction: column;
        gap: 18px;
        margin-top: 18px;
        padding-top: 28px;
        border-top: 1px solid var(--color-border);
      }

      .skill-section-heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }

      .skill-section-title {
        font-family: var(--font-display);
        font-size: clamp(25px, 5vw, 34px);
        font-weight: var(--weight-light);
        letter-spacing: -0.035em;
        color: var(--color-text);
      }

      .skill-section-copy {
        color: var(--color-text-muted);
        font-size: var(--text-sm);
        margin-top: 5px;
      }

      .skill-section-mark {
        display: grid;
        place-items: center;
        width: 48px;
        height: 48px;
        flex-shrink: 0;
        border: 1px solid var(--color-border-gold);
        border-radius: 15px;
        color: var(--color-gold);
        background: rgba(201,168,76,0.08);
        font-size: 23px;
        box-shadow: 0 0 28px rgba(201,168,76,0.08);
      }

      .skill-ranking-panel {
        display: flex;
        flex-direction: column;
        gap: 18px;
        padding: clamp(14px, 3vw, 24px);
        border: 1px solid var(--color-border);
        border-radius: 18px;
        background:
          radial-gradient(ellipse at 50% 0%, rgba(201,168,76,0.09), transparent 55%),
          var(--color-surface);
      }

      .skill-ranking-toolbar {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
      }

      .skill-ranking-toolbar > div {
        flex: 1;
        min-width: 180px;
      }

      .skill-control-label {
        display: block;
        margin-bottom: 7px;
        color: var(--color-text-muted);
        font-size: 11px;
        font-weight: var(--weight-medium);
        letter-spacing: 0.07em;
        text-transform: uppercase;
      }

      .skill-ranking-toolbar select,
      .skill-evidence-form .form-input {
        width: 100%;
        min-width: 0;
      }

      .skill-method-note {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        padding: 12px 14px;
        border: 1px solid var(--color-border-gold);
        border-radius: 11px;
        background: rgba(201,168,76,0.045);
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.6;
      }

      .skill-method-note span {
        color: var(--color-gold);
        font-size: 15px;
      }

      .skill-podium {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        align-items: end;
        gap: 10px;
      }

      .skill-podium-card {
        display: flex;
        min-width: 0;
        min-height: 174px;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 9px;
        padding: 16px 8px;
        text-align: center;
        border: 1px solid var(--color-border);
        border-radius: 14px;
        background: rgba(255,255,255,0.015);
      }

      .skill-podium-1 {
        min-height: 198px;
        border-color: var(--color-border-gold);
        background: linear-gradient(180deg, rgba(201,168,76,0.13), rgba(201,168,76,0.025));
        box-shadow: 0 8px 30px rgba(201,168,76,0.07);
      }

      .skill-podium-rank {
        font-size: 23px;
      }

      .skill-podium-avatar {
        display: grid;
        place-items: center;
        width: 43px;
        height: 43px;
        border: 1px solid var(--color-border-gold);
        border-radius: 50%;
        color: var(--color-gold);
        background: rgba(201,168,76,0.1);
        font-family: var(--font-display);
        font-size: 19px;
      }

      .skill-podium-1 .skill-podium-avatar {
        width: 51px;
        height: 51px;
        font-size: 22px;
      }

      .skill-podium-name {
        max-width: 100%;
        overflow-wrap: anywhere;
        color: var(--color-text);
        font-size: 12px;
      }

      .skill-podium-label {
        color: var(--color-gold);
        font-size: 10px;
        font-weight: var(--weight-semi);
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }

      .skill-podium-stats {
        color: var(--color-text-muted);
        font-size: 10px;
      }

      .skill-ranking-footnote {
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.6;
      }

      .skill-list-heading {
        margin-top: 8px;
        color: var(--color-text);
        font-size: var(--text-sm);
      }

      .skill-ranking-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .skill-ranking-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 13px;
        border: 1px solid var(--color-border);
        border-radius: 12px;
        background: rgba(255,255,255,0.012);
      }

      .skill-ranking-position {
        width: 34px;
        flex-shrink: 0;
        color: var(--color-gold);
        font-family: var(--font-display);
        font-size: 17px;
        text-align: center;
      }

      .skill-ranking-identity {
        display: flex;
        flex: 1;
        min-width: 0;
        flex-direction: column;
        gap: 4px;
      }

      .skill-ranking-identity strong {
        overflow-wrap: anywhere;
        color: var(--color-text);
        font-size: 12px;
      }

      .skill-ranking-identity span {
        color: var(--color-text-muted);
        font-size: 10px;
      }

      .skill-ranking-wins {
        flex-shrink: 0;
        color: var(--color-gold);
        font-size: 11px;
      }

      .skill-empty-state {
        display: flex;
        min-height: 155px;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 9px;
        padding: 24px 12px;
        text-align: center;
        color: var(--color-text-muted);
      }

      .skill-empty-state h4 {
        color: var(--color-text);
        font-size: 14px;
      }

      .skill-empty-state p {
        max-width: 390px;
        font-size: 12px;
        line-height: 1.6;
      }

      .skill-empty-icon,
      .skill-loading-mark {
        color: var(--color-gold);
        font-size: 27px;
      }

      .skill-evidence-form {
        display: grid;
        grid-template-columns: 1fr;
        gap: 10px;
        padding-top: 18px;
        border-top: 1px solid var(--color-border);
      }

      .skill-form-title {
        color: var(--color-text);
        font-family: var(--font-display);
        font-size: 21px;
      }

      .skill-form-copy,
      .skill-form-footnote {
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.6;
      }

      .skill-form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        margin-top: 5px;
      }

      @media (max-width: 480px) {
        .skill-ranking-toolbar {
          align-items: stretch;
          flex-direction: column;
        }

        .skill-ranking-toolbar > div {
          width: 100%;
        }

        .skill-ranking-toolbar > button {
          width: 100%;
        }

        .skill-podium {
          gap: 6px;
        }

        .skill-podium-card {
          min-height: 160px;
          padding: 12px 5px;
        }

        .skill-podium-1 {
          min-height: 180px;
        }

        .skill-podium-name {
          font-size: 10px;
        }

        .skill-ranking-row {
          padding: 11px 8px;
        }
	   }
    `;
    document.head.appendChild(style);
  },
};
