"use client";

export interface BiometricEnrollmentRecord {
  email: string;
  uid: string;
  displayName: string;
  credentialId: string; // base64url encoded
  enrolledAt: number;
  encryptedVault?: {
    ciphertext: string;
    iv: string;
    salt: string;
  };
}

const REMEMBERED_EMAIL_KEY = "rupeeflow_remembered_email";
const REMEMBER_PREF_KEY = "rupeeflow_remember_email_enabled";
const BIOMETRIC_ENROLLMENTS_KEY = "rupeeflow_biometric_enrollments_v1";
const BIOMETRIC_LOCK_STATE_KEY = "rupeeflow_biometric_locked";
const BIOMETRIC_UNLOCKED_SESSION_KEY = "rupeeflow_biometric_session_unlocked";
const BIOMETRIC_PROMPT_DISMISSED_KEY = "rupeeflow_biometric_prompt_dismissed";
const LAST_ACTIVE_TIMESTAMP_KEY = "rupeeflow_last_active_ts";
const BACKGROUND_HIDDEN_TIMESTAMP_KEY = "rupeeflow_bg_hidden_ts";
const RETURN_PATH_KEY = "rupeeflow_lock_return_path";

// Thresholds: 2+ minutes in background or 30 minutes of inactivity
export const BACKGROUND_LOCK_THRESHOLD_MS = 2 * 60 * 1000;
export const INACTIVITY_LOCK_THRESHOLD_MS = 30 * 60 * 1000;

// Ephemeral in-memory password handoff (never persisted in plaintext; auto-expires in 2 minutes)
let ephemeralLoginSecret: {
  email: string;
  secret: string;
  expiresAt: number;
} | null = null;

export function setEphemeralLoginSecret(email: string, secret: string): void {
  ephemeralLoginSecret = {
    email: email.trim().toLowerCase(),
    secret,
    expiresAt: Date.now() + 2 * 60 * 1000,
  };
}

export function consumeEphemeralLoginSecret(email: string): string | null {
  if (!ephemeralLoginSecret) return null;
  if (Date.now() > ephemeralLoginSecret.expiresAt) {
    ephemeralLoginSecret = null;
    return null;
  }
  if (ephemeralLoginSecret.email !== email.trim().toLowerCase()) {
    return null;
  }
  const secret = ephemeralLoginSecret.secret;
  ephemeralLoginSecret = null;
  return secret;
}

export function hasEphemeralLoginSecret(email: string | null | undefined): boolean {
  if (!email || !ephemeralLoginSecret) return false;
  if (Date.now() > ephemeralLoginSecret.expiresAt) {
    ephemeralLoginSecret = null;
    return false;
  }
  return ephemeralLoginSecret.email === email.trim().toLowerCase();
}

function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBuffer(base64url: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return buffer;
}

async function deriveVaultKey(
  credentialId: string,
  email: string,
  saltBuffer: ArrayBuffer
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(`${credentialId}::${email.trim().toLowerCase()}::rupeeflow_v1`),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: saltBuffer,
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptSecretForCredential(
  secret: string,
  credentialId: string,
  email: string
): Promise<{ ciphertext: string; iv: string; salt: string }> {
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveVaultKey(credentialId, email, salt.buffer);
  const encoded = new TextEncoder().encode(secret);
  const encrypted = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded
  );
  return {
    ciphertext: bufferToBase64Url(encrypted),
    iv: bufferToBase64Url(iv.buffer),
    salt: bufferToBase64Url(salt.buffer),
  };
}

async function decryptSecretForCredential(
  vault: { ciphertext: string; iv: string; salt: string },
  credentialId: string,
  email: string
): Promise<string> {
  const saltBuffer = base64UrlToBuffer(vault.salt);
  const ivBuffer = base64UrlToBuffer(vault.iv);
  const cipherBuffer = base64UrlToBuffer(vault.ciphertext);
  const key = await deriveVaultKey(credentialId, email, saltBuffer);
  const decrypted = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(ivBuffer) },
    key,
    cipherBuffer
  );
  return new TextDecoder().decode(decrypted);
}

export function getRememberEmailPreference(): boolean {
  if (typeof window === "undefined") return true;
  const pref = window.localStorage.getItem(REMEMBER_PREF_KEY);
  return pref === null ? true : pref === "true";
}

export function setRememberEmailPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(REMEMBER_PREF_KEY, enabled ? "true" : "false");
  if (!enabled) {
    window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
  }
}

export function getRememberedEmail(): string {
  if (typeof window === "undefined") return "";
  if (!getRememberEmailPreference()) return "";
  return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
}

export function setRememberedEmail(email: string): void {
  if (typeof window === "undefined") return;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) {
    window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    return;
  }
  window.localStorage.setItem(REMEMBERED_EMAIL_KEY, trimmed);
}

