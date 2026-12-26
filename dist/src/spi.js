/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
import { fidelityContract, policySettings } from "./presets.js";
export { lightModel, resolvePreset } from "./presets.js";
import { resolve } from 'node:path';
import { Runtime, borrowPolicyView, programReads, syncWithoutView } from "./runtime.js";
import { bindArchive, replaceRanges, localizeEvidence } from "./archive.js";
import { refreshOrganization } from "./readable.js";
import { findCurrent } from "./lookup.js";
import { replacementReceipt } from "./prompts.js";
import { markOwnedNodes, estimateNodeTokens, estimateTextTokens, estimators } from "./measure.js";
import { UnifiedExpectedValueEngine } from "./engine.js";
import { resolvePriceRates, resolvePricingCliff } from "./policy-types.js";
import { isReceiptContent } from "./context-map.js";
import { offload } from "./offload.js";
export function sessionDirectory(agentDir, session, storageRoot) {
    if (!session || /[\\/]/.test(session) || session === '.' || session === '..')
        throw Error('Invalid session ID');
    return resolve(agentDir, storageRoot ?? '.penro', session);
}
function modelSettings(options) {
    const window = options.usableWindow ?? 112000;
    if (!Number.isSafeInteger(window) || window <= 0)
        throw Error('Invalid usable window');
    const rates = resolvePriceRates(options.model, options.priceRates, options.cost);
    const pricingCliffTokens = options.pricingCliffTokens ?? resolvePricingCliff(options.model);
    const cacheWriteMultiplier = options.cacheWriteMultiplier ??
        (options.cost?.cacheWrite && options.cost.input > 0 ? options.cost.cacheWrite / options.cost.input : 1);
    if (!Number.isFinite(cacheWriteMultiplier) ||
        cacheWriteMultiplier <= 0 ||
        (pricingCliffTokens !== undefined &&
            (!Number.isSafeInteger(pricingCliffTokens) || pricingCliffTokens <= 0)))
        throw Error('Invalid pricing configuration');
    return { window, unified: { priceRates: rates, pricingCliffTokens, cacheWriteMultiplier } };
}
export class PenroLoop {
    runtime;
    options;
    engine;
    archive;
    billed = 0;
    requests = 0;
    peakInput = 0;
    cacheObservedRequests = 0;
    cachedInputTotal = 0;
    cachedHitTotal = 0;
    lastCached;
    compactionSavedTokens = 0;
    constructor(options) {
        this.options = { ...options, preset: policySettings(options).preset };
        const settings = modelSettings(options);
        this.runtime = new Runtime(options.session, options.directory, options.workspace);
        this.archive = bindArchive(this.runtime.storage.directory, options.workspace, options.workspaceLink);
        this.engine = new UnifiedExpectedValueEngine({
            preset: this.options.preset,
            lambda: options.lambda,
            conservatism: options.conservatism,
            activeWorkHysteresis: options.activeWorkHysteresis,
            rentCost: options.rentCost,
            archiveRoot: this.runtime.storage.directory,
            ...settings,
        });
        this.engine.model = options.model;
        this.engine.setActiveNodesProvider(() => this.#policyView());
        programReads.set(this, tool => this.engine.trackProgram(tool));
    }
    get preset() { return this.engine.preset; }
    setPreset(preset) {
        this.engine.setPreset(preset);
        this.options.preset = this.preset;
    }
    get fidelityContract() {
        return this.preset !== 'paper-v1' && this.options.fidelityContract ? fidelityContract : undefined;
    }
    /** Refresh host pricing and capacity without resetting the session's observations. */
    updateModel(change) {
        const next = { ...this.options, ...change };
        const settings = modelSettings(next);
        this.engine.updateModel(next.model, settings);
        Object.assign(this.options, change);
    }
    measured(fn) {
        return estimators.run(this.options.tokenEstimator, fn);
    }
    /** Supply the entire ordered host projection with stable IDs, excluding transient notices. */
    sync(messages) { return this.#sync(messages, true); }
    /** Internal DSH hook: preserve validation, writes and fork-local evidence checks. */
    [syncWithoutView](messages) { this.#sync(messages, false); }
    #sync(messages, detach) {
        if (new Set(messages.map((m) => m.id)).size !== messages.length || messages.some((m) => !m.id))
            throw Error('Expected unique stable message IDs');
        this.runtime.reconcile(messages);
        // Both paths localize every visible node; only public consumers need mutable detached copies.
        const nodes = detach ? this.runtime.view() : borrowPolicyView(this.runtime);
        this.measured(() => refreshOrganization(this.runtime));
        return this.localize(nodes);
    }
    localize(nodes) {
        return this.measured(() => localizeEvidence(this.runtime, this.archive, nodes));
    }
    // An internal read cannot bypass fork-local evidence presentation. Never
    // expose these borrowed nodes; public view() and sync() return owned copies.
    #policyView() { return markOwnedNodes(this.localize(borrowPolicyView(this.runtime))); }
    /** Literal lookup over complete visible groups. */
    find(queries) {
        return this.measured(() => findCurrent(this.#policyView(), queries, this.preset));
    }
    /** Submit all disjoint edits together. A hosted call must be the sole pending final call. */
    replace(changes, callId) {
        // Host IDs identify immutable operations. A lost result must not trigger a second edit.
        if (callId) {
            const cached = this.completedHostCall(callId);
            if (cached)
                return { commit: cached.commit, receipt: cached.receipt,
                    changes: cached.changes, messages: cached.messages };
        }
        return this.measured(() => {
            const before = this.view();
            const newSummaryTokens = [];
            const sizes = new Map();
            const result = replaceRanges(this.runtime, this.archive, changes, callId, (chosen, text) => {
                for (const node of chosen)
                    sizes.set(node.id, Math.max(1, estimateNodeTokens(node)));
                if (text !== null)
                    newSummaryTokens.push(estimateTextTokens(text.trim()));
            }, this.preset);
            if (this.preset === 'experimental' && Object.hasOwn(changes[0], 'correction') && changes[0].correction) {
                refreshOrganization(this.runtime);
                return { ...result, messages: this.localize(result.messages), receipt: callId ? this.receipts[callId] : 'Appended correction to ' + changes[0].start_id };
            }
            result.messages = this.localize(result.messages);
            const after = new Set(result.messages.map((n) => n.id));
            const removed = before.filter((n) => n.complete && !after.has(n.id));
            const removedSummaryCount = removed.filter((n) => n.text !== undefined).length;
            const latest = before.findLastIndex((n) => n.messages?.some((m) => m.role === 'user' && !isReceiptContent(m.content)));
            const active = before
                .slice(latest + 1)
                .some((n) => removed.includes(n) && n.messages?.some((m) => !isReceiptContent(m.content)));
            const removedTokens = removed.reduce((sum, n) => sum + sizes.get(n.id), 0);
            const summaryTokens = newSummaryTokens.reduce((sum, n) => sum + n, 0);
            this.compactionSavedTokens += Math.max(0, removedTokens - summaryTokens);
            this.engine.compacted({
                kind: !newSummaryTokens.length ? 'delete' : removedSummaryCount ? 'fold' : 'append',
                pool: removedSummaryCount === removed.length ? 'fold' : active ? 'active' : 'done',
                newSummaryTokens,
                removedSummaryCount,
                removedSummaryTokens: removed.reduce((sum, n) => sum + (n.text === undefined ? 0 : sizes.get(n.id)), 0),
                removedNodeCount: removed.length,
                removedTokens,
            });
            refreshOrganization(this.runtime);
            return { ...result, receipt: callId ? this.receipts[callId] : replacementReceipt(result.changes) };
        });
    }
    /** Report exactly once per completed inference, before executing any requested tools. */
    recordUsage(usage) {
        const { input, output, cached = 0, cost = 0 } = usage;
        if (![input, output, cached].every((n) => Number.isSafeInteger(n) && n >= 0) ||
            cached > input ||
            !Number.isFinite(cost) ||
            cost < 0)
            throw Error('Invalid provider usage');
        this.billed += cost;
        this.peakInput = Math.max(this.peakInput, input);
        if (usage.cached !== undefined) {
            this.cacheObservedRequests++;
            this.cachedInputTotal += input;
            this.cachedHitTotal += cached;
            this.lastCached = cached;
        }
        else {
            this.lastCached = undefined;
        }
        this.engine.input(input, ++this.requests, cached, output);
    }
    /** Append only to the outgoing request. Set newTurn on the first request after user input. */
    buildTransientNotice(newTurn = false) {
        return this.measured(() => {
            if (newTurn)
                this.engine.userTurn();
            return this.engine.buildTransientNotice();
        });
    }
    /** Replace text only when a preview is returned. Preserve non-text blocks. */
    maybeOffloadToolOutput(event) {
        return this.measured(() => offload(this.engine, this.runtime.storage.directory, this.archive, this.options.workspace, event));
    }
    /** Track a host summary only after the host has persisted it. */
    nativeCompacted(saved) {
        if (saved && !this.runtime.replacementFor(saved.key)) {
            const selected = this.runtime.project(saved.prefixIds.map((id) => ({
                id,
                role: 'user',
                content: '',
                replacement: this.runtime.replacementFor(id),
            })));
            if (selected.length) {
                const candidate = this.runtime.prepare([{ start_id: selected[0].id, end_id: selected.at(-1).id, replacement_markdown: saved.summary }], saved.key);
                this.runtime.adopt(candidate.commit);
            }
        }
        this.engine.compacted({
            kind: 'native',
            newSummaryTokens: [],
            removedNodeCount: 0,
            removedSummaryCount: 0,
        });
    }
    replacementFor(hostKey) {
        return this.runtime.replacementFor(hostKey);
    }
    status() {
        const online = this.engine.onlineStats();
        const savedTokens = this.compactionSavedTokens + online.bash_ingress_saved_tokens;
        return {
            ...online,
            input: this.engine.latest,
            peakInput: this.requests > 0 ? this.peakInput : undefined,
            compactionSavedTokens: this.compactionSavedTokens,
            savedTokens,
            logicalInput: this.engine.latest !== undefined ? this.engine.latest + savedTokens : undefined,
            // Token-weighted over accepted receipts with an explicit cached count, including zero.
            // Unreported cache usage is unknown. Do not divide by input from all requests.
            cacheObservedRequests: this.cacheObservedRequests,
            cacheObservedInput: this.cachedInputTotal,
            cacheHitRate: this.cachedInputTotal > 0 ? this.cachedHitTotal / this.cachedInputTotal : undefined,
            lastCached: this.lastCached,
            requests: this.requests,
            reportedCost: this.billed,
        };
    }
    completedHostCall(callId, prior) {
        const priorResult = this.runtime.completedHostCall(callId, prior);
        return priorResult && { ...priorResult, messages: this.localize(priorResult.messages), sourceNodes: this.localize(priorResult.sourceNodes) };
    }
    get receipts() {
        return { ...this.runtime.receipts };
    }
    view() {
        return this.localize(this.runtime.view());
    }
    sources(id) {
        return this.runtime.sources(id);
    }
    /** Explicit recovery counts as a miss. Ordinary inspection stays side-effect free. */
    recover(id) {
        const originals = this.sources(id);
        this.engine.recordArchiveMiss();
        return originals;
    }
    historicalNode(id) {
        const n = this.runtime.historicalNode(id);
        return n && this.localize([n])[0];
    }
    history() {
        return this.runtime.history();
    }
    at(point) {
        return this.localize(this.runtime.at(point));
    }
    fork(options) {
        this.runtime.fork(options);
        const child = new PenroLoop({ ...this.options, ...options, workspaceLink: false });
        child.measured(() => refreshOrganization(child.runtime));
        return child;
    }
}
const wholeEnvelope = (original) => original;
/** Reassemble neighboring raw units in host order, emitting each shared envelope once. */
export function renderMessages(nodes, originals, summary, slice = wholeEnvelope) {
    const output = [];
    const emitted = new Set();
    const selected = new Map();
    function flush() {
        if (!selected.size)
            return;
        // No user slice callback can mutate the map on this fast path. Summary
        // callbacks still run at their original positions between groups.
        if (selected.size === 1 && slice === wholeEnvelope) {
            const id = selected.keys().next().value;
            if (originals.has(id))
                output.push(originals.get(id));
        }
        else
            for (const [id, original] of originals) {
                const parts = selected.get(id);
                if (parts) {
                    output.push(slice(original, parts, !emitted.has(id)));
                    emitted.add(id);
                }
            }
        selected.clear();
    }
    for (const node of nodes) {
        if (!node.messages) {
            flush();
            output.push(summary(node));
        }
        else
            for (const message of node.messages) {
                const parts = selected.get(message.id) ?? [];
                parts.push(message);
                selected.set(message.id, parts);
            }
    }
    flush();
    return output;
}
