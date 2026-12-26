/** Preserve each host message and actual order; never gather separated fragments. */
export function messageSlices(message) {
    return [message];
}
export function messageIdentity(message) {
    return JSON.stringify([message.id, '']);
}
/** A selectable tool block is the smallest contiguous span closing every call it contains. */
export function groupMessages(messages, consumedCalls = new Set()) {
    const groups = [];
    let block = [];
    const open = new Set();
    for (const message of messages) {
        if (!block.length && !message.calls?.length) {
            groups.push([message]);
            continue;
        }
        block.push(message);
        for (const call of message.calls ?? [])
            if (!consumedCalls.has(call))
                open.add(call);
        const results = message.resultContents
            ? Object.keys(message.resultContents)
            : message.resultFor
                ? [message.resultFor]
                : [];
        for (const result of results)
            open.delete(result);
        if (!open.size) {
            groups.push(block);
            block = [];
        }
    }
    if (block.length)
        groups.push(block);
    return groups;
}
export function isComplete(messages) {
    const open = new Set();
    for (const message of messages) {
        for (const call of message.calls ?? []) {
            if (open.has(call))
                return false;
            open.add(call);
        }
        const results = message.resultContents
            ? Object.keys(message.resultContents)
            : message.resultFor
                ? [message.resultFor]
                : [];
        for (const result of results)
            if (!open.delete(result))
                return false;
    }
    return open.size === 0;
}
/** Accepted replacements remain in force when the host retains only some sources. */
export function applyEdit(current, edit) {
    if (edit.insertAfter && edit.replacement) {
        const anchor = current.indexOf(edit.sources[0]);
        return anchor < 0 ? current : current.toSpliced(anchor + 1, 0, edit.replacement);
    }
    const sources = new Set(edit.sources);
    const remaining = [];
    let insertion = -1;
    for (const id of current) {
        if (sources.has(id)) {
            if (insertion < 0)
                insertion = remaining.length;
        }
        else
            remaining.push(id);
    }
    if (insertion < 0)
        return current;
    if (edit.replacement)
        remaining.splice(insertion, 0, edit.replacement);
    return remaining;
}
/** Replay accepted replacements on the supplied host list. */
export function currentIds(state) {
    return state.edits.reduce(applyEdit, [...state.base]);
}
export function selectRange(current, start, end) {
    const first = current.indexOf(start);
    const last = end === '@end' ? current.length - 1 : current.indexOf(end);
    const missing = [
        ...(first < 0 ? [`start_id=${JSON.stringify(start)}`] : []),
        ...(last < 0 && end !== '@end' ? [`end_id=${JSON.stringify(end)}`] : []),
    ];
    if (missing.length) {
        throw new Error(`Not in the current message list: ${missing.join(', ')}. Use find again and choose current IDs; IDs that remain only in history are not selectable.`);
    }
    if (last < first) {
        throw new Error(`end_id=${JSON.stringify(end)} comes before start_id=${JSON.stringify(start)} in current representation order. Choose the start before or at the end.`);
    }
    return current.slice(first, last + 1);
}
/** Resolve source references for readers without changing the current list. */
export function sourceMessages(state, id) {
    const original = state.nodes[id];
    if (!original)
        throw new Error(`Unknown message node: ${id}`);
    if (original.messages)
        return original.messages;
    // The version DAG may be much deeper than the interpreter stack. Keep the
    // original left-to-right stream (including multiplicity from distinct paths).
    const result = [], pending = [id];
    while (pending.length) {
        const key = pending.pop(), node = state.nodes[key];
        if (!node)
            throw new Error(`Unknown message node: ${key}`);
        if (node.messages)
            for (const message of node.messages)
                result.push(message);
        else
            for (let i = node.sources.length - 1; i >= 0; i--)
                pending.push(node.sources[i]);
    }
    return result;
}
