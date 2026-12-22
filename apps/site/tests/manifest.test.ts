import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { manifestNotes } from '../src/data/manifest-notes';
import { buildSchemaRows, readSchema, validateManifest } from '../scripts/lib/manifest';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(here, '../../../schemas/theme.schema.json');

const validManifest = {
  schemaVersion: 1,
  id: 'my-theme',
  name: { zh: '我的主题', en: 'My Theme' },
  description: { zh: '一句话。', en: 'One line.' },
  version: '0.1.0',
  author: 'Test',
  license: 'MIT',
  entry: 'index.html',
  preview: 'preview.png',
  order: 10,
  minAppVersion: '0.1.0',
  tags: ['custom', 'light'],
};

describe('theme manifest validation', () => {
  const schema = readSchema(schemaPath);

  it('accepts a valid manifest', () => {
    expect(validateManifest(validManifest, schema)).toEqual([]);
  });

  it('rejects unknown fields, invalid ids and bad tags', () => {
    const errors = validateManifest(
      {
        ...validManifest,
        id: 'Bad Id',
        extra: true,
        tags: ['ok'],
      },
      schema,
    );
    expect(errors.join('\n')).toContain('unknown property "extra"');
    expect(errors.join('\n')).toContain('must match');
    expect(errors.join('\n')).toContain('at least 2 item(s)');
  });

  it('builds the reference table from schema and notes', () => {
    const rows = buildSchemaRows(schema, manifestNotes);
    expect(rows.map((row) => row.name)).toEqual(Object.keys(schema.properties));
    expect(rows.find((row) => row.name === 'id')?.required).toBe(true);
    expect(rows.find((row) => row.name === 'featured')?.required).toBe(false);
    expect(rows.every((row) => row.note.zh.length > 0 && row.note.en.length > 0)).toBe(true);
    expect(rows.every((row) => row.constraint.zh.length > 0 && row.constraint.en.length > 0)).toBe(true);
  });
});
