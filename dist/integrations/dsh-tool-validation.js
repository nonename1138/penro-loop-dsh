/*! Modified in the independent DSH Desktop edition (v1.2.0). See NOTICE and docs/MODIFICATIONS.md. */
// Host tool calls need not pass through JSON-schema validation (notably nested
// program calls). Validate a detached per-action envelope before opening any
// session files. Host-dependent edit checks still belong to Runtime.
const fields = {
    find: ['queries'], replace: ['changes'], status: [], read: ['id', 'offset'],
    recover: ['id', 'offset'], preset: ['preset'], freeze: [], unfreeze: [], panel: ['panel'],
};
export const dshToolActions = Object.keys(fields);
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const bad = (detail) => { throw new TypeError('Invalid penro_context arguments: ' + detail); };
const changeFields = ['start_id', 'end_id', 'text', 'override', 'correction'];
// JSON tool inputs can be retained by a host across awaits; never read the
// host-owned container again after validation. No preset or call-ID decisions here.
export function checkedDshToolArgs(value) {
    if (!object(value) || !Object.hasOwn(value, 'action') ||
        typeof value.action !== 'string' || !Object.hasOwn(fields, value.action))
        return bad('unknown action');
    const action = value.action, allowed = fields[action];
    if (Object.keys(value).some(k => k !== 'action' && !allowed.includes(k)))
        return bad('unexpected field for ' + action + '; use only ' + ['action', ...allowed].join(', '));
    const input = { action };
    for (const k of allowed)
        if (Object.hasOwn(value, k))
            input[k] = value[k];
    switch (action) {
        case 'find': {
            const q = input.queries;
            if (!Array.isArray(q) || !q.length || q.length > 8)
                return bad('supply 1–8 nonempty literal queries');
            const queries = [...q];
            if (queries.some(v => typeof v !== 'string' || !v.trim()))
                return bad('supply 1–8 nonempty literal queries');
            input.queries = queries;
            break;
        }
        case 'replace':
            if (!Array.isArray(input.changes) || !input.changes.length)
                return bad('supply a nonempty changes array');
            input.changes = Array.from(input.changes, raw => {
                if (!object(raw) || Object.keys(raw).some(k => !changeFields.includes(k)))
                    return bad('invalid change fields');
                const ch = { ...raw };
                if (typeof ch.start_id !== 'string' || !ch.start_id ||
                    (ch.end_id !== undefined && typeof ch.end_id !== 'string') ||
                    (ch.text !== null && (typeof ch.text !== 'string' || !ch.text.trim())) ||
                    (ch.override !== undefined && typeof ch.override !== 'boolean') ||
                    (ch.correction !== undefined && typeof ch.correction !== 'boolean'))
                    return bad('invalid change fields');
                // Address resolution, frozen mode, correction eligibility and receipt
                // replay remain centralized in the existing edit path.
                return ch;
            });
            break;
        case 'read':
        case 'recover':
            if (typeof input.id !== 'string' || !(action === 'recover'
                ? /^[rx]\d{6,16}$/ : /^t\d{2,16}\.(?:txt|jsonl?)$/).test(input.id))
                throw new TypeError(action === 'recover' ? 'Invalid group ID' : 'Invalid offload filename');
            if (input.offset !== undefined && (typeof input.offset !== 'number' ||
                !Number.isSafeInteger(input.offset) || input.offset < 0))
                throw new TypeError('Invalid offset');
            break;
        case 'preset':
            if (typeof input.preset !== 'string' || !['latest', 'paper-v1', 'experimental'].includes(input.preset))
                return bad('unknown preset');
            break;
        case 'panel':
            if (typeof input.panel !== 'boolean')
                return bad('panel must be boolean');
            break;
    }
    return input;
}
