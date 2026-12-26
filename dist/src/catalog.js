import { existsSync, mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { estimateTextTokens as tokens } from "./measure.js";
const cue = (text) => Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, 95).join('');
export const label = (entry) => `- ${cue(entry.cue)} [${entry.count}] → ${entry.ref}`;
/** Publish a complete immutable derivative without replacing pages in use by another version. */
function fixed(file, text) {
    if (existsSync(file))
        return readFileSync(file, 'utf8') === text;
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + '.' + randomUUID() + '.tmp';
    try {
        writeFileSync(temp, text, { flag: 'wx', mode: 0o600, flush: true });
        try {
            linkSync(temp, file);
            return true;
        }
        catch (e) {
            if (e.code !== 'EEXIST')
                throw e;
            return readFileSync(file, 'utf8') === text;
        }
    }
    finally {
        if (existsSync(temp))
            unlinkSync(temp);
    }
}
export function catalog(root, id, entries, prefix, inline = 800, page = 2048) {
    const lines = [];
    if (tokens(entries.map(label).join('\n')) > inline) {
        if (!entries.length)
            return { text: '', depth: 0 };
        let group = [];
        let size = 0;
        let sec = 0;
        const flush = () => {
            if (!group.length)
                return;
            sec++;
            lines.push(`## ${sec}: ${cue(group[0].cue)}`, ...group.map(label));
            group = [];
            size = 0;
        };
        for (const entry of entries) {
            const cost = tokens(label(entry) + '\n');
            if (group.length && size + cost + 120 > page)
                flush();
            group.push(entry);
            size += cost;
        }
        flush();
        if (!lines.length)
            return { text: '', depth: 0 };
        const body = lines.join('\n') + '\n';
        let name = id + '.md'; // preserve normal and legacy reader paths
        if (!fixed(join(root, 'catalog', name), body)) {
            // A crash before journal commit leaves an unclaimed ID; a later edit may reuse it.
            name = id + '.' + createHash('sha256').update(body).digest('hex') + '.md';
            if (!fixed(join(root, 'catalog', name), body))
                throw Error('Immutable artifact collision');
        }
        const ref = `${prefix}/catalog/${name}`;
        const totalMsgs = entries.reduce((s, e) => s + e.count, 0);
        const ptrLine = label({ cue: `Archive catalog (${entries.length} spans)`, count: totalMsgs, ref });
        return { text: `<penro_directory>\n${ptrLine}\n</penro_directory>`, depth: 1 };
    }
    return {
        text: entries.length
            ? '<penro_directory>\n' + entries.map(label).join('\n') + '\n</penro_directory>'
            : '',
        depth: 0,
    };
}
