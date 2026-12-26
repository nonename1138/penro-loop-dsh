import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { textBlocks } from "../src/content.js";
import { groupMessages, isComplete } from "../src/messages.js";
import { Storage } from "../src/storage.js";
import { DshEventIndex, DshIdentityError } from "./dsh-identity.js";
const hash = (s) => createHash('sha256').update(s).digest('hex');
const nativeKinds = new Set(['compact-checkpoint', 'compaction', 'spine-checkpoint']);
const outputName = /^t\d{2,16}\.(?:txt|json|jsonl)$/;
const stat = (file) => lstatSync(file, { throwIfNoEntry: false });
function ownerName(name) {
    return typeof name === 'string' && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,199}$/.test(name) && !name.endsWith('.') &&
        !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name);
}
function ensureDirectory(path) {
    if (!stat(path))
        mkdirSync(path, { recursive: true, mode: 0o700 });
    if (!stat(path)?.isDirectory())
        throw Error('Expected a private Penro directory');
}
/** Each path component below the configured storage root must be private and real. */
function readLocal(directory, folder, name) {
    if (!stat(directory)?.isDirectory() || !stat(join(directory, folder))?.isDirectory())
        return;
    const path = join(directory, folder, name), entry = stat(path);
    if (!entry?.isFile() || entry.nlink !== 1)
        return;
    return readFileSync(path);
}
/** Publish a complete file without replacing an existing child file, even on retry. */
function publish(directory, folder, name, data) {
    ensureDirectory(directory);
    const parent = join(directory, folder);
    ensureDirectory(parent);
    const target = join(parent, name);
    if (stat(target)) {
        if (readLocal(directory, folder, name)?.equals(data))
            return;
        throw Error('Conflicting Penro fork file. The existing file was preserved.');
    }
    const temp = join(parent, `.${randomUUID()}.tmp`);
    const fd = openSync(temp, 'wx', 0o600);
    try {
        try {
            writeFileSync(fd, data);
            fsyncSync(fd);
        }
        finally {
            closeSync(fd);
        }
        linkSync(temp, target);
    }
    finally {
        unlinkSync(temp);
    }
}
/** The owner is only a locator. A matching receipt and file digest are required. */
export function outputHint(directory, file) {
    const owner = basename(directory), name = basename(file);
    if (!ownerName(owner) || !outputName.test(name) || resolve(file) !== resolve(directory, 'tool-out', name))
        throw Error('Invalid Penro transfer reference');
    return `\n[penro-owner ${owner}]\npenro_context read id=${name}`;
}
// Only the adapter can register a pending offload. Never grant access based on a
// footer found in a message, since arbitrary tools can print one verbatim.
const pending = new Map();
export function rememberOutput(directory, callId, file, preview) {
    if (!callId || !preview.endsWith(outputHint(directory, file)))
        return;
    const id = basename(file), data = readLocal(directory, 'tool-out', id);
    if (!data)
        return;
    if (pending.size >= 1024)
        pending.delete(pending.keys().next().value);
    pending.set(JSON.stringify([directory, callId]), { id, digest: hash(data), preview: hash(preview) });
}
function toolReceipt(event) {
    if (event.type !== 'tool/result' || event.surfaceOp !== 'append')
        return;
    const m = event.data?.message;
    if (m?.role !== 'tool' || typeof m.id !== 'string' || !m.id || !m.toolCallId ||
        m.source?.kind !== 'tool' || m.source.callId !== m.toolCallId)
        return;
    const text = textBlocks(m.content);
    const match = /\n\[penro-owner ([^\s\]]+)\]\npenro_context read id=(\S+)$/.exec(text);
    if (!match || !ownerName(match[1]) || !outputName.test(match[2]))
        return;
    const key = hash(JSON.stringify([event.seq, m.id, m.toolCallId, m.isError === true, text]));
    return { owner: match[1], id: match[2], preview: hash(text), key };
}
/** Bind the immutable DSH result to the file the adapter actually published. */
export function bindOutput(directory, event) {
    if (event.type !== 'tool/result' || event.surfaceOp !== 'append')
        return;
    const key = JSON.stringify([directory, event.data?.message?.toolCallId]);
    const saved = pending.get(key);
    if (!saved)
        return;
    pending.delete(key);
    const ref = toolReceipt(event);
    if (!ref || basename(directory) !== ref.owner || ref.id !== saved.id || ref.preview !== saved.preview)
        return;
    publish(directory, 'dsh-references', ref.key, Buffer.from(saved.digest));
}
function inheritOutput(directory, parent, event, inherited) {
    const ref = toolReceipt(event);
    if (!ref)
        return;
    if (!inherited && ref.owner !== basename(directory))
        return;
    const reserved = join(directory, 'tool-out', ref.id);
    if (stat(reserved)?.isDirectory())
        return;
    // Retry after an interruption between transferring a file and journaling the
    // seed. A verified local copy is sufficient, even if the parent is now gone.
    const local = readLocal(directory, 'dsh-references', ref.key);
    if (local) {
        const data = readLocal(directory, 'tool-out', ref.id);
        if (data && hash(data) === local.toString())
            return;
    }
    // A fork of a fork may have a local verified copy even if the original owner
    // was removed. DSH copies the event unchanged, including its original seq.
    for (const owner of new Set(inherited ? [parent, ref.owner] : [])) {
        if (!ownerName(owner) || owner.toLowerCase() === basename(directory).toLowerCase())
            continue;
        const source = join(dirname(directory), owner);
        const digest = readLocal(source, 'dsh-references', ref.key);
        if (!digest || digest.length !== 64)
            continue;
        const data = readLocal(source, 'tool-out', ref.id);
        if (!data || hash(data) !== digest.toString())
            continue;
        publish(directory, 'tool-out', ref.id, data);
        publish(directory, 'dsh-references', ref.key, digest);
        return;
    }
    // Keep a missing inherited name unavailable. Otherwise the next local offload
    // could reuse it and an old reference would silently return unrelated text.
    ensureDirectory(join(directory, 'tool-out'));
    if (stat(reserved))
        throw Error('Unverified child tool output. Existing data preserved.');
    mkdirSync(reserved, { mode: 0o700 });
}
function summaryBody(content) {
    const text = textBlocks(content);
    const wrapped = /^<penro_summary [^>]+>\n([\s\S]*?)\n<\/penro_summary>$/.exec(text);
    if (!wrapped)
        return text;
    // Drop *only* the generated directory. The escaped body may itself quote tags.
    return wrapped[1].replace(/\n<penro_directory>\n[\s\S]*\n<\/penro_directory>$/, '')
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}
/** rc.2 may trim the middle of a tool result before summarizing. Follow only
 * the exact compaction/prune pair for the same call, never arbitrary edits. */
