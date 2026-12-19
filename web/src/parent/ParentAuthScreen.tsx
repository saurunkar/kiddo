import React, { useEffect, useRef, useState } from 'react';
import { apiClient } from '../lib/apiClient';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';
import { LegalPoliciesModal, type LegalPolicyTab } from './LegalPoliciesModal';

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
  onExitToChildMode?: () => void;
}

export const ParentAuthScreen: React.FC<ParentAuthScreenProps> = ({
  onGoogleAuthenticated,
  onStartOfflinePreview,
}) => {
  const gsiButtonRef = useRef<HTMLDivElement | null>(null);
  const consentAcceptedRef = useRef<boolean>(false);

  const [consentChecked, setConsentChecked] = useState<boolean>(false);
  const [activePolicyModal, setActivePolicyModal] = useState<LegalPolicyTab | null>(null);

  const [clientId, setClientId] = useState<string>('');
  const [loadingConfig, setLoadingConfig] = useState<boolean>(true);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  useEffect(() => {
    consentAcceptedRef.current = consentChecked;
  }, [consentChecked]);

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
              if (cancelled) return;
              if (!consentAcceptedRef.current) {
                setNoticeMsg('Please check the box above to continue.');
                return;
              }
              if (!response.credential) return;
              setSigningIn(true);
              setNoticeMsg(null);
              try {
                const authRes = await apiClient.signInWithGoogle(response.credential);
                if (cancelled) return;
                onGoogleAuthenticated({
                  totpEnrolled: Boolean(authRes?.totp_enrolled),
                  totpElevated: Boolean(authRes?.totp_elevated),
                });
              } catch (err) {
                if (!cancelled) {
                  setNoticeMsg(
                    err instanceof Error
                      ? err.message
                      : 'Sign-in could not be completed. Please try again.'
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
            width: 300,
          });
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
            setClientId('');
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

  const handleToggleConsent = (checked: boolean) => {
    consentAcceptedRef.current = checked;
    setConsentChecked(checked);
    if (checked) {
      setNoticeMsg(null);
    }
  };

  const handleStartPreviewClick = () => {
    if (!consentChecked) {
      setNoticeMsg('Please check the box above to continue.');
      return;
    }
    onStartOfflinePreview();
  };

  return (
    <div
      className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-10"
      data-testid="parent-auth-screen"
    >
      <LiquidGlassSurface
        cornerRadius={30}
        className="w-full p-7 sm:p-9"
        ariaLabel="Welcome to Mama"
      >
        {/* Minimal Calm Header */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-3xl border-2 border-[#66BB6A]/40 bg-white shadow-xs">
            <img src="/icons/mama-icon.svg" alt="Mama" className="h-11 w-11" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            Mama
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-600">
            Playful daily learning for ages 4–6
          </p>
        </div>

        {/* Small Explicit Pre-Start Legal Consent Checkbox + 3 Popup Links */}
        <div className="mt-7 flex items-start gap-2.5 text-left">
          <input
            id="mama-prestart-consent"
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => handleToggleConsent(e.target.checked)}
            data-testid="legal-consent-checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-emerald-600"
          />
          <label
            htmlFor="mama-prestart-consent"
            className="text-xs leading-relaxed text-slate-600 select-none"
          >
            I have read and agree to the{' '}
            <button
              type="button"
              data-testid="legal-link-privacy"
              onClick={(e) => {
                e.preventDefault();
                setActivePolicyModal('privacy');
              }}
              className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
            >
              Privacy Policy
            </button>
            ,{' '}
            <button
              type="button"
              data-testid="legal-link-terms"
              onClick={(e) => {
                e.preventDefault();
                setActivePolicyModal('terms');
              }}
              className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
            >
              Terms &amp; Conditions
            </button>
            , and{' '}
            <button
              type="button"
              data-testid="legal-link-retention"
              onClick={(e) => {
                e.preventDefault();
                setActivePolicyModal('retention');
              }}
              className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
            >
              Data Retention &amp; Processing
            </button>
            .
          </label>
        </div>

        {noticeMsg && (
          <p
            role="alert"
            className="mt-3 text-center text-xs font-semibold text-amber-800"
          >
            {noticeMsg}
          </p>
        )}

        {/* Gated Login & Start Actions */}
        <div className="mt-5 flex flex-col items-center gap-3">
          <div className="relative flex w-full justify-center">
            <div
              data-testid="google-signin-container"
              className={`flex min-h-[44px] w-full items-center justify-center transition-opacity ${
                consentChecked ? 'opacity-100' : 'pointer-events-none opacity-45 select-none'
              }`}
            >
              {clientId ? (
                <div ref={gsiButtonRef} className="flex min-h-[44px] items-center justify-center" />
              ) : (
                <button
                  type="button"
                  disabled={!consentChecked || loadingConfig || signingIn}
                  onClick={() =>
                    setNoticeMsg(
                      'Google Sign-In is unavailable right now. Please select Try Offline Preview below.'
                    )
                  }
                  className="inline-flex min-h-[44px] w-full max-w-[300px] items-center justify-center gap-2.5 rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 disabled:cursor-not-allowed"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
                    />
                  </svg>
                  <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
                </button>
              )}
            </div>

            {!consentChecked && (
              <button
                type="button"
                data-testid="google-signin-consent-guard"
                aria-label="Accept legal policies before signing in with Google"
                onClick={() => setNoticeMsg('Please check the box above to continue.')}
                className="absolute inset-0 z-10 cursor-not-allowed rounded-full bg-transparent"
              />
            )}
          </div>

          <button
            type="button"
            disabled={!consentChecked}
            onClick={handleStartPreviewClick}
            data-testid="instant-offline-preview-btn"
            className="inline-flex min-h-[46px] w-full max-w-[300px] items-center justify-center rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Try Offline Preview
          </button>
        </div>
      </LiquidGlassSurface>

      <LegalPoliciesModal
        open={activePolicyModal !== null}
        initialTab={activePolicyModal ?? 'privacy'}
        onClose={() => setActivePolicyModal(null)}
      />
    </div>
  );
};
