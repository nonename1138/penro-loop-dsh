/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
/**
 * Adapted from the Apache-2.0 DSH dashboard and controls by Nicholas023.
 * The optimized engine owns the archive. RPC callers supply session-local
 * IDs only. Browsing is read-only and never alters model feedback.
 *
 * The bridge validates requests and replies before exposing session data
 * through the Host Typert API. The `sessionId` parameter is part of
 * every exported invocation descriptor, so DSH's Gateway resolves the session
 * resource and applies `remoteAccess` before dispatch for non-owner Peers.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, readSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { visibleContent } from '../src/content.ts';
import { resolvePriceRates } from '../src/policy-types.ts';
import { DEFAULT_ACTIVE_WORK_HYSTERESIS } from '../src/presets.ts';
import type { HostOptions, Node, PenroLoop } from '../src/spi.ts';

export type DashboardPreset = 'latest' | 'paper-v1' | 'experimental';

export interface DashboardCompactionRecord {
  id: string;
  kind: 'append' | 'fold' | 'delete' | 'native' | 'summary';
  at?: number | string;
  tokensRemoved?: number;
  tokensAdded?: number;
  summaryId?: string;
  label?: string;
}

export interface DashboardOffloadRecord {
  id: string;
  at?: number | string;
  tool?: string;
  tokens?: number;
  savedTokens?: number;
  preview?: string;
}

export interface DashboardRecoveryRecord {
  id: string;
  kind: 'group' | 'offload';
  at?: number | string;
  label?: string;
  tokens?: number;
}

export interface DashboardData {
  /** Optional; when present it must equal the requested current Session. */
  sessionId?: string;
  /** `/penro panel on|off`; the native Session panel section is shown by default. */
  panelVisible?: boolean;
  frozen: boolean;
  pending?: boolean;
  problem?: string;
  preset: DashboardPreset;
  usableWindow: number;
  model?: string;
  busy?: boolean;
  input?: number;
  peakInput?: number;
  logicalInput?: number;
  savedTokens?: number;
  compactionSavedTokens?: number;
  offloadSavedTokens?: number;
  cacheHitRate?: number;
  cacheObservedRequests?: number;
  cacheObservedInput?: number;
  requests?: number;
  presetChoices?: Array<{ value: DashboardPreset; label?: string; description?: string }>;
  counters?: {
    compactions?: number;
    localCompactions?: number;
    nativeCompactions?: number;
    append?: number;
    fold?: number;
    delete?: number;
    archiveMisses?: number;
    offloads?: number;
    offloadRereads?: number;
  };
  policy?: {
    tau?: number;
    offloadQ?: number;
    activeRent?: number;
    ewmaCompactOut?: number;
    ewmaSummaryRatio?: number;
    lambda?: number;
    carrySteps?: number;
    hysteresis?: number;
    fidelityContract?: boolean;
  };
  /** All USD figures are estimates unless `reported` is explicitly true. */
  cost?: {
    actualUsd?: number;
    baselineUsd?: number;
    savedUsd?: number;
    reported?: boolean;
    pricingSource?: 'custom' | 'model' | 'reference';
    currency?: string;
    note?: string;
    usage?: { uncachedInput?: number; cachedInput?: number; cacheWrite?: number; output?: number };
  };
  records?: {
    compactions?: DashboardCompactionRecord[];
    offloads?: DashboardOffloadRecord[];
    recoveries?: DashboardRecoveryRecord[];
  };
  capabilities?: { recoverGroup?: boolean };
}

export interface DashboardSnapshot extends Omit<DashboardData, 'panelVisible' | 'preset' | 'usableWindow'> {
  sessionId: string;
  panelVisible: boolean;
  preset: DashboardPreset;
  usableWindow: number;
  revision: number;
  updatedAt: number;
}

export type DashboardControl =
  | { action: 'set-preset'; preset: DashboardPreset }
  | { action: 'set-frozen'; frozen: boolean }
  | { action: 'set-panel'; panel: boolean }
  | { action: 'recover-group'; id: string };

export interface DashboardControlData {
  text?: string;
  preset?: DashboardPreset;
  panel?: boolean;
  frozen?: boolean;
  count?: number;
}

export type DashboardControlResult =
  | { ok: true; data?: DashboardControlData }
  | { ok: false; code?: string; message: string };

export interface DashboardVersionItem {
  commit: string;
  index?: number;
  active?: boolean;
  label?: string;
  createdAt?: number | string;
  messageCount?: number;
  summaryCount?: number;
}

export interface DashboardGroupItem {
  id: string;
  text?: string;
  tokens?: number;
  sourceIds?: string[];
  commit?: string;
  active?: boolean;
}

export interface DashboardOffloadItem {
  id: string;
  createdAt?: number | string;
  tool?: string;
  sizeBytes?: number;
  tokens?: number;
  savedTokens?: number;
  preview?: string;
}

export interface DashboardVersionEntry {
  id: string;
  kind?: string;
  role?: string;
  text?: string;
}

export interface DashboardGroupSource {
  id: string;
  role?: string;
  preview?: string;
  text?: string;
}

export interface DashboardGroupDetail {
  id: string;
  text: string;
  offset: number;
  nextOffset?: number;
  sourceOffset: number;
  nextSourceOffset?: number;
  sources: DashboardGroupSource[];
}

export interface DashboardOffloadDetail {
  id: string;
  /** Page text beginning at the requested offset (at most 12000 characters). */
  content: string;
  offset: number;
  /** Character offset for the next page; omit when the text is exhausted. */
  nextOffset?: number;
}

type ListPage = { cursor?: string; limit?: number; query?: string };
export type DashboardBrowseRequest =
  | ({ kind: 'versions' } & ListPage)
  | ({ kind: 'version'; commit: string } & ListPage)
  | ({ kind: 'groups' } & ListPage)
  | { kind: 'group'; id: string; offset?: number; sourceOffset?: number; commit?: string }
  | ({ kind: 'offloads' } & ListPage)
  | { kind: 'offload'; id: string; offset?: number };

export type DashboardBrowseResult =
  | { ok: true; kind: 'versions'; items: DashboardVersionItem[]; nextCursor?: string }
  | { ok: true; kind: 'version'; commit: string; items: DashboardVersionEntry[]; nextCursor?: string }
  | { ok: true; kind: 'groups'; items: DashboardGroupItem[]; nextCursor?: string }
  | { ok: true; kind: 'group'; group: DashboardGroupDetail }
  | { ok: true; kind: 'offloads'; items: DashboardOffloadItem[]; nextCursor?: string }
  | { ok: true; kind: 'offload'; offload: DashboardOffloadDetail }
  | { ok: false; code?: string; message: string };

