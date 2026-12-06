import {
  assertSafeMinorUnits,
  validateCurrencyCode,
  fromMinorUnits,
  toMinorUnits,
} from './money.js';

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} is required`);
  }

  return value.trim();
}

export class FlutterwaveAdapter {
  constructor(secretKey) {
    this.secretKey = requireText(
      secretKey,
      'Flutterwave secret key'
    );

    this.providerName = 'flutterwave';
    this.baseUrl = 'https://api.flutterwave.com/v3';
  }

  async request(method, path, body = null) {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const raw = await response.text();

    let result;

    try {
      result = raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error(
        `Flutterwave returned invalid JSON (HTTP ${response.status})`
      );
    }

    if (
      !response.ok ||
      result?.status !== 'success'
    ) {
      throw new Error(
        result?.message ||
        `Flutterwave request failed (HTTP ${response.status})`
      );
    }

    return result.data;
  }

  async initializePayment({
    email,
    amountMinor,
    currencyCode,
    reference,
    callbackUrl,
    metadata = {},
  }) {
    email = requireText(email, 'Customer email');
    reference = requireText(reference, 'Payment reference');
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    const data = await this.request('POST', '/payments', {
      tx_ref: reference,
      amount: fromMinorUnits(amountMinor, 2),
      currency: currencyCode,
      redirect_url: callbackUrl,
      customer: { email },
      meta: metadata,
      customizations: {
        title: 'AURUM Wallet',
        description: 'Wallet funding',
      },
    });

    if (!data?.link) {
      throw new Error(
        'Flutterwave did not return a checkout URL'
      );
    }

    return {
      provider: this.providerName,
      reference,
      authorizationUrl: data.link,
      amountMinor,
      currencyCode,
      status: 'pending',
    };
  }

  async verifyPayment(reference) {
    reference = requireText(reference, 'Payment reference');

    const data = await this.request(
      'GET',
      `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`
    );

    const currencyCode = validateCurrencyCode(data.currency);

    return {
      provider: this.providerName,
      reference: data.tx_ref,
      providerReference: data.id
        ? String(data.id)
        : null,
      amountMinor: toMinorUnits(
        String(data.amount),
        2
      ),
      currencyCode,
      status: data.status === 'successful'
        ? 'success'
        : data.status,
      paidAt: data.created_at || null,
      metadata: data.meta || {},
    };
  }

    async createTransferRecipient({
    name,
    account_number,
    bank_code,
    bank_name,
    currency,
  }) {
    const data = await this.request('POST', '/beneficiaries', {
      beneficiary_name: requireText(name, 'Beneficiary name'),
      account_number: requireText(account_number, 'Account number'),
      account_bank: requireText(bank_code, 'Bank code'),
      bank_name: bank_name ? requireText(bank_name, 'Bank name') : undefined,
      currency: validateCurrencyCode(currency),
    });

    return {
      recipient_code: String(data.id),
      recipient_id: data.id,
    };
  }

  
  
  async createTransfer({
    amountMinor,
    currencyCode,
    recipientCode,
    recipientDetails = {},
    reference,
    reason,
  }) {
    assertSafeMinorUnits(amountMinor);

    const details = recipientDetails || {};
    const currency = validateCurrencyCode(currencyCode);

    const body = {
      beneficiary: Number(recipientCode),
      account_bank: requireText(
        details.bank_code,
        'Recipient bank code'
      ),
      account_number: requireText(
        details.account_number,
        'Recipient account number'
      ),
      beneficiary_name: requireText(
        details.account_name,
        'Beneficiary name'
      ),
      amount: fromMinorUnits(amountMinor, 2),
      currency,
      reference: requireText(reference, 'Transfer reference'),
      narration: requireText(reason, 'Transfer narration'),
    };

    if (currency === 'USD' || currency === 'ZAR') {
      const meta = {
        first_name: requireText(
          details.first_name,
          'Beneficiary first name'
        ),
        last_name: requireText(
          details.last_name,
          'Beneficiary last name'
        ),
        mobile_number: requireText(
          details.mobile_number,
          'Beneficiary mobile number'
        ),
        beneficiary_mobile_number: requireText(
          details.mobile_number,
          'Beneficiary mobile number'
        ),
      };

      if (currency === 'ZAR') {
        meta.email = requireText(
          details.email,
          'Beneficiary email'
        );
        meta.recipient_address = requireText(
          details.recipient_address,
          'Beneficiary residential address'
        );
      }

      if (currency === 'USD') {
        meta.sender = requireText(
          details.account_name,
          'Sender full name'
        );
        meta.sender_address = requireText(
          details.sender_address,
          'Sender residential address'
        );
        meta.sender_city = requireText(
          details.sender_city,
          'Sender city'
        );
        meta.sender_country = requireText(
          details.sender_country,
          'Sender country'
        );
        meta.sender_id_number = requireText(
          details.sender_id_number,
          'Sender identification number'
        );
        meta.sender_id_type = requireText(
          details.sender_id_type,
          'Sender identification type'
        );
      }

      body.meta = [meta];
    }

    const data = await this.request('POST', '/transfers', body);

    return {
      provider: this.providerName,
      reference: data.reference || reference,
      transferCode: String(data.id),
      amountMinor: toMinorUnits(String(data.amount), 2),
      currencyCode: validateCurrencyCode(data.currency),
      status: data.status || 'NEW',
    };
  }

    async verifyTransfer(transferId) {
    transferId = requireText(transferId, 'Flutterwave transfer ID');

    if (!/^\d+$/.test(transferId)) {
      throw new Error('Flutterwave transfer ID must be numeric');
    }

    const data = await this.request(
      'GET',
      `/transfers/${encodeURIComponent(transferId)}`
    );

    const providerStatus = String(data.status || '').toLowerCase();

    const statusMap = {
      successful: 'success',
      success: 'success',
      failed: 'failed',
      reversed: 'reversed',
      new: 'pending',
      pending: 'pending',
      processing: 'pending',
    };

    return {
      provider: this.providerName,
      reference: data.reference,
      transferCode: String(data.id),
      amountMinor: toMinorUnits(String(data.amount), 2),
      currencyCode: validateCurrencyCode(data.currency),
      status: statusMap[providerStatus] || providerStatus,
      completedAt: data.complete_message || null,
    };
  }
}
