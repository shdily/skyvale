import type { CSSProperties } from 'react';

// Draw each field trial as a small engraved instrument. Invisible to the
// accessibility tree because the adjacent heading already names the trial.
const engravings: Record<string, string> = {
  data: 'M17 17h14v11H17zM14 20v11h14M20 25l3-3 3 2 2-2 3 3',
  training: 'M15 18l8 12 10-14M18 16l6 8 4-7M21 33h5',
  evaluation: 'M15 31h18M16 17l5 7 5 3 6 2M16 14l5 7 5 1 6-6M26 15v4M26 24v2',
  regularization: 'M24 34V19m0 8-7-5v-6m7 7 6-4v-4m-6 15 9-4M14 19l3 3 3-3M21 17l3-4 3 4',
  finetuning: 'M24 34l-4-8-7-10 9 3 2 5 2-5 9-3-7 10zM17 23l4 2m10-2-4 2M24 14v3',
  alignment: 'M24 18a8 8 0 1 0 0 12 8 8 0 1 0 0-12ZM24 18a8 8 0 0 1 0 12 8 8 0 0 1 0-12Z',
  architecture: 'M15 27l4-10 10 14 4-11-18 7 14 4-10-14 14 3M19 15v4M31 20h4M13 27h4M29 29v4',
  forgetting: 'M17 16h14l-2 5-5 3-5-3zM17 32h14l-2-5-5-3-5 3zM21 30h6',
  partner: 'M24 32C8 33 20 22 24 22S40 33 24 32ZM16 22l-1-2M21 18l-1-3M27 18l1-3M32 22l1-2',
};

export function TrialSeal({ name }: { name: string }) {
  return (
    <svg className="trial-seal" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor">
      <path d="M24 1 47 24 24 47 1 24Z" fill="var(--accent-soft)" />
      <circle cx="24" cy="24" r="18" fill="var(--surface-1)" />
      <circle cx="24" cy="24" r="15" strokeDasharray="1 3.71" />
      <path d={engravings[name] ?? engravings.partner} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" stroke="var(--cyber)" />
    </svg>
  );
}

/** Account for the 9 px thumb radius at both ends of the track. */
export function dialPosition(value: number, min: number, max: number) {
  const t = (value - min) / (max - min || 1);
  return { '--dial-at': 'calc(' + t * 100 + '% + ' + (9 - t * 18) + 'px)' } as CSSProperties;
}
