import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import type { AlertState } from "@lifeline/core/alerts";
import {
  DEFAULT_THRESHOLDS,
  normalizeThresholds,
  type PolicyThresholds,
} from "./evaluate";

export interface KeeperPolicy {
  authority: string;
  thresholds: PolicyThresholds;
  state: AlertState;
  createdAt: number;
  updatedAt: number;
  lastEvaluatedAt?: number;
  lastSeverity?: string;
  lastError?: string;
}

interface LinkRequest {
  authority: string;
  expiresAt: number;
}

interface ChatBinding {
  chatId: string;
  linkedAt: number;
}

interface StoreData {
  version: 1;
  policies: Record<string, KeeperPolicy>;
  links: Record<string, LinkRequest>;
  bindings: Record<string, ChatBinding>;
}

export interface PublicPolicy {
  authority: string;
  thresholds: PolicyThresholds;
  severity: string;
  linked: boolean;
  active: boolean;
  createdAt: number;
  updatedAt: number;
  lastEvaluatedAt?: number;
  lastSeverity?: string;
  lastError?: string;
}

export function defaultStorePath(): string {
  const configured = process.env.DATABASE_PATH ?? "./data/lifeline.db";
  return `${configured}.json`;
}

function emptyData(): StoreData {
  return { version: 1, policies: {}, links: {}, bindings: {} };
}

/**
 * Policy and alert state persistence. The spec allows a JSON-file fallback when
 * better-sqlite3 is unavailable; the fallback writes atomically so a crash
 * cannot leave a half-written policy set. Chat ids never leave the keeper.
 */
export class KeeperStore {
  private data: StoreData;

  constructor(
    readonly path: string,
    data: StoreData = emptyData(),
  ) {
    this.data = data;
  }

  static open(path = defaultStorePath()): KeeperStore {
    if (!existsSync(path)) return new KeeperStore(path);
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<StoreData>;
    return new KeeperStore(path, {
      version: 1,
      policies: parsed.policies ?? {},
      links: parsed.links ?? {},
      bindings: parsed.bindings ?? {},
    });
  }

  save(): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(this.data, null, 2)}\n`);
    renameSync(temporary, this.path);
  }

  listPolicies(): KeeperPolicy[] {
    return Object.values(this.data.policies).sort(
      (left, right) => left.createdAt - right.createdAt,
    );
  }

  getPolicy(authority: string): KeeperPolicy | undefined {
    return this.data.policies[authority];
  }

  upsertPolicy(
    authority: string,
    options: {
      thresholds?: Partial<PolicyThresholds>;
      now?: number;
    } = {},
  ): KeeperPolicy {
    const now = options.now ?? Date.now();
    const existing = this.data.policies[authority];
    const policy: KeeperPolicy = existing
      ? {
          ...existing,
          thresholds: normalizeThresholds({
            ...existing.thresholds,
            ...options.thresholds,
          }),
          updatedAt: now,
        }
      : {
          authority,
          thresholds: normalizeThresholds(options.thresholds),
          state: { severity: "OK", reminders: 0 },
          createdAt: now,
          updatedAt: now,
        };
    this.data.policies[authority] = policy;
    this.save();
    return policy;
  }

  deletePolicy(authority: string): boolean {
    if (!this.data.policies[authority]) return false;
    delete this.data.policies[authority];
    delete this.data.bindings[authority];
    this.save();
    return true;
  }

  setPolicyState(
    authority: string,
    state: AlertState,
    details: {
      severity?: string;
      evaluatedAt?: number;
      error?: string;
    } = {},
  ): KeeperPolicy | undefined {
    const policy = this.data.policies[authority];
    if (!policy) return undefined;
    policy.state = state;
    if (details.severity) policy.lastSeverity = details.severity;
    if (details.evaluatedAt) policy.lastEvaluatedAt = details.evaluatedAt;
    if (details.error === undefined) delete policy.lastError;
    else policy.lastError = details.error;
    policy.updatedAt = Date.now();
    this.save();
    return policy;
  }

  issueLink(
    authority: string,
    options: { now?: number; ttlMs?: number } = {},
  ): { token: string; expiresAt: number } {
    const now = options.now ?? Date.now();
    const ttlMs = options.ttlMs ?? 10 * 60_000;
    // Invalidate older tokens for the same authority so only the newest works.
    for (const [token, request] of Object.entries(this.data.links)) {
      if (request.authority === authority || request.expiresAt <= now) {
        delete this.data.links[token];
      }
    }
    const token = crypto.randomUUID();
    const expiresAt = now + ttlMs;
    this.data.links[token] = { authority, expiresAt };
    this.save();
    return { token, expiresAt };
  }

  consumeLink(
    token: string,
    chatId: string,
    now = Date.now(),
  ): { ok: true; authority: string } | { ok: false; reason: string } {
    const request = this.data.links[token];
    if (!request) {
      const expired = Object.values(this.data.links).some(
        (candidate) => candidate.expiresAt <= now,
      );
      return {
        ok: false,
        reason: expired
          ? "This link token has expired. Create a new one."
          : "Unknown link token. Create a new one.",
      };
    }
    if (request.expiresAt <= now) {
      delete this.data.links[token];
      this.save();
      return {
        ok: false,
        reason: "This link token has expired. Create a new one.",
      };
    }
    this.data.bindings[request.authority] = { chatId, linkedAt: now };
    delete this.data.links[token];
    const policy = this.data.policies[request.authority];
    if (policy) policy.updatedAt = now;
    this.save();
    return { ok: true, authority: request.authority };
  }

  chatIdFor(authority: string): string | undefined {
    return this.data.bindings[authority]?.chatId;
  }

  unlinkTelegram(authority: string): boolean {
    if (!this.data.bindings[authority]) return false;
    delete this.data.bindings[authority];
    this.save();
    return true;
  }

  publicPolicy(authority: string): PublicPolicy | undefined {
    const policy = this.data.policies[authority];
    if (!policy) return undefined;
    return {
      authority: policy.authority,
      thresholds: policy.thresholds,
      severity: policy.state.severity,
      linked: Boolean(this.data.bindings[authority]),
      active: true,
      createdAt: policy.createdAt,
      updatedAt: policy.updatedAt,
      lastEvaluatedAt: policy.lastEvaluatedAt,
      lastSeverity: policy.lastSeverity,
      lastError: policy.lastError,
    };
  }
}

export { DEFAULT_THRESHOLDS };
