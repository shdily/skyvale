import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 18,
        height: 18,
        padding: '0 4px',
        borderRadius: 4,
        border: '1px solid var(--line-strong)',
        borderBottomWidth: 2,
        background: 'var(--surface-2)',
        color: 'var(--text-2)',
        fontFamily: 'var(--font-mono)',
        fontSize: 10,
        lineHeight: 1,
      }}
    >
      {children}
    </kbd>
  );
}
