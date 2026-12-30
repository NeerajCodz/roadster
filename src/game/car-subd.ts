/**
 * Self-contained Catmull-Clark subdivision, revolution (lathe), and manifold automotive
 * sleeve-cage utilities used to generate production-grade procedural supercar geometry.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Edge sharpness value for an infinitely sharp crease. */
export const HARD = Number.POSITIVE_INFINITY;

export type Vec3 = [number, number, number];

export interface Cage {
  /** Flat xyz positions. */
  positions: number[];
  /** Faces as vertex index loops, counter-clockwise when seen from outside. */
  faces: number[][];
  /** Material id per face. */
  faceMat: number[];
  /** Crease sharpness per undirected edge (see edgeKey). Missing edges are smooth. */
  creases: Map<number, number>;
  /** Vertices that are kept fixed (sharp corners). */
  corners: Set<number>;
}

const KEY_BASE = 1 << 22;

/** Order-independent key of the edge between vertices a and b. */
export const edgeKey = (a: number, b: number) => (a < b ? a * KEY_BASE + b : b * KEY_BASE + a);

export function emptyCage(): Cage {
  return { positions: [], faces: [], faceMat: [], creases: new Map(), corners: new Set() };
}

interface EdgeTable {
  v0: Int32Array;
  v1: Int32Array;
  f0: Int32Array;
  f1: Int32Array;
  sharp: Float64Array;
  index: Map<number, number>;
}

function buildEdges(cage: Cage): EdgeTable {
  const index = new Map<number, number>();
  const v0: number[] = [];
  const v1: number[] = [];
  const f0: number[] = [];
  const f1: number[] = [];
  cage.faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = edgeKey(a, b);
      const existing = index.get(key);
      if (existing === undefined) {
        index.set(key, v0.length);
        v0.push(a);
        v1.push(b);
        f0.push(f);
        f1.push(-1);
      } else {
        if (f1[existing] !== -1) throw new Error(`non-manifold edge ${a}-${b}`);
        if (v0[existing] === a)
          throw new Error(`inconsistent face winding at edge ${a}-${b} (faces ${f0[existing]} and ${f})`);
        f1[existing] = f;
      }
    }
  });
  const sharp = new Float64Array(v0.length);
  for (let e = 0; e < v0.length; e++) sharp[e] = cage.creases.get(edgeKey(v0[e], v1[e])) ?? 0;
  return {
    v0: Int32Array.from(v0),
    v1: Int32Array.from(v1),
    f0: Int32Array.from(f0),
    f1: Int32Array.from(f1),
    sharp,
    index,
  };
}

