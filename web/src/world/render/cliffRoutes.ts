export type CliffRegion = 'polar' | 'harbor';
type Point = { readonly x: number; readonly z: number };
export type CliffAnchor = Point & {
  readonly id: string;
  readonly region: CliffRegion;
  readonly y: number;
  readonly yaw: number;
};

// y is the rider's height in world metres. The birds bank 1–5 m above
// it. The yaw points away from the rock face, not along the rider's path.
const polar = [
  { id:'polar-west',   region:'polar', x:352, y:74, z:-501, yaw:Math.PI },
  { id:'polar-middle', region:'polar', x:422, y:74, z:-501, yaw:Math.PI },
  { id:'polar-east',   region:'polar', x:497, y:74, z:-501, yaw:Math.PI },
] as const satisfies readonly CliffAnchor[];
const harbor = [
  { id:'harbor-east',   region:'harbor', x:-245, y:23, z:21, yaw:0 },
  { id:'harbor-middle', region:'harbor', x:-337, y:23, z:21, yaw:0 },
  { id:'harbor-west',   region:'harbor', x:-418, y:23, z:21, yaw:0 },
] as const satisfies readonly CliffAnchor[];

export const CLIFF_ANCHORS = [...polar, ...harbor] as const;

// Reference flights, with no forced steering or cliff-top landing. Climb
// vertically until moveAtY, then steer and release climb at the first
// flock's height. The harbour loop turns out to sea before coming ashore.
export const CLIFF_ROUTES = [
  {
    region:'polar', launch:{ x:295, z:-470 }, moveAtY:44,
    approach:{ x:334, z:-498 }, anchors:polar,
    exit:[{ x:515, z:-496 }], landing:{ x:539, z:-472 },
  },
  {
    region:'harbor', launch:{ x:-201, z:-4 }, moveAtY:0,
    approach:{ x:-232, z:16 }, anchors:harbor,
    exit:[{ x:-441, z:16 }, { x:-448, z:6 }, { x:-435, z:-4 }],
    landing:{ x:-311, z:-2 },
  },
] as const;
