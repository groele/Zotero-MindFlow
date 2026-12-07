/**
 * Graph data structures for MindFlow's unified Concept + Library Citation Graph.
 */

export type GraphNodeKind = 'concept' | 'paper' | 'hybrid';

export type GraphEdgeKind =
  | 'wikilink'
  | 'relationship'
  | 'internal-link'
  | 'citation'
  | 'zotero-relation';

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  subtitle?: string;
  year?: string;
  authors?: string[];
  doi?: string;
  zoteroKey?: string;
  zoteroUri?: string;
  libraryID?: number;
  collectionKeys?: string[];
  tags?: string[];
  documentId?: string;
  mindmapNodeId?: string;
  degree: number;
  inDegree: number;
  outDegree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  pinned?: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  label?: string;
  directed: boolean;
}

export interface GraphCollectionSummary {
  key: string;
  name: string;
  libraryID: number;
}

export interface GraphBuildStats {
  totalItems: number;
  totalEdges: number;
  cacheHit: boolean;
  incrementalUpdates: number;
  buildMs: number;
}

export type GraphScope = 'all' | 'collection' | 'current-map';

export interface GraphFilterOptions {
  showConceptEdges: boolean;
  showCitationEdges: boolean;
  minDegree: number;
  isolateComponentOf: string | null;
  scope: GraphScope;
  collectionKey?: string;
  searchQuery: string;
}

export interface FilteredGraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  matchedIds: Set<string>;
}
