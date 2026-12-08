const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}/api${path}`, {
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || `Request failed (${response.status}).`);
    error.status = response.status;
    if (data.limitStatus) error.limitStatus = data.limitStatus;
    if (data.requiresConfirmation) error.requiresConfirmation = true;
    throw error;
  }
  return data;
}

export const api = {
  get: (path, options) => request(path, options),
  post: (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) }),
  patch: (path, body) => request(path, { method: 'PATCH', body: JSON.stringify(body) }),
  delete: (path) => request(path, { method: 'DELETE' }),
};

const currencyLocales = {
  INR: 'en-IN',
  USD: 'en-US',
  EUR: 'en-IE',
  GBP: 'en-GB',
  AED: 'en-AE',
  SGD: 'en-SG',
  CAD: 'en-CA',
  AUD: 'en-AU',
  JPY: 'ja-JP',
};
const currencySymbols = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'د.إ',
  SGD: 'S$',
  CAD: 'C$',
  AUD: 'A$',
  JPY: '¥',
};

export function formatMoney(value = 0, currency = 'INR') {
  const parts = new Intl.NumberFormat(currencyLocales[currency] || 'en-IN', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
  }).formatToParts(Number(value) || 0);
  return parts.map((part) => part.type === 'currency' ? (currencySymbols[currency] || part.value) : part.value).join('');
}

export function currencySymbol(currency = 'INR') {
  return currencySymbols[currency] || currency;
}

export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function displayDate(value) {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
