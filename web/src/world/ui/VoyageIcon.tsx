import { memo } from 'react';

// Skyvale Cartographic & Botanical Instrument icon set (original 40x40 vector grammar).
// Clean two-tone geometric silhouettes with consistent ink edges and sage/parchment accents.
const shapes = {
  timing: <>
    <rect x="6" y="8" width="28" height="24" rx="5"/>
    <path className="cut-ink" d="M11 26l5-8 5 4 8-10"/>
    <circle className="sun-ink" cx="29" cy="12" r="3"/>
  </>,
  ruins: <>
    <path d="M4 14 20 5l16 9v3H4ZM8 19h5v12H8Zm9.5 0h5v12h-5ZM27 19h5v12h-5ZM4 31h32v4H4Z"/>
    <rect className="sun-ink" x="17" y="9" width="6" height="4" rx="1"/>
  </>,
  workshop: <>
    <rect x="5" y="7" width="30" height="26" rx="5"/>
    <path className="cut-ink" d="M11 26l7-12 7 12M14 22h8"/>
    <circle className="sun-ink" cx="29" cy="14" r="3.5"/>
  </>,
  hoof: <>
    <path d="M9 32V15q0-8 11-10 11 2 11 10v17l-7-4-4 5-4-5Z"/>
    <path className="sun-ink" d="M14 14h12l-6 9Z"/>
  </>,
  camera: <>
    <rect x="4" y="11" width="32" height="22" rx="5"/>
    <path d="M13 11l3-4h8l3 4Z"/>
    <circle cx="20" cy="22" r="7" fill="#3b9e96"/>
    <circle cx="20" cy="22" r="3" fill="#e9fffb" stroke="none"/>
    <rect className="sun-ink" x="28" y="14" width="4" height="3" rx="1"/>
  </>,
  cottage: <>
    <path d="M7 18 20 7l13 11v16H7Z"/>
    <path className="sun-ink" d="M3 19 20 4l17 15-3 3-14-12L6 22Z"/>
    <rect x="16" y="23" width="8" height="11" rx="2" fill="#2c5368"/>
  </>,
  letter: <>
    <rect x="4" y="9" width="32" height="22" rx="4"/>
    <path className="cut-ink" d="M6 12l14 10 14-10"/>
    <circle className="sun-ink" cx="20" cy="21" r="3.5"/>
  </>,
  clear: <>
    <circle className="sun-ink" cx="20" cy="20" r="8"/>
    <path className="cut-ink" stroke="currentColor" d="M20 4v5m0 22v5M4 20h5m22 0h5M8.7 8.7l3.5 3.5m15.6 15.6 3.5 3.5M31.3 8.7l-3.5 3.5M12.2 27.8l-3.5 3.5"/>
  </>,
  moon: <>
    <path d="M29 28A14 14 0 0 1 15 6a15 15 0 1 0 14 22Z"/>
    <circle className="sun-ink" cx="28" cy="12" r="3.2"/>
    <circle cx="33" cy="19" r="1.8" fill="#7de0ce" stroke="none"/>
  </>,
  sunset: <>
    <path className="sun-ink" d="M6 24a14 14 0 0 1 28 0Z"/>
    <path className="cut-ink" stroke="currentColor" d="M4 27h32M9 31h22M14 35h12"/>
  </>,
  rain: <>
    <path d="M11 22a7 7 0 0 1 0-14 10 10 0 0 1 19 4 5 5 0 0 1 0 10Z"/>
    <path className="cut-ink" stroke="#7de0ce" d="M12 26l-3 7m11-7-3 8m11-8-3 7"/>
  </>,
  snow: <>
    <path className="cut-ink" stroke="currentColor" d="M20 5v30M7 12.5l26 15M7 27.5l26-15"/>
    <polygon points="20,14 25,17 25,23 20,26 15,23 15,17" fill="#7de0ce"/>
  </>,
  storm: <>
    <path d="M11 22a7 7 0 0 1 0-14 10 10 0 0 1 19 4 5 5 0 0 1 0 10Z"/>
    <path className="sun-ink" d="M21 15h7l-5 8h5l-12 13 4-10h-5Z"/>
  </>,
  sail: <>
    <path d="M18 6 7 24h11ZM22 8v16h11Z"/>
    <path className="sun-ink" d="M5 27h30l-5 6H10Z"/>
  </>,
  map: <>
    <path d="M4 10 14 6l12 4 10-4v24l-10 4-12-4-10 4Z"/>
    <path className="cut-ink" d="M14 6v24m12-20v24"/>
    <circle className="sun-ink" cx="20" cy="18" r="4"/>
  </>,
  panels: <>
    <rect x="6" y="7" width="22" height="26" rx="4"/>
    <path className="sun-ink" d="M31 11h3q2 0 2 2v18q0 2-2 2H14v-3h17Z"/>
    <path className="cut-ink" d="M11 14h12M11 20h12M11 26h8"/>
  </>,
  bag: <>
    <rect x="6" y="12" width="28" height="22" rx="5"/>
    <path className="cut-ink" d="M14 12V9q0-4 6-4t6 4v3"/>
    <path className="sun-ink" d="M6 19h28v4H6Z"/>
    <rect x="17" y="17" width="6" height="8" rx="2" fill="#e9fffb"/>
  </>,
  close: <path d="M10 8l10 10L30 8l2 2-10 10 10 10-2 2-10-10-10 10-2-2 10-10L8 10Z"/>,
  retry: <>
    <path className="cut-ink" stroke="currentColor" d="M31 20a11 11 0 1 1-3.2-7.8"/>
    <path className="sun-ink" d="M27 6l7 7-9 1Z"/>
  </>,
  exit: <>
    <rect x="5" y="6" width="16" height="28" rx="3"/>
    <path className="sun-ink" d="M18 17h10v-5l9 8-9 8v-5H18Z"/>
  </>,
  sprint: <>
    <path d="M10 29l9-12 5 4 9-12-3 14-6-4-7 10Z"/>
    <path className="sun-ink" d="M5 16h11l-3 4H5Zm-1 7h9l-3 4H4Z"/>
  </>,
  touch: <>
    <circle cx="20" cy="20" r="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="5 4"/>
    <circle className="sun-ink" cx="20" cy="20" r="6"/>
    <circle cx="20" cy="20" r="2.4" fill="#102536" stroke="none"/>
  </>,
  jump: <>
    <path d="M20 6l12 12h-7v10H15V18H8Z"/>
    <rect className="sun-ink" x="9" y="31" width="22" height="4" rx="2"/>
  </>,
  evade: <>
    <path d="M6 27 18 10h8L14 27Z"/>
    <path className="sun-ink" d="M18 29 30 12h6L24 29Z"/>
  </>,
  call: <>
    <polygon points="20,4 34,12 34,28 20,36 6,28 6,12"/>
    <polygon className="sun-ink" points="20,10 28,20 20,30 12,20"/>
    <circle cx="20" cy="20" r="3" fill="#102536" stroke="none"/>
  </>,
  flight: <>
    <path d="M4 22 20 8l16 14-6 3-10-9-10 9Z"/>
    <path className="sun-ink" d="M11 29 20 20l9 9-4 3-5-5-5 5Z"/>
  </>,
  land: <>
    <path d="M10 9l10 11L30 9l4 3-14 15L6 12Z"/>
    <rect className="sun-ink" x="7" y="30" width="26" height="4" rx="2"/>
  </>,
  guard: <>
    <polygon points="20,4 34,11 32,26 20,36 8,26 6,11"/>
    <polygon className="sun-ink" points="20,11 28,15 27,24 20,29 13,24 12,15"/>
  </>,
  assist: <>
    <circle cx="14" cy="20" r="8"/>
    <circle className="sun-ink" cx="26" cy="20" r="8"/>
    <path className="cut-ink" d="M20 14v12"/>
  </>,
  guide: <>
    <path d="M4 9h14q2 0 2 2v21H6q-2 0-2-2Zm32 0H22q-2 0-2 2v21h14q2 0 2-2Z"/>
    <path className="cut-ink" d="M9 15h6m-6 5h6m10-5h6"/>
    <circle className="sun-ink" cx="28" cy="23" r="3.5"/>
  </>,
  swap: <>
    <path d="M7 15h18v-5l9 7.5-9 7.5v-5H7Z"/>
    <path className="sun-ink" d="M33 26H15v5l-9-7.5 9-7.5v5h18Z"/>
  </>,
};
export type VoyageMark = keyof typeof shapes;

export const VoyageIcon = memo(function VoyageIcon({ name }: {name: VoyageMark}) {
  return <svg className="voyage-icon" width="32" height="32" viewBox="0 0 40 40" strokeWidth="1.8"
    strokeLinejoin="round" strokeLinecap="round" focusable="false" aria-hidden="true">
    {shapes[name]}
  </svg>;
});
