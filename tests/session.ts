import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
// Inspect actual string values in JSON-shaped test results, without JSON path escaping.
export function containsText(value: unknown, needle: string): boolean {
  if (typeof value === 'string') return value.includes(needle);
  return !!value && typeof value === 'object' && Object.values(value).some(v => containsText(v, needle));
}

export function session(t: TestContext) {
  const workspace = mkdtempSync(join(process.cwd(), '.test-'));
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  return { session: 'one', workspace, directory: join(workspace, 'agent', '.penro', 'one') };
}
