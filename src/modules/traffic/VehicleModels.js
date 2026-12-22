/** Port traffic: riders, coaches and two-wheeled cargo carts (id `chariot`). One instanced geometry per style and detail level, +Z forward, in metres. */
import * as THREE from 'three';
import { MeshBuilder, lin } from './Geometry.js';
import { tricorn } from './PedestrianModel.js';

export const VEHICLE_SPECS = {
  horse:   { len: 2.9, wid: 0.94, weight: 0.45, vmax: 1 },
  coach:   { len: 6.6, wid: 1.94, weight: 0.30, vmax: 0.75, wheelR: 0.55 },
  chariot: { len: 4.9, wid: 1.72, weight: 0.25, vmax: 0.88, wheelR: 0.62 },
};
export const VEHICLE_IDS = Object.keys(VEHICLE_SPECS);
export const PAINT_COLOURS = [
  [32, 0x814028], [19, 0x432a22], [14, 0xc48148], [11, 0x31272a], [13, 0xe6d6bb], [11, 0x9b5638],
];
export const BOX_COLOURS = [0x5e241b, 0x23403c, 0x26303f, 0x6f4a22, 0x47232c, 0x2f3a2c];

const colour = hex => ({ color: lin(hex) });
const coat = { paint: 1 }, livery = { paint2: 1 };
const dark = colour(0x291e1a), wood = colour(0x6a4a30), brass = colour(0xb98a34);
const skin = colour(0xc98859), linen = colour(0xc2ae82), glass = colour(0x1c3037);
const cooper = colour(0x6b4527);
const sides = [-1, 1];

