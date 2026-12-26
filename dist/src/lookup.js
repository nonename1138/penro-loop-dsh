import { resolvePreset } from "./presets.js";
import { visibleContent } from "./content.js";
import { estimateTextTokens, estimators, nodeText } from "./measure.js";
/** Unicode code points, not UTF-16 units: at most 80 units can contain 40 code points. */
function textEdges(text) {
    const flat = text.replace(/\s+/g, ' ').trim();
    return { head: [...flat.slice(0, 80)].slice(0, 40).join(''), tail: [...flat.slice(-80)].slice(-40).join('') };
}
export function boundaries(contents) {
    return textEdges(contents.map(visibleContent).join('\n'));
}
function search(rows, queries, preset, textOf, describe) {
    if (!Array.isArray(queries) || !queries.length || queries.length > 8 ||
        queries.some((q) => typeof q !== 'string' || !q.trim()))
        throw Error('Supply 1–8 nonempty literal search phrases.');
    const hits = [];
    let count = 0;
    for (const row of rows) {
        const text = textOf(row);
        if (text === undefined || !queries.some((q) => text.includes(q)))
            continue;
        if (++count <= 20)
            hits.push(describe(row, text));
    }
    if (count > 20 && preset === 'paper-v1')
        throw Error(`${count} matches; refine the query to at most 20 current nodes.`);
    return count > 20
        ? Object.assign(hits, { hint: `Showing first 20 of ${count} matches. Narrow the search with a more specific phrase.` })
        : hits;
}
export function searchCurrent(rows, queries, preset = resolvePreset()) {
    return search(rows, queries, preset, row => row.selectable ? (row.messages
        ? row.messages.map(m => visibleContent(m.content)).join('\n') : row.content ?? '') : undefined, ({ id, tokens, head, tail }) => ({ id, tokens, head, tail }));
}
/** Only returned matches need token counts and snippets; no cross-call state or stale IDs. */
export function findCurrent(nodes, queries, preset) {
    // A host estimator is a public callback; preserve eager call order, validation and errors.
    const measured = estimators.getStore() ? new Map(nodes.map(n => [n, estimateTextTokens(nodeText(n))])) : undefined;
    return search(nodes, queries, preset, n => n.complete ? (n.messages && n.text !== undefined
        ? n.messages.map(m => visibleContent(m.content)).join('\n') : nodeText(n)) : undefined, (n, text) => ({ id: n.id, tokens: measured?.get(n) ?? estimateTextTokens(n.text ?? text), ...textEdges(text) }));
}
export function formatHits(hits) {
    const lines = hits.map((hit) => [hit.id, hit.tokens, hit.head, hit.tail].join(' | '));
    if (hits.hint)
        lines.push(hits.hint);
    return lines.join('\n');
}
