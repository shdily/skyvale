import type { LocalDigest } from './lanDigest.worker';

type Waiter = {
  resolve: (result: LocalDigest) => void;
  reject: (error: Error) => void;
};
let worker: Worker | undefined;
let idle: number | undefined;
let serial = 0;
const waiting = new Map<number,Waiter>();

function close() {
  worker?.terminate();
  worker = undefined;
  for (const job of waiting.values()) job.reject(new Error('LAN asset verification stopped'));
  waiting.clear();
}

function retire() {
  if (!waiting.size) idle = window.setTimeout(close,4000);
}

/** HTTP is only supported on the explicitly marked, same-origin private
 * preview. The digest detects file mismatches. It cannot authenticate an
 * HTTP server: use a trusted LAN or serve the build over HTTPS. */
export function localDigest(response: Response, bytes: ArrayBuffer, signal?: AbortSignal) {
  const sameOriginHttp = typeof location !== 'undefined' && location.protocol === 'http:' &&
    new URL(response.url).origin === location.origin;
  const local = sameOriginHttp &&
    /^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(location.hostname);
  const preview = response.headers.get('X-Skyvale-Preview');
  const allowed = (local && preview === 'lan') || (sameOriginHttp && preview === 'http-self');
  if (!allowed) {
    throw new Error('HD integrity verification requires HTTPS or localhost');
  }
  signal?.throwIfAborted();
  if (!worker) {
    worker = new Worker(new URL('./lanDigest.worker.ts',import.meta.url),{type:'module'});
    worker.onmessage = ({data}: MessageEvent<LocalDigest>) => {
      const job = waiting.get(data.id);
      if (!job) return;
      waiting.delete(data.id);
      job.resolve(data);
      retire();
    };
    worker.onerror = worker.onmessageerror = close;
  }
  clearTimeout(idle);
  const id = ++serial;
  return new Promise<LocalDigest>((resolve,reject) => {
    waiting.set(id,{resolve,reject});
    try { worker!.postMessage({id,bytes},[bytes]); }
    catch (error) {
      waiting.delete(id);
      reject(error);
      retire();
    }
  });
}
