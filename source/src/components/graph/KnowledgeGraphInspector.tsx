import React from 'react';
import {
  BookOpen, ExternalLink, FileText, GitFork, MapPin, PlusCircle, Sparkles, X,
} from 'lucide-react';
import { uiText } from '../../services/zotero/zoteroEnvironment';
import type { GraphEdge, GraphNode } from '../../core/graph/graphTypes';

interface KnowledgeGraphInspectorProps {
  node: GraphNode;
  edges: GraphEdge[];
  nodeMap: Map<string, GraphNode>;
  isIsolated: boolean;
  onSelectNeighbor: (nodeId: string) => void;
  onToggleIsolate: (nodeId: string) => void;
  onLocateInZotero: (node: GraphNode) => void;
  onOpenPdf: (node: GraphNode) => void;
  onFocusInMindMap: (mindmapNodeId: string) => void;
  onAddPaperToMindMap?: (node: GraphNode) => void;
  onClose: () => void;
}

export const KnowledgeGraphInspector: React.FC<KnowledgeGraphInspectorProps> = ({
  node,
  edges,
  nodeMap,
  isIsolated,
  onSelectNeighbor,
  onToggleIsolate,
  onLocateInZotero,
  onOpenPdf,
  onFocusInMindMap,
  onAddPaperToMindMap,
  onClose,
}) => {
  const outgoing = edges.filter((e) => e.source === node.id);
  const incoming = edges.filter((e) => e.target === node.id);

  const kindLabel =
    node.kind === 'hybrid'
      ? uiText('双栖节点 (文库 + 导图)', 'Hybrid (Library + Map)')
      : node.kind === 'paper'
      ? uiText('Zotero 文献', 'Zotero Paper')
      : uiText('概念 / 笔记节点', 'Concept / Note');

  const kindColor =
    node.kind === 'hybrid'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
      : node.kind === 'paper'
      ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
      : 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300';

  const renderNeighborList = (title: string, items: Array<{ edge: GraphEdge; targetId: string }>) => {
    if (!items.length) return null;
    return (
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          {title} ({items.length})
        </div>
        <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
          {items.map(({ edge, targetId }) => {
            const neighbor = nodeMap.get(targetId);
            if (!neighbor) return null;
            const isCitation = edge.kind === 'citation' || edge.kind === 'zotero-relation';
            return (
              <button
                key={edge.id}
                type="button"
                onClick={() => onSelectNeighbor(neighbor.id)}
                className="w-full text-left px-2 py-1.5 rounded-lg text-xs bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/70 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 transition-colors flex items-start gap-1.5"
              >
                <span className={`mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${isCitation ? 'bg-sky-500' : 'bg-violet-500'}`} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{neighbor.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {neighbor.year ? `${neighbor.year} · ` : ''}{edge.label || (isCitation ? uiText('引用关系', 'Citation') : uiText('概念关联', 'Concept link'))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside className="absolute top-14 right-3 w-76 max-h-[calc(100%-4.5rem)] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-xl backdrop-blur p-3.5 space-y-3 z-20">
      <div className="flex items-start justify-between gap-2">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${kindColor}`}>
          {node.kind === 'concept' ? <Sparkles className="w-3 h-3" /> : <BookOpen className="w-3 h-3" />}
          {kindLabel}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={uiText('关闭详情', 'Close inspector')}
          className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">{node.label}</h3>
        {node.authors && node.authors.length > 0 && (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {node.authors.join(', ')}{node.year ? ` (${node.year})` : ''}
          </p>
        )}
        {node.doi && (
          <p className="text-[11px] font-mono text-sky-600 dark:text-sky-400 break-all">DOI: {node.doi}</p>
        )}
        {node.subtitle && !node.authors?.length && (
          <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-3">{node.subtitle}</p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/80 py-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-100">{node.outDegree}</div>
          <div className="text-slate-500">{uiText('引用/出度', 'Out')}</div>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/80 py-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-100">{node.inDegree}</div>
          <div className="text-slate-500">{uiText('被引/入度', 'In')}</div>
        </div>
        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/80 py-1.5">
          <div className="font-bold text-slate-800 dark:text-slate-100">{node.degree}</div>
          <div className="text-slate-500">{uiText('总连接', 'Degree')}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(node.zoteroUri || node.zoteroKey || node.doi) && (
          <>
            <button
              type="button"
              onClick={() => onLocateInZotero(node)}
              className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-700 text-white transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{uiText('定位文献', 'Locate')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenPdf(node)}
              className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </>
        )}
        {node.mindmapNodeId ? (
          <button
            type="button"
            onClick={() => onFocusInMindMap(node.mindmapNodeId!)}
            className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-600 hover:bg-violet-700 text-white transition-colors"
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>{uiText('在导图中聚焦', 'Focus in Map')}</span>
          </button>
        ) : (
          node.kind === 'paper' && onAddPaperToMindMap && (
            <button
              type="button"
              onClick={() => onAddPaperToMindMap(node)}
              className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{uiText('加入当前导图', 'Add to Map')}</span>
            </button>
          )
        )}
        <button
          type="button"
          onClick={() => onToggleIsolate(node.id)}
          className={`w-full flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            isIsolated
              ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <GitFork className="w-3.5 h-3.5" />
          <span>{isIsolated ? uiText('取消隔离连通分量', 'Exit Component Isolation') : uiText('仅看此连通分量', 'Isolate Component')}</span>
        </button>
      </div>

      {renderNeighborList(uiText('引出 / 指向', 'Cites / Links To'), outgoing.map((edge) => ({ edge, targetId: edge.target })))}
      {renderNeighborList(uiText('被引用 / 来源', 'Cited By / From'), incoming.map((edge) => ({ edge, targetId: edge.source })))}
    </aside>
  );
};
