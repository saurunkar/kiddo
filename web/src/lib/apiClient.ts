/**
 * Cookie-authenticated API client for Mama Educator PWA.
 *
 * Security & DPDP invariants:
 * - Uses fetch(..., { credentials: 'same-origin' }) so session & TOTP-elevation
 *   live strictly inside HttpOnly SameSite=Strict cookies (__Host-mama_session).
 * - Tracks CSRF nonce in volatile JS memory ONLY (never persisted to Web Storage).
 * - Never writes child display_name or auth credentials to disk.
 */

import type {
  AgeYears,
  AuthStatus,
  BookIngestResponse,
  ChildProfile,
  ClientConfig,
  ConceptCard,
  ConsentReceipt,
  ConsentStatusResponse,
  DailyPack,
  LanguageTag,
  LiveVoiceTokenResponse,
  ModuleId,
  PackScene,
  QuarantineItem,
  QuarantineStatus,
  TimerLedger,
  TotpEnrollResponse,
  TotpRecoverResponse,
  TotpVerifyResponse,
} from '../types/contracts';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Volatile in-memory state ONLY — wiped on tab close or logout.
let volatileCsrfNonce: string | null = null;
let volatileFamilyId: string | null = null;

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly retryAfterSec?: number;
  public readonly detail?: unknown;

  constructor(
    message: string,
    status: number,
    options?: { code?: string; retryAfterSec?: number; detail?: unknown }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = options?.code;
    this.retryAfterSec = options?.retryAfterSec;
    this.detail = options?.detail;
  }
}

export interface ChildCreateInput {
  display_name: string;
  age_years: AgeYears;
  avatar_id?: string;
  preferred_languages?: LanguageTag[];
  cap_minutes?: number;
  enabled_modules?: ModuleId[];
  curriculum_day_index?: number;
}

export interface ChildUpdateInput {
  display_name?: string;
  age_years?: AgeYears;
  avatar_id?: string;
  preferred_languages?: LanguageTag[];
  cap_minutes?: number;
  enabled_modules?: ModuleId[];
  curriculum_day_index?: number;
}

export interface TimerHeartbeatInput {
  child_id: string;
  boot_id: string;
  monotonic_ms: number;
  paused?: boolean;
}

export interface SaveConsentInput {
  consent_version?: string;
  vpc_method?: string;
  allow_real_name: boolean;
  allow_book_uploads: boolean;
  allow_live_voice: boolean;
  grievance_ref?: string;
}

export interface MintLiveVoiceInput {
  family_id?: string;
  child_id: string;
  scene: PackScene;
  thinking_level?: string;
  tools?: Record<string, unknown>[];
  use_live_api?: boolean;
}

export interface IngestBookInput {
  declared_mime?: string;
  mime_type?: string;
  content_base64: string;
  title_label?: string;
  raw_text?: string;
  job_id?: string;
  ttl_days?: number;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  keepalive?: boolean;
}

function extractErrorInfo(
  payload: unknown,
  fallbackStatus: number,
  retryHeader: string | null
): { message: string; code?: string; retryAfterSec?: number; detail?: unknown } {
  let retryAfterSec = retryHeader ? Number.parseInt(retryHeader, 10) : undefined;
  if (Number.isNaN(retryAfterSec)) {
    retryAfterSec = undefined;
  }

  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    const detail = rec.detail;
    if (typeof detail === 'string') {
      return { message: detail, retryAfterSec, detail };
    }
    if (detail && typeof detail === 'object') {
      const d = detail as Record<string, unknown>;
      const code = typeof d.code === 'string' ? d.code : undefined;
      const msg =
        typeof d.message === 'string'
          ? d.message
          : code ?? `Request failed (${fallbackStatus})`;
      const detailRetry =
        typeof d.retry_after_sec === 'number' ? d.retry_after_sec : retryAfterSec;
      return { message: msg, code, retryAfterSec: detailRetry, detail };
    }
    if (typeof rec.message === 'string') {
      return { message: rec.message, retryAfterSec, detail: payload };
    }
  }
  return {
    message: `Request failed with HTTP ${fallbackStatus}`,
    retryAfterSec,
    detail: payload,
  };
}

