// ============================================================
// AURUM Payment Service
// Provider-independent payment orchestration.
// NGN: Paystack
// USD, GHS, KES, ZAR: Flutterwave
// ============================================================

import { PaystackAdapter } from './paystackAdapter.js';
import { FlutterwaveAdapter } from './flutterwaveAdapter.js';

const PROVIDER_BY_CURRENCY = Object.freeze({
NGN: 'paystack',
USD: 'flutterwave',
GHS: 'flutterwave',
KES: 'flutterwave',
ZAR: 'flutterwave',
});

export class PaymentService {
constructor(env, options = {}) {
this.env = env;

this.adapters = options.adapters || {
  paystack: new PaystackAdapter(env.PAYSTACK_SECRET_KEY),
  flutterwave: new FlutterwaveAdapter(env.FLUTTERWAVE_SECRET_KEY),
};

this.defaultProvider = 'paystack';
this.currency = 'NGN';

// Legacy compatibility only.
this.PLATFORM_FEE_PERCENT = 0.02;
this.usdToNgnRate = null;

}

getProvider(providerName = this.defaultProvider) {
const provider = this.adapters[providerName];

if (!provider) {
  throw new Error(`Unsupported payment provider: ${providerName}`);
}

return provider;

}

getProviderForCurrency(currencyCode) {
const currency = String(currencyCode || '').toUpperCase();
const providerName = PROVIDER_BY_CURRENCY[currency];

if (!providerName) {
  throw new Error(`No payment provider configured for ${currency}`);
}

return providerName;

}

assertCurrencySupported(currencyCode, operationType, providerName = null) {
const currency = String(currencyCode || '').toUpperCase();

if (!['deposit', 'withdrawal'].includes(operationType)) {
  throw new Error('Invalid payment operation type');
}

const selectedProvider =
  providerName || this.getProviderForCurrency(currency);

if (selectedProvider !== this.getProviderForCurrency(currency)) {
  throw new Error(
    `${currency} must use ${this.getProviderForCurrency(currency)}`
  );
}

this.getProvider(selectedProvider);

const envKey = selectedProvider === 'paystack'
  ? `PAYSTACK_${operationType.toUpperCase()}_CURRENCIES`
  : `FLUTTERWAVE_${operationType.toUpperCase()}_CURRENCIES`;

const defaultCurrencies = selectedProvider === 'paystack'
  ? 'NGN'
  : 'USD,GHS,KES,ZAR';

const configured = this.env?.[envKey];

const allowedCurrencies = (
  typeof configured === 'string' && configured.trim()
    ? configured
    : defaultCurrencies
)
  .split(',')
  .map(value => value.trim().toUpperCase())
  .filter(Boolean);

if (!allowedCurrencies.includes(currency)) {
  throw new Error(
    `${selectedProvider} ${operationType} is not enabled for ${currency}`
  );
}

return true;

}

async initializePayment({
provider,
email,
amountMinor,
currencyCode,
reference,
callbackUrl,
metadata,
}) {
return this.getProvider(provider).initializePayment({
email,
amountMinor,
currencyCode,
reference,
callbackUrl,
metadata,
});
}

async verifyPayment(reference, provider) {
return this.getProvider(provider).verifyPayment(reference);
}

async createTransfer({
  provider,
  amountMinor,
  currencyCode,
  recipientCode,
  recipientDetails,
  reference,
  reason,
}) {
  return this.getProvider(provider).createTransfer({
    amountMinor,
    currencyCode,
    recipientCode,
    recipientDetails,
    reference,
    reason,
  });
}
async verifyTransfer(reference, provider) {
return this.getProvider(provider).verifyTransfer(reference);
}

toChargeAmount(amount) {
return amount;
}

async createCustomer({ email, firstName, lastName, userId }) {
const provider = this.getProvider();

if (typeof provider.createCustomer !== 'function') {
  throw new Error('Selected provider does not support customer creation');
}

return provider.createCustomer({
  email,
  first_name: firstName,
  last_name: lastName,
  metadata: { aurum_user_id: userId },
});

}

async initializeWalletDeposit({
email,
amount,
userId,
callbackUrl,
}) {
const reference = `wallet_${userId}_${Date.now()}`;

const result = await this.getProvider().initializePayment({
  email,
  amountMinor: Math.round(amount * 100),
  currencyCode: this.currency,
  reference,
  callbackUrl,
  metadata: {
    type: 'wallet_deposit',
    user_id: userId,
    reference,
  },
});

return {
  authorization_url: result.authorizationUrl,
  reference: result.reference || reference,
};

}

async createTransferRecipient({
  provider,
  name,
  account_number,
  bank_code,
  bank_name,
  currency,
}) {
  const selectedProvider = this.getProvider(provider);

  if (typeof selectedProvider.createTransferRecipient !== 'function') {
    throw new Error('Selected provider does not support transfer recipients');
  }

  return selectedProvider.createTransferRecipient({
    name,
    account_number,
    bank_code,
    bank_name,
    currency,
  });
}
	
async initiateWithdrawal({
amount,
recipientCode,
userId,
}) {
const provider = this.getProvider();

if (typeof provider.createTransfer !== 'function') {
  throw new Error('Selected provider does not support transfers');
}

if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
  throw new Error('Withdrawal amount must be positive');
}

return provider.createTransfer({
  amountMinor: Math.round(amount * 100),
  currencyCode: this.currency,
  recipientCode,
  reference: `withdrawal_${userId}_${Date.now()}`,
  reason: `AURUM wallet withdrawal for user ${userId}`,
});

}

async initializeSubscriptionPayment({
email,
amount,
tier,
userId,
callbackUrl,
}) {
const reference = `sub_${tier}_${userId}_${Date.now()}`;

const result = await this.getProvider().initializePayment({
  email,
  amountMinor: Math.round(amount * 100),
  currencyCode: this.currency,
  reference,
  callbackUrl,
  metadata: {
    type: 'subscription',
    tier,
    user_id: userId,
    reference,
  },
});

return {
  authorization_url: result.authorizationUrl,
  reference: result.reference || reference,
  tier,
};

}

async initializeChallengePayment({
email,
amount,
challengeId,
userId,
callbackUrl,
}) {
const reference = `challenge_${userId}_${challengeId}_${Date.now()}`;

const result = await this.getProvider().initializePayment({
  email,
  amountMinor: Math.round(amount * 100),
  currencyCode: this.currency,
  reference,
  callbackUrl,
  metadata: {
    type: 'challenge_entry',
    challenge_id: challengeId,
    user_id: userId,
    reference,
  },
});

return {
  authorization_url: result.authorizationUrl,
  reference: result.reference || reference,
};

}

async payoutWinner({ amount, recipientCode, challengeId }) {
return this.initiateWithdrawal({
amount,
recipientCode,
userId: `challenge_${challengeId}`,
});
}

calculateFee(amount) {
return Number((amount * 0.02).toFixed(2));
}

getSubscriptionPlans() {
return {
contender: 'PLN_pro_contender',
sovereign: 'PLN_sovereign',
};
}
}
