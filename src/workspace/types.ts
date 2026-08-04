export type AnalysisStatus = 'success' | 'failed' | 'skipped';
export type RelationType = 'IMPORTS' | 'EXTENDS';
export type TargetKind = 'workspace' | 'external' | 'unresolved';

export interface WorkspaceRunMeta {
  runId: string;
  schemaVersion: number;
  workspaceRoot: string;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  language: 'python';
  filesTotal: number;
  filesAnalyzed: number;
  filesSkipped: number;
  filesFailed: number;
  graphNodeCount: number;
  graphEdgeCount: number;
}

export interface ExtractedRelation {
  sourceFileId: string;
  targetFileId: string;
  relationType: RelationType;
  targetKind: TargetKind;
  confidence: number;
}

export interface WorkspaceFileResult {
  runId: string;
  fileId: string;
  filePath: string;
  language: 'python';
  status: AnalysisStatus;
  skipReason?: string;
  hash?: string;
  mtimeMs?: number;
  metrics?: Record<string, number>;
  relations?: ExtractedRelation[];
  error?: string;
  relationsExtracted?: number;
  analyzedAt: string;
}

export interface GraphNode {
  id: string;
  filePath: string;
  label: string;
  language: 'python';
  metrics: Record<string, number>;
  inDegree: number;
  outDegree: number;
  isIsolated: boolean;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relationType: RelationType;
  targetKind: TargetKind;
  confidence: number;
}

export interface WorkspaceGraphSnapshot {
  runId: string;
  schemaVersion: number;
  createdAt: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface WorkspaceAnalysisSummary {
  meta: WorkspaceRunMeta;
  graphPreview: {
    nodeCount: number;
    edgeCount: number;
    topConnectedNodes: Array<{
      fileId: string;
      degree: number;
      inDegree: number;
      outDegree: number;
    }>;
  };
  artifacts: {
    runsJsonlPath: string;
    graphPath: string;
    graphIndexPath: string;
    runDetailPath: string;
  };
}

export interface WorkspaceRunDetailItem {
  fileId: string;
  filePath: string;
  analyzedAt: string;
  status: AnalysisStatus;
  skipReason?: string;
  error?: string;
  relationsExtracted?: number;
}

export interface WorkspaceRunDetailReport {
  runId: string;
  schemaVersion: number;
  createdAt: string;
  summary: {
    filesTotal: number;
    processed: number;
    skipped: number;
    failed: number;
  };
  processed: WorkspaceRunDetailItem[];
  skipped: WorkspaceRunDetailItem[];
  errors: WorkspaceRunDetailItem[];
}

export interface WorkspaceIncrementalCacheEntry {
  hash: string;
  mtimeMs: number;
  metrics: Record<string, number>;
  relations: ExtractedRelation[];
}

export interface WorkspaceIncrementalCacheData {
  schemaVersion: number;
  entries: Record<string, WorkspaceIncrementalCacheEntry>;
}
