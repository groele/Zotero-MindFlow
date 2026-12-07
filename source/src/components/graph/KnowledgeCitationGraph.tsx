import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MindMapDocument, RelationshipLink, ThemeColors } from '../../core/model/types';
import {
  buildMindMapConceptGraph,
  filterGraph,
  mergeConceptAndCitationGraph,
} from '../../core/graph/citationGraphBuilder';
import { initializeGraphPositions, stepForceLayout } from '../../core/graph/forceLayout';
import type { GraphBuildStats, GraphCollectionSummary, GraphFilterOptions, GraphNode } from '../../core/graph/graphTypes';
import { fetchLibraryCitationGraph, type CitationGraphSnapshot } from '../../services/zotero/zoteroCitationGraph';
import { locateItemInZotero, openItemPdfInZotero } from '../../services/zotero/zoteroBridge';
import { uiText } from '../../services/zotero/zoteroEnvironment';
import { KnowledgeGraphControls } from './KnowledgeGraphControls';
import { KnowledgeGraphInspector } from './KnowledgeGraphInspector';

interface KnowledgeCitationGraphProps {
  doc: MindMapDocument;
  relationships: RelationshipLink[];
  theme: ThemeColors;
  onFocusMindMapNode: (nodeId: string) => void;
  onAddPaperToMindMap?: (node: GraphNode) => void;
  onClose: () => void;
}

const DEFAULT_FILTERS: GraphFilterOptions = {
  showConceptEdges: true,
  showCitationEdges: true,
  minDegree: 0,
  isolateComponentOf: null,
  scope: 'all',
  searchQuery: '',
};

