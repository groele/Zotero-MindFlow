import assert from 'node:assert/strict';
import {
  buildMindMapConceptGraph,
  extractWikilinks,
  filterGraph,
  mergeConceptAndCitationGraph,
} from '../src/core/graph/citationGraphBuilder';
import { initializeGraphPositions, stepForceLayout } from '../src/core/graph/forceLayout';
import type { MindMapDocument, RelationshipLink } from '../src/core/model/types';

// 1. Wikilink extraction & MindMap concept graph building
{
  assert.deepEqual(
    extractWikilinks('对比 [[Transformer Architecture|Transformer]] 与 [[Attention Is All You Need#sec2]]'),
    ['Transformer Architecture', 'Attention Is All You Need'],
  );

  const doc: MindMapDocument = {
    id: 'doc_graph',
    title: '大模型综述',
    themeId: 'academic-paper',
    layoutType: 'mindmap',
    createdAt: 1,
    updatedAt: 2,
    root: {
      id: 'root',
      text: '大模型综述',
      isExpanded: true,
      children: [
        {
          id: 'n1',
          text: 'Attention Is All You Need',
          link: 'https://doi.org/10.5555/3295222.3295349',
          note: '提出 [[Self-Attention]] 机制，参考 [[BERT]]',
          isExpanded: true,
          children: [],
        },
        {
          id: 'n2',
          text: 'Self-Attention',
          isExpanded: true,
          children: [],
        },
      ],
    },
  };
  const rels: RelationshipLink[] = [
    { id: 'r1', fromId: 'n1', toId: 'n2', label: '核心贡献', style: 'solid' },
  ];

  const concept = buildMindMapConceptGraph(doc, rels);
  assert.ok(concept.nodes.some((n) => n.label === 'BERT' && n.kind === 'concept'), 'missing wikilink target spawns concept node');
  assert.ok(concept.edges.some((e) => e.kind === 'wikilink'), 'extracts wikilink edges');
  assert.ok(concept.edges.some((e) => e.kind === 'relationship' && e.label === '核心贡献'), 'preserves relationship edges');

  // 2. Merging with Zotero library citation snapshot (DOI unification -> hybrid node)
  const merged = mergeConceptAndCitationGraph(concept, {
    nodes: [
      {
        id: 'paper:1:AAAA1111',
        key: 'AAAA1111',
        libraryID: 1,
        title: 'Attention Is All You Need',
        year: '2017',
        authors: ['Vaswani'],
        doi: '10.5555/3295222.3295349',
        zoteroUri: 'zotero://select/library/items/AAAA1111',
        collectionKeys: ['COL1'],
        tags: ['NLP'],
      },
      {
        id: 'paper:1:BBBB2222',
        key: 'BBBB2222',
        libraryID: 1,
        title: 'BERT: Pre-training of Deep Bidirectional Transformers',
        year: '2019',
        authors: ['Devlin'],
        doi: '10.18653/v1/N19-1423',
        zoteroUri: 'zotero://select/library/items/BBBB2222',
        collectionKeys: ['COL1'],
        tags: ['NLP'],
      },
      {
        id: 'paper:1:CCCC3333',
        key: 'CCCC3333',
        libraryID: 1,
        title: 'Isolated Survey Paper',
        year: '2022',
        authors: ['Smith'],
        zoteroUri: 'zotero://select/library/items/CCCC3333',
        collectionKeys: ['COL2'],
        tags: [],
      },
    ],
    edges: [
      {
        id: 'edge:cite1',
        source: 'paper:1:BBBB2222',
        target: 'paper:1:AAAA1111',
        kind: 'citation',
      },
    ],
  });

  const attentionNode = merged.nodes.find((n) => n.doi === '10.5555/3295222.3295349');
  assert.equal(attentionNode?.kind, 'hybrid', 'matching DOI merges mindmap node and Zotero paper into hybrid node');
  const citeEdge = merged.edges.find((e) => e.kind === 'citation');
  assert.equal(citeEdge?.target, attentionNode?.id, 'citation edge retargets to merged hybrid node');

  // 3. Filtering: toggles, minDegree, collection scope, component isolation, search
  const onlyCitations = filterGraph(merged.nodes, merged.edges, {
    showConceptEdges: false,
    showCitationEdges: true,
    minDegree: 1,
    isolateComponentOf: null,
    scope: 'all',
    searchQuery: '',
  });
  assert.equal(onlyCitations.edges.length, 1);
  assert.equal(onlyCitations.nodes.length, 2, 'minDegree=1 hides isolated papers and unlinked concepts');

  const isolated = filterGraph(merged.nodes, merged.edges, {
    showConceptEdges: true,
    showCitationEdges: true,
    minDegree: 0,
    isolateComponentOf: attentionNode!.id,
    scope: 'all',
    searchQuery: 'Devlin',
  });
  assert.ok(!isolated.nodes.some((n) => n.zoteroKey === 'CCCC3333'), 'component isolation excludes disconnected paper');
  assert.ok(isolated.matchedIds.has('paper:1:BBBB2222'), 'search matches author metadata');

  const colFiltered = filterGraph(merged.nodes, merged.edges, {
    showConceptEdges: true,
    showCitationEdges: true,
    minDegree: 0,
    isolateComponentOf: null,
    scope: 'collection',
    collectionKey: 'COL2',
    searchQuery: '',
  });
  assert.ok(colFiltered.nodes.some((n) => n.zoteroKey === 'CCCC3333'));
  assert.ok(!colFiltered.nodes.some((n) => n.zoteroKey === 'BBBB2222'), 'collection scope filters out papers in other collections');

  // 4. Force layout convergence and pinned node preservation
  const positioned = initializeGraphPositions(merged.nodes, 800, 600);
  const pinnedNode = positioned[0];
  pinnedNode.pinned = true;
  const pinnedX = pinnedNode.x;
  const pinnedY = pinnedNode.y;
  let lastEnergy = Infinity;
  for (let i = 0; i < 60; i++) {
    lastEnergy = stepForceLayout(positioned, merged.edges, { width: 800, height: 600 });
  }
  assert.equal(pinnedNode.x, pinnedX, 'pinned node x stays fixed during simulation');
  assert.equal(pinnedNode.y, pinnedY, 'pinned node y stays fixed during simulation');
  assert.ok(Number.isFinite(lastEnergy) && lastEnergy >= 0, 'force layout produces finite kinetic energy');
  console.log('PASS: citation graph wikilinks, DOI merge, filtering, component isolation, and force layout');
}
