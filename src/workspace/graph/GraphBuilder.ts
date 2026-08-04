import * as path from 'path';
import {
  GraphEdge,
  GraphNode,
  WorkspaceFileResult,
  WorkspaceGraphSnapshot
} from '../types';

export class GraphBuilder {
  public build(runId: string, fileResults: WorkspaceFileResult[]): WorkspaceGraphSnapshot {
    const nodes: GraphNode[] = fileResults
      .filter((result) => result.status !== 'skipped')
      .map((result) => ({
        id: result.fileId,
        filePath: result.filePath,
        label: path.basename(result.filePath),
        language: 'python',
        metrics: result.metrics ?? {},
        inDegree: 0,
        outDegree: 0,
        isIsolated: true
      }));

    const nodeIdSet = new Set(nodes.map((node) => node.id));
    const dedup = new Map<string, GraphEdge>();

    for (const result of fileResults) {
      for (const relation of result.relations ?? []) {
        const edgeId = `${relation.sourceFileId}|${relation.relationType}|${relation.targetFileId}`;
        if (dedup.has(edgeId)) {
          continue;
        }

        dedup.set(edgeId, {
          id: edgeId,
          source: relation.sourceFileId,
          target: relation.targetFileId,
          relationType: relation.relationType,
          targetKind: relation.targetKind,
          confidence: relation.confidence
        });
      }
    }

    const edges = Array.from(dedup.values());
    const nodeById = new Map(nodes.map((node) => [node.id, node]));

    for (const edge of edges) {
      const sourceNode = nodeById.get(edge.source);
      if (sourceNode) {
        sourceNode.outDegree += 1;
      }

      if (nodeIdSet.has(edge.target)) {
        const targetNode = nodeById.get(edge.target);
        if (targetNode) {
          targetNode.inDegree += 1;
        }
      }
    }

    for (const node of nodes) {
      node.isIsolated = node.inDegree === 0 && node.outDegree === 0;
    }

    return {
      runId,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      nodes,
      edges
    };
  }
}
