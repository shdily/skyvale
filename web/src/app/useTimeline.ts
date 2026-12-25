import { useEffect, useState } from 'react';
import { timeline, type TimelineSnapshot } from './TimelineController';

/**
 * React binding for the shared clock. Re-renders at `fps` (default 12) instead
 * of every animation frame; Three.js consumers subscribe directly instead.
 */
export function useTimeline(fps = 12, startAtZero = false): TimelineSnapshot {
  const [snap, setSnap] = useState<TimelineSnapshot>(() => {
    // A new chapter renders before the previous chapter's effect cleanup.
    // Never dispatch a prediction or completion from that outgoing clock.
    const initial = timeline.snapshot;
    return startAtZero
      ? { ...initial, t: 0, step: 0, progress: 0, playing: false }
      : initial;
  });

  useEffect(() => {
    let last = 0;
    let lastKey = '';
    const unsub = timeline.subscribe((next) => {
      const key = `${next.playing}-${next.speed}-${next.duration}-${next.totalSteps}`;
      const now = performance.now();
      // A seek or single step often follows pause in the same event. No
      // animation frame will follow it to deliver a skipped snapshot.
      if (!next.playing || key !== lastKey || now - last >= 1000 / fps) {
        lastKey = key;
        last = now;
        setSnap(next);
      }
    });
    return unsub;
  }, [fps]);

  return snap;
}
