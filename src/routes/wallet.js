// ============================================================
// AURUM Wallet Routes
// POST /api/wallet/deposit
// POST /api/wallet/deposit/confirm
// GET  /api/wallet/balance
// POST /api/wallet/withdraw
// POST /api/wallet/currency
// GET  /api/wallet/transactions
// POST /api/wallet/bank-details   ← NEW (Fix 2)
// GET  /api/wallet/bank-details   ← NEW (Fix 2)
// POST /api/admin/wallet/migrate
// ============================================================
import { AccountProvisioningService } from "../services/accountProvisioning.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { PaymentService } from "../services/payments.js";
import { DepositService } from "../services/deposits.js";
import { WithdrawalService } from "../services/withdrawals.js";
import {
  encryptBankAccountNumber,
  decryptBankAccountNumber,
  encryptPayoutDetails,
  decryptPayoutDetails,
} from "../services/bankDetailsCrypto.js";
// ── Helpers ──────────────────────────────────────────────────

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function getLedgerWalletAccounts(userId, db) {
  const currencies = await db.prepare(`
    SELECT currency_code, minor_unit_exponent
    FROM financial_currencies
    WHERE is_enabled = 1
    ORDER BY currency_code
  `).all();

  const provisioning = new AccountProvisioningService(db);
  const accounts = [];

  for (const currency of currencies.results || []) {
    const provisioned = await provisioning.provisionUserAccounts(
      userId,
      currency.currency_code
    );

    const available = provisioned.accounts.find(
      account => account.account_code ===
        `USER:AVAILABLE:${userId}:${currency.currency_code}`
    );

    const held = provisioned.accounts.find(
      account => account.account_code ===
        `USER:HELD:${userId}:${currency.currency_code}`
    );

    if (!available || !held) {
      throw new Error(
        `Wallet ledger accounts missing for ${currency.currency_code}`
      );
    }

    accounts.push({
      currency_code: currency.currency_code,
      minor_unit_exponent: currency.minor_unit_exponent,
      available_account_id: available.id,
      held_account_id: held.id,
    });
  }

  return accounts;
}

// ── Route Handler ─────────────────────────────────────────────

