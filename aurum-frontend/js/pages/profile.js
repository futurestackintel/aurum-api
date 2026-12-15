/* ============================================
   AURUM — Profile Page + Wealth Passport — Module G
   Web Share API, platform buttons, cache-first load.
============================================ */

window.ProfilePage = {
  container:   null,
  initialized: false,
  user:        null,

  init(containerId, user) {
    this.container = document.getElementById(containerId);
    this.user      = user;
    if (!this.container) return;
    if (!this.initialized) {
      this.render();
      this.loadProfile();
      this.initialized = true;
    } else {
      /* Re-entering page — refresh user data silently */
      this._refreshProfile();
    }
  },

  render() {
    this.container.innerHTML = `
      <div class="profile-wrap">

        <!-- Header -->
        <div class="profile-header">
          <div class="profile-avatar-wrap">
            <div class="avatar avatar-xl avatar-gold" id="profile-avatar">—</div>
            <div class="profile-verified" id="profile-verified-badge" style="display:none;">✦</div>
          </div>
          <div class="profile-identity">
            <h3 class="profile-username" id="profile-username">—</h3>
            <span class="badge badge-muted" id="profile-league">—</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:var(--space-2);align-items:flex-end;">
            <a href="settings.html" class="btn btn-ghost btn-sm">Settings</a>
            <button class="btn btn-ghost btn-sm" id="btn-sign-out">Sign Out</button>
          </div>
        </div>

        <!-- Aurum Score card -->
        <div class="score-card card card-gold">
          <div class="score-card-top">
            <div>
              <p style="font-size:var(--text-xs);letter-spacing:0.1em;
                text-transform:uppercase;color:var(--color-text-muted);">
                Aurum Score
              </p>
              <p class="mono" style="font-size:var(--text-4xl);color:var(--color-gold);
                line-height:1.1;" id="profile-score">—</p>
            </div>
            <div style="text-align:right;">
              <p style="font-size:var(--text-xs);letter-spacing:0.1em;
                text-transform:uppercase;color:var(--color-text-muted);">
                Streak
              </p>
              <p class="mono" style="font-size:var(--text-2xl);color:var(--color-text);"
                id="profile-streak">— days</p>
            </div>
          </div>
          <div class="score-bar-wrap">
            <div class="score-bar">
              <div class="score-bar-fill shimmer" id="score-bar-fill"
                style="width:0%;"></div>
            </div>
            <p style="font-size:10px;color:var(--color-text-muted);text-align:right;"
              id="score-next-league">— to next league</p>
          </div>
        </div>

        <!-- Stats grid -->
        <div class="profile-stats">
          <div class="profile-stat card card-sm">
            <span class="stat-value" id="stat-earned">—</span>
            <span class="stat-label">Tips Received</span>
          </div>
          <div class="profile-stat card card-sm">
            <span class="stat-value" id="stat-given">—</span>
            <span class="stat-label">Tips Given</span>
          </div>
          <div class="profile-stat card card-sm">
            <span class="stat-value" id="stat-wins">—</span>
            <span class="stat-label">Challenge Wins</span>
          </div>
          <div class="profile-stat card card-sm" id="stat-wallet-wrap"
            style="cursor:pointer;" onclick="App.openWalletModal()">
            <span class="stat-value" id="stat-wallet" style="color:var(--color-gold);">—</span>
            <span class="stat-label">Wallet Balance</span>
          </div>
        </div>

        <!-- Badges -->
        <div class="card">
          <p class="profile-section-title">Achievement Badges</p>
          <div class="badges-grid" id="badges-grid">
            <!-- Skeleton until loaded -->
            <div class="skeleton" style="height:80px;border-radius:12px;"></div>
            <div class="skeleton" style="height:80px;border-radius:12px;"></div>
            <div class="skeleton" style="height:80px;border-radius:12px;"></div>
            <div class="skeleton" style="height:80px;border-radius:12px;"></div>
          </div>
        </div>

		
			<!-- Arena Recognition -->
			<div class="card">
			  <p class="profile-section-title">Arena Recognition</p>
			  <p style="font-size:var(--text-sm);color:var(--color-text-muted);
			    margin-bottom:var(--space-4);">
			    Your verified contributions and achievements in AURUM Arena.
			  </p>
			  <div id="arena-recognition-list">
			    <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
			      Loading recognition...
			    </p>
			  </div>
			</div>

				
<!-- Arena Competition History -->
<div class="card">
  <p class="profile-section-title">Competition History</p>
  <p style="font-size:var(--text-sm);color:var(--color-text-muted);margin-bottom:var(--space-4);">
    Your completed Arena competitions and official results.
  </p>
  <div id="arena-history-list">
    <p style="font-size:var(--text-sm);color:var(--color-text-muted);">
      Loading competition history...
    </p>
  </div>
</div>

				
                <!-- Future Ecosystem -->
        <div class="card">
          <p class="profile-section-title">Future Ecosystem</p>
          <div class="eco-scroll" id="eco-scroll">
            <div class="eco-chip"><span class="eco-chip-name">AURUM Play</span><span class="badge badge-muted eco-chip-live">Live</span></div>
            <div class="eco-chip"><span class="eco-chip-name">AURUM Social</span><span class="badge badge-muted eco-chip-live">Live</span></div>
			   <div class="eco-chip"><span class="eco-chip-name">AURUM Bridge</span><span class="badge badge-muted eco-chip-live">Live</span></div>
            <div class="eco-chip eco-chip-soon" data-eco="AURUM Live"><span class="eco-chip-name">AURUM Live</span><span class="badge badge-muted">Coming to AURUM</span></div>
            <div class="eco-chip eco-chip-soon" data-eco="AURUM Club"><span class="eco-chip-name">AURUM Club</span><span class="badge badge-muted">Coming to AURUM</span></div>
            <div class="eco-chip eco-chip-soon" data-eco="AURUM Missions"><span class="eco-chip-name">AURUM Missions</span><span class="badge badge-muted">Coming to AURUM</span></div>
            <div class="eco-chip eco-chip-soon" data-eco="AURUM Business"><span class="eco-chip-name">AURUM Business</span><span class="badge badge-muted">Coming to AURUM</span></div>
          </div>
        </div>

        <!-- Wealth Passport -->
        <div class="card">
          <p class="profile-section-title">Wealth Passport</p>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            margin-bottom:var(--space-4);">
            Your shareable achievement card.
          </p>

          <!-- Passport card -->
          <div class="passport-card" id="passport-card">
            <div class="passport-bg-grid"></div>
            <div class="passport-content">
              <div class="passport-top">
                <span class="passport-logo">AURUM</span>
                <span class="passport-tier" id="passport-tier">Explorer</span>
              </div>
              <div class="passport-avatar" id="passport-avatar">—</div>
              <div class="passport-name" id="passport-name">—</div>
              <div class="passport-league" id="passport-league">Bronze League</div>
              <div class="passport-stats">
                <div class="passport-stat">
                  <span class="passport-stat-value" id="pp-score">—</span>
                  <span class="passport-stat-label">Score</span>
                </div>
                <div class="passport-stat-div"></div>
                <div class="passport-stat">
                  <span class="passport-stat-value" id="pp-wins">—</span>
                  <span class="passport-stat-label">Wins</span>
                </div>
                <div class="passport-stat-div"></div>
                <div class="passport-stat">
                  <span class="passport-stat-value" id="pp-streak">—</span>
                  <span class="passport-stat-label">Streak</span>
                </div>
              </div>
              <div class="passport-footer">
                <span style="font-size:9px;letter-spacing:0.1em;
                  color:rgba(201,168,76,0.5);">tryaurum.store</span>
                <span class="passport-streak" id="pp-since">Member since —</span>
              </div>
            </div>
          </div>

          <!-- Share button -->
          <button class="btn btn-outline btn-full"
            style="margin-top:var(--space-4);" id="btn-share-passport">
            Share Wealth Passport
          </button>

          <!-- Desktop share buttons — hidden until share triggered -->
          <div id="passport-share-links" style="display:none;
            margin-top:var(--space-3);display:none;">
            <p style="font-size:var(--text-xs);letter-spacing:0.08em;
              text-transform:uppercase;color:var(--color-text-muted);
              margin-bottom:var(--space-3);">Share on</p>
            <div style="display:flex;gap:var(--space-2);flex-wrap:wrap;">
              <button class="btn btn-ghost btn-sm" id="share-twitter">𝕏 Twitter</button>
              <button class="btn btn-ghost btn-sm" id="share-linkedin">LinkedIn</button>
              <button class="btn btn-ghost btn-sm" id="share-facebook">Facebook</button>
              <button class="btn btn-ghost btn-sm" id="share-copy">Copy Link</button>
            </div>
          </div>
        </div>

        <!-- ==========================================
             AURUM WEALTH PASSPORT CENTRE
        =========================================== -->
        <section class="passport-centre">

          <div class="passport-centre-heading">
            <div>
              <span class="passport-eyebrow">YOUR PROFESSIONAL IDENTITY</span>
              <h2 class="profile-section-title">Wealth Passport Centre</h2>
              <p class="passport-description">
                Your verified credentials, professional achievements
                and reputation in one place.
              </p>
            </div>
            <span class="passport-seal">✦</span>
          </div>

          <div class="passport-tabs" role="tablist">
            <button class="passport-tab active" data-passport-tab="overview">Overview</button>
            <button class="passport-tab" data-passport-tab="credentials">Credentials</button>
            <button class="passport-tab" data-passport-tab="achievements">Achievements</button>
            <button class="passport-tab" data-passport-tab="reputation">Reputation</button>
          </div>

          <div class="passport-panel active" id="passport-panel-overview">
            <div class="passport-summary-grid">
              <div class="passport-summary-card">
                <span class="passport-summary-icon">◇</span>
                <strong id="passport-credential-count">—</strong>
                <span>Credentials</span>
              </div>
              <div class="passport-summary-card">
                <span class="passport-summary-icon">✦</span>
                <strong id="passport-achievement-count">—</strong>
                <span>Achievements</span>
              </div>
              <div class="passport-summary-card">
                <span class="passport-summary-icon">★</span>
                <strong id="passport-rating">—</strong>
                <span>Work rating</span>
              </div>
            </div>

            <div class="passport-overview-section">
              <div class="passport-panel-heading">
                <div>
                  <h3>Professional Credentials</h3>
                  <p>Your qualifications and verified expertise.</p>
                </div>
                <button class="passport-text-button" data-open-passport-tab="credentials">
                  View all →
                </button>
              </div>
              <div id="passport-overview-credentials">
                <div class="passport-loading">Loading credentials...</div>
              </div>
            </div>

            <div class="passport-overview-section">
              <div class="passport-panel-heading">
                <div>
                  <h3>Recent Achievements</h3>
                  <p>Milestones earned through your AURUM journey.</p>
                </div>
                <button class="passport-text-button" data-open-passport-tab="achievements">
                  View all →
                </button>
              </div>
              <div id="passport-overview-achievements">
                <div class="passport-loading">Loading achievements...</div>
              </div>
            </div>
          </div>

          <!-- CREDENTIALS -->
          <div class="passport-panel" id="passport-panel-credentials">

            <div class="passport-panel-heading">
              <div>
                <h3>Credentials Centre</h3>
                <p>Submit qualifications for AURUM verification.</p>
              </div>
              <button class="btn btn-primary btn-sm" id="passport-add-credential">
                + Add credential
              </button>
            </div>

            <form id="passport-credential-form" class="passport-form" hidden>

              <div class="passport-form-title">
                <strong>Submit a professional credential</strong>
                <span>Provide accurate information for review.</span>
              </div>

              <label class="passport-field">
                Credential name
                <input class="input" name="credential_name"
                  maxlength="160" required
                  placeholder="e.g. Bachelor of Education">
              </label>

              <label class="passport-field">
                Credential type
                <select class="input" name="credential_type" required>
                  <option value="">Select type</option>
                  <option value="academic">Academic</option>
                  <option value="professional">Professional</option>
                  <option value="technical">Technical</option>
                  <option value="industry">Industry</option>
                  <option value="licence">Licence</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label class="passport-field">
                Issuing organization
                <input class="input" name="issuing_organization"
                  maxlength="180" required
                  placeholder="Institution or certifying organization">
              </label>

              <label class="passport-field">
                Credential reference (optional)
                <input class="input" name="credential_reference"
                  maxlength="160" placeholder="Certificate or reference number">
              </label>

              <label class="passport-field">
                Description (optional)
                <textarea class="input" name="description"
                  maxlength="3000" rows="3"
                  placeholder="Briefly describe this qualification"></textarea>
              </label>

              <div class="passport-form-row">
                <label class="passport-field">
                  Issue date
                  <input class="input" type="date" name="issued_on">
                </label>
                <label class="passport-field">
                  Expiry date
                  <input class="input" type="date" name="expires_on">
                </label>
              </div>

              <label class="passport-field">
                Credential URL (optional)
                <input class="input" type="url" name="credential_url"
                  placeholder="https://">
              </label>

              <div class="passport-form-actions">
                <button type="button" class="btn btn-ghost btn-sm"
                  id="passport-cancel-credential">Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm">
                  Submit for verification
                </button>
              </div>
            </form>

            <div id="passport-credentials-list">
              <div class="passport-loading">Loading credentials...</div>
            </div>
          </div>

          <!-- ACHIEVEMENTS -->
          <div class="passport-panel" id="passport-panel-achievements">
            <div class="passport-panel-heading">
              <div>
                <h3>Achievements Gallery</h3>
                <p>Your earned milestones and recognition.</p>
              </div>
            </div>
            <div id="passport-achievements-list">
              <div class="passport-loading">Loading achievements...</div>
            </div>
          </div>

          <!-- REPUTATION -->
          <div class="passport-panel" id="passport-panel-reputation">
            <div class="passport-panel-heading">
              <div>
                <h3>Professional Reputation</h3>
                <p>Reputation earned through completed Work engagements.</p>
              </div>
            </div>

            <div class="passport-rating-card">
              <div>
                <span class="passport-rating-label">AVERAGE WORK RATING</span>
                <strong id="passport-rating-large">—</strong>
                <div id="passport-rating-stars" class="passport-stars">☆☆☆☆☆</div>
              </div>
              <div class="passport-review-count">
                <strong id="passport-review-count">—</strong>
                <span>Verified reviews</span>
              </div>
            </div>

            <div id="passport-reputation-reviews">
              <div class="passport-loading">Loading reputation...</div>
            </div>
          </div>

          <div class="passport-centre-footer">
            <span>✦ AURUM PROFESSIONAL IDENTITY</span>
            <span>Your work. Your proof. Your reputation.</span>
          </div>

        </section>
		
                <!-- Refer & Earn -->
        <div class="card">
          <p class="profile-section-title">Refer & Earn</p>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            margin-bottom:var(--space-4);">
            Share your link. Earn 50 Aurum Score for every friend who joins.
          </p>
          <div style="display:flex;gap:var(--space-2);align-items:center;
            background:var(--color-surface-2,rgba(255,255,255,0.04));
            border-radius:12px;padding:var(--space-3);">
            <span class="mono" id="referral-link-display"
              style="flex:1;font-size:var(--text-sm);color:var(--color-gold);
              overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">â€”</span>
            <button class="btn btn-ghost btn-sm" id="btn-copy-referral">Copy</button>
          </div>
        </div>
        <!-- Upgrade CTA (Explorer only) -->
        <div class="upgrade-card card card-gold" id="upgrade-cta" style="display:none;">
          <p class="profile-section-title gold">Upgrade to Contender</p>
          <p style="font-size:var(--text-sm);color:var(--color-text-muted);
            margin-bottom:var(--space-4);">
            Join Drop Circles, get verified, and unlock boosted placement.
          </p>
          <button class="btn btn-primary btn-full" id="btn-upgrade-contender">
            Upgrade — $9/mo
          </button>
        </div>

      </div>
    `;

    this.applyStyles();
    this.bindEvents();
  },

  async loadProfile() {
    /* Cache-first: populate immediately if cache exists */
    const cached = AURUM.ProfileCache.get();
    if (cached) {
      this.user = { ...this.user, ...cached };
      this.populateProfile();
    }
    await this._refreshProfile();
  },

  async _refreshProfile() {
    try {
      const data = await AURUM.AuthAPI.me();
      this.user  = { ...this.user, ...data.user };
		      try {
        const profileData = await AURUM.ProfileAPI.getMyProfile();

        this.user.profile_photo_url =
          profileData.profile?.profile_photo_url || null;

      } catch (profileError) {
        this.user.profile_photo_url = null;
			  }
      try {
        const badgeData = await AURUM.BadgeAPI.getMine();
        this.user.badges = badgeData.badges || [];
      } catch (err) {
        /* Keep cached badges if the separate badge request is unavailable. */
      }
	 try {
        const recognitionData =
          await AURUM.ArenaAPI.getMyRecognition();

        this.user.arena_recognition =
          recognitionData.records || [];
      } catch (err) {
        this.user.arena_recognition =
          this.user.arena_recognition || [];
      }
		      try {
        const historyData = await AURUM.ArenaAPI.getMyHistory();

        this.user.arena_history = historyData.history || [];
      } catch (err) {
        this.user.arena_history = this.user.arena_history || [];
      }
      AURUM.ProfileCache.set(this.user);
            this.populateProfile();

      // Stage 8.2 — Wealth Passport Centre
      this.loadProfessionalPassport();

      /* Sync wallet balance to stat card */
      this.loadWalletStat();
        } catch (err) {
      if (this.user) {
        this.populateProfile();
        this.loadProfessionalPassport();
      }
	}
  },

  async loadWalletStat() {
    try {
      const data = await AURUM.WalletAPI.getBalance();
      const el   = document.getElementById('stat-wallet');
      if (el) el.textContent = AURUM.formatAurum(data.balance || 0);
      /* Keep App-level balance in sync */
      if (window.App) {
        window.App.walletBalance = data.balance || 0;
        window.App.updateWalletInBar?.();
      }
    } catch (err) { /* wallet unavailable */ }
  },

  populateProfile() {
    const u        = this.user || {};
    const username = u.username  || u.firstName || 'Member';
    const league   = u.league    || 'Bronze';
    const score    = u.aurum_score || 0;
    const streak   = u.streak_current ?? 0;
    const tier     = u.tier      || 'explorer';
    const memberSince = u.created_at
      ? new Date(u.created_at).getFullYear()
      : new Date().getFullYear();

    /* Header */
    const avatar = document.getElementById('profile-avatar');
   if (avatar) {
  avatar.innerHTML = AURUM.avatarInnerHTML(
    u.profile_photo_url,
    username.charAt(0).toUpperCase()
  );
   }
    const usernameEl = document.getElementById('profile-username');
    if (usernameEl) usernameEl.textContent = username;

    const leagueEl = document.getElementById('profile-league');
    if (leagueEl) {
      leagueEl.textContent = league;
      leagueEl.className   = `badge ${AURUM.getLeagueBadge(league)}`;
    }

    /* Verified badge */
    const verifiedBadge = document.getElementById('profile-verified-badge');
    if (verifiedBadge) {
      verifiedBadge.style.display = u.is_verified ? 'flex' : 'none';
    }

    /* Score */
        const scoreEl = document.getElementById('profile-score');
    if (scoreEl) scoreEl.textContent = AURUM.formatNumber(score);
    /* Referral link */
    const referralEl = document.getElementById('referral-link-display');
    if (referralEl && u.referral_code) {
      referralEl.textContent = `tryaurum.store/?ref=${u.referral_code}`;
    }
    const streakEl = document.getElementById('profile-streak');
    if (streakEl) streakEl.textContent = `${streak} days`;

    /* Score progress bar */
    const leagueThresholds = {
      bronze: 1000, silver: 5000, gold: 15000, sovereign: 50000,
    };
    const threshold = leagueThresholds[league.toLowerCase()] || 1000;
    const percent   = Math.min((score / threshold) * 100, 100);
    const fill      = document.getElementById('score-bar-fill');
    if (fill) fill.style.width = `${percent}%`;

    const nextLeagueEl = document.getElementById('score-next-league');
    if (nextLeagueEl) {
      const remaining = Math.max(threshold - score, 0);
      nextLeagueEl.textContent = remaining > 0
        ? `${AURUM.formatNumber(remaining)} points to next league`
        : 'League maxed — you\'re at the top';
    }

    /* Stats */
    const earnedEl = document.getElementById('stat-earned');
    const givenEl  = document.getElementById('stat-given');
    const winsEl   = document.getElementById('stat-wins');
    if (earnedEl) earnedEl.textContent = AURUM.formatAmount((u.total_tips_received_cents || 0) / 100);
    if (givenEl)  givenEl.textContent  = AURUM.formatAmount((u.total_tips_sent_cents || 0) / 100);
    if (winsEl)   winsEl.textContent   = u.total_challenges_won ?? 0;

    /* Badges */
    this.renderBadges(u.badges);
	this.renderArenaRecognition(u.arena_recognition || []);
	this.renderArenaHistory(u.arena_history || []);

    /* Passport */
    const pAvatar  = document.getElementById('passport-avatar');
    const pName    = document.getElementById('passport-name');
    const pLeague  = document.getElementById('passport-league');
    const pTier    = document.getElementById('passport-tier');
    const ppScore  = document.getElementById('pp-score');
    const ppWins   = document.getElementById('pp-wins');
    const ppStreak = document.getElementById('pp-streak');
    const ppSince  = document.getElementById('pp-since');

    if (pAvatar) {
  pAvatar.innerHTML = AURUM.avatarInnerHTML(
    u.profile_photo_url,
    username.charAt(0).toUpperCase()
  );
	}
    if (pName)    pName.textContent    = username;
    if (pLeague)  pLeague.textContent  = u.hide_league ? 'League hidden' : `${league} League`;
    if (pTier)    pTier.textContent    = tier.charAt(0).toUpperCase() + tier.slice(1);
    if (ppScore)  ppScore.textContent  = u.hide_aurum_score ? 'Hidden' : AURUM.formatNumber(score);
    if (ppWins)   ppWins.textContent   = u.total_challenges_won ?? 0;
    if (ppStreak) ppStreak.textContent = `${streak}d`;
    if (ppSince)  ppSince.textContent  = `Member since ${memberSince}`;

    /* Upgrade CTA */
    const cta = document.getElementById('upgrade-cta');
    if (cta) cta.style.display = (tier === 'explorer' || !tier) ? 'block' : 'none';
  },

	  // ================================================
  // STAGE 8.2 — WEALTH PASSPORT CENTRE
  // ================================================

  passportEscape(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[char]);
  },

  async loadProfessionalPassport() {
    try {
      const [credentialData, achievementData, reputationData] =
        await Promise.all([
          AURUM.ProfileAPI.getMyCredentials(),
          AURUM.ProfileAPI.getMyAchievements(),
          AURUM.ProfileAPI.getPassportReputation(this.user?.username),
        ]);

      this.passportData = {
        credentials: credentialData.credentials || [],
        achievements: achievementData.achievements || [],
        reputation: reputationData.reputation || {},
      };

      this.renderProfessionalPassport();
    } catch (error) {
      console.error('[Wealth Passport]', error);
      const ids = [
        'passport-overview-credentials',
        'passport-overview-achievements',
        'passport-credentials-list',
        'passport-achievements-list',
        'passport-reputation-reviews',
      ];

      ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = 'Unable to load this section. Please refresh.';
      });
    }
  },

  renderProfessionalPassport() {
    const data = this.passportData || {};
    const credentials = data.credentials || [];
    const achievements = data.achievements || [];
    const reputation = data.reputation || {};

    const activeAchievements = achievements.filter(
      item => !item.revoked_at
    );

    const verifiedCredentials = credentials.filter(
      item => item.status === 'verified' && !item.revoked_at
    );

    const rating = Number(reputation.average_rating || 0);
    const reviewCount = Number(reputation.review_count || 0);

    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };

    setText('passport-credential-count', verifiedCredentials.length);
    setText('passport-achievement-count', activeAchievements.length);
    setText('passport-rating', reviewCount ? rating.toFixed(1) : '—');
    setText('passport-rating-large', reviewCount ? rating.toFixed(1) : '—');
    setText('passport-review-count', reviewCount);

    const stars = '★'.repeat(Math.round(rating)) +
      '☆'.repeat(5 - Math.round(rating));

    setText('passport-rating-stars', stars);

    this.renderPassportCredentials(credentials);
    this.renderPassportAchievements(achievements);
    this.renderPassportReputation(reputation);
  },

  passportStatus(status) {
    const labels = {
      pending: 'Under review',
      verified: 'Verified',
      rejected: 'Not approved',
      revoked: 'Revoked',
    };

    return labels[status] || 'Unknown';
  },

  renderPassportCredentials(credentials) {
    const escape = value => this.passportEscape(value);

    const render = (items, emptyMessage) => {
      if (!items.length) {
        return `<div class="passport-empty">
          <span class="passport-empty-icon">◇</span>
          <strong>No credentials yet</strong>
          <p>${emptyMessage}</p>
        </div>`;
      }

      return items.map(item => {
        const status = item.revoked_at ? 'revoked' : item.status;
        const canPublish =
          status === 'verified' &&
          (!item.expires_on || item.expires_on >=
            new Date().toISOString().slice(0, 10));

        return `
          <article class="passport-record">
            <div class="passport-record-icon">◇</div>
            <div class="passport-record-content">
              <strong>${escape(item.credential_name)}</strong>
              <span>${escape(item.issuing_organization)}</span>
              <small>${escape(item.credential_type)}</small>
              <span class="passport-status passport-status-${escape(status)}">
                ${escape(this.passportStatus(status))}
              </span>

              ${item.review_note ? `
                <p class="passport-review-note">
                  Review note: ${escape(item.review_note)}
                </p>` : ''}

              ${item.revocation_reason ? `
                <p class="passport-review-note">
                  Revocation reason: ${escape(item.revocation_reason)}
                </p>` : ''}

              ${item.evidence?.length ? `
                <div class="passport-evidence">
                  ${item.evidence.map(evidence => `
                    <a href="${escape(evidence.evidence_url)}"
                       target="_blank" rel="noopener noreferrer">
                      View ${escape(evidence.evidence_type)}
                    </a>
                  `).join('')}
                </div>` : ''}

              ${status === 'pending' ? `
                <button class="passport-text-button"
                  data-add-evidence="${escape(item.id)}">
                  + Add evidence
                </button>` : ''}

              ${canPublish ? `
                <label class="passport-visibility">
                  <input type="checkbox"
                    data-credential-visibility="${escape(item.id)}"
                    ${item.visibility === 'public' ? 'checked' : ''}>
                  Show on public Passport
                </label>` : ''}

              ${item.expires_on ? `
                <small>Expires: ${escape(item.expires_on)}</small>` : ''}
            </div>
          </article>
        `;
      }).join('');
    };

    const verified = credentials.filter(item =>
      item.status === 'verified' && !item.revoked_at
    );

    const overview = document.getElementById(
      'passport-overview-credentials'
    );

    const list = document.getElementById(
      'passport-credentials-list'
    );

    if (overview) {
      overview.innerHTML = render(
        verified.slice(0, 3),
        'Verified qualifications will appear here.'
      );
    }

    if (list) {
      list.innerHTML = render(
        credentials,
        'Submit your first professional qualification to begin building your Passport.'
      );
    }
  },

  renderPassportAchievements(achievements) {
    const escape = value => this.passportEscape(value);

    const render = items => {
      if (!items.length) {
        return `<div class="passport-empty">
          <span class="passport-empty-icon">✦</span>
          <strong>Your journey is just beginning</strong>
          <p>Earn achievements through completed Work and verified professional contributions.</p>
        </div>`;
      }

      return items.map(item => {
        const revoked = Boolean(item.revoked_at);

        return `
          <article class="passport-achievement ${revoked ? 'is-revoked' : ''}">
            <div class="passport-achievement-icon">
              ${revoked ? '◇' : '✦'}
            </div>
            <div>
              <strong>${escape(item.title)}</strong>
              <p>${escape(item.description || '')}</p>
              <small>
                ${revoked ? 'Revoked recognition' : 'Official achievement'}
                · ${item.awarded_at
                  ? escape(new Date(item.awarded_at).toLocaleDateString())
                  : ''}
              </small>
              ${revoked && item.revocation_reason ? `
                <p class="passport-review-note">
                  ${escape(item.revocation_reason)}
                </p>` : ''}
            </div>
          </article>
        `;
      }).join('');
    };

    const overview = document.getElementById(
      'passport-overview-achievements'
    );

    const list = document.getElementById(
      'passport-achievements-list'
    );

    const active = achievements.filter(item => !item.revoked_at);

    if (overview) {
      overview.innerHTML = render(active.slice(0, 3));
    }

    if (list) {
      list.innerHTML = render(achievements);
    }
  },

  renderPassportReputation(reputation) {
    const container = document.getElementById(
      'passport-reputation-reviews'
    );

    if (!container) return;

    const reviews = reputation.reviews || [];

    if (!reviews.length) {
      container.innerHTML = `
        <div class="passport-empty">
          <span class="passport-empty-icon">★</span>
          <strong>No public reviews yet</strong>
          <p>Verified Work reviews will appear here as you complete engagements.</p>
        </div>`;
      return;
    }

    container.innerHTML = reviews.map(review => `
      <article class="passport-review">
        <div class="passport-review-stars">
          ${'★'.repeat(Number(review.rating || 0))}
          ${'☆'.repeat(5 - Number(review.rating || 0))}
        </div>
        <p>${this.passportEscape(review.review_text || 'Verified Work review')}</p>
        <small>
          ${review.created_at
            ? this.passportEscape(
                new Date(review.created_at).toLocaleDateString()
              )
            : 'Verified review'}
        </small>
      </article>
    `).join('');
  },

  async submitPassportCredential(form) {
    const button = form.querySelector('[type="submit"]');
    const original = button.textContent;
    const values = Object.fromEntries(new FormData(form).entries());

    button.disabled = true;
    button.textContent = 'Submitting...';

    try {
      await AURUM.ProfileAPI.submitCredential(values);

      form.reset();
      form.hidden = true;

      AURUM.showToast(
        'Credential submitted for verification.',
        'success'
      );

      await this.loadProfessionalPassport();
    } catch (error) {
      AURUM.showToast(
        error.message || 'Unable to submit credential.',
        'error'
      );
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  },

  async addPassportEvidence(credentialId) {
    const url = window.prompt(
      'Enter a public HTTPS link to your certificate or supporting evidence:'
    );

    if (!url) return;

    const evidenceType = window.prompt(
      'Evidence type: certificate, issuer_verification, portfolio, document or other',
      'certificate'
    );

    if (!evidenceType) return;

    const description = window.prompt(
      'Brief description (optional):',
      ''
    );

    try {
      await AURUM.ProfileAPI.addCredentialEvidence(
        credentialId,
        {
          evidence_type: evidenceType.trim(),
          evidence_url: url.trim(),
          description: description || null,
        }
      );

      AURUM.showToast('Evidence added successfully.', 'success');
      await this.loadProfessionalPassport();
    } catch (error) {
      AURUM.showToast(
        error.message || 'Unable to add evidence.',
        'error'
      );
    }
  },

  async updatePassportVisibility(credentialId, visibility) {
    try {
      await AURUM.ProfileAPI.updateCredentialVisibility(
        credentialId,
        visibility
      );

      const credential = this.passportData.credentials.find(
        item => item.id === credentialId
      );

      if (credential) credential.visibility = visibility;

      AURUM.showToast(
        visibility === 'public'
          ? 'Credential is now public.'
          : 'Credential is now private.',
        'success'
      );

      await this.loadProfessionalPassport();
    } catch (error) {
      AURUM.showToast(
        error.message || 'Unable to update visibility.',
        'error'
      );

      await this.loadProfessionalPassport();
    }
  },

  switchPassportTab(tab) {
    document.querySelectorAll('[data-passport-tab]').forEach(button => {
      const active = button.dataset.passportTab === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });

    document.querySelectorAll('.passport-panel').forEach(panel => {
      panel.classList.toggle(
        'active',
        panel.id === `passport-panel-${tab}`
      );
    });
  },

  renderBadges(earnedBadges) {
    const grid = document.getElementById('badges-grid');
    if (!grid) return;
    if (!Array.isArray(earnedBadges)) {
      grid.textContent = 'Badges unavailable.';
      return;
    }

    const allBadges = [
      { key: 'founding_member',      icon: '✦', name: 'Founding Member'       },
      { key: 'verified_builder',     icon: '🥉', name: 'Verified Builder'     },
      { key: 'verified_founder',     icon: '🥈', name: 'Verified Founder'     },
      { key: 'verified_millionaire', icon: '🥇', name: 'Verified Millionaire' },
      { key: 'sovereign',            icon: '💎', name: 'Sovereign'            },
    ];

    const earnedKeys = new Set(earnedBadges.map(b => b?.type || b?.badge_type || b?.key || b));
    earnedBadges.forEach(b => {
      const key = b?.type || b?.badge_type || b?.key || (typeof b === 'string' ? b : null);
      if (key && !allBadges.some(badge => badge.key === key)) {
        allBadges.push({ key, icon: '✦', name: b?.label || key.replace(/_/g, ' ') });
      }
    });
    grid.innerHTML = allBadges.map(badge => {
      const earned = earnedKeys.has(badge.key);
      return `
        <div class="badge-item ${earned ? 'badge-item-earned' : 'badge-item-locked'}">
          <span class="badge-item-icon">${badge.icon}</span>
          <span class="badge-item-name">${badge.name}</span>
          ${earned
            ? '<span style="font-size:9px;color:var(--color-gold);">Earned</span>'
            : ''}
        </div>
      `;
    }).join('');
  },

	
  renderArenaRecognition(records) {
    const container = document.getElementById(
      'arena-recognition-list'
    );

    if (!container) return;

    if (!Array.isArray(records) || records.length === 0) {
      container.textContent =
        'Your Arena achievements will appear here as you participate.';
      return;
    }

        const icons = {
      winner: '🏆',
      second_place: '🥈',
      third_place: '🥉',
      participant: '✦',
      organizer: '◆',
      judge: '⚖',
    };

    container.replaceChildren();

    records.slice(0, 12).forEach(record => {
      const item = document.createElement('div');

      item.style.cssText = [
        'display:flex',
        'align-items:flex-start',
        'gap:12px',
        'padding:12px 0',
        'border-bottom:1px solid var(--color-border)',
      ].join(';');

      const icon = document.createElement('div');
      icon.textContent =
        icons[record.recognition_type] || '✦';
      icon.style.cssText =
        'font-size:22px;min-width:30px;text-align:center;';

      const content = document.createElement('div');
      content.style.cssText =
        'display:flex;flex-direction:column;gap:4px;';

      const title = document.createElement('strong');
      title.textContent = record.title || 'Arena Recognition';

      const description = document.createElement('span');
      description.textContent =
        record.description || record.challenge_title || '';
      description.style.cssText =
        'font-size:var(--text-xs);color:var(--color-text-muted);';

      const date = document.createElement('span');
      date.textContent = record.awarded_at
        ? new Date(record.awarded_at).toLocaleDateString()
        : '';
      date.style.cssText =
        'font-size:10px;color:var(--color-text-muted);';

      content.append(title, description, date);
      item.append(icon, content);
      container.appendChild(item);
    });
  },

	
  renderArenaHistory(records) {
    const container = document.getElementById('arena-history-list');

    if (!container) return;

    if (!Array.isArray(records) || records.length === 0) {
      container.textContent =
        'Your completed competitions will appear here.';
      return;
    }

    container.replaceChildren();

    records.forEach(record => {
      const item = document.createElement('div');

      item.style.cssText = [
        'display:flex',
        'flex-direction:column',
        'gap:6px',
        'padding:14px 0',
        'border-bottom:1px solid var(--color-border)',
      ].join(';');

      const heading = document.createElement('strong');
      heading.textContent = record.challenge_title || 'Arena Challenge';

      const details = document.createElement('span');

      const relationship = {
        creator: 'Organizer',
        participant: 'Participant',
        creator_and_participant: 'Organizer and participant',
      };

      details.textContent =
        relationship[record.relationship] || 'Arena member';

      details.style.cssText =
        'font-size:var(--text-xs);color:var(--color-text-muted);';

      const result = document.createElement('span');

      if (record.best_place === 1) {
        result.textContent = '🏆 Official 1st Place';
      } else if (record.best_place === 2) {
        result.textContent = '🥈 Official 2nd Place';
      } else if (record.best_place === 3) {
        result.textContent = '🥉 Official 3rd Place';
      } else if (record.relationship === 'creator') {
        result.textContent = 'Challenge Organizer';
      } else {
        result.textContent = 'Completed participation';
      }

      result.style.cssText =
        'font-size:var(--text-sm);color:var(--color-gold);';

      const skills = document.createElement('span');

      if (record.recorded_skills) {
        skills.textContent = `Verified competition skills: ${
          record.recorded_skills
            .split(',')
            .map(skill => skill.replace(/_/g, ' '))
            .join(', ')
        }`;

        skills.style.cssText =
          'font-size:var(--text-xs);color:var(--color-text-muted);';
      }

      const date = document.createElement('span');

      const dateValue = record.ends_at || record.created_at;

      date.textContent = dateValue
        ? new Date(dateValue).toLocaleDateString()
        : '';

      date.style.cssText =
        'font-size:10px;color:var(--color-text-muted);';

      item.append(heading, details, result);

      if (record.recorded_skills) item.appendChild(skills);

      item.appendChild(date);
      container.appendChild(item);
    });
  },
	
  bindEvents() {
	      // Stage 8.2 — Wealth Passport Centre

    document.querySelectorAll('[data-passport-tab]').forEach(button => {
      button.addEventListener('click', () => {
        this.switchPassportTab(button.dataset.passportTab);
      });
    });

    document.querySelectorAll('[data-open-passport-tab]').forEach(button => {
      button.addEventListener('click', () => {
        this.switchPassportTab(button.dataset.openPassportTab);
      });
    });

    document.getElementById('passport-add-credential')
      ?.addEventListener('click', () => {
        const form = document.getElementById('passport-credential-form');
        if (form) {
          form.hidden = !form.hidden;
          if (!form.hidden) {
            form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      });

    document.getElementById('passport-cancel-credential')
      ?.addEventListener('click', () => {
        const form = document.getElementById('passport-credential-form');
        if (form) {
          form.reset();
          form.hidden = true;
        }
      });

    document.getElementById('passport-credential-form')
      ?.addEventListener('submit', event => {
        event.preventDefault();
        this.submitPassportCredential(event.currentTarget);
      });

    document.getElementById('passport-credentials-list')
      ?.addEventListener('click', event => {
        const button = event.target.closest('[data-add-evidence]');
        if (button) {
          this.addPassportEvidence(button.dataset.addEvidence);
        }
      });

    document.getElementById('passport-credentials-list')
      ?.addEventListener('change', event => {
        const input = event.target.closest('[data-credential-visibility]');
        if (input) {
          this.updatePassportVisibility(
            input.dataset.credentialVisibility,
            input.checked ? 'public' : 'private'
          );
        }
      });
    /* Sign out */
    document.getElementById('btn-sign-out')
      ?.addEventListener('click', async () => {
        try {
          if (window.Clerk) await window.Clerk.signOut();
        } catch (e) { /* ignore */ }
        AURUM.Auth.clearToken();
        AURUM.ProfileCache.clear();
        location.reload();
      });

    /* Upgrade button */
    document.getElementById('btn-upgrade-contender')
      ?.addEventListener('click', async () => {
        const btn = document.getElementById('btn-upgrade-contender');
        btn.textContent = 'Processing...';
        btn.disabled    = true;
        try {
          const data = await AURUM.SubAPI.upgrade({ tier: 'contender' });
          if (data.authorization_url) window.location.href = data.authorization_url;
          else {
            AURUM.showToast('Upgrade failed to start. Please try again.', 'error');
            btn.textContent = 'Upgrade — $9/mo';
            btn.disabled    = false;
          }
        } catch (err) {
          AURUM.showToast(err.message || 'Upgrade failed.', 'error');
          btn.textContent = 'Upgrade — $9/mo';
          btn.disabled    = false;
        }
      });

    /* Share passport */
    document.getElementById('btn-share-passport')
      ?.addEventListener('click', () => this.sharePassport());

    /* Desktop share buttons */
    document.getElementById('share-twitter')
      ?.addEventListener('click', () => this.shareViaTwitter());
    document.getElementById('share-linkedin')
      ?.addEventListener('click', () => this.shareViaLinkedIn());
    document.getElementById('share-facebook')
      ?.addEventListener('click', () => this.shareViaFacebook());
        document.getElementById('share-copy')
      ?.addEventListener('click', () => this.copyPassportLink());
        document.getElementById('btn-copy-referral')
      ?.addEventListener('click', () => this.copyReferralLink());

    /* Future ecosystem teasers */
    document.querySelectorAll('.eco-chip-soon').forEach(chip => {
      chip.addEventListener('click', () => {
        AURUM.showToast(`${chip.dataset.eco} is coming to AURUM.`, 'default');
      });
    });
  },

  /* --------------------------------------------------
     SHARE LOGIC
  -------------------------------------------------- */
  getPassportURL() {
    const username = this.user?.username || 'member';
    return `https://tryaurum.store/passport/${username}`;
  },

  getShareText() {
    const username = this.user?.username || 'member';
    const league   = this.user?.hide_league ? 'Hidden' : (this.user?.league || 'Bronze');
    const score    = this.user?.hide_aurum_score
      ? 'Hidden'
      : AURUM.formatNumber(this.user?.aurum_score || 0);
    const url      = this.getPassportURL();
    return `My AURUM Wealth Passport ðŸ† League: ${league} | Score: ${score} ${url} #AURUM`;
  },
    async copyReferralLink() {
    const code = this.user?.referral_code;
    if (!code) {
      AURUM.showToast('Referral link not ready yet. Try again shortly.', 'error');
      return;
    }
    const link = `https://tryaurum.store/?ref=${code}`;
    const message = `Join me on AURUM — the competitive achievement network where verified wins earn real money and status. Sign up with my link and we both earn: ${link}`;
    try {
      await navigator.clipboard.writeText(message);
      AURUM.showToast('Referral message copied!', 'success');
    } catch (err) {
      AURUM.showToast('Could not copy link. Long-press to copy manually.', 'error');
    }
  },
  async sharePassport() {
    const url  = this.getPassportURL();
    const text = this.getShareText();

    /* Web Share API — works on mobile */
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'My AURUM Wealth Passport',
          text,
          url,
        });
        return;
      } catch (err) {
        /* User cancelled or API failed — fall through to desktop buttons */
        if (err.name === 'AbortError') return;
      }
    }

    /* Desktop fallback — show share buttons */
    const linksEl = document.getElementById('passport-share-links');
    if (linksEl) {
      linksEl.style.display = linksEl.style.display === 'none' ? 'block' : 'none';
    }
  },

  shareViaTwitter() {
    const tweet = encodeURIComponent(this.getShareText());
    window.open(
      `https://twitter.com/intent/tweet?text=${tweet}`,
      '_blank',
      'noopener,noreferrer'
    );
  },

  shareViaLinkedIn() {
    const url = encodeURIComponent(this.getPassportURL());
    window.open(
      `https://www.linkedin.com/sharing/share-offsite/?url=${url}`,
      '_blank',
      'noopener,noreferrer'
    );
  },

  shareViaFacebook() {
    const url = encodeURIComponent(this.getPassportURL());
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${url}`,
      '_blank',
      'noopener,noreferrer'
    );
  },

  async copyPassportLink() {
    const url = this.getPassportURL();
    try {
      await navigator.clipboard.writeText(url);
      AURUM.showToast('Link copied!', 'gold');
    } catch (err) {
      /* Clipboard API not available */
      AURUM.showToast(url, 'default', 5000);
    }
  },

  applyStyles() {
    if (document.getElementById('profile-styles')) return;
    const style = document.createElement('style');
    style.id = 'profile-styles';
    style.textContent = `
      .profile-wrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        padding: var(--space-4);
      }

      .profile-header {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding-top: var(--space-2);
      }

      .profile-avatar-wrap {
        position: relative;
        flex-shrink: 0;
      }

      .profile-verified {
        position: absolute;
        bottom: -2px;
        right: -2px;
        background: var(--color-gold);
        color: #0A0A0A;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 9px;
      }

      .profile-identity {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .profile-username {
        font-family: var(--font-display);
        font-size: var(--text-2xl);
        font-weight: var(--weight-light);
        color: var(--color-text);
      }

      .score-card {
        background: linear-gradient(135deg,
          var(--color-surface), rgba(201,168,76,0.06));
      }

      .score-card-top {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: var(--space-4);
      }

      .score-bar-wrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .score-bar {
        height: 3px;
        background: var(--color-border);
        border-radius: var(--radius-full);
        overflow: hidden;
      }

      .score-bar-fill {
        height: 100%;
        background: var(--color-gold);
        border-radius: var(--radius-full);
        transition: width 1s ease;
      }

      .profile-stats {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-3);
      }

      .profile-stat {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        align-items: center;
        text-align: center;
        transition: border-color var(--transition-base);
      }

      .profile-section-title {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        font-weight: var(--weight-light);
        color: var(--color-text);
        margin-bottom: var(--space-4);
      }

      .badges-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-3);
      }

      .badge-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
        padding: var(--space-4);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-lg);
        text-align: center;
        transition: all var(--transition-base);
      }

      .badge-item-locked {
        opacity: 0.35;
        filter: grayscale(1);
      }

      .badge-item-earned {
        border-color: var(--color-border-gold);
        box-shadow: var(--shadow-gold);
        opacity: 1;
        filter: none;
      }

      .badge-item-icon { font-size: 1.8rem; }

      .badge-item-name {
        font-size: var(--text-xs);
        letter-spacing: 0.06em;
        color: var(--color-text-muted);
      }

	        /* ==========================================
         STAGE 8.2 — WEALTH PASSPORT CENTRE
      =========================================== */

      .passport-centre {
        padding: 22px;
        border: 1px solid rgba(201,168,76,0.28);
        border-radius: 20px;
        background:
          radial-gradient(ellipse at top right,
            rgba(201,168,76,0.09), transparent 42%),
          linear-gradient(145deg,
            rgba(24,22,17,0.98), rgba(12,12,12,0.98));
        box-shadow: 0 18px 55px rgba(0,0,0,0.24);
        overflow: hidden;
      }

      .passport-centre-heading {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 15px;
      }

      .passport-eyebrow {
        display: block;
        margin-bottom: 8px;
        font-size: 9px;
        letter-spacing: 0.2em;
        color: var(--color-gold);
      }

      .passport-description {
        max-width: 480px;
        color: var(--color-text-muted);
        font-size: 12px;
        line-height: 1.7;
        margin-top: -8px;
      }

      .passport-seal {
        width: 42px;
        height: 42px;
        flex-shrink: 0;
        display: grid;
        place-items: center;
        border: 1px solid rgba(201,168,76,0.5);
        border-radius: 50%;
        color: var(--color-gold);
        font-size: 21px;
        box-shadow: 0 0 25px rgba(201,168,76,0.12);
      }

      .passport-tabs {
        display: flex;
        gap: 5px;
        overflow-x: auto;
        margin: 22px -4px 20px;
        padding: 0 4px 8px;
        border-bottom: 1px solid var(--color-border);
        scrollbar-width: none;
      }

      .passport-tabs::-webkit-scrollbar { display: none; }

      .passport-tab {
        flex: 0 0 auto;
        border: 0;
        border-radius: 8px;
        background: transparent;
        color: var(--color-text-muted);
        padding: 10px 13px;
        font-size: 11px;
        cursor: pointer;
        transition: all .2s ease;
      }

      .passport-tab.active {
        color: var(--color-gold);
        background: rgba(201,168,76,0.1);
        box-shadow: inset 0 -2px var(--color-gold);
      }

      .passport-panel { display: none; }
      .passport-panel.active {
        display: block;
        animation: passportFade .22s ease;
      }

      @keyframes passportFade {
        from { opacity: 0; transform: translateY(5px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .passport-summary-grid {
        display: grid;
        grid-template-columns: repeat(3,minmax(0,1fr));
        gap: 10px;
        margin-bottom: 25px;
      }

      .passport-summary-card {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 15px 10px;
        border: 1px solid rgba(201,168,76,0.15);
        border-radius: 13px;
        background: rgba(255,255,255,0.025);
      }

      .passport-summary-icon {
        color: var(--color-gold);
        font-size: 18px;
      }

      .passport-summary-card strong {
        color: var(--color-text);
        font-family: var(--font-mono);
        font-size: 22px;
      }

      .passport-summary-card > span:last-child {
        color: var(--color-text-muted);
        font-size: 10px;
      }

      .passport-overview-section { margin-top: 24px; }

      .passport-panel-heading {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        margin-bottom: 15px;
      }

      .passport-panel-heading h3 {
        color: var(--color-text);
        font-size: 14px;
        font-weight: 600;
      }

      .passport-panel-heading p {
        margin-top: 4px;
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.5;
      }

      .passport-text-button {
        flex-shrink: 0;
        border: 0;
        padding: 5px;
        color: var(--color-gold);
        background: transparent;
        font-size: 11px;
        cursor: pointer;
      }

      .passport-record,
      .passport-achievement {
        display: flex;
        align-items: flex-start;
        gap: 13px;
        padding: 15px 0;
        border-bottom: 1px solid var(--color-border);
      }

      .passport-record-icon,
      .passport-achievement-icon {
        width: 38px;
        height: 38px;
        flex: 0 0 38px;
        display: grid;
        place-items: center;
        border-radius: 11px;
        color: var(--color-gold);
        background: rgba(201,168,76,0.1);
        font-size: 19px;
      }

      .passport-record-content {
        min-width: 0;
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
      }

      .passport-record-content > strong,
      .passport-achievement strong {
        color: var(--color-text);
        font-size: 13px;
      }

      .passport-record-content > span,
      .passport-achievement p {
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.6;
      }

      .passport-record-content small,
      .passport-achievement small {
        color: var(--color-text-muted);
        font-size: 10px;
        text-transform: capitalize;
      }

      .passport-status {
        display: inline-flex;
        padding: 5px 9px;
        border-radius: 20px;
        font-size: 9px !important;
        font-weight: 600;
        letter-spacing: .04em;
      }

      .passport-status-verified {
        color: #75d5a0 !important;
        background: rgba(63,174,106,.12);
      }

      .passport-status-pending {
        color: #e5c77a !important;
        background: rgba(201,168,76,.12);
      }

      .passport-status-rejected,
      .passport-status-revoked {
        color: #ef9292 !important;
        background: rgba(220,80,80,.12);
      }

      .passport-review-note {
        color: #e5b4a0 !important;
        font-size: 11px;
        line-height: 1.6;
        overflow-wrap: anywhere;
      }

      .passport-evidence {
        display: flex;
        flex-wrap: wrap;
        gap: 9px;
      }

      .passport-evidence a {
        color: var(--color-gold);
        font-size: 10px;
        text-decoration: underline;
      }

      .passport-visibility {
        display: flex;
        align-items: center;
        gap: 7px;
        color: var(--color-text-muted);
        font-size: 10px;
        cursor: pointer;
      }

      .passport-visibility input {
        accent-color: var(--color-gold);
      }

      .passport-form {
        margin: 18px 0;
        padding: 17px;
        border: 1px solid rgba(201,168,76,0.22);
        border-radius: 13px;
        background: rgba(201,168,76,0.035);
      }

      .passport-form[hidden] { display: none; }

      .passport-form-title {
        display: flex;
        flex-direction: column;
        gap: 5px;
        margin-bottom: 17px;
      }

      .passport-form-title strong {
        color: var(--color-gold);
        font-size: 13px;
      }

      .passport-form-title span {
        color: var(--color-text-muted);
        font-size: 11px;
      }

      .passport-field {
        display: flex;
        flex-direction: column;
        gap: 7px;
        margin-bottom: 14px;
        color: var(--color-text-muted);
        font-size: 11px;
      }

      .passport-field .input {
        width: 100%;
        min-width: 0;
        color: var(--color-text);
      }

      .passport-form-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .passport-form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 9px;
        margin-top: 15px;
      }

      .passport-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 8px;
        padding: 28px 15px;
        border: 1px dashed rgba(201,168,76,0.2);
        border-radius: 13px;
      }

      .passport-empty-icon {
        color: var(--color-gold);
        font-size: 25px;
      }

      .passport-empty strong {
        color: var(--color-text);
        font-size: 12px;
      }

      .passport-empty p {
        max-width: 310px;
        color: var(--color-text-muted);
        font-size: 11px;
        line-height: 1.7;
      }

      .passport-loading {
        padding: 20px 8px;
        color: var(--color-text-muted);
        font-size: 11px;
      }

      .passport-achievement.is-revoked { opacity: .55; }

      .passport-rating-card {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 15px;
        padding: 20px;
        margin-bottom: 15px;
        border: 1px solid rgba(201,168,76,0.2);
        border-radius: 14px;
        background: rgba(201,168,76,0.045);
      }

      .passport-rating-label {
        display: block;
        color: var(--color-text-muted);
        font-size: 9px;
        letter-spacing: .12em;
      }

      .passport-rating-card > div:first-child > strong {
        display: block;
        margin-top: 7px;
        color: var(--color-gold);
        font-family: var(--font-mono);
        font-size: 36px;
      }

      .passport-stars,
      .passport-review-stars {
        color: var(--color-gold);
        letter-spacing: 2px;
      }

      .passport-review-count {
        display: flex;
        flex-direction: column;
        gap: 5px;
        text-align: right;
      }

      .passport-review-count strong {
        color: var(--color-text);
        font-size: 22px;
      }

      .passport-review-count span {
        color: var(--color-text-muted);
        font-size: 10px;
      }

      .passport-review {
        padding: 15px 0;
        border-bottom: 1px solid var(--color-border);
      }

      .passport-review p {
        margin: 7px 0;
        color: var(--color-text);
        font-size: 12px;
        line-height: 1.6;
      }

      .passport-review small {
        color: var(--color-text-muted);
        font-size: 10px;
      }

      .passport-centre-footer {
        display: flex;
        justify-content: space-between;
        gap: 10px;
        margin-top: 25px;
        padding-top: 15px;
        border-top: 1px solid rgba(201,168,76,0.16);
        color: rgba(201,168,76,0.6);
        font-size: 8px;
        letter-spacing: .1em;
      }

      @media (max-width: 520px) {
        .passport-centre { padding: 16px 13px; }
        .passport-tabs { margin-top: 17px; }
        .passport-tab { padding: 10px 11px; }
        .passport-summary-grid { gap: 7px; }
        .passport-summary-card { padding: 12px 8px; }
        .passport-summary-card strong { font-size: 19px; }
        .passport-form-row { grid-template-columns: 1fr; gap: 0; }
        .passport-centre-footer {
          flex-direction: column;
          line-height: 1.6;
        }
      }

      /* Passport card */
      .passport-card {
        position: relative;
        background: linear-gradient(135deg, #0F0F0F, #1A1500);
        border: 1px solid var(--color-gold-dim);
        border-radius: var(--radius-xl);
        padding: var(--space-6);
        overflow: hidden;
        box-shadow: var(--shadow-gold);
      }

      .passport-bg-grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(rgba(201,168,76,0.04) 1px, transparent 1px),
          linear-gradient(90deg, rgba(201,168,76,0.04) 1px, transparent 1px);
        background-size: 24px 24px;
        pointer-events: none;
      }

      .passport-content {
        position: relative;
        z-index: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-3);
      }

      .passport-top {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
      }

      .passport-logo {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        letter-spacing: 0.2em;
        color: var(--color-gold);
      }

      .passport-tier {
        font-size: var(--text-xs);
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--color-gold-dim);
        border: 1px solid var(--color-border-gold);
        padding: 2px var(--space-3);
        border-radius: var(--radius-full);
      }

      .passport-avatar {
        width: 64px;
        height: 64px;
        border-radius: 50%;
        background: var(--color-surface-3);
        border: 2px solid var(--color-gold-dim);
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: var(--font-display);
        font-size: var(--text-3xl);
        color: var(--color-gold);
      }

      .passport-name {
        font-family: var(--font-display);
        font-size: var(--text-2xl);
        font-weight: var(--weight-light);
        letter-spacing: 0.08em;
        color: var(--color-text);
      }

      .passport-league {
        font-size: var(--text-xs);
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--color-gold-dim);
      }

      .passport-stats {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        width: 100%;
        justify-content: center;
        padding: var(--space-3) 0;
        border-top: 1px solid rgba(201,168,76,0.15);
        border-bottom: 1px solid rgba(201,168,76,0.15);
      }

      .passport-stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .passport-stat-value {
        font-family: var(--font-mono);
        font-size: var(--text-base);
        color: var(--color-gold);
      }

      .passport-stat-label {
        font-size: 9px;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: rgba(201,168,76,0.5);
      }

      .passport-stat-div {
        width: 1px;
        height: 28px;
        background: rgba(201,168,76,0.15);
      }

      .passport-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        width: 100%;
      }

      .passport-streak {
        font-size: 10px;
        color: var(--color-text-muted);
      }

            .upgrade-card {
        background: linear-gradient(135deg,
          var(--color-surface), rgba(201,168,76,0.06));
      }

      .eco-scroll {
        display: flex;
        gap: var(--space-3);
        overflow-x: auto;
        padding-bottom: var(--space-1);
        scrollbar-width: none;
        -ms-overflow-style: none;
      }
      .eco-scroll::-webkit-scrollbar { display: none; }

      .eco-chip {
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        min-width: 120px;
        padding: var(--space-3) var(--space-4);
        background: var(--color-surface-2);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
      }

      .eco-chip-soon {
        cursor: pointer;
        transition: border-color var(--transition-base);
      }
      .eco-chip-soon:hover {
        border-color: var(--color-border-gold);
      }

      .eco-chip-name {
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        color: var(--color-text);
      }

      .eco-chip-live {
        color: var(--color-success);
        border-color: rgba(63,174,106,0.35);
        background: rgba(63,174,106,0.1);
        width: fit-content;
      }
    `;
    document.head.appendChild(style);
  },
};
