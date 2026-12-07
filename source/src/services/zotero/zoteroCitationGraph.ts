import { getHostWindow, getZoteroInstance } from './zoteroEnvironment';
import type { CitationGraphSnapshot } from '../../../../src/common/types/ipc';

export type { CitationGraphSnapshot };

export interface FetchCitationGraphOptions {
  libraryID?: number;
  collectionKey?: string;
  forceRefresh?: boolean;
  maxNodes?: number;
}

/**
 * Fetches the cached library citation graph from the Zotero host.
 * Uses direct host call when available, or postMessage IPC with proper cleanup.
 */
export async function fetchLibraryCitationGraph(
  options: FetchCitationGraphOptions = {},
): Promise<CitationGraphSnapshot | null> {
  const Zotero = getZoteroInstance();
  const hostBridge = (Zotero as any)?.MindFlow?._bridge;
  if (typeof hostBridge?.getCitationGraph === 'function') {
    return hostBridge.getCitationGraph(options);
  }

  const hostWindow = getHostWindow();
  if (!hostWindow || typeof window === 'undefined') {
    return null;
  }

  const requestId = `mindflow-cgraph-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: CitationGraphSnapshot | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timeout);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== hostWindow ||
        event.data?.type !== 'MINDFLOW_CITATION_GRAPH_RESULT' ||
        event.data.requestId !== requestId
      ) {
        return;
      }
      finish(event.data.success ? (event.data.result as CitationGraphSnapshot) : null);
    };
    const timeout = window.setTimeout(() => finish(null), 5000);
    window.addEventListener('message', onMessage);
    try {
      hostWindow.postMessage({
        type: 'MINDFLOW_CITATION_GRAPH',
        requestId,
        libraryID: options.libraryID,
        collectionKey: options.collectionKey,
        forceRefresh: options.forceRefresh === true,
        maxNodes: options.maxNodes,
      }, '*');
    } catch {
      finish(null);
    }
  });
}
