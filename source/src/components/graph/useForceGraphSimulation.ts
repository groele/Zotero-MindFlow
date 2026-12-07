import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initializeGraphPositions, stepForceLayout } from '../../core/graph/forceLayout';
import type { GraphEdge, GraphNode } from '../../core/graph/graphTypes';

interface UseForceGraphSimulationOptions {
  nodes: GraphNode[];
  edges: GraphEdge[];
  containerRef: React.RefObject<HTMLDivElement | null>;
}

export function useForceGraphSimulation({
  nodes,
  edges,
  containerRef,
}: UseForceGraphSimulationOptions) {
  const [simTick, setSimTick] = useState(0);
  const simNodesRef = useRef<GraphNode[]>([]);
  const rafRef = useRef<number | null>(null);

  const startSimulation = useCallback((resetPositions = false) => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const width = containerRef.current?.clientWidth || 900;
    const height = containerRef.current?.clientHeight || 620;
    const prevById = new Map(simNodesRef.current.map((n) => [n.id, n]));
    const seeded = nodes.map((n) => {
      const prev = !resetPositions ? prevById.get(n.id) : undefined;
      return prev
        ? { ...n, x: prev.x, y: prev.y, vx: prev.vx, vy: prev.vy, pinned: prev.pinned }
        : { ...n };
    });
    const needsInit = seeded.filter((n) => n.x === 0 && n.y === 0);
    if (needsInit.length === seeded.length || resetPositions) {
      simNodesRef.current = initializeGraphPositions(seeded, width, height);
    } else {
      const initialized = initializeGraphPositions(needsInit, width, height);
      const initMap = new Map(initialized.map((n) => [n.id, n]));
      simNodesRef.current = seeded.map((n) => initMap.get(n.id) || n);
    }

    let steps = 0;
    const tick = () => {
      const energy = stepForceLayout(simNodesRef.current, edges, { width, height });
      steps++;
      setSimTick((t) => (t + 1) % 1000000);
      if (steps < 140 && energy > 0.08) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [nodes, edges, containerRef]);

  useEffect(() => {
    startSimulation(false);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [startSimulation]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nodeMap = useMemo(() => new Map(simNodesRef.current.map((n) => [n.id, n])), [simTick, nodes]);

  const pinNodePosition = useCallback((nodeId: string, x: number, y: number) => {
    const target = simNodesRef.current.find((n) => n.id === nodeId);
    if (!target) return;
    target.x = x;
    target.y = y;
    target.pinned = true;
    setSimTick((t) => (t + 1) % 1000000);
  }, []);

  return {
    simNodesRef,
    nodeMap,
    startSimulation,
    pinNodePosition,
  };
}
