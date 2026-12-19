import React, { useEffect, useState } from 'react';
import { FileText, Scale, ShieldCheck, X } from 'lucide-react';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';

export type LegalPolicyTab = 'privacy' | 'terms' | 'retention';

export interface LegalPoliciesModalProps {
  open: boolean;
  initialTab?: LegalPolicyTab;
  onClose: () => void;
}

const TAB_CONFIG: readonly {
  key: LegalPolicyTab;
  label: string;
  icon: React.ReactNode;
}[] = [
  {
    key: 'privacy',
    label: 'Privacy Policy',
    icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
  },
  {
    key: 'terms',
    label: 'Terms & Conditions',
    icon: <Scale className="h-4 w-4" aria-hidden="true" />,
  },
  {
    key: 'retention',
    label: 'Data Retention & Processing',
    icon: <FileText className="h-4 w-4" aria-hidden="true" />,
  },
];

export const LegalPoliciesModal: React.FC<LegalPoliciesModalProps> = ({
  open,
  initialTab = 'privacy',
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LegalPolicyTab>(initialTab);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-policies-modal-title"
      data-testid="legal-policies-modal"
      onClick={onClose}
    >
      <LiquidGlassSurface
        cornerRadius={28}
        className="w-full max-w-2xl p-5 sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="legal-policies-modal-title"
            className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl"
          >
            Legal &amp; Family Privacy Notices
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policies popup"
            data-testid="legal-modal-close-btn"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-900/10 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* 3 Policy Tabs */}
        <div
          role="tablist"
          aria-label="Policy documents"
          className="mt-4 grid grid-cols-1 gap-1.5 sm:grid-cols-3"
        >
          {TAB_CONFIG.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`legal-tab-${tab.key}`}
                onClick={() => setActiveTab(tab.key)}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold transition ${
                  selected
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-white/80 text-slate-700 hover:bg-white hover:text-slate-950'
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Full Policy Content */}
        <div
          role="tabpanel"
          className="mt-4 max-h-[54vh] space-y-4 overflow-y-auto rounded-2xl border border-slate-200/85 bg-white/92 p-4 text-xs leading-relaxed text-slate-700 sm:p-5 sm:text-sm"
        >
          {activeTab === 'privacy' && (
            <div className="space-y-3" data-testid="legal-content-privacy">
              <h3 className="text-base font-extrabold text-slate-900">
                Privacy Policy (India DPDP Act 2023 &amp; Google Play Families)
              </h3>
              <p>
                Mama is designed exclusively for parent-guided early learning for children{' '}
                <strong>ages 4 to 6</strong>. Only a parent or legal guardian may create an account,
                authenticate, or configure family settings. Children never create accounts, sign in,
                or receive authentication credentials.
              </p>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">1. Verifiable Parental Consent (VPC)</h4>
                <p>
                  In accordance with the Digital Personal Data Protection (DPDP) Act 2023, optional
                  features involving a child&apos;s display name, family book uploads, or live voice
                  practice require explicit Verifiable Parental Consent inside the Parent Gate
                  console and can be toggled or withdrawn at any time.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">
                  2. Zero Advertising Identifiers or Third-Party Trackers
                </h4>
                <p>
                  Mama never accesses Advertising IDs, ad networks, behavioral profiling, social
                  graphs, or third-party analytics SDKs. Operational telemetry uses only opaque
                  system identifiers and never records child names, emails, or audio transcripts.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">3. Child Display Names &amp; Isolation</h4>
                <p>
                  On your device, sibling display names live strictly in volatile browser memory
                  (RAM) to personalize greetings and are immediately cleared on sign-out or tab
                  close. When cloud sync is enabled by a parent, names are encrypted at rest with
                  envelope AES-256-GCM.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">
                  4. Parental Rights &amp; Grievance Redressal
                </h4>
                <p>
                  Parents may inspect, modify, or permanently erase any child profile or the entire
                  family account in one tap from the Parent Console. For privacy inquiries or DPDP
                  grievance redressal, contact{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    grievance@mama.educator.local
                  </span>
                  .
                </p>
              </div>
            </div>
          )}

          {activeTab === 'terms' && (
            <div className="space-y-3" data-testid="legal-content-terms">
              <h3 className="text-base font-extrabold text-slate-900">
                Terms &amp; Conditions of Use
              </h3>
              <p>
                By accessing Mama (including Offline Preview or a Parent Cloud Account), you confirm
                that you are an adult parent, guardian, or authorized educator supervising use for
                children aged 4–6.
              </p>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">
                  1. Parent-Only Account &amp; Authenticator Gate
                </h4>
                <p>
                  Cloud family accounts require parent Google Sign-In paired with RFC 6238 TOTP
                  two-factor verification (or local PBKDF2-SHA256 Offline PIN / WebAuthn device
                  biometrics when offline). Keep recovery codes confidential and exit Parent Console
                  back to Child Mode before handing the device to a child.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">
                  2. Healthy Daily Screen-Time Boundaries
                </h4>
                <p>
                  Sessions are intentionally bounded between 1 and 30 minutes per day (15 minutes by
                  default), transitioning gently into a calm Soft-Wrap wind-down without streaks,
                  leaderboards, autoplay feeds, or coercive reward loops.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">3. Family Book Studio Uploads</h4>
                <p>
                  You may only upload photos or PDFs (up to 15 MB) of books or learning materials
                  that your household is permitted to use for personal family study. Mama extracts
                  only non-verbatim educational motifs (objects, phonics sounds, counting prompts)
                  and never redistributes uploaded pages.
                </p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-bold text-slate-900">4. Educational Scope</h4>
                <p>
                  Mama provides playful early-childhood literacy, numeracy, and bilingual curiosity
                  activities and is not a medical, clinical, or diagnostic assessment tool.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'retention' && (
            <div className="space-y-3" data-testid="legal-content-retention">
              <h3 className="text-base font-extrabold text-slate-900">
                Data Retention, Residency &amp; Processing Schedule
              </h3>
              <p>
                All cloud compute, encrypted state storage, KMS keys, and safety checks operate
                primarily in <strong>Mumbai, India (asia-south1)</strong> under strict data
                minimization and automatic expiry lifecycles:
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong>Offline Preview Mode:</strong> 100% local in volatile browser memory with
                  zero cloud API calls and zero child PII written to disk.
                </li>
                <li>
                  <strong>Child Display Names:</strong> Held only in volatile RAM on the client and
                  wiped on sign-out; encrypted at rest in <code>asia-south1</code> when cloud sync
                  is consented, until deleted by the parent.
                </li>
                <li>
                  <strong>Book Studio Raw Uploads (24-Hour Deletion):</strong> Uploaded book images
                  immediately have EXIF/GPS camera metadata stripped; quarantine raw upload objects
                  automatically expire within <strong>24 hours</strong>.
                </li>
                <li>
                  <strong>Derived Concept Cards (Default 30-Day Expiry):</strong> Structured object,
                  phonics, and counting cards automatically expire after your chosen TTL (7, 30, or
                  90 days; 30 days default) or immediately on 1-tap card deletion.
                </li>
                <li>
                  <strong>Ephemeral Live Voice Turns:</strong> Live bilingual voice turns use
                  single-use, short-lived tokens bounded by the child&apos;s remaining daily timer
                  with Zero Data Retention (no raw audio recordings or transcripts stored).
                </li>
                <li>
                  <strong>1-Tap Cascading Family Erasure:</strong> Deleting a child profile or
                  deleting your family account immediately purges associated profiles, timer
                  ledgers, concept cards, quarantine items, sessions, and consent records.
                </li>
              </ul>
            </div>
          )}
        </div>

        {/* Footer with explicit Read & Close */}
        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            data-testid="legal-modal-read-close-btn"
            className="inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-slate-900 px-6 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 sm:text-sm"
          >
            Read &amp; Close
          </button>
        </div>
      </LiquidGlassSurface>
    </div>
  );
};