/** One level of Catmull-Clark subdivision (DeRose et al. 1998 semi-sharp creases). */
export function subdivideOnce(cage: Cage): Cage {
  const P = cage.positions;
  const nV = P.length / 3;
  const nF = cage.faces.length;
  const E = buildEdges(cage);
  const nE = E.v0.length;

  const fp = new Float64Array(nF * 3);
  cage.faces.forEach((face, f) => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const v of face) {
      x += P[v * 3];
      y += P[v * 3 + 1];
      z += P[v * 3 + 2];
    }
    fp[f * 3] = x / face.length;
    fp[f * 3 + 1] = y / face.length;
    fp[f * 3 + 2] = z / face.length;
  });

  const ep = new Float64Array(nE * 3);
  for (let e = 0; e < nE; e++) {
    const a = E.v0[e];
    const b = E.v1[e];
    const boundary = E.f1[e] < 0;
    const s = boundary ? HARD : E.sharp[e];
    for (let k = 0; k < 3; k++) {
      const mid = (P[a * 3 + k] + P[b * 3 + k]) / 2;
      if (s >= 1) {
        ep[e * 3 + k] = mid;
        continue;
      }
      const smooth =
        (P[a * 3 + k] + P[b * 3 + k] + fp[E.f0[e] * 3 + k] + fp[E.f1[e] * 3 + k]) / 4;
      ep[e * 3 + k] = s > 0 ? smooth + (mid - smooth) * s : smooth;
    }
  }

  const vEdges: number[][] = Array.from({ length: nV }, () => []);
  const vFaces: number[][] = Array.from({ length: nV }, () => []);
  for (let e = 0; e < nE; e++) {
    vEdges[E.v0[e]].push(e);
    vEdges[E.v1[e]].push(e);
  }
  cage.faces.forEach((face, f) => {
    for (const v of face) vFaces[v].push(f);
  });

  const vp = new Float64Array(nV * 3);
  for (let v = 0; v < nV; v++) {
    const edges = vEdges[v];
    const faces = vFaces[v];
    const px = P[v * 3];
    const py = P[v * 3 + 1];
    const pz = P[v * 3 + 2];
    if (edges.length === 0) {
      vp[v * 3] = px;
      vp[v * 3 + 1] = py;
      vp[v * 3 + 2] = pz;
      continue;
    }
    const sharpEdges: number[] = [];
    let boundary = false;
    for (const e of edges) {
      if (E.f1[e] < 0) {
        boundary = true;
        sharpEdges.push(e);
      } else if (E.sharp[e] > 0) {
        sharpEdges.push(e);
      }
    }
    const sharpness = (e: number) => (E.f1[e] < 0 ? HARD : E.sharp[e]);
    let sx = px;
    let sy = py;
    let sz = pz;
    if (!boundary) {
      const n = edges.length;
      let qx = 0;
      let qy = 0;
      let qz = 0;
      let rx = 0;
      let ry = 0;
      let rz = 0;
      for (const f of faces) {
        qx += fp[f * 3];
        qy += fp[f * 3 + 1];
        qz += fp[f * 3 + 2];
      }
      qx /= faces.length;
      qy /= faces.length;
      qz /= faces.length;
      for (const e of edges) {
        const a = E.v0[e];
        const b = E.v1[e];
        rx += (P[a * 3] + P[b * 3]) / 2;
        ry += (P[a * 3 + 1] + P[b * 3 + 1]) / 2;
        rz += (P[a * 3 + 2] + P[b * 3 + 2]) / 2;
      }
      rx /= n;
      ry /= n;
      rz /= n;
      sx = (qx + 2 * rx + (n - 3) * px) / n;
      sy = (qy + 2 * ry + (n - 3) * py) / n;
      sz = (qz + 2 * rz + (n - 3) * pz) / n;
    }
    const k = sharpEdges.length;
    let tx = sx;
    let ty = sy;
    let tz = sz;
    if (cage.corners.has(v) || k > 2) {
      let vs = 0;
      for (const e of sharpEdges) vs += Math.min(sharpness(e), 1);
      vs = cage.corners.has(v) || boundary ? 1 : vs / k;
      tx = sx + (px - sx) * vs;
      ty = sy + (py - sy) * vs;
      tz = sz + (pz - sz) * vs;
    } else if (k === 2) {
      const far = sharpEdges.map((e) => (E.v0[e] === v ? E.v1[e] : E.v0[e]));
      const cx = (6 * px + P[far[0] * 3] + P[far[1] * 3]) / 8;
      const cy = (6 * py + P[far[0] * 3 + 1] + P[far[1] * 3 + 1]) / 8;
      const cz = (6 * pz + P[far[0] * 3 + 2] + P[far[1] * 3 + 2]) / 8;
      const vs = boundary
        ? 1
        : Math.min(
            1,
            (Math.min(sharpness(sharpEdges[0]), 1e9) + Math.min(sharpness(sharpEdges[1]), 1e9)) / 2,
          );
      tx = sx + (cx - sx) * vs;
      ty = sy + (cy - sy) * vs;
      tz = sz + (cz - sz) * vs;
    }
    vp[v * 3] = tx;
    vp[v * 3 + 1] = ty;
    vp[v * 3 + 2] = tz;
  }

  const positions = new Array<number>((nV + nE + nF) * 3);
  for (let i = 0; i < nV * 3; i++) positions[i] = vp[i];
  for (let i = 0; i < nE * 3; i++) positions[nV * 3 + i] = ep[i];
  for (let i = 0; i < nF * 3; i++) positions[(nV + nE) * 3 + i] = fp[i];

  const faces: number[][] = [];
  const faceMat: number[] = [];
  const creases = new Map<number, number>();
  cage.faces.forEach((face, f) => {
    const n = face.length;
    const fv = nV + nE + f;
    for (let i = 0; i < n; i++) {
      const prev = face[(i + n - 1) % n];
      const cur = face[i];
      const next = face[(i + 1) % n];
      const eNext = nV + E.index.get(edgeKey(cur, next))!;
      const ePrev = nV + E.index.get(edgeKey(prev, cur))!;
      faces.push([cur, eNext, fv, ePrev]);
      faceMat.push(cage.faceMat[f]);
    }
  });
  for (let e = 0; e < nE; e++) {
    const s = E.sharp[e];
    if (s <= 0) continue;
    const child = s === HARD ? HARD : s - 1;
    if (child <= 0) continue;
    creases.set(edgeKey(E.v0[e], nV + e), child);
    creases.set(edgeKey(nV + e, E.v1[e]), child);
  }
  return { positions, faces, faceMat, creases, corners: new Set(cage.corners) };
}

