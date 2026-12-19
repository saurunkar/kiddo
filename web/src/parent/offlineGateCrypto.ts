/**
 * Offline Parent Gate Cryptography & WebAuthn Passkey Helper
 *
 * SECURITY INVARIANTS:
 * - NEVER stores the Google Authenticator RFC 6238 TOTP secret anywhere on disk
 *   (not in localStorage, sessionStorage, or IndexedDB).
 * - NEVER stores child PII (display_name) or session auth tokens on disk.
 * - Offline PIN is a separate parent-chosen 6-digit local code derived via
 *   WebCrypto `crypto.subtle` PBKDF2-SHA256 with 210,000 iterations and a
 *   cryptographically random 16-byte salt, compared in constant time.
 * - WebAuthn Device Passkey uses platform authenticator (`userVerification: 'required'`),
 *   persisting only the public credential ID descriptor.
 */

export const PBKDF2_ITERATIONS = 210_000;
export const PBKDF2_SALT_BYTES = 16;
export const PBKDF2_DERIVED_BITS = 256;

const OFFLINE_PIN_STORAGE_SLOT = 'mama.offline_pin_verifier.v1';
const OFFLINE_PASSKEY_STORAGE_SLOT = 'mama.offline_biometric_cred.v1';

const MAX_OFFLINE_PIN_ATTEMPTS = 5;
const OFFLINE_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

interface StoredOfflinePinRecord {
  version: 1;
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  digestB64: string;
  failedAttempts: number;
  lockedUntilMs: number | null;
  updatedAtIso: string;
}

interface StoredOfflinePasskeyRecord {
  version: 1;
  credentialIdB64Url: string;
  rpId: string;
  createdAtIso: string;
}

export interface OfflinePinVerifyResult {
  verified: boolean;
  lockedUntilMs?: number | null;
  remainingAttempts?: number;
  error?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64Url: string): Uint8Array {
  const padded = b64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePbkdf2Sha256(
  pin: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this browser context.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt.byteLength);
  saltBuffer.set(salt);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_DERIVED_BITS
  );
  return new Uint8Array(bits);
}

function readPinRecord(): StoredOfflinePinRecord | null {
  try {
    const raw = window.localStorage.getItem(OFFLINE_PIN_STORAGE_SLOT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOfflinePinRecord>;
    if (
      parsed.version !== 1 ||
      parsed.algorithm !== 'PBKDF2-SHA256' ||
      typeof parsed.iterations !== 'number' ||
      parsed.iterations < PBKDF2_ITERATIONS ||
      typeof parsed.saltB64 !== 'string' ||
      typeof parsed.digestB64 !== 'string'
    ) {
      return null;
    }
    return {
      version: 1,
      algorithm: 'PBKDF2-SHA256',
      iterations: parsed.iterations,
      saltB64: parsed.saltB64,
      digestB64: parsed.digestB64,
      failedAttempts: typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0,
      lockedUntilMs: typeof parsed.lockedUntilMs === 'number' ? parsed.lockedUntilMs : null,
      updatedAtIso: typeof parsed.updatedAtIso === 'string' ? parsed.updatedAtIso : '',
    };
  } catch {
    return null;
  }
}

function writePinRecord(record: StoredOfflinePinRecord): void {
  window.localStorage.setItem(OFFLINE_PIN_STORAGE_SLOT, JSON.stringify(record));
}

export function isValidSixDigitPin(pin: string): boolean {
  return /^\d{6}$/.test(pin.trim());
}

export function isOfflinePinConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  return readPinRecord() !== null;
}

export function getOfflinePinLockoutRemainingSec(nowMs: number = Date.now()): number {
  if (typeof window === 'undefined') return 0;
  const record = readPinRecord();
  if (!record || !record.lockedUntilMs) return 0;
  if (record.lockedUntilMs <= nowMs) return 0;
  return Math.ceil((record.lockedUntilMs - nowMs) / 1000);
}

/**
 * Hash and store a separate local 6-digit Offline PIN using PBKDF2-SHA256
 * (210,000 iterations + 16-byte CSPRNG salt).
 */
export async function setupOfflinePin(pin: string): Promise<void> {
  const normalized = pin.trim();
  if (!isValidSixDigitPin(normalized)) {
    throw new Error('Offline Parent PIN must be exactly 6 digits (0-9).');
  }
  const salt = new Uint8Array(PBKDF2_SALT_BYTES);
  crypto.getRandomValues(salt);
  const digest = await derivePbkdf2Sha256(normalized, salt, PBKDF2_ITERATIONS);

  const record: StoredOfflinePinRecord = {
    version: 1,
    algorithm: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    digestB64: bytesToBase64(digest),
    failedAttempts: 0,
    lockedUntilMs: null,
    updatedAtIso: new Date().toISOString(),
  };
  writePinRecord(record);
}

/**
 * Verify a 6-digit Offline PIN against the stored PBKDF2-SHA256 verifier
 * with constant-time comparison and 5-attempt lockout protection.
 */
