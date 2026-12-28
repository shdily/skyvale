import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface HdDecodeJob {
  id: number;
  count: number;
  stride: number;
  source: Uint8Array;
  mode: string;
  filter?: string;
}
export interface HdDecodeResult { id: number; bytes?: Uint8Array; error?: string }

// A skinned pack can have hundreds of tiny animation views. Batch messages and
// transfer independent buffers, leaving the integrity-checked GLB intact.
const scope = self as unknown as {
  onmessage(event: MessageEvent<HdDecodeJob[]>): void;
  postMessage(data: HdDecodeResult[], transfer: Transferable[]): void;
};
scope.onmessage = async ({ data }) => {
  const results: HdDecodeResult[] = [], buffers: ArrayBuffer[] = [];
  for (const job of data) {
    try {
      await MeshoptDecoder.ready;
      const bytes = new Uint8Array(job.count * job.stride);
      MeshoptDecoder.decodeGltfBuffer(bytes, job.count, job.stride, job.source, job.mode, job.filter);
      buffers.push(bytes.buffer);
      results.push({ id: job.id, bytes });
    } catch (error) {
      results.push({ id: job.id, error: String(error) });
    }
  }
  scope.postMessage(results, buffers);
};
