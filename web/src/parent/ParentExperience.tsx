import React, { useCallback, useState } from 'react';
import { Clock, LogOut, Play } from 'lucide-react';
import type { ChildProfile } from '../types/contracts';
import { apiClient } from '../lib/apiClient';
import { ParentAuthScreen } from './ParentAuthScreen';
import { TotpSetupCard } from './TotpSetupCard';
import { ParentConsoleView } from './ParentConsoleView';
import { createVolatilePreviewChildren } from './parentConstants';

export interface ParentExperienceProps {
  isAuthenticated: boolean;
  isTotpEnrolled: boolean;
  isTotpElevated: boolean;
  isOfflinePreview: boolean;
  childrenProfiles: ChildProfile[];
  onChildrenChange: (profiles: ChildProfile[]) => void;
  onAuthStateChange: (state: {
    authenticated: boolean;
    totpEnrolled: boolean;
    totpElevated: boolean;
    offlinePreview: boolean;
  }) => void;
  onExitToChildMode: () => void;
}

export const ParentExperience: React.FC<ParentExperienceProps> = ({
  isAuthenticated,
  isTotpEnrolled,
  isTotpElevated,
  isOfflinePreview,
  childrenProfiles,
  onChildrenChange,
  onAuthStateChange,
  onExitToChildMode,
}) => {
  const [clockSkewAlertSec, setClockSkewAlertSec] = useState<number | null | false>(false);

  const handleLogout = useCallback(async () => {
    try {
      if (!isOfflinePreview) {
        await apiClient.logout();
      }
    } catch {
      // Always wipe volatile child PII and reset auth state even if network fails
    } finally {
      apiClient.clearVolatileSession();
      onChildrenChange([]);
      onAuthStateChange({
        authenticated: false,
        totpEnrolled: false,
        totpElevated: false,
        offlinePreview: false,
      });
    }
  }, [isOfflinePreview, onAuthStateChange, onChildrenChange]);

  const handleStartOfflinePreview = useCallback(() => {
    if (childrenProfiles.length === 0) {
      onChildrenChange(createVolatilePreviewChildren());
    }
    onAuthStateChange({
      authenticated: false,
      totpEnrolled: false,
      totpElevated: false,
      offlinePreview: true,
    });
  }, [childrenProfiles.length, onAuthStateChange, onChildrenChange]);

  const handleGoogleAuthenticated = useCallback(
    (result: { totpEnrolled: boolean; totpElevated: boolean }) => {
      onAuthStateChange({
        authenticated: true,
        totpEnrolled: result.totpEnrolled,
        totpElevated: result.totpElevated,
        offlinePreview: false,
      });
    },
    [onAuthStateChange]
  );

  const handleTotpVerified = useCallback(
    (info: { clockSkewWarning: boolean; clockSkewSec?: number | null }) => {
      if (info.clockSkewWarning) {
        setClockSkewAlertSec(info.clockSkewSec ?? null);
      } else {
        setClockSkewAlertSec(false);
      }

      onAuthStateChange({
        authenticated: true,
        totpEnrolled: true,
        totpElevated: true,
        offlinePreview: false,
      });

      void apiClient
        .listChildren()
        .then((kids) => {
          onChildrenChange(kids);
        })
        .catch(() => undefined);
    },
    [onAuthStateChange, onChildrenChange]
  );

  const handleSwitchToCloudSignIn = useCallback(() => {
    onChildrenChange([]);
    onAuthStateChange({
      authenticated: false,
      totpEnrolled: false,
      totpElevated: false,
      offlinePreview: false,
    });
  }, [onAuthStateChange, onChildrenChange]);

  // 1. Unauthenticated & not in Offline Preview -> Google Sign-In or Instant Offline Preview
  if (!isAuthenticated && !isOfflinePreview) {
    return (
      <ParentAuthScreen
        onGoogleAuthenticated={handleGoogleAuthenticated}
        onStartOfflinePreview={handleStartOfflinePreview}
        onExitToChildMode={onExitToChildMode}
      />
    );
  }

  // 2. Authenticated online, awaiting mandatory TOTP enrollment or 15m TOTP elevation
  if (isAuthenticated && (!isTotpEnrolled || !isTotpElevated) && !isOfflinePreview) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-4 py-8 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExitToChildMode}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-white/85 px-4 py-2 text-xs font-bold text-slate-800 shadow-xs hover:bg-white"
          >
            <Play className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            <span>Child Play Mode</span>
          </button>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl border border-slate-300 bg-white/90 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-white"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>

        <TotpSetupCard
          alreadyEnrolled={isTotpEnrolled}
          autoStartEnrollment={!isTotpEnrolled}
          onVerified={handleTotpVerified}
        />
      </div>
    );
  }

  // 3. Elevated Cloud Session OR Instant Offline Family Preview -> 5-Tab Adaptive Console
  return (
    <div>
      {clockSkewAlertSec !== false && (
        <div
          role="alert"
          className="mx-auto mt-3 flex max-w-7xl items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950"
        >
          <span className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              Device clock drift warning
              {typeof clockSkewAlertSec === 'number' ? ` (~${clockSkewAlertSec}s)` : ''}: enable
              automatic network time on your phone to prevent TOTP step mismatches.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setClockSkewAlertSec(false)}
            className="underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <ParentConsoleView
        isAuthenticated={isAuthenticated}
        isOfflinePreview={isOfflinePreview}
        childrenProfiles={childrenProfiles}
        onChildrenChange={onChildrenChange}
        onLogout={handleLogout}
        onSwitchToCloudSignIn={handleSwitchToCloudSignIn}
        onExitToChildMode={onExitToChildMode}
      />
    </div>
  );
};
