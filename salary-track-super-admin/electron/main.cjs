'use strict';

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');

const APP_ID = 'com.salarytrack.superadmin';
const rawApiUrl = (process.env.SALARY_TRACK_API_URL || 'https://salary-track-api.onrender.com').replace(/\/+$/, '');
const API_URL = rawApiUrl.replace(/\/api$/i, '');
const ALLOWED_ADMIN_PATH = /^\/api\/admin\/(?:setup\/(?:status|initialize)|auth\/(?:login|logout|me|recovery\/(?:verify|reset))|dashboard|users(?:\/[a-f0-9]{24})?(?:\/(?:block|unblock|permanent-delete))?|analytics|monitoring|activity-logs|settings(?:\/(?:profile|password|activity-inactivity))?)(?:\?.*)?$/i;
const isDev = process.argv.includes('--dev');
let mainWindow;
let adminToken = null;
const APP_ICON = path.join(__dirname, '..', 'assets', 'icons', 'salary-track-super-admin.ico');

function safeFileLog(message) {
  try {
    const fs = require('node:fs');
    const os = require('node:os');
    const logPath = path.join(os.tmpdir(), 'salary-track-super-admin.log');
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`);
  } catch {
    // Logging must never terminate Electron.
  }
}

for (const stream of [process.stdout, process.stderr]) {
  if (stream && typeof stream.on === 'function') {
    stream.on('error', (error) => {
      if (error?.code !== 'EPIPE') safeFileLog(`Console stream error: ${error?.message || String(error)}`);
    });
  }
}

process.on('uncaughtException', (error) => {
  if (error?.code === 'EPIPE') {
    safeFileLog('Ignored EPIPE from unavailable console output.');
    return;
  }
  safeFileLog(`Uncaught exception: ${error?.stack || error?.message || String(error)}`);
  if (mainWindow && !mainWindow.isDestroyed()) {
    void mainWindow.webContents.executeJavaScript(
      `window.dispatchEvent(new CustomEvent('salary-admin-fatal-error', { detail: ${JSON.stringify(error?.message || 'An unexpected application error occurred.')}}))`,
    ).catch(() => {});
  }
});

process.on('unhandledRejection', (reason) => {
  const message = reason?.stack || reason?.message || String(reason);
  safeFileLog(`Unhandled rejection: ${message}`);
});

app.setName('Salary Track Super Admin');
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: 'Salary Track Super Admin',
    icon: APP_ICON,
    backgroundColor: '#f5f7fb',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    void mainWindow.loadURL('http://127.0.0.1:4173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.handle('app-version', () => app.getVersion());

ipcMain.handle('admin-api-request', async (_event, request) => {
  const method = String(request.method || 'GET').toUpperCase();
  const pathValue = String(request.path || '');
  const crypto = require('node:crypto');
  const routeFingerprint = pathValue.includes('/users/')
    ? crypto.createHash('sha256').update(pathValue).digest('hex').slice(0, 8)
    : '-';
  safeFileLog(`IPC delete diagnostic: method=${method} routeFingerprint=${routeFingerprint}`);
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method) || !ALLOWED_ADMIN_PATH.test(pathValue)) {
    return { ok: false, status: 400, message: 'Invalid admin API request.' };
  }

  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;

  let body = undefined;
  if (method !== 'GET') {
    if (request.body !== undefined && (typeof request.body !== 'object' || request.body === null || Array.isArray(request.body))) {
      return { ok: false, status: 400, message: 'Invalid admin request body.' };
    }
    const encodedBody = JSON.stringify(request.body || {});
    if (Buffer.byteLength(encodedBody, 'utf8') > 16384) {
      return { ok: false, status: 413, message: 'Admin request body is too large.' };
    }
    body = encodedBody;
  }

  try {
    safeFileLog(`HTTP delete diagnostic: method=${method} url=${API_URL}/api/admin/users/[selected-user]`);
    const response = await fetch(`${API_URL}${pathValue}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(30000),
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text || 'Invalid server response.' }; }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: data.message || `Admin API request failed (${response.status}).`,
      };
    }

    if (pathValue === '/api/admin/auth/login' && data.token) {
      adminToken = data.token;
    }
    if (pathValue === '/api/admin/auth/logout') {
      adminToken = null;
    }
    return { ok: true, status: response.status, data };
  } catch (error) {
    const message = error?.name === 'TimeoutError'
      ? 'The backend did not respond before the 30-second timeout.'
      : 'The backend is unavailable. Check your internet connection and try again.';
    safeFileLog(`Admin API request failed: ${error?.stack || error?.message || String(error)}`);
    return { ok: false, status: 503, message };
  }
});

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(createWindow);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
