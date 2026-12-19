# Outgoing wallet (App-to-User) — setup

## 1. Add the Stellar package (package.json -> "dependencies")
    "stellar-sdk": "^10.4.1"
Then redeploy on Render. Without it the server still runs normally, but outgoing payouts stay disabled.

## 2. Render -> Environment
| Variable | Value | Notes |
|---|---|---|
| PI_API_KEY | your Mainnet app API key | already set |
| PI_WALLET_SEED | secret seed (starts with S) of the app wallet | SECRET. Never put it in code, GitHub or chat. |
| ADMIN_PI_USERNAMES | duseismael | comma-separated; only these can send |
| PILOT_AUTO_REFUND | true / false | true = every verified contribution is returned automatically and NOT counted as real funding |
| MAX_PAYOUT_PI | 10 | max per manual payout |
| DAILY_PAYOUT_CAP_PI | 50 | max total of manual bonuses per UTC day |
| ALLOWED_ORIGINS | (optional) extra https origins | comma-separated |

## 3. Fund the app wallet
The public address is shown to you in Tab 5 (operator box). Send enough Pi to it: every return/bonus plus a small network fee (about 0.01 Pi each).

## 4. First live test (keep the evidence)
1. Sign in as @duseismael on Mainnet -> Tab 5 shows the red "Operator only" box.
2. Send 0.01 Pi to a second Pioneer who has signed in to the app. Check the TxID.
3. With PILOT_AUTO_REFUND=true, make a small contribution from a second wallet and confirm the return arrives.

## Notes
- Payout records are in memory (lost on restart) but every step is written to the Render logs as lines starting with [A2U].
- needs_review = the network did not answer; check the app wallet on the Pi explorer BEFORE doing anything (the system never retries it automatically).
- The Pioneer must have signed in to this app at least once (the uid is app-specific).