export function clearRememberedEmail(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
}

function getEnrollmentsMap(): Record<string, BiometricEnrollmentRecord> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(BIOMETRIC_ENROLLMENTS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, BiometricEnrollmentRecord>;
  } catch {
    return {};
  }
}

function saveEnrollmentsMap(
  map: Record<string, BiometricEnrollmentRecord>
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(BIOMETRIC_ENROLLMENTS_KEY, JSON.stringify(map));
}

export function getBiometricEnrollmentForEmail(
  email: string | null | undefined
): BiometricEnrollmentRecord | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  const map = getEnrollmentsMap();
  return map[normalized] || null;
}

export function getPrimaryBiometricEnrollment(): BiometricEnrollmentRecord | null {
  const remembered = getRememberedEmail();
  if (remembered) {
    const byRemembered = getBiometricEnrollmentForEmail(remembered);
    if (byRemembered) return byRemembered;
  }
  const map = getEnrollmentsMap();
  const records = Object.values(map).sort(
    (a, b) => (b.enrolledAt || 0) - (a.enrolledAt || 0)
  );
  return records[0] || null;
}

export function isBiometricEnrolledForEmail(
  email: string | null | undefined
): boolean {
  return !!getBiometricEnrollmentForEmail(email);
}

export async function syncBiometricVaultOnPasswordLogin(
  email: string,
  passwordSecret: string
): Promise<void> {
  if (typeof window === "undefined") return;
  const normalized = email.trim().toLowerCase();
  const map = getEnrollmentsMap();
  const existing = map[normalized];
  if (!existing) return;
  try {
    const encryptedVault = await encryptSecretForCredential(
      passwordSecret,
      existing.credentialId,
      normalized
    );
    map[normalized] = {
      ...existing,
      encryptedVault,
    };
    saveEnrollmentsMap(map);
  } catch {
    // Ignore vault sync failures
  }
}

export async function isPlatformBiometricSupported(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (
    !window.PublicKeyCredential ||
    typeof window.PublicKeyCredential
      .isUserVerifyingPlatformAuthenticatorAvailable !== "function"
  ) {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enrollBiometricForUser(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  passwordSecret?: string | null;
}): Promise<BiometricEnrollmentRecord> {
  if (typeof window === "undefined" || !navigator.credentials) {
    throw new Error("WebAuthn is not supported in this browser.");
  }

  const normalizedEmail = params.email.trim().toLowerCase();
  const displayName =
    params.displayName?.trim() ||
    normalizedEmail.split("@")[0] ||
    "RupeeFlow User";

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const userIdBytes = new TextEncoder().encode(params.uid || normalizedEmail);

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge,
    rp: {
      name: "RupeeFlow Financial Manager",
      id: window.location.hostname,
    },
    user: {
      id: userIdBytes,
      name: normalizedEmail,
      displayName,
    },
    pubKeyCredParams: [
      { type: "public-key", alg: -7 }, // ES256
      { type: "public-key", alg: -257 }, // RS256
    ],
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
      residentKey: "preferred",
    },
    timeout: 60000,
    attestation: "none",
  };

  const credential = (await navigator.credentials.create({
    publicKey,
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error("Biometric enrollment was cancelled.");
  }

  const credentialId = bufferToBase64Url(credential.rawId);
  const secretToEncrypt =
    params.passwordSecret || consumeEphemeralLoginSecret(normalizedEmail);

  let encryptedVault: BiometricEnrollmentRecord["encryptedVault"] | undefined;
  if (secretToEncrypt) {
    try {
      encryptedVault = await encryptSecretForCredential(
        secretToEncrypt,
        credentialId,
        normalizedEmail
      );
    } catch {
      encryptedVault = undefined;
    }
  }

  const record: BiometricEnrollmentRecord = {
    email: normalizedEmail,
    uid: params.uid,
    displayName,
    credentialId,
    enrolledAt: Date.now(),
    encryptedVault,
  };

  const map = getEnrollmentsMap();
  map[normalizedEmail] = record;
  saveEnrollmentsMap(map);
  setRememberedEmail(normalizedEmail);
  markBiometricSessionUnlocked();

  return record;
}

export function removeBiometricForEmail(email: string | null | undefined): void {
  if (!email) return;
  const normalized = email.trim().toLowerCase();
  const map = getEnrollmentsMap();
  delete map[normalized];
  saveEnrollmentsMap(map);
  markBiometricSessionUnlocked();
}

export async function verifyBiometricForEmail(email: string): Promise<boolean> {
  if (typeof window === "undefined" || !navigator.credentials) {
    throw new Error("Biometric sensor is not available in this browser.");
  }

  const record = getBiometricEnrollmentForEmail(email);
  if (!record) {
    throw new Error("Biometric Quick Unlock is not enrolled for this account.");
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);

  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge,
    rpId: window.location.hostname,
    allowCredentials: [
      {
        type: "public-key",
        id: base64UrlToBuffer(record.credentialId),
        transports: ["internal"],
      },
    ],
    userVerification: "required",
    timeout: 60000,
  };

  const assertion = await navigator.credentials.get({ publicKey });
  if (!assertion) {
    return false;
  }

  markBiometricSessionUnlocked();
  return true;
}

