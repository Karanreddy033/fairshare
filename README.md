# FairShare

Split group expenses and settle up in the fewest payments.

**[Try it live](https://fairshare-ak7j.onrender.com)** (the first visit can take a minute while the free server wakes up)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/group-dark.png" />
  <img src="docs/group-light.png" alt="A group page: recent expenses on the left, your balance, suggested payments and everyone's balances on the right" />
</picture>

## What it does

- Splits expenses evenly, by shares or by exact amounts, without losing a cent
- Suggests the fewest payments that settle the group, and records them with undo
- Updates everyone's screen as soon as anything changes
- Invites people by link, and lets them leave once they are settled
- Supports nine currencies, one per group, and exports to CSV
- Resets forgotten passwords and confirms addresses by email
- Works on phones, with a keyboard, with screen readers, and in light and dark themes

**Built with** TypeScript, React, Express, PostgreSQL, Docker and GitHub Actions.

## Run it

With [Docker](https://www.docker.com/) installed:

```sh
docker compose up --build
```

Then open http://localhost:3000. Your data stays in a Docker volume between runs.

## How it works

```mermaid
flowchart LR
  A[Maya's browser] -->|change| API[Express API]
  API -->|"transaction + NOTIFY"| DB[(PostgreSQL)]
  DB -->|LISTEN| API
  API -->|"server-sent event"| B[Ben's browser]
  B -->|refetch| API
```

| Folder | Contents |
|---|---|
| [`shared`](shared/src) | Money parsing, split logic and API types, used by both sides |
| [`server`](server/src) | API, settle-up algorithm, live updates and SQL migrations |
| [`web`](web/src) | React interface |
| [`e2e`](e2e) | Browser and accessibility tests |

### Settling in the fewest payments

A set of *k* people whose balances sum to zero can settle in *k* - 1 payments. The minimum for a group
is therefore the number of unsettled people minus the largest number of separate zero-sum subsets they
can be divided into. Finding those subsets is NP-hard in general.

[`settle.ts`](server/src/settle.ts) uses dynamic programming over subsets, which takes O(2ⁿ·n) time.
Beyond 15 unsettled people it switches to a greedy method: match the largest debtor with the largest
creditor. That needs at most *n* - 1 payments but may not be the minimum.

For balances of -6, -4, -5, +3, +3 and +9, greedy needs five payments and the exact method needs four.

### Keeping the money right

| Risk | What prevents it |
|---|---|
| Rounding errors | Amounts are integers in the currency's smallest unit |
| A cent lost in a split | The largest remainder method, plus a database trigger that checks every total |
| The same person always paying the spare cent | The starting point rotates with the amount |
| Two people marking the same debt as paid | Changes to a group run one at a time, and payments based on an old revision are refused |
| A retry adding an expense twice | The browser gives each new expense an id that the database keeps unique |
| Balances drifting from the history | They are calculated from the ledger and never stored |
| Expenses involving people outside the group | Composite foreign keys make the database reject them |

### Security

- Passwords are hashed with scrypt. Unknown emails take as long to reject as wrong passwords.
- Session tokens are stored only as hashes. Changing a password signs out every other device.
- Password reset links work once, for one hour. Asking for one gives the same answer whether or not the
  address has an account, and each account can only be sent a few a day.
- Cookies are `HttpOnly` and `SameSite=Lax`, and cross-site writes are refused.
- Sign-in attempts are rate limited, and a content security policy blocks injected scripts.
- Groups you do not belong to look exactly like groups that do not exist.

### Speed

Measured on one development PC, with everything in Docker and a group of 12 people and 20,000 expenses:

| Request | Median |
|---|---|
| Group page, including balances and suggested payments | 45 ms |
| Page of activity | 12 ms |
| Full CSV export | 1.3 s |

## Development

Needs Node.js 24 and PostgreSQL.

```sh
npm ci
export DATABASE_URL=postgres://user:password@localhost:5432/fairshare
npm run dev -w server   # API on port 3000
npm run dev -w web      # interface with hot reload, in a second terminal
```

| Command | What it checks |
|---|---|
| `npm run check` | Formatting and lint rules |
| `npm run typecheck` | Types in every package |
| `npm test` | Logic and API, on temporary databases created on the `DATABASE_URL` server |
| `npm run e2e` | A running app at `BASE_URL`, in a real browser |

The browser tests need a stand-in for the email service, so start the app for them like this:

```sh
npx playwright install chromium   # once
docker compose -f docker-compose.yml -f e2e/compose.yml up --build --wait
npm run e2e
```

## Deployment

The Docker image needs only a PostgreSQL database. Migrations run at startup.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | required | PostgreSQL connection string |
| `PORT` | `3000` | Port to listen on |
| `HTTPS` | `false` | Set to `true` behind HTTPS, for secure cookies and HSTS |
| `TRUST_PROXY` | `0` | Number of proxies in front, so rate limits see real addresses |
| `BREVO_API_KEY`, `EMAIL_FROM` | none | [Brevo](https://www.brevo.com) API key and verified sender. Without them the app runs without email |
| `APP_URL` | set by Render | Public address, used for links in emails |

### Render and Neon

[`render.yaml`](render.yaml) sets up the app on [Render](https://render.com), with the database on
[Neon](https://neon.com). Both have free plans. Every push to `main` deploys once its checks pass.

1. In Neon, create a project in the AWS Singapore region. Press **Connect**, turn **Connection pooling** off,
   and copy the connection string. Live updates need a direct connection.
2. In Render, choose **New > Blueprint** and pick this repository.
3. Paste the connection string as `DATABASE_URL` and apply.

To send email, create a free [Brevo](https://www.brevo.com) account, verify a sender address, and create an API
key. Then set `BREVO_API_KEY` and `EMAIL_FROM` on the service's **Environment** page. In Brevo, open
**Settings > Security > Authorized IPs** and turn off blocking of unknown addresses, or allow Render's outbound
ranges. Otherwise Brevo starts refusing requests when Render's address changes.

On Render's free plan the app sleeps after 15 minutes without visitors, and the next visit takes about a
minute to wake it.

## Known limits

- Without your own domain, Brevo replaces the sender address, and emails are more likely to land in spam.
- Email addresses and accounts cannot be changed or deleted in the app.
- Rate limits are counted per server process.
- Everyone in a group can edit or delete any of its expenses.