export function subdivide(cage: Cage, levels: number): Cage {
  let mesh = cage;
  for (let i = 0; i < levels; i++) mesh = subdivideOnce(mesh);
  return mesh;
}

export interface MeshOutputOptions {
  splitSharpness?: number;
  autoSmoothAngle?: number;
}

function dist2(P: number[], a: number, b: number) {
  const dx = P[a * 3] - P[b * 3];
  const dy = P[a * 3 + 1] - P[b * 3 + 1];
  const dz = P[a * 3 + 2] - P[b * 3 + 2];
  return dx * dx + dy * dy + dz * dz;
}

/**
 * Converts a subdivided cage into one indexed BufferGeometry per material id with smooth
 * area-weighted normals split along hard creases, boundaries, and material borders,
 * plus clean triplanar/box-projected UVs for textured materials like carbon fiber.
 */
export function cageToGeometries(
  mesh: Cage,
  options: MeshOutputOptions = {},
): Map<number, THREE.BufferGeometry> {
  const P = mesh.positions;
  const split = options.splitSharpness ?? HARD;
  const autoCos = options.autoSmoothAngle === undefined ? -2 : Math.cos(options.autoSmoothAngle);
  const nF = mesh.faces.length;

  const fn = new Float64Array(nF * 3);
  mesh.faces.forEach((face, f) => {
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < face.length; i++) {
      const a = face[i] * 3;
      const b = face[(i + 1) % face.length] * 3;
      nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]);
      ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]);
      nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]);
    }
    fn[f * 3] = nx / 2;
    fn[f * 3 + 1] = ny / 2;
    fn[f * 3 + 2] = nz / 2;
  });

  const offset = new Int32Array(nF + 1);
  for (let f = 0; f < nF; f++) offset[f + 1] = offset[f] + mesh.faces[f].length;
  const parent = new Int32Array(offset[nF]);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const seen = new Map<number, number>();
  mesh.faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = edgeKey(a, b);
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, f * 8 + i);
        continue;
      }
      const g = Math.floor(other / 8);
      const j = other % 8;
      if (mesh.faceMat[g] !== mesh.faceMat[f]) continue;
      if ((mesh.creases.get(key) ?? 0) >= split) continue;
      if (autoCos > -2) {
        const la = Math.hypot(fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]) || 1;
        const lb = Math.hypot(fn[g * 3], fn[g * 3 + 1], fn[g * 3 + 2]) || 1;
        const dot =
          (fn[f * 3] * fn[g * 3] +
            fn[f * 3 + 1] * fn[g * 3 + 1] +
            fn[f * 3 + 2] * fn[g * 3 + 2]) /
          (la * lb);
        if (dot < autoCos) continue;
      }
      const gFace = mesh.faces[g];
      const ga = offset[g] + ((j + 1) % gFace.length);
      const gb = offset[g] + j;
      union(offset[f] + i, ga);
      union(offset[f] + ((i + 1) % face.length), gb);
    }
  });

  const acc = new Float64Array(parent.length * 3);
  mesh.faces.forEach((face, f) => {
    for (let i = 0; i < face.length; i++) {
      const r = find(offset[f] + i);
      acc[r * 3] += fn[f * 3];
      acc[r * 3 + 1] += fn[f * 3 + 1];
      acc[r * 3 + 2] += fn[f * 3 + 2];
    }
  });

  const builders = new Map<
    number,
    { pos: number[]; nor: number[]; uv: number[]; idx: number[]; map: Map<number, number> }
  >();
  mesh.faces.forEach((face, f) => {
    const mat = mesh.faceMat[f];
    let b = builders.get(mat);
    if (!b) {
      b = { pos: [], nor: [], uv: [], idx: [], map: new Map() };
      builders.set(mat, b);
    }
    const ids = face.map((v, i) => {
      const r = find(offset[f] + i);
      let id = b!.map.get(r);
      if (id === undefined) {
        id = b!.pos.length / 3;
        b!.map.set(r, id);
        const px = P[v * 3];
        const py = P[v * 3 + 1];
        const pz = P[v * 3 + 2];
        b!.pos.push(px, py, pz);
        const nx = acc[r * 3];
        const ny = acc[r * 3 + 1];
        const nz = acc[r * 3 + 2];
        const l = Math.hypot(nx, ny, nz) || 1;
        const ux = nx / l;
        const uy = ny / l;
        const uz = nz / l;
        b!.nor.push(ux, uy, uz);
        // Box-projected UV so twill carbon fiber / bump maps tile uniformly across panels.
        if (Math.abs(uy) >= Math.abs(ux) && Math.abs(uy) >= Math.abs(uz)) {
          b!.uv.push(px * 2.2, pz * 2.2);
        } else if (Math.abs(ux) >= Math.abs(uz)) {
          b!.uv.push(pz * 2.2, py * 2.2);
        } else {
          b!.uv.push(px * 2.2, py * 2.2);
        }
      }
      return id;
    });
    if (ids.length === 4) {
      const d02 = dist2(P, face[0], face[2]);
      const d13 = dist2(P, face[1], face[3]);
      if (d02 <= d13) b.idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
      else b.idx.push(ids[0], ids[1], ids[3], ids[1], ids[2], ids[3]);
    } else {
      for (let i = 1; i + 1 < ids.length; i++) b.idx.push(ids[0], ids[i], ids[i + 1]);
    }
  });

  const out = new Map<number, THREE.BufferGeometry>();
  for (const [mat, b] of builders) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geometry.setIndex(b.idx);
    out.set(mat, geometry);
  }
  return out;
}

