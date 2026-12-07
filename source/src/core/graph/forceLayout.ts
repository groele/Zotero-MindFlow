import type { GraphEdge, GraphNode } from './graphTypes';

export interface ForceLayoutOptions {
  width: number;
  height: number;
  repulsion?: number;
  springLength?: number;
  springStrength?: number;
  gravity?: number;
  damping?: number;
  maxSpeed?: number;
}

/**
 * Deterministic golden-angle spiral placement so nodes start well-spread
 * and never stack at the origin.
 */
export function initializeGraphPositions(nodes: GraphNode[], width = 900, height = 620): GraphNode[] {
  const cx = width / 2;
  const cy = height / 2;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const spacing = Math.max(36, Math.min(64, 420 / Math.max(1, Math.sqrt(nodes.length))));
  return nodes.map((node, i) => {
    if (node.pinned && (node.x !== 0 || node.y !== 0)) return node;
    const radius = spacing * Math.sqrt(i + 0.5);
    const theta = i * goldenAngle;
    return {
      ...node,
      x: cx + radius * Math.cos(theta),
      y: cy + radius * Math.sin(theta),
      vx: 0,
      vy: 0,
    };
  });
}

/**
 * Advances the force-directed simulation by one step and returns total kinetic energy.
 * Uses a spatial hash grid when node count > 100 to avoid O(N^2) slowdown.
 */
export function stepForceLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: ForceLayoutOptions,
): number {
  const n = nodes.length;
  if (n === 0) return 0;

  const cx = options.width / 2;
  const cy = options.height / 2;
  const repulsion = options.repulsion ?? 2600;
  const springLength = options.springLength ?? 125;
  const springStrength = options.springStrength ?? 0.045;
  const gravity = options.gravity ?? 0.015;
  const damping = options.damping ?? 0.82;
  const maxSpeed = options.maxSpeed ?? 24;

  const fx = new Float64Array(n);
  const fy = new Float64Array(n);
  const idxById = new Map<string, number>();
  for (let i = 0; i < n; i++) idxById.set(nodes[i].id, i);

  // 1. Repulsion (spatial grid cutoff for N > 100, pairwise for small graphs)
  if (n <= 100) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = nodes[i].x - nodes[j].x;
        const dy = nodes[i].y - nodes[j].y;
        const distSq = Math.max(196, dx * dx + dy * dy);
        const dist = Math.sqrt(distSq);
        const force = repulsion / distSq;
        const ux = (dx / dist) * force;
        const uy = (dy / dist) * force;
        fx[i] += ux;
        fy[i] += uy;
        fx[j] -= ux;
        fy[j] -= uy;
      }
    }
  } else {
    const cellSize = 220;
    const grid = new Map<string, number[]>();
    for (let i = 0; i < n; i++) {
      const gx = Math.floor(nodes[i].x / cellSize);
      const gy = Math.floor(nodes[i].y / cellSize);
      const key = `${gx},${gy}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }
    for (let i = 0; i < n; i++) {
      const gx = Math.floor(nodes[i].x / cellSize);
      const gy = Math.floor(nodes[i].y / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const bucket = grid.get(`${gx + ox},${gy + oy}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (j <= i) continue;
            const dx = nodes[i].x - nodes[j].x;
            const dy = nodes[i].y - nodes[j].y;
            const distSq = Math.max(196, dx * dx + dy * dy);
            if (distSq > cellSize * cellSize * 2) continue;
            const dist = Math.sqrt(distSq);
            const force = repulsion / distSq;
            const ux = (dx / dist) * force;
            const uy = (dy / dist) * force;
            fx[i] += ux;
            fy[i] += uy;
            fx[j] -= ux;
            fy[j] -= uy;
          }
        }
      }
    }
  }

  // 2. Spring attraction along edges
  for (const edge of edges) {
    const si = idxById.get(edge.source);
    const ti = idxById.get(edge.target);
    if (si === undefined || ti === undefined) continue;
    const dx = nodes[ti].x - nodes[si].x;
    const dy = nodes[ti].y - nodes[si].y;
    const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const targetLen = edge.kind === 'wikilink' || edge.kind === 'relationship' ? springLength * 0.85 : springLength;
    const force = (dist - targetLen) * springStrength;
    const ux = (dx / dist) * force;
    const uy = (dy / dist) * force;
    fx[si] += ux;
    fy[si] += uy;
    fx[ti] -= ux;
    fy[ti] -= uy;
  }

  // 3. Center gravity + integrate velocity & position
  let kineticEnergy = 0;
  for (let i = 0; i < n; i++) {
    const node = nodes[i];
    if (node.pinned) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    fx[i] += (cx - node.x) * gravity;
    fy[i] += (cy - node.y) * gravity;

    let vx = (node.vx + fx[i]) * damping;
    let vy = (node.vy + fy[i]) * damping;
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed > maxSpeed) {
      vx = (vx / speed) * maxSpeed;
      vy = (vy / speed) * maxSpeed;
    }
    node.vx = vx;
    node.vy = vy;
    node.x += vx;
    node.y += vy;
    kineticEnergy += vx * vx + vy * vy;
  }

  return kineticEnergy;
}
