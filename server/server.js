require('dotenv').config();
const cookieParser = require('cookie-parser');
const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const path = require('node:path');
const connectDatabase = require('./config/db');
const bootstrapAdmin = require('./utils/bootstrapAdmin');
const { isReplicaSetRequiredError } = require('./utils/financialTransactions');

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is missing. Add it to the root .env file before starting the server.');
}

// ---------------------------------------------------------------------------
// CORS allowed origins
//
// PRIMARY_ORIGIN  — the web/desktop client origin (existing behaviour).
//
// CAPACITOR_ORIGINS — optional comma-separated list of additional origins for
//   Capacitor mobile builds.  Capacitor apps run on:
//     capacitor://localhost   (Android / iOS production WebView)
//     http://localhost        (Android WebView in some configurations)
//   These are only needed when the hosted API is called from a mobile app.
//   Leave this variable unset in pure web / Electron deployments.
//
// In Electron the front-end is loaded from the same local Express server
// (http://127.0.0.1:<port>), so it is covered by the existing cookie path
// and does NOT need to be listed here.
// ---------------------------------------------------------------------------
const normalizeOrigin = (origin) => origin.trim().replace(/\/+$/, '');
const parseOrigins = (value) => (value ? value.split(',').map(normalizeOrigin).filter(Boolean) : []);
const primaryOrigins = parseOrigins(process.env.CLIENT_ORIGIN || 'http://localhost:5173');
const capacitorOrigins = parseOrigins(process.env.CAPACITOR_ORIGINS);
const allowedOrigins = [...new Set([...primaryOrigins, ...capacitorOrigins])];

const app = express();
app.disable('x-powered-by');
if (process.env.DESKTOP_MODE !== '1') {
  const trustProxy = process.env.TRUST_PROXY === undefined ? 1 : Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isInteger(trustProxy) && trustProxy >= 0 ? trustProxy : 1);
}
app.use(helmet());
app.use(cors({
  origin: (requestOrigin, callback) => {
    // Allow requests with no origin (e.g. server-to-server, curl, Electron
    // localhost loads) and any explicitly allowed origin.
    if (!requestOrigin || allowedOrigins.includes(normalizeOrigin(requestOrigin))) {
      return callback(null, true);
    }
    callback(new Error(`CORS: origin '${requestOrigin}' is not allowed.`));
  },
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
global.__salaryTrackApiErrorCount = 0;
app.use((req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500) global.__salaryTrackApiErrorCount += 1;
    return originalJson(body);
  };
  next();
});

app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'salary-track' }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/additional-income', require('./routes/additionalIncome'));
app.use('/api/salaries', require('./routes/salaries'));
app.use('/api/savings', require('./routes/savings'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api/admin', require('./routes/admin'));

if (process.env.CLIENT_DIST) {
  const clientDist = path.resolve(process.env.CLIENT_DIST);
  app.use(express.static(clientDist));
  app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    res.sendFile(path.join(clientDist, 'index.html'), (error) => {
      if (error) next(error);
    });
  });
}

app.use((req, res) => res.status(404).json({ message: 'The requested API route was not found.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ message: error.message, ...(error.response || {}) });
  }
  if (error.name === 'ValidationError' || error.name === 'CastError') {
    return res.status(400).json({ message: 'Please check the submitted information.' });
  }
  if (error.name === 'MongoServerSelectionError' || error.name === 'MongooseServerSelectionError') {
    console.error('MongoDB is unavailable:', error.message);
    return res.status(503).json({ message: 'The local MongoDB server is unavailable.' });
  }
  if (isReplicaSetRequiredError(error)) {
    console.error('MongoDB transactions are unavailable:', error.message);
    return res.status(503).json({
      message: 'Financial updates require MongoDB running as a replica set. Configure the local MongoDB replica set or use MongoDB Atlas.',
    });
  }
  console.error('API error:', error);
  return res.status(500).json({ message: 'Something went wrong. Please try again.' });
});

const port = process.env.PORT === undefined ? 5000 : Number(process.env.PORT);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535.');
}

connectDatabase()
  .then(async () => {
    await bootstrapAdmin();
    const onListening = () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      console.log(`Finance Tracker API listening on http://localhost:${actualPort}`);
      if (process.env.DESKTOP_MODE === '1') {
        console.log(`SALARY_TRACK_API_READY:${actualPort}`);
      }
    };
    const server = process.env.DESKTOP_MODE === '1'
      ? app.listen(port, '127.0.0.1', onListening)
      : app.listen(port, onListening);
    if (process.env.DESKTOP_MODE === '1') {
      const shutdown = () => {
        server.close(() => process.exit(0));
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    }
  })
  .catch((error) => {
    const isAtlas = process.env.MONGODB_URI && process.env.MONGODB_URI.startsWith('mongodb+srv://');
    if (isAtlas) {
      console.error('Could not connect to MongoDB Atlas cluster:', error.message);
    } else {
      console.error('Could not connect to local MongoDB. Start the MongoDB Windows service and try again:', error.message);
    }
    process.exitCode = 1;
  });
