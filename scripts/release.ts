#!/usr/bin/env bun
/**
 * Interactive release helper for Cursor Drop.
 *
 * - Computes the next version (default: patch; optional --minor / --major).
 *   If the current Cargo.toml version has no tag yet, releases that version as-is
 *   (so the first release is v0.1.0).
 * - Updates every version-bound location in the repo:
 *     Cargo.toml / Cargo.lock, site release download URLs + tests,
 *     source JSON-LD version, package versions, and the CONTRIBUTING preview label.
 * - Shows the plan and asks for confirmation before changing files.
 * - On confirmation: commits the version bump (if any) and creates an annotated tag.
 * - Never pushes; you review and push the branch + tag yourself.
 *
 * Usage:
 *   bun scripts/release.ts             # patch (or current version if untagged)
 *   bun scripts/release.ts --minor
 *   bun scripts/release.ts --major
 *   bun scripts/release.ts --dry-run   # print plan without changing anything
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

type Bump = 'patch' | 'minor' | 'major';

interface PlannedFile {
  path: string;
  content: string;
  reason: string;
}

const USAGE = `Usage: bun scripts/release.ts [options]

Options:
  --patch      Bump patch version (default when the current version is already tagged)
  --minor      Bump minor version
  --major      Bump major version
  --dry-run    Show the release plan without editing files or creating a tag
  -h, --help   Show this help

If the current Cargo.toml version has no tag yet, it is released as-is unless a bump flag is given.
The script only commits and tags locally — it never runs git push.`;

function fail(message: string): never {
  console.error(`\nError: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv: string[]): { bump: Bump | null; dryRun: boolean } {
  let bump: Bump | null = null;
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--patch' || arg === '--minor' || arg === '--major') {
      const next = arg.slice(2) as Bump;
      if (bump && bump !== next) fail(`Conflicting bump options: --${bump} and --${next}`);
      bump = next;
      continue;
    }
    fail(`Unknown argument: ${arg}\n\n${USAGE}`);
  }
  return { bump, dryRun };
}

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function tagExists(tag: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], {
      cwd: ROOT,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function parseVersion(value: string, label: string): [number, number, number] {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
  if (!match) fail(`Invalid ${label}: ${JSON.stringify(value)} (expected major.minor.patch)`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function bumpVersion(current: string, kind: Bump): string {
  const [major, minor, patch] = parseVersion(current, 'current version');
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

function repoPath(relative: string): string {
  return path.join(ROOT, relative);
}

function readFile(relative: string): string {
  const file = repoPath(relative);
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    fail(`Cannot read ${relative}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function replaceSectionVersion(text: string, section: string, next: string): string {
  const header = `[${section}]`;
  const start = text.indexOf(header);
  if (start < 0) fail(`Missing ${header} in Cargo.toml`);
  const nextSection = text.indexOf('\n[', start + header.length);
  const end = nextSection < 0 ? text.length : nextSection;
  const block = text.slice(start, end);
  if (!/^version = "[^"]+"$/m.test(block)) {
    fail(`Missing version field in ${header} in Cargo.toml`);
  }
  const updated = block.replace(/^version = "[^"]+"$/m, `version = "${next}"`);
  return text.slice(0, start) + updated + text.slice(end);
}

function updateCargoLock(text: string, next: string): string {
  const pattern = /(\[\[package\]\]\nname = "cursordrop"\nversion = ")[^"]+(")/;
  if (!pattern.test(text)) fail('Cannot find the cursordrop package entry in Cargo.lock');
  return text.replace(pattern, `$1${next}$2`);
}

function updatePackageJson(text: string, relative: string, next: string): string {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    fail(`Invalid JSON in ${relative}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (data.version === next) return text;
  data.version = next;
  return `${JSON.stringify(data, null, 2)}\n`;
}

function updateReleaseUrls(text: string, relative: string, next: string): string {
  let count = 0;
  const updated = text.replace(
    /\/releases\/download\/v\d+\.\d+\.\d+\/(CursorDrop_|cursordrop_)\d+\.\d+\.\d+_/g,
    (_match, prefix: string) => {
      count += 1;
      return `/releases/download/v${next}/${prefix}${next}_`;
    },
  );
  if (count === 0) fail(`No GitHub Release download URLs found in ${relative}`);
  return updated;
}

function updateStatusVersion(text: string, next: string): string {
  return text.replace(/(\*\*)\d+\.\d+\.\d+( (?:preview|预览版)\*\*)/g, `$1${next}$2`);
}

function updateJsonLdVersion(text: string, relative: string, next: string): string {
  const pattern = /("softwareVersion":\s*")\d+\.\d+\.\d+(")/;
  if (!pattern.test(text)) fail(`No softwareVersion field found in ${relative}`);
  return text.replace(pattern, `$1${next}$2`);
}

function main(): void {
  const { bump, dryRun } = parseArgs(process.argv.slice(2));

  try {
    git(['rev-parse', '--is-inside-work-tree']);
  } catch {
    fail('This script must be run inside the git repository.');
  }

  const status = git(['status', '--porcelain']);
  if (status) {
    fail('Working tree is not clean. Commit or stash your changes before releasing.');
  }

  const cargoToml = readFile('Cargo.toml');
  const versionPattern = /\[workspace\.package\][\s\S]*?^version = "([^"]+)"/m;
  const versionMatch = versionPattern.exec(cargoToml);
  if (!versionMatch) fail('Cannot determine current version from [workspace.package] in Cargo.toml');
  const current = versionMatch[1];
  parseVersion(current, 'current version');

  const currentTag = `v${current}`;
  const currentTagExists = tagExists(currentTag);

  let target: string;
  let reason: string;
  if (bump) {
    target = bumpVersion(current, bump);
    reason = `${bump} bump`;
  } else if (!currentTagExists) {
    target = current;
    reason = 'current version has not been tagged yet';
  } else {
    target = bumpVersion(current, 'patch');
    reason = 'default patch bump';
  }

  const targetTag = `v${target}`;
  if (targetTag === currentTag && currentTagExists) {
    fail(`Tag ${targetTag} already exists. Pass --minor or --major to bump the version.`);
  }
  if (tagExists(targetTag)) {
    fail(`Tag ${targetTag} already exists.`);
  }

  const planned = new Map<string, PlannedFile>();
  const plan = (relative: string, content: string, fileReason: string): void => {
    const currentContent = readFile(relative);
    if (content === currentContent) return;
    planned.set(relative, { path: relative, content, reason: fileReason });
  };

  plan(
    'Cargo.toml',
    replaceSectionVersion(cargoToml, 'workspace.package', target),
    'workspace version',
  );
  plan('Cargo.lock', updateCargoLock(readFile('Cargo.lock'), target), 'local crate version');
  plan(
    'apps/site/package.json',
    updatePackageJson(readFile('apps/site/package.json'), 'apps/site/package.json', target),
    'website package version',
  );
  plan(
    'themes/package.json',
    updatePackageJson(readFile('themes/package.json'), 'themes/package.json', target),
    'themes package version',
  );
  plan(
    'apps/site/src/data/site.ts',
    updateReleaseUrls(readFile('apps/site/src/data/site.ts'), 'apps/site/src/data/site.ts', target),
    'download URLs for the new release tag',
  );
  plan(
    'apps/site/tests/content.test.ts',
    updateReleaseUrls(
      readFile('apps/site/tests/content.test.ts'),
      'apps/site/tests/content.test.ts',
      target,
    ),
    'download URL expectations',
  );
  plan(
    'apps/site/index.html',
    updateJsonLdVersion(readFile('apps/site/index.html'), 'apps/site/index.html', target),
    'source JSON-LD software version',
  );
  plan(
    'CONTRIBUTING.md',
    updateStatusVersion(readFile('CONTRIBUTING.md'), target),
    'preview version label',
  );

  console.log('Cursor Drop release plan');
  console.log(`  Current version: ${current}${currentTagExists ? ` (${currentTag} tagged)` : ` (${currentTag} not tagged)`}`);
  console.log(`  Next version:    ${target} (${reason})`);
  console.log(`  Tag:             ${targetTag}`);
  console.log('  Push:            not performed by this script');
  if (planned.size > 0) {
    console.log('  Files to update:');
    for (const file of planned.values()) {
      console.log(`    - ${file.path} (${file.reason})`);
    }
  } else {
    console.log('  Files to update: none (tagging current HEAD as-is)');
  }

  if (dryRun) {
    console.log('\nDry run: no files changed and no tag created.');
    return;
  }

  void (async () => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let answer = '';
    try {
      const prompt =
        planned.size > 0
          ? `\nUpdate files, commit and tag ${targetTag}? [y/N] `
          : `\nCreate annotated tag ${targetTag} on current HEAD? [y/N] `;
      answer = (await rl.question(prompt)).trim().toLowerCase();
    } finally {
      rl.close();
    }
    if (answer !== 'y' && answer !== 'yes') {
      console.log('Aborted. No files or tags were changed.');
      return;
    }

    for (const file of planned.values()) {
      fs.writeFileSync(repoPath(file.path), file.content);
    }

    if (planned.size > 0) {
      git(['add', '--', ...planned.keys()]);
      git(['commit', '-m', `chore(release): v${target}`]);
    }
    git(['tag', '-a', targetTag, '-m', `Release ${targetTag}`]);

    console.log(`\nCreated ${targetTag} locally.`);
    if (planned.size > 0) {
      console.log(`Committed version bump as "chore(release): v${target}".`);
    }
    console.log(`This script did not push. Review and push with:\n\n  git push origin HEAD --follow-tags\n`);
  })();
}

main();
