import { useApp } from './context';

export function SkipToInput() {
  const { t } = useApp();
  return (
    <a className="skip-link" href="#composer">
      {t.skipToInput}
    </a>
  );
}