export type DashboardBrowseResponse =
  | { ok: true; items: unknown[]; nextCursor?: string }
  | { ok: true; group: unknown }
  | { ok: true; offload: unknown }
  | { ok: false; code?: string; message: string };

/** Implemented by the live DSH adapter. It owns the Session/core lookup and archive access. */
export interface DashboardAdapter {
  /** Return data only for this current live Session; throw or return undefined when it is not active. */
  read(sessionId: string): DashboardData | Promise<DashboardData> | undefined | Promise<DashboardData | undefined>;
  /** Apply one user control to exactly this Session's live Penro state. */
  control(sessionId: string, action: DashboardControl): DashboardControlResult | Promise<DashboardControlResult>;
  /** Read one page of this Session's private archive; offsets are character offsets. */
  browse?(sessionId: string, request: DashboardBrowseRequest): DashboardBrowseResponse | Promise<DashboardBrowseResponse>;
  /** Optional change notifier. Without it the bridge polls at 1.5 seconds. */
  subscribe?(sessionId: string, onChange: () => void): void | (() => void);
}

export const DASHBOARD_PACKAGE = 'penro-loop';
export const DASHBOARD_SERVICE = 'penroDashboard';
export const DASHBOARD_NS = DASHBOARD_SERVICE;
export const DASHBOARD_TEXT_LIMIT = 12_000;
const MAX_LIST = 50;
const MAX_RECORDS = 100;
const FOLLOW_POLL_MS = 1_500;

type Host = Record<string, any>;
type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isPreset = (value: unknown): value is DashboardPreset =>
  value === 'latest' || value === 'paper-v1' || value === 'experimental';
const isSafeId = (value: unknown, pattern: RegExp): value is string => typeof value === 'string' && pattern.test(value);
const GROUP_ID = /^[rx]\d{6,16}$/;
const OFFLOAD_ID = /^t\d{2,16}\.(?:txt|jsonl?)$/;
const COMMIT_ID = /^v\d{6,16}$/;
const CURSOR = /^(?:0|[1-9]\d{0,14})$/;

/** DSH Session identities are opaque; permit their normal id characters but not path segments or controls. */
export function isDashboardSessionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 &&
    value !== '.' && value !== '..' && !/[\\/\u0000-\u001f\u007f]/.test(value);
}

function assertSessionId(value: unknown): string {
  if (!isDashboardSessionId(value)) throw new TypeError('Invalid Session identity');
  return value;
}

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const nonnegative = (value: unknown): number | undefined => {
  const number = finiteNumber(value);
  return number !== undefined && number >= 0 ? number : undefined;
};
const stringOrUndefined = (value: unknown, max = 240): string | undefined =>
  typeof value === 'string' ? value.slice(0, max) : undefined;
const timeOrUndefined = (value: unknown): number | string | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return typeof value === 'string' ? value.slice(0, 64) : undefined;
};
const booleanOrUndefined = (value: unknown): boolean | undefined => typeof value === 'boolean' ? value : undefined;
const textOrUndefined = (value: unknown, max = DASHBOARD_TEXT_LIMIT): string | undefined =>
  typeof value === 'string' ? value.slice(0, max) : undefined;
const safeToken = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[A-Za-z0-9_.-]{1,120}$/.test(value) ? value : undefined;

function parseSessionId(value: unknown): string {
  return assertSessionId(value);
}

function sanitizeCursor(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isSafeId(value, CURSOR)) throw new TypeError('Invalid cursor');
  return value;
}

function sanitizeOffset(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError('Invalid character offset');
  }
  return value;
}

function sanitizeLimit(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new TypeError('Invalid list limit');
  return Math.min(MAX_LIST, value);
}

/** Validate and detach one control action before it reaches the adapter. */
export function parseDashboardControl(value: unknown): DashboardControl {
  if (!isObject(value) || typeof value.action !== 'string') throw new TypeError('Invalid dashboard control');
  const keys = Object.keys(value);
  if (value.action === 'set-preset') {
    if (keys.some(key => key !== 'action' && key !== 'preset') || !isPreset(value.preset)) {
      throw new TypeError('Expected set-preset with latest, paper-v1, or experimental');
    }
    return { action: 'set-preset', preset: value.preset };
  }
  if (value.action === 'recover-group') {
    if (keys.some(key => key !== 'action' && key !== 'id') || !isSafeId(value.id, GROUP_ID)) {
      throw new TypeError('Expected recover-group with a current group ID');
    }
    return { action: 'recover-group', id: value.id };
  }
  if (value.action === 'set-frozen' && typeof value.frozen === 'boolean' && keys.every(k => k === 'action' || k === 'frozen'))
    return { action: 'set-frozen', frozen: value.frozen };
  if (value.action === 'set-panel' && typeof value.panel === 'boolean' && keys.every(k => k === 'action' || k === 'panel'))
    return { action: 'set-panel', panel: value.panel };
  throw new TypeError('Unsupported dashboard control');
}

/** Validate and detach one archive browse request before it reaches the adapter. */
export function parseDashboardBrowse(value: unknown): DashboardBrowseRequest {
  if (!isObject(value) || typeof value.kind !== 'string') throw new TypeError('Invalid archive request');
  const kind = value.kind;
  const fields = new Set(Object.keys(value));
  const only = (...allowed: string[]) => {
    if ([...fields].some(key => key !== 'kind' && !allowed.includes(key))) throw new TypeError('Unexpected archive request field');
  };
  if (kind === 'versions' || kind === 'groups' || kind === 'offloads' || kind === 'version') {
    only('cursor', 'limit', 'query', ...(kind === 'version' ? ['commit'] : []));
    const cursor = sanitizeCursor(value.cursor);
    const limit = sanitizeLimit(value.limit);
    if (value.query !== undefined && (typeof value.query !== 'string' || value.query.length > 256))
      throw new TypeError('Invalid archive query');
    const page: ListPage = {};
    if (cursor !== undefined) page.cursor = cursor;
    if (limit !== undefined) page.limit = limit;
    if (value.query !== undefined) page.query = value.query;
    if (kind !== 'version') return { kind, ...page };
    if (!isSafeId(value.commit, COMMIT_ID)) throw new TypeError('Invalid archive version');
    return { kind, commit: value.commit, ...page };
  }
  if (kind === 'group') {
    only('id', 'offset', 'sourceOffset', 'commit');
    if (!isSafeId(value.id, GROUP_ID)) throw new TypeError('Invalid summary ID');
    const offset = sanitizeOffset(value.offset);
    const sourceOffset = sanitizeOffset(value.sourceOffset);
    if (value.commit !== undefined && !isSafeId(value.commit, COMMIT_ID)) throw new TypeError('Invalid archive version');
    return { kind, id: value.id, ...(offset === undefined ? {} : { offset }),
      ...(sourceOffset === undefined ? {} : { sourceOffset }), ...(value.commit ? { commit: value.commit } : {}) };
  }
  if (kind === 'offload') {
    only('id', 'offset');
    if (!isSafeId(value.id, OFFLOAD_ID)) throw new TypeError('Invalid offload filename');
    const offset = sanitizeOffset(value.offset);
    return { kind: 'offload', id: value.id, ...(offset === undefined ? {} : { offset }) };
  }
  throw new TypeError('Unsupported archive request');
}

