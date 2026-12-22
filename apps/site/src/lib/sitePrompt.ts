import { PROMPT_RAW_URL } from '../data/site';
import { formatMessage, messages } from '../i18n/messages';
import type { Lang } from '../types';

export function themePromptRawUrl(): string {
  return PROMPT_RAW_URL;
}

/** The short prompt people copy; the AI then fetches and follows the raw GitHub file. */
export function getShortThemePrompt(lang: Lang): string {
  return formatMessage(messages[lang].themePrompt.short, {
    url: PROMPT_RAW_URL,
  });
}
