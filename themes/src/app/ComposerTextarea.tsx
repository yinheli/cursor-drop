import type { KeyboardEvent } from 'react';

import { useApp } from './context';

interface ComposerTextareaProps {
  rows?: number;
  placeholder?: string;
}

export function ComposerTextarea({ rows = 3, placeholder }: ComposerTextareaProps) {
  const { draft, setDraft, composerRef, submit } = useApp();

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <textarea
      id="composer"
      ref={composerRef}
      rows={rows}
      placeholder={placeholder}
      autoComplete="off"
      enterKeyHint="enter"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}