function normalizeRecords(data: unknown): DashboardData['records'] {
  if (!isObject(data)) return undefined;
  const out: NonNullable<DashboardData['records']> = {};
  if (Array.isArray(data.compactions)) {
    out.compactions = data.compactions.slice(0, MAX_RECORDS).flatMap(raw => {
      if (!isObject(raw)) return [];
      const id = safeToken(raw.id); if (!id) return [];
      const kinds = ['append', 'fold', 'delete', 'native', 'summary'];
      const kind = typeof raw.kind === 'string' && kinds.includes(raw.kind) ? raw.kind as DashboardCompactionRecord['kind'] : 'summary';
      const record: DashboardCompactionRecord = { id, kind };
      const at = timeOrUndefined(raw.at); if (at !== undefined) record.at = at;
      const removed = nonnegative(raw.tokensRemoved); if (removed !== undefined) record.tokensRemoved = removed;
      const added = nonnegative(raw.tokensAdded); if (added !== undefined) record.tokensAdded = added;
      const summaryId = typeof raw.summaryId === 'string' && GROUP_ID.test(raw.summaryId) ? raw.summaryId : undefined;
      if (summaryId !== undefined) record.summaryId = summaryId;
      const label = stringOrUndefined(raw.label, 160); if (label !== undefined) record.label = label;
      return [record];
    });
  }
  if (Array.isArray(data.offloads)) {
    out.offloads = data.offloads.slice(0, MAX_RECORDS).flatMap(raw => {
      if (!isObject(raw)) return [];
      const id = typeof raw.id === 'string' && OFFLOAD_ID.test(raw.id) ? raw.id : undefined; if (!id) return [];
      const record: DashboardOffloadRecord = { id };
      const at = timeOrUndefined(raw.at); if (at !== undefined) record.at = at;
      const tool = stringOrUndefined(raw.tool, 80); if (tool !== undefined) record.tool = tool;
      const tokens = nonnegative(raw.tokens); if (tokens !== undefined) record.tokens = tokens;
      const saved = nonnegative(raw.savedTokens); if (saved !== undefined) record.savedTokens = saved;
      const preview = textOrUndefined(raw.preview, 400); if (preview !== undefined) record.preview = preview;
      return [record];
    });
  }
  if (Array.isArray(data.recoveries)) {
    out.recoveries = data.recoveries.slice(0, MAX_RECORDS).flatMap(raw => {
      if (!isObject(raw)) return [];
      const id = typeof raw.id === 'string' && (GROUP_ID.test(raw.id) || OFFLOAD_ID.test(raw.id)) ? raw.id : undefined;
      if (!id || (raw.kind !== 'group' && raw.kind !== 'offload')) return [];
      const record: DashboardRecoveryRecord = { id, kind: raw.kind };
      const at = timeOrUndefined(raw.at); if (at !== undefined) record.at = at;
      const label = stringOrUndefined(raw.label, 160); if (label !== undefined) record.label = label;
      const tokens = nonnegative(raw.tokens); if (tokens !== undefined) record.tokens = tokens;
      return [record];
    });
  }
  return out;
}

function normalizeCost(value: unknown): DashboardData['cost'] | undefined {
  if (!isObject(value)) return undefined;
  const out: NonNullable<DashboardData['cost']> = {};
  const actual = nonnegative(value.actualUsd); if (actual !== undefined) out.actualUsd = actual;
  const baseline = nonnegative(value.baselineUsd); if (baseline !== undefined) out.baselineUsd = baseline;
  const saved = nonnegative(value.savedUsd); if (saved !== undefined) out.savedUsd = saved;
  const reported = booleanOrUndefined(value.reported); if (reported !== undefined) out.reported = reported;
  if (value.pricingSource === 'custom' || value.pricingSource === 'model' || value.pricingSource === 'reference')
    out.pricingSource = value.pricingSource;
  const currency = stringOrUndefined(value.currency, 12); if (currency !== undefined) out.currency = currency;
  const note = stringOrUndefined(value.note, 240); if (note !== undefined) out.note = note;
  if (isObject(value.usage)) {
    const usage: NonNullable<NonNullable<DashboardData['cost']>['usage']> = {};
    for (const key of ['uncachedInput', 'cachedInput', 'cacheWrite', 'output'] as const) {
      const number = nonnegative(value.usage[key]);
      if (number !== undefined) usage[key] = number;
    }
    out.usage = usage;
  }
  return out;
}

function normalizePolicy(value: unknown): DashboardData['policy'] | undefined {
  if (!isObject(value)) return undefined;
  const out: NonNullable<DashboardData['policy']> = {};
  for (const key of ['tau', 'offloadQ', 'activeRent', 'ewmaCompactOut', 'ewmaSummaryRatio', 'lambda', 'carrySteps', 'hysteresis'] as const) {
    const number = nonnegative(value[key]);
    if (number !== undefined) out[key] = number;
  }
  const fidelity = booleanOrUndefined(value.fidelityContract);
  if (fidelity !== undefined) out.fidelityContract = fidelity;
  return out;
}