async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers ?? {}),
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (MUTATING_METHODS.has(method) && volatileCsrfNonce) {
    headers['X-Mama-CSRF'] = volatileCsrfNonce;
  }

  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    keepalive: options.keepalive,
  });

  const contentType = response.headers.get('content-type') ?? '';
  let data: unknown = null;
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text();
    data = text ? { detail: text } : null;
  }

  if (!response.ok) {
    const info = extractErrorInfo(data, response.status, response.headers.get('Retry-After'));
    throw new ApiClientError(info.message, response.status, info);
  }

  if (data && typeof data === 'object') {
    const rec = data as Record<string, unknown>;
    if (typeof rec.csrf_token === 'string' && rec.csrf_token.length > 0) {
      volatileCsrfNonce = rec.csrf_token;
    }
    if (typeof rec.family_id === 'string' && rec.family_id.length > 0) {
      volatileFamilyId = rec.family_id;
    }
  }

  return data as T;
}

export const apiClient = {
  getCsrfNonce(): string | null {
    return volatileCsrfNonce;
  },

  setCsrfNonce(value: string | null): void {
    volatileCsrfNonce = value;
  },

  clearVolatileSession(): void {
    volatileCsrfNonce = null;
    volatileFamilyId = null;
  },

  async getClientConfig(): Promise<ClientConfig> {
    return requestJson<ClientConfig>('/v1/public/client-config');
  },

  async synthesizeTts(text: string, languageTag: LanguageTag): Promise<Blob> {
    const safeText = text.trim().slice(0, 220);
    const response = await fetch('/v1/public/tts', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg, audio/wav, audio/*',
      },
      body: JSON.stringify({
        text: safeText,
        language_tag: languageTag,
      }),
    });
    if (!response.ok) {
      throw new ApiClientError(`TTS failed with HTTP ${response.status}`, response.status);
    }
    return response.blob();
  },

  async getAuthStatus(): Promise<AuthStatus> {
    try {
      const status = await requestJson<AuthStatus>('/v1/parent/auth/me');
      if (!status.authenticated) {
        volatileCsrfNonce = null;
        volatileFamilyId = null;
      }
      return status;
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        volatileCsrfNonce = null;
        volatileFamilyId = null;
        return {
          authenticated: false,
          family_id: null,
          csrf_token: null,
          totp_enrolled: false,
          totp_elevated: false,
        };
      }
      throw err;
    }
  },

  async signInWithGoogle(
    credential: string | { id_token: string }
  ): Promise<AuthStatus> {
    const idTokenValue =
      typeof credential === 'string' ? credential : credential.id_token;
    return requestJson<AuthStatus>('/v1/parent/auth/google', {
      method: 'POST',
      body: { id_token: idTokenValue },
    });
  },

  async logout(): Promise<{ logged_out?: boolean }> {
    try {
      return await requestJson<{ logged_out?: boolean }>('/v1/parent/auth/logout', {
        method: 'POST',
      });
    } finally {
      volatileCsrfNonce = null;
      volatileFamilyId = null;
    }
  },

  async enrollTotp(): Promise<TotpEnrollResponse> {
    return requestJson<TotpEnrollResponse>('/v1/parent/totp/enroll', {
      method: 'POST',
    });
  },

  async verifyTotp(codeInput: string | { code: string }): Promise<TotpVerifyResponse> {
    const code = typeof codeInput === 'string' ? codeInput.trim() : codeInput.code.trim();
    return requestJson<TotpVerifyResponse>('/v1/parent/totp/verify', {
      method: 'POST',
      headers: {
        'X-Client-Time-UTC': new Date().toISOString(),
      },
      body: { code },
    });
  },

  async recoverTotp(
    backupInput: string | { backup_code: string }
  ): Promise<TotpRecoverResponse> {
    const backupCode =
      typeof backupInput === 'string'
        ? backupInput.trim()
        : backupInput.backup_code.trim();
    return requestJson<TotpRecoverResponse>('/v1/parent/totp/recover', {
      method: 'POST',
      body: { backup_code: backupCode },
    });
  },

  async getConsent(): Promise<ConsentStatusResponse> {
    return requestJson<ConsentStatusResponse>('/v1/parent/consent');
  },

  async saveConsent(payload: SaveConsentInput): Promise<ConsentReceipt> {
    return requestJson<ConsentReceipt>('/v1/parent/consent', {
      method: 'POST',
      body: {
        consent_version: payload.consent_version ?? '1.0',
        vpc_method: payload.vpc_method ?? 'totp_parent_gate',
        allow_real_name: payload.allow_real_name,
        allow_book_uploads: payload.allow_book_uploads,
        allow_live_voice: payload.allow_live_voice,
        grievance_ref: payload.grievance_ref ?? 'grievance@mama.educator.local',
      },
    });
  },

  async listChildren(): Promise<ChildProfile[]> {
    const res = await requestJson<{ family_id?: string; children?: ChildProfile[] } | ChildProfile[]>(
      '/v1/parent/children'
    );
    if (Array.isArray(res)) {
      return res;
    }
    return res.children ?? [];
  },

  async createChild(payload: ChildCreateInput): Promise<ChildProfile> {
    const cleanBody: ChildCreateInput = {
      display_name: payload.display_name.trim(),
      age_years: payload.age_years,
      ...(payload.avatar_id ? { avatar_id: payload.avatar_id } : {}),
      ...(payload.preferred_languages ? { preferred_languages: payload.preferred_languages } : {}),
      ...(payload.cap_minutes !== undefined ? { cap_minutes: payload.cap_minutes } : {}),
      ...(payload.enabled_modules ? { enabled_modules: payload.enabled_modules } : {}),
      ...(payload.curriculum_day_index !== undefined
        ? { curriculum_day_index: payload.curriculum_day_index }
        : {}),
    };
    return requestJson<ChildProfile>('/v1/parent/children', {
      method: 'POST',
      body: cleanBody,
    });
  },

  async updateChild(childId: string, payload: ChildUpdateInput): Promise<ChildProfile> {
    const cleanBody: ChildUpdateInput = {
      ...(payload.display_name !== undefined ? { display_name: payload.display_name.trim() } : {}),
      ...(payload.age_years !== undefined ? { age_years: payload.age_years } : {}),
      ...(payload.avatar_id !== undefined ? { avatar_id: payload.avatar_id } : {}),
      ...(payload.preferred_languages !== undefined
        ? { preferred_languages: payload.preferred_languages }
        : {}),
      ...(payload.cap_minutes !== undefined ? { cap_minutes: payload.cap_minutes } : {}),
      ...(payload.enabled_modules !== undefined ? { enabled_modules: payload.enabled_modules } : {}),
      ...(payload.curriculum_day_index !== undefined
        ? { curriculum_day_index: payload.curriculum_day_index }
        : {}),
    };
    return requestJson<ChildProfile>(`/v1/parent/children/${encodeURIComponent(childId)}`, {
      method: 'PATCH',
      body: cleanBody,
    });
  },

  async deleteChild(
    childId: string
  ): Promise<{ deleted: boolean; child_id: string; counts?: Record<string, number> }> {
    return requestJson(`/v1/parent/children/${encodeURIComponent(childId)}`, {
      method: 'DELETE',
    });
  },

  async deleteAccount(): Promise<{
    deleted: boolean;
    family_id: string;
    counts?: Record<string, number>;
  }> {
    try {
      return await requestJson('/v1/parent/account', {
        method: 'DELETE',
      });
    } finally {
      volatileCsrfNonce = null;
      volatileFamilyId = null;
    }
  },

  async revokeAllSessions(): Promise<{
    revoked: boolean;
    tokens_valid_after: string;
    revoked_count: number;
  }> {
    return requestJson('/v1/parent/sessions/revoke-all', {
      method: 'POST',
    });
  },

  async getTimer(childId: string): Promise<TimerLedger> {
    return requestJson<TimerLedger>(`/v1/timer/${encodeURIComponent(childId)}`);
  },

  async sendTimerHeartbeat(
    payload: TimerHeartbeatInput,
    keepalive = false
  ): Promise<TimerLedger> {
    return requestJson<TimerLedger>('/v1/timer/heartbeat', {
      method: 'POST',
      keepalive,
      body: {
        child_id: payload.child_id,
        boot_id: payload.boot_id,
        monotonic_ms: Math.max(0, Math.round(payload.monotonic_ms)),
        ...(payload.paused !== undefined ? { paused: payload.paused } : {}),
      },
    });
  },

  async pauseTimer(
    childIdOrPayload: string | { child_id: string; paused: boolean },
    pausedArg?: boolean
  ): Promise<TimerLedger> {
    const body =
      typeof childIdOrPayload === 'string'
        ? { child_id: childIdOrPayload, paused: Boolean(pausedArg) }
        : { child_id: childIdOrPayload.child_id, paused: childIdOrPayload.paused };
    return requestJson<TimerLedger>('/v1/timer/pause', {
      method: 'POST',
      body,
    });
  },

  async overrideTimer(
    childIdOrPayload: string | { child_id: string; cap_minutes: number },
    capMinutesArg?: number
  ): Promise<TimerLedger> {
    const body =
      typeof childIdOrPayload === 'string'
        ? { child_id: childIdOrPayload, cap_minutes: capMinutesArg ?? 15 }
        : {
            child_id: childIdOrPayload.child_id,
            cap_minutes: childIdOrPayload.cap_minutes,
          };
    return requestJson<TimerLedger>('/v1/timer/override', {
      method: 'POST',
      body,
    });
  },

  async getHydratedTodayPack(childId: string): Promise<DailyPack> {
    return requestJson<DailyPack>(`/v1/evergreen/child/${encodeURIComponent(childId)}/today`);
  },

  async mintLiveVoiceToken(payload: MintLiveVoiceInput): Promise<LiveVoiceTokenResponse> {
    const resolvedFamilyId = payload.family_id || volatileFamilyId || 'family-session';
    const raw = await requestJson<LiveVoiceTokenResponse>('/v1/voice/live-token', {
      method: 'POST',
      body: {
        family_id: resolvedFamilyId,
        child_id: payload.child_id,
        scene: payload.scene,
        thinking_level: payload.thinking_level ?? 'MINIMAL',
        ...(payload.tools ? { tools: payload.tools } : {}),
        use_live_api: payload.use_live_api ?? true,
      },
    });
    const resolvedHandle = raw.auth_token ?? raw.ephemeral_token;
    if (resolvedHandle) {
      return {
        ...raw,
        auth_token: resolvedHandle,
        ephemeral_token: resolvedHandle,
      };
    }
    return raw;
  },

  async revokeLiveVoiceToken(
    sessionOrPayload: string | { session_id: string; child_id: string },
    childIdArg?: string
  ): Promise<{ revoked: boolean; session_id: string; child_id: string }> {
    const sessionId =
      typeof sessionOrPayload === 'string' ? sessionOrPayload : sessionOrPayload.session_id;
    const childId =
      typeof sessionOrPayload === 'string' ? childIdArg ?? '' : sessionOrPayload.child_id;
    const query = childId ? `?child_id=${encodeURIComponent(childId)}` : '';
    return requestJson(
      `/v1/voice/live-token/${encodeURIComponent(sessionId)}${query}`,
      {
        method: 'DELETE',
        headers: childId ? { 'X-Child-Id': childId } : undefined,
      }
    );
  },

  async ingestBook(payload: IngestBookInput): Promise<BookIngestResponse> {
    const declaredMime = payload.declared_mime ?? payload.mime_type ?? 'application/pdf';
    return requestJson<BookIngestResponse>('/v1/books/ingest', {
      method: 'POST',
      body: {
        declared_mime: declaredMime,
        content_base64: payload.content_base64,
        title_label: payload.title_label ?? 'Family Book',
        ...(payload.raw_text !== undefined ? { raw_text: payload.raw_text } : {}),
        ...(payload.job_id !== undefined ? { job_id: payload.job_id } : {}),
        ttl_days: payload.ttl_days ?? 30,
      },
    });
  },

  async listConceptCards(): Promise<ConceptCard[]> {
    const res = await requestJson<{ family_id?: string; cards?: ConceptCard[] } | ConceptCard[]>(
      '/v1/books/concept-cards'
    );
    if (Array.isArray(res)) {
      return res;
    }
    return res.cards ?? [];
  },

  async deleteConceptCard(
    cardId: string
  ): Promise<{ card_id: string; deleted: boolean }> {
    return requestJson(`/v1/books/concept-cards/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
    });
  },

  async listQuarantine(statusFilter?: QuarantineStatus): Promise<QuarantineItem[]> {
    const query = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await requestJson<
      { family_id?: string; items?: QuarantineItem[] } | QuarantineItem[]
    >(`/v1/parent/quarantine${query}`);
    if (Array.isArray(res)) {
      return res;
    }
    return res.items ?? [];
  },

  async reviewQuarantine(
    artifactId: string,
    decision: boolean | { approve: boolean }
  ): Promise<QuarantineItem> {
    const approve = typeof decision === 'boolean' ? decision : decision.approve;
    return requestJson<QuarantineItem>(
      `/v1/parent/quarantine/${encodeURIComponent(artifactId)}/review`,
      {
        method: 'POST',
        body: { approve },
      }
    );
  },
};
