import * as fs from 'fs';
import * as path from 'path';
import { WorkspaceGraphSnapshot } from '../types';

export class GraphQueryService {
  constructor(private readonly workspaceRoot: string) {}

  public loadLatestSnapshot(): WorkspaceGraphSnapshot {
    const graphPath = path.join(this.workspaceRoot, 'metrics-data', 'workspace-graph.json');
    if (!fs.existsSync(graphPath)) {
      throw new Error('No workspace graph snapshot found. Run Analyze Workspace first.');
    }

    const raw = fs.readFileSync(graphPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WorkspaceGraphSnapshot>;

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid graph snapshot format.');
    }

    if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
      throw new Error('Graph snapshot is missing nodes or edges arrays.');
    }

    return {
      runId: parsed.runId ?? 'unknown',
      schemaVersion: parsed.schemaVersion ?? 1,
      createdAt: parsed.createdAt ?? new Date().toISOString(),
      nodes: parsed.nodes as WorkspaceGraphSnapshot['nodes'],
      edges: parsed.edges as WorkspaceGraphSnapshot['edges']
    };
  }
}
