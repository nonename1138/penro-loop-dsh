/** Local visible-text estimates for grouping, maps and ingress. Provider usage owns billing. */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import { visibleContent } from "./content.js";
export const estimators = new AsyncLocalStorage();
let encoder;
// Keep the multi-megabyte rank table and its expensive decoder off import/first
// sync for hosts which never need an exact token count (or inject their own).
function defaultEncoder() {
    const load = createRequire(import.meta.url);
    return new (load('js-tiktoken/lite').Tiktoken)(load('js-tiktoken/ranks/o200k_base'));
}
const estimates = new Map();
// Only Runtime-owned immutable *revisions* may enter this weak index. Caller-owned
// Node values remain mutable, and host-provided estimators may change over time.
const ownedEstimates = new WeakMap();
export function markOwnedNodes(nodes) {
    for (const node of nodes)
        if (!ownedEstimates.has(node))
            ownedEstimates.set(node, undefined);
    return nodes;
}
export const estimateMethod = 'o200k_base / visible text only / estimate';
export function nodeText(node) {
    return node.text !== undefined
        ? node.text
        : (node.messages ?? []).map((message) => visibleContent(message.content)).join('\n');
}
export function estimateTextTokens(text) {
    const estimate = estimators.getStore();
    if (estimate) {
        const n = estimate(text);
        if (!Number.isSafeInteger(n) || n < 0)
            throw Error('Invalid token estimate');
        return n;
    }
    const key = createHash('sha256').update(text).digest('hex');
    const known = estimates.get(key);
    if (known !== undefined)
        return known;
    // Special-looking text in source files is literal text, not a control token.
    const count = (encoder ??= defaultEncoder()).encode(text, [], []).length;
    if (estimates.size >= 1024)
        estimates.delete(estimates.keys().next().value);
    estimates.set(key, count);
    return count;
}
/** Byte BPE never emits more normal tokens than UTF-8 bytes. Custom estimators need not obey that bound. */
export function fitsTokenBudget(text, budget) {
    return (!estimators.getStore() && Buffer.byteLength(text) <= budget) || estimateTextTokens(text) <= budget;
}
export function estimateNodeTokens(node) {
    if (estimators.getStore() || !ownedEstimates.has(node))
        return estimateTextTokens(nodeText(node));
    let value = ownedEstimates.get(node);
    if (value === undefined) {
        value = estimateTextTokens(nodeText(node));
        ownedEstimates.set(node, value);
    }
    return value;
}
export function estimateNodesTokens(nodes) {
    return nodes.reduce((n, node) => n + estimateNodeTokens(node), 0);
}
