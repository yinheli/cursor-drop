import type { ReactNode } from 'react';

import { useApp } from './context';

interface SendButtonProps {
  className: string;
  busyClassName?: string;
  idleLabel: string;
  busyLabel: string;
  children: ReactNode | ((busy: boolean) => ReactNode);
}

export function SendButton({
  className,
  busyClassName = '',
  idleLabel,
  busyLabel,
  children,
}: SendButtonProps) {
  const { state, submit } = useApp();
  const busy = Boolean(state.sendingClientId);
  return (
    <button
      className={className + (busy && busyClassName ? ' ' + busyClassName : '')}
      id="sendBtn"
      type="button"
      disabled={busy}
      aria-label={busy ? busyLabel : idleLabel}
      onClick={submit}
    >
      {typeof children === 'function' ? children(busy) : children}
    </button>
  );
}
