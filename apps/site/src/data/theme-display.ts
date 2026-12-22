// Presentation tokens for built-in themes. These are not part of the manifest
// contract: they only tint the site's theme gallery. Unknown theme ids fall
// back to the neutral paper palette.
const fallback = {
  bg: '#e8e2d5',
  accent: '#a93b26',
};

const display: Record<string, { bg: string; accent: string }> = {
  jian: { bg: '#f4ecdc', accent: '#b23a27' },
  yehang: { bg: '#101917', accent: '#98e7b5' },
  sudi: { bg: '#f5df48', accent: '#1f3de0' },
  liuxian: { bg: '#e3ece7', accent: '#ef8a70' },
  luozitai: { bg: '#d6d0c3', accent: '#ff6a3d' },
};

export function getThemeDisplay(id: string) {
  return display[id] ?? fallback;
}
