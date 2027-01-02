const id = { type: 'string', pattern: '^[rx][0-9]{6,}$' };
const string = { type: 'string', minLength: 1 };
export const nullable = (inner: Record<string, unknown>, description?: string) => ({
  anyOf: [inner, { type: 'null' }],
  ...(description ? { description } : {}),
});
function object(properties: Record<string, unknown>, required: string[]) {
  return { type: 'object', properties, required, additionalProperties: false };
}
const correctionFields = {
  correction: nullable(
    { type: 'boolean' },
    'Omit or use null unless experimental preset. True appends a factual correction to one summary at the tail.',
  ),
  override: nullable(
    { type: 'boolean' },
    'Omit or use null unless experimental preset. True permits a non-shrinking in-place summary rewrite.',
  ),
};
function schema() {
  const fields = {
    start_id: id,
    end_id: nullable(id),
    text: nullable(string),
    ...correctionFields,
  };
  return object(
    {
      action: { type: 'string', enum: ['find', 'replace'] },
      queries: nullable(
        { type: 'array', maxItems: 8, items: string },
        'For action="find" only. Supply 1–8 literals; omit or use null when replacing.',
      ),
      changes: nullable(
        { type: 'array', items: object(fields, ['start_id', 'text']) },
        'For action="replace" only. Supply nonempty changes; omit or use null when finding.',
      ),
    },
    ['action'],
  );
}
/** Strict providers may fill the unused direction with null (or an empty array). */
export function isEmptyDirectionalField(value: unknown): boolean {
  return value === undefined || value === null || (Array.isArray(value) && value.length === 0);
}
export const tool = {
  description:
    'Find current complete groups by 1–8 literal queries. Replace disjoint completed ranges with compact effective-state text, or text: null to delete. Omit or use null for unused queries/changes and end_id for one group. Omit or use null for unused correction/override. To fold non-adjacent summaries, pass text: null on the earlier summary and reconciled text on the later span in the same call. Originals indexed in <=2K-token spans in history.txt via <penro_directory>. Call alone; success leaves a receipt.',
  schema: schema(),
};
