import { closeSync, openSync, readSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { join } from 'node:path';
import { readable, readableSource } from "./structure-view.js";
import { evidenceCodec } from "./evidence.js";
const bad = () => { throw Error('Unavailable or inconsistent fork evidence; child not published'); };
function body(node, render) {
    return node.text !== undefined ? render(node.text) :
        node.messages?.map(m => `message: ${m.role}\n${render(m.content)}`).join('\n\n');
}
export function readableFact(node, layout) {
    if (layout === undefined)
        return body(node, readable);
    const raw = body(node, readableSource);
    if (raw === undefined || !Array.isArray(layout))
        return bad();
    const lines = raw.split('\n');
    let last = -1;
    for (const row of layout) {
        if (!Array.isArray(row))
            return bad();
        const [i, ...widths] = row;
        if (!Number.isSafeInteger(i) || i <= last || i >= lines.length || !widths.length)
            return bad();
        last = i;
        let offset = 0;
        const source = lines[i], parts = [`@@continued ${widths.length}`];
        for (const n of widths) {
            if (!Number.isSafeInteger(n) || n < 1 || n > source.length - offset)
                return bad();
            parts.push(JSON.stringify(source.slice(offset, offset + n)));
            offset += n;
        }
        if (offset !== source.length)
            return bad();
        lines[i] = parts.join('\n');
    }
    return lines.join('\n');
}
function freezeLayout(node, rows) {
    const canonical = body(node, readableSource);
    if (canonical === undefined)
        return bad();
    const layout = [];
    let at = 0;
    for (const [i, line] of canonical.split('\n').entries()) {
        // Only the source itself determines content. The parent projection can
        // suggest split positions, never bytes to import into the child journal.
        const marker = /^@@continued ([1-9]\d*)$/.exec(rows[at] ?? '');
        if (marker) {
            const count = Number(marker[1]);
            if (count <= rows.length - at - 1) {
                let parts = [];
                try {
                    parts = rows.slice(at + 1, at + 1 + count).map(s => JSON.parse(s));
                }
                catch { }
                if (parts.length === count && parts.every((s) => typeof s === 'string' && !!s) &&
                    parts.join('') === line) {
                    layout.push([i, ...parts.map(s => s.length)]);
                    at += count + 1;
                    continue;
                }
            }
        }
        if (rows[at++] !== line)
            return bad();
    }
    if (at !== rows.length || readableFact(node, layout) !== rows.join('\n'))
        return bad();
    return layout;
}
// Stream through the last required source rather than materializing the rest of
// the parent history. A partial row is never usable.
function* completeLines(file) {
    const fd = openSync(file, 'r'), buf = Buffer.allocUnsafe(65536), decoder = new StringDecoder('utf8');
    let tail = '';
    try {
        for (;;) {
            const n = readSync(fd, buf, 0, buf.length, null);
            if (!n)
                return;
            const lines = (tail + decoder.write(buf.subarray(0, n))).split('\n');
            tail = lines.pop();
            yield* lines;
        }
    }
    finally {
        closeSync(fd);
    }
}
// Evidence-only revisions are NOT active nodes or host originals. Each must
// already exist before the summary that names it, including in a fork-of-fork.
export function forkEvidence(selected, facts, layouts, directory) {
    const wanted = new Set();
    for (const node of selected.values())
        if (node.evidence) {
            if (node.evidence.version !== 1 || typeof node.text !== 'string' ||
                !Number.isSafeInteger(node.evidence.bodyEnd) || node.evidence.bodyEnd < 0 ||
                node.evidence.bodyEnd > node.text.length)
                return bad();
            for (const span of node.evidence.spans)
                for (const [revision] of span.slices)
                    wanted.add(revision);
        }
    const pinned = new Map();
    if (!wanted.size) {
        // Validate even empty/unsupported span structures instead of deferring until first view.
        for (const n of selected.values())
            if (n.evidence)
                evidenceCodec([], '', '').render(n.evidence);
        return pinned;
    }
    const records = new Map();
    // For an inherited fact the journal already holds the original coordinates.
    // A missing or reflowed derived view must not become a new layout authority.
    const fromText = new Set(wanted);
    for (const key of wanted) {
        const layout = layouts.get(key);
        if (layout === undefined)
            continue;
        const node = facts.get(key);
        if (!node?.complete)
            return bad();
        const projected = readableFact(node, layout);
        if (projected === undefined)
            return bad();
        // The preflight codec only needs a valid body length, not absolute positions.
        records.set(key, { id: node.id, revision: key, first_line: 2, last_line: 1 + projected.split('\n').length, rows: [] });
        fromText.delete(key);
    }
    const lines = completeLines(join(directory, 'history.txt'));
    let pos = 0;
    if (fromText.size)
        for (const line of lines) {
            const header = /^@@ ([rx]\d+) revision=([a-f0-9]+) body_lines=(\d+)$/.exec(line);
            if (!header)
                return bad();
            const count = Number(header[3]);
            if (!Number.isSafeInteger(count) || count < 1)
                return bad();
            const retain = fromText.has(header[2]), rows = [];
            for (let k = 0; k < count; k++) {
                const row = lines.next();
                if (row.done)
                    return bad();
                if (retain)
                    rows.push(row.value);
            }
            if (retain) {
                if (records.has(header[2]))
                    return bad();
                records.set(header[2], { id: header[1], revision: header[2], first_line: pos + 2, last_line: pos + 1 + count, rows });
                if (records.size === wanted.size)
                    break;
            }
            pos += count + 1;
        }
    const codec = evidenceCodec([...records.values()], '', '');
    const seen = new Set();
    for (const [key, node] of facts) {
        const owner = selected.get(key);
        if (owner?.evidence) {
            for (const span of owner.evidence.spans)
                for (const [r] of span.slices)
                    if (!seen.has(r))
                        return bad();
            codec.render(owner.evidence); // validates actual relative row ranges, counts and nonempty slices
        }
        if (wanted.has(key)) {
            const r = records.get(key);
            if (!r || !node.complete || r.id !== node.id)
                return bad();
            pinned.set(key, { node, layout: layouts.get(key) ?? freezeLayout(node, r.rows) });
            seen.add(key);
        }
    }
    if (pinned.size !== wanted.size || [...selected].some(([key, n]) => n.evidence && !facts.has(key)))
        return bad();
    return pinned;
}
