import React, { useMemo, useState } from 'react';
import type { ChildProfile } from '../types/contracts';
import { offlineCatalog } from '../lib/offlineCatalog';
import { ChildAvatarLauncher } from './ChildAvatarLauncher';
import { ChildPlayView } from './ChildPlayView';
import { ThemeJourneyRoad } from './ThemeJourneyRoad';

export interface ChildExperienceProps {
  childrenProfiles: ChildProfile[];
  isOfflinePreview: boolean;
  onRequestParentGate: () => void;
}

export const ChildExperience: React.FC<ChildExperienceProps> = ({
  childrenProfiles,
  isOfflinePreview,
  onRequestParentGate,
}) => {
  // Strictly volatile React state — child display_name is NEVER written to Web Storage.
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [activePlayDay, setActivePlayDay] = useState<number | null>(null);

  const effectiveProfiles = useMemo(() => {
    if (childrenProfiles.length > 0) {
      return childrenProfiles;
    }
    return isOfflinePreview ? offlineCatalog.getPreviewChildren() : [];
  }, [childrenProfiles, isOfflinePreview]);

  const selectedChild = useMemo(
    () => effectiveProfiles.find((c) => c.child_id === selectedChildId) ?? null,
    [effectiveProfiles, selectedChildId],
  );

  if (!selectedChild) {
    return (
      <ChildAvatarLauncher
        childrenProfiles={effectiveProfiles}
        isOfflinePreview={isOfflinePreview}
        onSelectChild={(child) => {
          setSelectedChildId(child.child_id);
          setActivePlayDay(null);
        }}
        onRequestParentGate={onRequestParentGate}
      />
    );
  }

  if (activePlayDay !== null) {
    return (
      <ChildPlayView
        child={selectedChild}
        dayIndex={activePlayDay}
        isOfflinePreview={isOfflinePreview}
        hasSiblings={effectiveProfiles.length > 1}
        onExitToRoad={() => setActivePlayDay(null)}
        onSwitchSibling={() => {
          setActivePlayDay(null);
          setSelectedChildId(null);
        }}
        onRequestParentGate={onRequestParentGate}
      />
    );
  }

  return (
    <ThemeJourneyRoad
      child={selectedChild}
      isOfflinePreview={isOfflinePreview}
      canSwitchChild={effectiveProfiles.length > 0}
      onSwitchChild={() => {
        setActivePlayDay(null);
        setSelectedChildId(null);
      }}
      onPlayDay={(dayIdx) => setActivePlayDay(dayIdx)}
      onRequestParentGate={onRequestParentGate}
    />
  );
};
