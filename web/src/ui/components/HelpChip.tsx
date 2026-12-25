import { useState, type ReactNode } from 'react';
import { conceptById } from '@/features/atlas/atlasData';
import { CONCEPT_STEPS } from '@/features/atlas/anim/registry';
import { StepPlayer } from '@/features/atlas/StepPlayer';
import { Icon } from './Icon';

export function HelpChip({ conceptId, children }: { conceptId: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const concept = conceptById(conceptId);
  const steps = CONCEPT_STEPS[conceptId];
  if (!concept || !steps?.length) return null;

  return (
    <details className="concept-help" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="concept-help__toggle" aria-label={concept.title + '的原理演示'}>
        <Icon name="play" size={13} />
        {children ?? '看原理演示'}
        <Icon name="chevron-down" size={12} />
      </summary>
      {open && <StepPlayer id={conceptId} steps={steps} autoPlay={false} />}
    </details>
  );
}
