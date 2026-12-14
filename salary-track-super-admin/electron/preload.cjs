'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);
const ALLOWED_PATHS = /^\/api\/admin\/(?:setup\/(?:status|initialize)|auth\/(?:login|logout|me|recovery\/(?:verify|reset))|dashboard|users(?:\/[a-f0-9]{24})?(?:\/(?:block|unblock|permanent-delete))?|analytics|monitoring|activity-logs|settings(?:\/(?:profile|password|activity-inactivity))?)(?:\?.*)?$/i;

contextBridge.exposeInMainWorld('salaryAdmin', {
  request: async (method, path, body) => {
    if (!ALLOWED_METHODS.has(method) || !ALLOWED_PATHS.test(path)) {
      throw new Error('The requested admin operation is not allowed.');
    }
    const response = await ipcRenderer.invoke('admin-api-request', { method, path, body });
    if (!response?.ok) {
      const error = new Error(response?.message || 'Admin API request failed.');
      error.status = response?.status;
      throw error;
    }
    return response.data;
  },
  getVersion: () => ipcRenderer.invoke('app-version'),
});