function normalizeData(data: unknown, sessionId: string): Omit<DashboardSnapshot, 'revision' | 'updatedAt'> {
  if (!isObject(data)) throw new Error('Dashboard data is unavailable for this Session');
  if (data.sessionId !== undefined && data.sessionId !== sessionId) throw new Error('Dashboard data belongs to another Session');
  if (!isPreset(data.preset)) throw new Error('Dashboard data has an invalid preset');
  const usableWindow = nonnegative(data.usableWindow) ?? 0;
  const out: Omit<DashboardSnapshot, 'revision' | 'updatedAt'> = {
    sessionId,
    panelVisible: data.panelVisible !== false,
    frozen: data.frozen === true,
    preset: data.preset,
    usableWindow,
  };
  const model = stringOrUndefined(data.model, 160); if (model !== undefined) out.model = model;
  const busy = booleanOrUndefined(data.busy); if (busy !== undefined) out.busy = busy;
  const pending = booleanOrUndefined(data.pending); if (pending !== undefined) out.pending = pending;
  const problem = stringOrUndefined(data.problem); if (problem !== undefined) out.problem = problem;
  for (const key of ['input', 'peakInput', 'logicalInput', 'savedTokens', 'compactionSavedTokens', 'offloadSavedTokens', 'requests', 'cacheObservedRequests', 'cacheObservedInput'] as const) {
    const number = nonnegative(data[key]);
    if (number !== undefined) out[key] = number;
  }
  const hit = finiteNumber(data.cacheHitRate);
  if (hit !== undefined && hit >= 0) out.cacheHitRate = Math.max(0, Math.min(1, hit > 1 && hit <= 100 ? hit / 100 : hit));
  if (Array.isArray(data.presetChoices)) {
    const choices = data.presetChoices.slice(0, 3).flatMap(choice => {
      if (!isObject(choice) || !isPreset(choice.value)) return [];
      const item: NonNullable<DashboardData['presetChoices']>[number] = { value: choice.value };
      const label = stringOrUndefined(choice.label, 60); if (label !== undefined) item.label = label;
      const description = stringOrUndefined(choice.description, 160); if (description !== undefined) item.description = description;
      return [item];
    });
    if (choices.length) out.presetChoices = choices;
  }
  const counters = isObject(data.counters) ? data.counters : {};
  const count = (key: string) => nonnegative(counters[key]) ?? 0;
  const local = count('localCompactions');
  const native = count('nativeCompactions');
  out.counters = {
    localCompactions: local,
    nativeCompactions: native,
    compactions: nonnegative(counters.compactions) ?? local + native,
    append: count('append'), fold: count('fold'), delete: count('delete'),
    archiveMisses: count('archiveMisses'), offloads: count('offloads'), offloadRereads: count('offloadRereads'),
  };
  const policy = normalizePolicy(data.policy); if (policy) out.policy = policy;
  const cost = normalizeCost(data.cost); if (cost) out.cost = cost;
  const records = normalizeRecords(data.records); if (records) out.records = records;
  if (isObject(data.capabilities)) {
    const capabilities: NonNullable<DashboardData['capabilities']> = {};
    const recover = booleanOrUndefined(data.capabilities.recoverGroup);
    if (recover !== undefined) capabilities.recoverGroup = recover;
    out.capabilities = capabilities;
  }
  return out;
}

function normalizeControlResult(value: unknown): DashboardControlResult {
  if (!isObject(value)) return { ok: false, code: 'dashboard/invalid-response', message: 'Dashboard control returned an invalid response' };
  if (value.ok !== true) {
    return { ok: false, ...(typeof value.code === 'string' ? { code: value.code.slice(0, 80) } : {}),
      message: typeof value.message === 'string' ? value.message.slice(0, 240) : 'Dashboard control failed' };
  }
  if (value.data === undefined || !isObject(value.data)) return { ok: true };
  const data: DashboardControlData = {};
  if (typeof value.data.text === 'string') data.text = value.data.text.slice(0, 24_000);
  if (isPreset(value.data.preset)) data.preset = value.data.preset;
  if (typeof value.data.frozen === 'boolean') data.frozen = value.data.frozen;
  if (typeof value.data.panel === 'boolean') data.panel = value.data.panel;
  const count = nonnegative(value.data.count); if (count !== undefined) data.count = count;
  return Object.keys(data).length ? { ok: true, data } : { ok: true };
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240) || 'Dashboard request failed';
}

function normalizeListItems(kind: 'versions' | 'groups' | 'offloads', raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const items: unknown[] = [];
  for (const item of raw.slice(0, MAX_LIST)) {
    if (!isObject(item)) continue;
    if (kind === 'versions') {
      if (!isSafeId(item.commit, COMMIT_ID)) continue;
      const out: DashboardVersionItem = { commit: item.commit };
      const index = nonnegative(item.index); if (index !== undefined) out.index = index;
      const active = booleanOrUndefined(item.active); if (active !== undefined) out.active = active;
      const label = stringOrUndefined(item.label, 160); if (label !== undefined) out.label = label;
      const createdAt = timeOrUndefined(item.createdAt); if (createdAt !== undefined) out.createdAt = createdAt;
      const messages = nonnegative(item.messageCount); if (messages !== undefined) out.messageCount = messages;
      const summaries = nonnegative(item.summaryCount); if (summaries !== undefined) out.summaryCount = summaries;
      items.push(out);
      continue;
    }
    if (kind === 'groups') {
      if (!isSafeId(item.id, GROUP_ID)) continue;
      const out: DashboardGroupItem = { id: item.id };
      const text = textOrUndefined(item.text, 400); if (text !== undefined) out.text = text;
      const tokens = nonnegative(item.tokens); if (tokens !== undefined) out.tokens = tokens;
      if (Array.isArray(item.sourceIds)) out.sourceIds = item.sourceIds.slice(0, 200).flatMap(id => typeof id === 'string' && /^r\d{6,}$/.test(id) ? [id] : []);
      const commit = typeof item.commit === 'string' && COMMIT_ID.test(item.commit) ? item.commit : undefined;
      if (commit !== undefined) out.commit = commit;
      const active = booleanOrUndefined(item.active); if (active !== undefined) out.active = active;
      items.push(out);
      continue;
    }
    if (typeof item.id !== 'string' || !OFFLOAD_ID.test(item.id)) continue;
    const out: DashboardOffloadItem = { id: item.id };
    const createdAt = timeOrUndefined(item.createdAt); if (createdAt !== undefined) out.createdAt = createdAt;
    const tool = stringOrUndefined(item.tool, 80); if (tool !== undefined) out.tool = tool;
    const size = nonnegative(item.sizeBytes); if (size !== undefined) out.sizeBytes = size;
    const tokens = nonnegative(item.tokens); if (tokens !== undefined) out.tokens = tokens;
    const saved = nonnegative(item.savedTokens); if (saved !== undefined) out.savedTokens = saved;
    const preview = textOrUndefined(item.preview, 400); if (preview !== undefined) out.preview = preview;
    items.push(out);
  }
  return items;
}