/** Mirrors a half cage (x >= 0) across x = 0, welding seam vertices. */
export function mirrorX(half: Cage, eps = 1e-5): Cage {
  const n = half.positions.length / 3;
  const positions = half.positions.slice();
  const map = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    if (Math.abs(positions[v * 3]) < eps) {
      positions[v * 3] = 0;
      map[v] = v;
      continue;
    }
    map[v] = positions.length / 3;
    positions.push(-positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
  }
  const faces = half.faces.map((face) => face.slice());
  const faceMat = half.faceMat.slice();
  half.faces.forEach((face, f) => {
    faces.push(face.map((v) => map[v]).reverse());
    faceMat.push(half.faceMat[f]);
  });
  const creases = new Map(half.creases);
  for (const [key, s] of half.creases) {
    const a = Math.floor(key / KEY_BASE);
    const b = key % KEY_BASE;
    creases.set(edgeKey(map[a], map[b]), s);
  }
  const corners = new Set(half.corners);
  for (const v of half.corners) corners.add(map[v]);
  return { positions, faces, faceMat, creases, corners };
}

export class CageBuilder {
  readonly cage: Cage = emptyCage();

  vertex(p: Vec3): number {
    this.cage.positions.push(p[0], p[1], p[2]);
    return this.cage.positions.length / 3 - 1;
  }

  position(v: number): Vec3 {
    const P = this.cage.positions;
    return [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  }

  face(vertices: number[], mat: number): number {
    if (new Set(vertices).size !== vertices.length)
      throw new Error(`degenerate face ${vertices.join(',')}`);
    this.cage.faces.push(vertices);
    this.cage.faceMat.push(mat);
    return this.cage.faces.length - 1;
  }

  crease(a: number, b: number, sharpness = HARD) {
    const key = edgeKey(a, b);
    this.cage.creases.set(key, Math.max(this.cage.creases.get(key) ?? 0, sharpness));
  }

  creaseChain(chain: (number | undefined)[], sharpness = HARD) {
    for (let i = 0; i + 1 < chain.length; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      if (a !== undefined && b !== undefined && a !== b) this.crease(a, b, sharpness);
    }
  }

  corner(v: number) {
    this.cage.corners.add(v);
  }

  creaseMaterialBorders() {
    const owner = new Map<number, number>();
    this.cage.faces.forEach((face, f) => {
      for (let i = 0; i < face.length; i++) {
        const key = edgeKey(face[i], face[(i + 1) % face.length]);
        const other = owner.get(key);
        if (other === undefined) owner.set(key, f);
        else if (this.cage.faceMat[other] !== this.cage.faceMat[f]) this.cage.creases.set(key, HARD);
      }
    });
  }

  cornerMaterialTurns(minTurnDeg: number) {
    const owner = new Map<number, number>();
    const borders = new Map<number, number[]>();
    this.cage.faces.forEach((face, f) => {
      for (let i = 0; i < face.length; i++) {
        const a = face[i];
        const b = face[(i + 1) % face.length];
        const key = edgeKey(a, b);
        const other = owner.get(key);
        if (other === undefined) {
          owner.set(key, f);
          continue;
        }
        if (this.cage.faceMat[other] === this.cage.faceMat[f]) continue;
        for (const [v, w] of [
          [a, b],
          [b, a],
        ]) {
          if (!borders.has(v)) borders.set(v, []);
          borders.get(v)!.push(w);
        }
      }
    });
    const cosLimit = Math.cos(Math.PI - (minTurnDeg * Math.PI) / 180);
    for (const [v, ends] of borders) {
      if (ends.length !== 2) continue;
      const p = this.position(v);
      const a = this.position(ends[0]);
      const c = this.position(ends[1]);
      const u = [a[0] - p[0], a[1] - p[1], a[2] - p[2]];
      const w = [c[0] - p[0], c[1] - p[1], c[2] - p[2]];
      const cos =
        (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w) || 1);
      if (cos > cosLimit) this.corner(v);
    }
  }