export async function verifyBiometricAndGetCredentials(email: string): Promise<{
  verified: boolean;
  email: string;
  decryptedPassword: string | null;
}> {
  const normalized = email.trim().toLowerCase();
  const record = getBiometricEnrollmentForEmail(normalized);
  if (!record) {
    throw new Error(
      "Fingerprint / Face ID is not yet set up for this account on this device."
    );
  }

  const verified = await verifyBiometricForEmail(normalized);
  if (!verified) {
    return { verified: false, email: normalized, decryptedPassword: null };
  }

  let decryptedPassword: string | null = null;
  if (record.encryptedVault) {
    try {
      decryptedPassword = await decryptSecretForCredential(
        record.encryptedVault,
        record.credentialId,
        normalized
      );
    } catch {
      decryptedPassword = null;
    }
  }

  return {
    verified: true,
    email: normalized,
    decryptedPassword,
  };
}

export function isBiometricSetupPromptDismissed(email: string): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.sessionStorage.getItem(
      `${BIOMETRIC_PROMPT_DISMISSED_KEY}_${email.trim().toLowerCase()}`
    ) === "true"
  );
}

export function dismissBiometricSetupPrompt(email: string): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    `${BIOMETRIC_PROMPT_DISMISSED_KEY}_${email.trim().toLowerCase()}`,
    "true"
  );
}

export function lockBiometricSession(returnPath?: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(BIOMETRIC_LOCK_STATE_KEY, "true");
  window.sessionStorage.removeItem(BIOMETRIC_UNLOCKED_SESSION_KEY);
  if (returnPath && returnPath.startsWith("/dashboard")) {
    window.sessionStorage.setItem(RETURN_PATH_KEY, returnPath);
  }
}

export function markBiometricSessionUnlocked(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(BIOMETRIC_LOCK_STATE_KEY, "false");
  window.sessionStorage.setItem(BIOMETRIC_UNLOCKED_SESSION_KEY, "true");
  const now = Date.now().toString();
  window.localStorage.setItem(LAST_ACTIVE_TIMESTAMP_KEY, now);
  window.localStorage.removeItem(BACKGROUND_HIDDEN_TIMESTAMP_KEY);
}

export function consumeLockReturnPath(): string {
  if (typeof window === "undefined") return "/dashboard";
  const saved = window.sessionStorage.getItem(RETURN_PATH_KEY);
  window.sessionStorage.removeItem(RETURN_PATH_KEY);
  return saved && saved.startsWith("/dashboard") ? saved : "/dashboard";
}

export function isBiometricSessionLocked(
  email: string | null | undefined
): boolean {
  if (typeof window === "undefined" || !email) return false;
  if (!isBiometricEnrolledForEmail(email)) return false;

  const explicitLock =
    window.localStorage.getItem(BIOMETRIC_LOCK_STATE_KEY) === "true";
  if (explicitLock) return true;

  const unlockedInThisSession =
    window.sessionStorage.getItem(BIOMETRIC_UNLOCKED_SESSION_KEY) === "true";
  if (!unlockedInThisSession) {
    return true;
  }

  const lastActiveRaw = window.localStorage.getItem(LAST_ACTIVE_TIMESTAMP_KEY);
  if (lastActiveRaw) {
    const elapsed = Date.now() - Number(lastActiveRaw);
    if (elapsed >= INACTIVITY_LOCK_THRESHOLD_MS) {
      return true;
    }
  }

  return false;
}

export function recordUserActivity(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LAST_ACTIVE_TIMESTAMP_KEY, Date.now().toString());
}

export function recordBackgroundHidden(): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    BACKGROUND_HIDDEN_TIMESTAMP_KEY,
    Date.now().toString()
  );
}

export function checkBackgroundLockElapsed(
  email: string | null | undefined
): boolean {
  if (typeof window === "undefined" || !email) return false;
  if (!isBiometricEnrolledForEmail(email)) return false;
  const hiddenAtRaw = window.localStorage.getItem(
    BACKGROUND_HIDDEN_TIMESTAMP_KEY
  );
  window.localStorage.removeItem(BACKGROUND_HIDDEN_TIMESTAMP_KEY);
  if (!hiddenAtRaw) return false;
  const elapsed = Date.now() - Number(hiddenAtRaw);
  if (elapsed >= BACKGROUND_LOCK_THRESHOLD_MS) {
    lockBiometricSession(window.location.pathname);
    return true;
  }
  return false;
}
