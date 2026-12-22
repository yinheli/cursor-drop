import { BuildError, loadSiteContent } from './lib/site-content';

try {
  const content = loadSiteContent();
  console.log(
    `Validated ${content.themes.length} themes (default: ${content.defaultThemeId}); prompt matches schema (${content.prompt.charCount.toLocaleString('en-US')} chars).`,
  );
} catch (error) {
  if (error instanceof BuildError) {
    console.error(`Site validation failed: ${error.message}`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
}
