/**
 * Zotero MindFlow - host runtime tests (shard 09).
 * Verifies incremental library citation graph indexing, O(1) cache hits,
 * dirty-item invalidation, and MINDFLOW_CITATION_GRAPH IPC handling.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fixture, root } from '../host-fixture.mjs';

test('bridge citation graph index builds O(N) edges, caches hits, and updates incrementally on item/note changes', async () => {
  const f = fixture();
  const makeItem = ({ id, key, title, doi = '', extra = '', relations = {}, notes = [], collections = [] }) => ({
    id,
    key,
    libraryID: 1,
    deleted: false,
    inTrash: false,
    isRegularItem: () => true,
    getField: (name) => {
      if (name === 'title') return title;
      if (name === 'DOI') return doi;
      if (name === 'extra') return extra;
      if (name === 'date') return '2024';
      return '';
    },
    getCreators: () => [{ lastName: 'Tester' }],
    getRelations: () => relations,
    getNotes: () => notes,
    getCollections: () => collections,
    getTags: () => [],
  });

  const itemA = makeItem({
    id: 101,
    key: 'AAAA1111',
    title: 'Foundational Transformer Paper',
    doi: '10.1000/transformer',
    collections: ['COL_A'],
  });
  const noteForB = {
    id: 202,
    parentItemID: 102,
    deleted: false,
    getNote: () => '<p>Follows 10.1000/transformer and [[Foundational Transformer Paper]]</p>',
  };
  const itemB = makeItem({
    id: 102,
    key: 'BBBB2222',
    title: 'Sparse Attention Followup',
    doi: '10.1000/sparse',
    notes: [202],
    relations: { 'dc:relation': ['http://zotero.org/users/1/items/AAAA1111'] },
    collections: ['COL_A'],
  });

  const itemsById = new Map([
    [101, itemA],
    [102, itemB],
    [202, noteForB],
  ]);

  let getAllCalls = 0;
  const mockZotero = {
    Libraries: { userLibraryID: 1, get: () => ({ groupID: null }) },
    Collections: { getByLibrary: () => [{ key: 'COL_A', name: 'Transformers', libraryID: 1 }] },
    getActiveZoteroPane: () => ({ getSelectedCollection: () => ({ key: 'COL_A' }) }),
    Items: {
      getAll: async () => {
        getAllCalls++;
        return [itemA, itemB];
      },
      get: (id) => itemsById.get(id) || null,
    },
  };

  assert.equal(typeof f.host.Modules.bridge.getCitationGraph, 'function');
  const ctx = { globalThis: {} };
  ctx.globalThis = ctx;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'chrome/content/scripts/modules/bridge.js'), 'utf8'), ctx);
  const bridge = ctx.MindFlowBridge.createBridgeModule({ Zotero: mockZotero });

  // 1. Initial build
  const snap1 = await bridge.getCitationGraph({ libraryID: 1 });
  assert.equal(getAllCalls, 1);
  assert.equal(snap1.stats.cacheHit, false);
  assert.equal(snap1.activeCollectionKey, 'COL_A');
  assert.equal(snap1.nodes.length, 2);
  assert.ok(snap1.edges.some((e) => e.source === 'paper:1:BBBB2222' && e.target === 'paper:1:AAAA1111' && e.kind === 'citation'));
  assert.ok(snap1.edges.some((e) => e.source === 'paper:1:BBBB2222' && e.target === 'paper:1:AAAA1111' && e.kind === 'zotero-relation'));

  // 2. Subsequent call hits cache without calling Items.getAll again
  const snap2 = await bridge.getCitationGraph({ libraryID: 1 });
  assert.equal(getAllCalls, 1, 'cached graph must not rescan Zotero.Items.getAll');
  assert.equal(snap2.stats.cacheHit, true);

  // 3. Incremental update via child note modification resolves to parent item without getAll
  const itemC = makeItem({
    id: 103,
    key: 'CCCC3333',
    title: 'Third Paper Using Extra',
    extra: 'Cites: 10.1000/sparse',
    collections: ['COL_A'],
  });
  itemsById.set(103, itemC);
  bridge.markCitationGraphDirty('add', 'item', [103]);
  bridge.markCitationGraphDirty('modify', 'item', [202]);

  const snap3 = await bridge.getCitationGraph({ libraryID: 1 });
  assert.equal(getAllCalls, 1, 'incremental update must not rescan full library');
  assert.equal(snap3.nodes.length, 3);
  assert.ok(snap3.edges.some((e) => e.source === 'paper:1:CCCC3333' && e.target === 'paper:1:BBBB2222'));

  // 4. Incremental delete removes node and dangling edges
  bridge.markCitationGraphDirty('delete', 'item', [103]);
  const snap4 = await bridge.getCitationGraph({ libraryID: 1 });
  assert.equal(snap4.nodes.length, 2);
  assert.ok(!snap4.edges.some((e) => e.source === 'paper:1:CCCC3333'));

  // 5. IPC message handler round-trip
  let posted = null;
  const handled = bridge.handleCitationGraphMessage(
    { postMessage: (msg) => { posted = msg; } },
    { type: 'MINDFLOW_CITATION_GRAPH', requestId: 'req-1', libraryID: 1 },
    '*',
  );
  assert.equal(handled, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(posted?.type, 'MINDFLOW_CITATION_GRAPH_RESULT');
  assert.equal(posted?.success, true);
  assert.equal(posted?.result?.nodes?.length, 2);

  bridge.disposeCitationGraph();
});