  flange(
    chain: number[],
    target: (v: number, index: number) => Vec3,
    mat: number,
    sharpness = HARD,
  ): number[] {
    const directed = new Set<string>();
    for (const face of this.cage.faces) {
      for (let i = 0; i < face.length; i++) directed.add(`${face[i]}>${face[(i + 1) % face.length]}`);
    }
    const partner = chain.map((v, i) => this.vertex(target(v, i)));
    for (let i = 0; i + 1 < chain.length; i++) {
      const a = chain[i];
      const b = chain[i + 1];
      const a2 = partner[i];
      const b2 = partner[i + 1];
      if (directed.has(`${a}>${b}`)) this.face([b, a, a2, b2], mat);
      else if (directed.has(`${b}>${a}`)) this.face([a, b, b2, a2], mat);
      else throw new Error(`flange: ${a}-${b} is not a boundary edge`);
      if (sharpness > 0) this.crease(a, b, sharpness);
    }
    return partner;
  }
}

/** Seamless analytic-normal LatheGeometry around +Y with optional hard corners. */
export function lathe(
  profile: [number, number][],
  segments: number,
  phiStart = 0,
): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry(
    profile.map(([r, h]) => new THREE.Vector2(r, h)),
    segments,
    phiStart,
    Math.PI * 2,
  );
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const n = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i);
    if (Math.hypot(position.getX(i), position.getZ(i)) < 1e-9) n.set(0, Math.sign(n.y) || 1, 0);
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

export function latheWithCorners(
  profile: [number, number][],
  segments: number,
  corners: number[],
  phiStart = 0,
): THREE.BufferGeometry {
  const cuts = [...new Set(corners)]
    .filter((i) => i > 0 && i < profile.length - 1)
    .sort((a, b) => a - b);
  const bounds = [0, ...cuts, profile.length - 1];
  const pieces: THREE.BufferGeometry[] = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    pieces.push(lathe(profile.slice(bounds[k], bounds[k + 1] + 1), segments, phiStart));
  }
  return pieces.length === 1 ? pieces[0] : mergeGeometries(pieces)!;
}

/** Revolves a (radius, axial) profile about the X axis. */
export function revolveX(
  profile: [number, number][],
  segments: number,
  corners: number[] = [],
): THREE.BufferGeometry {
  const geometry = corners.length
    ? latheWithCorners(profile, segments, corners)
    : lathe(profile, segments);
  geometry.rotateZ(-Math.PI / 2);
  return geometry;
}

/** Converts a geometry to flat-shaded non-indexed triangles with crisp face normals. */
export function flatGeo(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geometry.index ? geometry.toNonIndexed() : geometry;
  out.computeVertexNormals();
  return out;
}

/** Safely merges mixed indexed and non-indexed geometries into one indexed geometry. */
export function weldGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = list.map((g) => {
    const copy = g.index ? g.clone() : mergeVertices(g.clone());
    if (!copy.getAttribute('uv')) {
      const count = copy.getAttribute('position').count;
      copy.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!copy.getAttribute('normal')) copy.computeVertexNormals();
    return copy;
  });
  return mergeGeometries(normalized)!;
}

export function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
