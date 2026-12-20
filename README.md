# PennyPost

Privacy-first, client-only Progressive Web App (PWA) for tracking UPI, card, and bank transactions from forwarded email alerts.

Forward your bank and UPI alert emails to a dedicated secondary Gmail account and sign in with Google. PennyPost fetches alerts with a read-only Gmail token held in memory, parses them locally in your browser, stores them in IndexedDB for instant offline access, and syncs them to your private Firebase Firestore database.

## Screenshots

### Desktop

![PennyPost home screen on desktop](docs/screenshots/home-desktop.png)

![PennyPost Google sign-in screen](docs/screenshots/sign-in.png)

### Mobile

| Home (Light) | Home (Dark) | Payment Method |
| :---: | :---: | :---: |
| ![Home screen light mode](docs/screenshots/home.png) | ![Home screen dark mode](docs/screenshots/home-dark.png) | ![Payment method detail view](docs/screenshots/method-detail.png) |

| Category Breakdown | Spend Trends | Settings |
| :---: | :---: | :---: |
| ![Monthly category breakdown](docs/screenshots/categories.png) | ![6-month spend trends](docs/screenshots/trends.png) | ![Settings screen](docs/screenshots/settings.png) |

## Features

- **Local-First Email Parsing (`src/lib/emailParser.ts`)**: Parses transaction alerts directly in the browser with dedicated rules for **HDFC Bank**, **ICICI Bank**, **SBI**, **Axis Bank**, and **Kotak Mahindra Bank**, plus a generic fallback parser for UPI, Credit Card, Debit Card, and NetBanking alerts.
- **Noise & Duplicate Filtering**: Guards against promotional emails, order summaries, and service notices; deduplicates repeated alerts; and flags credit card bill payments so they can be excluded from spend totals.
- **Payment Method Carousel**: Snap-scrolling cards grouped by payment instrument (bank + account mask) with donut share gauges and drill-down views showing that instrument's transactions.
- **24-Month Glass Pager & Category Breakdown**: Swipe or page across the last 24 months of history and tap the month card to inspect expandable **Spends**, **Income**, and **Excluded** groups.
- **Monthly Budget Targets**: Optional monthly spend limit with warning thresholds and concentric multi-ring donut visualization when spending exceeds the target.
- **6-Month Spend Trends**: Interactive bar chart comparing the selected month against the previous five months with average spend and month-over-month deltas.
- **Full Ledger & Export**: Search and filter by month, type, payment mode, category, or instrument; export CSV; add, edit, recategorize, exclude, or delete transactions manually.
- **Parser Lab & Backup**: Test email parsing rules locally and export or restore your IndexedDB ledger as JSON.
- **Sync & Offline PWA**: Daily auto-sync, pull-to-sync, installable standalone manifest, Workbox caching, light/dark themes, and offline indicator.

## Privacy & Security Model

- **No backend email server**: Gmail API calls happen directly from the browser using the `https://www.googleapis.com/auth/gmail.readonly` scope.
- **In-memory Gmail token**: The OAuth access token is kept in memory for the session and is not persisted to Firestore.
- **Dedicated account workflow**: Designed for use with a secondary Gmail account that receives forwarded bank/UPI alerts, keeping your primary inbox disconnected.
- **Strict Firestore rules (`firestore.rules`)**: Per-user isolation (`request.auth.uid == userId`), immutable IDs/ownership/timestamps, strict field allowlists, enum and bound checks, and append-only `syncLogs` (see [`security_spec.md`](security_spec.md)).

## Tech Stack

- **UI**: React 19, TypeScript, Tailwind CSS v4, Montserrat, Lucide icons, Motion
- **Build & PWA**: Vite 8, `vite-plugin-pwa` (Workbox)
- **Data & Auth**: IndexedDB (`zerosight_device_db`), Firebase Auth (Google Sign-In + redirect fallback), Cloud Firestore
- **Validation**: Zod

## Local Development

Use [Bun](https://bun.sh/) to match the lockfile and CI setup (`npm install` can hit peer-dependency conflicts with Vite 8 and `react-is`).

```bash
bun install --frozen-lockfile
bun run dev
```

The dev server starts on `http://localhost:3000`.

### Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start Vite dev server on port 3000 |
| `bun run build` | Build production bundle into `dist/` |
| `bun run preview` | Preview the production build locally |
| `bun run lint` | Run TypeScript type checking (`tsc --noEmit`) |

### Optional Environment Overrides

Copy `.env.example` to `.env.local` if you want to override values from `firebase-applet-config.json`:

```env
VITE_FIREBASE_API_KEY=""
VITE_FIREBASE_AUTH_DOMAIN=""
VITE_FIREBASE_PROJECT_ID=""
VITE_FIREBASE_APP_ID=""
VITE_FIREBASE_STORAGE_BUCKET=""
VITE_FIREBASE_MESSAGING_SENDER_ID=""
VITE_FIREBASE_FIRESTORE_DATABASE_ID="(default)"
```

## Deployment

Pushes to `main` build and deploy automatically to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). The workflow sets `VITE_BASE_PATH` dynamically so the Vite bundle, PWA manifest, and service worker paths resolve under both root domains and GitHub Pages subpaths.
