import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChildExperience } from './child';
import { ParentExperience, ParentGateModal } from './parent';
import { LiquidAmbientWallpaper } from './components/ui/LiquidGlassSurface';
import { apiClient } from './lib/apiClient';
import { offlineCatalog } from './lib/offlineCatalog';
import { soundSynth } from './lib/soundSynth';
import type { ChildProfile } from './types/contracts';

interface AppAuthState {
  authenticated: boolean;
  totpEnrolled: boolean;
  totpElevated: boolean;
  offlinePreview: boolean;
}

type SurfaceMode = 'child' | 'parent';

export const App: React.FC = () => {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [authState, setAuthState] = useState<AppAuthState>({
    authenticated: false,
    totpEnrolled: false,
    totpElevated: false,
    offlinePreview: false,
  });
  // Strictly volatile in-memory sibling profiles (zero child PII on disk).
  const [childrenProfiles, setChildrenProfiles] = useState<ChildProfile[]>([]);
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('parent');
  const [gateModalOpen, setGateModalOpen] = useState(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (!currentlyOnline) {
        if (!cancelled) {
          setChildrenProfiles(offlineCatalog.getPreviewChildren());
          setAuthState({
            authenticated: false,
            totpEnrolled: false,
            totpElevated: false,
            offlinePreview: true,
          });
          setSurfaceMode('child');
          setBootstrapping(false);
        }
        return;
      }

      try {
        const status = await apiClient.getAuthStatus();
        if (cancelled) return;

        if (status.authenticated) {
          let loadedChildren: ChildProfile[] = [];
          try {
            loadedChildren = await apiClient.listChildren();
          } catch {
            loadedChildren = [];
          }
          if (cancelled) return;

          setChildrenProfiles(loadedChildren);
          setAuthState({
            authenticated: true,
            totpEnrolled: status.totp_enrolled,
            totpElevated: status.totp_elevated,
            offlinePreview: false,
          });
          setSurfaceMode(
            status.totp_enrolled && loadedChildren.length > 0 ? 'child' : 'parent'
          );
        } else {
          setChildrenProfiles([]);
          setAuthState({
            authenticated: false,
            totpEnrolled: false,
            totpElevated: false,
            offlinePreview: false,
          });
          setSurfaceMode('parent');
        }
      } catch {
        if (!cancelled) {
          setChildrenProfiles([]);
          setSurfaceMode('parent');
        }
      } finally {
        if (!cancelled) {
          setBootstrapping(false);
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAuthStateChange = useCallback(
    (nextState: AppAuthState) => {
      const enteringOfflinePreview = !authState.offlinePreview && nextState.offlinePreview;
      const newlyAuthenticated = !authState.authenticated && nextState.authenticated;
      const loggedOutCompletely = !nextState.authenticated && !nextState.offlinePreview;

      setAuthState(nextState);

      if (loggedOutCompletely) {
        soundSynth.stopLullaby();
        setChildrenProfiles([]);
        setGateModalOpen(false);
        setSurfaceMode('parent');
        return;
      }

      if (enteringOfflinePreview) {
        const previewKids = offlineCatalog.getPreviewChildren();
        setChildrenProfiles(previewKids);
        void offlineCatalog.loadManifest().catch(() => undefined);
        setSurfaceMode('child');
        return;
      }

      if (newlyAuthenticated) {
        void apiClient
          .listChildren()
          .then((kids) => {
            setChildrenProfiles(kids);
            if (nextState.totpEnrolled && kids.length > 0) {
              setSurfaceMode('child');
            }
          })
          .catch(() => undefined);
      }
    },
    [authState.authenticated, authState.offlinePreview]
  );

  const handleRequestParentGate = useCallback(() => {
    setGateModalOpen(true);
  }, []);

  const handleParentGateSuccess = useCallback(() => {
    soundSynth.stopLullaby();
    setGateModalOpen(false);
    setAuthState((prev) => ({
      ...prev,
      totpElevated: prev.authenticated ? true : prev.totpElevated,
    }));
    setSurfaceMode('parent');
  }, []);

  const handleExitToChildMode = useCallback(() => {
    setGateModalOpen(false);
    if (authState.offlinePreview && childrenProfiles.length === 0) {
      setChildrenProfiles(offlineCatalog.getPreviewChildren());
    }
    setSurfaceMode('child');
  }, [authState.offlinePreview, childrenProfiles.length]);

  const effectiveChildren = useMemo(() => {
    if (authState.offlinePreview && childrenProfiles.length === 0) {
      return offlineCatalog.getPreviewChildren();
    }
    return childrenProfiles;
  }, [authState.offlinePreview, childrenProfiles]);

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-[#E8F5E9] via-[#FCFDF9] to-[#E3F2FD] px-6 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-[#66BB6A] bg-white shadow-md">
          <img
            src="/icons/mama-icon.svg"
            alt="Mama"
            className="h-14 w-14"
          />
        </div>
        <p className="mt-4 text-lg font-bold text-slate-700">
          Waking up Mama&apos;s cozy classroom…
        </p>
      </div>
    );
  }

  if (surfaceMode === 'child') {
    return (
      <div className="relative min-h-screen bg-[#FCFDF9] text-slate-800">
        <ChildExperience
          childrenProfiles={effectiveChildren}
          isOfflinePreview={authState.offlinePreview}
          onRequestParentGate={handleRequestParentGate}
        />
        <ParentGateModal
          open={gateModalOpen}
          isOnline={isOnline}
          isOfflinePreview={authState.offlinePreview}
          onSuccess={handleParentGateSuccess}
          onClose={() => setGateModalOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#FCFDF9] text-slate-800">
      <LiquidAmbientWallpaper />
      <div className="relative z-10 min-h-screen">
        <ParentExperience
          isAuthenticated={authState.authenticated}
          isTotpEnrolled={authState.totpEnrolled}
          isTotpElevated={authState.totpElevated}
          isOfflinePreview={authState.offlinePreview}
          childrenProfiles={effectiveChildren}
          onChildrenChange={setChildrenProfiles}
          onAuthStateChange={handleAuthStateChange}
          onExitToChildMode={handleExitToChildMode}
        />
      </div>
    </div>
  );
};

export default App;
