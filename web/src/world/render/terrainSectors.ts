import * as THREE from 'three';

/**
 * Keep the authored grid intact for travel, water, grass and ray queries.
 * Each render sector shares the same element buffer and vertex attributes.
 * Only the index order changes. The original SW/NE diagonals, outer edges,
 * normals, wetness, UVs and shared vertices at borders stay bit-identical.
 */
export function sectorTerrain(root:THREE.Group, plane:THREE.Mesh<THREE.PlaneGeometry>, side=124) {
  const grid=plane.geometry;
  const {widthSegments:cols,heightSegments:rows}=grid.parameters;
  const indices=grid.index!;
  const source=indices.array;
  const ordered=source instanceof Uint32Array?new Uint32Array(source.length):new Uint16Array(source.length);
  const xyz=grid.attributes.position.array;
  const element=new THREE.BufferAttribute(ordered,1);
  let count=0;
  for(let row=0;row<rows;row+=side){
    const endRow=Math.min(rows,row+side);
    for(let col=0;col<cols;col+=side){
      const endCol=Math.min(cols,col+side);
      const first=count;
      let low=Infinity,high=-Infinity;
      for(let z=row;z<=endRow;z++){
        const offset=6*(z*cols+col);
        const part=6*(endCol-col);
        if(z!==endRow){
          ordered.set(source.subarray(offset,offset+part),count);
          count+=part;
        }
        for(let i=(z*(cols+1)+col)*3+1,end=i+part/2;i<=end;i+=3){
          low=Math.min(low,xyz[i]);
          high=Math.max(high,xyz[i]);
        }
      }
      const g=first===0?grid:new THREE.BufferGeometry();
      if(first!==0){
        for(const key in grid.attributes)g.setAttribute(key,grid.attributes[key]);
      }
      g.setIndex(element);
      g.setDrawRange(first,count-first);
      const a=3*(row*(cols+1)+col), b=3*(endRow*(cols+1)+endCol);
      const box=new THREE.Box3(new THREE.Vector3(xyz[a],low,xyz[a+2]),new THREE.Vector3(xyz[b],high,xyz[b+2]));
      g.boundingBox=box;
      g.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
      g.boundingSphere.radius+=.05;
      const mesh=first===0?plane:new THREE.Mesh(g,plane.material);
      mesh.receiveShadow=plane.receiveShadow;
      mesh.castShadow=plane.castShadow;
      root.add(mesh);
    }
  }
}
