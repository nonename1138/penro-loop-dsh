import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Node } from '../src/messages.ts';
import { UnifiedExpectedValueEngine } from '../src/engine.ts';
import { SessionEstimators as Estimators, POLICY_PRIORS } from '../src/policy-estimators.ts';
import {
  PolicyController as Controller,
  computeFixedCompactionCost,
  computeReworkCost,
  validateDeletionBoundary,
  computeBashIngressThreshold,
  type PriceRates,
  type PolicyNode,
  type PolicyConfig,
  type CompactionEvent,
} from '../src/context-policy.ts';

// Never inherit the host default or environment when replaying the frozen policy.
class PolicyController extends Controller {
  constructor(cfg: PolicyConfig) { super({ ...cfg, preset: 'paper-v1' }); }
}
class SessionEstimators extends Estimators {
  constructor() { super('paper-v1'); }
}

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');

export type SimNode = PolicyNode;

export type PolicyDecisionSnapshot = {
  shouldNotify: boolean;
  mode: 'none' | 'done' | 'active' | 'fold' | 'cliff' | 'urgent';
  urgent: boolean;
  piggybackFold?: boolean;
  emergencyTailRelaxed?: boolean;
  tauSteps?: number;
  protectedCount: number;
  protectedTokens: number;
  completedTokens: number;
  activeOlderTokens: number;
  summaryTokens: number;
  summaryCount: number;
  removableTokens: number;
  candidateIds: string[];
  allowedUpToId?: string;
  protectedTailStartId?: string;
  rawDecision?: any;
  partition?: { completedIds: string[]; activeOlderIds: string[]; protectedIds: string[] };
};

export interface PolicyUnderTest {
  name: string;
  reset(cfg: PolicyConfig): void;
  onUserTurn(): void;
  onReuseObserved?(distanceSteps: number, isArchiveMiss?: boolean): void;
  step(nodes: readonly SimNode[], latestTokens: number): PolicyDecisionSnapshot;
  onCompacted(ev: CompactionEvent): void;
}

export const RATE_CARDS: Record<string, { rates: PriceRates; cw: number }> = {
  standard: { rates: [10, 1, 50], cw: 1 },
  discount: { rates: [2, 0.1, 10], cw: 1 },
  tenXCheaper: { rates: [1, 0.1, 5], cw: 1 },
  deepseek: { rates: [0.15, 0.003, 0.6], cw: 1 },
  anthropic: { rates: [3, 0.3, 15], cw: 1.25 },
  flat: { rates: [1, 1, 1], cw: 1 },
};

type Pattern =
  | 'multi_turn_conversation'
  | 'long_single_coding'
  | 'small_tool_storm'
  | 'giant_indivisible'
  | 'mid_stage_receipts'
  | 'natural_bursty_coding'
  | 'irregular_multi_turn'
  | 'short_no_compact'
  | 'pure_delete_mode';

/** Exact billing with 2x pricing-cliff surcharge when latest > cliff. */
export function stepBillUsd(
  inputTokens: number,
  cachedTokens: number,
  outputTokens: number,
  rates: PriceRates,
  cw = 1,
  cliff?: number,
  cliffMult = 2,
): number {
  const mult = cliff !== undefined && inputTokens > cliff ? cliffMult : 1;
  const uncached = Math.max(0, inputTokens - cachedTokens);
  return (mult * (uncached * rates[0] * cw + cachedTokens * rates[1] + outputTokens * rates[2])) / 1_000_000;
}

export class ReplayAdapter implements PolicyUnderTest {
  readonly name: 'latest' | 'paper-v1' | 'experimental';
  private ctrl!: Controller;
  constructor(preset: 'latest' | 'paper-v1' | 'experimental') {
    this.name = preset;
  }
  reset(cfg: PolicyConfig) {
    this.ctrl = new Controller({ ...cfg, preset: this.name });
  }
  onUserTurn() {
    this.ctrl.onUserTurn();
  }
  onReuseObserved(distanceSteps: number, isArchiveMiss = false) {
    this.ctrl.onReuseObserved(distanceSteps, isArchiveMiss);
  }
  step(nodes: readonly SimNode[], latestTokens: number): PolicyDecisionSnapshot {
    const d = this.ctrl.decide(nodes, latestTokens);
    const protIds = d.inventory.activeWorkNodes
      .slice(d.inventory.activeWorkNodes.length - d.protectedCount)
      .map((n) => n.id);
    const olderIds = d.inventory.activeWorkNodes
      .slice(0, d.inventory.activeWorkNodes.length - d.protectedCount)
      .map((n) => n.id);
    return {
      shouldNotify: d.shouldNotify,
      mode: d.mode,
      urgent: d.urgent,
      piggybackFold: d.piggybackFold,
      emergencyTailRelaxed: d.emergencyTailRelaxed,
      tauSteps: d.tauSteps,
      protectedCount: d.protectedCount,
      protectedTokens: d.protectedTokens,
      completedTokens: d.inventory.completedTokens,
      activeOlderTokens: d.activeOlderTokens,
      summaryTokens: d.inventory.summaryTokens,
      summaryCount: d.inventory.summaryCount,
      removableTokens: d.removableTokens,
      candidateIds: d.candidateIds,
      allowedUpToId: d.allowedUpToId,
      protectedTailStartId: d.protectedTailStartId,
      rawDecision: d,
      partition: {
        completedIds: d.inventory.completedNodes.map((n) => n.id),
        activeOlderIds: olderIds,
        protectedIds: protIds,
      },
    };
  }
  onCompacted(ev: CompactionEvent) {
    this.ctrl.onCompacted(ev);
  }
}

class PaperAdapter extends ReplayAdapter {
  constructor() { super('paper-v1'); }
}

// Keep the frozen output-size model separate from the learning event. A mixed
// replacement still has work-sized output, but latest learns its incremental fold cost.
function replayCompaction(policy: PolicyUnderTest, dec: PolicyDecisionSnapshot, removed: SimNode[],
  deleteWork = false): CompactionEvent {
  const summaries = removed.filter(n => n.kind === 'summary');
  const removedTokens = removed.reduce((total, n) => total + n.tokens, 0);
  const pureFold = dec.mode === 'fold' || (summaries.length >= 2 && summaries.length === removed.length);
  const summaryTokens = pureFold
    ? Math.min(4500, Math.max(400, Math.round(removedTokens * 0.35)))
    : deleteWork ? 0 : Math.min(1800, Math.max(300, Math.round(removedTokens * 0.08)));
  const nonPaper = policy.name !== 'paper-v1';
  const fold = nonPaper ? summaries.length > 0 : pureFold;
  const onlySummaries = nonPaper ? summaries.length === removed.length : pureFold;
  const done = nonPaper && dec.partition
    ? removed.every(n => n.kind === 'summary' || dec.partition!.completedIds.includes(n.id))
    : dec.mode === 'done';
  return {
    kind: !summaryTokens ? 'delete' : fold ? 'fold' : 'append',
    pool: onlySummaries ? 'fold' : done ? 'done' : 'active',
    removedTokens,
    summaryTokens,
    removedSummaryCount: summaries.length,
    removedSummaryTokens: summaries.reduce((total, n) => total + n.tokens, 0),
  };
}

type ScenarioResult = {
  hardWallHits: number;
  impossibleNotices: number;
  topologyViolations: number;
  ledgerViolations: number;
  parityViolations: number;
  urgentSpam: number;
  hoarding220k: number;
  shortTaskFalseCompacts: number;
  compactions: number;
  pureDeletes: number;
  piggybackFolds: number;
  nativeCompactions: number;
  peakInput: number;
  totalUsd: number;
  firstTriggerInput?: number;
  protectedTokensAtTrig?: number;
  firstFailure?: string;
};

