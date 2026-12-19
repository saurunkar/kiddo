import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';

export interface TransientTotpEnrollmentBundle {
  otpauthUri: string;
  setupKey: string;
  backupCodes: string[];
  remainingBackupCodes?: number;
}

export interface TotpSetupCardProps {
  initialBundle?: TransientTotpEnrollmentBundle | null;
  autoStartEnrollment?: boolean;
  alreadyEnrolled?: boolean;
  onVerified: (info: { clockSkewWarning: boolean; clockSkewSec?: number | null }) => void;
  onCancel?: () => void;
}

function extractApiErrorDetails(err: unknown): {
  status?: number;
  code?: string;
  message: string;
  retryAfterSec?: number;
} {
  if (!err || typeof err !== 'object') {
    return { message: 'Verification failed. Please check your connection and try again.' };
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
  const message =
    (detail && typeof detail.message === 'string' && detail.message) ||
    (typeof e.message === 'string' && e.message) ||
    'Unable to complete authenticator request.';
  return { status, code, message, retryAfterSec };
}

/**
 * One-time Google Authenticator (RFC 6238) enrollment & verification card.
 *
 * SECURITY INVARIANT:
 * - `otpauthUri`, `setupKey`, `qrDataUrl`, and `backupCodes` exist strictly in
 *   volatile component state and are NEVER written to localStorage, sessionStorage,
 *   or IndexedDB. They are wiped immediately when verification succeeds or on unmount.
 */
export const TotpSetupCard: React.FC<TotpSetupCardProps> = ({
  initialBundle = null,
  autoStartEnrollment = true,
  alreadyEnrolled = false,
  onVerified,
  onCancel,
}) => {
  const [bundle, setBundle] = useState<TransientTotpEnrollmentBundle | null>(initialBundle);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [totpCode, setTotpCode] = useState<string>('');
  const [savedBackupAck, setSavedBackupAck] = useState<boolean>(false);
  const [copiedSetupKey, setCopiedSetupKey] = useState<boolean>(false);
  const [copiedRecovery, setCopiedRecovery] = useState<boolean>(false);

  const [alreadyActiveMode, setAlreadyActiveMode] = useState<boolean>(alreadyEnrolled);
  const [showRecoveryForm, setShowRecoveryForm] = useState<boolean>(false);
  const [recoveryCodeInput, setRecoveryCodeInput] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockoutSec, setLockoutSec] = useState<number>(0);

  const enrolledOnceRef = useRef<boolean>(Boolean(initialBundle));

  const wipeSensitiveState = useCallback(() => {
    setBundle(null);
    setQrDataUrl('');
    setTotpCode('');
    setRecoveryCodeInput('');
  }, []);

  useEffect(() => {
    return () => {
      // Ensure volatile secret strings are cleared on unmount
      setBundle(null);
      setQrDataUrl('');
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!bundle?.otpauthUri) {
      setQrDataUrl('');
      return () => {
        cancelled = true;
      };
    }

    QRCode.toDataURL(bundle.otpauthUri, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [bundle?.otpauthUri]);

  useEffect(() => {
    if (lockoutSec <= 0) return undefined;
    const timer = window.setInterval(() => {
      setLockoutSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSec]);

  const startEnrollment = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.enrollTotp();
      const otpauthUri = String(res.otpauth_uri || res.deep_link_uri || '');
      const setupKey = String(res.setup_key || '');
      const backupCodes = Array.isArray(res.backup_codes)
        ? res.backup_codes.map((c: unknown) => String(c))
        : [];

      setAlreadyActiveMode(false);
      setSavedBackupAck(backupCodes.length === 0);
      setBundle({
        otpauthUri,
        setupKey,
        backupCodes,
      });
    } catch (err) {
      const info = extractApiErrorDetails(err);
      if (info.status === 409 || info.code === 'TOTP_ALREADY_ACTIVE') {
        setAlreadyActiveMode(true);
        setErrorMsg(null);
      } else {
        setErrorMsg(info.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (autoStartEnrollment && !alreadyEnrolled && !enrolledOnceRef.current && !bundle) {
      enrolledOnceRef.current = true;
      void startEnrollment();
    }
  }, [autoStartEnrollment, alreadyEnrolled, bundle, startEnrollment]);

  const handleCopySetupKey = async () => {
    if (!bundle?.setupKey) return;
    try {
      await navigator.clipboard.writeText(bundle.setupKey);
      setCopiedSetupKey(true);
      window.setTimeout(() => setCopiedSetupKey(false), 2200);
    } catch {
      setErrorMsg('Clipboard access unavailable — please copy the setup key manually.');
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!bundle?.backupCodes.length) return;
    try {
      await navigator.clipboard.writeText(bundle.backupCodes.join('\n'));
      setCopiedRecovery(true);
      setSavedBackupAck(true);
      window.setTimeout(() => setCopiedRecovery(false), 2200);
    } catch {
      setErrorMsg('Clipboard access unavailable — please write down your 8 recovery codes.');
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = totpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      setErrorMsg('Enter the 6-digit code shown in Google Authenticator.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.verifyTotp(cleaned);
      const clockSkewWarning = Boolean(res.clock_skew_warning);
      const clockSkewSec =
        typeof res.clock_skew_sec === 'number' ? res.clock_skew_sec : null;

      // Immediately wipe secret, QR data URL, and recovery codes from memory!
      wipeSensitiveState();

      onVerified({ clockSkewWarning, clockSkewSec });
    } catch (err) {
      const info = extractApiErrorDetails(err);
      if (info.status === 429 || info.code === 'TOTP_LOCKED') {
        const retrySec = info.retryAfterSec && info.retryAfterSec > 0 ? info.retryAfterSec : 900;
        setLockoutSec(retrySec);
        setErrorMsg(`Too many failed attempts. Authenticator locked for ${Math.ceil(retrySec / 60)} min.`);
      } else if (info.code === 'TOTP_REPLAY_BLOCKED') {
        setErrorMsg('That 30-second code was already used. Wait a few seconds for the next code.');
      } else {
        setErrorMsg(info.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRecoverWithBackupCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = recoveryCodeInput.trim();
    if (trimmed.length < 6) {
      setErrorMsg('Enter one of your single-use recovery backup codes.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.recoverTotp(trimmed);
      setAlreadyActiveMode(false);
      setShowRecoveryForm(false);
      setRecoveryCodeInput('');
      setSavedBackupAck(true);
      setBundle({
        otpauthUri: String(res.otpauth_uri || res.deep_link_uri || ''),
        setupKey: String(res.setup_key || ''),
        backupCodes: [],
        remainingBackupCodes:
          typeof res.remaining_backup_codes === 'number'
            ? res.remaining_backup_codes
            : undefined,
      });
    } catch (err) {
      const info = extractApiErrorDetails(err);
      setErrorMsg(info.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <LiquidGlassSurface
      cornerRadius={28}
      className="w-full max-w-2xl p-6 sm:p-8"
      ariaLabel="Google Authenticator 2FA Enrollment"
      testId="totp-setup-card"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              Play Families Parent Gate &amp; 2FA
            </span>
            <h2 className="mt-0.5 text-xl font-bold text-slate-900">
              {alreadyActiveMode
                ? 'Verify Google Authenticator'
                : 'Set Up Google Authenticator'}
            </h2>
          </div>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={() => {
              wipeSensitiveState();
              onCancel();
            }}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-900/5"
          >
            Back
          </button>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        {alreadyActiveMode
          ? 'Your family account already has Google Authenticator active. Enter your current 6-digit code to unlock the 15-minute Parent Console session, or rotate using a single-use backup code.'
          : 'Scan the QR code or tap Open in Google Authenticator on this phone. For your security, this secret is shown only once and is wiped from memory immediately after verification.'}
      </p>

      {lockoutSec > 0 && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <span>
            Temporarily locked after repeated attempts. Try again in{' '}
            <strong className="font-mono">{lockoutSec}s</strong> (
            {new Date(Date.now() + lockoutSec * 1000).toLocaleTimeString()}).
          </span>
        </div>
      )}

      {errorMsg && lockoutSec === 0 && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* One-time enrollment QR + 1-tap mobile deep link + Copy Setup Key + 8 Recovery Codes */}
      {bundle && !alreadyActiveMode && (
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="flex flex-col items-center justify-between rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-xs">
            <div className="flex h-[224px] w-[224px] items-center justify-center rounded-2xl border border-slate-100 bg-white p-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Google Authenticator QR Code"
                  className="h-full w-full object-contain"
                  data-testid="totp-qr-image"
                />
              ) : (
                <span className="text-xs text-slate-400">Generating QR code...</span>
              )}
            </div>

            <div className="mt-3 flex w-full flex-col gap-2">
              <a
                href={bundle.otpauthUri}
                data-testid="totp-open-authenticator-link"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
              >
                <Smartphone className="h-4 w-4" aria-hidden="true" />
                <span>Open in Google Authenticator</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => void handleCopySetupKey()}
                data-testid="totp-copy-setup-key"
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
              >
                {copiedSetupKey ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700">Setup Key Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                    <span>Copy Setup Key</span>
                  </>
                )}
              </button>
              <p className="truncate text-center font-mono text-[11px] tracking-wider text-slate-500 select-all">
                {bundle.setupKey}
              </p>
            </div>
          </div>

          {/* 8 Single-Use Recovery Codes */}
          <div className="flex flex-col justify-between rounded-3xl border border-amber-200/80 bg-amber-50/70 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <KeyRound className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  {bundle.backupCodes.length > 0
                    ? `${bundle.backupCodes.length} Single-Use Recovery Codes`
                    : 'Authenticator Secret Rotated'}
                </span>
                {typeof bundle.remainingBackupCodes === 'number' && (
                  <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    {bundle.remainingBackupCodes} left
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/85">
                {bundle.backupCodes.length > 0
                  ? 'Save these 8 offline backup codes now. Each code works once if you ever switch or lose your phone.'
                  : 'Your previous authenticator secret was replaced. Scan the new QR code and verify below.'}
              </p>

              {bundle.backupCodes.length > 0 && (
                <div
                  className="mt-3 grid grid-cols-2 gap-1.5"
                  data-testid="totp-recovery-codes-grid"
                >
                  {bundle.backupCodes.map((code) => (
                    <div
                      key={code}
                      className="rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-center font-mono text-xs font-semibold tracking-wider text-slate-800 select-all"
                    >
                      {code}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {bundle.backupCodes.length > 0 && (
              <div className="mt-3 space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyRecoveryCodes()}
                  className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100/60"
                >
                  {copiedRecovery ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>All 8 Recovery Codes Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy All 8 Recovery Codes</span>
                    </>
                  )}
                </button>

                <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-amber-950">
                  <input
                    type="checkbox"
                    checked={savedBackupAck}
                    onChange={(e) => setSavedBackupAck(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>I saved my 8 recovery codes in a safe place.</span>
                </label>
              </div>
            )}
          </div>
        </div>
      )}

      {!bundle && !alreadyActiveMode && (
        <div className="mt-5 flex items-center justify-center py-6">
          <button
            type="button"
            disabled={loading}
            onClick={() => void startEnrollment()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Preparing Authenticator...' : 'Generate Authenticator QR'}</span>
          </button>
        </div>
      )}

      {/* 6-digit verification form */}
      {(bundle || alreadyActiveMode) && !showRecoveryForm && (
        <form onSubmit={(e) => void handleVerifyCode(e)} className="mt-5 space-y-3">
          <div>
            <label
              htmlFor="totp-verify-input"
              className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Enter 6-Digit Google Authenticator Code
            </label>
            <div className="mt-1.5 flex flex-col gap-2.5 sm:flex-row">
              <input
                id="totp-verify-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                disabled={loading || lockoutSec > 0}
                className="min-h-[48px] flex-1 rounded-2xl border border-slate-300 bg-white px-4 text-center font-mono text-xl font-bold tracking-[0.35em] text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={
                  loading ||
                  lockoutSec > 0 ||
                  totpCode.length !== 6 ||
                  (Boolean(bundle?.backupCodes.length) && !savedBackupAck)
                }
                data-testid="totp-verify-submit"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>{loading ? 'Verifying...' : 'Verify & Unlock Console'}</span>
              </button>
            </div>
            {bundle?.backupCodes.length ? !savedBackupAck && (
              <p className="mt-1 text-[11px] text-amber-800">
                Please confirm you have saved your 8 recovery codes above to enable verification.
              </p>
            ) : null}
          </div>

          {alreadyActiveMode && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowRecoveryForm(true);
                  setErrorMsg(null);
                }}
                className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-800"
              >
                Lost phone? Rotate secret using a single-use Backup Recovery Code
              </button>
            </div>
          )}
        </form>
      )}

      {/* Backup Recovery Code form when already active */}
      {showRecoveryForm && (
        <form onSubmit={(e) => void handleRecoverWithBackupCode(e)} className="mt-5 space-y-3">
          <label
            htmlFor="totp-recovery-input"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
          >
            Single-Use Backup Recovery Code
          </label>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              id="totp-recovery-input"
              type="text"
              value={recoveryCodeInput}
              onChange={(e) => setRecoveryCodeInput(e.target.value)}
              placeholder="XXXX-XXXX"
              disabled={loading}
              className="min-h-[46px] flex-1 rounded-2xl border border-slate-300 bg-white px-4 font-mono text-sm font-semibold tracking-wider text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || recoveryCodeInput.trim().length < 6}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>{loading ? 'Rotating...' : 'Rotate Authenticator'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowRecoveryForm(false)}
            className="text-xs font-semibold text-slate-600 underline"
          >
            Back to 6-digit Google Authenticator code
          </button>
        </form>
      )}
    </LiquidGlassSurface>
  );
};