function normalizeGroupDetail(raw: unknown, request: Extract<DashboardBrowseRequest, { kind: 'group' }>): DashboardGroupDetail | undefined {
  const { id, offset = 0, sourceOffset = 0 } = request;
  if (!isObject(raw)) return undefined;
  if (raw.id !== undefined && raw.id !== id) return undefined;
  if (raw.offset !== undefined && raw.offset !== offset) return undefined;
  if (raw.sourceOffset !== undefined && raw.sourceOffset !== sourceOffset) return undefined;
  const full = typeof raw.text === 'string' ? raw.text : '';
  const text = clipText(full, DASHBOARD_TEXT_LIMIT);
  const sources: DashboardGroupSource[] = [];
  if (Array.isArray(raw.sources)) {
    for (const source of raw.sources.slice(0, MAX_LIST)) {
      if (!isObject(source) || typeof source.id !== 'string' || !/^r\d{6,}$/.test(source.id)) continue;
      const out: DashboardGroupSource = { id: source.id };
      const role = stringOrUndefined(source.role, 40); if (role !== undefined) out.role = role;
      const preview = textOrUndefined(source.preview, 400); if (preview !== undefined) out.preview = preview;
      const body = textOrUndefined(source.text, 4_000); if (body !== undefined) out.text = body;
      sources.push(out);
    }
  }
  const result: DashboardGroupDetail = { id, text, offset, sourceOffset, sources };
  if (full.length > text.length || (text.length && raw.nextOffset === offset + text.length)) result.nextOffset = offset + text.length;
  if (sources.length && (raw.nextSourceOffset === sourceOffset + sources.length ||
      (Array.isArray(raw.sources) && raw.sources.length > MAX_LIST))) result.nextSourceOffset = sourceOffset + sources.length;
  return result;
}

function normalizeBrowseResponse(request: DashboardBrowseRequest, value: unknown): DashboardBrowseResult {
  if (!isObject(value)) return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned an invalid response' };
  if (value.ok !== true) {
    return { ok: false, ...(typeof value.code === 'string' ? { code: value.code.slice(0, 80) } : {}),
      message: typeof value.message === 'string' ? value.message.slice(0, 240) : 'Archive read failed' };
  }
  if (value.kind !== undefined && value.kind !== request.kind)
    return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned a different result type' };
  if (request.kind === 'versions' || request.kind === 'groups' || request.kind === 'offloads') {
    const nextCursor = value.nextCursor === undefined ? undefined : sanitizeCursor(value.nextCursor);
    return { ok: true, kind: request.kind, items: normalizeListItems(request.kind, value.items) as never,
      ...(nextCursor === undefined ? {} : { nextCursor }) };
  }
  if (request.kind === 'version') {
    if (value.commit !== undefined && value.commit !== request.commit)
      return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned a different version' };
    const items = Array.isArray(value.items) ? value.items.slice(0, MAX_LIST).flatMap(raw => {
      if (!isObject(raw) || !isSafeId(raw.id, GROUP_ID)) return [];
      const out: DashboardVersionEntry = { id: String(raw.id) };
      const kind = stringOrUndefined(raw.kind, 40); if (kind !== undefined) out.kind = kind;
      const role = stringOrUndefined(raw.role, 40); if (role !== undefined) out.role = role;
      const text = textOrUndefined(raw.text, 400); if (text !== undefined) out.text = text;
      return [out];
    }) : [];
    const nextCursor = sanitizeCursor(value.nextCursor);
    return { ok: true, kind: 'version', commit: request.commit, items, ...(nextCursor && { nextCursor }) };
  }
  if (request.kind === 'group') {
    const group = normalizeGroupDetail(value.group, request);
    if (!group) return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned no matching summary' };
    return { ok: true, kind: 'group', group };
  }
  const raw = value.offload;
  if (!isObject(raw)) return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned no offload detail' };
  if (raw.id !== undefined && raw.id !== request.id) return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned a different offload' };
  const offset = request.offset ?? 0;
  if (raw.offset !== undefined && raw.offset !== offset)
    return { ok: false, code: 'dashboard/invalid-response', message: 'Archive returned a different offset' };
  const full = typeof raw.content === 'string' ? raw.content : '';
  const content = clipText(full, DASHBOARD_TEXT_LIMIT);
  const offload: DashboardOffloadDetail = { id: request.id, content, offset };
  if (full.length > content.length || (content.length && raw.nextOffset === offset + content.length)) offload.nextOffset = offset + content.length;
  return { ok: true, kind: 'offload', offload };
}

/** Build the wire value emitted by the bridge; the adapter supplies only the data fields. */
export function buildDashboardSnapshot(sessionId: string, data: unknown, revision: number): DashboardSnapshot {
  const normalized = normalizeData(data, assertSessionId(sessionId));
  return { ...normalized, revision, updatedAt: Date.now() };
}

const strictCodec = (name: string, parse: (value: unknown) => unknown) => Object.freeze({
  mode: 'strict' as const,
  typeSymbol: `${DASHBOARD_PACKAGE}#dashboard/${name}`,
  create: () => ({ parse }),
});
const SESSION_CODEC = strictCodec('SessionId', parseSessionId);
const CONTROL_CODEC = strictCodec('DashboardControl', parseDashboardControl);
const BROWSE_CODEC = strictCodec('DashboardBrowseRequest', parseDashboardBrowse);
const RESULT_CODEC = strictCodec('DashboardResult', (value: unknown) => value);

function descriptor(method: string, parameters: Array<{ name: string; codec: ReturnType<typeof strictCodec>; description: string }>, options: { stream?: boolean; signal?: boolean } = {}) {
  return Object.freeze({
    id: `${DASHBOARD_PACKAGE}#${DASHBOARD_SERVICE}/${method}`,
    service: DASHBOARD_SERVICE,
    namespace: DASHBOARD_SERVICE,
    method,
    invocation: { kind: 'direct' as const },
    parameters: parameters.map(parameter => Object.freeze({
      name: parameter.name,
      wire: parameter.name,
      source: 'json' as const,
      codec: parameter.codec,
      description: parameter.description,
    })),
    result: RESULT_CODEC,
    ...(options.stream ? { mode: 'stream' as const } : {}),
    ...(options.signal ? { cancellation: { parameter: 'signal' as const } } : {}),
  });
}

