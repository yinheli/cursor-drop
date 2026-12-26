import type { ReactNode } from 'react';

// Shared crossfade stage for the auth gate and the authorized app body.
export function AuthStage({ children }: { children: ReactNode }) {
  return <div className="auth-stage">{children}</div>;
}
