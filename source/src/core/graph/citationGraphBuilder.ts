import type { MindMapDocument, MindMapNode, RelationshipLink } from '../model/types';
import { extractDoi } from '../../services/zotero/zoteroItemExtractor';
import type {
  FilteredGraphResult,
  GraphEdge,
  GraphEdgeKind,
  GraphFilterOptions,
  GraphNode,
} from './graphTypes';

export interface CitationSnapshotInput {
  nodes: Array<{
    id: string;
    key: string;
    libraryID: number;
    title: string;
    year?: string;
    authors: string[];
    doi?: string;
    zoteroUri: string;
    collectionKeys: string[];
    tags: string[];
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    kind: 'citation' | 'zotero-relation';
    label?: string;
  }>;
}

const WIKILINK_RE = /\[\[([^[\]|#]+)(?:[|#][^[\]]*)?\]\]/g;
const ZOTERO_URI_RE = /zotero:\/\/(?:select|open-pdf)\/(?:library|groups\/\d+)\/items\/([A-Za-z0-9]{8})/i;

export function extractWikilinks(text: string | undefined): string[] {
  if (!text) return [];
  const results = new Set<string>();
  for (const match of text.matchAll(WIKILINK_RE)) {
    const label = match[1].trim();
    if (label) results.add(label);
  }
  return [...results];
}

function makeBaseNode(partial: Omit<GraphNode, 'degree' | 'inDegree' | 'outDegree' | 'x' | 'y' | 'vx' | 'vy'>): GraphNode {
  return {
    ...partial,
    degree: 0,
    inDegree: 0,
    outDegree: 0,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
  };
}

export function buildMindMapConceptGraph(
  doc: MindMapDocument | null,
  relationships: RelationshipLink[] = [],
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  if (!doc) return { nodes: [], edges: [] };
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeById = new Map<string, GraphNode>();
  const nodeByNormalizedLabel = new Map<string, GraphNode>();
  const seenEdgeKeys = new Set<string>();

  const addEdge = (source: string, target: string, kind: GraphEdgeKind, label?: string, directed = true) => {
    if (!source || !target || source === target) return;
    const key = `${source}->${target}:${kind}`;
    if (seenEdgeKeys.has(key)) return;
    seenEdgeKeys.add(key);
    edges.push({ id: `edge:${key}`, source, target, kind, label, directed });
  };

  const visit = (node: MindMapNode) => {
    const linkStr = node.link || '';
    const zoteroMatch = linkStr.match(ZOTERO_URI_RE);
    const doi = extractDoi(linkStr) || extractDoi(node.note) || extractDoi(node.text) || undefined;
    const gId = `mm:${doc.id}:${node.id}`;
    const gNode = makeBaseNode({
      id: gId,
      kind: 'concept',
      label: node.text.trim() || '未命名节点',
      subtitle: node.note ? node.note.slice(0, 100) : undefined,
      doi,
      zoteroKey: zoteroMatch?.[1],
      zoteroUri: zoteroMatch ? linkStr : undefined,
      tags: node.tags || [],
      documentId: doc.id,
      mindmapNodeId: node.id,
    });
    nodes.push(gNode);
    nodeById.set(node.id, gNode);
    nodeByNormalizedLabel.set(gNode.label.toLowerCase(), gNode);
    for (const child of node.children || []) {
      visit(child);
    }
  };
  visit(doc.root);

  // Extract [[wikilink]] and internalLink edges
  const linkVisit = (node: MindMapNode) => {
    const src = nodeById.get(node.id);
    if (src) {
      const refs = [
        ...extractWikilinks(node.text),
        ...extractWikilinks(node.note),
      ];
      for (const refLabel of refs) {
        const norm = refLabel.toLowerCase();
        let target = nodeByNormalizedLabel.get(norm);
        if (!target) {
          target = makeBaseNode({
            id: `concept:${norm}`,
            kind: 'concept',
            label: refLabel,
          });
          nodes.push(target);
          nodeByNormalizedLabel.set(norm, target);
        }
        addEdge(src.id, target.id, 'wikilink', '[[双链]]', true);
      }

      if (node.internalLink?.documentId) {
        const targetId = node.internalLink.nodeId
          ? `mm:${node.internalLink.documentId}:${node.internalLink.nodeId}`
          : `doc:${node.internalLink.documentId}`;
        if (nodeById.has(node.internalLink.nodeId || '') && node.internalLink.documentId === doc.id) {
          addEdge(src.id, targetId, 'internal-link', '导图跳转', true);
        } else {
          if (!nodes.some((n) => n.id === targetId)) {
            nodes.push(makeBaseNode({
              id: targetId,
              kind: 'concept',
              label: `导图 ${node.internalLink.documentId.slice(0, 8)}`,
              documentId: node.internalLink.documentId,
              mindmapNodeId: node.internalLink.nodeId,
            }));
          }
          addEdge(src.id, targetId, 'internal-link', '跨导图链接', true);
        }
      }
    }
    for (const child of node.children || []) {
      linkVisit(child);
    }
  };
  linkVisit(doc.root);

  // MindMap explicit relationship links
  const allRels = relationships.length ? relationships : (doc.relationships || []);
  for (const rel of allRels) {
    const fromNode = nodeById.get(rel.fromId);
    const toNode = nodeById.get(rel.toId);
    if (fromNode && toNode) {
      addEdge(fromNode.id, toNode.id, 'relationship', rel.label || undefined, true);
    }
  }

  return { nodes, edges };
}

export function mergeConceptAndCitationGraph(
  conceptGraph: { nodes: GraphNode[]; edges: GraphEdge[] },
  citationSnapshot: CitationSnapshotInput | null,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const mergedNodes = new Map<string, GraphNode>();
  const keyToNodeId = new Map<string, string>();
  const doiToNodeId = new Map<string, string>();
  const idRemap = new Map<string, string>();

  for (const n of conceptGraph.nodes) {
    const copy = { ...n };
    mergedNodes.set(copy.id, copy);
    if (copy.zoteroKey) keyToNodeId.set(copy.zoteroKey, copy.id);
    if (copy.doi) doiToNodeId.set(copy.doi.toLowerCase(), copy.id);
  }

  if (citationSnapshot) {
    for (const p of citationSnapshot.nodes) {
      const existingId =
        (p.key ? keyToNodeId.get(p.key) : undefined) ||
        (p.doi ? doiToNodeId.get(p.doi.toLowerCase()) : undefined);

      if (existingId && mergedNodes.has(existingId)) {
        const existing = mergedNodes.get(existingId)!;
        existing.kind = 'hybrid';
        existing.year = existing.year || p.year;
        existing.authors = existing.authors?.length ? existing.authors : p.authors;
        existing.doi = existing.doi || p.doi;
        existing.zoteroKey = existing.zoteroKey || p.key;
        existing.zoteroUri = existing.zoteroUri || p.zoteroUri;
        existing.libraryID = existing.libraryID ?? p.libraryID;
        existing.collectionKeys = p.collectionKeys;
        idRemap.set(p.id, existingId);
      } else {
        const paperNode = makeBaseNode({
          id: p.id,
          kind: 'paper',
          label: p.title,
          subtitle: p.authors.length ? `${p.authors.slice(0, 2).join(', ')}${p.year ? ` (${p.year})` : ''}` : p.year,
          year: p.year,
          authors: p.authors,
          doi: p.doi,
          zoteroKey: p.key,
          zoteroUri: p.zoteroUri,
          libraryID: p.libraryID,
          collectionKeys: p.collectionKeys,
          tags: p.tags,
        });
        mergedNodes.set(paperNode.id, paperNode);
        idRemap.set(p.id, paperNode.id);
      }
    }
  }

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const pushEdge = (e: GraphEdge) => {
    const src = idRemap.get(e.source) || e.source;
    const dst = idRemap.get(e.target) || e.target;
    if (src === dst || !mergedNodes.has(src) || !mergedNodes.has(dst)) return;
    const key = `${src}->${dst}:${e.kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ ...e, source: src, target: dst });
  };

  for (const e of conceptGraph.edges) pushEdge(e);
  if (citationSnapshot) {
    for (const e of citationSnapshot.edges) {
      pushEdge({
        id: e.id,
        source: e.source,
        target: e.target,
        kind: e.kind,
        label: e.label,
        directed: true,
      });
    }
  }

  return { nodes: [...mergedNodes.values()], edges };
}

const CONCEPT_EDGE_KINDS = new Set<GraphEdgeKind>(['wikilink', 'relationship', 'internal-link']);
const CITATION_EDGE_KINDS = new Set<GraphEdgeKind>(['citation', 'zotero-relation']);

export function filterGraph(
  allNodes: GraphNode[],
  allEdges: GraphEdge[],
  options: GraphFilterOptions,
): FilteredGraphResult {
  // 1. Scope filter
  let scopedNodes = allNodes.filter((n) => {
    if (options.scope === 'current-map') {
      return n.kind === 'concept' || n.kind === 'hybrid';
    }
    if (options.scope === 'collection' && options.collectionKey) {
      return n.kind === 'concept' || n.kind === 'hybrid' || Boolean(n.collectionKeys?.includes(options.collectionKey));
    }
    return true;
  });
  const scopedIds = new Set(scopedNodes.map((n) => n.id));

  // 2. Edge type filter
  let activeEdges = allEdges.filter((e) => {
    if (!scopedIds.has(e.source) || !scopedIds.has(e.target)) return false;
    if (CONCEPT_EDGE_KINDS.has(e.kind)) return options.showConceptEdges;
    if (CITATION_EDGE_KINDS.has(e.kind)) return options.showCitationEdges;
    return true;
  });

  // 3. Recompute degree on active edges
  const inMap = new Map<string, number>();
  const outMap = new Map<string, number>();
  for (const e of activeEdges) {
    outMap.set(e.source, (outMap.get(e.source) || 0) + 1);
    inMap.set(e.target, (inMap.get(e.target) || 0) + 1);
  }
  scopedNodes = scopedNodes.map((n) => {
    const inDegree = inMap.get(n.id) || 0;
    const outDegree = outMap.get(n.id) || 0;
    return { ...n, inDegree, outDegree, degree: inDegree + outDegree };
  });

  // 4. Min degree filter (keep isolated component seed if specified)
  if (options.minDegree > 0) {
    scopedNodes = scopedNodes.filter((n) => n.degree >= options.minDegree || n.id === options.isolateComponentOf);
  }
  const degreeIds = new Set(scopedNodes.map((n) => n.id));
  activeEdges = activeEdges.filter((e) => degreeIds.has(e.source) && degreeIds.has(e.target));

  // 5. Isolate connected component via BFS
  if (options.isolateComponentOf && degreeIds.has(options.isolateComponentOf)) {
    const adj = new Map<string, string[]>();
    for (const e of activeEdges) {
      if (!adj.has(e.source)) adj.set(e.source, []);
      if (!adj.has(e.target)) adj.set(e.target, []);
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
    const visited = new Set<string>([options.isolateComponentOf]);
    const queue = [options.isolateComponentOf];
    while (queue.length) {
      const curr = queue.shift()!;
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    scopedNodes = scopedNodes.filter((n) => visited.has(n.id));
    activeEdges = activeEdges.filter((e) => visited.has(e.source) && visited.has(e.target));
  }

  // 6. Search matching
  const matchedIds = new Set<string>();
  const q = options.searchQuery.trim().toLowerCase();
  if (q) {
    for (const n of scopedNodes) {
      const hay = [n.label, n.subtitle, n.year, n.doi, ...(n.authors || []), ...(n.tags || [])]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (hay.includes(q)) matchedIds.add(n.id);
    }
  }

  return { nodes: scopedNodes, edges: activeEdges, matchedIds };
}
