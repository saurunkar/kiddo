import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileUp,
  Fingerprint,
  KeyRound,
  LogOut,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type {
  AgeYears,
  ChildProfile,
  ConceptCard,
  ConsentReceipt,
  LanguageTag,
  ModuleId,
  PlanTier,
  QuarantineItem,
  QuarantineStatus,
  TimerLedger,
} from '../types/contracts';
import { apiClient, ApiClientError } from '../lib/apiClient';
import { LiquidGlassSurface } from '../components/ui/LiquidGlassSurface';
import {
  ALL_LANGUAGE_OPTIONS,
  ALL_MODULE_IDS,
  ALL_MODULE_OPTIONS,
  AVATAR_OPTIONS,
  getCurriculumThemeForDay,
  PLAN_TIER_DAILY_LIMITS,
  resolveAvatarSprite,
} from './parentConstants';
import {
  clearOfflineGateCredentials,
  enrollOfflinePasskey,
  isOfflinePasskeyConfigured,
  isOfflinePinConfigured,
  isValidSixDigitPin,
  isWebAuthnSupported,
  PBKDF2_ITERATIONS,
  setupOfflinePin,
  verifyOfflinePasskey,
} from './offlineGateCrypto';

export type ParentConsoleTabKey = 'children' | 'books' | 'safety' | 'progress' | 'privacy';

export interface ParentConsoleViewProps {
  isAuthenticated: boolean;
  isOfflinePreview: boolean;
  childrenProfiles: ChildProfile[];
  onChildrenChange: (profiles: ChildProfile[]) => void;
  onLogout: () => Promise<void>;
  onSwitchToCloudSignIn: () => void;
  onExitToChildMode: () => void;
}

const MAX_BOOK_BYTES = 15 * 1024 * 1024; // 15 MiB strict ceiling
const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function todayDateIst(): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function buildPreviewLedger(child: ChildProfile): TimerLedger {
  return {
    family_id: child.family_id,
    child_id: child.child_id,
    date_ist: todayDateIst(),
    cap_minutes: child.cap_minutes,
    consumed_sec: 180,
    last_monotonic_ms: 180_000,
    boot_id: 'preview-boot',
    paused: false,
    lock_state: 'ACTIVE',
    override_count: 0,
  };
}

