import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';
import {
  enrollOfflinePasskey,
  getOfflinePinLockoutRemainingSec,
  isOfflinePasskeyConfigured,
  isOfflinePinConfigured,
  isValidSixDigitPin,
  isWebAuthnSupported,
  PBKDF2_ITERATIONS,
  setupOfflinePin,
  verifyOfflinePasskey,
  verifyOfflinePin,
} from './offlineGateCrypto';

export interface ParentGateModalProps {
  open: boolean;
  isOnline: boolean;
  isOfflinePreview: boolean;
  onSuccess: () => void;
  onClose: () => void;
}

interface AdultChallenge {
  promptWords: string;
  expectedAnswer: number;
}

const ADULT_CHALLENGES: readonly AdultChallenge[] = [
  { promptWords: 'Seventeen multiplied by three', expectedAnswer: 51 },
  { promptWords: 'Fourteen multiplied by four', expectedAnswer: 56 },
  { promptWords: 'Nineteen plus twenty-eight', expectedAnswer: 47 },
  { promptWords: 'Sixty-four minus twenty-seven', expectedAnswer: 37 },
  { promptWords: 'Sixteen multiplied by three', expectedAnswer: 48 },
];

function parseTotpError(err: unknown): {
  status?: number;
  code?: string;
  message: string;
  retryAfterSec?: number;
  lockedUntilIso?: string;
} {
  if (!err || typeof err !== 'object') {
    return { message: 'Verification failed. Please try again.' };
  }
  const e = err as Record<string, unknown>;
  const status = typeof e.status === 'number' ? e.status : undefined;
  const detail =
    e.detail && typeof e.detail === 'object' ? (e.detail as Record<string, unknown>) : undefined;
  const code =
    (typeof e.code === 'string' && e.code) ||
    (detail && typeof detail.code === 'string' ? detail.code : undefined);
  const retryAfterSec =
    (typeof e.retry_after_sec === 'number' ? e.retry_after_sec : undefined) ??
    (typeof e.retryAfterSec === 'number' ? e.retryAfterSec : undefined) ??
    (detail && typeof detail.retry_after_sec === 'number' ? detail.retry_after_sec : undefined);
  const lockedUntilIso =
    (typeof e.locked_until === 'string' ? e.locked_until : undefined) ??
    (detail && typeof detail.locked_until === 'string' ? detail.locked_until : undefined);
  const message =
    (detail && typeof detail.message === 'string' && detail.message) ||
    (typeof e.message === 'string' && e.message) ||
    'Invalid verification code.';
  return { status, code, message, retryAfterSec, lockedUntilIso };
}