export const KnowledgeCitationGraph: React.FC<KnowledgeCitationGraphProps> = ({
  doc,
  relationships,
  theme,
  onFocusMindMapNode,
  onAddPaperToMindMap,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [citationSnapshot, setCitationSnapshot] = useState<CitationGraphSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0, scale: 1 });
  const [filters, setFilters] = useState<GraphFilterOptions>(DEFAULT_FILTERS);
  const [simTick, setSimTick] = useState(0);
  const simNodesRef = useRef<GraphNode[]>([]);
  const draggingRef = useRef<{ mode: 'pan' | 'node'; nodeId?: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const loadCitationData = useCallback(async (forceRefresh = false) => {
    setIsLoading(true);
    try {
      const snap = await fetchLibraryCitationGraph({ forceRefresh, maxNodes: 350 });
      setCitationSnapshot(snap);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCitationData(false);
  }, [loadCitationData]);

  const conceptGraph = useMemo(() => buildMindMapConceptGraph(doc, relationships), [doc, relationships]);
  const mergedGraph = useMemo(
    () => mergeConceptAndCitationGraph(conceptGraph, citationSnapshot),
    [conceptGraph, citationSnapshot],
  );
  const filtered = useMemo(
    () => filterGraph(mergedGraph.nodes, mergedGraph.edges, filters),
    [mergedGraph.nodes, mergedGraph.edges, filters],
  );

  const startSimulation = useCallback((resetPositions = false) => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const width = containerRef.current?.clientWidth || 900;
    const height = containerRef.current?.clientHeight || 620;
    const prevById = new Map(simNodesRef.current.map((n) => [n.id, n]));
    const seeded = filtered.nodes.map((n) => {
      const prev = !resetPositions ? prevById.get(n.id) : undefined;
      return prev ? { ...n, x: prev.x, y: prev.y, vx: prev.vx, vy: prev.vy, pinned: prev.pinned } : { ...n };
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
      const energy = stepForceLayout(simNodesRef.current, filtered.edges, { width, height });
      steps++;
      setSimTick((t) => (t + 1) % 1000000);
      if (steps < 140 && energy > 0.08) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [filtered.nodes, filtered.edges]);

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
  const nodeMap = useMemo(() => new Map(simNodesRef.current.map((n) => [n.id, n])), [simTick, filtered.nodes]);

  const activeFocusId = hoveredNodeId || selectedNodeId;
  const neighborSet = useMemo(() => {
    if (!activeFocusId) return null;
    const set = new Set<string>([activeFocusId]);
    for (const e of filtered.edges) {
      if (e.source === activeFocusId) set.add(e.target);
      if (e.target === activeFocusId) set.add(e.source);
    }
    return set;
  }, [activeFocusId, filtered.edges]);

  const focusAndCenterNode = useCallback((nodeId: string) => {
    setSelectedNodeId(nodeId);
    const node = nodeMap.get(nodeId);
    const width = containerRef.current?.clientWidth || 900;
    const height = containerRef.current?.clientHeight || 620;
    if (node) {
      setPan((p) => ({
        ...p,
        x: width / 2 - node.x * p.scale,
        y: height / 2 - node.y * p.scale,
      }));
    }
  }, [nodeMap]);

  const fitView = useCallback(() => {
    const nodes = simNodesRef.current;
    if (!nodes.length || !containerRef.current) {
      setPan({ x: 0, y: 0, scale: 1 });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x));
    const maxX = Math.max(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxY = Math.max(...nodes.map((n) => n.y));
    const w = containerRef.current.clientWidth;
    const h = containerRef.current.clientHeight;
    const spanX = Math.max(200, maxX - minX + 120);
    const spanY = Math.max(200, maxY - minY + 120);
    const scale = Math.max(0.25, Math.min(1.5, Math.min(w / spanX, h / spanY)));
    setPan({
      scale,
      x: w / 2 - ((minX + maxX) / 2) * scale,
      y: h / 2 - ((minY + maxY) / 2) * scale,
    });
  }, []);

  const handleMouseMove = (e: React.MouseEvent) => {
    const drag = draggingRef.current;
    if (!drag) return;
    if (drag.mode === 'pan') {
      setPan((p) => ({ ...p, x: drag.origX + (e.clientX - drag.startX), y: drag.origY + (e.clientY - drag.startY) }));
    } else if (drag.mode === 'node' && drag.nodeId) {
      const target = simNodesRef.current.find((n) => n.id === drag.nodeId);
      if (target) {
        target.x = drag.origX + (e.clientX - drag.startX) / pan.scale;
        target.y = drag.origY + (e.clientY - drag.startY) / pan.scale;
        target.pinned = true;
        setSimTick((t) => (t + 1) % 1000000);
      }
    }
  };

  const handleMouseUp = () => { draggingRef.current = null; };
  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) || null : null;
  const collections: GraphCollectionSummary[] = citationSnapshot?.collections || [];
  const stats: GraphBuildStats | null = citationSnapshot?.stats || null;

  return (
    <div
      className={`absolute inset-0 z-30 flex flex-col ${theme.isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'}`}
      style={{ backgroundColor: theme.background, color: theme.text }}
    >
      <KnowledgeGraphControls
        filters={filters}
        onChangeFilters={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
        collections={collections}
        stats={stats}
        visibleNodeCount={filtered.nodes.length}
        visibleEdgeCount={filtered.edges.length}
        selectedNodeLabel={selectedNode?.label}
        isLoading={isLoading}
        onRefresh={() => { void loadCitationData(true); }}
        onRelayout={() => startSimulation(true)}
        onFitView={fitView}
        onClose={onClose}
      />

      <div
        ref={containerRef}
        className="relative flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-graph-node]')) return;
          setSelectedNodeId(null);
          draggingRef.current = { mode: 'pan', startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
        }}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={(e) => {
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          setPan((p) => ({ ...p, scale: Math.max(0.2, Math.min(3, p.scale * factor)) }));
        }}
      >
        <svg className="w-full h-full select-none">
          <defs>
            <marker id="arrow-citation" viewBox="0 0 10 10" refX="18" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0ea5e9" />
            </marker>
            <marker id="arrow-relation" viewBox="0 0 10 10" refX="18" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#f59e0b" />
            </marker>
            <marker id="arrow-concept" viewBox="0 0 10 10" refX="18" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8b5cf6" />
            </marker>
          </defs>

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${pan.scale})`}>
            {filtered.edges.map((edge) => {
              const s = nodeMap.get(edge.source);
              const t = nodeMap.get(edge.target);
              if (!s || !t) return null;
              const isCitation = edge.kind === 'citation' || edge.kind === 'zotero-relation';
              const stroke =
                edge.kind === 'citation' ? '#0ea5e9' : edge.kind === 'zotero-relation' ? '#f59e0b' : edge.kind === 'relationship' ? '#10b981' : '#8b5cf6';
              const dimmed = neighborSet && (!neighborSet.has(s.id) || !neighborSet.has(t.id));
              return (
                <line
                  key={edge.id}
                  x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                  stroke={stroke}
                  strokeWidth={dimmed ? 1 : isCitation ? 1.8 : 1.5}
                  strokeDasharray={isCitation ? undefined : '5 4'}
                  strokeOpacity={dimmed ? 0.14 : 0.72}
                  markerEnd={edge.kind === 'citation' ? 'url(#arrow-citation)' : edge.kind === 'zotero-relation' ? 'url(#arrow-relation)' : 'url(#arrow-concept)'}
                />
              );
            })}

            {simNodesRef.current.map((node) => {
              const isSelected = node.id === selectedNodeId;
              const isMatched = filtered.matchedIds.has(node.id);
              const dimmed = (neighborSet && !neighborSet.has(node.id)) || (filtered.matchedIds.size > 0 && !isMatched && !isSelected);
              const radius = Math.min(18, 7 + Math.sqrt(node.degree + 1) * 2.4);
              const fill = node.kind === 'hybrid' ? '#f59e0b' : node.kind === 'paper' ? '#0ea5e9' : '#8b5cf6';
              return (
                <g
                  key={node.id}
                  data-graph-node={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  opacity={dimmed ? 0.22 : 1}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId((cur) => (cur === node.id ? null : cur))}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    draggingRef.current = { mode: 'node', nodeId: node.id, startX: e.clientX, startY: e.clientY, origX: node.x, origY: node.y };
                  }}
                  onClick={(e) => { e.stopPropagation(); setSelectedNodeId(node.id); }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (node.mindmapNodeId) onFocusMindMapNode(node.mindmapNodeId);
                    else if (node.zoteroUri || node.zoteroKey || node.doi) {
                      void locateItemInZotero(node.zoteroUri || node.zoteroKey || node.doi || '', node.label, { libraryID: node.libraryID });
                    }
                  }}
                >
                  <circle
                    r={radius} fill={fill}
                    stroke={isSelected || isMatched ? '#ffffff' : theme.isDark ? '#0f172a' : '#ffffff'}
                    strokeWidth={isSelected || isMatched ? 3 : 1.5}
                  />
                  <text y={radius + 12} textAnchor="middle" fontSize={10} fill={theme.isDark ? '#cbd5e1' : '#334155'} className="pointer-events-none font-medium">
                    {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {isLoading && filtered.nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="px-4 py-2.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-xs shadow-lg">
              {uiText('正在构建文库引文索引...', 'Building library citation index...')}
            </div>
          </div>
        )}

        {!isLoading && filtered.nodes.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-auto">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {uiText('当前筛选条件下暂无节点。', 'No nodes match the current filters.')}
            </p>
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-600 text-white hover:bg-sky-700"
            >
              {uiText('重置筛选', 'Reset Filters')}
            </button>
          </div>
        )}

        <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-[11px] shadow-sm backdrop-blur">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-sky-500" />{uiText('Zotero 文献', 'Zotero Paper')}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-violet-500" />{uiText('概念/双链', 'Concept/Wikilink')}</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" />{uiText('文库+导图双栖', 'Library+Map')}</span>
          <span className="text-slate-400">· {uiText('单击聚焦 · 双击打开', 'Click to focus · Double-click to open')}</span>
        </div>

        {selectedNode && (
          <KnowledgeGraphInspector
            node={selectedNode}
            edges={filtered.edges}
            nodeMap={nodeMap}
            isIsolated={filters.isolateComponentOf === selectedNode.id}
            onSelectNeighbor={focusAndCenterNode}
            onToggleIsolate={(id) => setFilters((prev) => ({ ...prev, isolateComponentOf: prev.isolateComponentOf === id ? null : id }))}
            onLocateInZotero={(n) => { void locateItemInZotero(n.zoteroUri || n.zoteroKey || n.doi || '', n.label, { libraryID: n.libraryID }); }}
            onOpenPdf={(n) => { void openItemPdfInZotero(n.zoteroUri || n.zoteroKey || n.doi || '', n.label); }}
            onFocusInMindMap={(mmId) => onFocusMindMapNode(mmId)}
            onAddPaperToMindMap={onAddPaperToMindMap}
            onClose={() => setSelectedNodeId(null)}
          />
        )}
      </div>
    </div>
  );
};
