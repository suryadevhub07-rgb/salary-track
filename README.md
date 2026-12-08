# Finance Track

A personal finance tracker built with a React/Vite client and an Express, Mongoose, and MongoDB API. It supports separate password-protected accounts, salary-period confirmations, UPI/Cash income and expenses, monthly category limits, savings goals, and financial reports.

## Requirements

- Node.js 20.19+ (Node 24 is supported)
- MongoDB Community Server running locally as a single-node replica set; MongoDB Compass is the database viewer, not the database server

The default connection is `mongodb://127.0.0.1:27017/finance_tracker?replicaSet=rs0`. MongoDB transactions require a replica set, including for local development.

## Configure local MongoDB transactions

Use the existing MongoDB Windows service and keep its current `storage.dbPath`; do not remove, move, or reinitialize the data directory. Find the service's configuration file with:

```powershell
Get-Service MongoDB
sc.exe qc MongoDB
```

Open the `mongod.cfg` path shown by `sc.exe qc MongoDB` and add the following top-level section, preserving all existing settings:

```yaml
replication:
  replSetName: rs0
```

Restart the service from an elevated PowerShell window:

```powershell
Stop-Service MongoDB
Start-Service MongoDB
```

Then connect with `mongosh`. The script below initializes the replica set only
when the server does not report an existing replica-set name. If it reports a
name other than `rs0`, do not initialize it again; resolve that configuration
before starting the application.

```powershell
mongosh "mongodb://127.0.0.1:27017/admin"
```

```javascript
const currentSetName = db.hello().setName;
if (!currentSetName) {
  rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] });
} else {
  print("Replica set already initialized as " + currentSetName + "; skipping rs.initiate().");
}
rs.status()
```

If authentication is enabled, authenticate as a database administrator before initializing. The replica-set setup does not drop collections or alter the existing `storage.dbPath`. The application adds `replicaSet=rs0` to local loopback MongoDB URIs automatically; Atlas URIs are left unchanged.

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

The Electron desktop app reuses this React client, Express API, and local MongoDB database. It does not migrate or seed the database. Desktop startup disables Mongoose's automatic index and collection creation, then explicitly creates declared model indexes without removing existing indexes; normal account actions continue to use the existing API.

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

The installer excludes the project's `.env`, MongoDB files, and source dependency folders. Packaged use defaults to the existing `mongodb://127.0.0.1:27017/finance_tracker?replicaSet=rs0` database and creates a local JWT secret in `%APPDATA%\Salary Track\.env` on first launch. If the project uses a custom MongoDB URI or other server settings, copy the required settings into that external `.env` before opening the installed app; do not put secrets in the installer. The app never starts or stops the MongoDB service.

## MongoDB Compass

Connect Compass to `mongodb://127.0.0.1:27017/?replicaSet=rs0` and open the `finance_tracker` database. The application uses the `users`, `expenses`, `salaries`, `settings`, `additionalincomes`, `expensecategories`, `savingsgoals`, and `savingstransactions` collections. New category and savings collections are added alongside existing data; no existing collection is dropped or reset.

## Project layout

- `client/src/pages`: login, registration, dashboard, income, expenses, expense limits, savings goals, transaction history, reports, profile, and settings screens
- `client/src/components`: shared navigation, salary confirmation, and protected-route UI
- `client/src/services`: authenticated API and display helpers
- `server/models`: user, expense/category, salary-period, additional-income, savings goal/transaction, and settings schemas
- `server/routes`: authenticated REST endpoints and account workflows for salary, income, expenses, limits, savings, reports, and settings
- `server/middleware`: JWT authentication and request validation
- `server/utils`: salary-period boundaries and async route handling

## Behavior and security notes

- Sessions use a seven-day, HttpOnly, SameSite-strict JWT cookie. Passwords are bcrypt-hashed, login attempts are rate-limited, and private queries derive ownership from the verified session.
- Weekly periods run Monday–Sunday; monthly periods follow calendar months; yearly periods follow calendar years. Dates are stored and compared using UTC boundaries.
- Salary records are unique per user, period type, and start date. Each new record stores separate UPI and Cash amounts; confirming a period is idempotent. Profile salary edits set the UPI/Cash defaults and update only the current matching period. Previous salary history is unchanged.
- Expenses remain in history when periods roll over; reports are filtered by calendar month and year.
- Expense reports support month and full-year views; date boundaries are evaluated in UTC. Dashboard and report summaries include UPI/Cash expense and savings totals. Legacy salaries and expenses without a recorded payment method remain unallocated/unclassified, are included in combined totals, and are not assigned an inferred method.
- Additional UPI and Cash income remains separate from salary and expense history, is idempotent on submission, and is included in period balances and reports. Its owner is always derived from the authenticated session.
- Expense categories are scoped to each account. Default categories are Personal Expenses, Fuel, Food, Shopping, Bike Maintenance, and Other; custom categories can have monthly limits. Spending is calculated from expense dates in the selected calendar month, so usage rolls over without deleting expense history or changing configured limits. Expenses projected above a limit require explicit confirmation before the API records them.
- Savings goals keep their target, current total, and UPI/Cash transfer history. Deposits reduce the selected available balance; withdrawals increase it. Savings transfers are not ordinary expenses and are reported separately. Duplicate transfer submissions use request IDs.
- Savings, expenses, additional income, salary changes, profile salary updates, and financial backup restores use MongoDB transactions. The authenticated user's financial revision is written in each transaction to serialize concurrent balance-changing operations. Any transaction failure aborts all related writes; the API does not fall back to compensating writes or standalone behavior. MongoDB must support transactions (a replica set locally or Atlas in production).
- Profile photos (JPEG, PNG, or WebP up to 200 KB), currency, appearance, and notification preferences are stored per account. Dark, Light, and System themes apply immediately and are persisted in account settings and browser storage. Currency changes affect formatting only and do not convert stored values.
- Settings can export and safely merge categories, expenses, income, salary history, savings goals, savings transfers, and preferences from a JSON backup. Existing records are preserved during restore.

## Checks

Run the production client build with `npm run client:build`. Unit tests run with `npm test`. MongoDB integration tests use a dedicated test database and are skipped unless `MONGODB_TEST_URI` is set to a local replica-set URI:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017/?replicaSet=rs0'
npm test
Remove-Item Env:MONGODB_TEST_URI
```
