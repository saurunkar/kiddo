import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { apiClient } from '../lib/apiClient';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    ux_mode?: 'popup' | 'redirect';
    auto_select?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      shape?: 'pill' | 'rectangular' | 'circle' | 'square';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      width?: number;
    }
  ) => void;
  cancel?: () => void;
}

function getGoogleIdApi(): GoogleAccountsIdApi | undefined {
  const win = window as unknown as {
    google?: { accounts?: { id?: GoogleAccountsIdApi } };
  };
  return win.google?.accounts?.id;
}

export interface ParentAuthScreenProps {
  onGoogleAuthenticated: (result: {
    totpEnrolled: boolean;
    totpElevated: boolean;
  }) => void;
  onStartOfflinePreview: () => void;
  onExitToChildMode: () => void;
}

/**
 * Parent Authentication & Instant Offline Family Preview entry screen.
 *
 * SECURITY & PLAY FAMILIES INVARIANTS:
 * - Dynamically loads `https://accounts.google.com/gsi/client` ONLY while this
 *   ParentAuthScreen is mounted and tears it down completely on unmount (never loaded in Child Mode).
 * - Exchanges Google credential via `apiClient.signInWithGoogle(idToken)` which sets
 *   `__Host-mama_session` HttpOnly cookie (never exposing raw session JWT to JS).
 * - Offers prominent 1-tap "Instant Offline Family Preview (100% Local — Zero Cloud Calls)".
 */