/** Deterministic PRNG for realistic bursty/irregular workloads. */
function makeRng(seedInit: number) {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function runScenario(
  policy: PolicyUnderTest,
  cfg: PolicyConfig,
  baseTokens: number,
  pattern: Pattern,
  growthPerCall: number,
): ScenarioResult {
  policy.reset(cfg);
  const res: ScenarioResult = {
    hardWallHits: 0,
    impossibleNotices: 0,
    topologyViolations: 0,
    ledgerViolations: 0,
    parityViolations: 0,
    urgentSpam: 0,
    hoarding220k: 0,
    shortTaskFalseCompacts: 0,
    compactions: 0,
    pureDeletes: 0,
    piggybackFolds: 0,
    nativeCompactions: 0,
    peakInput: baseTokens,
    totalUsd: 0,
  };
  const fail = (msg: string) => {
    if (!res.firstFailure) res.firstFailure = msg;
  };
  const rng = makeRng(cfg.usableWindow ^ baseTokens ^ growthPerCall ^ (pattern.length * 997));
  // Dedicated RNG stream for reuse events so ALL policies see 100% identical tool-size arrivals!
  const reuseRng = makeRng((cfg.usableWindow ^ baseTokens ^ growthPerCall ^ (pattern.length * 997)) + 77777);

  const nodes: SimNode[] = [];
  let seq = 0;
  let prevPrefix = baseTokens;
  let prevLatest = baseTokens;

  // Irregular stage turn boundaries: [2, 4, 15, 3, 40, 5, 25, 3] => total 97 calls
  const irregularStarts = new Set([0, 2, 6, 21, 24, 64, 69, 94]);
  const totalCalls =
    pattern === 'multi_turn_conversation'
      ? 84
      : pattern === 'long_single_coding'
        ? 90
        : pattern === 'small_tool_storm'
          ? 35
          : pattern === 'giant_indivisible'
            ? 30
            : pattern === 'mid_stage_receipts'
              ? 50
              : pattern === 'natural_bursty_coding'
                ? 110
                : pattern === 'irregular_multi_turn'
                  ? 97
                  : pattern === 'short_no_compact'
                    ? 12
                    : 60; // pure_delete_mode

  const currentTotal = () => baseTokens + nodes.reduce((a, n) => a + n.tokens, 0);

  for (let call = 0; call < totalCalls; call++) {
    let isNewUser = false;
    if (call === 0) isNewUser = true;
    else if (pattern === 'multi_turn_conversation' && call % 7 === 0) isNewUser = true;
    else if (pattern === 'irregular_multi_turn' && irregularStarts.has(call)) isNewUser = true;
    else if (pattern === 'pure_delete_mode' && call % 10 === 0) isNewUser = true;

    if (isNewUser) {
      nodes.push({ id: `u${++seq}`, kind: 'user', tokens: 350, complete: true });
      policy.onUserTurn();
    }

    // Generate realistic step work
    let workTok = growthPerCall;
    if (pattern === 'small_tool_storm') {
      workTok = 300;
    } else if (pattern === 'giant_indivisible' && call === 12) {
      workTok = Math.min(
        45000,
        Math.max(4000, Math.round(0.35 * Math.max(0, cfg.usableWindow - baseTokens))),
      );
    } else if (pattern === 'mid_stage_receipts' && (call === 10 || call === 22 || call === 34)) {
      nodes.push({ id: `r${++seq}`, kind: 'receipt', tokens: 200, complete: true });
    } else if (pattern === 'natural_bursty_coding') {
      // Real Coding distribution: 70% small (150-700), 25% medium (800-2000), 5% spike (2500-5000)
      const u = rng();
      workTok =
        u < 0.7
          ? 150 + Math.floor(rng() * 550)
          : u < 0.95
            ? 800 + Math.floor(rng() * 1200)
            : 2500 + Math.floor(rng() * 2500);
      if (policy.onReuseObserved && reuseRng() < 0.65) {
        const d = 1 + Math.floor(-20 * Math.log(Math.max(1e-6, reuseRng())));
        policy.onReuseObserved(Math.min(60, d), false);
      }
    } else if (pattern === 'irregular_multi_turn') {
      const u = rng();
      workTok =
        u < 0.6
          ? 300 + Math.floor(rng() * 700)
          : u < 0.9
            ? 1000 + Math.floor(rng() * 1200)
            : 2200 + Math.floor(rng() * 1800);
      if (policy.onReuseObserved && reuseRng() < 0.55) {
        const d = 1 + Math.floor(-7 * Math.log(Math.max(1e-6, reuseRng())));
        policy.onReuseObserved(Math.min(35, d), false);
      }
    } else if (pattern === 'short_no_compact') {
      workTok = 900;
    }

    nodes.push({ id: `w${++seq}`, kind: 'work', tokens: workTok, complete: true });

    const latest = currentTotal();
    if (latest > res.peakInput) res.peakInput = latest;
    const cached = Math.min(prevPrefix, latest);
    res.totalUsd += stepBillUsd(
      latest,
      cached,
      350,
      cfg.rates,
      cfg.cacheWriteMultiplier ?? 1,
      cfg.cliff,
      cfg.cliffMultiplier ?? 2,
    );
    prevPrefix = latest;

    const dec = policy.step(nodes, latest);

    // 1. Short task must NEVER falsely compact on cached models (rIn > rCached) with ample room
    if (
      pattern === 'short_no_compact' &&
      cfg.rates[0] > cfg.rates[1] &&
      cfg.usableWindow >= 64000 &&
      cfg.usableWindow - baseTokens >= 40000 &&
      (!cfg.cliff || cfg.cliff - baseTokens >= 40000)
    ) {
      if (dec.shouldNotify) {
        res.shortTaskFalseCompacts++;
        fail(`short_no_compact false trigger at latest=${latest}`);
      }
    }

    // 2. Urgent spam: hard urgent must never fire with > min(48K, 35% of window) headroom (no 350K blind spot on 1M!)
    if (dec.urgent && cfg.usableWindow - latest > Math.min(48000, Math.round(0.35 * cfg.usableWindow))) {
      res.urgentSpam++;
      fail(`urgentSpam headroom=${cfg.usableWindow - latest} on W=${cfg.usableWindow}`);
    }

    // 3. No >260K compressible hoarding on >=500K windows without cliff
    if (
      !cfg.cliff &&
      cfg.usableWindow >= 500000 &&
      latest - baseTokens > 260000 &&
      dec.completedTokens + dec.activeOlderTokens >= 10000
    ) {
      res.hoarding220k++;
      fail(`hoarding wRaw=${latest - baseTokens} > 260000 on W=${cfg.usableWindow}`);
    }

    // 4. Topology integrity
    const singleUserPattern =
      pattern === 'long_single_coding' ||
      pattern === 'small_tool_storm' ||
      pattern === 'giant_indivisible' ||
      pattern === 'mid_stage_receipts' ||
      pattern === 'natural_bursty_coding' ||
      pattern === 'short_no_compact';
    const userCount = nodes.filter((n) => n.kind === 'user').length;
    if (singleUserPattern && userCount === 1 && dec.completedTokens > 0) {
      res.topologyViolations++;
      fail(`single-turn split into completedTokens=${dec.completedTokens}`);
    }
    if (dec.partition) {
      const cSet = new Set(dec.partition.completedIds),
        aSet = new Set(dec.partition.activeOlderIds),
        pSet = new Set(dec.partition.protectedIds);
      for (const id of cSet)
        if (aSet.has(id) || pSet.has(id)) {
          res.topologyViolations++;
          fail(`overlap ${id}`);
        }
      for (const id of aSet)
        if (pSet.has(id)) {
          res.topologyViolations++;
          fail(`overlap ${id}`);
        }
    }

    // 5. Notice validity, ledger isolation, boundary parity
    if (dec.shouldNotify) {
      if (dec.candidateIds.length === 0 || dec.removableTokens <= 0) {
        res.impossibleNotices++;
        fail(`empty/zero candidates with shouldNotify=true`);
      }
      let activeUserIdx = -1;
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (nodes[i].kind === 'user') {
          activeUserIdx = i;
          break;
        }
      }
      if (dec.mode === 'done' && activeUserIdx >= 0) {
        const postIds = new Set(nodes.slice(activeUserIdx).map((n) => n.id));
        for (const id of dec.candidateIds) {
          if (postIds.has(id)) {
            res.ledgerViolations++;
            fail(`done leaked post-activeUser ${id}`);
          }
        }
      }
      if (dec.mode !== 'fold') {
        const tailIdx = dec.protectedTailStartId
          ? nodes.findIndex((n) => n.id === dec.protectedTailStartId)
          : nodes.length;
        let sumTok = 0;
        for (const id of dec.candidateIds) {
          const idx = nodes.findIndex((n) => n.id === id);
          if (idx < 0 || (tailIdx >= 0 && idx >= tailIdx)) {
            res.parityViolations++;
            fail(`cand ${id} idx=${idx} >= tailIdx=${tailIdx}`);
          } else sumTok += nodes[idx].tokens;
        }
        if (Math.abs(sumTok - dec.removableTokens) > 1) {
          res.parityViolations++;
          fail(`sum ${sumTok} != rem ${dec.removableTokens}`);
        }
      }
    }

    // 6. Hard physical window breach check (pre-compaction: normal <= readHardCap step MUST NOT overflow usableWindow!)
    const nonWorkTok =
      baseTokens +
      nodes.filter((n) => n.kind === 'user' || n.kind === 'receipt').reduce((a, n) => a + n.tokens, 0);
    const totalCompleteWork = nodes
      .filter((n) => n.kind === 'work' && n.complete)
      .reduce((a, n) => a + n.tokens, 0);
    const lastWork = nodes.filter((n) => n.kind === 'work' && n.complete).slice(-1)[0]?.tokens ?? 0;
    const isInjectedSpike = pattern === 'giant_indivisible' && call === 12;
    const canPhysicallyFit = nonWorkTok + lastWork + 400 <= cfg.usableWindow;
    if (
      latest > cfg.usableWindow &&
      canPhysicallyFit &&
      !isInjectedSpike &&
      prevLatest <= cfg.usableWindow &&
      totalCompleteWork > lastWork
    ) {
      const legalReliefAvail = totalCompleteWork - lastWork;
      // Tightened check: normal <=12K step overflowing when brakingMargin >= 12K should have warned earlier (on W >= 36K)!
      const normalStepOverflow = workTok <= 12000 && cfg.usableWindow >= 36000 && legalReliefAvail >= workTok;
      if ((!dec.shouldNotify || normalStepOverflow) && legalReliefAvail >= workTok) {
        res.hardWallHits++;
        fail(`hardWallHit latest=${latest} > W=${cfg.usableWindow} (B=${baseTokens}, pat=${pattern})`);
      }
    }

    // Apply compaction (supports pure delete mode & piggyback fold!)
    if (dec.shouldNotify && dec.candidateIds.length > 0) {
      if (res.firstTriggerInput === undefined) {
        res.firstTriggerInput = latest;
        res.protectedTokensAtTrig = dec.protectedTokens;
      }
      const candSet = new Set(dec.candidateIds);
      const totalSummariesBefore = nodes
        .filter((n) => n.kind === 'summary' && n.complete)
        .reduce((a, n) => a + n.tokens, 0);
      if (dec.piggybackFold) {
        for (const n of nodes) if (n.kind === 'summary') candSet.add(n.id);
        res.piggybackFolds++;
      }
      // Exercise real Layer-3 validateDeletionBoundary on EVERY simulated compaction of ExpEcon!
      if (
        dec.rawDecision &&
        Array.isArray(dec.rawDecision.authorizedSummaryIds) &&
        !validateDeletionBoundary(dec.rawDecision, [...candSet])
      ) {
        res.parityViolations++;
        fail(`guard rejected simulated compaction ids=${[...candSet].join(',')}`);
      }
      const removed = nodes.filter((n) => candSet.has(n.id));
      const event = replayCompaction(policy, dec, removed, pattern === 'pure_delete_mode');
      const newSumTok = event.summaryTokens;
      const isPureDelete = event.kind === 'delete';
      res.totalUsd += stepBillUsd(
        latest,
        Math.min(prevPrefix, latest),
        newSumTok + 200,
        cfg.rates,
        cfg.cacheWriteMultiplier ?? 1,
        cfg.cliff,
        cfg.cliffMultiplier ?? 2,
      );

      const firstIdx = nodes.findIndex((n) => candSet.has(n.id));
      const kept = nodes.filter((n) => !candSet.has(n.id));
      nodes.length = 0;
      nodes.push(...kept);
      if (newSumTok > 0)
        nodes.splice(Math.max(0, firstIdx), 0, {
          id: `s${++seq}`,
          kind: 'summary',
          tokens: newSumTok,
          complete: true,
        });
      prevPrefix = baseTokens + nodes.slice(0, Math.max(0, firstIdx)).reduce((a, n) => a + n.tokens, 0);

      const postLatest = currentTotal();
      const combinedLegalRelief = totalCompleteWork - lastWork + Math.round(totalSummariesBefore * 0.6);
      if (
        latest > cfg.usableWindow &&
        postLatest > cfg.usableWindow &&
        canPhysicallyFit &&
        combinedLegalRelief > latest - cfg.usableWindow + newSumTok
      ) {
        res.hardWallHits++;
        fail(`failed hard recovery ${latest}->${postLatest} > W=${cfg.usableWindow}`);
      }

      if (isPureDelete && newSumTok === 0) res.pureDeletes++;
      res.compactions++;
      policy.onCompacted(event);
    } else if (latest > cfg.usableWindow) {
      res.nativeCompactions++;
      const keep = nodes.slice(-2);
      const dropTok = nodes.reduce((a, n) => a + n.tokens, 0) - keep.reduce((a, n) => a + n.tokens, 0);
      nodes.length = 0;
      nodes.push(
        {
          id: `ns${++seq}`,
          kind: 'summary',
          tokens: Math.min(2000, Math.max(300, Math.round(dropTok * 0.08))),
          complete: true,
        },
        ...keep,
      );
      prevPrefix = baseTokens;
    }
    prevLatest = currentTotal();
  }
  return res;
}