function formatError(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) {
    return err.message;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export const ParentConsoleView: React.FC<ParentConsoleViewProps> = ({
  isAuthenticated,
  isOfflinePreview,
  childrenProfiles,
  onChildrenChange,
  onLogout,
  onSwitchToCloudSignIn,
  onExitToChildMode,
}) => {
  const [activeTab, setActiveTab] = useState<ParentConsoleTabKey>('children');
  const [bannerNotice, setBannerNotice] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // --- Shared Consent & Security State ---
  const [activeConsent, setActiveConsent] = useState<ConsentReceipt | null>(null);
  const [allowRealName, setAllowRealName] = useState<boolean>(true);
  const [allowBookUploads, setAllowBookUploads] = useState<boolean>(false);
  const [allowLiveVoice, setAllowLiveVoice] = useState<boolean>(false);
  const [savingConsent, setSavingConsent] = useState<boolean>(false);

  // --- Tab 1: Children (1..5 Siblings) ---
  const [editingChildId, setEditingChildId] = useState<string | 'new'>(() =>
    childrenProfiles[0]?.child_id ?? 'new'
  );
  const [draftName, setDraftName] = useState<string>('');
  const [draftAge, setDraftAge] = useState<AgeYears>(5);
  const [draftAvatar, setDraftAvatar] = useState<string>('avatar_mango');
  const [draftLanguages, setDraftLanguages] = useState<LanguageTag[]>(['en-IN', 'hinglish']);
  const [draftCapMinutes, setDraftCapMinutes] = useState<number>(15);
  const [draftModules, setDraftModules] = useState<ModuleId[]>([...ALL_MODULE_IDS]);
  const [draftDayIndex, setDraftDayIndex] = useState<number>(1);
  const [inlineVpcChecked, setInlineVpcChecked] = useState<boolean>(true);
  const [savingChild, setSavingChild] = useState<boolean>(false);

  // --- Tab 2: Book Studio ---
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [bookTitle, setBookTitle] = useState<string>('Family Picture Book');
  const [bookTtlDays, setBookTtlDays] = useState<number>(30);
  const [uploadingBook, setUploadingBook] = useState<boolean>(false);
  const [lastIngestExifStripped, setLastIngestExifStripped] = useState<boolean | null>(null);
  const [conceptCards, setConceptCards] = useState<ConceptCard[]>([]);

  // --- Tab 3: Safety Review Queue ---
  const [quarantineFilter, setQuarantineFilter] = useState<'ALL' | QuarantineStatus>('PENDING');
  const [quarantineItems, setQuarantineItems] = useState<QuarantineItem[]>([]);
  const [loadingQuarantine, setLoadingQuarantine] = useState<boolean>(false);

  // --- Tab 4: Progress & Quotas ---
  const [timerLedgers, setTimerLedgers] = useState<Record<string, TimerLedger>>({});
  const [loadingTimers, setLoadingTimers] = useState<boolean>(false);
  const [planTier] = useState<PlanTier>('FREE');

  // --- Tab 5: Offline PIN / Passkey & DPDP Deletion ---
  const [newOfflinePin, setNewOfflinePin] = useState<string>('');
  const [confirmOfflinePin, setConfirmOfflinePin] = useState<string>('');
  const [pinReady, setPinReady] = useState<boolean>(() => isOfflinePinConfigured());
  const [passkeyReady, setPasskeyReady] = useState<boolean>(() => isOfflinePasskeyConfigured());
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState<boolean>(false);
  const [confirmDeleteChildId, setConfirmDeleteChildId] = useState<string | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState<boolean>(false);

  const selectedChild = useMemo(
    () =>
      editingChildId === 'new'
        ? null
        : childrenProfiles.find((c) => c.child_id === editingChildId) ?? null,
    [childrenProfiles, editingChildId]
  );

  // Populate form whenever selected child changes
  useEffect(() => {
    if (selectedChild) {
      setDraftName(selectedChild.display_name);
      setDraftAge(selectedChild.age_years);
      setDraftAvatar(resolveAvatarSprite(selectedChild.avatar_id).id);
      setDraftLanguages(
        selectedChild.preferred_languages.length > 0
          ? [...selectedChild.preferred_languages]
          : ['en-IN']
      );
      setDraftCapMinutes(selectedChild.cap_minutes);
      setDraftModules(
        selectedChild.enabled_modules.length > 0
          ? [...selectedChild.enabled_modules]
          : [...ALL_MODULE_IDS]
      );
      setDraftDayIndex(selectedChild.curriculum_day_index || 1);
    } else {
      setDraftName('');
      setDraftAge(5);
      setDraftAvatar('avatar_mango');
      setDraftLanguages(['hinglish', 'en-IN']);
      setDraftCapMinutes(15);
      setDraftModules([...ALL_MODULE_IDS]);
      setDraftDayIndex(1);
    }
  }, [selectedChild]);

  // Keep editingChildId valid when children list changes
  useEffect(() => {
    if (
      editingChildId !== 'new' &&
      !childrenProfiles.some((c) => c.child_id === editingChildId)
    ) {
      setEditingChildId(childrenProfiles[0]?.child_id ?? 'new');
    }
  }, [childrenProfiles, editingChildId]);

  const refreshCloudData = useCallback(async () => {
    if (isOfflinePreview || !isAuthenticated) {
      const localMap: Record<string, TimerLedger> = {};
      for (const child of childrenProfiles) {
        localMap[child.child_id] = buildPreviewLedger(child);
      }
      setTimerLedgers((prev) => ({ ...localMap, ...prev }));
      return;
    }

    try {
      const [consentRes, cardsRes, quarantineRes] = await Promise.allSettled([
        apiClient.getConsent(),
        apiClient.listConceptCards(),
        apiClient.listQuarantine(),
      ]);

      if (consentRes.status === 'fulfilled' && consentRes.value.active_consent) {
        const c = consentRes.value.active_consent;
        setActiveConsent(c);
        setAllowRealName(c.allow_real_name);
        setAllowBookUploads(c.allow_book_uploads);
        setAllowLiveVoice(c.allow_live_voice);
      }
      if (cardsRes.status === 'fulfilled') {
        setConceptCards(cardsRes.value);
      }
      if (quarantineRes.status === 'fulfilled') {
        setQuarantineItems(quarantineRes.value);
      }
    } catch {
      // Handled per-tab when needed
    }
  }, [isOfflinePreview, isAuthenticated, childrenProfiles]);

  useEffect(() => {
    void refreshCloudData();
  }, [refreshCloudData]);

  const refreshTimers = useCallback(async () => {
    if (isOfflinePreview || !isAuthenticated) {
      const next: Record<string, TimerLedger> = {};
      for (const child of childrenProfiles) {
        next[child.child_id] = timerLedgers[child.child_id] ?? buildPreviewLedger(child);
      }
      setTimerLedgers(next);
      return;
    }

    setLoadingTimers(true);
    try {
      const entries = await Promise.all(
        childrenProfiles.map(async (child) => {
          const ledger = await apiClient.getTimer(child.child_id);
          return [child.child_id, ledger] as const;
        })
      );
      setTimerLedgers(Object.fromEntries(entries));
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Unable to load child timer ledgers.'),
      });
    } finally {
      setLoadingTimers(false);
    }
  }, [childrenProfiles, isAuthenticated, isOfflinePreview, timerLedgers]);

  useEffect(() => {
    if (activeTab === 'progress' || activeTab === 'children') {
      void refreshTimers();
    }
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingQuarantineCount = useMemo(
    () => quarantineItems.filter((q) => q.status === 'PENDING').length,
    [quarantineItems]
  );

  const toggleLanguage = (tag: LanguageTag) => {
    setDraftLanguages((prev) => {
      if (prev.includes(tag)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== tag);
      }
      if (prev.length >= 5) {
        setBannerNotice({
          tone: 'info',
          text: 'Up to 5 preferred languages/code-mixes can be active per child profile.',
        });
        return prev;
      }
      return [...prev, tag];
    });
  };

  const toggleModule = (modId: ModuleId) => {
    setDraftModules((prev) => {
      if (prev.includes(modId)) {
        if (prev.length <= 1) {
          setBannerNotice({
            tone: 'info',
            text: 'At least 1 learning module must stay enabled.',
          });
          return prev;
        }
        return prev.filter((m) => m !== modId);
      }
      return [...prev, modId];
    });
  };

  const handleSaveChild = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setBannerNotice({ tone: 'error', text: 'Please enter a display name for your child.' });
      return;
    }
    if (editingChildId === 'new' && childrenProfiles.length >= 5) {
      setBannerNotice({ tone: 'error', text: 'Maximum of 5 sibling profiles reached.' });
      return;
    }

    setSavingChild(true);
    setBannerNotice(null);

    try {
      if (isOfflinePreview) {
        if (editingChildId === 'new') {
          const created: ChildProfile = {
            child_id: `preview-${Date.now().toString(36)}`,
            family_id: 'preview-local-family',
            display_name: trimmedName,
            age_years: draftAge,
            avatar_id: draftAvatar,
            preferred_languages: draftLanguages,
            cap_minutes: draftCapMinutes,
            enabled_modules: draftModules,
            curriculum_day_index: draftDayIndex,
          };
          const next = [...childrenProfiles, created];
          onChildrenChange(next);
          setEditingChildId(created.child_id);
          setTimerLedgers((prev) => ({ ...prev, [created.child_id]: buildPreviewLedger(created) }));
          setBannerNotice({
            tone: 'success',
            text: `Added ${trimmedName} in volatile Offline Preview memory (zero disk PII).`,
          });
        } else {
          const next = childrenProfiles.map((c) =>
            c.child_id === editingChildId
              ? {
                  ...c,
                  display_name: trimmedName,
                  age_years: draftAge,
                  avatar_id: draftAvatar,
                  preferred_languages: draftLanguages,
                  cap_minutes: draftCapMinutes,
                  enabled_modules: draftModules,
                  curriculum_day_index: draftDayIndex,
                }
              : c
          );
          onChildrenChange(next);
          setBannerNotice({
            tone: 'success',
            text: `Updated ${trimmedName} in volatile Offline Preview memory.`,
          });
        }
        return;
      }

      // Online mode: ensure DPDP real-name consent exists before creating/updating child name
      if ((!activeConsent || !activeConsent.allow_real_name) && inlineVpcChecked) {
        const savedConsent = await apiClient.saveConsent({
          vpc_method: 'totp_parent_gate',
          allow_real_name: true,
          allow_book_uploads: allowBookUploads,
          allow_live_voice: allowLiveVoice,
        });
        setActiveConsent(savedConsent);
        setAllowRealName(true);
      }

      if (editingChildId === 'new') {
        const created = await apiClient.createChild({
          display_name: trimmedName,
          age_years: draftAge,
          avatar_id: draftAvatar,
          preferred_languages: draftLanguages,
          cap_minutes: draftCapMinutes,
          enabled_modules: draftModules,
          curriculum_day_index: draftDayIndex,
        });
        const next = [...childrenProfiles, created];
        onChildrenChange(next);
        setEditingChildId(created.child_id);
        setBannerNotice({
          tone: 'success',
          text: `Saved ${created.display_name} with AES-256-GCM encrypted name in asia-south1.`,
        });
      } else {
        const updated = await apiClient.updateChild(editingChildId, {
          display_name: trimmedName,
          age_years: draftAge,
          avatar_id: draftAvatar,
          preferred_languages: draftLanguages,
          cap_minutes: draftCapMinutes,
          enabled_modules: draftModules,
          curriculum_day_index: draftDayIndex,
        });
        const next = childrenProfiles.map((c) =>
          c.child_id === editingChildId ? updated : c
        );
        onChildrenChange(next);
        setBannerNotice({
          tone: 'success',
          text: `Saved profile settings for ${updated.display_name}.`,
        });
      }
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Failed to save child profile.'),
      });
    } finally {
      setSavingChild(false);
    }
  };

  const handleSameDayOverride = async (child: ChildProfile, targetCapMinutes: number) => {
    const safeCap = Math.max(1, Math.min(30, Math.round(targetCapMinutes)));
    if (isOfflinePreview) {
      setTimerLedgers((prev) => {
        const base = prev[child.child_id] ?? buildPreviewLedger(child);
        return {
          ...prev,
          [child.child_id]: {
            ...base,
            cap_minutes: safeCap,
            override_count: base.override_count + 1,
            lock_state: base.consumed_sec >= safeCap * 60 ? 'LOCKED' : 'ACTIVE',
          },
        };
      });
      setBannerNotice({
        tone: 'success',
        text: `Applied same-day timer override (${safeCap}m) for ${child.display_name} in preview.`,
      });
      return;
    }

    try {
      const updatedLedger = await apiClient.overrideTimer(child.child_id, safeCap);
      setTimerLedgers((prev) => ({ ...prev, [child.child_id]: updatedLedger }));
      setBannerNotice({
        tone: 'success',
        text: `Applied same-day timer cap override (${updatedLedger.cap_minutes} min) for ${child.display_name}.`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Unable to override today timer cap.'),
      });
    }
  };

  const handleTogglePauseTimer = async (child: ChildProfile) => {
    const current = timerLedgers[child.child_id] ?? buildPreviewLedger(child);
    const nextPaused = !current.paused;

    if (isOfflinePreview) {
      setTimerLedgers((prev) => ({
        ...prev,
        [child.child_id]: { ...current, paused: nextPaused },
      }));
      return;
    }

    try {
      const updated = await apiClient.pauseTimer(child.child_id, nextPaused);
      setTimerLedgers((prev) => ({ ...prev, [child.child_id]: updated }));
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Could not toggle timer pause state.'),
      });
    }
  };

  // --- Tab 2: Book Studio Handlers ---
  const handleBookFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const rawMime = (file.type || '').toLowerCase();
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (!ALLOWED_UPLOAD_MIMES.has(normalizedMime)) {
      setBannerNotice({
        tone: 'error',
        text: 'Only JPEG, PNG, WebP photos or PDF documents are supported.',
      });
      return;
    }
    if (file.size <= 0 || file.size > MAX_BOOK_BYTES) {
      setBannerNotice({
        tone: 'error',
        text: 'Book upload must be 15 MB or smaller.',
      });
      return;
    }

    setUploadingBook(true);
    setBannerNotice(null);
    try {
      if (isOfflinePreview) {
        const previewCard: ConceptCard = {
          card_id: `preview-card-${Date.now().toString(36)}`,
          family_id: 'preview-local-family',
          job_id: `preview-job-${Date.now().toString(36)}`,
          title_label: bookTitle.trim() || file.name.slice(0, 60) || 'Family Book',
          objects: ['mango', 'banyan_tree', 'clay_pot', 'sparrow'],
          phonics_cues: ['m -> mango', 'b -> banyan', 'p -> pot'],
          counting_motifs: ['3 ripe mangoes', '5 green leaves'],
          expires_at: new Date(Date.now() + bookTtlDays * 86_400_000).toISOString(),
          status: 'EXTRACTED',
        };
        setLastIngestExifStripped(normalizedMime.startsWith('image/'));
        setConceptCards((prev) => [previewCard, ...prev]);
        setBannerNotice({
          tone: 'success',
          text: 'Preview ConceptCard extracted locally in memory (zero cloud upload).',
        });
        return;
      }

      const buffer = await file.arrayBuffer();
      const base64Payload = arrayBufferToBase64(buffer);
      const res = await apiClient.ingestBook({
        declared_mime: normalizedMime,
        content_base64: base64Payload,
        title_label: bookTitle.trim() || 'Family Book',
        ttl_days: bookTtlDays,
      });

      setLastIngestExifStripped(res.exif_stripped);
      setConceptCards((prev) => [
        res.concept_card,
        ...prev.filter((c) => c.card_id !== res.concept_card.card_id),
      ]);
      setBannerNotice({
        tone: 'success',
        text: `Extracted IP-safe ConceptCard "${res.concept_card.title_label}" (${
          res.exif_stripped ? 'EXIF stripped' : `${res.page_count} page PDF`
        }).`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Book upload & concept extraction failed.'),
      });
    } finally {
      setUploadingBook(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleDeleteConceptCard = async (cardId: string) => {
    if (isOfflinePreview) {
      setConceptCards((prev) => prev.filter((c) => c.card_id !== cardId));
      return;
    }
    try {
      await apiClient.deleteConceptCard(cardId);
      setConceptCards((prev) => prev.filter((c) => c.card_id !== cardId));
      setBannerNotice({ tone: 'success', text: 'Deleted ConceptCard immediately.' });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Unable to delete ConceptCard.'),
      });
    }
  };

  // --- Tab 3: Safety Queue Handlers ---
  const refreshQuarantineQueue = async () => {
    if (isOfflinePreview) return;
    setLoadingQuarantine(true);
    try {
      const items = await apiClient.listQuarantine();
      setQuarantineItems(items);
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Unable to load safety review queue.'),
      });
    } finally {
      setLoadingQuarantine(false);
    }
  };

  const handleQuarantineReview = async (artifactId: string, approve: boolean) => {
    if (isOfflinePreview) {
      setQuarantineItems((prev) =>
        prev.map((item) =>
          item.artifact_id === artifactId
            ? {
                ...item,
                status: approve ? 'APPROVED' : 'REJECTED',
                verdict: approve ? 'APPROVED' : 'REJECTED',
                reviewed_at: new Date().toISOString(),
              }
            : item
        )
      );
      return;
    }

    try {
      const updated = await apiClient.reviewQuarantine(artifactId, approve);
      setQuarantineItems((prev) =>
        prev.map((item) => (item.artifact_id === artifactId ? updated : item))
      );
      setBannerNotice({
        tone: 'success',
        text: `Marked quarantined item as ${approve ? 'APPROVED' : 'REJECTED'}.`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Could not apply quarantine review decision.'),
      });
    }
  };

  const addPreviewQuarantineSample = () => {
    const sample: QuarantineItem = {
      artifact_id: `preview-art-${Date.now().toString(36)}`,
      family_id: 'preview-local-family',
      task_id: 'task-preview-a2a',
      pack_id: 'personalized_age5_d012',
      scene_id: 'scene_book_scavenger_2',
      verdict: 'QUARANTINED',
      reasons: ['BORDERLINE_CONFIDENCE_0_74', 'NOVEL_BOOK_CONCEPT_REVIEW'],
      confidence: 0.74,
      status: 'PENDING',
      content_snapshot: {
        module: 'book_scavenger',
        mama_prompt: 'Can you spot three round clay pots near the courtyard banyan tree?',
      },
      created_at: new Date().toISOString(),
    };
    setQuarantineItems((prev) => [sample, ...prev]);
  };

  // --- Tab 5: DPDP Consent, Offline Gate & Deletion Handlers ---
  const handleSaveConsentSwitches = async () => {
    setSavingConsent(true);
    setBannerNotice(null);
    try {
      if (isOfflinePreview) {
        const simulated: ConsentReceipt = {
          consent_id: `preview-cns-${Date.now().toString(36)}`,
          family_id: 'preview-local-family',
          consent_version: '1.0',
          accepted_at: new Date().toISOString(),
          vpc_method: 'offline_preview_pin',
          allow_real_name: allowRealName,
          allow_book_uploads: allowBookUploads,
          allow_live_voice: allowLiveVoice,
          grievance_ref: 'grievance@mama.educator.local',
        };
        setActiveConsent(simulated);
        setBannerNotice({
          tone: 'success',
          text: 'Updated preview DPDP consent switches in volatile memory.',
        });
        return;
      }

      const receipt = await apiClient.saveConsent({
        vpc_method: 'totp_parent_gate',
        allow_real_name: allowRealName,
        allow_book_uploads: allowBookUploads,
        allow_live_voice: allowLiveVoice,
      });
      setActiveConsent(receipt);
      setBannerNotice({
        tone: 'success',
        text: `Recorded immutable DPDP ConsentReceipt (${receipt.consent_id}).`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Could not record DPDP consent receipt.'),
      });
    } finally {
      setSavingConsent(false);
    }
  };

  const handleSaveOfflinePinInConsole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidSixDigitPin(newOfflinePin)) {
      setBannerNotice({ tone: 'error', text: 'Offline PIN must be exactly 6 digits.' });
      return;
    }
    if (newOfflinePin.trim() !== confirmOfflinePin.trim()) {
      setBannerNotice({ tone: 'error', text: 'Offline PIN confirmation does not match.' });
      return;
    }

    setPrivacyBusy(true);
    try {
      await setupOfflinePin(newOfflinePin.trim());
      setPinReady(true);
      setNewOfflinePin('');
      setConfirmOfflinePin('');
      setBannerNotice({
        tone: 'success',
        text: `Saved local 6-digit Offline PIN (PBKDF2-SHA256, ${PBKDF2_ITERATIONS.toLocaleString()} iterations + 16B salt).`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Failed to configure local Offline PIN.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleEnrollPasskeyInConsole = async () => {
    setPrivacyBusy(true);
    try {
      const ok = await enrollOfflinePasskey();
      if (ok) {
        setPasskeyReady(true);
        setBannerNotice({
          tone: 'success',
          text: 'Enrolled WebAuthn Device Biometric Passkey (`userVerification: required`).',
        });
      }
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Device Biometric Passkey setup failed.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleTestPasskeyInConsole = async () => {
    setPrivacyBusy(true);
    try {
      const verified = await verifyOfflinePasskey();
      if (verified) {
        setBannerNotice({
          tone: 'success',
          text: 'WebAuthn Device Biometric verified cleanly!',
        });
      }
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Biometric verification cancelled or failed.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    if (isOfflinePreview) {
      setBannerNotice({
        tone: 'info',
        text: 'Offline Preview uses zero cloud sessions — nothing to revoke on server.',
      });
      return;
    }
    setPrivacyBusy(true);
    try {
      const res = await apiClient.revokeAllSessions();
      setBannerNotice({
        tone: 'success',
        text: `Revoked ${res.revoked_count} active session(s). Signing out...`,
      });
      await onLogout();
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Unable to revoke active sessions.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleDeleteSingleChild = async (child: ChildProfile) => {
    setPrivacyBusy(true);
    try {
      if (!isOfflinePreview) {
        await apiClient.deleteChild(child.child_id);
      }
      const remaining = childrenProfiles.filter((c) => c.child_id !== child.child_id);
      onChildrenChange(remaining);
      setConfirmDeleteChildId(null);
      setBannerNotice({
        tone: 'success',
        text: `Cascading DPDP erasure completed for ${child.display_name}.`,
      });
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Child profile deletion failed.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleCascadeDeleteFamilyAccount = async () => {
    setPrivacyBusy(true);
    try {
      if (!isOfflinePreview) {
        await apiClient.deleteAccount();
      }
      clearOfflineGateCredentials();
      setPinReady(false);
      setPasskeyReady(false);
      setConfirmDeleteAccount(false);
      await onLogout();
    } catch (err) {
      setBannerNotice({
        tone: 'error',
        text: formatError(err, 'Cascading family account deletion failed.'),
      });
    } finally {
      setPrivacyBusy(false);
    }
  };

  const navItems: readonly {
    key: ParentConsoleTabKey;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      key: 'children',
      label: 'Children (1–5)',
      shortLabel: 'Children',
      icon: <Users className="h-4 w-4" aria-hidden="true" />,
      badge: childrenProfiles.length,
    },
    {
      key: 'books',
      label: 'Book Studio',
      shortLabel: 'Books',
      icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
      badge: conceptCards.length || undefined,
    },
    {
      key: 'safety',
      label: 'Safety Queue',
      shortLabel: 'Safety',
      icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
      badge: pendingQuarantineCount || undefined,
    },
    {
      key: 'progress',
      label: 'Progress & Quotas',
      shortLabel: 'Progress',
      icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
    },
    {
      key: 'privacy',
      label: 'DPDP & Security',
      shortLabel: 'Privacy',
      icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  const filteredQuarantine = useMemo(
    () =>
      quarantineFilter === 'ALL'
        ? quarantineItems
        : quarantineItems.filter((i) => i.status === quarantineFilter),
    [quarantineFilter, quarantineItems]
  );

  const tierLimits = PLAN_TIER_DAILY_LIMITS[planTier];

  return (
    <div
      className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-3 pt-3 pb-28 sm:px-6 sm:pt-5 md:pb-8 landscape:pb-8"
      data-testid="parent-console-view"
    >
      {/* Top Header Bar */}
      <LiquidGlassSurface
        as="header"
        cornerRadius={24}
        className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-extrabold text-slate-900 sm:text-lg">
                Mama Parent Console
              </h1>
              {isOfflinePreview ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  Offline Preview · Zero Cloud Calls
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-900">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  TOTP Elevated · asia-south1
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              Play Families isolated parent control plane · Zero child login or Ad-ID
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExitToChildMode}
            data-testid="exit-to-child-mode-btn"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Child Play Mode</span>
          </button>

          {isOfflinePreview ? (
            <button
              type="button"
              onClick={onSwitchToCloudSignIn}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <span>Cloud Sign-In</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void onLogout()}
              data-testid="parent-logout-btn"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </LiquidGlassSurface>

      {bannerNotice && (
        <div
          role="status"
          className={`mb-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            bannerNotice.tone === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : bannerNotice.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-sky-200 bg-sky-50 text-sky-900'
          }`}
        >
          <span>{bannerNotice.text}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="text-xs underline opacity-75 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Adaptive Layout: Left NavigationRail on landscape / md+, main content on right */}
      <div className="flex flex-1 gap-5">
        <aside
          aria-label="Parent Console Navigation Rail"
          className="hidden w-56 shrink-0 md:block landscape:block"
        >
          <LiquidGlassSurface as="nav" cornerRadius={26} className="sticky top-4 space-y-1.5 p-2.5">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  data-testid={`rail-tab-${item.key}`}
                  className={`flex min-h-[46px] w-full items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-xs font-bold transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/75 hover:text-slate-950'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[11px] ${
                        active ? 'bg-white/25 text-white' : 'bg-slate-200/80 text-slate-800'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </LiquidGlassSurface>
        </aside>

        {/* Main Tab Content */}
        <main className="min-w-0 flex-1 space-y-5">
          {/* TAB 1: CHILDREN (1..5 SIBLINGS) */}
          {activeTab === 'children' && (
            <div className="space-y-5" data-testid="tab-panel-children">
              {/* Sibling selector strip */}
              <LiquidGlassSurface cornerRadius={26} className="p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Sibling Profiles ({childrenProfiles.length} / 5)
                    </h2>
                    <p className="text-xs text-slate-600">
                      Child names exist strictly in volatile memory on device and are cleared on
                      sign-out.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={childrenProfiles.length >= 5}
                    onClick={() => setEditingChildId('new')}
                    data-testid="add-sibling-btn"
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold transition ${
                      editingChildId === 'new'
                        ? 'bg-slate-900 text-white'
                        : 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {childrenProfiles.length >= 5 ? 'Max 5 Siblings' : 'Add Sibling'}
                    </span>
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap gap-2.5">
                  {childrenProfiles.map((child) => {
                    const avatar = resolveAvatarSprite(child.avatar_id);
                    const selected = editingChildId === child.child_id;
                    return (
                      <button
                        key={child.child_id}
                        type="button"
                        onClick={() => setEditingChildId(child.child_id)}
                        className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-left transition ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/90 shadow-xs'
                            : 'border-slate-200 bg-white/85 hover:border-slate-300'
                        }`}
                      >
                        <img
                          src={avatar.spritePath}
                          alt={avatar.label}
                          className="h-9 w-9 rounded-xl object-contain p-1"
                          style={{ backgroundColor: avatar.bgTint }}
                        />
                        <div>
                          <p className="text-xs font-bold text-slate-900">{child.display_name}</p>
                          <p className="text-[11px] text-slate-600">
                            Age {child.age_years} · {child.cap_minutes}m cap
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </LiquidGlassSurface>

              {/* Child Create / Edit Form */}
              <LiquidGlassSurface cornerRadius={28} className="p-5 sm:p-6">
                <form onSubmit={(e) => void handleSaveChild(e)} className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">
                      {editingChildId === 'new'
                        ? 'Create Sibling Profile'
                        : `Edit ${selectedChild?.display_name ?? 'Sibling'}`}
                    </h3>
                    {selectedChild && (
                      <button
                        type="button"
                        onClick={() => void handleSameDayOverride(selectedChild, draftCapMinutes)}
                        data-testid="same-day-override-btn"
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                      >
                        <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
                        <span>Apply {draftCapMinutes}m Same-Day Override Now</span>
                      </button>
                    )}
                  </div>

                  {/* Display Name & Age Picker */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="child-display-name"
                        className="block text-xs font-bold text-slate-800"
                      >
                        Child First / Display Name
                      </label>
                      <input
                        id="child-display-name"
                        type="text"
                        maxLength={64}
                        required
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        placeholder="e.g., Aarav, Ananya, Karthik"
                        data-testid="child-name-input"
                        className="mt-1.5 min-h-[44px] w-full rounded-2xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                    </div>

                    <div>
                      <span className="block text-xs font-bold text-slate-800">
                        Age Band (Sets Scene Duration Ceiling)
                      </span>
                      <div className="mt-1.5 grid grid-cols-3 gap-2">
                        {([4, 5, 6] as const).map((age) => {
                          const active = draftAge === age;
                          const maxSec = age === 4 ? 90 : age === 5 ? 120 : 180;
                          return (
                            <button
                              key={age}
                              type="button"
                              onClick={() => setDraftAge(age)}
                              className={`flex min-h-[44px] flex-col items-center justify-center rounded-2xl border px-2 py-1 text-xs font-bold transition ${
                                active
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                              }`}
                            >
                              <span>Age {age}</span>
                              <span
                                className={`text-[10px] font-medium ${
                                  active ? 'text-emerald-100' : 'text-slate-500'
                                }`}
                              >
                                &le;{maxSec}s/scene
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Avatar Picker (10 Evergreen Sprites) */}
                  <div>
                    <span className="block text-xs font-bold text-slate-800">
                      Choose Cozy Avatar
                    </span>
                    <div className="mt-2 grid grid-cols-5 gap-2 sm:grid-cols-10">
                      {AVATAR_OPTIONS.map((opt) => {
                        const chosen = draftAvatar === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setDraftAvatar(opt.id)}
                            title={opt.label}
                            aria-label={opt.label}
                            className={`flex flex-col items-center justify-center rounded-2xl border p-2 transition ${
                              chosen
                                ? 'border-emerald-600 ring-2 ring-emerald-500/40 bg-white'
                                : 'border-slate-200/80 bg-white/75 hover:bg-white'
                            }`}
                          >
                            <img
                              src={opt.spritePath}
                              alt={opt.label}
                              className="h-9 w-9 object-contain"
                            />
                            <span className="mt-1 max-w-full truncate text-[10px] font-semibold text-slate-700">
                              {opt.label.split(' ')[1] || opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Multi-select across all 9 Indian languages & code-mixes */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Preferred Indian Languages &amp; Code-Mixes (Select 1–5 across all 9)
                      </span>
                      <span className="font-mono text-xs font-semibold text-emerald-800">
                        {draftLanguages.length} / 5 selected
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {ALL_LANGUAGE_OPTIONS.map((lang) => {
                        const checked = draftLanguages.includes(lang.tag);
                        return (
                          <button
                            key={lang.tag}
                            type="button"
                            onClick={() => toggleLanguage(lang.tag)}
                            data-testid={`lang-toggle-${lang.tag}`}
                            className={`flex min-h-[46px] items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left text-xs transition ${
                              checked
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold'
                                : 'border-slate-200 bg-white/85 text-slate-700 hover:bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate">{lang.label}</p>
                              <p className="truncate text-[10px] text-slate-500">
                                {lang.nativeBadge}
                              </p>
                            </div>
                            {checked && (
                              <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Daily Timer Cap Slider (1..30 min, default 15m) */}
                  <div className="rounded-2xl border border-slate-200/80 bg-white/85 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="daily-cap-slider" className="text-xs font-bold text-slate-900">
                        Daily Screen-Time Cap (Play Families Hard Ceiling: 1–30 min)
                      </label>
                      <span className="rounded-full bg-emerald-100 px-3 py-0.5 font-mono text-xs font-extrabold text-emerald-900">
                        {draftCapMinutes} min / day
                      </span>
                    </div>
                    <input
                      id="daily-cap-slider"
                      type="range"
                      min={1}
                      max={30}
                      step={1}
                      value={draftCapMinutes}
                      onChange={(e) => setDraftCapMinutes(Number(e.target.value))}
                      data-testid="daily-cap-slider"
                      className="mt-3 w-full accent-emerald-600"
                    />
                    <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-slate-500">
                      <span>1m</span>
                      <div className="flex gap-1.5">
                        {[10, 15, 20, 30].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDraftCapMinutes(preset)}
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                              draftCapMinutes === preset
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {preset}m
                          </button>
                        ))}
                      </div>
                      <span>30m max</span>
                    </div>
                  </div>

                  {/* 8 Module Toggles */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">
                        Active Learning Modules ({draftModules.length} / 8)
                      </span>
                    </div>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {ALL_MODULE_OPTIONS.map((mod) => {
                        const enabled = draftModules.includes(mod.id);
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onClick={() => toggleModule(mod.id)}
                            data-testid={`module-toggle-${mod.id}`}
                            className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                              enabled
                                ? 'border-emerald-500/80 bg-white shadow-2xs'
                                : 'border-slate-200 bg-slate-50/70 opacity-65'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900">{mod.title}</p>
                              <p className="truncate text-[11px] text-slate-600">
                                {mod.shortDesc}
                              </p>
                            </div>
                            <span
                              className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition ${
                                enabled ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                              }`}
                            >
                              <span className="h-5 w-5 rounded-full bg-white shadow-xs" />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Inline DPDP VPC confirmation if not yet saved online */}
                  {!isOfflinePreview && (!activeConsent || !activeConsent.allow_real_name) && (
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950">
                      <input
                        type="checkbox"
                        checked={inlineVpcChecked}
                        onChange={(e) => setInlineVpcChecked(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-emerald-500 text-emerald-600"
                      />
                      <span>
                        <strong>DPDP Verifiable Parental Consent:</strong> I consent to storing my
                        child&apos;s display name encrypted with AES-256-GCM in Mumbai (
                        <code>asia-south1</code>) solely for local greeting hydration.
                      </span>
                    </label>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingChild}
                      data-testid="save-child-profile-btn"
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {savingChild
                          ? 'Saving Profile...'
                          : editingChildId === 'new'
                            ? 'Create Sibling Profile'
                            : 'Save Sibling Changes'}
                      </span>
                    </button>
                  </div>
                </form>
              </LiquidGlassSurface>
            </div>
          )}

          {/* TAB 2: BOOK STUDIO (UPLOAD PDF/PHOTO <= 15 MB) */}
          {activeTab === 'books' && (
            <div className="space-y-5" data-testid="tab-panel-books">
              <LiquidGlassSurface cornerRadius={28} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-900">
                      EXIF Stripped · 24h Quarantine Raw Delete · IP-Safe Concept Cards
                    </span>
                    <h2 className="mt-1.5 text-lg font-extrabold text-slate-900">
                      Family Book Studio
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Upload a photo or PDF (&le;15 MB) of your child&apos;s storybook. Raw pages
                      have EXIF/GPS metadata stripped immediately and are never redistributed —
                      only structured objects, phonics cues, and counting motifs are retained.
                    </p>
                  </div>

                  {lastIngestExifStripped !== null && (
                    <span
                      data-testid="exif-stripped-badge"
                      className="inline-flex items-center gap-1.5 rounded-2xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900"
                    >
                      <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      <span>
                        {lastIngestExifStripped
                          ? 'EXIF & GPS Stripped Verified'
                          : 'PDF Sanitized & Validated'}
                      </span>
                    </span>
                  )}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="book-title-input" className="block text-xs font-bold text-slate-800">
                      Book / Page Label
                    </label>
                    <input
                      id="book-title-input"
                      type="text"
                      maxLength={80}
                      value={bookTitle}
                      onChange={(e) => setBookTitle(e.target.value)}
                      placeholder="Family Picture Book"
                      className="mt-1 min-h-[42px] w-full rounded-2xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="book-ttl-select" className="block text-xs font-bold text-slate-800">
                      Concept Card Auto-Delete TTL
                    </label>
                    <select
                      id="book-ttl-select"
                      value={bookTtlDays}
                      onChange={(e) => setBookTtlDays(Number(e.target.value))}
                      className="mt-1 min-h-[42px] w-full rounded-2xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                    >
                      <option value={7}>7 Days TTL</option>
                      <option value={30}>30 Days TTL</option>
                      <option value={90}>90 Days TTL</option>
                    </select>
                  </div>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => void handleBookFileSelected(e.target.files?.[0])}
                  className="hidden"
                  data-testid="book-file-input"
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => void handleBookFileSelected(e.target.files?.[0])}
                  className="hidden"
                />

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={uploadingBook}
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="book-upload-picker-btn"
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <FileUp className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {uploadingBook
                        ? 'Stripping EXIF & Extracting...'
                        : 'Choose PDF or Photo (≤15 MB)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={uploadingBook}
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Camera className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <span>Snap Book Page Photo</span>
                  </button>
                </div>
              </LiquidGlassSurface>

              {/* Extracted Concept Cards Grid */}
              <LiquidGlassSurface cornerRadius={26} className="p-5 sm:p-6">
                <h3 className="text-base font-bold text-slate-900">
                  Derived Concept Cards ({conceptCards.length})
                </h3>
                {conceptCards.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-600">
                    No active ConceptCards yet. Upload a storybook photo or PDF above to derive
                    IP-safe objects, phonics cues, and counting motifs for Book Scavenger scenes.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    {conceptCards.map((card) => (
                      <div
                        key={card.card_id}
                        data-testid={`concept-card-${card.card_id}`}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white/90 p-4 shadow-2xs"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                                EXIF Stripped · IP-Safe
                              </span>
                              <h4 className="mt-1 text-sm font-extrabold text-slate-900">
                                {card.title_label}
                              </h4>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteConceptCard(card.card_id)}
                              aria-label={`Delete ${card.title_label}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>

                          {card.objects.length > 0 && (
                            <div className="mt-3">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Objects
                              </span>
                              <div className="mt-1 flex flex-wrap gap-1.5">
                                {card.objects.map((obj) => (
                                  <span
                                    key={obj}
                                    className="rounded-lg bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-900"
                                  >
                                    {obj}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {card.phonics_cues.length > 0 && (
                            <div className="mt-2.5">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Phonics Cues
                              </span>
                              <div className="mt-1 flex flex-wrap gap-1.5">
                                {card.phonics_cues.map((cue) => (
                                  <span
                                    key={cue}
                                    className="rounded-lg bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-950"
                                  >
                                    {cue}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {card.counting_motifs.length > 0 && (
                            <div className="mt-2.5">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Counting Motifs
                              </span>
                              <div className="mt-1 flex flex-wrap gap-1.5">
                                {card.counting_motifs.map((motif) => (
                                  <span
                                    key={motif}
                                    className="rounded-lg bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-900"
                                  >
                                    {motif}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        <p className="mt-3 text-[11px] text-slate-500">
                          Auto-expires: {new Date(card.expires_at).toLocaleDateString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </LiquidGlassSurface>
            </div>
          )}

          {/* TAB 3: 1-TAP SAFETY REVIEW QUEUE */}
          {activeTab === 'safety' && (
            <div className="space-y-5" data-testid="tab-panel-safety">
              <LiquidGlassSurface cornerRadius={28} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900">
                      1-Tap Safety Review Queue
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      A2A <code>mama-parent-agent</code> routes borderline generated scenes to{' '}
                      <code>QUARANTINED</code> for your 1-tap approval or rejection.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {isOfflinePreview ? (
                      <button
                        type="button"
                        onClick={addPreviewQuarantineSample}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Simulate Quarantine Item</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={loadingQuarantine}
                        onClick={() => void refreshQuarantineQueue()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${loadingQuarantine ? 'animate-spin' : ''}`}
                        />
                        <span>Refresh</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  {(['PENDING', 'ALL', 'APPROVED', 'REJECTED'] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setQuarantineFilter(statusKey)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        quarantineFilter === statusKey
                          ? 'bg-slate-900 text-white'
                          : 'bg-white/80 text-slate-700 hover:bg-white'
                      }`}
                    >
                      {statusKey}
                    </button>
                  ))}
                </div>

                {filteredQuarantine.length === 0 ? (
                  <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 text-center">
                    <ShieldCheck className="mx-auto h-7 w-7 text-emerald-600" aria-hidden="true" />
                    <p className="mt-2 text-sm font-bold text-emerald-950">
                      Zero Quarantined Items Pending Review
                    </p>
                    <p className="mt-1 text-xs text-emerald-900/80">
                      All active Evergreen &amp; personalized packs passed deterministic schema,
                      anti-verbatim n-gram, loudness (-16 LUFS), and age safety checks.
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {filteredQuarantine.map((item) => {
                      const promptPreview =
                        typeof item.content_snapshot?.mama_prompt === 'string'
                          ? item.content_snapshot.mama_prompt
                          : JSON.stringify(item.content_snapshot);
                      return (
                        <div
                          key={item.artifact_id}
                          data-testid={`quarantine-item-${item.artifact_id}`}
                          className="rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  item.status === 'APPROVED'
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : item.status === 'REJECTED'
                                      ? 'bg-rose-100 text-rose-900'
                                      : 'bg-amber-100 text-amber-950'
                                }`}
                              >
                                {item.status}
                              </span>
                              <span className="font-mono text-xs font-semibold text-slate-700">
                                {item.pack_id}
                                {item.scene_id ? ` · ${item.scene_id}` : ''}
                              </span>
                            </div>
                            <span className="font-mono text-xs text-slate-500">
                              Confidence: {Math.round(item.confidence * 100)}%
                            </span>
                          </div>

                          <p className="mt-2 rounded-xl bg-slate-50 p-3 text-xs font-medium text-slate-800">
                            {promptPreview}
                          </p>

                          {item.reasons.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {item.reasons.map((reason) => (
                                <span
                                  key={reason}
                                  className="rounded-lg bg-amber-50 px-2 py-0.5 font-mono text-[11px] text-amber-900"
                                >
                                  {reason}
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap gap-2.5">
                            <button
                              type="button"
                              onClick={() => void handleQuarantineReview(item.artifact_id, true)}
                              data-testid={`approve-quarantine-${item.artifact_id}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              <span>Approve for Child Play</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleQuarantineReview(item.artifact_id, false)}
                              data-testid={`reject-quarantine-${item.artifact_id}`}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-900 hover:bg-rose-100"
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              <span>Reject Artifact</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </LiquidGlassSurface>
            </div>
          )}

          {/* TAB 4: PROGRESS & QUOTAS */}
          {activeTab === 'progress' && (
            <div className="space-y-5" data-testid="tab-panel-progress">
              <LiquidGlassSurface cornerRadius={28} className="p-5 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900">
                      Daily Timer Ledgers &amp; 180-Day Curriculum Cursor
                    </h2>
                    <p className="text-xs text-slate-600">
                      Calm daily pacing with Soft-Wrap lullaby at <code>cap - 2m</code> (zero
                      streaks, zero leaderboards).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={loadingTimers}
                    onClick={() => void refreshTimers()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingTimers ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {childrenProfiles.map((child) => {
                    const ledger = timerLedgers[child.child_id] ?? buildPreviewLedger(child);
                    const capSec = Math.max(60, ledger.cap_minutes * 60);
                    const pct = Math.min(100, Math.round((ledger.consumed_sec / capSec) * 100));
                    const minsUsed = Math.floor(ledger.consumed_sec / 60);
                    const secsUsed = ledger.consumed_sec % 60;
                    const themeName = getCurriculumThemeForDay(child.curriculum_day_index);
                    const avatar = resolveAvatarSprite(child.avatar_id);

                    return (
                      <div
                        key={child.child_id}
                        className="rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={avatar.spritePath}
                              alt={avatar.label}
                              className="h-10 w-10 rounded-xl p-1"
                              style={{ backgroundColor: avatar.bgTint }}
                            />
                            <div>
                              <h3 className="text-sm font-extrabold text-slate-900">
                                {child.display_name}
                              </h3>
                              <p className="text-[11px] text-slate-600">
                                Age {child.age_years} · {child.enabled_modules.length}/8 modules
                              </p>
                            </div>
                          </div>

                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              ledger.lock_state === 'LOCKED'
                                ? 'bg-rose-100 text-rose-900'
                                : ledger.lock_state === 'SOFT_WRAP'
                                  ? 'bg-amber-100 text-amber-950'
                                  : 'bg-emerald-100 text-emerald-900'
                            }`}
                          >
                            {ledger.lock_state}
                          </span>
                        </div>

                        {/* Daily Minutes Consumed */}
                        <div className="mt-3.5">
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                            <span>
                              Today: {minsUsed}m {secsUsed}s / {ledger.cap_minutes}m
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-emerald-600 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        {/* 180-Day Curriculum Cursor */}
                        <div className="mt-3.5 rounded-xl bg-slate-50 p-3">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                            <span>Day {child.curriculum_day_index} of 180</span>
                            <span className="text-emerald-800">{themeName}</span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-amber-500"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round((child.curriculum_day_index / 180) * 100)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1">
                            {child.preferred_languages.map((l) => (
                              <span
                                key={l}
                                className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900"
                              >
                                {l}
                              </span>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleTogglePauseTimer(child)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50"
                          >
                            {ledger.paused ? (
                              <>
                                <Play className="h-3.5 w-3.5 text-emerald-600" />
                                <span>Resume Timer</span>
                              </>
                            ) : (
                              <>
                                <Pause className="h-3.5 w-3.5 text-amber-600" />
                                <span>Pause Timer</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </LiquidGlassSurface>

              {/* Family Quota & Zero-Tracker Guarantee */}
              <LiquidGlassSurface cornerRadius={26} className="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-extrabold text-slate-900">
                    Family Plan Tier &amp; Daily AI Quotas ({planTier})
                  </h3>
                  <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-900">
                    Zero Ad-ID · Zero Third-Party Trackers
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-white/90 p-3">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Live Voice (gemini-4-live)
                    </p>
                    <p className="mt-1 font-mono text-base font-extrabold text-slate-900">
                      {Math.round(tierLimits.liveVoiceSec / 60)} min/day
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white/90 p-3">
                    <p className="text-[11px] font-semibold text-slate-500">Book Uploads</p>
                    <p className="mt-1 font-mono text-base font-extrabold text-slate-900">
                      {tierLimits.bookUploads} / day
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white/90 p-3">
                    <p className="text-[11px] font-semibold text-slate-500">Max PDF Size</p>
                    <p className="mt-1 font-mono text-base font-extrabold text-slate-900">
                      {tierLimits.maxPdfPages} pages · 15 MB
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white/90 p-3">
                    <p className="text-[11px] font-semibold text-slate-500">Evergreen Catalog</p>
                    <p className="mt-1 font-mono text-base font-extrabold text-emerald-700">
                      540 Packs Free
                    </p>
                  </div>
                </div>
              </LiquidGlassSurface>
            </div>
          )}

          {/* TAB 5: DPDP PRIVACY & SECURITY */}
          {activeTab === 'privacy' && (
            <div className="space-y-5" data-testid="tab-panel-privacy">
              {/* ConsentReceiptV1 Switches */}
              <LiquidGlassSurface cornerRadius={28} className="p-5 sm:p-6">
                <h2 className="text-lg font-extrabold text-slate-900">
                  India DPDP Verifiable Parental Consent (ConsentReceiptV1)
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Granular parental consent switches stored immutably in Mumbai (
                  <code>asia-south1</code>). Grievance Officer:{' '}
                  <code>{activeConsent?.grievance_ref ?? 'grievance@mama.educator.local'}</code>
                </p>

                <div className="mt-4 space-y-3">
                  {(
                    [
                      [
                        'allow-real-name',
                        'Child Real Display Name (AES-256-GCM Encrypted)',
                        'Hydrates {{CHILD_NAME}} greetings in memory; never logged or shared.',
                        allowRealName,
                        setAllowRealName,
                      ],
                      [
                        'allow-book-uploads',
                        'EXIF-Stripped Family Book Uploads',
                        'Extracts TTL-scoped ConceptCards; raw image deleted within 24h.',
                        allowBookUploads,
                        setAllowBookUploads,
                      ],
                      [
                        'allow-live-voice',
                        'Live Bilingual Voice (gemini-4-live Constrained ZDR)',
                        'Single-use ephemeral token bounded by daily timer; Zero Data Retention.',
                        allowLiveVoice,
                        setAllowLiveVoice,
                      ],
                    ] as const
                  ).map(([id, title, desc, value, setter]) => (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white/90 p-3.5"
                    >
                      <div>
                        <p className="text-xs font-bold text-slate-900">{title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600">{desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={value}
                        data-testid={`consent-switch-${id}`}
                        onClick={() => setter(!value)}
                        className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition ${
                          value ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="h-6 w-6 rounded-full bg-white shadow-xs" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  {activeConsent ? (
                    <span className="font-mono text-[11px] text-slate-500">
                      Active Receipt: {activeConsent.consent_id}
                    </span>
                  ) : (
                    <span className="text-[11px] text-amber-800">
                      No cloud consent receipt saved yet.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={savingConsent}
                    onClick={() => void handleSaveConsentSwitches()}
                    data-testid="save-consent-btn"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{savingConsent ? 'Recording...' : 'Save Consent Receipt'}</span>
                  </button>
                </div>
              </LiquidGlassSurface>

              {/* Offline PIN & WebAuthn Passkey */}
              <LiquidGlassSurface cornerRadius={26} className="p-5 sm:p-6">
                <h3 className="text-base font-extrabold text-slate-900">
                  Offline Parent Gate (PBKDF2-SHA256 PIN &amp; WebAuthn Device Passkey)
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Separate from Google Authenticator (whose TOTP secret is never stored on disk).
                  Protects Parent Console access when your phone or tablet is offline.
                </p>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <form
                    onSubmit={(e) => void handleSaveOfflinePinInConsole(e)}
                    className="rounded-2xl border border-slate-200 bg-white/90 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        6-Digit Local Offline PIN
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          pinReady
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {pinReady ? 'Configured' : 'Not Set'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={newOfflinePin}
                        onChange={(e) =>
                          setNewOfflinePin(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="6-digit PIN"
                        className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-center font-mono text-sm font-bold"
                      />
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        value={confirmOfflinePin}
                        onChange={(e) =>
                          setConfirmOfflinePin(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="Confirm PIN"
                        className="min-h-[40px] rounded-xl border border-slate-300 px-3 text-center font-mono text-sm font-bold"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={privacyBusy}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pinReady ? 'Rotate Offline PIN' : 'Set Offline PIN'}</span>
                    </button>
                  </form>

                  <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white/90 p-4 space-y-3">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">
                          WebAuthn Device Biometric
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            passkeyReady
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {passkeyReady ? 'Enrolled' : 'Optional'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">
                        Uses platform fingerprint / Face ID with{' '}
                        <code>userVerification: &apos;required&apos;</code>.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={privacyBusy || !isWebAuthnSupported()}
                        onClick={() => void handleEnrollPasskeyInConsole()}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Fingerprint className="h-4 w-4" aria-hidden="true" />
                        <span>{passkeyReady ? 'Re-Enroll Passkey' : 'Enroll Passkey'}</span>
                      </button>

                      {passkeyReady && isWebAuthnSupported() && (
                        <button
                          type="button"
                          disabled={privacyBusy}
                          onClick={() => void handleTestPasskeyInConsole()}
                          className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                        >
                          Verify
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </LiquidGlassSurface>

              {/* Session Revocation & 1-Tap Cascading DPDP Deletion */}
              <LiquidGlassSurface cornerRadius={26} className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Session Control &amp; DPDP Right-to-Erasure
                    </h3>
                    <p className="text-xs text-slate-600">
                      Immediately revoke sessions across all devices or permanently erase child /
                      family records.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={privacyBusy}
                    onClick={() => void handleRevokeAllSessions()}
                    data-testid="revoke-all-sessions-btn"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Revoke All Sessions</span>
                  </button>
                </div>

                {/* 1-Tap Delete Child Profile */}
                {childrenProfiles.length > 0 && (
                  <div className="space-y-2">
                    <span className="block text-xs font-bold text-slate-800">
                      Delete Individual Child Profile
                    </span>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {childrenProfiles.map((child) => {
                        const confirming = confirmDeleteChildId === child.child_id;
                        return (
                          <div
                            key={child.child_id}
                            className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/90 px-3.5 py-2.5"
                          >
                            <span className="text-xs font-bold text-slate-900">
                              {child.display_name} (Age {child.age_years})
                            </span>
                            {confirming ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={privacyBusy}
                                  onClick={() => void handleDeleteSingleChild(child)}
                                  data-testid={`confirm-delete-child-${child.child_id}`}
                                  className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700"
                                >
                                  Confirm Erase
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteChildId(null)}
                                  className="rounded-xl px-2 py-1.5 text-[11px] font-semibold text-slate-600"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteChildId(child.child_id)}
                                data-testid={`delete-child-${child.child_id}`}
                                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 hover:bg-rose-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Delete Child</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 1-Tap Cascading Delete Entire Family Account */}
                <div className="rounded-2xl border border-rose-200 bg-rose-50/75 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="mt-0.5 h-5 w-5 shrink-0 text-rose-600"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-xs font-extrabold text-rose-950">
                          Cascading Delete Entire Family Account
                        </p>
                        <p className="mt-0.5 text-[11px] text-rose-900/85">
                          Permanently wipes all child profiles, timer ledgers, concept cards,
                          quarantine items, TOTP secrets, and consent records.
                        </p>
                      </div>
                    </div>

                    {confirmDeleteAccount ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={privacyBusy}
                          onClick={() => void handleCascadeDeleteFamilyAccount()}
                          data-testid="confirm-delete-account-btn"
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Permanently Wipe Family Account</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAccount(false)}
                          className="rounded-xl px-3 py-2 text-xs font-semibold text-rose-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAccount(true)}
                        data-testid="delete-family-account-btn"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete Entire Family Account</span>
                      </button>
                    )}
                  </div>
                </div>
              </LiquidGlassSurface>
            </div>
          )}
        </main>
      </div>

      {/* Bottom Floating Navigation Dock on Mobile Portrait */}
      <div className="fixed right-3 bottom-3 left-3 z-40 md:hidden landscape:hidden">
        <LiquidGlassSurface
          as="nav"
          ariaLabel="Parent Console Bottom Navigation"
          cornerRadius={28}
          className="p-1.5"
        >
          <div className="grid grid-cols-5 gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  data-testid={`bottom-tab-${item.key}`}
                  className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 text-[10px] font-bold transition ${
                    active ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-700'
                  }`}
                >
                  {item.icon}
                  <span className="max-w-full truncate">{item.shortLabel}</span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`absolute top-1 right-2 rounded-full px-1 text-[9px] font-extrabold ${
                        active ? 'bg-white text-emerald-800' : 'bg-amber-200 text-amber-950'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </LiquidGlassSurface>
      </div>
    </div>
  );
};
