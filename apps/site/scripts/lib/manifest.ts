import fs from 'node:fs';
import path from 'node:path';
import type { Lang, LocalizedText, SchemaRow, ThemeManifest } from '../../src/types';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export class BuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuildError';
  }
}

export interface SchemaNode {
  $ref?: string;
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, SchemaNode>;
  required?: string[];
  additionalProperties?: boolean | SchemaNode;
  items?: SchemaNode;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  $defs?: Record<string, SchemaNode>;
  [key: string]: unknown;
}

export interface ThemeSchema extends SchemaNode {
  properties: Record<string, SchemaNode>;
  $defs?: Record<string, SchemaNode>;
}

export interface LoadedTheme {
  id: string;
  order: number;
  featured: boolean;
  name: LocalizedText;
  description: LocalizedText;
  version: string;
  author: string;
  license: string;
  entry: string;
  preview: string;
  minAppVersion: string;
  tags: string[];
  previewWidth: number;
  previewHeight: number;
  previewFile: string;
  manifest: ThemeManifest;
}

const NON_THEME_DIRS = new Set(['node_modules', 'src', 'public', 'dist', '.build']);

interface LoadedThemes {
  schema: ThemeSchema;
  themes: LoadedTheme[];
  defaultThemeId: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveRef(node: SchemaNode, schema: ThemeSchema): SchemaNode {
  let current: SchemaNode = node;
  const seen = new Set<string>();
  while (typeof current.$ref === 'string') {
    const ref = current.$ref;
    if (seen.has(ref)) throw new BuildError(`Circular schema $ref: ${ref}`);
    seen.add(ref);
    if (!ref.startsWith('#/')) {
      throw new BuildError(`Unsupported schema $ref: ${ref} (only local #/ refs are supported)`);
    }
    const segments = ref.slice(2).split('/');
    let target: unknown = schema;
    for (const key of segments) {
      if (!isPlainObject(target)) {
        target = undefined;
        break;
      }
      target = target[key];
    }
    if (!isPlainObject(target)) throw new BuildError(`Unresolved schema $ref: ${ref}`);
    current = target as SchemaNode;
  }
  return current;
}

function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return false;
  }
}

