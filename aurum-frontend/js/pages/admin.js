/* ============================================
   AURUM — Admin Review Queue
   Triggered by the hidden shield icon in the app bar (only shown
   if /api/admin/check succeeds for the logged-in user). Renders
   as a full-screen overlay appended to <body>, not wired into
   App.navigate() since it's not one of the five main bottom-nav
   views. Covers six categories across all previously-confirmed,
   real backend endpoints (AdminAPI in api.js):
     - Disputed Posts   (suspended, needs verify/fake verdict)
     - Appeals          (submitted, needs upheld/rejected decision)
     - Moderation Flags (needs actioned/dismissed decision)
     - Badge Requests   (needs approve/reject)
     - Challenge Entries (needs a numeric score)
     - Resolvable Challenges (ended, needs winner picked)
============================================ */

window.AdminPage = {
  initialized: false,
  activeTab:   'disputes',

  TABS: [
    { key: 'disputes',   label: 'Posts'    },
    { key: 'appeals',    label: 'Appeals'  },
    { key: 'flags',      label: 'Flags'    },
    { key: 'badges',     label: 'Badges'   },
    { key: 'entries',    label: 'Entries'  },
    { key: 'challenges', label: 'Resolve'  },
	  { key: 'organizations', label: 'Organizations' },
	      { key: 'organization-awards', label: 'Org Awards' },
	{ key: 'work-disputes', label: 'Work Disputes' },
	{ key: 'judging-corrections', label: 'Judging Corrections' },
	      { key: 'marketer-applications', label: 'Marketer Applications' },
    { key: 'marketer-settings', label: 'Commission Settings' },
    { key: 'marketer-payouts', label: 'Marketer Payouts' },
  ],

  open() {
    if (!this.initialized) {
      this.render();
      this.initialized = true;
    }
    document.getElementById('admin-overlay').style.display = 'flex';
    this.loadTab(this.activeTab);
  },

  close() {
    const el = document.getElementById('admin-overlay');
    if (el) el.style.display = 'none';
  },

  render() {
    const div = document.createElement('div');
    div.id = 'admin-overlay';
    div.innerHTML = `
      <div class="admin-header">
        <button class="admin-back-btn" id="admin-back-btn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2">
            <path d="M19 12H5M12 19l-7-7 7-7"/>
          </svg>
          <span>Back</span>
        </button>
        <span class="admin-header-title">Admin Review Queue</span>
      </div>

      <div class="admin-tabs" id="admin-tabs">
        ${this.TABS.map(t => `
          <button class="admin-tab ${t.key === this.activeTab ? 'active' : ''}"
            data-tab="${t.key}">${t.label}</button>
        `).join('')}
      </div>

      <div class="admin-scroll" id="admin-scroll">
        <div class="admin-list" id="admin-list"></div>
      </div>
    `;
    document.body.appendChild(div);
    this.applyStyles();
    this.bindEvents();
  },

  bindEvents() {
    document.getElementById('admin-back-btn')
      ?.addEventListener('click', () => this.close());

    document.querySelectorAll('.admin-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.activeTab = tab.dataset.tab;
        this.loadTab(this.activeTab);
      });
    });
  },

  async loadTab(tab) {
    const list = document.getElementById('admin-list');
    if (!list) return;
    list.innerHTML = this.skeletons(2);
    document.getElementById('admin-scroll')?.scrollTo(0, 0);

    try {
      switch (tab) {
        case 'disputes':   return this.loadDisputes(list);
        case 'appeals':    return this.loadAppeals(list);
        case 'flags':      return this.loadFlags(list);
        case 'badges':     return this.loadBadges(list);
        case 'entries':    return this.loadEntries(list);
        case 'challenges': return this.loadResolvable(list);
			          case 'organizations':
          return this.loadOrganizations(list);
			          case 'organization-awards':
          return this.loadOrganizationAchievements(list);
		case 'work-disputes': return this.loadWorkDisputes(list);
		case 'judging-corrections':	return this.loadJudgingCorrections(list);
			          case 'marketer-applications':
          return this.loadMarketerApplications(list);

        case 'marketer-settings':
          return this.loadMarketerSettings(list);

        case 'marketer-payouts':
          return this.loadMarketerPayouts(list);
      }
    } catch (err) {
      list.innerHTML = `<div class="admin-empty">Could not load this queue.</div>`;
    }
  },

	  /* --------------------------------------------------
     MARKETER APPLICATION MANAGEMENT
  -------------------------------------------------- */

  async loadMarketerApplications(list) {
    const data = await AURUM.AdminAPI.getMarketerApplications('pending');
    const items = data.applications || [];

    if (!items.length) {
      list.innerHTML = `
        <div class="admin-empty">
          No pending marketer applications.
        </div>
      `;
      return;
    }

    list.innerHTML = items.map(item => `
      <article class="admin-card">

        <div class="admin-card-top">
          <strong class="admin-card-user">
            ${this.escapeHTML(item.display_name || item.username)}
          </strong>
          <span class="badge badge-muted">Pending</span>
        </div>

        <div class="admin-card-meta">
          <span>@${this.escapeHTML(item.username)}</span>
          <span>${this.escapeHTML(item.email)}</span>
        </div>

        <p class="admin-card-content">
          <strong>Referral code:</strong>
          ${this.escapeHTML(item.referral_code || 'Unavailable')}
        </p>

        <p class="admin-card-content">
          <strong>Promotion channels:</strong>
          ${this.escapeHTML((item.promotion_channels || []).join(', '))}
        </p>

        <p class="admin-card-content">
          <strong>Audience:</strong><br>
          ${this.escapeHTML(item.audience_description)}
        </p>

        ${
          item.application_note
            ? `
              <p class="admin-card-content">
                <strong>Additional information:</strong><br>
                ${this.escapeHTML(item.application_note)}
              </p>
            `
            : ''
        }

        <div class="admin-card-meta">
          <span>Submitted ${AURUM.timeAgo(item.created_at)}</span>
        </div>

        <div class="admin-card-actions">
          <button
            class="btn btn-primary btn-sm"
            data-marketer-approve="${this.escapeHTML(item.id)}">
            Approve
          </button>

          <button
            class="btn btn-outline btn-sm"
            data-marketer-reject="${this.escapeHTML(item.id)}">
            Reject
          </button>
        </div>

      </article>
    `).join('');

    list.querySelectorAll('[data-marketer-approve]')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const id = button.dataset.marketerApprove;

          if (!confirm(
            'Approve this application and activate the marketer account?'
          )) return;

          button.disabled = true;
          button.textContent = 'Approving...';

          try {
            await AURUM.AdminAPI.reviewMarketerApplication(
              id,
              'approve'
            );

            AURUM.showToast(
              'Marketer approved and activated.',
              'success'
            );

            await this.loadMarketerApplications(list);

          } catch (error) {
            AURUM.showToast(error.message, 'error');
            button.disabled = false;
            button.textContent = 'Approve';
          }
        });
      });

    list.querySelectorAll('[data-marketer-reject]')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const id = button.dataset.marketerReject;

          const reason = prompt(
            'Provide the reason for rejecting this application. At least 10 characters are required.'
          );

          if (reason === null) return;

          if (reason.trim().length < 10) {
            AURUM.showToast(
              'The rejection reason must contain at least 10 characters.',
              'error'
            );
            return;
          }

          button.disabled = true;
          button.textContent = 'Rejecting...';

          try {
            await AURUM.AdminAPI.reviewMarketerApplication(
              id,
              'reject',
              reason.trim()
            );

            AURUM.showToast(
              'Marketer application rejected.',
              'success'
            );

            await this.loadMarketerApplications(list);

          } catch (error) {
            AURUM.showToast(error.message, 'error');
            button.disabled = false;
            button.textContent = 'Reject';
          }
        });
      });
  },


  /* --------------------------------------------------
     MARKETER COMMISSION SETTINGS
  -------------------------------------------------- */

  async loadMarketerSettings(list) {
    const data = await AURUM.AdminAPI.getMarketerSettings();
    const settings = data.settings || [];

    if (!settings.length) {
      list.innerHTML = `
        <div class="admin-empty">
          No financial currencies are available.
        </div>
      `;
      return;
    }

    list.innerHTML = `
      <div class="admin-card">
        <h3>Commission configuration</h3>

        <p class="admin-card-content">
          Configure the commission percentage and minimum
          payout separately for each settlement currency.
          Disabled currencies cannot generate new commissions.
        </p>

        <p class="admin-card-meta">
          Commission rates are entered as percentages.
          Minimum payout amounts use the currency's major unit.
        </p>
      </div>

      ${settings.map(item => {
        const exponent = Number(item.minor_unit_exponent);
        const divisor = Math.pow(10, exponent);

        const minimumMajor =
          Number(item.minimum_payout_minor || 0) / divisor;

        const percentage =
          Number(item.commission_rate_bps || 0) / 100;

        return `
          <article class="admin-card"
            data-marketer-setting="${this.escapeHTML(item.currency_code)}">

            <div class="admin-card-top">
              <strong class="admin-card-user">
                ${this.escapeHTML(item.currency_code)}
              </strong>

              <span class="badge ${
                Number(item.is_enabled) === 1
                  ? 'badge-success'
                  : 'badge-muted'
              }">
                ${Number(item.is_enabled) === 1 ? 'Enabled' : 'Disabled'}
              </span>
            </div>

            <label class="admin-form-label">
              Commission percentage
              <input
                class="admin-form-input"
                type="number"
                min="0"
                max="100"
                step="0.01"
                data-marketer-rate
                value="${percentage}">
            </label>

            <label class="admin-form-label">
              Minimum payout (${this.escapeHTML(item.currency_code)})
              <input
                class="admin-form-input"
                type="number"
                min="0"
                step="${1 / divisor}"
                data-marketer-minimum
                value="${minimumMajor}">
            </label>

            <label class="admin-form-label marketer-enabled-label">
              <input
                type="checkbox"
                data-marketer-enabled
                ${Number(item.is_enabled) === 1 ? 'checked' : ''}>
              Enable commissions for this currency
            </label>

            <button
              class="btn btn-primary btn-sm"
              data-marketer-save="${this.escapeHTML(item.currency_code)}">
              Save ${this.escapeHTML(item.currency_code)} settings
            </button>

          </article>
        `;
      }).join('')}
    `;

    list.querySelectorAll('[data-marketer-save]')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const card = button.closest('[data-marketer-setting]');
          const currency = button.dataset.marketerSave;

          const rateInput = card.querySelector('[data-marketer-rate]');
          const minimumInput = card.querySelector('[data-marketer-minimum]');
          const enabledInput = card.querySelector('[data-marketer-enabled]');

          const ratePercent = Number(rateInput.value);
          const minimumMajor = Number(minimumInput.value);

          const exponent = Number(
            settings.find(item => item.currency_code === currency)
              ?.minor_unit_exponent ?? 2
          );

          const minimumMinor = Math.round(
            minimumMajor * Math.pow(10, exponent)
          );

          if (
            !Number.isFinite(ratePercent) ||
            ratePercent < 0 ||
            ratePercent > 100 ||
            !Number.isFinite(minimumMajor) ||
            minimumMajor < 0 ||
            !Number.isSafeInteger(minimumMinor)
          ) {
            AURUM.showToast(
              'Enter a valid commission percentage and payout amount.',
              'error'
            );
            return;
          }

          const rateBps = Math.round(ratePercent * 100);

          if (enabledInput.checked && (
            rateBps <= 0 || minimumMinor <= 0
          )) {
            AURUM.showToast(
              'An enabled currency requires a positive commission rate and minimum payout.',
              'error'
            );
            return;
          }

          if (!confirm(
            `Save ${currency} commission settings?`
          )) return;

          button.disabled = true;
          button.textContent = 'Saving...';

          try {
            await AURUM.AdminAPI.updateMarketerSettings(
              currency,
              {
                commission_rate_bps: rateBps,
                minimum_payout_minor: minimumMinor,
                is_enabled: enabledInput.checked,
              }
            );

            AURUM.showToast(
              `${currency} commission settings saved.`,
              'success'
            );

            await this.loadMarketerSettings(list);

          } catch (error) {
            AURUM.showToast(error.message, 'error');
            button.disabled = false;
            button.textContent = `Save ${currency} settings`;
          }
        });
      });
  },


  /* --------------------------------------------------
     MARKETER PAYOUT MANAGEMENT
  -------------------------------------------------- */

  async loadMarketerPayouts(list) {
    list.innerHTML = `
      <div class="admin-card">
        <label class="admin-form-label">
          Filter payout requests
          <select id="admin-marketer-payout-filter"
            class="admin-form-input">
            <option value="requested">Awaiting review</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="all">All requests</option>
          </select>
        </label>
      </div>

      <div id="admin-marketer-payout-results">
        <div class="admin-empty">Loading payout requests...</div>
      </div>
    `;

    const filter = list.querySelector('#admin-marketer-payout-filter');
    const results = list.querySelector('#admin-marketer-payout-results');

    const load = async status => {
      results.innerHTML = `
        <div class="admin-empty">Loading payout requests...</div>
      `;

      try {
        const data = await AURUM.AdminAPI.getMarketerPayouts(status);
        const payouts = data.payouts || [];

        if (!payouts.length) {
          results.innerHTML = `
            <div class="admin-empty">
              No payout requests in this category.
            </div>
          `;
          return;
        }

        results.innerHTML = payouts.map(item => `
          <article class="admin-card">

            <div class="admin-card-top">
              <strong class="admin-card-user">
                ${this.escapeHTML(item.display_name || item.username)}
              </strong>

              <span class="badge badge-muted">
                ${this.escapeHTML(item.status)}
              </span>
            </div>

            <div class="admin-card-meta">
              <span>@${this.escapeHTML(item.username)}</span>
              <span>${this.escapeHTML(item.email)}</span>
            </div>

            <h3>
              ${this.escapeHTML(item.currency_code)}
                            ${this.formatAdminMoney(
                item.amount_minor,
                item.currency_code,
                item.minor_unit_exponent
              )}
            </h3>

            <div class="admin-card-content">
              <p><strong>Referral code:</strong>
                ${this.escapeHTML(item.referral_code || '—')}
              </p>

              <p><strong>Commission entries:</strong>
                ${Number(item.commission_count || 0)}
              </p>

              <p><strong>Requested:</strong>
                ${this.escapeHTML(item.requested_at || '—')}
              </p>

              <p><strong>Payment communication deadline:</strong>
                ${this.escapeHTML(item.payment_due_at || '—')}
              </p>

              ${
                item.external_payment_reference
                  ? `
                    <p><strong>External payment reference:</strong>
                      ${this.escapeHTML(item.external_payment_reference)}
                    </p>
                  `
                  : ''
              }

              ${
                item.admin_note
                  ? `
                    <p><strong>Admin note:</strong>
                      ${this.escapeHTML(item.admin_note)}
                    </p>
                  `
                  : ''
              }
            </div>

            ${
              item.status === 'requested'
                ? `
                  <div class="admin-card-actions">
                    <button
                      class="btn btn-primary btn-sm"
                      data-payout-approve="${this.escapeHTML(item.id)}">
                      Approve payout
                    </button>

                    <button
                      class="btn btn-outline btn-sm"
                      data-payout-reject="${this.escapeHTML(item.id)}">
                      Reject payout
                    </button>
                  </div>
                `
                : ''
            }

            ${
              item.status === 'approved'
                ? `
                  <div class="admin-card-actions">
                    <button
                      class="btn btn-primary btn-sm"
                      data-payout-paid="${this.escapeHTML(item.id)}">
                      Record external payment
                    </button>

                    <button
                      class="btn btn-outline btn-sm"
                      data-payout-reject="${this.escapeHTML(item.id)}">
                      Reject payout
                    </button>
                  </div>
                `
                : ''
            }

          </article>
        `).join('');

        results.querySelectorAll('[data-payout-approve]')
          .forEach(button => {
            button.addEventListener('click', async () => {
              const id = button.dataset.payoutApprove;
              const note = prompt(
                'Optional internal approval note:'
              );

              if (note === null) return;

              button.disabled = true;

              try {
                await AURUM.AdminAPI.updateMarketerPayout(
                  id,
                  'approve',
                  { admin_note: note.trim() }
                );

                AURUM.showToast('Payout approved.', 'success');
                await load(filter.value);

              } catch (error) {
                AURUM.showToast(error.message, 'error');
                button.disabled = false;
              }
            });
          });

        results.querySelectorAll('[data-payout-paid]')
          .forEach(button => {
            button.addEventListener('click', async () => {
              const id = button.dataset.payoutPaid;

              const reference = prompt(
                'Enter the external payment transaction/reference number. This confirms that the payment was made outside AURUM.'
              );

              if (reference === null) return;

              if (reference.trim().length < 3) {
                AURUM.showToast(
                  'A valid external payment reference is required.',
                  'error'
                );
                return;
              }

              const note = prompt('Optional payment note:');

              if (note === null) return;

              if (!confirm(
                'Confirm that this payout has actually been paid externally? No AURUM wallet credit will be created.'
              )) return;

              button.disabled = true;
              button.textContent = 'Recording...';

              try {
                await AURUM.AdminAPI.updateMarketerPayout(
                  id,
                  'paid',
                  {
                    external_payment_reference: reference.trim(),
                    admin_note: note.trim(),
                  }
                );

                AURUM.showToast(
                  'External payout recorded as paid.',
                  'success'
                );

                await load(filter.value);

              } catch (error) {
                AURUM.showToast(error.message, 'error');
                button.disabled = false;
                button.textContent = 'Record external payment';
              }
            });
          });

        results.querySelectorAll('[data-payout-reject]')
          .forEach(button => {
            button.addEventListener('click', async () => {
              const id = button.dataset.payoutReject;

              const reason = prompt(
                'Provide the reason for rejecting this payout. At least 10 characters are required.'
              );

              if (reason === null) return;

              if (reason.trim().length < 10) {
                AURUM.showToast(
                  'The rejection reason must contain at least 10 characters.',
                  'error'
                );
                return;
              }

              if (!confirm(
                'Reject this payout request? Its eligible commissions will be released for a future request.'
              )) return;

              button.disabled = true;

              try {
                await AURUM.AdminAPI.updateMarketerPayout(
                  id,
                  'reject',
                  { admin_note: reason.trim() }
                );

                AURUM.showToast('Payout rejected.', 'success');
                await load(filter.value);

              } catch (error) {
                AURUM.showToast(error.message, 'error');
                button.disabled = false;
              }
            });
          });

      } catch (error) {
        results.innerHTML = `
          <div class="admin-empty">
            ${this.escapeHTML(error.message || 'Could not load payouts.')}
          </div>
        `;
      }
    };

    filter.addEventListener('change', () => load(filter.value));

    await load(filter.value);
  },


    formatAdminMoney(minor, currency, exponent = 2) {
    const amountMinor = Number(minor || 0);
    const rawExponent = Number(exponent);
    const exp = Number.isInteger(rawExponent) && rawExponent >= 0 && rawExponent <= 6
      ? rawExponent
      : 2;

    const amount = amountMinor / Math.pow(10, exp);

    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        minimumFractionDigits: exp,
        maximumFractionDigits: exp,
      }).format(amount);
    } catch {
      return `${currency} ${amount.toFixed(exp)}`;
    }
  },
	  /* --------------------------------------------------
     ORGANIZATION VERIFICATION
  -------------------------------------------------- */
  async loadOrganizations(list) {
    const data = await AURUM.AdminAPI.getOrganizationApplications();
    const items = data.applications || [];

    if (!items.length) {
      list.innerHTML = `
        <div class="admin-empty">
          No organization applications are awaiting verification.
        </div>
      `;
      return;
    }

    list.innerHTML = items.map(item => `
      <article class="admin-card">
        <div class="admin-card-top">
          <strong class="admin-card-user">
            ${this.escapeHTML(item.legal_name)}
          </strong>
          <span class="badge badge-muted">Pending</span>
        </div>

        <div class="admin-card-meta">
          <span>@${this.escapeHTML(item.username)}</span>
          <span>${this.escapeHTML(item.country)}</span>
        </div>

        <p class="admin-card-content">
          <strong>Industry:</strong>
          ${this.escapeHTML(item.industry)}
        </p>

        <p class="admin-card-content">
          <strong>Email:</strong>
          ${this.escapeHTML(item.email)}
        </p>

        <p class="admin-card-content">
          <strong>Registration number:</strong>
          ${this.escapeHTML(item.registration_number || 'Not provided')}
        </p>

        <p class="admin-card-content">
          ${this.escapeHTML(item.description)}
        </p>

        ${item.website_url ? `
          <p>
            <a href="${this.escapeHTML(item.website_url)}"
               target="_blank" rel="noopener noreferrer"
               class="admin-card-evidence-link">
              Visit official website ↗
            </a>
          </p>
        ` : ''}

        <p>
          <a href="${this.escapeHTML(item.evidence_url)}"
             target="_blank" rel="noopener noreferrer"
             class="admin-card-evidence-link">
            Inspect verification evidence ↗
          </a>
        </p>

        <div class="admin-card-meta">
          <span>Submitted ${AURUM.timeAgo(item.created_at)}</span>
        </div>

        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm"
                  data-org-approve="${this.escapeHTML(item.id)}">
            Verify organization
          </button>

          <button class="btn btn-outline btn-sm"
                  data-org-reject="${this.escapeHTML(item.id)}">
            Reject application
          </button>
        </div>
      </article>
    `).join('');

    list.querySelectorAll('[data-org-approve]').forEach(button => {
      button.addEventListener('click', async () => {
        const id = button.dataset.orgApprove;

        if (!confirm(
          'Approve this organization? It will become an active verified AURUM account.'
        )) return;

        button.disabled = true;
        button.textContent = 'Verifying...';

        try {
          await AURUM.AdminAPI.approveOrganization(id);

          AURUM.showToast(
            'Organization verified and activated.',
            'gold'
          );

          await this.loadOrganizations(list);

        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not approve organization.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Verify organization';
        }
      });
    });

    list.querySelectorAll('[data-org-reject]').forEach(button => {
      button.addEventListener('click', async () => {
        const id = button.dataset.orgReject;

        const reason = prompt(
          'Provide the reason for rejecting this organization application. At least 10 characters are required.'
        );

        if (reason === null) return;

        if (reason.trim().length < 10) {
          AURUM.showToast(
            'The rejection reason must contain at least 10 characters.',
            'error'
          );
          return;
        }

        button.disabled = true;
        button.textContent = 'Rejecting...';

        try {
          await AURUM.AdminAPI.rejectOrganization(id, reason.trim());

          AURUM.showToast(
            'Organization application rejected.',
            'default'
          );

          await this.loadOrganizations(list);

        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not reject application.',
            'error'
          );

          button.disabled = false;
          button.textContent = 'Reject application';
        }
      });
    });
  },

	  /* --------------------------------------------------
     ORGANIZATION ACHIEVEMENTS
  -------------------------------------------------- */

  async loadOrganizationAchievements(list) {
    const data =
      await AURUM.AdminAPI.getOrganizationAchievements();

    const rows = data.organizations || [];

    const organizations = new Map();

    rows.forEach(row => {
      if (!organizations.has(row.organization_id)) {
        organizations.set(row.organization_id, {
          id: row.organization_id,
          name: row.legal_name || row.display_name || row.username,
          username: row.username,
          industry: row.industry,
          achievements: []
        });
      }

      if (row.achievement_id) {
        organizations.get(row.organization_id)
          .achievements.push(row);
      }
    });

    const items = [...organizations.values()];

    if (!items.length) {
      list.innerHTML = `
        <div class="admin-empty">
          No verified organizations are available yet.
        </div>
      `;
      return;
    }

    const categories = [
      ['credibility', 'Credibility'],
      ['sponsorship', 'Sponsorship'],
      ['impact', 'Impact'],
      ['team', 'Team'],
      ['work', 'Work'],
      ['milestone', 'Milestone'],
      ['special', 'Special Recognition']
    ];

    list.innerHTML = items.map(org => `
      <article class="admin-card org-award-card"
        data-org-award-card="${this.escapeHTML(org.id)}">

        <div class="admin-card-top">
          <strong class="admin-card-user">
            ${this.escapeHTML(org.name)}
          </strong>

          <span class="badge badge-muted">
            Verified organization
          </span>
        </div>

        <div class="admin-card-meta">
          <span>@${this.escapeHTML(org.username)}</span>
          <span>${this.escapeHTML(org.industry || 'Industry not specified')}</span>
        </div>

        <div class="org-award-existing">
          <h4>Organization achievements</h4>

          ${
            org.achievements.length
              ? org.achievements.map(item => `
                <div class="org-award-item">
                  <div>
                    <strong>
                      ${this.escapeHTML(item.title)}
                    </strong>

                    <p>
                      ${this.escapeHTML(item.description)}
                    </p>

                    <small>
                      ${this.escapeHTML(item.category)}
                      · ${item.awarded_at
                        ? AURUM.timeAgo(item.awarded_at)
                        : ''}
                    </small>
                  </div>

                  ${
                    item.revoked_at
                      ? `
                        <span class="badge badge-muted">
                          Revoked
                        </span>
                      `
                      : `
                        <button
                          class="btn btn-outline btn-sm"
                          data-org-revoke="${this.escapeHTML(org.id)}"
                          data-achievement-id="${this.escapeHTML(item.achievement_id)}">
                          Revoke
                        </button>
                      `
                  }
                </div>
              `).join('')
              : `
                <p class="admin-empty">
                  No achievements awarded yet.
                </p>
              `
          }
        </div>

        <form class="org-award-form"
          data-org-award-form="${this.escapeHTML(org.id)}">

          <h4>Award a new achievement</h4>

          <label>
            Achievement title
            <input
              type="text"
              name="title"
              maxlength="160"
              minlength="2"
              placeholder="e.g. Outstanding Community Impact"
              required>
          </label>

          <label>
            Recognition category
            <select name="category" required>
              ${categories.map(([value, label]) => `
                <option value="${value}">
                  ${label}
                </option>
              `).join('')}
            </select>
          </label>

          <label>
            Achievement description
            <textarea
              name="description"
              minlength="2"
              maxlength="2000"
              rows="3"
              placeholder="Explain what the organization achieved..."
              required></textarea>
          </label>

          <button class="btn btn-primary btn-sm" type="submit">
            Award achievement
          </button>
        </form>
      </article>
    `).join('');

    list.querySelectorAll('[data-org-award-form]')
      .forEach(form => {
        form.addEventListener('submit', async event => {
          event.preventDefault();

          const organizationId =
            form.dataset.orgAwardForm;

          const submitButton =
            form.querySelector('button[type="submit"]');

          const formData = new FormData(form);

          const payload = {
            title: String(formData.get('title') || '').trim(),
            category: String(formData.get('category') || ''),
            description: String(
              formData.get('description') || ''
            ).trim()
          };

          if (
            payload.title.length < 2 ||
            payload.description.length < 2
          ) {
            AURUM.showToast(
              'Complete the achievement details.',
              'error'
            );
            return;
          }

          if (!confirm(
            'Award this achievement to the organization?'
          )) return;

          submitButton.disabled = true;
          submitButton.textContent = 'Awarding...';

          try {
            await AURUM.AdminAPI.awardOrganizationAchievement(
              organizationId,
              payload
            );

            AURUM.showToast(
              'Organization achievement awarded.',
              'gold'
            );

            await this.loadOrganizationAchievements(list);

          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not award achievement.',
              'error'
            );

            submitButton.disabled = false;
            submitButton.textContent = 'Award achievement';
          }
        });
      });

    list.querySelectorAll('[data-org-revoke]')
      .forEach(button => {
        button.addEventListener('click', async () => {
          const organizationId = button.dataset.orgRevoke;
          const achievementId = button.dataset.achievementId;

          const reason = prompt(
            'Explain why this achievement is being revoked. At least 10 characters are required.'
          );

          if (reason === null) return;

          if (reason.trim().length < 10) {
            AURUM.showToast(
              'Please provide a longer revocation reason.',
              'error'
            );
            return;
          }

          if (!confirm(
            'Revoke this organization achievement?'
          )) return;

          button.disabled = true;
          button.textContent = 'Revoking...';

          try {
            await AURUM.AdminAPI.revokeOrganizationAchievement(
              organizationId,
              achievementId,
              reason.trim()
            );

            AURUM.showToast(
              'Organization achievement revoked.',
              'default'
            );

            await this.loadOrganizationAchievements(list);

          } catch (error) {
            AURUM.showToast(
              error.message || 'Could not revoke achievement.',
              'error'
            );

            button.disabled = false;
            button.textContent = 'Revoke';
          }
        });
      });
  },

  /* --------------------------------------------------
     DISPUTED POSTS — suspended_posts from getDisputes()
  -------------------------------------------------- */
  async loadDisputes(list) {
    const data  = await AURUM.AdminAPI.getDisputes();
    const items = data.disputes?.suspended_posts || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No suspended posts awaiting review.</div>`;
      return;
    }

    list.innerHTML = items.map(p => `
      <div class="admin-card" data-post-id="${p.id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${p.username}</span>
          <span class="admin-card-flag-count">${p.flag_count} flag${p.flag_count === 1 ? '' : 's'}</span>
        </div>
        <p class="admin-card-content">${this.escapeHTML(p.content)}</p>
        <div class="admin-card-meta">
          <span>Stake: ${AURUM.formatAurum(p.stake_amount || 0)}</span>
          <span>${AURUM.timeAgo(p.created_at)}</span>
        </div>
        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm admin-btn-verify" data-post-id="${p.id}">Verify</button>
          <button class="btn btn-outline btn-sm admin-btn-slash" data-post-id="${p.id}">Rule Fake</button>
        </div>
      </div>
    `).join('');

    this.bindDisputeEvents();
  },

  bindDisputeEvents() {
    document.querySelectorAll('.admin-btn-verify').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.postId;
        btn.textContent = 'Verifying...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.verifyPost(id);
          AURUM.showToast('Post verified. Stake returned.', 'gold');
          this.loadTab('disputes');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not verify post.', 'error');
          btn.textContent = 'Verify';
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.admin-btn-slash').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.postId;
        if (!confirm('Rule this post fake? A 48h appeal window opens for the user.')) return;
        btn.textContent = 'Ruling...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.slashPost(id, 'Ruled fake by admin review');
          AURUM.showToast('Post ruled fake. Appeal window opened.', 'default');
          this.loadTab('disputes');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not rule on post.', 'error');
          btn.textContent = 'Rule Fake';
          btn.disabled = false;
        }
      });
    });
  },

  /* --------------------------------------------------
     APPEALS — submitted_appeals from getDisputes()
  -------------------------------------------------- */
  async loadAppeals(list) {
    const data  = await AURUM.AdminAPI.getDisputes();
    const items = data.disputes?.submitted_appeals || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No submitted appeals awaiting a decision.</div>`;
      return;
    }

    list.innerHTML = items.map(a => `
      <div class="admin-card" data-post-id="${a.id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${a.username}</span>
          <span class="admin-card-deadline">Deadline: ${AURUM.timeAgo(a.appeal_deadline)}</span>
        </div>
        <p class="admin-card-content">${this.escapeHTML(a.content)}</p>
        <div class="admin-card-appeal-reason">
          <span class="admin-card-label">Appeal reason:</span>
          <p>${this.escapeHTML(a.appeal_reason || '—')}</p>
        </div>
        <div class="admin-card-meta">
          <span>Stake: ${AURUM.formatAurum(a.stake_amount || 0)}</span>
        </div>
        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm admin-btn-uphold" data-post-id="${a.id}">Uphold Appeal</button>
          <button class="btn btn-outline btn-sm admin-btn-reject" data-post-id="${a.id}">Reject Appeal</button>
        </div>
      </div>
    `).join('');

    this.bindAppealEvents();
  },

  bindAppealEvents() {
    document.querySelectorAll('.admin-btn-uphold').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.postId;
        btn.textContent = 'Upholding...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.decideAppeal(id, 'upheld');
          AURUM.showToast('Appeal upheld. Stake returned.', 'gold');
          this.loadTab('appeals');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not decide appeal.', 'error');
          btn.textContent = 'Uphold Appeal';
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.admin-btn-reject').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.postId;
        if (!confirm('Reject this appeal? The stake will be finalized as slashed.')) return;
        btn.textContent = 'Rejecting...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.decideAppeal(id, 'rejected');
          AURUM.showToast('Appeal rejected. Stake slashed.', 'default');
          this.loadTab('appeals');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not decide appeal.', 'error');
          btn.textContent = 'Reject Appeal';
          btn.disabled = false;
        }
      });
    });
  },

  /* --------------------------------------------------
     MODERATION FLAGS
  -------------------------------------------------- */
  async loadFlags(list) {
    const data  = await AURUM.AdminAPI.getFlags();
    const items = data.flags || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No pending flags.</div>`;
      return;
    }

    list.innerHTML = items.map(f => `
      <div class="admin-card" data-flag-id="${f.id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${f.reporter_username || 'Anonymous'}</span>
          <span class="badge badge-muted" style="font-size:9px;">${f.reason}</span>
        </div>
        <p class="admin-card-content">
          <span class="admin-card-label">Target:</span> ${f.target_type} (${f.target_id})
        </p>
        ${f.notes ? `<p class="admin-card-content">${this.escapeHTML(f.notes)}</p>` : ''}
        <div class="admin-card-meta">
          <span>${AURUM.timeAgo(f.created_at)}</span>
        </div>
        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm admin-btn-flag-action" data-flag-id="${f.id}">Take Action</button>
          <button class="btn btn-outline btn-sm admin-btn-flag-dismiss" data-flag-id="${f.id}">Dismiss</button>
        </div>
      </div>
    `).join('');

    this.bindFlagEvents();
  },

  bindFlagEvents() {
    document.querySelectorAll('.admin-btn-flag-action').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.flagId;
        const note = prompt('Briefly describe the action taken:');
        if (note === null) return;
        btn.textContent = 'Saving...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.resolveFlag(id, 'actioned', note || 'Action taken by admin');
          AURUM.showToast('Flag actioned.', 'gold');
          this.loadTab('flags');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not resolve flag.', 'error');
          btn.textContent = 'Take Action';
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.admin-btn-flag-dismiss').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.flagId;
        btn.textContent = 'Dismissing...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.resolveFlag(id, 'dismissed', 'Dismissed by admin');
          AURUM.showToast('Flag dismissed.', 'default');
          this.loadTab('flags');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not dismiss flag.', 'error');
          btn.textContent = 'Dismiss';
          btn.disabled = false;
        }
      });
    });
  },

  /* --------------------------------------------------
     BADGE REQUESTS
  -------------------------------------------------- */
  async loadBadges(list) {
    const data  = await AURUM.AdminAPI.getBadgeRequests();
    const items = data.requests || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No pending badge requests.</div>`;
      return;
    }

    list.innerHTML = items.map(b => `
      <div class="admin-card" data-badge-id="${b.id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${b.username || b.user_id}</span>
          <span class="badge badge-muted" style="font-size:9px;">${b.badge_type}</span>
        </div>
        ${b.evidence_url ? `
          <a href="${b.evidence_url}" target="_blank" class="admin-card-evidence-link">
            View evidence →
          </a>
        ` : ''}
        ${b.notes ? `<p class="admin-card-content">${this.escapeHTML(b.notes)}</p>` : ''}
        <div class="admin-card-meta">
          <span>${AURUM.timeAgo(b.created_at)}</span>
        </div>
        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm admin-btn-badge-approve" data-badge-id="${b.id}">Approve</button>
          <button class="btn btn-outline btn-sm admin-btn-badge-reject" data-badge-id="${b.id}">Reject</button>
        </div>
      </div>
    `).join('');

    this.bindBadgeEvents();
  },

  bindBadgeEvents() {
    document.querySelectorAll('.admin-btn-badge-approve').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.badgeId;
        btn.textContent = 'Approving...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.approveBadgeRequest(id);
          AURUM.showToast('Badge approved.', 'gold');
          this.loadTab('badges');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not approve badge.', 'error');
          btn.textContent = 'Approve';
          btn.disabled = false;
        }
      });
    });

    document.querySelectorAll('.admin-btn-badge-reject').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.badgeId;
        const reason = prompt('Reason for rejection:');
        if (reason === null) return;
        btn.textContent = 'Rejecting...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.rejectBadgeRequest(id, reason || 'Not sufficient evidence');
          AURUM.showToast('Badge request rejected.', 'default');
          this.loadTab('badges');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not reject badge.', 'error');
          btn.textContent = 'Reject';
          btn.disabled = false;
        }
      });
    });
  },

  /* --------------------------------------------------
     CHALLENGE ENTRIES — needs a score
  -------------------------------------------------- */
  async loadEntries(list) {
    const data  = await AURUM.AdminAPI.getUnscoredEntries();
    const items = data.entries || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No entries awaiting a score.</div>`;
      return;
    }

    list.innerHTML = items.map(e => `
      <div class="admin-card" data-entry-id="${e.id}" data-challenge-id="${e.challenge_id}" data-user-id="${e.user_id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${e.username}</span>
          <span class="badge badge-muted" style="font-size:9px;">${e.challenge_title}</span>
        </div>
        ${e.proof_description ? `<p class="admin-card-content">${this.escapeHTML(e.proof_description)}</p>` : ''}
        ${e.achievement_proof_urls ? `
          <a href="${e.achievement_proof_urls}" target="_blank" class="admin-card-evidence-link">
            View proof →
          </a>
        ` : ''}
        <div class="admin-card-meta">
          <span>Claimed value: ${e.achievement_value ?? '—'}</span>
          <span>${AURUM.timeAgo(e.submitted_at)}</span>
        </div>
        <div class="admin-card-score-row">
          <input type="number" class="input admin-score-input" placeholder="Score" style="max-width:120px;" />
          <button class="btn btn-primary btn-sm admin-btn-submit-score"
            data-entry-user-id="${e.user_id}" data-challenge-id="${e.challenge_id}">Submit Score</button>
        </div>
      </div>
    `).join('');

    this.bindEntryEvents();
  },

  bindEntryEvents() {
    document.querySelectorAll('.admin-btn-submit-score').forEach(btn => {
      btn.addEventListener('click', async () => {
        const card       = btn.closest('.admin-card');
        const input       = card.querySelector('.admin-score-input');
        const score       = parseFloat(input.value);
        const challengeId = btn.dataset.challengeId;
        const userId      = btn.dataset.entryUserId;

        if (isNaN(score)) {
          AURUM.showToast('Enter a numeric score.', 'error');
          return;
        }

        btn.textContent = 'Saving...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.scoreEntry(challengeId, userId, score);
          AURUM.showToast('Score submitted.', 'gold');
          this.loadTab('entries');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not submit score.', 'error');
          btn.textContent = 'Submit Score';
          btn.disabled = false;
        }
      });
    });
  },

  /* --------------------------------------------------
     RESOLVABLE CHALLENGES — needs a winner picked
  -------------------------------------------------- */
  async loadResolvable(list) {
    const data  = await AURUM.AdminAPI.getResolvableChallenges();
    const items = data.challenges || [];

    if (!items.length) {
      list.innerHTML = `<div class="admin-empty">No challenges ready to resolve.</div>`;
      return;
    }

    list.innerHTML = items.map(c => `
      <div class="admin-card" data-challenge-id="${c.id}">
        <div class="admin-card-top">
          <span class="admin-card-user">${c.title}</span>
          <span class="badge badge-muted" style="font-size:9px;">${c.challenge_type}</span>
        </div>
        <div class="admin-card-meta">
          <span>Pool: ${AURUM.formatAurum((c.pool_total_cents || 0) / 100)}</span>
          <span>${c.participant_count || 0} participants</span>
        </div>
        <div class="admin-card-meta">
          <span>Ended: ${AURUM.timeAgo(c.ends_at)}</span>
        </div>
        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm admin-btn-resolve" data-challenge-id="${c.id}">
            Resolve — Pick Top Score
          </button>
        </div>
      </div>
    `).join('');

    this.bindResolveEvents();
  },

  bindResolveEvents() {
    document.querySelectorAll('.admin-btn-resolve').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.challengeId;
        if (!confirm('Resolve this challenge? This picks the winner and pays out the pool.')) return;
        btn.textContent = 'Resolving...';
        btn.disabled = true;
        try {
          await AURUM.AdminAPI.resolveChallenge(id);
          AURUM.showToast('Challenge resolved. Winner paid out.', 'gold');
          this.loadTab('challenges');
        } catch (err) {
          AURUM.showToast(err.message || 'Could not resolve challenge.', 'error');
          btn.textContent = 'Resolve — Pick Top Score';
          btn.disabled = false;
        }
      });
    });
  },

	  /* --------------------------------------------------
     ARENA JUDGING CORRECTIONS
  -------------------------------------------------- */

  async loadJudgingCorrections(list) {
    const data = await AURUM.AdminAPI.getJudgingCorrections('pending');
    const cases = data.cases || [];

    if (!cases.length) {
      list.innerHTML = `
        <div class="admin-empty">
          No judging correction requests are awaiting review.
        </div>
      `;
      return;
    }

    list.innerHTML = cases.map(item => `
      <article class="admin-card">
        <div class="admin-card-top">
          <strong class="admin-card-user">
            ${this.escapeHTML(item.challenge_title || 'Arena challenge')}
          </strong>
          <span class="admin-card-flag-count">
            ${this.escapeHTML(item.correction_type)} correction
          </span>
        </div>

        <div class="admin-card-meta">
          <span>
            Requester:
            ${this.escapeHTML(item.requester_username || 'External judge')}
          </span>
          <span>${this.escapeHTML(item.created_at)}</span>
        </div>

        <p class="admin-card-content">
          <strong>Reason</strong><br>
          ${this.escapeHTML(item.reason)}
        </p>

        <div class="admin-card-content">
          <strong>Original value</strong>
          <pre style="white-space:pre-wrap;overflow-wrap:anywhere;">${this.escapeHTML(JSON.stringify(item.original_value, null, 2))}</pre>

          <strong>Proposed value</strong>
          <pre style="white-space:pre-wrap;overflow-wrap:anywhere;">${this.escapeHTML(JSON.stringify(item.proposed_value, null, 2))}</pre>
        </div>

        ${item.evidence_urls?.length ? `
          <div class="admin-card-content">
            <strong>Evidence links</strong>
            ${item.evidence_urls.map(url => `
              <p style="overflow-wrap:anywhere;">
                ${this.escapeHTML(url)}
              </p>
            `).join('')}
          </div>
        ` : ''}

        <div class="admin-card-meta">
          <span>Entry: ${this.escapeHTML(item.target_entry_id || '—')}</span>
          <span>Case: ${this.escapeHTML(item.id)}</span>
        </div>

        <div class="admin-card-actions">
          <button class="btn btn-primary btn-sm"
            data-judging-case="${this.escapeHTML(item.id)}"
            data-judging-decision="approved">
            Approve correction
          </button>

          <button class="btn btn-outline btn-sm"
            data-judging-case="${this.escapeHTML(item.id)}"
            data-judging-decision="rejected">
            Reject
          </button>
        </div>
      </article>
    `).join('');

    list.querySelectorAll('[data-judging-case]').forEach(button => {
      button.addEventListener('click', async () => {
        const caseId = button.dataset.judgingCase;
        const decision = button.dataset.judgingDecision;

        const reviewReason = prompt(
          decision === 'approved'
            ? 'Explain why this correction is approved (at least 20 characters):'
            : 'Explain why this correction is rejected (at least 20 characters):'
        );

        if (!reviewReason || reviewReason.trim().length < 20) {
          AURUM.showToast(
            'A review explanation of at least 20 characters is required.',
            'error'
          );
          return;
        }

        if (!confirm(
          `Are you sure you want to ${decision} this correction? This decision is permanent.`
        )) return;

        button.disabled = true;
        button.textContent = 'Reviewing...';

        try {
          await AURUM.AdminAPI.reviewJudgingCorrection(
            caseId,
            decision,
            reviewReason.trim()
          );

          AURUM.showToast(
            `Judging correction ${decision}.`,
            'default'
          );

          await this.loadJudgingCorrections(list);
        } catch (error) {
          AURUM.showToast(
            error.message || 'Could not review this correction.',
            'error'
          );

          button.disabled = false;
          button.textContent =
            decision === 'approved' ? 'Approve correction' : 'Reject';
        }
      });
    });
  },

  /* --------------------------------------------------
     WORK DISPUTES
  -------------------------------------------------- */

  async loadWorkDisputes(list) {
    const data = await AURUM.WorkAPI.getAdminDisputes();
    const disputes = data.disputes || [];

    if (!disputes.length) {
      list.innerHTML = '<div class="admin-empty">No Work disputes found.</div>';
      return;
    }

    list.innerHTML = disputes.map(d => `
      <article class="admin-card">
        <div class="admin-card-top">
          <strong class="admin-card-user">${this.escapeHTML(d.category || 'Work dispute')}</strong>
          <span class="admin-card-flag-count">${this.escapeHTML(d.status)}</span>
        </div>

        <p class="admin-card-content">${this.escapeHTML(d.description)}</p>

        <div class="admin-card-meta">
          <span>Engagement: ${this.escapeHTML(d.engagement_id)}</span>
          <span>${this.escapeHTML(d.created_at)}</span>
        </div>

        <button class="btn btn-primary btn-sm"
          data-work-dispute-open="${this.escapeHTML(d.id)}">
          Review dispute
        </button>
      </article>
    `).join('');

    list.querySelectorAll('[data-work-dispute-open]').forEach(button => {
      button.addEventListener('click', () =>
        this.openWorkDispute(button.dataset.workDisputeOpen, list)
      );
    });
  },

  async openWorkDispute(disputeId, list) {
    list.innerHTML = this.skeletons(2);

    try {
      const data = await AURUM.WorkAPI.getAdminDispute(disputeId);
      const dispute = data.dispute;
      const messages = data.messages || [];

      list.innerHTML = `
        <article class="admin-card">
          <div class="admin-card-top">
            <strong class="admin-card-user">Work dispute details</strong>
            <span class="admin-card-flag-count">${this.escapeHTML(dispute.status)}</span>
          </div>

          <p><strong>Category:</strong> ${this.escapeHTML(dispute.category)}</p>
          <p class="admin-card-content">${this.escapeHTML(dispute.description)}</p>

          <div class="admin-card-meta">
            <span>Engagement: ${this.escapeHTML(dispute.engagement_id)}</span>
            <span>Currency: ${this.escapeHTML(dispute.currency || '')}</span>
          </div>

          ${dispute.resolution_summary ? `
            <div class="admin-card-content">
              <strong>Resolution</strong>
              <p>${this.escapeHTML(dispute.resolution_summary)}</p>
            </div>
          ` : ''}

          <h3>Dispute conversation</h3>

          <div class="admin-work-messages">
            ${messages.length ? messages.map(message => `
              <div class="admin-work-message">
                <strong>${this.escapeHTML(
                  message.author_type === 'platform_admin'
                    ? 'Platform Admin'
                    : message.display_name || message.username || 'Member'
                )}</strong>
                <p>${this.escapeHTML(message.message)}</p>
                <small>${this.escapeHTML(message.created_at)}</small>
              </div>
            `).join('') : '<p class="admin-empty">No messages yet.</p>'}
          </div>

          ${['open', 'under_review'].includes(dispute.status) ? `
            <form id="admin-work-dispute-message">
              <textarea class="input" name="message" minlength="2"
                maxlength="5000" required
                placeholder="Send an official admin message..."></textarea>
              <button class="btn btn-outline btn-sm" type="submit">
                Send admin message
              </button>
            </form>

            ${dispute.status === 'open' ? `
              <button class="btn btn-outline btn-sm"
                id="admin-work-dispute-review">
                Mark under review
              </button>
            ` : ''}

            <form id="admin-work-dispute-resolve">
              <textarea class="input" name="resolution_summary"
                minlength="10" maxlength="12000" required
                placeholder="Record the final resolution and reasoning..."></textarea>
              <button class="btn btn-primary btn-sm" type="submit">
                Resolve dispute
              </button>
            </form>
          ` : ''}

          <button class="btn btn-outline btn-sm"
            id="admin-work-disputes-back">
            Back to Work disputes
          </button>
        </article>
      `;

      document.getElementById('admin-work-disputes-back')
        ?.addEventListener('click', () => this.loadWorkDisputes(list));

      document.getElementById('admin-work-dispute-review')
        ?.addEventListener('click', async buttonEvent => {
          const button = buttonEvent.currentTarget;
          button.disabled = true;

          try {
            await AURUM.WorkAPI.markDisputeUnderReview(disputeId);
            AURUM.showToast('Dispute moved under review.', 'gold');
            await this.openWorkDispute(disputeId, list);
          } catch (error) {
            AURUM.showToast(error.message || 'Could not update dispute.', 'error');
            button.disabled = false;
          }
        });

      document.getElementById('admin-work-dispute-message')
        ?.addEventListener('submit', async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const button = form.querySelector('button[type="submit"]');
          const message = form.elements.message.value.trim();

          if (!message) return;

          button.disabled = true;

          try {
            await AURUM.WorkAPI.sendAdminDisputeMessage(disputeId, message);
            AURUM.showToast('Admin message sent.', 'gold');
            await this.openWorkDispute(disputeId, list);
          } catch (error) {
            AURUM.showToast(error.message || 'Could not send message.', 'error');
            button.disabled = false;
          }
        });

      document.getElementById('admin-work-dispute-resolve')
        ?.addEventListener('submit', async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const button = form.querySelector('button[type="submit"]');
          const summary = form.elements.resolution_summary.value.trim();

          if (!confirm(
            'Resolve this Work dispute? This records an administrative decision and does not transfer or release funds.'
          )) return;

          button.disabled = true;

          try {
            await AURUM.WorkAPI.resolveDispute(disputeId, summary);
            AURUM.showToast('Work dispute resolved.', 'gold');
            await this.openWorkDispute(disputeId, list);
          } catch (error) {
            AURUM.showToast(error.message || 'Could not resolve dispute.', 'error');
            button.disabled = false;
          }
        });

    } catch (error) {
      list.innerHTML = `
        <div class="admin-empty">
          ${this.escapeHTML(error.message || 'Could not load dispute.')}
        </div>
      `;
    }
  },

	
  /* --------------------------------------------------
     SHARED HELPERS
  -------------------------------------------------- */
  escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  },

  skeletons(count) {
    return Array(count).fill(`
      <div class="admin-card">
        <div class="skeleton" style="height:14px;width:40%;margin-bottom:8px;"></div>
        <div class="skeleton" style="height:14px;width:90%;margin-bottom:6px;"></div>
        <div class="skeleton" style="height:14px;width:70%;margin-bottom:12px;"></div>
        <div class="skeleton" style="height:32px;width:100%;border-radius:8px;"></div>
      </div>
    `).join('');
  },

  applyStyles() {
    if (document.getElementById('admin-styles')) return;
    const style = document.createElement('style');
    style.id = 'admin-styles';
    style.textContent = `
      #admin-overlay {
        display: none;
        flex-direction: column;
        position: fixed;
        inset: 0;
        background: var(--color-bg);
        z-index: 9500;
      }

      .admin-header {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-4);
        border-bottom: 1px solid var(--color-border);
        flex-shrink: 0;
      }

      .admin-back-btn {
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
      .admin-back-btn:hover { color: var(--color-text); }

      .admin-header-title {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--weight-light);
        letter-spacing: 0.08em;
        color: var(--color-text);
      }

      .admin-tabs {
        display: flex;
        gap: var(--space-2);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--color-border);
        overflow-x: auto;
        flex-shrink: 0;
      }

      .admin-tab {
        padding: var(--space-2) var(--space-3);
        font-size: var(--text-xs);
        font-weight: var(--weight-medium);
        letter-spacing: 0.04em;
        color: var(--color-text-muted);
        border-radius: var(--radius-md);
        transition: all var(--transition-base);
        cursor: pointer;
        background: none;
        border: none;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .admin-tab.active {
        color: var(--color-gold);
        background: var(--color-gold-glow);
      }

      .admin-scroll {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4);
      }

      .admin-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .admin-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-4);
        background: var(--color-surface);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
      }

      .admin-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .admin-card-user {
        font-size: var(--text-sm);
        font-weight: var(--weight-medium);
        color: var(--color-text);
      }

      .admin-card-flag-count,
      .admin-card-deadline {
        font-size: 10px;
        color: var(--color-danger);
        letter-spacing: 0.04em;
      }

      .admin-card-content {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        line-height: 1.5;
      }

      .admin-card-label {
        font-size: 10px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-text-dim);
      }

      .admin-card-appeal-reason p {
        font-size: var(--text-sm);
        color: var(--color-text);
        margin-top: 2px;
      }

      .admin-card-meta {
        display: flex;
        gap: var(--space-3);
        font-size: 10px;
        color: var(--color-text-dim);
      }

      .admin-card-evidence-link {
        font-size: var(--text-xs);
        color: var(--color-gold);
        text-decoration: underline;
      }

      .admin-card-actions {
        display: flex;
        gap: var(--space-2);
        margin-top: var(--space-2);
      }

      .admin-card-score-row {
        display: flex;
        gap: var(--space-2);
        align-items: center;
        margin-top: var(--space-2);
      }

      .admin-empty {
        padding: var(--space-8) var(--space-4);
        text-align: center;
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }
		
      .admin-work-messages {
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-height: 360px;
        overflow-y: auto;
        padding: 12px 0;
      }

      .admin-work-message {
        padding: 12px;
        background: var(--color-bg);
        border: 1px solid var(--color-border);
        border-radius: var(--radius-md);
      }

      .admin-work-message strong {
        color: var(--color-gold);
        font-size: 11px;
      }

      .admin-work-message p {
        color: var(--color-text);
        font-size: var(--text-sm);
        line-height: 1.5;
        margin: 6px 0;
        white-space: pre-wrap;
      }

      .admin-work-message small {
        color: var(--color-text-dim);
        font-size: 10px;
      }

      #admin-work-dispute-message,
      #admin-work-dispute-resolve {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin-top: 14px;
      }

	        .org-award-card {
        border: 1px solid rgba(201, 168, 76, 0.2);
      }

      .org-award-existing {
        margin-top: 22px;
      }

      .org-award-existing h4,
      .org-award-form h4 {
        margin: 0 0 14px;
        font-size: 14px;
      }

      .org-award-item {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 14px;
        padding: 14px 0;
        border-bottom: 1px solid var(--color-border);
      }

      .org-award-item p {
        margin: 6px 0;
        color: var(--color-text-muted);
        font-size: 13px;
        line-height: 1.6;
      }

      .org-award-item small {
        color: var(--color-gold);
        text-transform: capitalize;
      }

      .org-award-form {
        display: grid;
        gap: 12px;
        margin-top: 22px;
        padding: 18px;
        border: 1px solid rgba(201, 168, 76, 0.2);
        border-radius: 14px;
        background: rgba(201, 168, 76, 0.04);
      }

      .org-award-form label {
        display: grid;
        gap: 7px;
        font-size: 12px;
        font-weight: 600;
      }

      .org-award-form input,
      .org-award-form select,
      .org-award-form textarea {
        width: 100%;
        min-width: 0;
        padding: 12px;
        border: 1px solid var(--color-border);
        border-radius: 9px;
        background: var(--color-surface);
        color: var(--color-text);
        font: inherit;
      }

      .org-award-form textarea {
        resize: vertical;
      }

      @media (max-width: 600px) {
        .org-award-item {
          flex-direction: column;
        }
      }
    `;
    document.head.appendChild(style);
  },
};
