# Outgoing wallet (App-to-User) — setup

## 1. The implementation
The backend already includes `stellar-sdk` in `package.json`. Outgoing payouts stay disabled until
`PI_API_KEY`, `PI_WALLET_SEED`, `DATABASE_URL`, and valid network configuration are all present.

## 2. Render -> Environment
| Variable | Value | Notes |
|---|---|---|
| NETWORK | TESTNET | required; must not be omitted |
| PI_API_KEY | your Testnet app API key | required for Pi API operations |
| PI_WALLET_SEED | secret seed (starts with S) of the app wallet | SECRET. Never put it in code, GitHub or chat. |
| DATABASE_URL | independent Testnet PostgreSQL URL | required for durable financial records |
| ADMIN_PI_USERNAMES | comma-separated Pi usernames | one or more platform admins |
| ADMIN_PI_UIDS | comma-separated matching Pi UIDs | strongly recommended |
| PILOT_AUTO_REFUND | true / false | true = every verified contribution is returned automatically and NOT counted as real funding |
| MAX_PAYOUT_PI | 10 | max per manual payout |
| DAILY_PAYOUT_CAP_PI | 50 | max total of manual bonuses per UTC day |
| STAFF_PI_USERNAMES | comma-separated usernames | read-only operator console |
| STAFF_PI_UIDS | matching UIDs | binds staff usernames to verified identities |
| DEVELOPER_PI_USERNAMES | comma-separated usernames | read-only diagnostics only |
| DEVELOPER_PI_UIDS | matching UIDs | binds developer identities |
| COFOUNDER_PI_USERNAMES | comma-separated usernames | explicitly governed co-founder access |
| COFOUNDER_PI_UIDS | matching UIDs | binds co-founder identities |

## 3. Fund the app wallet
The public address is shown to you in Tab 5 (operator box). Send enough Pi to it: every return/bonus plus a small network fee (about 0.01 Pi each).

## 4. First live test (keep the evidence)
1. Sign in as @duseismael on Mainnet -> Tab 5 shows the red "Operator only" box.
2. Send 0.01 Pi to a second Pioneer who has signed in to the app. Check the TxID.
3. With PILOT_AUTO_REFUND=true, make a small contribution from a second wallet and confirm the return arrives.

## Notes
- Payout and transfer records are durably stored in PostgreSQL when `DATABASE_URL` is connected. Without PostgreSQL, financial routes remain unavailable.
- needs_review = the network did not answer; check the app wallet on the Pi explorer BEFORE doing anything (the system never retries it automatically).
- The Pioneer must have signed in to this app at least once (the uid is app-specific).
