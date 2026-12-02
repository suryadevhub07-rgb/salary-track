# Finance Track

A personal finance tracker built with a React/Vite client and an Express, Mongoose, and local MongoDB API. It supports separate password-protected accounts, manual salary-period confirmations, expense history, additional UPI/Cash income, and reports.

## Requirements

- Node.js 20.19+ (Node 24 is supported)
- MongoDB Community Server running locally; MongoDB Compass is the database viewer, not the database server

The default connection is `mongodb://127.0.0.1:27017/finance_tracker`. Start the MongoDB Windows service from an elevated PowerShell window if it is stopped:

```powershell
Get-Service MongoDB
Start-Service MongoDB
```

## Start the application

From the project root:

```powershell
npm install
npm --prefix client install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The API listens on `http://localhost:5000`; Vite proxies `/api` requests to it. For separate terminals, use `npm run server:dev` and `npm run client:dev`.

The checked-in `.env.example` documents the local defaults. A root `.env` is created for this machine with a generated local JWT secret and is ignored by Git. Keep that secret private; replace it with a strong random value before exposing the app outside your computer. Never put it in the client.

If MongoDB is stopped, check its Windows service with `Get-Service MongoDB` and start it with `Start-Service MongoDB` (PowerShell may need to be run as Administrator). The API exits with a clear message if it cannot connect.

## Windows desktop app

The Electron desktop app reuses this React client, Express API, and local MongoDB database. It does not migrate or seed the database. Desktop startup disables Mongoose's automatic index and collection creation; normal account actions continue to use the existing API.

Start the desktop app during development from the project root:

```powershell
npm run desktop
```

Electron starts the API if a compatible API is not already listening on port 5000, waits for readiness, and launches the Vite client. The desktop app uses a single application instance. Close any unrelated app occupying Vite's port 5173 before launching.

Build the Windows installer from the project root:

```powershell
npm run desktop:installer
```

The NSIS installer is written to `release\Salary Track Setup 1.0.0.exe`. Install it to create Start Menu and desktop shortcuts.

The installer excludes the project's `.env`, MongoDB files, and source dependency folders. Packaged use defaults to the existing `mongodb://127.0.0.1:27017/finance_tracker` database and creates a local JWT secret in `%APPDATA%\Salary Track\.env` on first launch. If the project uses a custom MongoDB URI or other server settings, copy the required settings into that external `.env` before opening the installed app; do not put secrets in the installer. The app never starts or stops the MongoDB service.

## MongoDB Compass

Connect Compass to `mongodb://127.0.0.1:27017` and open the `finance_tracker` database. The application uses the `users`, `expenses`, `salaries`, `settings`, and `additionalincomes` collections. Additional income is stored separately with its amount, UPI/Cash method, date, and owning user ID. No database is dropped or replaced during startup.

## Project layout

- `client/src/pages`: login, registration, dashboard, expenses, reports, profile, and settings screens
- `client/src/components`: shared navigation, salary confirmation, and protected-route UI
- `client/src/services`: authenticated API and display helpers
- `server/models`: user, expense, salary-period, additional-income, and settings schemas
- `server/routes`: authenticated REST endpoints and account workflows, including additional income
- `server/middleware`: JWT authentication and request validation
- `server/utils`: salary-period boundaries and async route handling

## Behavior and security notes

- Sessions use a seven-day, HttpOnly, SameSite-strict JWT cookie. Passwords are bcrypt-hashed, login attempts are rate-limited, and private queries derive ownership from the verified session.
- Weekly periods run Monday–Sunday; monthly periods follow calendar months; yearly periods follow calendar years. Dates are stored and compared using UTC boundaries.
- Salary records are unique per user, period type, and start date. Each new record stores separate UPI and Cash amounts; confirming a period is idempotent. Profile salary edits set the UPI/Cash defaults and update only the current matching period. Previous salary history is unchanged.
- Expenses remain in history when periods roll over; reports are filtered by calendar month and year.
- Expense reports support month and full-year views; date boundaries are evaluated in UTC. Dashboard and report summaries include UPI/Cash expense and savings totals. Legacy salaries and expenses without a recorded payment method remain unallocated/unclassified, are included in combined totals, and are not assigned an inferred method.
- Additional UPI and Cash income remains separate from salary and expense history, is idempotent on submission, and is included in period balances and reports. Its owner is always derived from the authenticated session.
- Profile photos (JPEG, PNG, or WebP up to 200 KB), currency, appearance, and notification preferences are stored per account. Currency changes affect formatting only and do not convert stored values.

## Checks

Run the production client build with `npm run client:build`. Backend integration checks require the local MongoDB service.
Run the isolated balance-calculation tests with `npm test`.
