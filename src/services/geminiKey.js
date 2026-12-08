const ENV_KEY = import.meta.env?.DEV ? String(import.meta.env?.VITE_GEMINI_API_KEY || '') : '';
const storageKey = (orgId) => `namat.gemini.api-key:${orgId}`;

function readStored(orgId) {
  try {
    return window.localStorage.getItem(storageKey(orgId)) || '';
  } catch {
    return '';
  }
}

// The key stays in this browser only (never sent to the database). The environment key is read in development builds only,
// matching the assistant, so production bundles never embed a secret.
export function getGeminiKey(orgId) {
  return readStored(orgId) || ENV_KEY;
}

export function getGeminiKeySource(orgId) {
  if (readStored(orgId)) return 'browser';
  return ENV_KEY ? 'env' : null;
}

export function isValidGeminiKey(value) {
  return /^[A-Za-z0-9_-]{20,200}$/.test(String(value || '').trim());
}

export function saveGeminiKey(orgId, value) {
  const key = String(value || '').trim();
  if (!isValidGeminiKey(key)) throw new Error('INVALID_KEY_FORMAT');
  window.localStorage.setItem(storageKey(orgId), key);
}

export function removeGeminiKey(orgId) {
  try {
    window.localStorage.removeItem(storageKey(orgId));
  } catch {
    // Nothing stored or storage unavailable.
  }
}
