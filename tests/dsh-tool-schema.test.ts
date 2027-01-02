/*! Modified in the independent DSH Desktop edition. See NOTICE and docs/MODIFICATIONS.md. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { dshToolParameters } from '../integrations/dsh-tool-schema.ts';
import { dshToolActions, dshToolPresets } from '../integrations/dsh-tool-validation.ts';
import { createDshPlugin } from '../integrations/dsh.ts';
import { tool } from '../src/tool.ts';

test('registered DSH parameters use only the supported PTC vocabulary, including nested nullable edits', () => {
  let parameters: unknown;
  createDshPlugin().apply({
    on() {}, systemPrompt: { section() {} }, commands: { register() {} },
    tools: { register(definition: { name: string; parameters: unknown }) {
      if (definition.name === 'penro_context') parameters = definition.parameters;
    } },
  });
  assert.deepEqual(parameters, dshToolParameters);
  // A single unsupported nested keyword causes the entire PTC input to become unknown.
  const shape = JSON.parse(JSON.stringify(parameters, (k, v) => k === 'description' ? undefined : v));
  const maybe = (inner: unknown) => ({ oneOf: [inner, { type: 'null' }] });
  const string = { type: 'string' }, flag = { type: 'boolean' };
  assert.deepEqual(shape, {
    type: 'object', required: ['action'], additionalProperties: false,
    properties: {
      action: { type: 'string', enum: dshToolActions },
      queries: maybe({ type: 'array', items: string }),
      changes: maybe({ type: 'array', items: {
        type: 'object', required: ['start_id', 'text'], additionalProperties: false,
        properties: {
          start_id: string, end_id: maybe(string), text: maybe(string),
          correction: maybe(flag), override: maybe(flag),
        },
      } }),
      id: maybe(string), offset: maybe({ type: 'integer' }),
      preset: maybe({ type: 'string', enum: dshToolPresets }), panel: maybe(flag),
    },
  });
});

test('DSH schema adaptation leaves other host declarations intact', () => {
  const core = JSON.parse(JSON.stringify(tool.schema.properties));
  assert.deepEqual(core.action.enum, ['find', 'replace']);
  assert.equal(core.queries.anyOf[0].maxItems, 8);
  assert.equal(core.queries.anyOf[0].items.minLength, 1);
  assert.equal(core.changes.anyOf[0].items.properties.start_id.pattern, '^[rx][0-9]{6,}$');
});