export async function handleWalletRoutes(pathname, request, env) {

    // ── POST /api/wallet/deposit ────────────────────────────────
  if (pathname === "/api/wallet/deposit" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const body = await request.json();

      const user = await env.DB
        .prepare(`SELECT id, email FROM users WHERE clerk_id = ?`)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const idempotencyKey = request.headers.get("Idempotency-Key");

      if (!idempotencyKey) {
        return json({ error: "Idempotency-Key header required" }, 400);
      }

      const deposits = new DepositService(env);

      const result = await deposits.initializeDeposit({
        userId: user.id,
        email: user.email,
        amountMinor: body.amount_minor,
        currencyCode: body.currency_code,
        idempotencyKey,
        callbackUrl: env.WALLET_DEPOSIT_CALLBACK_URL,
        requestId: request.headers.get("cf-ray"),
      });

      return json({
        operation_id: result.operationId,
        authorization_url: result.authorizationUrl,
        reference: result.reference,
        status: result.status,
      });
    } catch (err) {
      console.error("Wallet deposit initialization error:", err);

      return json({
        error: "Unable to initialize deposit.",
      }, 400);
    }
	}

  // ── POST /api/wallet/deposit/confirm ───────────────────────
  // ── POST /api/wallet/deposit/confirm ───────────────────────
  if (pathname === "/api/wallet/deposit/confirm" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const body = await request.json();

      if (!body.reference) {
        return json({ error: "reference required" }, 400);
      }

      const user = await env.DB
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const deposits = new DepositService(env);

      const result = await deposits.confirmDeposit({
        userId: user.id,
        reference: body.reference,
        requestId: request.headers.get("cf-ray"),
      });

      return json(result);
    } catch (err) {
      console.error("Wallet deposit confirmation error:", err);

      return json({
        error: "Unable to confirm deposit. Please try again.",
      }, 400);
    }
  }

	  // ── GET /api/wallet/account ──────────────────────────────────
  if (pathname === "/api/wallet/account" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const user = await env.DB
        .prepare(`
          SELECT id, email, username, display_name
          FROM users
          WHERE clerk_id = ?
        `)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const wallet = await env.DB
        .prepare(`
          SELECT currency_preference
          FROM wallets
          WHERE user_id = ?
        `)
        .bind(user.id)
        .first();

      const currencies = await env.DB.prepare(`
        SELECT currency_code, minor_unit_exponent
        FROM financial_currencies
        WHERE is_enabled = 1
        ORDER BY currency_code
      `).all();

      const accounts = await getLedgerWalletAccounts(user.id, env.DB);

      return json({
        account: {
          user_id: user.id,
          email: user.email,
          username: user.username,
          display_name: user.display_name,
          currency_preference: wallet?.currency_preference || "NGN",
        },
        supported_wallet_currencies: currencies.results || [],
        accounts: accounts.map(account => ({
          currency_code: account.currency_code,
          minor_unit_exponent: account.minor_unit_exponent,
        })),
        source: "ledger",
      });
    } catch (err) {
      console.error("Wallet account information error:", err);
      return json({
        error: "Unable to fetch wallet account information.",
      }, 500);
    }
  }
	
    // ── GET /api/wallet/balance ─────────────────────────────────
  if (pathname === "/api/wallet/balance" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const user = await env.DB
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const accounts = await getLedgerWalletAccounts(user.id, env.DB);
      const balances = [];

      for (const account of accounts) {
        const result = await env.DB.prepare(`
          SELECT
            COALESCE(SUM(
              CASE
                WHEN le.account_id = ?
                  AND le.entry_side = 'credit'
                THEN le.amount_minor
                WHEN le.account_id = ?
                  AND le.entry_side = 'debit'
                THEN -le.amount_minor
                ELSE 0
              END
            ), 0) AS available_minor,

            COALESCE(SUM(
              CASE
                WHEN le.account_id = ?
                  AND le.entry_side = 'credit'
                THEN le.amount_minor
                WHEN le.account_id = ?
                  AND le.entry_side = 'debit'
                THEN -le.amount_minor
                ELSE 0
              END
            ), 0) AS held_minor

          FROM ledger_entries le
          JOIN ledger_transactions lt
            ON lt.id = le.transaction_id
          WHERE lt.status = 'posted'
            AND le.account_id IN (?, ?)
        `).bind(
          account.available_account_id,
          account.available_account_id,
          account.held_account_id,
          account.held_account_id,
          account.available_account_id,
          account.held_account_id
        ).first();

        const availableMinor = Number(result?.available_minor || 0);
        const heldMinor = Number(result?.held_minor || 0);

        balances.push({
          currency_code: account.currency_code,
          minor_unit_exponent: account.minor_unit_exponent,
          available_minor: availableMinor,
          held_minor: heldMinor,
          total_minor: availableMinor + heldMinor,
        });
      }

      return json({
        balances,
        source: "ledger",
      });
    } catch (err) {
      console.error("Wallet ledger balance error:", err);
      return json({
        error: "Unable to fetch wallet balances.",
      }, 500);
    }
  }

    // ── POST /api/wallet/withdraw ───────────────────────────────
  if (pathname === "/api/wallet/withdraw" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const body = await request.json();

      const idempotencyKey = request.headers.get("Idempotency-Key");

      if (!idempotencyKey) {
        return json({
          error: "Idempotency-Key header required",
        }, 400);
      }

      const user = await env.DB
        .prepare(`
          SELECT id
          FROM users
          WHERE clerk_id = ?
        `)
        .bind(auth.id)
        .first();

      if (!user) {
        return json({ error: "User not found" }, 404);
      }

            // Withdrawals must use the saved account for the exact
      // settlement currency. Never accept payout details from
      // the withdrawal request itself.
      const currencyCode = String(body.currency_code || '')
        .trim()
        .toUpperCase();

      let bankDetails = await env.DB
        .prepare(`
          SELECT
            currency_code,
            country_code,
            bank_name,
            bank_code,
            account_name,
            account_number_ciphertext,
            account_number_iv,
            recipient_details_ciphertext,
            recipient_details_iv
          FROM user_payout_accounts
          WHERE user_id = ?
            AND currency_code = ?
            AND is_active = 1
        `)
        .bind(user.id, currencyCode)
        .first();

      // Compatibility fallback for an older NGN account that
      // could not be migrated because it had no encrypted value.
      if (!bankDetails && currencyCode === 'NGN') {
        const legacy = await env.DB
          .prepare(`
            SELECT
              bank_name,
              bank_code,
              account_name,
              account_number_ciphertext,
              account_number_iv
            FROM user_bank_details
            WHERE user_id = ?
          `)
          .bind(user.id)
          .first();

        if (
          legacy?.account_number_ciphertext &&
          legacy?.account_number_iv
        ) {
          bankDetails = {
            ...legacy,
            currency_code: 'NGN',
            country_code: 'NG',
          };
        }
      }

      if (
        !bankDetails ||
        !bankDetails.account_number_ciphertext ||
        !bankDetails.account_number_iv ||
        !bankDetails.account_name ||
        !bankDetails.bank_code
      ) {
        return json({
          error: `Please save a withdrawal account for ${currencyCode} first.`,
        }, 400);
      }

      bankDetails.account_number =
        await decryptBankAccountNumber(
          bankDetails.account_number_ciphertext,
          bankDetails.account_number_iv,
          env
        );

      const recipientDetails = await decryptPayoutDetails(
        bankDetails.recipient_details_ciphertext,
        bankDetails.recipient_details_iv,
        env
      );

      bankDetails = {
        ...bankDetails,
        ...recipientDetails,
      };
      const withdrawals = new WithdrawalService(env);

      const result = await withdrawals.initiateWithdrawal({
        userId: user.id,
        amountMinor: body.amount_minor,
        currencyCode: body.currency_code,
        idempotencyKey,
        bankDetails,
        requestId: request.headers.get("cf-ray"),
      });

      const response = {
        operation_id: result.operationId,
        reference: result.reference,
        status: result.status,
        already_created: result.alreadyCreated || false,
      };

      if (result.status === "reconciliation_required") {
        return json(response, 202);
      }

      return json(response);
    } catch (err) {
      console.error("Wallet withdrawal error:", err);

      // Preserve visibility of uncertain provider outcomes.
      const idempotencyKey = request.headers.get("Idempotency-Key");

      if (idempotencyKey) {
        try {
          const user = await env.DB
            .prepare(`
              SELECT id
              FROM users
              WHERE clerk_id = ?
            `)
            .bind(auth.id)
            .first();

          if (user) {
            const operation = await env.DB
              .prepare(`
                SELECT id, provider_reference, status
                FROM financial_payment_operations
                WHERE user_id = ?
                  AND idempotency_scope = 'wallet-withdrawal'
                  AND idempotency_key = ?
                LIMIT 1
              `)
              .bind(user.id, idempotencyKey)
              .first();

            if (operation?.status === "reconciliation_required") {
              return json({
                operation_id: operation.id,
                reference: operation.provider_reference,
                status: operation.status,
                message: "Withdrawal requires reconciliation. Funds remain reserved.",
              }, 202);
            }
          }
        } catch (lookupError) {
          console.error(
            "Withdrawal reconciliation lookup error:",
            lookupError
          );
        }
      }

      return json({
        error: "Unable to process withdrawal. Please try again.",
      }, 500);
    }
  }
  // ── POST /api/wallet/currency ───────────────────────────────
    // ── POST /api/wallet/currency ───────────────────────────────
  if (pathname === "/api/wallet/currency" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const body = await request.json();
      const currency = String(body.currency || "").trim().toUpperCase();

      const supported = await env.DB
        .prepare(`
          SELECT currency_code
          FROM financial_currencies
          WHERE is_enabled = 1
            AND currency_code = ?
        `)
        .bind(currency)
        .first();

      if (!supported) {
        return json({
          error: "Please select an enabled wallet currency.",
        }, 400);
      }

      const user = await env.DB
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const now = new Date().toISOString();

      await env.DB
        .prepare(`
          UPDATE wallets
          SET currency_preference = ?, updated_at = ?
          WHERE user_id = ?
        `)
        .bind(currency, now, user.id)
        .run();

      return json({ currency_preference: currency });
    } catch (err) {
      console.error("Wallet currency error:", err);
      return json({
        error: "Unable to update currency. Please try again.",
      }, 500);
    }
  }
      // ── GET /api/wallet/transactions ────────────────────────────
  if (pathname === "/api/wallet/transactions" && request.method === "GET") {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    const url = new URL(request.url);

    const requestedLimit = Number(url.searchParams.get("limit") ?? 20);
    const requestedOffset = Number(url.searchParams.get("offset") ?? 0);

    const limit = Number.isInteger(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 50)
      : 20;

    const offset = Number.isInteger(requestedOffset)
      ? Math.max(requestedOffset, 0)
      : 0;

    const currencyCode = url.searchParams.get("currency");

    try {
      const user = await env.DB
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const accounts = await getLedgerWalletAccounts(user.id, env.DB);

      if (
        currencyCode &&
        !accounts.some(account => account.currency_code === currencyCode)
      ) {
        return json({ error: "Unsupported wallet currency" }, 400);
      }

      if (accounts.length === 0) {
        return json({
          transactions: [],
          limit,
          offset,
          source: "ledger",
        });
      }

      const accountIds = accounts.flatMap(account => [
        account.available_account_id,
        account.held_account_id,
      ]);

      const placeholders = accountIds.map(() => "?").join(",");

      const currencyFilter = currencyCode
        ? "AND le.currency_code = ?"
        : "";

      const bindings = [
        user.id,
        ...accountIds,
      ];

      if (currencyCode) bindings.push(currencyCode);

      bindings.push(limit, offset);

      const result = await env.DB.prepare(`
        SELECT
          lt.id AS transaction_id,
          lt.source_module,
          lt.transaction_type,
          lt.description,
          lt.reference,
          lt.metadata_json,
          lt.created_at,
          lt.posted_at,

          le.currency_code,

          MAX(le.amount_minor) AS amount_minor,

          SUM(
            CASE
              WHEN la.account_code LIKE 'USER:AVAILABLE:%'
                AND le.entry_side = 'credit'
              THEN le.amount_minor

              WHEN la.account_code LIKE 'USER:AVAILABLE:%'
                AND le.entry_side = 'debit'
              THEN -le.amount_minor

              ELSE 0
            END
          ) AS available_delta_minor,

          SUM(
            CASE
              WHEN la.account_code LIKE 'USER:HELD:%'
                AND le.entry_side = 'credit'
              THEN le.amount_minor

              WHEN la.account_code LIKE 'USER:HELD:%'
                AND le.entry_side = 'debit'
              THEN -le.amount_minor

              ELSE 0
            END
          ) AS held_delta_minor,

          SUM(
            CASE
              WHEN le.entry_side = 'credit'
              THEN le.amount_minor
              ELSE -le.amount_minor
            END
          ) AS net_amount_minor,

          CASE
            WHEN SUM(
              CASE
                WHEN le.entry_side = 'credit'
                THEN le.amount_minor
                ELSE -le.amount_minor
              END
            ) > 0 THEN 'credit'

            WHEN SUM(
              CASE
                WHEN le.entry_side = 'credit'
                THEN le.amount_minor
                ELSE -le.amount_minor
              END
            ) < 0 THEN 'debit'

            ELSE 'movement'
          END AS direction

        FROM ledger_entries le

        JOIN ledger_transactions lt
          ON lt.id = le.transaction_id

        JOIN ledger_accounts la
          ON la.id = le.account_id

        WHERE lt.status = 'posted'
          AND la.owner_type = 'user'
          AND la.owner_id = ?
          AND le.account_id IN (${placeholders})
          ${currencyFilter}

        GROUP BY
          lt.id,
          le.currency_code

        ORDER BY
          COALESCE(lt.posted_at, lt.created_at) DESC,
          lt.id DESC

        LIMIT ? OFFSET ?
      `).bind(...bindings).all();

      return json({
        transactions: result.results || [],
        limit,
        offset,
        source: "ledger",
      });
    } catch (err) {
      console.error("Wallet ledger transactions error:", err);
      return json({
        error: "Unable to fetch wallet transactions.",
      }, 500);
    }
  }
	
    
  // ── POST /api/wallet/bank-details ───────────────────────────
  if (
    pathname === "/api/wallet/bank-details" &&
    request.method === "POST"
  ) {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const body = await request.json();

      const currencyCode = String(body.currency_code || "")
        .trim()
        .toUpperCase();

      const countryByCurrency = {
        NGN: "NG",
        GHS: "GH",
        KES: "KE",
        ZAR: "ZA",
        USD: "US",
      };

      const countryCode = countryByCurrency[currencyCode];

      if (!countryCode) {
        return json({ error: "Unsupported payout currency." }, 400);
      }

      const enabledCurrency = await env.DB
        .prepare(`
          SELECT currency_code
          FROM financial_currencies
          WHERE currency_code = ?
            AND is_enabled = 1
        `)
        .bind(currencyCode)
        .first();

      if (!enabledCurrency) {
        return json({ error: "This payout currency is not enabled." }, 400);
      }

      const bankName = String(body.bank_name || "").trim();
      const accountNumber = String(body.account_number || "").trim();
      const accountName = String(body.account_name || "").trim();

      const bankCode = String(
        currencyCode === "USD"
          ? body.routing_number || body.bank_code || ""
          : body.bank_code || ""
      ).trim();

      if (
        bankName.length < 2 ||
        bankName.length > 80 ||
        accountName.length < 2 ||
        accountName.length > 100 ||
        !/^[A-Za-z0-9_-]{2,30}$/.test(bankCode)
      ) {
        return json({
          error: "Enter a valid bank name, account holder name and bank/routing code.",
        }, 400);
      }

      if (
        (currencyCode === "NGN" && !/^\d{10}$/.test(accountNumber)) ||
        (currencyCode === "USD" && !/^[A-Za-z0-9-]{4,34}$/.test(accountNumber)) ||
        (!["NGN", "USD"].includes(currencyCode) &&
          !/^\d{4,20}$/.test(accountNumber))
      ) {
        return json({
          error: currencyCode === "NGN"
            ? "Nigerian bank account numbers must contain exactly 10 digits."
            : "Enter a valid account number for the selected currency.",
        }, 400);
      }

      if (currencyCode === "USD" && !/^\d{9}$/.test(bankCode)) {
        return json({
          error: "US bank routing numbers must contain exactly 9 digits.",
        }, 400);
      }

      
      const recipientDetails = {
        first_name: String(body.first_name || "").trim(),
        last_name: String(body.last_name || "").trim(),
        email: String(body.email || "").trim(),
        mobile_number: String(body.mobile_number || "").trim(),
        recipient_address: String(body.recipient_address || "").trim(),
        sender_address: String(body.sender_address || "").trim(),
        sender_city: String(body.sender_city || "").trim(),
        sender_country: String(body.sender_country || "").trim().toUpperCase(),
        sender_id_number: String(body.sender_id_number || "").trim(),
        sender_id_type: String(body.sender_id_type || "").trim(),
      };

      if (
        currencyCode === "ZAR" &&
        (
          !recipientDetails.first_name ||
          !recipientDetails.last_name ||
          !recipientDetails.email ||
          !recipientDetails.mobile_number ||
          !recipientDetails.recipient_address
        )
      ) {
        return json({
          error: "South African payouts require beneficiary first name, last name, email, mobile number and residential address.",
        }, 400);
      }

      if (
        currencyCode === "USD" &&
        (
          !recipientDetails.first_name ||
          !recipientDetails.last_name ||
          !recipientDetails.mobile_number ||
          !recipientDetails.sender_address ||
          !recipientDetails.sender_city ||
          !/^[A-Z]{2}$/.test(recipientDetails.sender_country) ||
          !recipientDetails.sender_id_number ||
          ![
            "PASSPORT",
            "DRIVING LICENSE",
            "ID CARD",
            "VOTER CARD"
          ].includes(recipientDetails.sender_id_type)
        )
      ) {
        return json({
          error: "USD payouts require beneficiary names and mobile number, plus sender address, city, country and valid identification details.",
        }, 400);
      }


      const user = await env.DB
        .prepare(`
          SELECT id
          FROM users
          WHERE clerk_id = ?
        `)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const encryptedAccount = await encryptBankAccountNumber(
        accountNumber,
        env
      );

      const encryptedRecipientDetails = await encryptPayoutDetails(
  ["USD", "ZAR"].includes(currencyCode) ? recipientDetails : {},
  env
);

      const now = new Date().toISOString();

      await env.DB
        .prepare(`
          INSERT INTO user_payout_accounts (
            id,
            user_id,
            currency_code,
            country_code,
            bank_name,
            bank_code,
            account_name,
            account_number_ciphertext,
            account_number_iv,
            account_number_last4,
            recipient_details_ciphertext,
            recipient_details_iv,
            is_active,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(user_id, currency_code)
          DO UPDATE SET
            country_code = excluded.country_code,
            bank_name = excluded.bank_name,
            bank_code = excluded.bank_code,
            account_name = excluded.account_name,
            account_number_ciphertext = excluded.account_number_ciphertext,
            account_number_iv = excluded.account_number_iv,
            account_number_last4 = excluded.account_number_last4,
            recipient_details_ciphertext = excluded.recipient_details_ciphertext,
            recipient_details_iv = excluded.recipient_details_iv,
            is_active = 1,
            updated_at = excluded.updated_at
        `)
        .bind(
          crypto.randomUUID(),
          user.id,
          currencyCode,
          countryCode,
          bankName,
          bankCode,
          accountName,
          encryptedAccount.ciphertext,
          encryptedAccount.iv,
          encryptedAccount.last4,
          encryptedRecipientDetails.ciphertext,
          encryptedRecipientDetails.iv,
          now,
          now
        )
        .run();

      return json({
        saved: true,
        currency_code: currencyCode,
        country_code: countryCode,
      });
    } catch (err) {
      console.error("Save payout account error:", err);
      return json({
        error: "Unable to save payout account. Please try again.",
      }, 500);
    }
  }

  // ── GET /api/wallet/bank-details ────────────────────────────
  if (
    pathname === "/api/wallet/bank-details" &&
    request.method === "GET"
  ) {
    const auth = await requireAuth(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const user = await env.DB
        .prepare(`
          SELECT id
          FROM users
          WHERE clerk_id = ?
        `)
        .bind(auth.id)
        .first();

      if (!user) return json({ error: "User not found" }, 404);

      const url = new URL(request.url);
      const currencyCode = String(
        url.searchParams.get("currency") || "NGN"
      ).trim().toUpperCase();

      const countryByCurrency = {
        NGN: "NG",
        GHS: "GH",
        KES: "KE",
        ZAR: "ZA",
        USD: "US",
      };

      if (!countryByCurrency[currencyCode]) {
        return json({ error: "Unsupported payout currency." }, 400);
      }

      let details = await env.DB
        .prepare(`
          SELECT
            currency_code,
            country_code,
            bank_name,
            account_name,
            bank_code,
            updated_at,
			recipient_details_ciphertext,
			recipient_details_iv,
            '••••' || account_number_last4 AS account_number,
            0 AS needs_reentry
          FROM user_payout_accounts
          WHERE user_id = ?
            AND currency_code = ?
            AND is_active = 1
        `)
        .bind(user.id, currencyCode)
        .first();

      // Older encrypted NGN accounts remain readable until
      // the payout-account migration has been applied.
      if (!details && currencyCode === "NGN") {
        details = await env.DB
          .prepare(`
            SELECT
              'NGN' AS currency_code,
              'NG' AS country_code,
              bank_name,
              account_name,
              bank_code,
              updated_at,
              CASE
                WHEN account_number_last4 IS NOT NULL
                THEN '••••' || account_number_last4
                WHEN account_number IS NOT NULL
                  AND LENGTH(account_number) >= 4
                THEN '••••' || SUBSTR(account_number, -4)
                ELSE NULL
              END AS account_number,
              CASE
                WHEN account_number_ciphertext IS NULL
                  OR account_number_iv IS NULL
                THEN 1
                ELSE 0
              END AS needs_reentry
            FROM user_bank_details
            WHERE user_id = ?
          `)
          .bind(user.id)
          .first();
      }

      let recipientDetails = {};

      if (
        details?.recipient_details_ciphertext &&
        details?.recipient_details_iv
      ) {
        recipientDetails = await decryptPayoutDetails(
          details.recipient_details_ciphertext,
          details.recipient_details_iv,
          env
        );
      }

            if (!details) {
        return json({ bank_details: null });
      }

      const {
        recipient_details_ciphertext,
        recipient_details_iv,
        ...publicDetails
      } = details;

      return json({
        bank_details: {
          ...publicDetails,
          recipient_details: recipientDetails || {},
        },
      });
    } catch (err) {
      console.error("Get payout account error:", err);
      return json({
        error: "Unable to fetch payout account. Please try again.",
      }, 500);
    }
  }

	
  
  // ── POST /api/admin/wallet/migrate ──────────────────────────
  // One-time: creates wallets for all existing users who don't have one
  if (pathname === "/api/admin/wallet/migrate" && request.method === "POST") {
    const auth = await requireAdmin(request, env);
    if (auth.error) return json({ error: auth.error }, auth.status);

    try {
      const { results: users } = await env.DB
        .prepare(`
          SELECT u.id FROM users u
          LEFT JOIN wallets w ON w.user_id = u.id
          WHERE w.id IS NULL AND u.deleted_at IS NULL
        `)
        .all();

      const now = new Date().toISOString();
      let created = 0;

      for (const user of users) {
        await env.DB
          .prepare(`
            INSERT OR IGNORE INTO wallets
              (id, user_id, balance_usd, total_deposited_usd,
               total_withdrawn_usd, total_tips_sent_usd,
               total_tips_received_usd, currency_preference,
               created_at, updated_at)
            VALUES (?, ?, 0, 0, 0, 0, 0, 'NGN', ?, ?)
          `)
          .bind(crypto.randomUUID(), user.id, now, now)
          .run();
        created++;
      }

      return json({ created, skipped: 0 });
    } catch (err) {
      console.error("Wallet migration error:", err);
      return json({ error: "Migration failed. Please try again." }, 500);
    }
  }

  return null;
}