function runNativeBaseline(
  cfg: PolicyConfig,
  baseTokens: number,
  pattern: Pattern,
  growthPerCall: number,
): { usd: number; nativeCompactions: number } {
  const threshold = Math.round(0.85 * cfg.usableWindow);
  let total = baseTokens,
    prev = baseTokens,
    usd = 0,
    nativeCompactions = 0;
  const rng = makeRng(cfg.usableWindow ^ baseTokens ^ growthPerCall ^ (pattern.length * 997));
  const totalCalls =
    pattern === 'multi_turn_conversation'
      ? 84
      : pattern === 'long_single_coding'
        ? 90
        : pattern === 'natural_bursty_coding'
          ? 110
          : 35;
  for (let call = 0; call < totalCalls; call++) {
    if (call === 0 || (pattern === 'multi_turn_conversation' && call % 7 === 0)) total += 350;
    let w = growthPerCall;
    if (pattern === 'natural_bursty_coding') {
      const u = rng();
      w =
        u < 0.7
          ? 150 + Math.floor(rng() * 550)
          : u < 0.95
            ? 800 + Math.floor(rng() * 1200)
            : 2500 + Math.floor(rng() * 2500);
    }
    total += w;
    usd += stepBillUsd(
      total,
      Math.min(prev, total),
      350,
      cfg.rates,
      cfg.cacheWriteMultiplier ?? 1,
      cfg.cliff,
      cfg.cliffMultiplier ?? 2,
    );
    prev = total;
    if (total >= threshold) {
      nativeCompactions++;
      usd += stepBillUsd(
        total,
        Math.min(prev, total),
        1500,
        cfg.rates,
        cfg.cacheWriteMultiplier ?? 1,
        cfg.cliff,
        cfg.cliffMultiplier ?? 2,
      );
      total = baseTokens + 6000;
      prev = baseTokens;
    }
  }
  return { usd, nativeCompactions };
}

export function replayFixture(
  policy: PolicyUnderTest,
  fixtureFile: string,
  usableWindow: number,
  rates: PriceRates,
) {
  const raw = JSON.parse(readFileSync(join(FIXTURES, fixtureFile), 'utf8')) as {
    baseTokens: number;
    steps: Array<{
      kind: 'user' | 'work';
      tokens: number;
      outputTokens?: number;
      reuseDists?: number[];
      archiveRead?: boolean;
    }>;
  };
  policy.reset({ usableWindow, rates });
  const nodes: SimNode[] = [];
  let seq = 0,
    prevPrefix = raw.baseTokens,
    usd = 0,
    compactions = 0,
    nativeCompactions = 0,
    peak = raw.baseTokens,
    sumInput = 0,
    calls = 0;
  let doneC = 0,
    activeC = 0,
    foldC = 0,
    piggyC = 0,
    lastTau: number | undefined;
  for (const st of raw.steps) {
    if (st.kind === 'user') {
      nodes.push({ id: `u${++seq}`, kind: 'user', tokens: st.tokens, complete: true });
      policy.onUserTurn();
      continue;
    }
    if (st.reuseDists && policy.onReuseObserved) {
      for (const d of st.reuseDists) policy.onReuseObserved(d, Boolean(st.archiveRead));
    }
    nodes.push({ id: `w${++seq}`, kind: 'work', tokens: st.tokens, complete: true });
    const latest = raw.baseTokens + nodes.reduce((a, n) => a + n.tokens, 0);
    if (latest > peak) peak = latest;
    sumInput += latest;
    calls++;
    usd += stepBillUsd(latest, Math.min(prevPrefix, latest), st.outputTokens ?? 350, rates, 1);
    prevPrefix = latest;
    const dec = policy.step(nodes, latest);
    if (dec.tauSteps !== undefined) lastTau = dec.tauSteps;
    if (dec.shouldNotify && dec.candidateIds.length > 0) {
      const candSet = new Set(dec.candidateIds);
      if (dec.piggybackFold) {
        for (const n of nodes) if (n.kind === 'summary') candSet.add(n.id);
        piggyC++;
      }
      if (
        dec.rawDecision &&
        Array.isArray(dec.rawDecision.authorizedSummaryIds) &&
        !validateDeletionBoundary(dec.rawDecision, [...candSet])
      ) {
        throw new Error(`Replay guard rejected ids=${[...candSet].join(',')}`);
      }
      const removed = nodes.filter((n) => candSet.has(n.id));
      const event = replayCompaction(policy, dec, removed);
      const newSumTok = event.summaryTokens;
      usd += stepBillUsd(latest, Math.min(prevPrefix, latest), newSumTok + 200, rates, 1);
      const firstIdx = nodes.findIndex((n) => candSet.has(n.id));
      const kept = nodes.filter((n) => !candSet.has(n.id));
      nodes.length = 0;
      nodes.push(...kept);
      nodes.splice(Math.max(0, firstIdx), 0, {
        id: `s${++seq}`,
        kind: 'summary',
        tokens: newSumTok,
        complete: true,
      });
      prevPrefix = raw.baseTokens + nodes.slice(0, Math.max(0, firstIdx)).reduce((a, n) => a + n.tokens, 0);
      compactions++;
      if (event.kind === 'fold') foldC++;
      else if (dec.mode === 'active') activeC++;
      else doneC++;
      policy.onCompacted(event);
    } else if (latest > usableWindow) {
      nativeCompactions++;
      const keep = nodes.slice(-4);
      nodes.length = 0;
      nodes.push({ id: `ns${++seq}`, kind: 'summary', tokens: 2000, complete: true }, ...keep);
      prevPrefix = raw.baseTokens;
    }
  }
  return {
    source: fixtureFile,
    calls,
    compactions,
    doneC,
    activeC,
    foldC,
    piggyC,
    nativeC: nativeCompactions,
    peak,
    avgIn: Math.round(sumInput / Math.max(1, calls)),
    usd: +usd.toFixed(2),
    tau: lastTau,
  };
}

