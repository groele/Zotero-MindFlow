/**
 * Zotero MindFlow - Incremental Library Citation Graph Index
 * Builds and caches O(1) DOI/URI/key/title lookup maps and extracts "who cites whom"
 * relationships across Zotero items with incremental dirty-item invalidation.
 */

import type {
  CitationCollectionSummary,
  CitationGraphSnapshot,
  CitationPaperEdge,
  CitationPaperNode,
} from '../common/types/ipc.js';
import { indexSingleItem, type IndexedPaper } from './citationExtractor.js';

export { extractCitationRefsFromText, normalizeDoi, normalizeTitleKey } from './citationExtractor.js';

export function createCitationGraphIndex(deps: { Zotero?: any } = {}) {
  const getZotero = () => deps.Zotero || (globalThis as any).Zotero;
  const itemCache = new Map<number, IndexedPaper>();
  const doiLookup = new Map<string, number>();
  const keyLookup = new Map<string, number>();
  const titleLookup = new Map<string, number>();
  const indexedLibraries = new Set<number>();
  const dirtyIds = new Set<number>();
  const deletedIds = new Set<number>();
  const snapshotCache = new Map<string, CitationGraphSnapshot>();

  function removeFromLookups(entry: IndexedPaper) {
    if (entry.doi && doiLookup.get(entry.doi) === entry.itemId) doiLookup.delete(entry.doi);
    const scopedKey = `${entry.libraryID}:${entry.key}`;
    if (keyLookup.get(scopedKey) === entry.itemId) keyLookup.delete(scopedKey);
    if (entry.normalizedTitle && titleLookup.get(entry.normalizedTitle) === entry.itemId) {
      titleLookup.delete(entry.normalizedTitle);
    }
  }

  function addToLookups(entry: IndexedPaper) {
    if (entry.doi) doiLookup.set(entry.doi, entry.itemId);
    keyLookup.set(`${entry.libraryID}:${entry.key}`, entry.itemId);
    if (entry.normalizedTitle.length >= 12) titleLookup.set(entry.normalizedTitle, entry.itemId);
  }

  function markDirty(event: string, type: string, ids: any[]) {
    if (!Array.isArray(ids) || !ids.length) return;
    const Zotero = getZotero();
    if (type === 'collection-item' || type === 'item-tag') {
      snapshotCache.clear();
      for (const raw of ids) {
        const idNum = Number(String(raw).split('-').pop() || raw);
        if (Number.isFinite(idNum) && idNum > 0) dirtyIds.add(idNum);
      }
      return;
    }
    if (type !== 'item') return;
    snapshotCache.clear();
    const isDelete = event === 'delete' || event === 'trash';
    for (const rawId of ids) {
      const id = Number(rawId);
      if (!Number.isFinite(id) || id <= 0) continue;
      if (isDelete) {
        deletedIds.add(id);
        dirtyIds.delete(id);
      } else {
        const item = Zotero?.Items?.get?.(id);
        const targetId = item?.parentItemID ? Number(item.parentItemID) : id;
        dirtyIds.add(targetId);
        deletedIds.delete(targetId);
      }
    }
  }

  async function ensureLibraryIndex(libraryID: number, forceRefresh = false): Promise<{ cacheHit: boolean; incrementalUpdates: number }> {
    const Zotero = getZotero();
    if (!Zotero?.Items) return { cacheHit: false, incrementalUpdates: 0 };

    if (forceRefresh || !indexedLibraries.has(libraryID)) {
      if (forceRefresh) {
        for (const [id, entry] of itemCache) {
          if (entry.libraryID === libraryID) {
            removeFromLookups(entry);
            itemCache.delete(id);
          }
        }
        snapshotCache.clear();
      }
      const items = typeof Zotero.Items.getAll === 'function'
        ? await Zotero.Items.getAll(libraryID, true, false, true)
        : [];
      let processed = 0;
      for (const item of items || []) {
        const indexed = indexSingleItem(Zotero, item);
        if (indexed) {
          itemCache.set(indexed.itemId, indexed);
          addToLookups(indexed);
        }
        processed++;
        if (processed % 250 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      indexedLibraries.add(libraryID);
      dirtyIds.clear();
      deletedIds.clear();
      return { cacheHit: false, incrementalUpdates: itemCache.size };
    }

    if (dirtyIds.size === 0 && deletedIds.size === 0) {
      return { cacheHit: true, incrementalUpdates: 0 };
    }

    let updates = 0;
    for (const id of deletedIds) {
      const existing = itemCache.get(id);
      if (existing) {
        removeFromLookups(existing);
        itemCache.delete(id);
        updates++;
      }
    }
    deletedIds.clear();

    for (const id of dirtyIds) {
      const existing = itemCache.get(id);
      if (existing) removeFromLookups(existing);
      const item = Zotero.Items.get?.(id);
      const indexed = item ? indexSingleItem(Zotero, item) : null;
      if (indexed) {
        itemCache.set(indexed.itemId, indexed);
        addToLookups(indexed);
      } else {
        itemCache.delete(id);
      }
      updates++;
    }
    dirtyIds.clear();
    if (updates > 0) snapshotCache.clear();
    return { cacheHit: false, incrementalUpdates: updates };
  }

  function listCollections(Zotero: any, libraryID: number): CitationCollectionSummary[] {
    try {
      const cols = Zotero?.Collections?.getByLibrary?.(libraryID) || [];
      return cols.map((c: any) => ({
        key: String(c.key),
        name: String(c.name || c.key),
        libraryID: Number(c.libraryID || libraryID),
      }));
    } catch {
      return [];
    }
  }

  function getActiveCollectionKey(Zotero: any): string | undefined {
    try {
      const pane = Zotero?.getActiveZoteroPane?.() || Zotero?.getMainWindow?.()?.ZoteroPane;
      const col = pane?.getSelectedCollection?.();
      return col?.key ? String(col.key) : undefined;
    } catch {
      return undefined;
    }
  }

  async function getGraphSnapshot(options: {
    libraryID?: number;
    collectionKey?: string;
    forceRefresh?: boolean;
    maxNodes?: number;
  } = {}): Promise<CitationGraphSnapshot> {
    const start = Date.now();
    const Zotero = getZotero();
    const libraryID = Number(options.libraryID || Zotero?.Libraries?.userLibraryID || 1);
    const activeCollectionKey = options.collectionKey || getActiveCollectionKey(Zotero);
    const cacheKey = `${libraryID}:${options.collectionKey || 'all'}`;
    if (!options.forceRefresh && dirtyIds.size === 0 && deletedIds.size === 0 && snapshotCache.has(cacheKey)) {
      const cached = snapshotCache.get(cacheKey)!;
      return {
        ...cached,
        activeCollectionKey,
        stats: { ...cached.stats, cacheHit: true, incrementalUpdates: 0, buildMs: Date.now() - start },
      };
    }

    const { cacheHit, incrementalUpdates } = await ensureLibraryIndex(libraryID, options.forceRefresh === true);
    const scopedEntries: IndexedPaper[] = [];
    for (const entry of itemCache.values()) {
      if (entry.libraryID !== libraryID) continue;
      if (options.collectionKey && !entry.collectionKeys.includes(options.collectionKey)) continue;
      scopedEntries.push(entry);
    }

    const maxNodes = Math.max(10, Math.min(options.maxNodes || 400, 1000));
    const slicedEntries = scopedEntries.slice(0, maxNodes);
    const visibleIds = new Set(slicedEntries.map((e) => e.itemId));

    const nodes: CitationPaperNode[] = slicedEntries.map((e) => ({
      id: `paper:${e.libraryID}:${e.key}`,
      itemId: e.itemId,
      key: e.key,
      libraryID: e.libraryID,
      title: e.title,
      year: e.year || undefined,
      authors: e.authors,
      doi: e.doi || undefined,
      zoteroUri: e.zoteroUri,
      collectionKeys: e.collectionKeys,
      tags: e.tags,
    }));

    const nodeByItemId = new Map<number, CitationPaperNode>(nodes.map((n) => [n.itemId, n]));
    const edges: CitationPaperEdge[] = [];
    const seenEdges = new Set<string>();

    const pushEdge = (sourceItem: IndexedPaper, targetId: number | undefined, kind: 'citation' | 'zotero-relation') => {
      if (!targetId || targetId === sourceItem.itemId || !visibleIds.has(targetId)) return;
      const sourceNode = nodeByItemId.get(sourceItem.itemId);
      const targetNode = nodeByItemId.get(targetId);
      if (!sourceNode || !targetNode) return;
      const edgeKey = `${sourceNode.id}->${targetNode.id}:${kind}`;
      if (seenEdges.has(edgeKey)) return;
      seenEdges.add(edgeKey);
      edges.push({ id: `edge:${edgeKey}`, source: sourceNode.id, target: targetNode.id, kind });
    };

    for (const entry of slicedEntries) {
      for (const doi of entry.outgoingDois) pushEdge(entry, doiLookup.get(doi), 'citation');
      for (const k of entry.outgoingKeys) pushEdge(entry, keyLookup.get(`${entry.libraryID}:${k}`), 'citation');
      for (const t of entry.outgoingTitles) pushEdge(entry, titleLookup.get(t), 'citation');
      for (const uri of entry.relatedUris) {
        const keyMatch = uri.match(/\/items\/([A-Za-z0-9]{8})/);
        if (keyMatch) pushEdge(entry, keyLookup.get(`${entry.libraryID}:${keyMatch[1]}`), 'zotero-relation');
      }
    }

    const snapshot: CitationGraphSnapshot = {
      nodes,
      edges,
      collections: listCollections(Zotero, libraryID),
      activeCollectionKey,
      stats: {
        totalItems: nodes.length,
        totalEdges: edges.length,
        cacheHit,
        incrementalUpdates,
        buildMs: Date.now() - start,
      },
    };
    snapshotCache.set(cacheKey, snapshot);
    return snapshot;
  }

  function dispose() {
    itemCache.clear();
    doiLookup.clear();
    keyLookup.clear();
    titleLookup.clear();
    indexedLibraries.clear();
    dirtyIds.clear();
    deletedIds.clear();
    snapshotCache.clear();
  }

  return { markDirty, ensureLibraryIndex, getGraphSnapshot, dispose };
}
