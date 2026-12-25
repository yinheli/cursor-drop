import { charCount } from '../core/text';

import { useApp } from './context';

export function CharCount() {
  const { draft, t } = useApp();
  return (
    <span className="count">
      <span data-count>{charCount(draft)}</span> {t.charUnit}
    </span>
  );
}
