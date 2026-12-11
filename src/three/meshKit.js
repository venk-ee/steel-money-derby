import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V3 } from '../core/utils.js';
import { softCircleTex } from './textures.js';
// Shared materials and small mesh primitives.
export const std = (color,rough=.7,metal=.2,extra={})=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal,...extra});
export const steelMat = std(0x8a94a2,.35,.9), darkSteelMat = std(0x333c48,.5,.75), chromeMat = std(0xd3dbe4,.18,.95);
[steelMat,darkSteelMat,chromeMat].forEach(m=>m.userData.shared=true);
export function box(w,h,d,mat,x=0,y=0,z=0,parent=null){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  if(parent) parent.add(m);
  return m;
}
// Rounded edges catch highlights where sharp box facets read fake.
export function roundedBox(w,h,d,r,mat,x=0,y=0,z=0,parent=null){
  const m=new THREE.Mesh(new RoundedBoxGeometry(w,h,d,3,r),mat);
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  if(parent) parent.add(m);
  return m;
}
export function tubeBetween(a,b,r,mat,parent){
  const dir=V3(b.x-a.x,b.y-a.y,b.z-a.z); const len=dir.length();
  const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,8),mat);
  m.position.set((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
  m.quaternion.setFromUnitVectors(V3(0,1,0),dir.normalize());
  m.castShadow=true; if(parent) parent.add(m);
  return m;
}

// Disposes geometries and per-object materials/maps under root. Shared materials
// (userData.shared) and the global softCircleTex outlive any single object, so skip them.
export function disposeObject(root){
  if(!root?.traverse) return;
  const geos=new Set(), mats=new Set(), texs=new Set();
  root.traverse(o=>{
    if(o.geometry && !geos.has(o.geometry)){ geos.add(o.geometry); o.geometry.dispose(); }
    if(!o.material) return;
    for(const m of Array.isArray(o.material)?o.material:[o.material]){
      if(!m || m.userData?.shared || mats.has(m)) continue;
      mats.add(m);
      if(m.map && m.map!==softCircleTex && !texs.has(m.map)){ texs.add(m.map); m.map.dispose(); }
      m.dispose();
    }
  });
}