function validateValue(
  value: unknown,
  rawNode: SchemaNode,
  rootSchema: ThemeSchema,
  pointer: string,
  errors: string[],
): void {
  const node = resolveRef(rawNode, rootSchema);

  if (node.const !== undefined) {
    if (JSON.stringify(value) !== JSON.stringify(node.const)) {
      errors.push(`${pointer}: must equal ${JSON.stringify(node.const)}`);
    }
    return;
  }

  if (
    node.enum &&
    !node.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))
  ) {
    errors.push(`${pointer}: must be one of ${JSON.stringify(node.enum)}`);
    return;
  }

  if (node.type) {
    const allowed = Array.isArray(node.type) ? node.type : [node.type];
    if (!allowed.some((type) => typeMatches(value, type))) {
      const actual = Array.isArray(value) ? 'array' : typeof value;
      errors.push(`${pointer}: expected ${allowed.join(' | ')}, got ${actual}`);
      return;
    }
  }

  if (typeof value === 'string') {
    const length = Array.from(value).length;
    if (node.minLength !== undefined && length < node.minLength) {
      errors.push(`${pointer}: must be at least ${node.minLength} character(s)`);
    }
    if (node.maxLength !== undefined && length > node.maxLength) {
      errors.push(`${pointer}: must be at most ${node.maxLength} character(s)`);
    }
    if (node.pattern !== undefined && !new RegExp(node.pattern, 'u').test(value)) {
      errors.push(`${pointer}: must match ${node.pattern}`);
    }
  }

  if (typeof value === 'number') {
    if (node.minimum !== undefined && value < node.minimum) {
      errors.push(`${pointer}: must be >= ${node.minimum}`);
    }
    if (node.maximum !== undefined && value > node.maximum) {
      errors.push(`${pointer}: must be <= ${node.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (node.minItems !== undefined && value.length < node.minItems) {
      errors.push(`${pointer}: must contain at least ${node.minItems} item(s)`);
    }
    if (node.maxItems !== undefined && value.length > node.maxItems) {
      errors.push(`${pointer}: must contain at most ${node.maxItems} item(s)`);
    }
    if (
      node.uniqueItems &&
      new Set(value.map((item) => JSON.stringify(item))).size !== value.length
    ) {
      errors.push(`${pointer}: items must be unique`);
    }
    if (node.items) {
      value.forEach((item, index) => {
        validateValue(item, node.items as SchemaNode, rootSchema, `${pointer}[${index}]`, errors);
      });
    }
  }

  if (isPlainObject(value)) {
    const properties = node.properties ?? {};
    const required = new Set(node.required ?? []);
    for (const key of required) {
      if (!Object.hasOwn(value, key)) {
        errors.push(`${pointer}: missing required property "${key}"`);
      }
    }
    if (node.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(properties, key)) {
          errors.push(`${pointer}: unknown property "${key}"`);
        }
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if (Object.hasOwn(properties, key)) {
        validateValue(child, properties[key] as SchemaNode, rootSchema, `${pointer}.${key}`, errors);
      }
    }
  }
}

export function validateManifest(manifest: unknown, schema: ThemeSchema): string[] {
  const errors: string[] = [];
  validateValue(manifest, schema, schema, 'manifest', errors);
  return errors;
}

export function readPngInfo(filePath: string): { width: number; height: number } | null {
  let buffer: Buffer;
  try {
    buffer = fs.readFileSync(filePath);
  } catch {
    return null;
  }
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

export function readSchema(schemaPath: string): ThemeSchema {
  let raw: string;
  try {
    raw = fs.readFileSync(schemaPath, 'utf8');
  } catch {
    throw new BuildError(`Missing theme schema: ${schemaPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BuildError(`Invalid JSON in ${schemaPath}: ${message}`);
  }
  if (!isPlainObject(parsed) || !isPlainObject(parsed.properties)) {
    throw new BuildError(`Theme schema has no top-level properties: ${schemaPath}`);
  }
  return parsed as unknown as ThemeSchema;
}

export function loadThemes({
  themesDir,
  schemaPath,
}: {
  themesDir: string;
  schemaPath: string;
}): LoadedThemes {
  const schema = readSchema(schemaPath);
  if (!fs.existsSync(themesDir)) {
    throw new BuildError(`Themes directory not found: ${themesDir}`);
  }

  const dirs = fs
    .readdirSync(themesDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith('.') &&
        !NON_THEME_DIRS.has(entry.name),
    )
    .map((entry) => entry.name)
    .sort();

  if (dirs.length === 0) {
    throw new BuildError(`No theme directories found in ${themesDir}`);
  }

  const errors: string[] = [];
  const themes: LoadedTheme[] = [];

  for (const dirName of dirs) {
    const dirPath = path.join(themesDir, dirName);
    const manifestPath = path.join(dirPath, 'manifest.json');
    const label = `themes/${dirName}`;

    if (!fs.existsSync(manifestPath)) {
      errors.push(`${label}: missing manifest.json`);
      continue;
    }

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${label}/manifest.json: invalid JSON (${message})`);
      continue;
    }

    const manifestErrors = validateManifest(rawManifest, schema);
    for (const message of manifestErrors) errors.push(`${label}/manifest.json ${message}`);
    if (manifestErrors.length > 0) continue;

    const manifest = rawManifest as ThemeManifest;

    if (manifest.id !== dirName) {
      errors.push(`${label}: manifest id "${manifest.id}" must equal directory name "${dirName}"`);
    }

    const entryPath = path.join(dirPath, manifest.entry);
    const sharedEntryPath = path.join(themesDir, manifest.entry);
    const perThemeEntry = fs.existsSync(entryPath) && fs.statSync(entryPath).isFile();
    // Built-in themes are React/Vite source projects under `themes/<id>/` that share the
    // single Vite entry at `themes/index.html`; custom/static themes ship their own file.
    const sharedEntry =
      fs.existsSync(sharedEntryPath) &&
      fs.statSync(sharedEntryPath).isFile() &&
      fs.existsSync(path.join(dirPath, 'theme.tsx'));
    if (!perThemeEntry && !sharedEntry) {
      errors.push(`${label}: missing entry file ${manifest.entry}`);
    } else if (perThemeEntry && fs.statSync(entryPath).size === 0) {
      errors.push(`${label}: ${manifest.entry} is empty`);
    }

    const previewPath = path.join(dirPath, manifest.preview);
    const preview = readPngInfo(previewPath);
    if (!preview) {
      errors.push(`${label}: ${manifest.preview} is missing or not a valid PNG`);
    }

    if (errors.length > 0 && preview === null) continue;
    if (preview === null) continue;

    themes.push({
      id: manifest.id,
      order: manifest.order,
      featured: manifest.featured === true,
      name: manifest.name,
      description: manifest.description,
      version: manifest.version,
      author: manifest.author,
      license: manifest.license,
      entry: manifest.entry,
      preview: manifest.preview,
      minAppVersion: manifest.minAppVersion,
      tags: manifest.tags,
      previewWidth: preview.width,
      previewHeight: preview.height,
      previewFile: previewPath,
      manifest,
    });
  }

  if (errors.length > 0) {
    throw new BuildError(`Theme validation failed:\n  - ${errors.join('\n  - ')}`);
  }

  if (new Set(themes.map((theme) => theme.id)).size !== themes.length) {
    throw new BuildError('Duplicate theme ids found');
  }

  themes.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

  const featured = themes.filter((theme) => theme.featured);
  if (featured.length > 1) {
    console.warn(
      `Warning: multiple themes are marked featured (${featured.map((theme) => theme.id).join(', ')}); using "${featured[0]?.id}" as the default.`,
    );
  }

  const defaultTheme = featured[0] ?? themes[0];
  if (!defaultTheme) throw new BuildError('No valid themes found');

  return { schema, themes, defaultThemeId: defaultTheme.id };
}

export function validatePromptAgainstSchema(
  markdown: string,
  schema: ThemeSchema,
  notes: Record<string, LocalizedText>,
  sourceLabel = 'src/content/theme-prompt.md',
): string[] {
  const errors: string[] = [];
  const fields = Object.keys(schema.properties);
  for (const field of fields) {
    const note = notes[field];
    if (!note) {
      errors.push(`src/data/manifest-notes.ts is missing a note for schema field "${field}"`);
    } else {
      for (const lang of ['zh', 'en'] as const) {
        if (!note[lang]?.trim()) {
          errors.push(
            `src/data/manifest-notes.ts is missing the "${lang}" note for schema field "${field}"`,
          );
        }
      }
    }
    if (!markdown.includes('`' + field + '`')) {
      errors.push(`${sourceLabel} does not document schema field "${field}"`);
    }
  }
  for (const field of Object.keys(notes)) {
    if (!fields.includes(field)) {
      errors.push(`src/data/manifest-notes.ts has note for unknown schema field "${field}"`);
    }
  }
  return errors;
}

function describeLocalized(node: SchemaNode, schema: ThemeSchema, lang: Lang): string {
  const target = resolveRef(node, schema);
  const keys = Object.keys(target.properties ?? {});
  const required = new Set(target.required ?? []);
  const listed = keys.map((key) => (required.has(key) ? key : `${key}?`)).join(', ');
  const nonEmpty = keys.every((key) => {
    const prop = resolveRef(target.properties?.[key] as SchemaNode, schema);
    return prop.type === 'string' && (prop.minLength ?? 0) >= 1;
  });
  const noExtra = target.additionalProperties === false;
  if (lang === 'en') {
    return `object · { ${listed} }${nonEmpty ? ', non-empty strings' : ''}${noExtra ? ', no extra keys' : ''}`;
  }
  return `对象 · { ${listed} }${nonEmpty ? '，各为非空字符串' : ''}${noExtra ? '，不允许额外键' : ''}`;
}

function describeConstraint(node: SchemaNode, schema: ThemeSchema, lang: Lang): string {
  if (node.$ref) return describeLocalized(node, schema, lang);
  const resolved = resolveRef(node, schema);
  const bits: string[] = [];
  const isEn = lang === 'en';

  if (resolved.const !== undefined) {
    const typeLabel =
      resolved.type === 'integer' ? (isEn ? 'integer' : '整数') : isEn ? 'string' : '字符串';
    bits.push(
      `${typeLabel} · ${isEn ? 'fixed at' : '固定为'} ${JSON.stringify(resolved.const)}`,
    );
  } else if (resolved.type === 'array') {
    bits.push(isEn ? 'array of strings' : '字符串数组');
    const item = resolved.items ? resolveRef(resolved.items, schema) : null;
    const min = resolved.minItems;
    const max = resolved.maxItems;
    if (min !== undefined && max !== undefined) {
      bits.push(isEn ? `${min}–${max} items` : `${min}–${max} 项`);
    }
    if (resolved.uniqueItems) bits.push(isEn ? 'unique' : '不重复');
    if (item?.pattern) {
      bits.push(isEn ? `each matches ${item.pattern}` : `每项匹配 ${item.pattern}`);
    }
    if (item?.maxLength !== undefined) {
      bits.push(isEn ? `each max ${item.maxLength} chars` : `每项最长 ${item.maxLength} 字符`);
    }
  } else {
    if (resolved.type === 'string') bits.push(isEn ? 'string' : '字符串');
    else if (resolved.type === 'integer') bits.push(isEn ? 'integer' : '整数');
    else if (resolved.type === 'boolean') bits.push(isEn ? 'boolean' : '布尔值');
    else bits.push(String(resolved.type ?? (isEn ? 'any' : '任意')));

    if (resolved.pattern) {
      bits.push(isEn ? `matches ${resolved.pattern}` : `匹配 ${resolved.pattern}`);
    }
    if (resolved.minLength === 1 && !resolved.pattern) bits.push(isEn ? 'non-empty' : '非空');
    if (resolved.maxLength !== undefined) {
      bits.push(isEn ? `max ${resolved.maxLength} chars` : `最长 ${resolved.maxLength} 字符`);
    }
    if (resolved.minimum !== undefined && resolved.maximum !== undefined) {
      bits.push(`${resolved.minimum}–${resolved.maximum}`);
    } else if (resolved.minimum !== undefined) {
      bits.push(`≥ ${resolved.minimum}`);
    } else if (resolved.maximum !== undefined) {
      bits.push(`≤ ${resolved.maximum}`);
    }
  }
  return bits.join(' · ');
}

export function buildSchemaRows(
  schema: ThemeSchema,
  notes: Record<string, LocalizedText>,
): SchemaRow[] {
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties).map(([name, node]) => ({
    name,
    required: required.has(name),
    constraint: {
      zh: describeConstraint(node, schema, 'zh'),
      en: describeConstraint(node, schema, 'en'),
    },
    note: notes[name] ?? { zh: '', en: '' },
  }));
}
