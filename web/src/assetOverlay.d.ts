/** Compile-time values supplied by assetOverlayPlugin. Unbundled SSR tools default to OSS. */
declare const __SKYVALE_ASSET_TIER__: 'oss' | 'overlay' | 'hd-only';
declare const __SKYVALE_HD_MANIFEST__: string;
declare const __SKYVALE_HD_DIGEST__: string;

declare module '*?style=rowan' {
  const meshes: typeof import('./world/nodes/art/travellers.mesh.json');
  export default meshes;
}
declare module '*?style=clover' {
  const meshes: typeof import('./world/nodes/art/travellers.mesh.json');
  export default meshes;
}
declare module '*?style=reef' {
  const meshes: typeof import('./world/nodes/art/travellers.mesh.json');
  export default meshes;
}
declare module '*?style=dusk' {
  const meshes: typeof import('./world/nodes/art/travellers.mesh.json');
  export default meshes;
}