/** Exported for the Client contract and offline checks; identical ids and parameter layout. */
export const DASHBOARD_DESCRIPTORS = Object.freeze([
  descriptor('read', [{ name: 'sessionId', codec: SESSION_CODEC, description: 'Current live Session identity.' }]),
  descriptor('follow', [{ name: 'sessionId', codec: SESSION_CODEC, description: 'Current live Session identity.' }], { stream: true, signal: true }),
  descriptor('control', [
    { name: 'sessionId', codec: SESSION_CODEC, description: 'Current live Session identity.' },
    { name: 'action', codec: CONTROL_CODEC, description: 'Allowed user control for this Session only.' },
  ]),
  descriptor('browse', [
    { name: 'sessionId', codec: SESSION_CODEC, description: 'Current live Session identity.' },
    { name: 'request', codec: BROWSE_CODEC, description: 'Bounded archive read for this Session only.' },
  ]),
]);

/** Register the dashboard service on the installed Host Typert registry. */
export function registerDashboard(ctx: Host, adapter: DashboardAdapter, extraInvocations: readonly unknown[] = []): () => void {
  if (!ctx || typeof ctx.provide !== 'function') throw new TypeError('registerDashboard requires a Cordis Host context');
  const typert = typeof ctx.get === 'function' ? ctx.get('typert') : ctx.typert;
  if (!typert || typeof typert.register !== 'function') {
    // The Host plugin can activate before the Typert registry. Defer to a
    // child injection rather than making the Penro adapter fail to start.
    if (typeof ctx.inject === 'function') {
      let release: (() => void) | undefined;
      let stopped = false;
      const child = ctx.inject(['typert'], (inner: Host) => {
        if (stopped) return;
        release = registerDashboard(inner, adapter, extraInvocations);
        return release;
      });
      return () => {
        if (stopped) return;
        stopped = true;
        release?.();
        child?.dispose?.();
      };
    }
    throw new Error('Dashboard bridge requires the active DSH Typert service');
  }
  if (!adapter || typeof adapter.read !== 'function' || typeof adapter.control !== 'function') {
    throw new TypeError('Dashboard bridge requires a dashboard adapter with read() and control()');
  }
  let revision = 0;
  let disposed = false;
  const watchers = new Set<() => void>();

  async function readSnapshot(sessionId: string): Promise<DashboardSnapshot> {
    if (disposed) throw Error('Dashboard closed');
    const id = assertSessionId(sessionId);
    const source = await adapter.read(id);
    return buildDashboardSnapshot(id, source, ++revision);
  }

  const service = {
    read: (sessionId: string) => readSnapshot(sessionId),
    async control(sessionId: string, action: unknown): Promise<DashboardControlResult> {
      try {
        if (disposed) throw Error('Dashboard closed');
        const id = assertSessionId(sessionId);
        const sanitized = parseDashboardControl(action);
        return normalizeControlResult(await adapter.control(id, sanitized));
      } catch (error) {
        return { ok: false, code: 'dashboard/invalid-control', message: errorMessage(error) };
      }
    },
    async browse(sessionId: string, request: unknown): Promise<DashboardBrowseResult> {
      try {
        if (disposed) throw Error('Dashboard closed');
        const id = assertSessionId(sessionId);
        const sanitized = parseDashboardBrowse(request);
        if (typeof adapter.browse !== 'function') {
          return { ok: false, code: 'dashboard/unsupported', message: 'Archive browsing is unavailable from this host' };
        }
        return normalizeBrowseResponse(sanitized, await adapter.browse(id, sanitized));
      } catch (error) {
        return { ok: false, code: 'dashboard/invalid-request', message: errorMessage(error) };
      }
    },
    async *follow(sessionId: string, signal?: AbortSignal): AsyncGenerator<DashboardSnapshot> {
      const id = assertSessionId(sessionId);
      if (signal?.aborted || disposed) return;
      let dirty = true;
      const wake = new Set<() => void>();
      const notify = (): void => {
        dirty = true;
        for (const resume of [...wake]) resume();
      };
      let unsubscribe: (() => void) | undefined;
      if (typeof adapter.subscribe === 'function') {
        const stop = adapter.subscribe(id, notify);
        if (typeof stop === 'function') unsubscribe = stop;
      }
      const stopWatching = () => {
        if (!watchers.delete(stopWatching)) return;
        signal?.removeEventListener('abort', stopWatching);
        notify();
        try { unsubscribe?.(); } catch { /* disposal is best effort */ }
      };
      watchers.add(stopWatching);
      signal?.addEventListener('abort', stopWatching, { once: true });
      let lastSignature: string | undefined;
      try {
        while (!signal?.aborted && !disposed) {
          dirty = false;
          const snapshot = await readSnapshot(id);
          if (signal?.aborted || disposed) return;
          const { updatedAt: _updatedAt, revision: _revision, ...stable } = snapshot;
          const signature = JSON.stringify(stable);
          if (signature !== lastSignature) {
            lastSignature = signature;
            yield snapshot;
          }
          if (dirty || signal?.aborted || disposed) continue;
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = (): void => {
              if (done) return;
              done = true;
              clearTimeout(timer);
              wake.delete(finish);
              resolve();
            };
            const timer = adapter.subscribe ? undefined : setTimeout(finish, FOLLOW_POLL_MS);
            wake.add(finish);
          });
        }
      } finally {
        stopWatching();
      }
    },
  };

  const cleanups: Array<() => unknown> = [];
  // DSH validates the original receiver, not just the invocation descriptors.
  Object.defineProperty(service, 'typertRemote', {
    value: Object.freeze({ service, serviceKey: DASHBOARD_SERVICE, namespace: DASHBOARD_NS }),
  });
  function disposeDashboard() {
    if (disposed) return;
    disposed = true;
    for (const stop of watchers) stop();
    for (const dispose of cleanups.reverse()) {
      try {
        const result = dispose();
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') void Promise.resolve(result).catch(() => {});
      } catch { /* the Host owns the remaining cleanup */ }
    }
  }
  try {
    const release = ctx.provide(DASHBOARD_SERVICE, service);
    if (typeof release === 'function') cleanups.push(release);
    const unregister = typert.register({
      package: DASHBOARD_PACKAGE,
      face: 'host',
      schemas: [],
      model: { services: [], events: [], objects: [] },
      invocations: [...DASHBOARD_DESCRIPTORS, ...extraInvocations],
    });
    if (typeof unregister === 'function') cleanups.push(unregister);
  } catch (error) {
    disposeDashboard();
    throw error;
  }
  return disposeDashboard;
}