export const ParentGateModal: React.FC<ParentGateModalProps> = ({
  open,
  isOnline,
  isOfflinePreview,
  onSuccess,
  onClose,
}) => {
  const [checkingSession, setCheckingSession] = useState<boolean>(false);
  const [serverRequiresTotp, setServerRequiresTotp] = useState<boolean>(false);

  const [codeInput, setCodeInput] = useState<string>('');
  const [confirmPinInput, setConfirmPinInput] = useState<string>('');
  const [adultAnswerInput, setAdultAnswerInput] = useState<string>('');
  const [challengeSeed, setChallengeSeed] = useState<number>(0);

  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockoutSec, setLockoutSec] = useState<number>(0);
  const [lockedUntilDisplay, setLockedUntilDisplay] = useState<string | null>(null);
  const [clockSkewNotice, setClockSkewNotice] = useState<{
    warning: boolean;
    skewSec: number | null;
  } | null>(null);

  const [pinConfigured, setPinConfigured] = useState<boolean>(false);
  const [passkeyConfigured, setPasskeyConfigured] = useState<boolean>(false);

  const challenge = useMemo(
    () => ADULT_CHALLENGES[challengeSeed % ADULT_CHALLENGES.length],
    [challengeSeed]
  );

  const useOnlineTotpMode = isOnline && !isOfflinePreview && serverRequiresTotp;

  useEffect(() => {
    if (!open) {
      setCodeInput('');
      setConfirmPinInput('');
      setAdultAnswerInput('');
      setErrorMsg(null);
      setClockSkewNotice(null);
      return;
    }

    setChallengeSeed(Math.floor(Math.random() * 100));
    setPinConfigured(isOfflinePinConfigured());
    setPasskeyConfigured(isOfflinePasskeyConfigured());
    const existingOfflineLock = getOfflinePinLockoutRemainingSec();
    if (existingOfflineLock > 0) {
      setLockoutSec(existingOfflineLock);
    }

    if (!isOnline || isOfflinePreview) {
      setServerRequiresTotp(false);
      setCheckingSession(false);
      return;
    }

    let cancelled = false;
    setCheckingSession(true);
    apiClient
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        const authed = Boolean(status?.authenticated);
        const enrolled = Boolean(status?.totp_enrolled);
        setServerRequiresTotp(authed && enrolled);
      })
      .catch(() => {
        if (!cancelled) {
          setServerRequiresTotp(false);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setCheckingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, isOnline, isOfflinePreview]);

  useEffect(() => {
    if (!open || lockoutSec <= 0) return undefined;
    const id = window.setInterval(() => {
      setLockoutSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, lockoutSec]);

  if (!open) return null;

  const handleOnlineTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMsg('Enter the 6-digit Google Authenticator code.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.verifyTotp(cleaned);
      setCodeInput('');

      if (res?.clock_skew_warning) {
        setClockSkewNotice({
          warning: true,
          skewSec: typeof res.clock_skew_sec === 'number' ? res.clock_skew_sec : null,
        });
        return;
      }

      onSuccess();
    } catch (err) {
      const info = parseTotpError(err);
      if (info.status === 429 || info.code === 'TOTP_LOCKED') {
        const sec = info.retryAfterSec && info.retryAfterSec > 0 ? info.retryAfterSec : 900;
        setLockoutSec(sec);
        setLockedUntilDisplay(
          info.lockedUntilIso
            ? new Date(info.lockedUntilIso).toLocaleTimeString()
            : new Date(Date.now() + sec * 1000).toLocaleTimeString()
        );
        setErrorMsg('Too many failed TOTP attempts. Gate temporarily locked.');
      } else if (info.code === 'TOTP_REPLAY_BLOCKED') {
        setErrorMsg('That 30s code step was already used. Wait for the next code in Authenticator.');
      } else {
        setErrorMsg(info.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOfflinePinVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const result = await verifyOfflinePin(codeInput);
      if (result.verified) {
        setCodeInput('');
        onSuccess();
        return;
      }
      if (result.lockedUntilMs) {
        const sec = Math.max(1, Math.ceil((result.lockedUntilMs - Date.now()) / 1000));
        setLockoutSec(sec);
        setLockedUntilDisplay(new Date(result.lockedUntilMs).toLocaleTimeString());
      }
      setErrorMsg(result.error || 'Incorrect Offline Parent PIN.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Offline PIN check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyVerify = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const verified = await verifyOfflinePasskey();
      if (verified) {
        onSuccess();
      } else {
        setErrorMsg('Device biometric verification did not complete.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Biometric passkey prompt was cancelled or unavailable.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFirstTimeOfflineSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (Number(adultAnswerInput.trim()) !== challenge.expectedAnswer) {
      setErrorMsg('Please solve the adult word problem accurately first.');
      return;
    }
    if (!isValidSixDigitPin(codeInput)) {
      setErrorMsg('Choose a 6-digit local Offline Parent PIN (0-9).');
      return;
    }
    if (codeInput.trim() !== confirmPinInput.trim()) {
      setErrorMsg('Both 6-digit Offline PIN entries must match.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      await setupOfflinePin(codeInput.trim());
      setPinConfigured(true);
      setCodeInput('');
      setConfirmPinInput('');
      setAdultAnswerInput('');
      onSuccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not configure Offline PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleFirstTimeBiometricEnroll = async () => {
    if (Number(adultAnswerInput.trim()) !== challenge.expectedAnswer) {
      setErrorMsg('Solve the adult word problem above before enrolling Device Biometric.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ok = await enrollOfflinePasskey();
      if (ok) {
        setPasskeyConfigured(true);
        setAdultAnswerInput('');
        onSuccess();
      } else {
        setErrorMsg('Device Biometric Passkey enrollment was cancelled.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'WebAuthn enrollment unavailable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Parent Gate Verification"
      data-testid="parent-gate-modal"
    >
      <LiquidGlassSurface cornerRadius={30} className="w-full max-w-md p-6 sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  Play Families Parent Gate
                </span>
                {(!isOnline || isOfflinePreview) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    Local Gate
                  </span>
                )}
              </div>
              <h2 className="text-lg font-bold text-slate-900">Adults Only</h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Parent Gate"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-900/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clock Skew Warning after valid TOTP */}
        {clockSkewNotice?.warning ? (
          <div className="mt-5 space-y-4">
            <div
              role="alert"
              data-testid="totp-clock-skew-warning"
              className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950"
            >
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>Device Clock Drift Detected</span>
              </div>
              <p className="mt-1.5">
                Your phone clock differs from server UTC
                {clockSkewNotice.skewSec ? ` by ~${clockSkewNotice.skewSec}s` : ''}. Enable{' '}
                <strong>Automatic Date &amp; Time</strong> in device settings so Google Authenticator
                codes stay synchronized.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setClockSkewNotice(null);
                onSuccess();
              }}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Continue to Parent Console</span>
            </button>
          </div>
        ) : checkingSession ? (
          <div className="py-8 text-center text-sm font-medium text-slate-600">
            Checking parent security state...
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Lockout alert */}
            {lockoutSec > 0 && (
              <div
                role="alert"
                data-testid="parent-gate-lockout"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-bold">Temporarily Locked</p>
                  <p className="mt-0.5">
                    Retry in <strong className="font-mono">{lockoutSec}s</strong>
                    {lockedUntilDisplay ? ` (locked until ${lockedUntilDisplay})` : ''}.
                  </p>
                </div>
              </div>
            )}

            {errorMsg && lockoutSec === 0 && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* CASE 1: Online & Authenticated + TOTP Enrolled -> Server-Verified TOTP */}
            {useOnlineTotpMode ? (
              <form onSubmit={(e) => void handleOnlineTotpSubmit(e)} className="space-y-3.5">
                <p className="text-xs leading-relaxed text-slate-600">
                  Enter your 6-digit <strong>Google Authenticator</strong> code to verify server-side
                  and unlock a 15-minute elevated Parent Console session.
                </p>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  disabled={busy || lockoutSec > 0}
                  data-testid="parent-gate-totp-input"
                  className="min-h-[50px] w-full rounded-2xl border border-slate-300 bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.38em] text-slate-900 focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || lockoutSec > 0 || codeInput.length !== 6}
                  data-testid="parent-gate-totp-submit"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>{busy ? 'Verifying Server TOTP...' : 'Unlock Parent Console'}</span>
                </button>
              </form>
            ) : pinConfigured || passkeyConfigured ? (
              /* CASE 2: Offline / Preview / Pre-Auth with Configured Biometric or PBKDF2 Offline PIN */
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-slate-600">
                  Verify using your device biometric passkey or your local 6-digit Offline Parent PIN
                  (PBKDF2-SHA256, {PBKDF2_ITERATIONS.toLocaleString()} iterations).
                </p>

                {passkeyConfigured && isWebAuthnSupported() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePasskeyVerify()}
                    data-testid="parent-gate-biometric-verify"
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Fingerprint className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    <span>{busy ? 'Waiting for Biometric...' : 'Unlock with Device Biometric'}</span>
                  </button>
                )}

                {pinConfigured && (
                  <form onSubmit={(e) => void handleOfflinePinVerify(e)} className="space-y-3">
                    <label
                      htmlFor="offline-pin-verify-input"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600"
                    >
                      6-Digit Local Offline Parent PIN
                    </label>
                    <input
                      id="offline-pin-verify-input"
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      disabled={busy || lockoutSec > 0}
                      data-testid="parent-gate-offline-pin-input"
                      className="min-h-[48px] w-full rounded-2xl border border-slate-300 bg-white px-4 text-center font-mono text-2xl font-bold tracking-[0.38em] text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy || lockoutSec > 0 || codeInput.length !== 6}
                      data-testid="parent-gate-offline-pin-submit"
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <KeyRound className="h-4 w-4" aria-hidden="true" />
                      <span>{busy ? 'Checking PIN...' : 'Unlock with Offline PIN'}</span>
                    </button>
                  </form>
                )}
              </div>
            ) : (
              /* CASE 3: First-time Offline / Preview / Pre-Auth Setup -> Adult Challenge + Set PBKDF2 PIN or WebAuthn */
              <form onSubmit={(e) => void handleFirstTimeOfflineSetup(e)} className="space-y-3.5">
                <p className="text-xs leading-relaxed text-slate-600">
                  Complete this one-time adult check and set a local 6-digit{' '}
                  <strong>Offline Parent PIN</strong> (hashed locally via PBKDF2-SHA256,{' '}
                  {PBKDF2_ITERATIONS.toLocaleString()} iterations) or Device Biometric.
                </p>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-3">
                  <label
                    htmlFor="adult-word-challenge"
                    className="block text-[11px] font-bold uppercase tracking-wide text-slate-700"
                  >
                    Adult Check: What is &ldquo;{challenge.promptWords}&rdquo;?
                  </label>
                  <input
                    id="adult-word-challenge"
                    type="text"
                    inputMode="numeric"
                    value={adultAnswerInput}
                    onChange={(e) => setAdultAnswerInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="Type answer in digits"
                    data-testid="parent-gate-adult-answer"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="new-offline-pin"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      New 6-Digit PIN
                    </label>
                    <input
                      id="new-offline-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="6 digits"
                      data-testid="parent-gate-setup-pin"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-center font-mono text-base font-bold tracking-widest text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirm-offline-pin"
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Confirm PIN
                    </label>
                    <input
                      id="confirm-offline-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={confirmPinInput}
                      onChange={(e) =>
                        setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Repeat"
                      data-testid="parent-gate-confirm-pin"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-center font-mono text-base font-bold tracking-widest text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  data-testid="parent-gate-save-pin-submit"
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                  <span>{busy ? 'Securing PIN...' : 'Save Offline PIN & Enter'}</span>
                </button>

                {isWebAuthnSupported() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleFirstTimeBiometricEnroll()}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Fingerprint className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    <span>Or Enroll Device Biometric Passkey</span>
                  </button>
                )}
              </form>
            )}
          </div>
        )}
      </LiquidGlassSurface>
    </div>
  );
};
