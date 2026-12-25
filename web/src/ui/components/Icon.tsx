import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'play'
  | 'pause'
  | 'skip-back'
  | 'skip-forward'
  | 'arrow-left'
  | 'arrow-right'
  | 'chevron-down'
  | 'chevron-right'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'menu'
  | 'close'
  | 'check'
  | 'alert'
  | 'info'
  | 'reset'
  | 'target'
  | 'book'
  | 'spark'
  | 'route'
  | 'layers'
  | 'expand'
  | 'lock'
  | 'formula'
  | 'volume'
  | 'drag'
  | 'compass'
  | 'search';

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  strokeWidth?: number;
  style?: CSSProperties;
}

const STROKE: IconName[] = [
  'arrow-left',
  'arrow-right',
  'chevron-down',
  'chevron-right',
  'sun',
  'moon',
  'monitor',
  'menu',
  'close',
  'check',
  'alert',
  'info',
  'reset',
  'target',
  'book',
  'spark',
  'route',
  'layers',
  'expand',
  'lock',
  'formula',
  'volume',
  'drag',
  'compass',
  'search',
];

export function Icon({ name, size = 18, className, strokeWidth = 1.6, style }: IconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    className,
    style,
    'aria-hidden': true as const,
    focusable: 'false' as const,
  };

  if (!STROKE.includes(name)) {
    return (
      <svg {...common} fill="currentColor">
        {name === 'play' && <path d="M8.2 5.4c0-.9 1-1.4 1.7-.9l10 6.6c.7.4.7 1.4 0 1.8l-10 6.6c-.7.5-1.7 0-1.7-.9V5.4Z" />}
        {name === 'pause' && (
          <>
            <rect x="7" y="5" width="3.6" height="14" rx="1.1" />
            <rect x="13.4" y="5" width="3.6" height="14" rx="1.1" />
          </>
        )}
        {name === 'skip-back' && (
          <>
            <rect x="6" y="5.2" width="2.2" height="13.6" rx="1" />
            <path d="M18.4 6.1v11.8c0 .9-1 1.4-1.7.9l-7.6-5.9a1.1 1.1 0 0 1 0-1.8l7.6-5.9c.7-.5 1.7 0 1.7.9Z" />
          </>
        )}
        {name === 'skip-forward' && (
          <>
            <rect x="15.8" y="5.2" width="2.2" height="13.6" rx="1" />
            <path d="M5.6 6.1v11.8c0 .9 1 1.4 1.7.9l7.6-5.9a1.1 1.1 0 0 0 0-1.8L7.3 5.2c-.7-.5-1.7 0-1.7.9Z" />
          </>
        )}
      </svg>
    );
  }

  return (
    <svg
      {...common}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'arrow-left' && <path d="M19 12H5m6-6-6 6 6 6" />}
      {name === 'arrow-right' && <path d="M5 12h14m-6-6 6 6-6 6" />}
      {name === 'chevron-down' && <path d="m6 9.5 6 6 6-6" />}
      {name === 'chevron-right' && <path d="m9.5 6 6 6-6 6" />}
      {name === 'sun' && (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5" />
        </>
      )}
      {name === 'moon' && <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z" />}
      {name === 'monitor' && (
        <>
          <rect x="3.2" y="4.6" width="17.6" height="12" rx="2" />
          <path d="M9 20h6M12 16.6V20" />
        </>
      )}
      {name === 'close' && <path d="m6 6 12 12M18 6 6 18" />}
      {name === 'menu' && <path d="M4 6h16M4 12h16M4 18h16" />}
      {name === 'check' && <path d="m5 12.4 4.4 4.4L19 6.8" />}
      {name === 'alert' && (
        <>
          <path d="M12 4.2 21 19.4H3L12 4.2Z" />
          <path d="M12 9.6v4.2M12 16.9v.1" />
        </>
      )}
      {name === 'info' && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="M12 11v5.2M12 7.9v.1" />
        </>
      )}
      {name === 'reset' && (
        <>
          <path d="M4.8 10.4A7.6 7.6 0 1 1 6 16.6" />
          <path d="M4.4 5.6v5h5" />
        </>
      )}
      {name === 'target' && (
        <>
          <circle cx="12" cy="12" r="8.4" />
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 1.9v3M12 19.1v3M1.9 12h3M19.1 12h3" />
        </>
      )}
      {name === 'book' && (
        <>
          <path d="M4.4 4.8h5.2c1.3 0 2.4 1 2.4 2.4v12c0-1.3-1-2.4-2.4-2.4H4.4V4.8Z" />
          <path d="M19.6 4.8h-5.2c-1.3 0-2.4 1-2.4 2.4v12c0-1.3 1-2.4 2.4-2.4h5.2V4.8Z" />
        </>
      )}
      {name === 'spark' && <path d="M12 3.4c.6 4.7 2.3 6.4 7 7-4.7.6-6.4 2.3-7 7-.6-4.7-2.3-6.4-7-7 4.7-.6 6.4-2.3 7-7Z" />}
      {name === 'route' && (
        <>
          <circle cx="6" cy="6" r="2.2" />
          <circle cx="18" cy="18" r="2.2" />
          <path d="M8.2 6h4.3a3 3 0 0 1 0 6H9.5a3 3 0 0 0 0 6h6.3" />
        </>
      )}
      {name === 'layers' && (
        <>
          <path d="m12 3.6 8.2 4.3-8.2 4.3-8.2-4.3L12 3.6Z" />
          <path d="m4.4 12 7.6 4 7.6-4M4.4 16.2l7.6 4 7.6-4" />
        </>
      )}
      {name === 'expand' && <path d="M9 4.4H4.4V9M15 4.4h4.6V9M9 19.6H4.4V15M15 19.6h4.6V15" />}
      {name === 'lock' && (
        <>
          <rect x="5.2" y="10.4" width="13.6" height="9.4" rx="2" />
          <path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4" />
        </>
      )}
      {name === 'formula' && (
        <>
          <path d="M5 6.2h7M8.6 6.2 5 18.2h4.2M14 9.4h5.4M16.7 9.4v8.8" />
        </>
      )}
      {name === 'volume' && (
        <>
          <path d="M4.6 9.4h3.2L12.6 6v12L7.8 14.6H4.6v-5.2Z" />
          <path d="M16 9.2a4 4 0 0 1 0 5.6M18.5 6.7a7.5 7.5 0 0 1 0 10.6" />
        </>
      )}
      {name === 'drag' && (
        <>
          <path d="M12 3.4v17.2M3.4 12h17.2" />
          <path d="m9.4 6 2.6-2.6L14.6 6M9.4 18l2.6 2.6L14.6 18M6 9.4 3.4 12 6 14.6M18 9.4l2.6 2.6-2.6 2.6" />
        </>
      )}
      {name === 'compass' && (
        <>
          <circle cx="12" cy="12" r="8.6" />
          <path d="m15.2 8.8-1.8 5-5 1.8 1.8-5 5-1.8Z" />
        </>
      )}
      {name === 'search' && (
        <>
          <circle cx="11" cy="11" r="6.4" />
          <path d="m15.8 15.8 4.4 4.4" />
        </>
      )}
    </svg>
  );
}

export function IconSlot({ children }: { children: ReactNode }) {
  return <span className="btn__icon">{children}</span>;
}
