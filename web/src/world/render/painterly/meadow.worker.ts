import { fieldFromGrid, type FieldSource } from './meadowField';

self.onmessage = ({data}: MessageEvent<FieldSource>) => {
  const field = fieldFromGrid(data);
  self.postMessage(field, {transfer:[field.buffer]});
};