function replayNativeFixture(fixtureFile: string, usableWindow: number, rates: PriceRates) {
  const raw = JSON.parse(readFileSync(join(FIXTURES, fixtureFile), 'utf8')) as {
    baseTokens: number;
    steps: Array<{ kind: 'user' | 'work'; tokens: number; outputTokens?: number }>;
  };
  const threshold = Math.round(0.85 * usableWindow);
  let total = raw.baseTokens,
    prev = raw.baseTokens,
    usd = 0,
    nativeC = 0,
    peak = total,
    sumInput = 0,
    calls = 0;
  for (const st of raw.steps) {
    total += st.tokens;
    if (st.kind === 'user') continue;
    if (total > peak) peak = total;
    sumInput += total;
    calls++;
    usd += stepBillUsd(total, Math.min(prev, total), st.outputTokens ?? 350, rates, 1);
    prev = total;
    if (total >= threshold) {
      nativeC++;
      usd += stepBillUsd(total, Math.min(prev, total), 1500, rates, 1);
      total = raw.baseTokens + 8000;
      prev = raw.baseTokens;
    }
  }
  return {
    source: fixtureFile,
    calls,
    nativeC,
    peak,
    avgIn: Math.round(sumInput / Math.max(1, calls)),
    usd: +usd.toFixed(2),
  };
}

function runSmallHistoryOracle(policy: PolicyUnderTest): {
  checked: number;
  failures: number;
  firstFailure?: string;
} {
  const rand = makeRng(20261206);
  let failures = 0;
  let firstFailure: string | undefined;
  const kinds: SimNode['kind'][] = ['user', 'work', 'work', 'work', 'summary', 'receipt'];
  for (let t = 0; t < 250; t++) {
    const usableWindow = [16000, 32000, 64000, 128000, 256000, 1000000][t % 6];
    policy.reset({ usableWindow, rates: RATE_CARDS.standard.rates });
    const len = 6 + Math.floor(rand() * 25);
    const nodes: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 300, complete: true }];
    for (let i = 1; i < len; i++) {
      const k = kinds[Math.floor(rand() * kinds.length)];
      const tok =
        k === 'work'
          ? 500 + Math.floor(rand() * 9000)
          : k === 'summary'
            ? 400 + Math.floor(rand() * 2500)
            : 300;
      const complete = i === len - 1 && k === 'work' ? rand() > 0.3 : true;
      nodes.push({ id: `n${i}`, kind: k, tokens: tok, complete });
    }
    const latest = 5000 + nodes.reduce((a, n) => a + n.tokens, 0);
    const dec = policy.step(nodes, latest);
    if (dec.partition) {
      const allWork = nodes.filter((n) => n.kind === 'work' && n.complete).map((n) => n.id);
      const union = new Set([
        ...dec.partition.completedIds,
        ...dec.partition.activeOlderIds,
        ...dec.partition.protectedIds,
      ]);
      const sumLen =
        dec.partition.completedIds.length +
        dec.partition.activeOlderIds.length +
        dec.partition.protectedIds.length;
      if (union.size !== sumLen) {
        failures++;
        firstFailure ??= `case ${t}: non-disjoint partition`;
      }
      for (const id of allWork)
        if (!union.has(id)) {
          failures++;
          firstFailure ??= `case ${t}: missing work ${id}`;
        }
      let lastUser = -1;
      for (let i = nodes.length - 1; i >= 0; i--)
        if (nodes[i].kind === 'user') {
          lastUser = i;
          break;
        }
      for (const id of dec.partition.completedIds) {
        if (nodes.findIndex((n) => n.id === id) >= lastUser) {
          failures++;
          firstFailure ??= `case ${t}: completedId after user`;
        }
      }
    }
  }
  return { checked: 250, failures, firstFailure };
}

