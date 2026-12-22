import { createContext } from 'react';

import type { Lang } from '../types';
import { messages, type Messages } from './messages';

export interface I18nContextValue {
  lang: Lang;
  copy: Messages;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
}

export const defaultI18nValue: I18nContextValue = {
  lang: 'zh',
  copy: messages.zh,
  setLang: () => {},
  toggleLang: () => {},
};

export const I18nContext = createContext<I18nContextValue>(defaultI18nValue);
