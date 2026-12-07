/**
 * Zotero MindFlow - Citation Reference Extractor
 * Pure helpers to normalize DOIs/titles and extract citation references
 * from Zotero item metadata, Extra fields, dc:relation links, and child notes.
 */

export interface IndexedPaper {
  itemId: number;
  key: string;
  libraryID: number;
  title: string;
  year: string;
  authors: string[];
  doi: string | null;
  normalizedTitle: string;
  zoteroUri: string;
  collectionKeys: string[];
  tags: string[];
  outgoingDois: string[];
  outgoingKeys: string[];
  outgoingTitles: string[];
  relatedUris: string[];
}

const DOI_RE = /10\.\d{4,9}\/[^\s"'`<>\]\)]+/gi;
const ZOTERO_ITEM_URI_RE = /(?:zotero:\/\/select\/(?:library|groups\/\d+)\/items\/|https?:\/\/zotero\.org\/(?:users\/\d+|groups\/\d+)\/items\/)([A-Za-z0-9]{8})/gi;
const WIKILINK_RE = /\[\[([^[\]|#]+)(?:[|#][^[\]]*)?\]\]/g;
const CITES_LINE_RE = /(?:^|\n)\s*(?:cites?|references?|ref)\s*[:：]\s*([^\n]+)/gi;

export function normalizeDoi(input: unknown): string | null {
  if (!input || typeof input !== 'string') return null;
  let clean = input.trim().toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  const m = clean.match(/10\.\d{4,9}\/[^\s"'`<>\]\)]+/);
  if (!m) return null;
  clean = m[0].replace(/[.,;:，。；：、]+$/, '');
  return /^10\.\d{4,9}\/.+/.test(clean) ? clean : null;
}

export function normalizeTitleKey(input: unknown): string {
  if (!input || typeof input !== 'string') return '';
  return input.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

function stripHtml(html: string): string {
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ');
}

export function extractCitationRefsFromText(text: string, selfDoi: string | null, selfKey: string): {
  dois: string[];
  keys: string[];
  titles: string[];
} {
  const dois = new Set<string>();
  const keys = new Set<string>();
  const titles = new Set<string>();
  if (!text) return { dois: [], keys: [], titles: [] };

  for (const m of text.matchAll(DOI_RE)) {
    const doi = normalizeDoi(m[0]);
    if (doi && doi !== selfDoi) dois.add(doi);
  }
  for (const m of text.matchAll(ZOTERO_ITEM_URI_RE)) {
    const k = m[1];
    if (k && k !== selfKey) keys.add(k);
  }
  for (const m of text.matchAll(WIKILINK_RE)) {
    const norm = normalizeTitleKey(m[1]);
    if (norm.length >= 12) titles.add(norm);
  }
  for (const m of text.matchAll(CITES_LINE_RE)) {
    const part = m[1].trim();
    if (!part) continue;
    for (const seg of part.split(/[;；]/)) {
      const trimmed = seg.trim();
      if (!trimmed || normalizeDoi(trimmed)) continue;
      const norm = normalizeTitleKey(trimmed);
      if (norm.length >= 12) titles.add(norm);
    }
  }
  return { dois: [...dois], keys: [...keys], titles: [...titles] };
}

function extractYear(item: any): string {
  const raw = String((typeof item.getField === 'function' ? item.getField('date') : item.date) || '');
  const m = raw.match(/\b(19|20)\d{2}\b/);
  return m ? m[0] : raw.slice(0, 4);
}

function extractAuthors(item: any): string[] {
  try {
    const creators = typeof item.getCreators === 'function' ? item.getCreators() : item.creators;
    if (!Array.isArray(creators)) return [];
    return creators.map((c: any) => c.lastName || c.name || '').filter(Boolean).slice(0, 4);
  } catch {
    return [];
  }
}

function itemUri(Zotero: any, item: any): string {
  const groupID = Zotero?.Libraries?.get?.(item.libraryID)?.groupID;
  return groupID
    ? `zotero://select/groups/${groupID}/items/${item.key}`
    : `zotero://select/library/items/${item.key}`;
}

export function indexSingleItem(Zotero: any, item: any): IndexedPaper | null {
  if (!item || item.deleted || item.inTrash) return null;
  if (typeof item.isRegularItem === 'function' && !item.isRegularItem()) return null;
  const title = String((typeof item.getField === 'function' ? item.getField('title') : item.title) || '').trim() || '无标题文献';
  const rawDoi = typeof item.getField === 'function' ? item.getField('DOI') : item.doi;
  const extra = String((typeof item.getField === 'function' ? item.getField('extra') : item.extra) || '');
  const extraOwnDoiMatch = extra.match(/(?:^|\n)\s*DOI\s*[:：]\s*(10\.\d{4,9}\/[^\s"'`<>\]\)]+)/i);
  const doi = normalizeDoi(rawDoi) || normalizeDoi(extraOwnDoiMatch?.[1]);

  const textParts: string[] = [];
  if (extra) textParts.push(extra);
  try {
    const noteIds = typeof item.getNotes === 'function' ? item.getNotes() : [];
    if (Array.isArray(noteIds)) {
      for (const nid of noteIds.slice(0, 12)) {
        const noteItem = typeof nid === 'object' ? nid : Zotero?.Items?.get?.(nid);
        if (noteItem && !noteItem.deleted) {
          const html = typeof noteItem.getNote === 'function' ? noteItem.getNote() : (noteItem.note || '');
          if (html) textParts.push(stripHtml(String(html)));
        }
      }
    }
  } catch { /* ignore note read errors */ }

  const refs = extractCitationRefsFromText(textParts.join('\n'), doi, item.key);
  let relatedUris: string[] = [];
  try {
    const rels = typeof item.getRelations === 'function' ? item.getRelations() : item.relations;
    const dcRel = rels?.['dc:relation'];
    if (Array.isArray(dcRel)) relatedUris = dcRel.map(String);
    else if (typeof dcRel === 'string') relatedUris = [dcRel];
  } catch { /* ignore relation read errors */ }

  let collectionKeys: string[] = [];
  try {
    const cids = typeof item.getCollections === 'function' ? item.getCollections() : item.collections;
    if (Array.isArray(cids)) {
      collectionKeys = cids.map((cid: any) => {
        const col = typeof cid === 'object' ? cid : Zotero?.Collections?.get?.(cid);
        return col?.key || String(cid);
      }).filter(Boolean);
    }
  } catch { /* ignore collection lookup errors */ }

  let tags: string[] = [];
  try {
    const rawTags = typeof item.getTags === 'function' ? item.getTags() : item.tags;
    if (Array.isArray(rawTags)) tags = rawTags.map((t: any) => t?.tag || String(t || '')).filter(Boolean).slice(0, 8);
  } catch { /* ignore tag lookup errors */ }

  return {
    itemId: Number(item.id),
    key: String(item.key),
    libraryID: Number(item.libraryID || 1),
    title,
    year: extractYear(item),
    authors: extractAuthors(item),
    doi,
    normalizedTitle: normalizeTitleKey(title),
    zoteroUri: itemUri(Zotero, item),
    collectionKeys,
    tags,
    outgoingDois: refs.dois,
    outgoingKeys: refs.keys,
    outgoingTitles: refs.titles,
    relatedUris,
  };
}