/** Owned by the per-session host adapter. The RPC layer never resolves a directory from a wire session ID. */
export interface DisplayState {
  core: PenroLoop;
  panel: boolean;
  frozen: boolean;
  pending?: boolean;
  problem?: string;
  usableWindow: number;
  model?: string;
  busy?: boolean;
  coord?: { locked: boolean; invalidateNotices?(): void };
  records: Required<NonNullable<DashboardData['records']>>;
  usage: {
    uncachedInput: number; cachedInput: number; cacheWrite: number; output: number; avoided: number;
    estimatedUsd?: number; savedUsd?: number;
  };
}

export function dashboard(state: DisplayState, options: HostOptions = {}): DashboardData {
  const { core, usage, usableWindow, frozen, pending, problem } = state;
  const model = state.model ?? options.model;
  const t = core.status();
  // Keep the pricing catalog private to Penro. Its unknown-model rates guide policy only.
  const rates = resolvePriceRates(model, options.priceRates, options.cost);
  const [input, cache, output] = rates;
  const fallback = resolvePriceRates();
  const explicitCost = options.cost && options.cost.input === input && options.cost.cacheRead === cache && options.cost.output === output;
  const pricingSource = options.priceRates ? 'custom' : explicitCost ? 'model'
    : rates.some((rate, i) => rate !== fallback[i]) ? 'reference' : undefined;
  const writeRate = options.cacheWriteMultiplier !== undefined ? input * options.cacheWriteMultiplier
    : options.cost?.cacheWrite ?? input;
  const { uncachedInput, cachedInput, cacheWrite, output: outputCount, avoided } = usage;
  const actualUsd = usage.estimatedUsd ??
    (input * uncachedInput + cache * cachedInput + writeRate * cacheWrite + output * outputCount) / 1e6;
  const savedUsd = usage.savedUsd ?? avoided * cache / 1e6;
  const prices = { custom: '自定义费率', model: '模型配置费率', reference: '内置参考费率' };
  return {
    preset: core.preset, model, usableWindow, panelVisible: state.panel,
    busy: !!(state.busy || state.coord?.locked), frozen, pending, problem,
    input: t.input, peakInput: t.peakInput, logicalInput: t.logicalInput, savedTokens: t.savedTokens,
    compactionSavedTokens: t.compactionSavedTokens, offloadSavedTokens: t.bash_ingress_saved_tokens,
    cacheHitRate: t.cacheHitRate, cacheObservedRequests: t.cacheObservedRequests,
    cacheObservedInput: t.cacheObservedInput, requests: t.requests,
    counters: {
      compactions: t.compaction_count, localCompactions: t.local_compaction_count,
      nativeCompactions: t.native_compaction_count, append: t.append_count, fold: t.fold_count, delete: t.delete_count,
      archiveMisses: t.archive_miss_count, offloads: t.bash_ingress_offload_count, offloadRereads: t.offload_reread_count,
    },
    policy: {
      tau: t.policy_tau, offloadQ: t.offload_q, activeRent: t.active_rent, ewmaCompactOut: t.ewma_compact_out,
      ewmaSummaryRatio: t.ewma_summary_ratio, lambda: t.lambda, carrySteps: t.carry_steps,
      hysteresis: (core.preset === 'paper-v1' ? undefined : options.activeWorkHysteresis) ?? DEFAULT_ACTIVE_WORK_HYSTERESIS,
      fidelityContract: !!core.fidelityContract,
    },
    cost: {
      usage: { uncachedInput, cachedInput, cacheWrite, output: outputCount },
      ...(pricingSource ? {
        actualUsd, savedUsd, baselineUsd: actualUsd + savedUsd, reported: false, currency: 'USD', pricingSource,
        note: `采用${prices[pricingSource]}估算，节省金额按少发的内容原本可命中缓存计算。以供应商账单为准。`,
      } : { note: '当前模型缺少明确费率，仅展示 Token 用量。' }),
    },
    records: normalizeRecords(state.records), capabilities: { recoverGroup: true },
  };
}

/** Only an explicit model recovery updates the engine's archive-miss policy. */
export function recover(state: DisplayState, id: string): string {
  if (!isSafeId(id, GROUP_ID)) throw Error('Invalid group ID');
  const text = JSON.stringify(state.core.recover(id));
  state.records.recoveries.unshift({ id, kind: 'group', at: Date.now() });
  state.records.recoveries.splice(64);
  return text;
}

function toolDirectory(core: PenroLoop) {
  const root = core.archive;
  const dir = join(root, 'tool-out');
  if (!isAbsolute(root) || !lstatSync(root, { throwIfNoEntry: false })?.isDirectory() ||
      !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw Error('Invalid private archive directory');
  return dir;
}

/** Never follow aliases, junctions or placeholder directories for unavailable inherited tool results. */
function withOutput<T>(core: PenroLoop, id: string, read: (fd: number) => T): T {
  if (!isSafeId(id, OFFLOAD_ID)) throw Error('Invalid offload filename');
  const file = join(toolDirectory(core), id);
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1) throw Error('Unknown offload');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.ino !== info.ino || opened.dev !== info.dev)
      throw Error('Offload changed during read');
    return read(fd);
  } finally { closeSync(fd); }
}

export function readOutput(core: PenroLoop, id: string): string {
  return withOutput(core, id, fd => readFileSync(fd, 'utf8'));
}

// UTF-16 offsets match the client. End a page before the high surrogate of a split code point.
function clipText(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const end = text.charCodeAt(limit - 1);
  return text.slice(0, end >= 0xd800 && end <= 0xdbff ? limit - 1 : limit);
}

function* chunks(fd: number): Generator<string> {
  const decoder = new StringDecoder('utf8');
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let bytes: number;
  while ((bytes = readSync(fd, buffer, 0, buffer.length, null)) > 0)
    yield decoder.write(buffer.subarray(0, bytes));
  const tail = decoder.end();
  if (tail) yield tail;
}