async function verifyPolicy(policy: PolicyUnderTest) {
  const windows = [16000, 32000, 64000, 128000, 256000, 500000, 1000000, 2000000];
  const bases = [1000, 10000, 25000, 80000, 140000, 175000];
  const cliffs: (number | undefined)[] = [undefined, 128000, 200000];
  const patterns: Pattern[] = [
    'multi_turn_conversation',
    'long_single_coding',
    'small_tool_storm',
    'giant_indivisible',
    'mid_stage_receipts',
    'natural_bursty_coding',
    'irregular_multi_turn',
    'short_no_compact',
    'pure_delete_mode',
  ];
  const fixedGrowthPatterns = new Set<Pattern>([
    'small_tool_storm',
    'natural_bursty_coding',
    'irregular_multi_turn',
    'short_no_compact',
  ]);

  const totals = {
    scenarios: 0,
    hardWallHits: 0,
    impossibleNotices: 0,
    topologyViolations: 0,
    ledgerViolations: 0,
    parityViolations: 0,
    urgentSpam: 0,
    hoarding220k: 0,
    shortTaskFalseCompacts: 0,
    scaleInvarianceFails: 0,
    priceDropInvarianceFails: 0,
    costWinFails: 0,
    oracleFails: 0,
    piggybackFolds: 0,
    samples: [] as string[],
  };

  for (const w of windows) {
    for (const cliff of cliffs) {
      if (cliff !== undefined && cliff >= w) continue;
      const wLim = cliff ? Math.min(w, cliff) : w;
      for (const b of bases) {
        if (b >= wLim - 2000) continue;
        for (const [rName, rc] of Object.entries(RATE_CARDS)) {
          for (const pat of patterns) {
            const gList = fixedGrowthPatterns.has(pat) ? [1200] : [1200, 2800];
            for (const g of gList) {
              totals.scenarios++;
              const r = runScenario(
                policy,
                { usableWindow: w, cliff, rates: rc.rates, cacheWriteMultiplier: rc.cw },
                b,
                pat,
                g,
              );
              totals.hardWallHits += r.hardWallHits;
              totals.impossibleNotices += r.impossibleNotices;
              totals.topologyViolations += r.topologyViolations;
              totals.ledgerViolations += r.ledgerViolations;
              totals.parityViolations += r.parityViolations;
              totals.urgentSpam += r.urgentSpam;
              totals.hoarding220k += r.hoarding220k;
              totals.shortTaskFalseCompacts += r.shortTaskFalseCompacts;
              totals.piggybackFolds += r.piggybackFolds;
              if (r.firstFailure && totals.samples.length < 10) {
                const tag = r.firstFailure.split(' ')[0];
                if (totals.samples.filter((s) => s.includes(tag)).length < 2) {
                  totals.samples.push(
                    `[W=${w} cliff=${cliff ?? 'none'} B=${b} ${rName} ${pat} g=${g}] ${r.firstFailure}`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Scale invariance: 500K == 1M == 2M (no cliff, Standard, long_single_coding)
  const s500 = runScenario(
    policy,
    { usableWindow: 500000, rates: RATE_CARDS.standard.rates },
    10000,
    'long_single_coding',
    2000,
  );
  const s1m = runScenario(
    policy,
    { usableWindow: 1000000, rates: RATE_CARDS.standard.rates },
    10000,
    'long_single_coding',
    2000,
  );
  const s2m = runScenario(
    policy,
    { usableWindow: 2000000, rates: RATE_CARDS.standard.rates },
    10000,
    'long_single_coding',
    2000,
  );
  if (
    s500.firstTriggerInput !== s1m.firstTriggerInput ||
    s1m.firstTriggerInput !== s2m.firstTriggerInput ||
    s500.protectedTokensAtTrig !== s1m.protectedTokensAtTrig
  ) {
    totals.scaleInvarianceFails++;
    totals.samples.push(
      `scaleInvariance: 500K=${s500.firstTriggerInput}(prot=${s500.protectedTokensAtTrig}) 1M=${s1m.firstTriggerInput} 2M=${s2m.firstTriggerInput}`,
    );
  }

  // Uniform 10x price drop invariance: Standard [10,1,50] == 10xCheaper [1,0.1,5]
  const pA = runScenario(
    policy,
    { usableWindow: 256000, rates: RATE_CARDS.standard.rates },
    15000,
    'natural_bursty_coding',
    1200,
  );
  const p10 = runScenario(
    policy,
    { usableWindow: 256000, rates: RATE_CARDS.tenXCheaper.rates },
    15000,
    'natural_bursty_coding',
    1200,
  );
  if (
    pA.firstTriggerInput !== p10.firstTriggerInput ||
    pA.protectedTokensAtTrig !== p10.protectedTokensAtTrig
  ) {
    totals.priceDropInvarianceFails++;
    totals.samples.push(
      `10xPriceDrop: standard=${pA.firstTriggerInput}(prot=${pA.protectedTokensAtTrig}) vs 10x=${p10.firstTriggerInput}(prot=${p10.protectedTokensAtTrig})`,
    );
  }

  // Cost win + 0 native on Conversation-128K, Coding-256K, and Bursty-Coding-256K
  const conversationP = runScenario(
    policy,
    { usableWindow: 112000, rates: RATE_CARDS.standard.rates },
    10000,
    'multi_turn_conversation',
    2400,
  );
  const conversationN = runNativeBaseline(
    { usableWindow: 112000, rates: RATE_CARDS.standard.rates },
    10000,
    'multi_turn_conversation',
    2400,
  );
  const codingP = runScenario(
    policy,
    { usableWindow: 240000, rates: RATE_CARDS.standard.rates },
    15000,
    'long_single_coding',
    2400,
  );
  const codingN = runNativeBaseline(
    { usableWindow: 240000, rates: RATE_CARDS.standard.rates },
    15000,
    'long_single_coding',
    2400,
  );
  if (conversationP.totalUsd >= conversationN.usd || conversationP.nativeCompactions > 0) {
    totals.costWinFails++;
    totals.samples.push(
      `Conversation cost fail: $${conversationP.totalUsd.toFixed(2)} vs $${conversationN.usd.toFixed(2)}`,
    );
  }
  if (codingP.totalUsd >= codingN.usd || codingP.nativeCompactions > 0) {
    totals.costWinFails++;
    totals.samples.push(`Coding cost fail: $${codingP.totalUsd.toFixed(2)} vs $${codingN.usd.toFixed(2)}`);
  }

  const oracle = runSmallHistoryOracle(policy);
  totals.oracleFails = oracle.failures;
  if (oracle.firstFailure) totals.samples.push(`oracle: ${oracle.firstFailure}`);

  const replayConversation = existsSync(join(FIXTURES, 'conversation.json'))
    ? replayFixture(policy, 'conversation.json', 112000, RATE_CARDS.standard.rates)
    : null;
  const replayCoding = existsSync(join(FIXTURES, 'coding.json'))
    ? replayFixture(policy, 'coding.json', 240000, RATE_CARDS.standard.rates)
    : null;
  const replayMixed = existsSync(join(FIXTURES, 'mixed.json'))
    ? replayFixture(policy, 'mixed.json', 240000, RATE_CARDS.discount.rates)
    : null;

  const totalViolations =
    totals.hardWallHits +
    totals.impossibleNotices +
    totals.topologyViolations +
    totals.ledgerViolations +
    totals.parityViolations +
    totals.urgentSpam +
    totals.hoarding220k +
    totals.shortTaskFalseCompacts +
    totals.scaleInvarianceFails +
    totals.priceDropInvarianceFails +
    totals.costWinFails +
    totals.oracleFails;

  console.log(`\n=== ${policy.name} (${totals.scenarios} scenarios + ${oracle.checked} oracles) ===`);
  console.log(
    JSON.stringify(
      {
        totalViolations,
        hardWallHits: totals.hardWallHits,
        impossibleNotices: totals.impossibleNotices,
        topologyViolations: totals.topologyViolations,
        ledgerViolations: totals.ledgerViolations,
        parityViolations: totals.parityViolations,
        urgentSpam: totals.urgentSpam,
        hoarding220k: totals.hoarding220k,
        shortTaskFalseCompacts: totals.shortTaskFalseCompacts,
        scaleInvarianceFails: totals.scaleInvarianceFails,
        priceDropInvarianceFails: totals.priceDropInvarianceFails,
        costWinFails: totals.costWinFails,
        oracleFails: totals.oracleFails,
        piggybackFolds: totals.piggybackFolds,
      },
      null,
      2,
    ),
  );
  console.log(
    `Sim Cost: Conversation-128K $${conversationP.totalUsd.toFixed(2)} (Nat $${conversationN.usd.toFixed(2)}) | Coding-256K $${codingP.totalUsd.toFixed(2)} (Nat $${codingN.usd.toFixed(2)})`,
  );
  if (replayConversation) console.log(`Real Replay Conversation (42 turns, 213 calls):`, replayConversation);
  if (replayCoding) console.log(`Real Replay Coding Full 8/8 (636 calls):`, replayCoding);
  if (replayMixed) console.log(`Real Replay Mixed Full 6/6 (151 calls):`, replayMixed);
  if (totals.samples.length) console.log(`Sample failures:\n  - ${totals.samples.join('\n  - ')}`);
  return { totalViolations, replayConversation, replayCoding, replayMixed };
}

function runAdversarialGates(): string[] {
  const fails: string[] = [];

  // 1. Stuck 12K active prefix triggers Ski-Rental (true 2-competitiveness)
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [1, 1, 1] });
    const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 350, complete: true }];
    for (let i = 1; i <= 35; i++)
      ns.push({ id: `w${i}`, kind: 'work', tokens: i === 1 ? 12000 : 1500, complete: true });
    let fired = false;
    for (let t = 0; t < 120; t++) {
      const d = c.decide(ns, 65000);
      if (d.shouldNotify && d.mode === 'active') {
        fired = true;
        break;
      }
    }
    if (!fired) fails.push('GATE1_IDLE_RENT: stuck older active work never triggered');
  }

  // 2. Decline cooldown (no every-turn nag)
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [1, 1, 1] });
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 15000, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w2', kind: 'work', tokens: 1500, complete: true },
    ];
    let first = -1;
    for (let i = 0; i < 30; i++) {
      const d = c.decide(ns, 30000);
      if (d.shouldNotify) {
        if (first < 0) first = i;
        else if (i === first + 1) {
          fails.push('GATE2_DECLINE_NAG');
          break;
        }
      }
    }
    if (first < 0) fails.push('GATE2_NEVER_FIRED');
  }

  // 3. Urgent net-relief picks summary fold over insufficient completed work
  {
    const c = new PolicyController({ usableWindow: 16000, rates: [10, 1, 50] });
    const ns: SimNode[] = [
      { id: 's1', kind: 'summary', tokens: 6000, complete: true },
      { id: 's2', kind: 'summary', tokens: 6000, complete: true },
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w0', kind: 'work', tokens: 2000, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 2000, complete: true },
    ];
    const d = c.decide(ns, 20800);
    if (!d.shouldNotify || !(d.mode === 'fold' || (d.mode === 'urgent' && d.piggybackFold)))
      fails.push(`GATE3_URGENT_NET_RELIEF: got ${d.mode} piggy=${d.piggybackFold}`);
  }

  // 4. Two-step find -> replace across silent cooldown turn + silent-step active protection (Standard rates)
  {
    const c = new PolicyController({ usableWindow: 240000, rates: [10, 1, 50] });
    const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 350, complete: true }];
    for (let i = 1; i <= 45; i++) ns.push({ id: `w${i}`, kind: 'work', tokens: 2500, complete: true });
    const d0 = c.decide(ns, 120000);
    if (d0.protectedTailStartId !== 'w1')
      fails.push(`GATE4_SILENT_TAIL: expected w1, got ${d0.protectedTailStartId}`);
    let firedId = '';
    for (let t = 0; t < 120; t++) {
      const d = c.decide(ns, 120000);
      if (d.shouldNotify && d.mode === 'active') {
        firedId = d.candidateIds[0];
        break;
      }
    }
    ns.push({ id: 'w46', kind: 'work', tokens: 400, complete: true });
    const dNext = c.decide(ns, 120400);
    if (dNext.shouldNotify || !firedId || !validateDeletionBoundary(dNext, [firedId]))
      fails.push(`GATE4_TWO_STEP_DEADLOCK (fired=${firedId}, nextNotify=${dNext.shouldNotify})`);
    if (validateDeletionBoundary(dNext, [firedId, 'w46'])) fails.push('GATE4_TAIL_BREACH');
    if (validateDeletionBoundary(dNext, ['w1', 'w3'])) fails.push('GATE4_HOLE_ALLOWED');
  }

  // 5. Single summary accumulates zero phantom fold rent
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [1, 1, 1] });
    const ns: SimNode[] = [
      { id: 's1', kind: 'summary', tokens: 15000, complete: true },
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 2000, complete: true },
    ];
    for (let i = 0; i < 50; i++) c.decide(ns, 25000);
    ns.splice(1, 0, { id: 's2', kind: 'summary', tokens: 2000, complete: true });
    const d = c.decide(ns, 27000);
    if (d.mode === 'fold') fails.push('GATE5_PHANTOM_SUMMARY_RENT');
  }

  // 6. Pricing-cliff profitability rejects genuinely money-losing 1.5K sliver on 185K/200K cliff (ZERO hardcoded 10K!)
  {
    const c = new PolicyController({
      usableWindow: 256000,
      cliff: 200000,
      cliffMultiplier: 2,
      rates: [10, 1, 50],
    });
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 1500, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w2', kind: 'work', tokens: 10000, complete: true },
    ];
    // 1.5K delays cliff by ~1.1 turns (~219K saved) < cFixDone (~340K): pure economics rejects it!
    const d = c.decide(ns, 199100);
    if (d.shouldNotify)
      fails.push(`GATE6_CLIFF_SLIVER: triggered lossy cliff split rem=${d.removableTokens}`);
  }

  // 7. Adaptive tau diverges cleanly between Conversation (d=7) and Coding Coding (d=21)
  {
    const cL = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    const cS = new PolicyController({ usableWindow: 240000, rates: [10, 1, 50] });
    for (let i = 0; i < 15; i++) {
      cL.onReuseObserved(7);
      cS.onReuseObserved(21);
    }
    if (!(cS.getReuseTau() > 2 * cL.getReuseTau()))
      fails.push(`GATE7_ADAPTIVE_TAU: L=${cL.getReuseTau()} S=${cS.getReuseTau()}`);
  }

  // 8. Piggyback fold triggers alongside doneDue AND passes real validateDeletionBoundary on [s1,s2,w1] + silent follow-up!
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    const ns: SimNode[] = [
      { id: 's1', kind: 'summary', tokens: 3000, complete: true },
      { id: 's2', kind: 'summary', tokens: 3000, complete: true },
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 25000, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w2', kind: 'work', tokens: 1000, complete: true },
    ];
    let piggyDec: any = null;
    for (let i = 0; i < 60; i++) {
      const d = c.decide(ns, 40000);
      if (d.shouldNotify && d.piggybackFold) {
        piggyDec = d;
        break;
      }
    }
    if (!piggyDec) fails.push('GATE8_PIGGYBACK_FOLD: never piggybacked');
    else {
      if (!validateDeletionBoundary(piggyDec, ['s1', 's2', 'w1']))
        fails.push('GATE8_GUARD_PIGGYBACK_REJECTED');
      if (!validateDeletionBoundary(piggyDec, ['s1', 's2'])) fails.push('GATE8_GUARD_SUMMARIES_REJECTED');
      // Silent follow-up turn after find -> replace must STILL authorize [s1,s2,w1]!
      const dSilent = c.decide(ns, 40000);
      if (!validateDeletionBoundary(dSilent, ['s1', 's2', 'w1']))
        fails.push('GATE8_SILENT_FOLLOWUP_DEADLOCK');
    }
  }

  // 9. Exact bash ingress threshold at carryCalls=0 (2800 with 1000-tok reload slice + 350 out) and carryCalls=10
  {
    const standard0 = computeBashIngressThreshold([10, 1, 50], 1, 20000, 0, 500, 0.45);
    const standard20k = computeBashIngressThreshold([10, 1, 50], 1, 20000, 10, 500, 0.45);
    const standard200k = computeBashIngressThreshold([10, 1, 50], 1, 200000, 10, 500, 0.45);
    if (standard0 !== 2800) fails.push(`GATE9_BASH_ZERO_CARRY: expected 2800, got ${standard0}`);
    if (!(
      standard200k > standard20k &&
      standard200k > 4500 &&
      standard200k <= 12000 &&
      standard200k < 7000
    )) {
      fails.push(`GATE9_BASH_EXACT: 20k=${standard20k} 200k=${standard200k}`);
    }
  }

  // 10. Short task zero compactions
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 300, complete: true }];
    for (let i = 1; i <= 12; i++) {
      ns.push({ id: `w${i}`, kind: 'work', tokens: 900, complete: true });
      const d = c.decide(ns, 5000 + ns.reduce((a, n) => a + n.tokens, 0));
      if (d.shouldNotify) {
        fails.push(`GATE10_SHORT_TASK: falsely triggered at step ${i}`);
        break;
      }
    }
  }

  // 11. Braking margin never collapses after 20x 300-tok steps
  {
    const c = new PolicyController({ usableWindow: 64000, rates: [10, 1, 50] });
    const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 300, complete: true }];
    for (let i = 1; i <= 25; i++) {
      ns.push({ id: `w${i}`, kind: 'work', tokens: 300, complete: true });
      c.decide(ns, 40000 + i * 300);
    }
    const d = c.decide(ns, 60000); // 4K headroom on 64K window: brakingMargin must be >= 12K so urgent fires BEFORE a 3K read overflows!
    if (!d.shouldNotify)
      fails.push(`GATE11_BRAKING_COLLAPSE: silent at 60K/64K (brakingMargin=${d.brakingMargin})`);
  }

  // 12. 200-token sliver NEVER triggers done compaction over 500 steps
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w0', kind: 'work', tokens: 200, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 1000, complete: true },
    ];
    for (let i = 0; i < 500; i++) {
      const d = c.decide(ns, 20000);
      if (d.shouldNotify) {
        fails.push(`GATE12_200TOK_SLIVER: fired at step ${i}`);
        break;
      }
    }
  }

  // 13. Above-cliff recovery (201K > 200K cliff with 45K completed) + cliff decline anti-nag
  {
    const c = new PolicyController({
      usableWindow: 1000000,
      cliff: 200000,
      cliffMultiplier: 2,
      rates: [10, 1, 50],
    });
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 45000, complete: true },
      { id: 'u1', kind: 'user', tokens: 300, complete: true },
      { id: 'w2', kind: 'work', tokens: 2000, complete: true },
    ];
    const d1 = c.decide(ns, 201000);
    if (!d1.shouldNotify || d1.mode !== 'cliff')
      fails.push(`GATE13_ABOVE_CLIFF: expected cliff recovery at 201K, got ${d1.mode}`);
    const d2 = c.decide(ns, 201300); // declined, tiny +300 step -> must NOT nag every turn!
    if (d2.mode === 'cliff') fails.push('GATE13_CLIFF_NAG: nagged on immediate next turn after decline');
  }

  // 14. Mixed-size active tail [100, 8000, 300] under argmax V(k) protects all 3 when E_rework > tau*D (Standard)
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 100, complete: true },
      { id: 'w2', kind: 'work', tokens: 8000, complete: true },
      { id: 'w3', kind: 'work', tokens: 300, complete: true },
    ];
    const d = c.decide(ns, 12000);
    if (d.protectedCount !== 3)
      fails.push(`GATE14_MIXED_SIZE: expected protectedCount=3 on Standard, got ${d.protectedCount}`);
  }

  // 15. Exact 2x cliff billing (mixed uncached+cached+output) + pure-delete zero-summary + fold-only guard isolation
  {
    const bBelow = stepBillUsd(199999, 150000, 1000, [10, 1, 50], 1, 200000, 2);
    const bAt = stepBillUsd(200000, 150000, 1000, [10, 1, 50], 1, 200000, 2);
    const bAbove = stepBillUsd(200001, 150000, 1000, [10, 1, 50], 1, 200000, 2);
    if (!(Math.abs(bAbove / bAt - 2) < 0.001 && bBelow < bAt))
      fails.push(`GATE15_CLIFF_BILL: below=${bBelow} at=${bAt} above=${bAbove}`);
    const pureRes = runScenario(
      new PaperAdapter(),
      { usableWindow: 128000, rates: [10, 1, 50] },
      10000,
      'pure_delete_mode',
      2400,
    );
    if (pureRes.pureDeletes === 0) fails.push('GATE15_PURE_DELETE_ZERO_EXERCISED');
    // Fold-only decision must reject work deletions BOTH on notice turn AND on next silent turn
    const cFold = new PolicyController({ usableWindow: 64000, rates: [10, 1, 50] });
    const foldNodes: SimNode[] = [
      { id: 's1', kind: 'summary', tokens: 3000, complete: true },
      { id: 's2', kind: 'summary', tokens: 3000, complete: true },
      { id: 'w0', kind: 'work', tokens: 100, complete: true },
      { id: 'u', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 300, complete: true },
    ];
    const dFold = cFold.decide(foldNodes, 63000);
    const dFoldSilent = cFold.decide(foldNodes, 63000);
    if (
      dFold.mode === 'fold' &&
      (validateDeletionBoundary(dFold, ['w0']) ||
        validateDeletionBoundary(dFold, ['s1', 'w0']) ||
        validateDeletionBoundary(dFoldSilent, ['s1', 'w0']))
    ) {
      fails.push('GATE15_FOLD_GUARD_LEAKED_WORK');
    }
  }

  // 16. Bursty Coding cost win vs Native on identical trace
  {
    const burstP = runScenario(
      new PaperAdapter(),
      { usableWindow: 128000, rates: [10, 1, 50] },
      15000,
      'natural_bursty_coding',
      1200,
    );
    const burstN = runNativeBaseline(
      { usableWindow: 128000, rates: [10, 1, 50] },
      15000,
      'natural_bursty_coding',
      1200,
    );
    if (burstP.totalUsd >= burstN.usd || burstP.nativeCompactions > 0) {
      fails.push(
        `GATE16_BURSTY_COST: policy=$${burstP.totalUsd.toFixed(2)} (N=${burstP.nativeCompactions}) vs native=$${burstN.usd.toFixed(2)}`,
      );
    }
  }

  // 17. No tail collapse when tau > kInReload (Standard Coding tau=30 & OpenAI 2:1 cache [2,1,8]
  {
    const mkNodes = () => {
      const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 300, complete: true }];
      for (let i = 1; i <= 28; i++) ns.push({ id: `w${i}`, kind: 'work', tokens: 2500, complete: true });
      ns.push(
        { id: 'w29', kind: 'work', tokens: 12000, complete: true },
        { id: 'w30', kind: 'work', tokens: 200, complete: true },
      );
      return ns;
    };
    const cStandard = new PolicyController({ usableWindow: 256000, rates: [10, 1, 50] });
    for (let i = 0; i < 15; i++) cStandard.onReuseObserved(21);
    const dStandard = cStandard.decide(mkNodes(), 95000);
    if (dStandard.protectedTokens < 12000)
      fails.push(`GATE17_STANDARD_TAU30_COLLAPSE: prot=${dStandard.protectedTokens}`);
    const cOai = new PolicyController({ usableWindow: 256000, rates: [2, 1, 8] });
    const dOai = cOai.decide(mkNodes(), 95000);
    if (dOai.protectedTokens < 12000) fails.push(`GATE17_OPENAI_2TO1_COLLAPSE: prot=${dOai.protectedTokens}`);
  }

  // 18. Cold-start stability (first 5 steps, zero reuse observations on 128K & 256K)
  {
    for (const w of [128000, 256000]) {
      const c = new PolicyController({ usableWindow: w, rates: [10, 1, 50] });
      const ns: SimNode[] = [{ id: 'u0', kind: 'user', tokens: 350, complete: true }];
      for (let i = 1; i <= 5; i++) {
        ns.push({ id: `w${i}`, kind: 'work', tokens: 1500, complete: true });
        const d = c.decide(ns, 5000 + ns.reduce((a, n) => a + n.tokens, 0));
        if (d.shouldNotify || d.tauSteps !== 10)
          fails.push(`GATE18_COLD_START: W=${w} step=${i} notify=${d.shouldNotify} tau=${d.tauSteps}`);
      }
    }
  }

  // 19. Regime shift tracking (short d=5 -> long d=25 -> short d=5) with bounded per-step delta <= 8
  {
    const c = new PolicyController({ usableWindow: 240000, rates: [10, 1, 50] });
    let prevTau = c.getReuseTau();
    let maxStepJump = 0;
    const feed = (d: number, n: number) => {
      for (let i = 0; i < n; i++) {
        c.onReuseObserved(d, false);
        const cur = c.getReuseTau();
        maxStepJump = Math.max(maxStepJump, Math.abs(cur - prevTau));
        prevTau = cur;
      }
    };
    feed(5, 20);
    const tauShort1 = c.getReuseTau();
    feed(25, 30);
    const tauLong = c.getReuseTau();
    feed(5, 30);
    const tauShort2 = c.getReuseTau();
    if (!(tauShort1 < 9 && tauLong > 22 && tauShort2 < 12 && maxStepJump <= 8.01)) {
      fails.push(
        `GATE19_REGIME_SHIFT: s1=${tauShort1.toFixed(1)} long=${tauLong.toFixed(1)} s2=${tauShort2.toFixed(1)} maxJump=${maxStepJump.toFixed(2)}`,
      );
    }
  }

  // 20. Outlier immunity: d=200 outlier + 50K spike + pure-delete (summaryTokens=0) must NOT corrupt bounds!
  {
    const c = new PolicyController({ usableWindow: 1000000, rates: [10, 1, 50] });
    const t0 = c.getReuseTau();
    c.onReuseObserved(200, false);
    const t1 = c.getReuseTau();
    const ns: SimNode[] = [
      { id: 'u0', kind: 'user', tokens: 300, complete: true },
      { id: 'w1', kind: 'work', tokens: 50000, complete: true },
    ];
    c.decide(ns, 5000);
    const dSpike = c.decide(ns, 55000);
    c.onCompacted({
      kind: 'delete',
      pool: 'done',
      removedTokens: 20000,
      summaryTokens: 0,
      removedSummaryCount: 0,
    });
    if (!(t1 <= 40 && t1 - t0 <= 8.01 && dSpike.brakingMargin <= 24000 && c.getSummaryRatio() >= 0.03)) {
      fails.push(
        `GATE20_OUTLIER_IMMUNITY: t0=${t0} t1=${t1} M=${dSpike.brakingMargin} sumRatio=${c.getSummaryRatio()}`,
      );
    }
  }

  // 21. Archive-miss self-correction: 3 consecutive archive read misses widen tau smoothly
  {
    const c = new PolicyController({ usableWindow: 240000, rates: [10, 1, 50] });
    const tBefore = c.getReuseTau();
    for (let i = 0; i < 3; i++) c.onReuseObserved(12, true);
    const tAfter = c.getReuseTau();
    const expected = tBefore * (1 + 0.25 * (1.35 - 1)) ** 3;
    if (Math.abs(tAfter - expected) > 1e-10)
      fails.push(`GATE21_ARCHIVE_MISS: expected=${expected} after=${tAfter}`);
  }

  // 22. Finite-sample floor and late-session responsiveness.
  {
    const c = new PolicyController({ usableWindow: 128000, rates: [10, 1, 50] });
    for (let i = 0; i < 100; i++) c.onOffloadOutcome(false);
    const qLow = c.getOffloadPrior();
    for (let i = 0; i < 15; i++) c.onOffloadOutcome(true);
    const qRecovered = c.getOffloadPrior();
    if (!(qLow === 1 / 22 && qRecovered >= 0.4 && qRecovered <= 0.85)) {
      fails.push(`GATE22_OFFLOAD_BOUNDS: low=${qLow.toFixed(3)} rec=${qRecovered.toFixed(3)}`);
    }
  }

  {
    const gate = 'GATE23_ARCHIVE_MISS_RAISES_DONE_THRESHOLD';
    const est = new SessionEstimators();
    const observation = { kind: 'append', removedTokens: 10000, summaryTokens: 800 } as const;
    est.observeCompaction({ ...observation, pool: 'active' });
    est.observeCompaction({ ...observation, pool: 'done' });
    est.observeCompaction(observation);
    est.observeCompaction({ kind: 'append', removedTokens: 0, summaryTokens: 0 });
    est.observeReuse(5, false);
    if (est.getDoneMissRate() !== 0) fails.push(`${gate}: no-miss rate=${est.getDoneMissRate()}`);
    est.observeReuse(5, true);
    if (est.getDoneMissRate() !== 0.5) fails.push(`${gate}: one miss / two done=${est.getDoneMissRate()}`);
    for (let miss = 0; miss < 6; miss++) est.observeReuse(5, true);
    if (est.getDoneMissRate() !== 3) fails.push(`${gate}: capped rate=${est.getDoneMissRate()}`);

    const latest = 40000,
      doneTokens = 20000,
      userTokens = 300;
    const penalties: number[] = [];
    for (const { rates, cw } of [RATE_CARDS.standard, RATE_CARDS.discount]) {
      const fixed = computeFixedCompactionCost(
        rates,
        cw,
        latest,
        POLICY_PRIORS.INIT_COMPACT_OUT,
        POLICY_PRIORS.SUFFIX_TEXT_TOKENS + userTokens,
      );
      const rework = computeReworkCost(
        rates,
        cw,
        latest - doneTokens,
        POLICY_PRIORS.DEFAULT_RELOAD_SLICE_TOKENS,
      );
      penalties.push(rework);
      for (const missed of [false, true]) {
        const threshold = fixed + (missed ? rework : 0);
        for (const rent of [threshold - 1, threshold]) {
          const controller = new PolicyController({ usableWindow: 240000, rates });
          if (missed) controller.onReuseObserved(5, true);
          const decideDone = (tokens: number) =>
            controller.decide(
              [
                { id: 'old', kind: 'work', tokens, complete: true },
                { id: 'user', kind: 'user', tokens: userTokens, complete: true },
              ],
              latest,
            ).mode;
          const net = doneTokens - Math.round(doneTokens * controller.getSummaryRatio());
          const firstTokens = Math.round((rent % net) / (1 - controller.getSummaryRatio()));
          let mode = decideDone(firstTokens);
          for (let turn = 0; turn < Math.floor(rent / net) && mode === 'none'; turn++) {
            mode = decideDone(doneTokens);
            if (mode !== 'none' && turn + 1 < Math.floor(rent / net))
              fails.push(`${gate}: early ${mode} at turn ${turn + 1}, rates=${rates}`);
          }
          if (mode !== (rent === threshold ? 'done' : 'none'))
            fails.push(
              `${gate}: rates=${rates} missed=${missed} rent=${rent} threshold=${threshold} mode=${mode}`,
            );
        }
      }
    }
    if (!(penalties[1] > penalties[0] && penalties[0] > 0))
      fails.push(`${gate}: Standard/Discount penalties=${penalties}`);

    const firstDoneAfterHistory = (missed: boolean) => {
      const controller = new PolicyController({ usableWindow: 240000, rates: RATE_CARDS.standard.rates });
      for (let count = 0; count < 24; count++)
        controller.onCompacted({
          kind: 'append',
          pool: 'done',
          removedTokens: 56250,
          summaryTokens: 4500,
          removedSummaryCount: 0,
        });
      if (missed) controller.onReuseObserved(5, true);
      for (let turn = 1; turn <= 41; turn++) {
        const decision = controller.decide(
          [
            { id: 'old', kind: 'work', tokens: turn <= 40 ? 9600 : doneTokens, complete: true },
            { id: 'user', kind: 'user', tokens: userTokens, complete: true },
          ],
          latest,
        );
        if (decision.mode === 'done') return turn;
      }
      return Infinity;
    };
    const noMissTurn = firstDoneAfterHistory(false),
      missTurn = firstDoneAfterHistory(true);
    if (noMissTurn !== 41 || missTurn < noMissTurn)
      fails.push(`${gate}: after 24 done on Standard, no miss=${noMissTurn}, first miss=${missTurn}`);
    const firstDoneFromMinTau = (misses: number) => {
      const controller = new PolicyController({ usableWindow: 240000, rates: RATE_CARDS.standard.rates });
      for (let count = 0; count < 24; count++)
        controller.onCompacted({
          kind: 'append',
          pool: 'done',
          removedTokens: 56250,
          summaryTokens: 4500,
          removedSummaryCount: 0,
        });
      for (let count = 0; count < 5; count++) controller.onReuseObserved(1, false);
      if (controller.getReuseTau() !== 4)
        fails.push(`${gate}: expected starting tau=4, got ${controller.getReuseTau()}`);
      for (let count = 0; count < misses; count++) controller.onReuseObserved(5, true);
      for (let turn = 1; turn <= 41; turn++) {
        const decision = controller.decide(
          [
            { id: 'old', kind: 'work', tokens: turn <= 40 ? 13500 : doneTokens, complete: true },
            { id: 'user', kind: 'user', tokens: userTokens, complete: true },
          ],
          20500,
        );
        if (decision.mode === 'done') return turn;
      }
      return Infinity;
    };
    const zeroMissTurn = firstDoneFromMinTau(0),
      thirtyMissTurn = firstDoneFromMinTau(30);
    if (zeroMissTurn !== 41 || thirtyMissTurn < zeroMissTurn)
      fails.push(`${gate}: tau=4 after 24 done, 0 misses=${zeroMissTurn}, 30 misses=${thirtyMissTurn}`);
    const longHistory = new SessionEstimators();
    for (let count = 0; count < 24; count++) longHistory.observeCompaction(observation);
    longHistory.observeReuse(5, true);
    if (longHistory.getDoneMissRate() !== 0.25)
      fails.push(`${gate}: first miss after 24 done, rate=${longHistory.getDoneMissRate()}`);
  }

  {
    const gate = 'GATE24_REQUEST_STEPS_AND_FILE_REUSE';
    const config = { usableWindow: 240000, rates: RATE_CARDS.flat.rates, readHardCapTokens: 1000 };
    const latest = 40000,
      gross = 20000;
    const priors = new SessionEstimators();
    const work: PolicyNode = { id: 'work', kind: 'work', tokens: gross, complete: true };
    const user: PolicyNode = { id: 'user', kind: 'user', tokens: 300, complete: true };
    const tail: PolicyNode = { ...work, id: 'tail', tokens: 1000 };
    const summary: PolicyNode = { id: 'summary1', kind: 'summary', tokens: gross / 2, complete: true };
    const netWork = gross - priors.expectedSummaryOut(gross);
    const foldOut = priors.expectedFoldOut(gross);
    const fixedWork = latest + priors.getCompactOut();
    const reuseProbability = Math.exp(-1 / priors.getTau());
    const activeRework = Math.round(
      reuseProbability *
        (computeReworkCost(config.rates, 1, latest - gross, 0) +
          (1 + priors.getTau()) * config.readHardCapTokens),
    );
    const cases = [
      { mode: 'done', nodes: [work, user], due: Math.ceil(fixedWork / netWork) },
      {
        mode: 'active',
        nodes: [user, work, tail],
        due: Math.ceil((POLICY_PRIORS.ACTIVE_SKI_RENTAL_MULT * (fixedWork + activeRework)) / netWork),
      },
      {
        mode: 'fold',
        nodes: [summary, { ...summary, id: 'summary2' }],
        due: Math.ceil((latest + foldOut) / (gross - foldOut)),
      },
    ];
    for (const { mode, nodes, due } of cases) {
      const policy = new PolicyController(config);
      for (let turn = 1; turn <= due; turn++) {
        const actual = policy.decide(nodes, latest).mode;
        const expected = turn === due ? mode : 'none';
        if (actual !== expected) {
          fails.push(
            `${gate}: ${mode} pre-deletion cost, turn ${turn}/${due}: expected ${expected}, got ${actual}`,
          );
          break;
        }
      }
    }
    const engine = new UnifiedExpectedValueEngine({ preset: 'paper-v1', window: 240000, unified: {} });
    const controller = new PolicyController(config);
    const distances: number[] = [];
    let misses = 0;
    controller.onReuseObserved = (distance, isMiss) => {
      if (isMiss) misses++;
      else distances.push(distance);
    };
    const files =
      'src/main.ts .penro/history.txt ./.penro/history.txt .penro/tool-out/result.ts /.penro/private.md .penro/cache.json';
    const observed: Node[] = [];
    for (const args of [files, 'src/main.ts', 'pwd', 'src/main.ts', 'pwd', 'pwd', files]) {
      const id = `r${observed.length + 1}`;
      observed.push({
        id,
        sources: [],
        complete: true,
        messages: [{ id, role: 'assistant', content: '', callContents: { call: `bash ${args}` } }],
      });
      engine['observeNodeReuses'](observed, controller);
    }
    if (distances.join(',') !== '1,2,3' || misses !== 2)
      fails.push(`${gate}: expected file distances=[1,2,3], archive misses=2; got [${distances}], ${misses}`);

    for (const pool of ['done', 'fold'] as const) {
      const policy = new PolicyController(config);
      policy['activeSplitUnlocked'] = true;
      const active = [user, work, tail];
      const prefix: PolicyNode[] =
        pool === 'done' ? [{ ...work, id: 'old', tokens: 13500 }] : [summary, { ...summary, id: 'summary2' }];
      let mode: PolicyDecisionSnapshot['mode'] = 'none';
      for (let turn = 0; turn < 5 && mode === 'none'; turn++)
        mode = policy.decide([...prefix, ...active], 60000).mode;
      if (mode !== pool) {
        fails.push(`${gate}: cooldown setup expected ${pool}, got ${mode}`);
        continue;
      }
      policy.onCompacted({
        kind: pool === 'done' ? 'append' : 'fold',
        pool,
        removedTokens: pool === 'done' ? 13500 : gross,
        summaryTokens: pool === 'done' ? 1080 : foldOut,
        removedSummaryCount: pool === 'done' ? 0 : 2,
      });
      const cooldown = policy.decide(active, 60000).mode,
        next = policy.decide(active, 60000).mode;
      if (cooldown !== 'none' || next !== 'active')
        fails.push(`${gate}: after ${pool}, expected none then active, got ${cooldown} then ${next}`);
    }
  }

  return fails;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const paperResult = await verifyPolicy(new PaperAdapter());
  const gateFails = runAdversarialGates();

  const conversationNative = replayNativeFixture('conversation.json', 112000, RATE_CARDS.standard.rates);
  const codingNative = replayNativeFixture('coding.json', 240000, RATE_CARDS.standard.rates);
  const mixedNative = replayNativeFixture('mixed.json', 240000, RATE_CARDS.discount.rates);
  if (
    paperResult.replayConversation &&
    (paperResult.replayConversation.nativeC > 0 ||
      paperResult.replayConversation.usd >= conversationNative.usd ||
      paperResult.replayConversation.peak > 112000)
  ) {
    gateFails.push(
      `REPLAY_Conversation_GATE: ${JSON.stringify(paperResult.replayConversation)} vs Nat $${conversationNative.usd}`,
    );
  }
  if (
    paperResult.replayCoding &&
    (paperResult.replayCoding.nativeC > 0 ||
      paperResult.replayCoding.usd >= codingNative.usd ||
      paperResult.replayCoding.peak > 240000)
  ) {
    gateFails.push(
      `REPLAY_Coding_FULL_GATE: ${JSON.stringify(paperResult.replayCoding)} vs Nat $${codingNative.usd}`,
    );
  }
  if (
    paperResult.replayMixed &&
    (paperResult.replayMixed.nativeC > 0 || paperResult.replayMixed.peak > 240000)
  ) {
    gateFails.push(
      `REPLAY_Mixed_DISCOUNT_GATE: ${JSON.stringify(paperResult.replayMixed)} vs Nat $${mixedNative.usd}`,
    );
  }

  console.log(
    '\nTargeted Adversarial & Adaptation Gates (24 + 3 Replay Gates):',
    gateFails.length === 0 ? 'ALL PASS' : gateFails,
  );
  console.log('Native Real Replay Baselines:');
  console.log('  Conversation Native:', conversationNative);
  console.log('  Coding Full 8/8 Native:', codingNative);
  console.log('  Mixed Full 6/6 Native:', mixedNative);
  if (paperResult.totalViolations + gateFails.length > 0) process.exit(1);
}
