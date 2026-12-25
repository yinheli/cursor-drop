import type { ReactNode } from 'react';

import { useApp } from './context';

export function AppBody({ children }: { children: ReactNode }) {
  const { state } = useApp();
  return (
    <div className="app-body" data-auth hidden={state.phase !== 'authorized'}>
      {children}
    </div>
  );
}
