// Web Crypto is unavailable on the phone's HTTP preview. Keep the same
// SHA-256 check off the rendering thread, with ownership of the whole GLB.
import { sha256 } from '@noble/hashes/sha2.js';

type Request = { id: number; bytes: ArrayBuffer };
export type LocalDigest = Request & { hash: Uint8Array };
const scope = self as unknown as {
  onmessage(event: MessageEvent<Request>): void;
  postMessage(message: LocalDigest, transfer: Transferable[]): void;
};
scope.onmessage = ({data: {id,bytes}}) => {
  const hash = sha256(new Uint8Array(bytes));
  scope.postMessage({id,bytes,hash},[bytes]);
};