export const ParentAuthScreen: React.FC<ParentAuthScreenProps> = ({
  onGoogleAuthenticated,
  onStartOfflinePreview,
  onExitToChildMode,
}) => {
  const gsiButtonRef = useRef<HTMLDivElement | null>(null);
  const [clientId, setClientId] = useState<string>('');
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [gsiReady, setGsiReady] = useState<boolean>(false);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const cleanupGsiDom = () => {
      getGoogleIdApi()?.cancel?.();
      document.querySelectorAll('script[data-mama-gsi="true"]').forEach((el) => el.remove());
      document.getElementById('credential_picker_container')?.remove();
    };

    const mountGsi = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setLoadingConfig(false);
        return;
      }

      try {
        const cfg = await apiClient.getClientConfig();
        if (cancelled) return;
        const resolvedClientId = String(cfg?.google_web_client_id || '').trim();
        setClientId(resolvedClientId);
        setLoadingConfig(false);

        if (!resolvedClientId) {
          return;
        }

        const initButton = () => {
          if (cancelled) return;
          const api = getGoogleIdApi();
          if (!api || !gsiButtonRef.current) return;
          api.initialize({
            client_id: resolvedClientId,
            ux_mode: 'popup',
            auto_select: false,
            callback: async (response: GoogleCredentialResponse) => {
              if (!response.credential || cancelled) return;
              setSigningIn(true);
              setErrorMsg(null);
              try {
                const authRes = await apiClient.signInWithGoogle(response.credential);
                if (cancelled) return;
                onGoogleAuthenticated({
                  totpEnrolled: Boolean(authRes?.totp_enrolled),
                  totpElevated: Boolean(authRes?.totp_elevated),
                });
              } catch (err) {
                if (!cancelled) {
                  setErrorMsg(
                    err instanceof Error
                      ? err.message
                      : 'Google Sign-In verification failed. Please try again.'
                  );
                }
              } finally {
                if (!cancelled) {
                  setSigningIn(false);
                }
              }
            },
          });
          gsiButtonRef.current.innerHTML = '';
          api.renderButton(gsiButtonRef.current, {
            theme: 'outline',
            size: 'large',
            shape: 'pill',
            text: 'continue_with',
            width: 288,
          });
          setGsiReady(true);
        };

        if (getGoogleIdApi()) {
          initButton();
          return;
        }

        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-mama-gsi', 'true');
        script.onload = initButton;
        script.onerror = () => {
          if (!cancelled) {
            setErrorMsg(
              'Google Sign-In script could not be reached. Use Instant Offline Family Preview below.'
            );
          }
        };
        document.head.appendChild(script);
      } catch {
        if (!cancelled) {
          setLoadingConfig(false);
        }
      }
    };

    void mountGsi();

    return () => {
      cancelled = true;
      cleanupGsiDom();
    };
  }, [onGoogleAuthenticated]);

  return (
    <div
      className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-center px-4 py-8 sm:px-6"
      data-testid="parent-auth-screen"
    >
      <div className="mb-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onExitToChildMode}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-white/85 px-4 py-2 text-xs font-bold text-slate-800 shadow-xs transition hover:bg-white"
        >
          <ArrowLeft className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <span>Return to Child Play Mode</span>
        </button>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100/90 px-3 py-1 text-xs font-semibold text-emerald-900">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Mumbai Region · DPDP Compliant</span>
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Instant Offline Family Preview (MESHFOSS pattern — prominent hero) */}
        <LiquidGlassSurface
          cornerRadius={30}
          className="flex flex-col justify-between p-6 sm:p-8"
          ariaLabel="Instant Offline Family Preview"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Zero Sign-Up Needed · 540 Evergreen Packs</span>
            </span>

            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
              Instant Offline Family Preview
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Explore all 6 months of Mama activities (Ages 4, 5 &amp; 6 across 9 Indian languages
              &amp; code-mixes) and test the full 5-tab Parent Console immediately on this device.
            </p>

            <ul className="mt-4 space-y-2 text-xs font-medium text-slate-700">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>3 sample sibling profiles in volatile memory only (zero disk PII)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>All 5 tactile engines + local WebSpeech bilingual fallback</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>PBKDF2-SHA256 Offline PIN &amp; WebAuthn Device Passkey Gate</span>
              </li>
            </ul>
          </div>

          <div className="mt-6">
            <button
              type="button"
              onClick={onStartOfflinePreview}
              data-testid="instant-offline-preview-btn"
              className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-md transition hover:bg-emerald-700"
            >
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Instant Offline Family Preview (100% Local — Zero Cloud Calls)</span>
            </button>
          </div>
        </LiquidGlassSurface>

        {/* Card 2: Cloud Family Account (Google Sign-In + Mandatory TOTP 2FA) */}
        <LiquidGlassSurface
          cornerRadius={30}
          className="flex flex-col justify-between p-6 sm:p-8"
          ariaLabel="Parent Google Sign-In"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-3 py-1 text-xs font-bold text-sky-900">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
              <span>Parent Cloud Account · 2-Step Verification</span>
            </span>

            <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
              Parent Sign-In &amp; Cloud Sync
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Sign in with Google to manage encrypted sibling profiles, EXIF-stripped family book
              uploads, live <code className="rounded bg-slate-100 px-1">gemini-4-live</code> voice
              sessions, and server-authoritative daily timers.
            </p>

            <div className="mt-4 rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 text-xs text-slate-700">
              <p className="font-bold text-slate-900">Two-Factor Parent Lifecycle:</p>
              <ol className="mt-1.5 list-inside list-decimal space-y-1 text-slate-600">
                <li>Verify parent identity via Google Sign-In (`HttpOnly` cookie session)</li>
                <li>Complete one-time Google Authenticator TOTP 2FA &amp; 8 backup codes</li>
                <li>Configure Verifiable Parental Consent (DPDP) &amp; up to 5 children</li>
              </ol>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-col items-center gap-3">
            {loadingConfig ? (
              <div className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-white/80 text-xs font-semibold text-slate-500">
                Loading Google Identity configuration...
              </div>
            ) : clientId ? (
              <div className="flex w-full flex-col items-center gap-2">
                <div
                  ref={gsiButtonRef}
                  data-testid="google-signin-container"
                  className="flex min-h-[46px] items-center justify-center"
                />
                {signingIn && (
                  <span className="text-xs font-semibold text-emerald-700">
                    Verifying Google ID token &amp; establishing HttpOnly session...
                  </span>
                )}
                {!gsiReady && !errorMsg && (
                  <span className="text-[11px] text-slate-500">
                    Initializing Google Sign-In button...
                  </span>
                )}
              </div>
            ) : (
              <div className="w-full rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 text-center text-xs text-slate-600">
                Google OAuth Client ID is not configured on this environment. Use{' '}
                <strong>Instant Offline Family Preview</strong> on the left to explore all 540 packs
                and parent controls locally.
              </div>
            )}

            <p className="text-center text-[11px] text-slate-500">
              Children never sign in or hold accounts. Zero Ad-ID or third-party trackers.
            </p>
          </div>
        </LiquidGlassSurface>
      </div>
    </div>
  );
};
