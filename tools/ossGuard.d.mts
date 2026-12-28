export function privateName(path: string): boolean;
export function privateContent(bytes: Buffer): boolean;
type PrivateMatch = (bytes: Buffer) => boolean;
export function privateFingerprints(directories: string[]): PrivateMatch;
export function hasPrivateData(bytes: Buffer, isPrivate?: PrivateMatch): boolean;
export function assertPublicClean(root: string, isPrivate?: PrivateMatch): void;
export function filesIn(root: string): Generator<{ path: string; name: string }>;
