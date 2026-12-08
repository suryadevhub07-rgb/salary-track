const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const DEV_URL = 'http://localhost:5173';
const DEFAULT_API_PORT = 5000;
const STARTUP_TIMEOUT_MS = 30000;
const HEALTH_TIMEOUT_MS = 1000;

app.setName('Salary Track');

let mainWindow;
let backendProcess;
let viteProcess;
let shuttingDown = false;
let stoppingChildren = false;
let trustedOrigin;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(startApplication);
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1024,
    minHeight: 700,
    title: 'Salary Track',
    icon: path.join(__dirname, 'salary-track.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, destination) => {
    let destinationOrigin;
    try {
      destinationOrigin = new URL(destination).origin;
    } catch {
      event.preventDefault();
      return;
    }
    if (!trustedOrigin || destinationOrigin !== trustedOrigin) event.preventDefault();
  });

  return window;
}

function pageUrl(title, message) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f4fb;color:#252136;font:16px/1.5 system-ui,sans-serif}.card{width:min(560px,calc(100% - 48px));padding:32px;border:1px solid #e8e4f2;border-radius:20px;background:#fff;box-shadow:0 12px 40px #27203a12}h1{margin:0 0 12px;font-size:22px}p{margin:0;color:#625d70;white-space:pre-wrap}</style><main class="card"><h1>${safeTitle}</h1><p>${safeMessage}</p></main></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

async function startApplication() {
  mainWindow = createWindow();
  await mainWindow.loadURL(pageUrl('Starting Salary Track', 'Connecting to the local application service…'));

  try {
    const rendererUrl = app.isPackaged
      ? await startPackagedApplication()
      : await startDevelopmentApplication();
    trustedOrigin = new URL(rendererUrl).origin;
    await mainWindow.loadURL(rendererUrl);
  } catch (error) {
    await stopOwnedChildren();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(pageUrl('Salary Track could not start', error.message));
    }
  }
}

async function startDevelopmentApplication() {
  const apiAlreadyRunning = await isHealthyApi(DEFAULT_API_PORT);
  const viteAlreadyRunning = await isSalaryTrackPage(DEV_URL);

  if (viteAlreadyRunning && !apiAlreadyRunning) {
    throw new Error('The development page is already open, but its API is not responding on port 5000. Close the other development session and try again.');
  }

  let apiPort = DEFAULT_API_PORT;
  if (!apiAlreadyRunning) {
    const root = app.getAppPath();
    const serverPath = path.join(root, 'server', 'server.js');
    apiPort = await startOwnedNodeProcess(serverPath, root, {
      PORT: '0',
      DESKTOP_MODE: '1',
      CLIENT_ORIGIN: DEV_URL,
    }, 'api');
  }

  if (viteAlreadyRunning) return DEV_URL;

  const root = app.getAppPath();
  const vitePath = path.join(root, 'client', 'node_modules', 'vite', 'bin', 'vite.js');
  await startOwnedNodeProcess(vitePath, path.join(root, 'client'), {
    VITE_API_TARGET: `http://127.0.0.1:${apiPort}`,
  }, 'vite', ['--host', '127.0.0.1', '--port', '5173', '--strictPort']);
  return DEV_URL;
}

async function startPackagedApplication() {
  const existingApi = await getHealthResponse(DEFAULT_API_PORT);
  if (existingApi) {
    const page = await getHttpResponse(`http://127.0.0.1:${DEFAULT_API_PORT}/`);
    if (isSalaryTrackHtml(page)) return `http://127.0.0.1:${DEFAULT_API_PORT}`;
    throw new Error('A local API is already running on port 5000, but it does not serve the desktop app. Close that API and restart Salary Track to avoid starting a duplicate backend.');
  }

  const root = app.getAppPath();
  const userDataPath = app.getPath('userData');
  await ensurePackagedConfiguration(userDataPath);
  const clientDist = path.join(root, 'client', 'dist');
  const serverPath = path.join(root, 'server', 'server.js');
  const port = await startOwnedNodeProcess(serverPath, userDataPath, {
    PORT: '0',
    DESKTOP_MODE: '1',
    NODE_ENV: 'production',
    CLIENT_DIST: clientDist,
  }, 'api');
  const url = `http://127.0.0.1:${port}`;
  const page = await waitForHttp(url, backendProcess);
  if (!isSalaryTrackHtml(page)) {
    throw new Error('The packaged Salary Track interface could not be loaded. Rebuild the installer and try again.');
  }
  return url;
}

