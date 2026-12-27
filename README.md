# FairShare

Split group expenses and settle up in the fewest payments.

![A group showing balances, suggested payments and the expense form](docs/screenshot.jpg)

## Features

- Accounts, groups and invite codes
- Expenses split evenly between any members, with no lost cents
- Live balances and suggested payments that you can mark as paid
- Responsive interface with light and dark themes

**Stack:** React, TypeScript, Express, PostgreSQL, Docker, GitHub Actions

## Run it

With [Docker](https://www.docker.com/) installed:

```sh
docker compose up --build
```

Then open http://localhost:3000. Data is kept in a Docker volume; `docker compose down -v` erases it.

## How it works

```mermaid
flowchart LR
  Browser[React app] -->|JSON and session cookie| API[Express API]
  API --> Settle[Settle-up algorithm]
  API --> DB[(PostgreSQL)]
```

### Settling in the fewest payments

A set of *k* people whose balances sum to zero can settle in *k* - 1 payments. The minimum for a
group is therefore the number of unsettled people minus the largest number of separate zero-sum
subsets they can be divided into. Finding those subsets is NP-hard in general.

[`settle.ts`](server/src/settle.ts) uses dynamic programming over subsets, which takes O(2ⁿ·n) time.
Beyond 15 unsettled people it switches to a greedy method: match the largest debtor with the largest
creditor. That needs at most *n* - 1 payments but may not be the minimum.

For balances of -6, -4, -5, +3, +3 and +9, greedy needs five payments and the exact method needs four.

### Design decisions

| Decision | Reason |
|---|---|
| Money is stored as integer cents | Avoids floating-point rounding errors |
| Balances are calculated, not stored | They cannot drift from the expense history |
| Composite foreign keys include the group | The database rejects expenses involving non-members |
| Sessions are stored as token hashes | A leaked table cannot be used to sign in, and logout takes effect at once |
| Outsiders get "not found" for a group | The response does not reveal which groups exist |

### Known limits

- Any member can add or delete any expense and record any payment in their group.
- Splits are even, and all amounts are in US dollars.
- There is no login rate limiting or password reset. Add both, and serve over HTTPS with
  `COOKIE_SECURE=true`, before putting it on the public internet.

## Development

Needs Node.js 22 and a PostgreSQL database.

```sh
npm ci
export DATABASE_URL=postgres://user:password@localhost:5432/fairshare
npm run dev -w server   # API on port 3000
npm run dev -w web      # interface with hot reload, in a second terminal
```

`npm test` runs the tests against `DATABASE_URL` in a temporary schema that is removed afterwards.
They include a comparison of the settle-up algorithm with a brute-force search on 300 random groups.