// A tapered length of bone, timber or leather. Constructed once at load time.
function rod(b, from, to, r, end, style, n = 6) {
  const axis = new THREE.Vector3().subVectors(new THREE.Vector3(...to), new THREE.Vector3(...from)).normalize();
  const u = new THREE.Vector3(...(Math.abs(axis.x) < 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(axis).normalize();
  const v = new THREE.Vector3().crossVectors(axis, u);
  const i0 = b.p.length / 3;
  for (let i = 0; i < n; i++) {
    const a = i * 2 * Math.PI / n;
    const {x, y, z} = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
    b.vert(from[0] + r*x, from[1] + r*y, from[2] + r*z, x, y, z, style);
    b.vert(to[0] + end*x, to[1] + end*y, to[2] + end*z, x, y, z, style);
  }
  for (let i = 0; i < n; i++) {
    const j = i0 + 2*i, k = i0 + 2*((i+1) % n);
    b.quad(j, k, k+1, j+1);
    if (i && i < n-1) { b.tri(i0, k, j); b.tri(i0+1, j+1, k+1); }
  }
}

function horse(b, z, near) {
  const p = (y, dz) => [0, y, z + dz];
  if (near) {
    const sections = [[-0.93,0.15,1.05,1.42],[-0.72,0.34,0.88,1.57],[-0.35,0.35,0.84,1.50],
      [0,0.38,0.81,1.48],[0.43,0.34,0.88,1.57],[0.70,0.22,1.01,1.45],[0.78,0.09,1.14,1.39]];
    b.loft(sections.map(([dz,hw,y0,y1]) => ({z:z+dz,hw,y0,y1,rt:hw,rb:hw})),
      {res:{nb:2,ns:1,nt:2},style:()=>coat});
  } else rod(b,p(1.2,-0.84),p(1.2,0.62),0.37,0.36,coat);
  rod(b,p(1.22,0.38),p(1.94,0.79),0.31,0.15,coat,near?9:5);
  rod(b,p(1.52,0.26),p(2.04,0.72),0.095,0.055,dark,4);
  rod(b,p(1.93,0.78),p(1.63,1.26),0.20,0.115,coat);
  rod(b,p(1.40,-0.85),p(0.51,-1.19),0.08,0.12,dark,5);
  if (near) {
    rod(b,p(2.0,0.95),p(1.79,1.18),0.043,0.028,linen,5);
    rod(b,p(1.70,1.15),p(1.67,1.2),0.143,0.14,dark);
    rod(b,p(1.65,1.23),p(1.60,1.31),0.127,0.10,dark);
    rod(b,p(1.31,0.43),p(1.39,0.47),0.34,0.34,dark,10);
  }
  for (const s of sides) {
    rod(b,[s*0.095,2.02,z+0.79],[s*0.12,2.23,z+0.78],0.065,0.01,coat,4);
    if (near) {
      b.box(s*0.164,1.928,z+0.94,0.052,0.051,0.063,dark);
      rod(b,[s*0.12,2.07,z+0.76],[s*0.16,1.65,z+1.14],0.019,0.019,dark,4);
      b.box(s*0.167,1.72,z+1.10,0.05,0.06,0.06,brass);
    }
    for (const front of [false,true]) {
      // Diagonal pairs trot together. The pastern folds on the return stroke.
      const x = s*0.21, foot = z + (front ? 0.46 : -0.61);
      const pivot = [x,1.19,foot], knee = [x,0.55,foot+(front?0.05:-0.12)];
      const limb = front === (s > 0) ? 1 : 2;
      const style = { ...coat, limb, pivot };
      if (near) {
        rod(b,pivot,[x,0.81,foot+(front?-0.05:0.14)],0.16,0.106,style);
        rod(b,[x,0.85,foot+(front?-0.05:0.14)],knee,0.105,0.066,style);
        rod(b,knee,[x,0.10,foot],0.07,0.048,{...dark,limb,pivot},5);
        b.box(x,0.073,foot+0.025,0.135,0.145,0.19,{...dark,limb,pivot});
      } else rod(b,pivot,[x,0.02,foot],0.105,0.06,style,4);
    }
  }
}

function driver(b, z, seat, mounted, near) {
  rod(b,[0,seat,z],[0,seat+0.56,z+0.03],0.18,0.229,livery);
  rod(b,[0,seat+0.54,z+0.045],[0,seat+0.84,z+0.045],0.135,0.148,skin);
  tricorn(b,0,seat+0.80,z+0.03,0.27,dark,near?brass:dark,near?12:6);
  if (near) {
    rod(b,[0,seat+0.115,z],[0,seat+0.17,z],0.201,0.207,brass);
    b.box(0,seat+0.52,z+0.215,0.12,0.18,0.055,linen);
  }
  for (const s of sides) {
    const knee = [s*(mounted?0.38:0.15),seat-0.15,z+0.31];
    const boot = [knee[0],knee[1]-0.43,knee[2]-0.065];
    rod(b,[s*0.13,seat,z],knee,0.105,0.08,dark,5);
    rod(b,knee,boot,0.085,0.069,dark,5);
    if (near) {
      b.box(boot[0],boot[1],boot[2]+0.05,0.145,0.11,0.24,dark);
      rod(b,[s*0.19,seat+0.47,z],[s*0.16,seat+0.23,z+0.41],0.089,0.061,livery);
      b.box(s*0.16,seat+0.23,z+0.41,0.117,0.10,0.13,skin);
    }
  }
}

function wheels(b, spec, z, near) {
  const r = spec.wheelR, x = spec.wid/2 - 0.075;
  b.box(0,r,z,x*2,0.12,0.12,dark);
  for (const s of sides) {
    const pivot = [x*s,r,z];
    const style = { ...wood, limb:3, pivot };
    if (!near) {
      rod(b,[s*(x-0.06),r,z],[s*(x+0.06),r,z],r,r,dark,8);
      continue;
    }
    const rim = { ...dark, limb:3, pivot };
    const point = a => [s*x,r+Math.cos(a)*(r-0.036),z+Math.sin(a)*(r-0.036)];
    for (let i=0;i<20;i++) {
      const p = point(i*Math.PI/10);
      rod(b,p,point((i+1)*Math.PI/10),0.048,0.048,rim,5);
      if (!(i%2)) rod(b,pivot,p,0.028,0.022,style,4);
    }
    rod(b,[s*(x-0.065),r,z],[s*(x+0.097),r,z],0.11,0.085,brass,8);
  }
}

export function buildVehicleGeometry(id, lod = 0) {
  const b = new MeshBuilder(), spec = VEHICLE_SPECS[id];
  const near = lod === 0, mounted = id === 'horse', coach = id === 'coach';
  const z = mounted ? -0.04 : spec.len/2 - 1.40;
  horse(b,z,near);
  const seat = mounted ? 1.55 : coach ? 1.36 : 1.18;
  const driverZ = mounted ? z-0.10 : z-1.99;
  driver(b,driverZ,seat,mounted,near);
  if (mounted) {
    b.box(0,1.46,z-0.11,0.62,0.17,0.67,dark);
  } else {
    const back = -spec.len/2 + 0.1, front = driverZ + 0.5;
    const mid = (back+front)/2, len = front-back;
    for (const s of sides) {
      rod(b,[s*0.55,0.69,front-0.28],[s*0.42,1.25,z+0.49],0.058,0.045,wood,5);
    }
    b.box(0,0.69,mid,1.39,0.18,len,wood);
    if (coach) {
      for (const axle of [back+0.62,front-0.62]) wheels(b,spec,axle,near);
      const cabin = back+1.18;
      b.box(0,1.18,cabin,1.42,0.88,2.32,livery);
      b.box(0,1.95,cabin,1.39,0.68,2.27,glass);
      b.box(0,2.34,cabin,1.65,0.17,2.56,dark);
      b.box(0,2.45,cabin,1.37,0.12,2.27,livery);
      b.box(0,1.05,driverZ,1.28,0.52,0.48,wood);
      if (near) {
        for (const y of [0.91,1.56,2.26]) b.box(0,y,cabin,1.45,0.046,2.36,brass);
        for (const s of sides) {
          for (const dz of [-1.10,-0.43,0.43,1.10]) b.box(s*0.69,1.93,cabin+dz,0.08,0.7,0.072,wood);
          b.box(s*0.72,1.26,cabin,0.036,0.20,0.17,brass);
          b.box(s*0.78,0.50,cabin,0.31,0.08,0.71,dark);
          b.box(s*0.66,1.52,driverZ,0.13,0.24,0.13,linen);
        }
      }
    } else {
      // cargo cart: slatted sides, raked tailboard, and somebody else's rum
      const bed = 0.82;
      wheels(b,spec,mid-0.14,near);
      b.box(0,bed-0.06,mid,1.36,0.07,len,wood);
      b.box(0,1.10,driverZ+0.02,1.26,0.09,0.36,wood);
      for (const s of sides) {
        for (const y of near ? [1.02,1.24] : [1.12]) b.box(s*0.655,y,mid,0.05,near?0.12:0.36,len,wood);
        if (near) for (const dz of [-0.92,-0.3,0.32,0.92]) b.box(s*0.665,1.06,mid+dz,0.07,0.56,0.08,dark);
      }
      const cask = (x,z0) => {
        rod(b,[x,bed-0.02,z0],[x,bed+0.40,z0],0.25,0.31,cooper,near?9:5); rod(b,[x,bed+0.40,z0],[x,bed+0.82,z0],0.31,0.25,cooper,near?9:5);
        if (near) for (const y of [0.10,0.34,0.47,0.72]) rod(b,[x,bed+y-0.025,z0],[x,bed+y+0.025,z0],y<0.2||y>0.6?0.283:0.316,y<0.2||y>0.6?0.283:0.316,dark,9);
      };
      cask(-0.32,back+0.38); cask(0.32,back+0.40); cask(-0.02,back+0.96);
      if (near) for (const [x,z0,y] of [[0.40,back+1.10,0.16],[-0.42,back+1.12,0.14]]) rod(b,[x-0.16,bed+y,z0],[x+0.16,bed+y,z0],0.21,0.17,linen,7);
    }
  }
  if (near) for (const s of sides) {
    rod(b,[s*0.16,seat+0.23,driverZ+0.41],[s*0.17,1.69,z+1.15],0.014,0.014,dark,4);
  }
  const geo = b.geometry();
  geo.deleteAttribute('aLight');
  geo.deleteAttribute('aClass');
  return geo;
}

export function buildShadowProxyGeometry(src) {
  src.computeBoundingBox();
  const size = src.boundingBox.getSize(new THREE.Vector3());
  const center = src.boundingBox.getCenter(new THREE.Vector3());
  return new THREE.BoxGeometry(size.x*0.89, size.y*0.68, size.z*0.88).translate(...center.toArray());
}
