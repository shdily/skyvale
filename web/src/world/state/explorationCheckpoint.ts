import { readSaveRecord, writeSaveRecord } from '@/app/appSave';

export interface ExplorationCheckpoint {
  x: number;
  z: number;
  yaw: number;
  trackId?: string;
  retryTrial?: boolean;
  /** Absent on legacy saves and on the lower world, including its towers. */
  skyCapital?: true;
  /** Distinguish an intentional return to camp from the old default spawn. */
  visitedWorld?: boolean;
}

export function readExplorationCheckpoint(): ExplorationCheckpoint | null {
  try {
    const saved = readSaveRecord('checkpoint') as Partial<ExplorationCheckpoint> | undefined;
    if (!saved || typeof saved.x !== 'number' || typeof saved.z !== 'number' || typeof saved.yaw !== 'number'
      || !Number.isFinite(saved.x) || !Number.isFinite(saved.z) || !Number.isFinite(saved.yaw)) return null;
    return {
      x: saved.x,
      z: saved.z,
      yaw: saved.yaw,
      trackId: typeof saved.trackId === 'string' ? saved.trackId : undefined,
      retryTrial: saved.retryTrial === true,
      ...(saved.skyCapital === true ? { skyCapital:true } : {}),
      visitedWorld: saved.visitedWorld === true,
    };
  } catch {
    return null;
  }
}

export function createExplorationCheckpointWriter() {
  let written = '';
  return (checkpoint: ExplorationCheckpoint) => {
    const value = JSON.stringify(checkpoint);
    if (value === written) return;
    try {
      writeSaveRecord('checkpoint', { ...checkpoint, visitedWorld: true });
      written = value;
    } catch {
      // Exploration still works when storage is disabled or full.
    }
  };
}