function outputPage(fd: number, offset: number, strictOffset = false) {
  if (strictOffset && (!Number.isSafeInteger(offset) || offset < 0)) throw Error('Invalid offset');
  let skip = offset, page = '';
  for (const chunk of chunks(fd)) {
    if (skip >= chunk.length) { skip -= chunk.length; continue; }
    page += chunk.slice(skip);
    skip = 0;
    if (page.length > DASHBOARD_TEXT_LIMIT) break;
  }
  if (strictOffset && skip > 0) throw Error('Invalid offset');
  const content = clipText(page, DASHBOARD_TEXT_LIMIT);
  return { content, offset, ...(content.length < page.length && { nextOffset: offset + content.length }) };
}

/** Model reads share the dashboard's bounded decoder, but reject offsets beyond EOF. */
export function readOutputPage(core: PenroLoop, id: string, offset = 0) {
  return withOutput(core, id, fd => outputPage(fd, offset, true));
}

function matchesOutput(fd: number, query: string) {
  let tail = '';
  for (const chunk of chunks(fd)) {
    const text = tail + chunk.toLowerCase();
    if (text.includes(query)) return true;
    tail = text.slice(-query.length);
  }
  return false;
}

function body(node: Node) {
  if (node.text !== undefined) return node.text;
  return (node.messages ?? []).map(m => {
    const text = visibleContent(m.content);
    return (node.messages!.length > 1 ? `[${m.role}]\n` : '') + text;
  }).join('\n\n');
}

/** Preserve the engine's source order through nested folds without recursive call-stack growth. */
function* originalGroups(core: PenroLoop, node: Node): Generator<Node> {
  const pending = node.sources.toReversed();
  const seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const original = isSafeId(id, GROUP_ID) && core.historicalNode(id);
    if (!original) throw Error('Missing source in session archive');
    if (original.messages) yield original;
    else for (let i = original.sources.length - 1; i >= 0; i--) pending.push(original.sources[i]);
  }
}

function detail(core: PenroLoop, node: Node, offset = 0, sourceOffset = 0): DashboardGroupDetail {
  const text = body(node).slice(offset);
  const page = clipText(text, DASHBOARD_TEXT_LIMIT);
  const result: DashboardGroupDetail = { id: node.id, text: page, offset, sources: [], sourceOffset };
  if (page.length < text.length) result.nextOffset = offset + page.length;
  let index = 0;
  for (const original of originalGroups(core, node)) {
    if (index++ < sourceOffset) continue;
    if (result.sources.length === MAX_LIST) { result.nextSourceOffset = sourceOffset + MAX_LIST; break; }
    result.sources.push({ id: original.id, role: original.messages?.[0]?.role, preview: clipText(body(original), 240) });
  }
  return result;
}

function savedVersion(core: PenroLoop, commit: string) {
  // Only list commits in the adopted lineage. An abandoned prepared transaction can have a valid ID too.
  if (!core.history().includes(commit)) throw Error('Unknown saved version');
  return core.at({ commit });
}

/** The cursor indexes the underlying collection so earlier full-text hits need not be rescanned. */
function listPage<T, R>(rows: T[], page: ListPage, select: (row: T, query: string) => R | undefined) {
  const limit = page.limit ?? 20;
  const query = page.query?.trim().toLowerCase() ?? '';
  const items: R[] = [];
  for (let i = Number(page.cursor ?? 0); i < rows.length; i++) {
    const item = select(rows[i], query);
    if (item === undefined) continue;
    if (items.length === limit) return { items, nextCursor: String(i) };
    items.push(item);
  }
  return { items };
}

function matchNode(node: Node, query: string) {
  return node.id.includes(query) || body(node).toLowerCase().includes(query);
}

/** Include every matching source in a fold. A single summary can hide many independent hits. */
function searchGroups(core: PenroLoop, request: ListPage) {
  const query = request.query?.trim().toLowerCase() ?? '';
  const start = Number(request.cursor ?? 0);
  const items: DashboardGroupItem[] = [];
  const seen = new Set<string>();
  let index = 0;
  function* candidates() {
    for (const node of core.view()) {
      yield { node, active: true };
      if (query) for (const source of originalGroups(core, node)) yield { node: source, active: false };
    }
  }
  for (const { node, active } of candidates()) {
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const cursor = index++;
    if (cursor < start || !matchNode(node, query)) continue;
    if (items.length === (request.limit ?? 20)) return { items, nextCursor: String(cursor) };
    items.push({ id: node.id, text: clipText(body(node), 256), active });
  }
  return { items };
}

export function browse(core: PenroLoop, request: DashboardBrowseRequest): DashboardBrowseResult {
  const q = parseDashboardBrowse(request);
  const { kind } = q;
  switch (kind) {
    case 'versions': {
      const rows = core.history().toReversed();
      return { ok: true, kind, ...listPage(rows, q, (commit, query) =>
        commit.includes(query) ? { commit, active: commit === rows[0] } : undefined) };
    }
    case 'version': {
      const rows = savedVersion(core, q.commit);
      return { ok: true, kind, commit: q.commit, ...listPage(rows, q, (node, query) => matchNode(node, query)
        ? { id: node.id, text: clipText(body(node), 256), role: node.messages?.[0]?.role,
          kind: node.messages ? 'original' : 'summary' } : undefined) };
    }
    case 'groups':
      return { ok: true, kind, ...searchGroups(core, q) };
    case 'group': {
      const node = q.commit ? savedVersion(core, q.commit).find(n => n.id === q.id) : core.historicalNode(q.id);
      if (!node) throw Error('Unknown group');
      return { ok: true, kind, group: detail(core, node, q.offset, q.sourceOffset) };
    }
    case 'offloads': {
      const dir = toolDirectory(core);
      const rows = readdirSync(dir, { withFileTypes: true })
        .filter(row => row.isFile() && OFFLOAD_ID.test(row.name)).map(row => row.name).sort();
      return { ok: true, kind, ...listPage(rows, q, (id, query) => {
        const stat = lstatSync(join(dir, id), { throwIfNoEntry: false });
        if (!stat?.isFile() || stat.nlink !== 1) return;
        if (!id.includes(query) && !withOutput(core, id, fd => matchesOutput(fd, query))) return;
        return { id, sizeBytes: stat.size, createdAt: stat.mtimeMs };
      }) };
    }
    case 'offload':
      return { ok: true, kind, offload: { id: q.id, ...withOutput(core, q.id, fd => outputPage(fd, q.offset ?? 0)) } };
  }
}
