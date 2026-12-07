import React from 'react';
import {
  ArrowLeft, Filter, GitFork, LocateFixed, Network, RefreshCw, Search, X,
} from 'lucide-react';
import { uiText } from '../../services/zotero/zoteroEnvironment';
import type {
  GraphBuildStats,
  GraphCollectionSummary,
  GraphFilterOptions,
  GraphScope,
} from '../../core/graph/graphTypes';

interface KnowledgeGraphControlsProps {
  filters: GraphFilterOptions;
  onChangeFilters: (patch: Partial<GraphFilterOptions>) => void;
  collections: GraphCollectionSummary[];
  stats: GraphBuildStats | null;
  visibleNodeCount: number;
  visibleEdgeCount: number;
  selectedNodeLabel?: string;
  isLoading: boolean;
  onRefresh: () => void;
  onRelayout: () => void;
  onFitView: () => void;
  onClose: () => void;
}

export const KnowledgeGraphControls: React.FC<KnowledgeGraphControlsProps> = ({
  filters,
  onChangeFilters,
  collections,
  stats,
  visibleNodeCount,
  visibleEdgeCount,
  selectedNodeLabel,
  isLoading,
  onRefresh,
  onRelayout,
  onFitView,
  onClose,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur z-20">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          title={uiText('返回思维导图 (Esc)', 'Back to MindMap (Esc)')}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{uiText('返回导图', 'Back to Map')}</span>
        </button>

        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200">
          <Network className="w-3.5 h-3.5 text-sky-500" />
          <span className="font-semibold">{uiText('知识与引文图谱', 'Citation & Concept Graph')}</span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {visibleNodeCount} {uiText('节点', 'nodes')} · {visibleEdgeCount} {uiText('连线', 'edges')}
          </span>
          {stats && (
            <span
              className="hidden lg:inline text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
              title={uiText(`构建耗时 ${stats.buildMs}ms`, `Build time ${stats.buildMs}ms`)}
            >
              {stats.cacheHit
                ? uiText('缓存命中', 'Cached')
                : uiText(`增量更新 ${stats.incrementalUpdates}`, `Updated ${stats.incrementalUpdates}`)}
            </span>
          )}
        </div>

        {/* Search */}
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
          <input
            type="text"
            value={filters.searchQuery}
            onChange={(e) => onChangeFilters({ searchQuery: e.target.value })}
            placeholder={uiText('搜索文献、DOI、概念...', 'Search papers, DOI, concepts...')}
            className="pl-7 pr-6 py-1 w-44 sm:w-52 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
          />
          {filters.searchQuery && (
            <button
              type="button"
              onClick={() => onChangeFilters({ searchQuery: '' })}
              aria-label={uiText('清空搜索', 'Clear search')}
              className="absolute right-1.5 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChangeFilters({ showConceptEdges: !filters.showConceptEdges })}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
            filters.showConceptEdges
              ? 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-700 dark:bg-violet-950/50 dark:text-violet-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title={uiText('显示/隐藏导图概念与 [[双链]] 连线', 'Toggle concept & [[wikilink]] edges')}
        >
          <span className="w-2 h-2 rounded-full bg-violet-500" />
          <span>{uiText('概念双链', 'Concepts')}</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeFilters({ showCitationEdges: !filters.showCitationEdges })}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
            filters.showCitationEdges
              ? 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title={uiText('显示/隐藏 Zotero 文库引文与关联关系', 'Toggle Zotero library citation edges')}
        >
          <span className="w-2 h-2 rounded-full bg-sky-500" />
          <span>{uiText('文献引用', 'Citations')}</span>
        </button>

        <select
          aria-label={uiText('图谱范围', 'Graph Scope')}
          value={filters.scope}
          onChange={(e) => onChangeFilters({ scope: e.target.value as GraphScope, isolateComponentOf: null })}
          className="px-2 py-1 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
        >
          <option value="all">{uiText('全部文库 + 导图', 'All Library + Map')}</option>
          {collections.length > 0 && <option value="collection">{uiText('按分类筛选', 'By Collection')}</option>}
          <option value="current-map">{uiText('仅当前导图', 'Current Map Only')}</option>
        </select>

        {filters.scope === 'collection' && collections.length > 0 && (
          <select
            aria-label={uiText('选择 Zotero 分类', 'Select Zotero Collection')}
            value={filters.collectionKey || ''}
            onChange={(e) => onChangeFilters({ collectionKey: e.target.value || undefined, isolateComponentOf: null })}
            className="px-2 py-1 max-w-36 rounded-lg text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
          >
            <option value="">{uiText('所有分类', 'All Collections')}</option>
            {collections.map((c) => (
              <option key={c.key} value={c.key}>{c.name}</option>
            ))}
          </select>
        )}

        <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300">
          <Filter className="w-3 h-3 text-slate-400" />
          <select
            aria-label={uiText('最小连接度', 'Minimum Degree')}
            value={filters.minDegree}
            onChange={(e) => onChangeFilters({ minDegree: Number(e.target.value) })}
            className="bg-transparent focus:outline-none text-xs"
          >
            <option value={0}>{uiText('全部节点', 'All nodes')}</option>
            <option value={1}>{uiText('隐藏孤立 (≥1)', 'Connected (≥1)')}</option>
            <option value={2}>{uiText('核心节点 (≥2)', 'Core (≥2)')}</option>
            <option value={3}>{uiText('高被引/枢纽 (≥3)', 'Hubs (≥3)')}</option>
          </select>
        </div>

        {filters.isolateComponentOf && (
          <button
            type="button"
            onClick={() => onChangeFilters({ isolateComponentOf: null })}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
            title={uiText('点击退出连通分量隔离', 'Exit component isolation')}
          >
            <GitFork className="w-3 h-3" />
            <span>{uiText('已隔离', 'Isolated')}: {selectedNodeLabel ? selectedNodeLabel.slice(0, 12) : 'Subgraph'}</span>
            <X className="w-3 h-3" />
          </button>
        )}

        <button
          type="button"
          onClick={onFitView}
          title={uiText('居中适配画布', 'Fit to view')}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <LocateFixed className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onRelayout}
          title={uiText('重新布局力导向图', 'Re-run force layout')}
          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {uiText('重排', 'Layout')}
        </button>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          title={uiText('刷新文库引文索引', 'Refresh citation index')}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>
    </div>
  );
};
