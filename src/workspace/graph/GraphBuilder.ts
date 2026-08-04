import * as path from 'path';
import {
  ExtractedRelation,
  GraphEdge,
  GraphNode,
  WorkspaceFileResult,
  WorkspaceGraphSnapshot
} from '../types';

export class GraphBuilder {
  public build(
    runId: string,
    fileResults: WorkspaceFileResult[],
    classIndex: Map<string, string[]> = new Map()
  ): WorkspaceGraphSnapshot {
    const nodes: GraphNode[] = fileResults
      .filter((result) => result.status !== 'failed')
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
        const resolvedRelation = this.resolveRelationTarget(relation, classIndex);
        const edgeId = `${resolvedRelation.sourceFileId}|${resolvedRelation.relationType}|${resolvedRelation.targetFileId}`;
        if (dedup.has(edgeId)) {
          continue;
        }

        dedup.set(edgeId, {
          id: edgeId,
          source: resolvedRelation.sourceFileId,
          target: resolvedRelation.targetFileId,
          relationType: resolvedRelation.relationType,
          targetKind: resolvedRelation.targetKind,
          confidence: resolvedRelation.confidence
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

  private resolveRelationTarget(
    relation: ExtractedRelation,
    classIndex: Map<string, string[]>
  ): {
    sourceFileId: string;
    targetFileId: string;
    relationType: ExtractedRelation['relationType'];
    targetKind: ExtractedRelation['targetKind'];
    confidence: number;
  } {
    if (relation.relationType !== 'EXTENDS' || !relation.targetFileId.startsWith('symbol:')) {
      return relation;
    }

    const symbolName = relation.targetFileId.slice('symbol:'.length).trim();
    const candidates = this.lookupClassCandidates(symbolName, classIndex);
    if (candidates.length === 0) {
      return relation;
    }

    return {
      ...relation,
      targetFileId: candidates[0],
      targetKind: 'workspace',
      confidence: Math.max(relation.confidence, 0.9)
    };
  }

  private lookupClassCandidates(symbolName: string, classIndex: Map<string, string[]>): string[] {
    const normalizedSymbol = symbolName.replace(/\[.*\]/g, '').replace(/\(.*\)/g, '').trim();
    const candidates = new Set<string>();

    const directMatches = classIndex.get(normalizedSymbol) ?? [];
    for (const candidate of directMatches) {
      candidates.add(candidate);
    }

    const shortName = normalizedSymbol.split('.').pop() ?? normalizedSymbol;
    const shortMatches = classIndex.get(shortName) ?? [];
    for (const candidate of shortMatches) {
      candidates.add(candidate);
    }

    return Array.from(candidates).sort((a, b) => a.localeCompare(b));
  }
}