export async function verifyOfflinePin(pin: string): Promise<OfflinePinVerifyResult> {
  const normalized = pin.trim();
  if (!isValidSixDigitPin(normalized)) {
    return { verified: false, error: 'Enter a 6-digit Offline Parent PIN.' };
  }

  const record = readPinRecord();
  if (!record) {
    return { verified: false, error: 'Offline Parent PIN is not configured on this device.' };
  }

  const nowMs = Date.now();
  if (record.lockedUntilMs && record.lockedUntilMs > nowMs) {
    return {
      verified: false,
      lockedUntilMs: record.lockedUntilMs,
      remainingAttempts: 0,
      error: 'Too many failed Offline PIN attempts. Please wait for lockout expiry.',
    };
  }

  const salt = base64ToBytes(record.saltB64);
  const expectedDigest = base64ToBytes(record.digestB64);
  if (salt.byteLength < PBKDF2_SALT_BYTES) {
    return { verified: false, error: 'Stored Offline PIN salt is invalid; please reset PIN.' };
  }

  const candidateDigest = await derivePbkdf2Sha256(normalized, salt, record.iterations);
  const matched = timingSafeEqualBytes(candidateDigest, expectedDigest);

  if (matched) {
    writePinRecord({
      ...record,
      failedAttempts: 0,
      lockedUntilMs: null,
    });
    return { verified: true, remainingAttempts: MAX_OFFLINE_PIN_ATTEMPTS };
  }

  const failedAttempts = (record.lockedUntilMs && record.lockedUntilMs <= nowMs ? 0 : record.failedAttempts) + 1;
  const lockedUntilMs = failedAttempts >= MAX_OFFLINE_PIN_ATTEMPTS ? nowMs + OFFLINE_LOCKOUT_MS : null;
  writePinRecord({
    ...record,
    failedAttempts,
    lockedUntilMs,
  });

  const remainingAttempts = Math.max(0, MAX_OFFLINE_PIN_ATTEMPTS - failedAttempts);
  return {
    verified: false,
    lockedUntilMs,
    remainingAttempts,
    error: lockedUntilMs
      ? 'Too many incorrect Offline PIN attempts. Locked for 15 minutes.'
      : `Incorrect Offline PIN (${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} left).`,
  };
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

function readPasskeyRecord(): StoredOfflinePasskeyRecord | null {
  try {
    const raw = window.localStorage.getItem(OFFLINE_PASSKEY_STORAGE_SLOT);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredOfflinePasskeyRecord>;
    if (
      parsed.version !== 1 ||
      typeof parsed.credentialIdB64Url !== 'string' ||
      !parsed.credentialIdB64Url
    ) {
      return null;
    }
    return {
      version: 1,
      credentialIdB64Url: parsed.credentialIdB64Url,
      rpId: typeof parsed.rpId === 'string' ? parsed.rpId : window.location.hostname || 'localhost',
      createdAtIso: typeof parsed.createdAtIso === 'string' ? parsed.createdAtIso : '',
    };
  } catch {
    return null;
  }
}

export function isOfflinePasskeyConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  return readPasskeyRecord() !== null;
}

/**
 * Enroll a platform biometric / device PIN WebAuthn credential (`userVerification: 'required'`).
 */
export async function enrollOfflinePasskey(): Promise<boolean> {
  if (!isWebAuthnSupported()) {
    throw new Error('Device Biometric / Passkey requires HTTPS or localhost with WebAuthn support.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const userId = new Uint8Array(16);
  crypto.getRandomValues(userId);
  const rpId = window.location.hostname || 'localhost';

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Mama Parent Gate',
        id: rpId,
      },
      user: {
        id: userId,
        name: 'parent-gate@mama.local',
        displayName: 'Mama Parent Gate',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential || !credential.rawId) {
    return false;
  }

  const record: StoredOfflinePasskeyRecord = {
    version: 1,
    credentialIdB64Url: bytesToBase64Url(new Uint8Array(credential.rawId)),
    rpId,
    createdAtIso: new Date().toISOString(),
  };
  window.localStorage.setItem(OFFLINE_PASSKEY_STORAGE_SLOT, JSON.stringify(record));
  return true;
}

/**
 * Verify the parent using the enrolled platform biometric WebAuthn credential
 * (`userVerification: 'required'`).
 */
export async function verifyOfflinePasskey(): Promise<boolean> {
  if (!isWebAuthnSupported()) {
    throw new Error('WebAuthn Device Biometric is not supported in this browser.');
  }
  const record = readPasskeyRecord();
  if (!record) {
    throw new Error('No Device Biometric Passkey is registered yet.');
  }

  const challenge = new Uint8Array(32);
  crypto.getRandomValues(challenge);
  const credBytes = base64UrlToBytes(record.credentialIdB64Url);
  const credBuffer = new Uint8Array(credBytes.byteLength);
  credBuffer.set(credBytes);

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: record.rpId || window.location.hostname || 'localhost',
      allowCredentials: [
        {
          type: 'public-key',
          id: credBuffer,
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  return Boolean(assertion && assertion.rawId && assertion.rawId.byteLength > 0);
}

export function clearOfflineGateCredentials(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_PIN_STORAGE_SLOT);
    window.localStorage.removeItem(OFFLINE_PASSKEY_STORAGE_SLOT);
  } catch {
    // Ignore storage removal errors in restricted browsing modes.
  }
}