function beforePruning(events, event) {
    while (event.type === 'tool/result' && event.surfaceOp?.op === 'replace') {
        const seq = event.surfaceOp.startSeq, price = events[event.seq - 1];
        if (price?.type !== 'compaction/prune' || !Number.isSafeInteger(seq) || seq < 0 || seq >= event.seq ||
            event.surfaceOp.endSeq !== seq || event.sourceEventSeqs?.length !== 1 || event.sourceEventSeqs[0] !== seq ||
            price.data.shadowedSeqs?.length !== 1 || price.data.shadowedSeqs[0] !== seq)
            break;
        const original = events[seq], result = event.data.message;
        if (original.type !== 'tool/result' || original.data.message.id !== result.id ||
            original.data.message.toolCallId !== result.toolCallId)
            break;
        event = original;
    }
    return event;
}
/** Rebuild a fresh local graph from the child's accepted DSH log alone. No parent
 * journal is opened, even read-only (opening Storage can repair the journal). */
function rebuild(events, session, translate) {
    const state = { session: String(session.id), nextId: 1, nodes: {}, base: [], edits: [] };
    const index = new DshEventIndex();
    for (const event of events)
        index.record(event);
    if (index.bad)
        throw new DshIdentityError();
    const summaries = new Map();
    const nativeKeys = new Set();
    const penroIds = new Map();
    for (const event of events) {
        if (event.type !== 'user/message' || event.data?.source?.kind !== 'penro-loop')
            continue;
        const id = event.data.source.replacementId;
        if (id === undefined)
            continue;
        if (typeof id !== 'string' || !/^x\d{6,12}$/.test(id))
            throw Error('Invalid Penro summary ID');
        penroIds.set(event.seq, id);
        state.nextId = Math.max(state.nextId, Number(id.slice(1)) + 1);
    }
    const next = (kind) => kind + String(state.nextId++).padStart(6, '0');
    for (const event of events) {
        if (event.type !== 'user/message')
            continue;
        const msg = event.data, source = msg?.source;
        const id = penroIds.get(event.seq);
        const native = nativeKinds.has(source?.kind) && event.surfaceOp?.op === 'replace';
        const deleted = source?.kind === 'penro-loop' && source.isDeleted === true;
        if (!id && !native && !deleted)
            continue;
        const sources = [];
        let raw = [];
        const flush = () => {
            for (const messages of groupMessages(raw)) {
                const key = next('r');
                state.nodes[key] = { id: key, messages, sources: [], complete: isComplete(messages) };
                sources.push(key);
            }
            raw = [];
        };
        const op = event.surfaceOp;
        if (op?.op === 'replace') {
            // DSH checkpoints cite compaction/start and compaction/summary in addition
            // to the replaced nodes. Only message events can supply original content.
            const refs = event.sourceEventSeqs;
            if (!Array.isArray(refs) || !refs.includes(op.startSeq) || !refs.includes(op.endSeq))
                throw Error('Missing DSH replacement sources');
            for (const seq of new Set(refs)) {
                if (!Number.isSafeInteger(seq) || seq < 0 || seq >= event.seq)
                    throw Error('Invalid DSH replacement source');
                const nested = summaries.get(seq);
                if (nested) {
                    flush();
                    sources.push(nested);
                    continue;
                }
                const prior = beforePruning(events, events[seq]);
                if (!['user/message', 'assistant/message', 'tool/result'].includes(prior.type))
                    continue;
                const message = prior.type === 'user/message' ? prior.data : prior.data.message;
                if (message.source?.kind === 'penro-loop')
                    continue;
                const translated = translate(message, index.bySeq.get(prior.seq));
                if (translated)
                    raw.push(translated);
            }
            flush();
        }
        if (deleted)
            continue;
        const key = id ?? next('x');
        if (state.nodes[key])
            throw Error('Ambiguous Penro summary ID');
        const hostKey = native ? String(source.compactionId ?? msg.id) : undefined;
        if (hostKey) {
            if (nativeKeys.has(hostKey))
                throw Error('Ambiguous DSH checkpoint');
            nativeKeys.add(hostKey);
        }
        state.nodes[key] = { id: key, text: native ? textBlocks(msg.content) : summaryBody(msg.content), sources,
            complete: true, hostKey };
        summaries.set(event.seq, key);
    }
    if (!Object.keys(state.nodes).length)
        return;
    for (const seq of session.surface.nodes) {
        const id = summaries.get(seq);
        if (id)
            state.base.push(id);
    }
    // The normal first sync adds only currently visible raw groups. Historical
    // groups above remain reachable by ID without reapplying a parent's edits.
    return state;
}
/** Run once before constructing the session's PenroLoop. Handles both a DSH
 * fork and restoring a session after reinstall without a local journal. */
