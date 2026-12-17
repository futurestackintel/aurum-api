/* ============================================================
   AURUM MARKETER PORTAL
============================================================ */

window.MarketerPage = {
  container: null,
  data: null,
  loading: false,

  escape(value) {
    const element = document.createElement('div');
    element.textContent = value == null ? '' : String(value);
    return element.innerHTML;
  },

  money(minor, currency, exponent = 2) {
    const amount = Number(minor || 0) / Math.pow(10, Number(exponent));

    try {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        minimumFractionDigits: Number(exponent),
        maximumFractionDigits: Number(exponent),
      }).format(amount);
    } catch {
      return `${currency} ${amount.toFixed(Number(exponent))}`;
    }
  },

  date(value) {
    if (!value) return '—';

    const parsed = new Date(value);

    return Number.isNaN(parsed.getTime())
      ? '—'
      : parsed.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
  },

  status(value) {
    const labels = {
      pending: 'Awaiting review',
      approved: 'Approved',
      rejected: 'Not approved',
      active: 'Active',
      suspended: 'Suspended',
      requested: 'Requested',
      paid: 'Paid',
      eligible: 'Eligible',
      reversed: 'Reversed',
      cancelled: 'Cancelled',
    };

    return labels[value] || value || 'Unknown';
  },

  async init(containerId = 'view-marketer') {
    this.container = document.getElementById(containerId);

    if (!this.container) return;

    this.renderLoading();

    try {
      this.data = await AURUM.MarketerAPI.dashboard();
      this.render();
    } catch (error) {
      this.container.innerHTML = `
        <section class="mk-page">
          <button class="btn btn-ghost btn-sm"
            onclick="App.navigate('dashboard')">
            ← Back to Profile
          </button>

          <div class="mk-card">
            <h2>Unable to load Marketer Portal</h2>
            <p>${this.escape(error.message)}</p>
            <button class="btn btn-primary"
              onclick="MarketerPage.init()">
              Try again
            </button>
          </div>
        </section>
      `;
    }
  },

  renderLoading() {
    this.container.innerHTML = `
      <section class="mk-page">
        <div class="mk-card">
          <div class="mk-muted">Loading your Marketer Portal...</div>
        </div>
      </section>
    `;
  },

  render() {
    const data = this.data || {};
    const application = data.application;
    const marketer = data.marketer;

    this.addStyles();

    this.container.innerHTML = `
      <section class="mk-page">

        <header class="mk-header">
          <div>
            <div class="mk-eyebrow">AURUM PARTNER PROGRAMME</div>
            <h1>Marketer Portal</h1>
            <p>
              Grow the AURUM community and earn commissions
              from successful first-time deposits.
            </p>
          </div>

          <button class="btn btn-ghost btn-sm"
            onclick="App.navigate('dashboard')">
            ← Profile
          </button>
        </header>

        ${this.renderReferral(data)}

        ${
          marketer?.status === 'active'
            ? this.renderDashboard(data)
            : this.renderApplication(application)
        }

      </section>
    `;

    this.bindEvents();
  },

  renderReferral(data) {
    const link = data.referral_link || '';

    return `
      <section class="mk-card mk-referral">
        <div>
          <div class="mk-eyebrow">YOUR REFERRAL LINK</div>
          <h2>Invite people to AURUM</h2>
          <p class="mk-muted">
            Your referral link is available whether or not
            you have been approved as a marketer.
          </p>
        </div>

        <div class="mk-link-row">
          <input id="mk-referral-link"
            readonly
            value="${this.escape(link)}"
            aria-label="Your referral link">

          <button class="btn btn-primary"
            id="mk-copy-link"
            ${link ? '' : 'disabled'}>
            Copy link
          </button>
        </div>
      </section>
    `;
  },

  renderApplication(application) {
    if (application?.status === 'pending') {
      return `
        <section class="mk-card">
          <div class="mk-status pending">
            APPLICATION UNDER REVIEW
          </div>

          <h2>Your application is being reviewed</h2>

          <p class="mk-muted">
            Thank you for your interest in becoming an
            AURUM marketer. You will be able to access the
            commission dashboard after approval.
          </p>

          <p class="mk-small">
            Submitted: ${this.date(application.created_at)}
          </p>
        </section>
      `;
    }

    if (application?.status === 'approved') {
      return `
        <section class="mk-card">
          <div class="mk-status approved">APPLICATION APPROVED</div>
          <h2>Your marketer account is being activated</h2>
          <p class="mk-muted">
            Refresh this page shortly to access your dashboard.
          </p>
          <button class="btn btn-primary"
            onclick="MarketerPage.init()">
            Refresh
          </button>
        </section>
      `;
    }

    return `
      <section class="mk-card">
        <div class="mk-eyebrow">BECOME AN AURUM MARKETER</div>
        <h2>Apply to earn referral commissions</h2>

        <p class="mk-muted">
          Tell us how you plan to introduce people to AURUM.
          Applications are reviewed by the AURUM team.
        </p>

        ${
          application?.status === 'rejected'
            ? `
              <div class="mk-notice">
                Previous application: Not approved.
                ${application.review_note
                  ? `<br><br>Review note: ${this.escape(application.review_note)}`
                  : ''}
              </div>
            `
            : ''
        }

        <form id="mk-application-form">

          <label class="mk-label" for="mk-channels">
            Where will you promote AURUM?
          </label>

          <input class="mk-input"
            id="mk-channels"
            placeholder="WhatsApp, Instagram, YouTube..."
            required>

          <label class="mk-label" for="mk-audience">
            Describe your audience
          </label>

          <textarea class="mk-input"
            id="mk-audience"
            rows="4"
            minlength="20"
            maxlength="1500"
            required
            placeholder="Who do you reach, and why would they be interested in AURUM?"></textarea>

          <label class="mk-label" for="mk-note">
            Additional information (optional)
          </label>

          <textarea class="mk-input"
            id="mk-note"
            rows="3"
            maxlength="1500"
            placeholder="Tell us anything else that supports your application."></textarea>

          <button class="btn btn-primary"
            id="mk-submit-application"
            type="submit">
            Submit application
          </button>

          <p class="mk-small">
            Submission does not guarantee approval.
          </p>

        </form>
      </section>
    `;
  },

  renderDashboard(data) {
    const totals = data.currency_totals || [];
    const settings = data.payout_settings || [];
    const commissions = data.commissions || [];
    const payouts = data.payouts || [];

    return `
      <section class="mk-card">
        <div class="mk-dashboard-heading">
          <div>
            <div class="mk-eyebrow">MARKETER ACCOUNT</div>
            <h2>Your performance</h2>
          </div>
          <span class="mk-status approved">ACTIVE</span>
        </div>

        <p class="mk-muted">
          Commission is earned on the first successful deposit
          made by each person referred through your link.
        </p>
      </section>

      <section class="mk-section">
        <h2>Commission balances</h2>

        ${
          totals.length
            ? `
              <div class="mk-balance-grid">
                ${totals.map(total => {
                  const setting = settings.find(
                    item => item.currency_code === total.currency_code
                  );

                  const exponent = setting?.minor_unit_exponent ?? 2;

                  return `
                    <article class="mk-balance-card">
                      <div class="mk-eyebrow">${this.escape(total.currency_code)}</div>

                      <div class="mk-balance-amount">
                        ${this.money(
                          total.eligible_minor,
                          total.currency_code,
                          exponent
                        )}
                      </div>

                      <div class="mk-muted">Eligible balance</div>

                      <div class="mk-small">
                        Paid:
                        ${this.money(
                          total.paid_minor,
                          total.currency_code,
                          exponent
                        )}
                      </div>

                      ${
                        setting
                          ? `
                            <div class="mk-small">
                              Minimum payout:
                              ${this.money(
                                setting.minimum_payout_minor,
                                total.currency_code,
                                exponent
                              )}
                            </div>

                            <button
                              class="btn btn-primary mk-payout-button"
                              data-payout-currency="${this.escape(total.currency_code)}"
                              ${
                                Number(total.eligible_minor) <
                                Number(setting.minimum_payout_minor)
                                  ? 'disabled'
                                  : ''
                              }>
                              Request payout
                            </button>
                          `
                          : `
                            <div class="mk-small">
                              Payouts are not currently enabled
                              for this currency.
                            </div>
                          `
                      }
                    </article>
                  `;
                }).join('')}
              </div>
            `
            : `
              <div class="mk-card">
                <p class="mk-muted">
                  Your commission balances will appear here
                  when qualifying deposits are recorded.
                </p>
              </div>
            `
        }
      </section>

      <section class="mk-section">
        <h2>Commission history</h2>

        <div class="mk-card mk-table-wrap">
          ${
            commissions.length
              ? `
                <table class="mk-table">
                  <thead>
                    <tr>
                      <th>Currency</th>
                      <th>Deposit</th>
                      <th>Commission</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${commissions.map(item => `
                      <tr>
                        <td>${this.escape(item.currency_code)}</td>
                        <td>${this.money(
                          item.deposit_amount_minor,
                          item.currency_code,
                          item.minor_unit_exponent
                        )}</td>
                        <td>${this.money(
                          item.commission_amount_minor,
                          item.currency_code,
                          item.minor_unit_exponent
                        )}</td>
                        <td>${this.escape(this.status(item.status))}</td>
                        <td>${this.date(item.created_at)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              `
              : `<p class="mk-muted">No commissions recorded yet.</p>`
          }
        </div>
      </section>

      <section class="mk-section">
        <h2>Payout requests</h2>

        <div class="mk-card mk-table-wrap">
          ${
            payouts.length
              ? `
                <table class="mk-table">
                  <thead>
                    <tr>
                      <th>Currency</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Requested</th>
                      <th>Payment deadline</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${payouts.map(item => {
                      const setting = settings.find(
                        entry => entry.currency_code === item.currency_code
                      );

                      return `
                        <tr>
                          <td>${this.escape(item.currency_code)}</td>
                          <td>${this.money(
                            item.amount_minor,
                            item.currency_code,
                            setting?.minor_unit_exponent ?? 2
                          )}</td>
                          <td>${this.escape(this.status(item.status))}</td>
                          <td>${this.date(item.requested_at)}</td>
                          <td>${this.date(item.payment_due_at)}</td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              `
              : `<p class="mk-muted">No payout requests yet.</p>`
          }
        </div>

        <p class="mk-small">
          AURUM's stated commitment is to communicate payment
          within seven days of a payout request.
        </p>
      </section>
    `;
  },

  bindEvents() {
    document.getElementById('mk-copy-link')
      ?.addEventListener('click', async () => {
        const input = document.getElementById('mk-referral-link');

        if (!input?.value) return;

        try {
          await navigator.clipboard.writeText(input.value);
          AURUM.showToast('Referral link copied.', 'success');
        } catch {
          input.select();
          AURUM.showToast(
            'Select and copy your referral link.',
            'error'
          );
        }
      });

    document.getElementById('mk-application-form')
      ?.addEventListener('submit', event => {
        event.preventDefault();
        this.submitApplication(event.currentTarget);
      });

    this.container.querySelectorAll('[data-payout-currency]')
      .forEach(button => {
        button.addEventListener('click', () => {
          this.requestPayout(button);
        });
      });
  },

  async submitApplication(form) {
    const button = form.querySelector('#mk-submit-application');

    const channels = document.getElementById('mk-channels')
      .value.split(',')
      .map(value => value.trim())
      .filter(Boolean);

    const audience = document.getElementById('mk-audience').value.trim();
    const note = document.getElementById('mk-note').value.trim();

    if (!channels.length || audience.length < 20) {
      AURUM.showToast(
        'Enter at least one promotion channel and an audience description of at least 20 characters.',
        'error'
      );
      return;
    }

    button.disabled = true;
    button.textContent = 'Submitting...';

    try {
      await AURUM.MarketerAPI.apply({
        promotion_channels: channels,
        audience_description: audience,
        application_note: note,
      });

      AURUM.showToast(
        'Your marketer application has been submitted.',
        'success'
      );

      await this.init();
    } catch (error) {
      AURUM.showToast(error.message, 'error');
      button.disabled = false;
      button.textContent = 'Submit application';
    }
  },

  async requestPayout(button) {
    const currency = button.dataset.payoutCurrency;

    if (!currency) return;

    const confirmed = confirm(
      `Submit a payout request for all currently eligible ${currency} commissions?`
    );

    if (!confirmed) return;

    button.disabled = true;
    button.textContent = 'Submitting...';

    try {
      const result = await AURUM.MarketerAPI.requestPayout(currency);

      AURUM.showToast(
        result.message || 'Payout request submitted.',
        'success',
        6000
      );

      await this.init();
    } catch (error) {
      AURUM.showToast(error.message, 'error');
      button.disabled = false;
      button.textContent = 'Request payout';
    }
  },

  addStyles() {
    if (document.getElementById('marketer-page-styles')) return;

    const style = document.createElement('style');
    style.id = 'marketer-page-styles';

    style.textContent = `
      .mk-page {
        width: min(100%, 1100px);
        margin: 0 auto;
        padding: 24px 18px 80px;
        color: var(--color-text, #f5f5f5);
      }

      .mk-header,
      .mk-dashboard-heading {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 18px;
        flex-wrap: wrap;
      }

      .mk-header { margin-bottom: 26px; }

      .mk-header h1 {
        font-size: clamp(28px, 5vw, 40px);
        margin: 8px 0;
      }

      .mk-header p,
      .mk-muted {
        color: var(--color-text-muted, #aaa);
        line-height: 1.65;
      }

      .mk-eyebrow {
        color: var(--color-gold, #d8b85c);
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 1.6px;
      }

      .mk-card {
        background: var(--color-surface, #171717);
        border: 1px solid var(--color-border, rgba(255,255,255,.09));
        border-radius: 18px;
        padding: 22px;
        margin-bottom: 20px;
      }

      .mk-card h2,
      .mk-section h2 {
        margin: 9px 0 12px;
        font-size: 21px;
      }

      .mk-link-row {
        display: flex;
        gap: 10px;
        margin-top: 18px;
      }

      .mk-link-row input,
      .mk-input {
        width: 100%;
        min-width: 0;
        background: var(--color-surface-2, #222);
        color: var(--color-text, #fff);
        border: 1px solid var(--color-border, #444);
        border-radius: 10px;
        padding: 13px;
        font: inherit;
      }

      .mk-label {
        display: block;
        margin: 18px 0 8px;
        font-weight: 700;
        font-size: 13px;
      }

      .mk-input { display: block; resize: vertical; }

      .mk-status {
        display: inline-flex;
        padding: 7px 11px;
        border-radius: 30px;
        font-size: 10px;
        font-weight: 800;
        letter-spacing: .7px;
      }

      .mk-status.pending {
        color: #e6c56b;
        background: rgba(230,197,107,.12);
      }

      .mk-status.approved {
        color: #69d6a0;
        background: rgba(105,214,160,.12);
      }

      .mk-notice {
        padding: 14px;
        margin: 16px 0;
        border-radius: 10px;
        background: rgba(230,197,107,.08);
        color: var(--color-text-muted, #ccc);
        line-height: 1.6;
      }

      .mk-section { margin-top: 30px; }

      .mk-balance-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 14px;
      }

      .mk-balance-card {
        background: var(--color-surface, #171717);
        border: 1px solid var(--color-border, rgba(255,255,255,.09));
        border-radius: 16px;
        padding: 19px;
        min-width: 0;
      }

      .mk-balance-amount {
        font-size: 27px;
        font-weight: 800;
        margin: 12px 0 5px;
        overflow-wrap: anywhere;
      }

      .mk-small {
        color: var(--color-text-muted, #999);
        font-size: 12px;
        line-height: 1.6;
        margin-top: 10px;
      }

      .mk-payout-button {
        width: 100%;
        margin-top: 16px;
      }

      .mk-table-wrap { overflow-x: auto; }

      .mk-table {
        width: 100%;
        border-collapse: collapse;
        min-width: 620px;
        font-size: 13px;
      }

      .mk-table th,
      .mk-table td {
        padding: 13px 12px;
        text-align: left;
        border-bottom: 1px solid var(--color-border, #333);
        white-space: nowrap;
      }

      .mk-table th {
        color: var(--color-text-muted, #aaa);
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: .6px;
      }

      @media(max-width: 600px) {
        .mk-page { padding: 18px 12px 70px; }
        .mk-card { padding: 17px; }
        .mk-link-row { flex-direction: column; }
        .mk-link-row button { width: 100%; }
      }
    `;

    document.head.appendChild(style);
  },
};
