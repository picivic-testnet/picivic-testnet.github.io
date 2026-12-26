# Civic Legacy: outgoing wallet (App-to-User) setup

One `server.js` serves both networks. Run **two separate Render services**, each with its own
Pi app, API key, wallet seed and database.

## 1. Who can receive
Pi App-to-User payments go to a Pioneer's **app user ID (uid)**, not to a typed wallet address.
A government therefore names one Pi account. That person must sign in to this app and allow the
requested permissions before the platform administrator can approve the account. The uid is
different in the Mainnet and the Testnet app.

## 2. Render -> Environment
| Variable | Value you enter | Secret | Required |
|---|---|---|---|
| NETWORK | `mainnet` or `testnet` | no | yes; without it sign-in, payments and database are off |
| PI_API_KEY | API key of that network's Pi app | yes | yes |
| DATABASE_URL | that network's own PostgreSQL database | yes | yes |
| ADMIN_PI_USERNAMES | your Pi username | no | recommended (default duseismael) |
| ADMIN_PI_UIDS | your uid in that network's app | no | recommended |
| PI_WALLET_SEED | secret seed of that network's app wallet | yes | only to send Pi |
| STAFF_PI_USERNAMES, STAFF_PI_UIDS | read-only operator accounts | no | no |
| DEVELOPER_PI_USERNAMES, DEVELOPER_PI_UIDS | read-only diagnostics accounts | no | no |
| COFOUNDER_PI_USERNAMES, COFOUNDER_PI_UIDS | co-founder accounts | no | no |
| MAX_PAYOUT_PI / DAILY_PAYOUT_CAP_PI | manual payout limits (10 / 50) | no | no |

The server signs outgoing transactions itself, so it needs the app wallet seed to send Pi.
Enter it only in Render. Never put it in code, GitHub, a chat or a screenshot, and never use
your personal wallet's recovery phrase.

## 3. Switches (leave unset on Mainnet)
- `MAINNET_CONTRIBUTIONS_ENABLED` opens real contributions.
- `MAINNET_TRANSFERS_ENABLED` allows approved transfers to governments.
- `MAINNET_RETURNS_ENABLED` allows sharing government-reported returns with contributors.
  Sharing returns or revenue needs legal review and Pi review first.

## 4. Records and restarts
With `DATABASE_URL` connected, payments, payouts, transfers, organisations and the change
history are stored in PostgreSQL. A transfer is stored as `sending` before any Pi can move and is
`paid` only when a transaction ID exists. After a restart, unfinished transfers are reconciled
with the stored payout records. `needs_review` means the result is unknown: check the app wallet
on the Pi block explorer before doing anything. These cases are covered by the automated tests
with a fake database and a fake Pi service; test one real restart on Testnet yourself.

## 5. First test (Testnet only)
1. Fund the Testnet app wallet with test-Pi.
2. Create an organisation, record an agreement, accept it as the government admin.
3. Open funding, contribute until the project is full.
4. Submit a receiving account, approve it, request and approve the transfer.
5. Check the transaction ID on the Testnet explorer, restart the service and check the record again.