export function prepareInheritance(session, directory, translate) {
    const file = join(directory, 'history.jsonl');
    if (stat(directory) && !stat(directory)?.isDirectory())
        throw Error('Invalid Penro session directory');
    const journal = stat(file);
    if (journal && (!journal.isFile() || journal.nlink !== 1))
        throw Error('Invalid Penro session journal');
    const seeded = session.header?.isSeeded;
    if (seeded && (!ownerName(session.id) || basename(directory) !== session.id ||
        session.id.toLowerCase() === String(session.header.parentSession ?? '').toLowerCase()))
        throw Error('Invalid fork target');
    if (journal?.size) {
        // A crash can leave a partial *first* transaction. Let the usual storage
        // reader decide whether a non-LF tail is complete before skipping the seed.
        const last = Buffer.alloc(1), fd = openSync(file, 'r');
        try {
            readSync(fd, last, 0, 1, journal.size - 1);
        }
        finally {
            closeSync(fd);
        }
        if (last[0] === 10)
            return;
        new Storage(directory);
        if (stat(file)?.size)
            return;
    }
    const cut = seeded ? session.inheritedEventCount : 0;
    if (!Number.isSafeInteger(cut) || cut < 0)
        throw Error('Invalid DSH inherited boundary');
    const snapshot = session.snapshotEvents?.() ??
        (typeof session.eventAt === 'function' ? Array.from({ length: session.seq }, (_, i) => session.eventAt(i)) : []);
    // A seed without its child marker proves only [0, cut). Never infer that the
    // remaining records belong to this child just because a snapshot has them.
    const marker = snapshot[cut];
    const events = !seeded || (marker?.type === 'session/end-seed' && marker.data?.inherited === true)
        ? snapshot : snapshot.slice(0, cut);
    if (cut > events.length || events.some((e, i) => !e || e.seq !== i))
        throw Error('Invalid DSH event prefix');
    if (!events.length)
        return;
    const seed = rebuild(events, session, translate);
    // Child-owned and ordinary (not forked) events can reserve lost file names
    // after reinstall, but never authorize an import from another session.
    for (let i = 0; i < events.length; i++) {
        if (events[i].type === 'tool/result')
            inheritOutput(directory, session.header?.parentSession, events[i], i < cut);
    }
    if (seed) {
        const storage = new Storage(directory);
        // An empty local store is also the (empty) version history. seed publishes
        // facts, the new version, and the active head together as one journal batch.
        storage.seed(seed, storage);
    }
}
