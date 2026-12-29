import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { countChars } from '../../src/lib/charCount.ts';
import { manifestNotes } from '../../src/data/manifest-notes.ts';
import type { PromptVariant, SiteContent, SiteTheme } from '../../src/types';
import {
  BuildError,
  buildSchemaRows,
  loadThemes,
  readPngInfo,
  validatePromptAgainstSchema,
} from './manifest.ts';

export const SITE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const REPO_DIR = path.resolve(SITE_DIR, '../..');
export const THEMES_DIR = path.join(REPO_DIR, 'themes');
export const SCHEMA_PATH = path.join(REPO_DIR, 'schemas/theme.schema.json');
export const PROMPT_PATH = path.join(SITE_DIR, 'src/content/theme-prompt.md');
export const NOTES_PATH = path.join(SITE_DIR, 'src/data/manifest-notes.ts');
const THEME_PREVIEW_DIR = path.join(SITE_DIR, 'src/assets/theme-previews');

export interface SiteContentBundle extends SiteContent {
  prompt: PromptVariant;
  themesJson: string;
  previewFiles: Map<string, string>;
}

function readPrompt(): string {
  let promptText: string;
  try {
    promptText = fs.readFileSync(PROMPT_PATH, 'utf8');
  } catch {
    throw new BuildError(`Missing prompt content: ${PROMPT_PATH}`);
  }
  if (!promptText.trim()) throw new BuildError(`Prompt content is empty: ${PROMPT_PATH}`);
  return promptText.replace(/\r\n?/g, '\n');
}

function promptVariant(text: string): PromptVariant {
  return { text, charCount: countChars(text) };
}

function themesJson(themes: SiteTheme[], defaultThemeId: string): string {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      defaultTheme: defaultThemeId,
      themes: themes.map((theme) => ({
        id: theme.id,
        name: theme.name,
        description: theme.description,
        version: theme.version,
        author: theme.author,
        license: theme.license,
        entry: theme.entry,
        order: theme.order,
        featured: theme.featured,
        minAppVersion: theme.minAppVersion,
        tags: theme.tags,
        preview: `themes/${theme.id}/preview.png`,
        previewWidth: theme.previewWidth,
        previewHeight: theme.previewHeight,
      })),
    },
    null,
    2,
  )}\n`;
}

export function loadSiteContent(): SiteContentBundle {
  const { schema, themes, defaultThemeId } = loadThemes({
    themesDir: THEMES_DIR,
    schemaPath: SCHEMA_PATH,
  });
  if (!themes.some((theme) => theme.id === defaultThemeId)) {
    throw new BuildError(`Default theme "${defaultThemeId}" not found`);
  }
  const prompt = promptVariant(readPrompt());
  const syncErrors = validatePromptAgainstSchema(
    prompt.text,
    schema,
    manifestNotes,
    'src/content/theme-prompt.md',
  );
  if (syncErrors.length > 0) {
    throw new BuildError(
      `Theme prompt is out of sync with schemas/theme.schema.json:\n  - ${syncErrors.join('\n  - ')}`,
    );
  }

  const previewFiles = new Map<string, string>();
  const siteThemes: SiteTheme[] = themes.map((theme) => {
    if (previewFiles.has(theme.id)) {
      throw new BuildError(`Duplicate preview output path for theme "${theme.id}"`);
    }
    // Site previews are checked-in processed copies of the theme screenshots
    // with a phone status bar composited on top. Keep the source theme previews
    // untouched and fail fast if a built-in theme has no site preview.
    const previewFile = path.join(THEME_PREVIEW_DIR, `${theme.id}.png`);
    const previewInfo = readPngInfo(previewFile);
    if (!previewInfo) {
      throw new BuildError(
        `Missing processed theme preview for "${theme.id}": ${path.relative(SITE_DIR, previewFile)}`,
      );
    }
    previewFiles.set(theme.id, previewFile);
    return {
      id: theme.id,
      order: theme.order,
      featured: theme.featured,
      name: theme.name,
      description: theme.description,
      version: theme.version,
      author: theme.author,
      license: theme.license,
      entry: theme.entry,
      preview: theme.preview,
      minAppVersion: theme.minAppVersion,
      tags: theme.tags,
      previewWidth: previewInfo.width,
      previewHeight: previewInfo.height,
      previewUrl: `./themes/${theme.id}/preview.png`,
      isDefault: theme.id === defaultThemeId,
      manifest: theme.manifest,
    };
  });

  return {
    themes: siteThemes,
    defaultThemeId,
    schemaRows: buildSchemaRows(schema, manifestNotes),
    prompt,
    themesJson: themesJson(siteThemes, defaultThemeId),
    previewFiles,
  };
}

export { BuildError };