async function ensurePackagedConfiguration(userDataPath) {
  await fs.mkdir(userDataPath, { recursive: true });
  const envPath = path.join(userDataPath, '.env');
  try {
    await fs.access(envPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const config = [
      'MONGODB_URI=mongodb://127.0.0.1:27017/finance_tracker?replicaSet=rs0',
      `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`,
      '',
    ].join('\n');
    try {
      await fs.writeFile(envPath, config, { flag: 'wx' });
    } catch (writeError) {
      if (writeError.code !== 'EEXIST') throw writeError;
    }
  }
}

function startOwnedNodeProcess(scriptPath, workingDirectory, overrides, kind, args = []) {
  const executable = app.isPackaged
    ? process.execPath
    : (process.env.npm_node_execpath || process.execPath);
  const environment = {
    ...process.env,
    ...overrides,
  };
  if (app.isPackaged || !process.env.npm_node_execpath) {
    environment.ELECTRON_RUN_AS_NODE = '1';
  }

  const child = spawn(executable, [scriptPath, ...args], {
    cwd: workingDirectory,
    env: environment,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  if (kind === 'api') backendProcess = child;
  if (kind === 'vite') viteProcess = child;

  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-8000);
  });
  child.once('error', () => {
    if (!shuttingDown && !stoppingChildren && mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(pageUrl('Salary Track service error', startupErrorMessage(kind, stderr)));
    }
  });
  child.once('exit', (code) => {
    if (!shuttingDown && !stoppingChildren && code !== 0 && mainWindow && !mainWindow.isDestroyed()) {
      void mainWindow.loadURL(pageUrl('Salary Track service stopped', startupErrorMessage(kind, stderr)));
    }
  });

  if (kind === 'api') return waitForApiReady(child, stderr);
  return waitForHttp(DEV_URL, child)
    .then((response) => {
      if (!isSalaryTrackHtml(response)) {
        throw new Error('Port 5173 is occupied by a different application. Close it and run `npm run desktop` again.');
      }
    })
    .catch((error) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        throw new Error(startupErrorMessage(kind, stderr));
      }
      throw error;
    });
}

function startupErrorMessage(kind, stderr) {
  if (/whitelist|IP that isn't whitelisted/i.test(stderr)) {
    return 'Could not connect to MongoDB Atlas. Your current IP address is not whitelisted in the MongoDB Atlas Network Access list. Please add your current IP address in the Atlas dashboard and restart.';
  }
  if (/MongoDB Atlas/i.test(stderr)) {
    return 'Could not connect to the configured MongoDB Atlas cluster. Check your internet connection and Atlas cluster status.';
  }
  if (/Could not connect to.*local MongoDB|Start the MongoDB Windows service/i.test(stderr)) {
    return 'Could not connect to the configured local MongoDB database. Check that the MongoDB service is running and verify the app configuration.';
  }
  if (/Could not connect to MongoDB|MongoDB is unavailable/i.test(stderr)) {
    return 'Could not connect to the configured MongoDB database. Verify your database connection settings and network connection.';
  }
  if (/JWT_SECRET is missing/i.test(stderr)) {
    return 'JWT_SECRET is missing from the local application configuration.';
  }
  if (kind === 'vite') {
    return 'The Vite development server could not start. Check whether port 5173 is already in use.';
  }
  return 'The local API did not start. Check the database configuration and restart Salary Track.';
}

function waitForApiReady(child, initialStderr) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let output = '';
    let stderr = initialStderr;
    const timer = setTimeout(() => {
      finish(new Error(startupErrorMessage('api', stderr)));
      child.kill();
    }, STARTUP_TIMEOUT_MS);

    function finish(error, port) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(port);
    }

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output = `${output}${chunk}`.slice(-4000);
      const match = output.match(/SALARY_TRACK_API_READY:(\d+)/);
      if (match) finish(null, Number(match[1]));
    });
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-8000);
    });
    child.once('error', () => finish(new Error(startupErrorMessage('api', stderr))));
    child.once('exit', () => finish(new Error(startupErrorMessage('api', stderr))));
  });
}

async function isHealthyApi(port) {
  return Boolean(await getHealthResponse(port));
}

async function getHealthResponse(port) {
  try {
    const response = await getHttpResponse(`http://127.0.0.1:${port}/api/health`, HEALTH_TIMEOUT_MS);
    if (response.statusCode !== 200) return null;
    const data = JSON.parse(response.body);
    return data.status === 'ok' ? data : null;
  } catch {
    return null;
  }
}

async function isSalaryTrackPage(url) {
  try {
    return isSalaryTrackHtml(await getHttpResponse(url, HEALTH_TIMEOUT_MS));
  } catch {
    return false;
  }
}

function isSalaryTrackHtml(response) {
  return response.statusCode === 200
    && String(response.headers['content-type'] || '').includes('text/html')
    && response.body.includes('id="root"');
}

function getHttpResponse(url, timeoutMs = HEALTH_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { timeout: timeoutMs, family: 4 }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        if (body.length < 32768) body += chunk;
      });
      response.on('end', () => resolve({
        statusCode: response.statusCode,
        headers: response.headers,
        body,
      }));
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error('Local service request timed out.')));
    request.once('error', reject);
  });
}

async function waitForHttp(url, child) {
  const startedAt = Date.now();
  let lastError;
  while (Date.now() - startedAt < STARTUP_TIMEOUT_MS) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error('The local application service stopped before it became ready.');
    }
    try {
      return await getHttpResponse(url, 1000);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error(lastError ? 'The local application service did not respond in time.' : 'The local application service did not become ready in time.');
}

app.on('before-quit', (event) => {
  if (shuttingDown) return;
  shuttingDown = true;
  if (![backendProcess, viteProcess].some(Boolean)) return;

  event.preventDefault();
  stopOwnedChildren().then(() => app.quit());
});

function stopOwnedChildren() {
  stoppingChildren = true;
  const children = [backendProcess, viteProcess].filter(Boolean);
  return Promise.all(children.map(stopOwnedProcess));
}

function stopOwnedProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill();
  });
}
