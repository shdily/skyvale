import type { ReactNode } from 'react';
import { useSettings } from '@/app/settings';

export function Term({
  simple,
  expert,
  children,
}: {
  simple: string;
  expert: string;
  children?: ReactNode;
}) {
  const mode = useSettings((state) => state.mode);
  if (mode === 'expert') return <>{children ?? expert}</>;

  return (
    <span className="term">
      {children ?? simple}
      {simple !== expert && <small className="term__notation">{expert}</small>}
    </span>
  );
}
