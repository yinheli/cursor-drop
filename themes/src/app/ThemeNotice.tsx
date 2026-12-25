import type { ReactNode } from 'react';

import { useApp } from './context';

interface ThemeNoticeProps {
  className: string;
  as?: 'p' | 'div';
  leading?: ReactNode;
  textSpan?: boolean;
  wrapper?: { className: string; ariaLabel?: string };
}

export function ThemeNotice({
  className,
  as = 'p',
  leading,
  textSpan = false,
  wrapper,
}: ThemeNoticeProps) {
  const { notice } = useApp();
  if (!notice.text || notice.tone !== 'fail') return null;
  const Tag = as;
  const content = (
    <>
      {leading}
      {textSpan ? <span data-notice-text>{notice.text}</span> : notice.text}
    </>
  );
  const node = (
    <Tag
      className={className}
      role="status"
      aria-live="polite"
      data-notice
      data-tone={notice.tone}
    >
      {content}
    </Tag>
  );
  if (!wrapper) return node;
  return (
    <section className={wrapper.className} aria-label={wrapper.ariaLabel}>
      {node}
    </section>
  );
}
