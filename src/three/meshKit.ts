import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V3 } from '../core/utils';
import { softCircleTex } from './textures';
// Shared materials and small mesh primitives.
export const std = (color: THREE.ColorRepresentation,rough=.7,metal=.2,extra: THREE.MeshStandardMaterialParameters = {})=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal,...extra});
export const steelMat = std(0x8a94a2,.35,.9), darkSteelMat = std(0x333c48,.5,.75), chromeMat = std(0xd3dbe4,.18,.95);
[steelMat,darkSteelMat,chromeMat].forEach(m=>m.userData.shared=true);
function meshOf(geo: THREE.BufferGeometry,mat: THREE.Material,x = 0,y = 0,z = 0,parent: THREE.Object3D | null = null){
  const m=new THREE.Mesh(geo,mat);
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  if(parent) parent.add(m);
  return m;
}
export function box(w: number,h: number,d: number,mat: THREE.Material,x = 0,y = 0,z = 0,parent: THREE.Object3D | null = null){
  return meshOf(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);
}
// Rounded edges catch highlights where sharp box facets read fake.
export function roundedBox(w: number,h: number,d: number,r: number,mat: THREE.Material,x = 0,y = 0,z = 0,parent: THREE.Object3D | null = null){
  return meshOf(new RoundedBoxGeometry(w,h,d,3,r),mat,x,y,z,parent);
}
export function tubeBetween(a: THREE.Vector3,b: THREE.Vector3,r: number,mat: THREE.Material,parent?: THREE.Object3D | null){
  const dir=V3(b.x-a.x,b.y-a.y,b.z-a.z); const len=dir.length();
  const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,8),mat);
  m.position.set((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
  m.quaternion.setFromUnitVectors(V3(0,1,0),dir.normalize());
  m.castShadow=true; if(parent) parent.add(m);
  return m;
}

// Disposes geometries and per-object materials/maps under root. Shared materials
// (userData.shared) and the global softCircleTex outlive any single object, so skip them.
export function disposeObject(root: THREE.Object3D | null | undefined){
  if(!root?.traverse) return;
  const geos=new Set<THREE.BufferGeometry>(), mats=new Set<THREE.Material>(), texs=new Set<THREE.Texture>();
  root.traverse(o=>{
    const mesh=o as THREE.Mesh;
    if(mesh.geometry && !geos.has(mesh.geometry)){ geos.add(mesh.geometry); mesh.geometry.dispose(); }
    if(!mesh.material) return;
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(!m || m.userData?.shared || mats.has(m)) continue;
      mats.add(m);
      const map=(m as THREE.MeshStandardMaterial).map;
      if(map && map!==softCircleTex && !texs.has(map)){ texs.add(map); map.dispose(); }
      m.dispose();
    }
  });
}

