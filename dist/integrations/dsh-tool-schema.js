/*! Modified in the independent DSH Desktop edition. See NOTICE and docs/MODIFICATIONS.md. */
import { tool } from "../src/tool.js";
import { dshToolActions, dshToolPresets } from "./dsh-tool-validation.js";
function dshField(field) {
    const { anyOf, pattern: _pattern, minLength: _length, maxItems: _count, ...result } = field;
    if (Array.isArray(anyOf))
        result.oneOf = anyOf.map(dshField);
    if (field.items)
        result.items = dshField(field.items);
    if (field.properties)
        result.properties = dshProperties(field.properties);
    return result;
}
function dshProperties(fields) {
    return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, dshField(field)]));
}
const nullable = (field, description) => ({
    oneOf: [field, { type: 'null' }], description,
});
export const dshToolParameters = {
    ...tool.schema,
    properties: {
        ...dshProperties(tool.schema.properties),
        action: { type: 'string', enum: dshToolActions },
        id: nullable({ type: 'string' }, 'Use an offload filename for read or a group ID for recover. Otherwise omit or use null.'),
        offset: nullable({ type: 'integer' }, 'Optional nonnegative read/recover offset. Otherwise omit or use null.'),
        preset: nullable({ type: 'string', enum: dshToolPresets }, 'Required for preset. Otherwise omit or use null.'),
        panel: nullable({ type: 'boolean' }, 'Required for panel. Otherwise omit or use null.'),
    },
};
