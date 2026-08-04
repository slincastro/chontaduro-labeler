import * as fs from 'fs';
import * as path from 'path';
import { WorkspaceFileResult, WorkspaceGraphSnapshot, WorkspaceRunDetailReport, WorkspaceRunMeta } from '../types';

interface WorkspaceGraphIndex {
  schemaVersion: number;
  latestRunId: string | null;
  runs: WorkspaceRunMeta[];
}

export class WorkspaceGraphStorage {
  private readonly metricsDir: string;
  private readonly runsJsonlPath: string;
  private readonly graphPath: string;
  private readonly graphIndexPath: string;

  constructor(private readonly workspaceRoot: string) {
    this.metricsDir = path.join(this.workspaceRoot, 'metrics-data');
    this.runsJsonlPath = path.join(this.metricsDir, 'workspace-runs.jsonl');
    this.graphPath = path.join(this.metricsDir, 'workspace-graph.json');
    this.graphIndexPath = path.join(this.metricsDir, 'workspace-graph-index.json');
  }

  public ensureStorage(): void {
    if (!fs.existsSync(this.metricsDir)) {
      fs.mkdirSync(this.metricsDir, { recursive: true });
    }

    if (!fs.existsSync(this.runsJsonlPath)) {
      fs.writeFileSync(this.runsJsonlPath, '');
    }
  }

  public appendFileResults(fileResults: WorkspaceFileResult[]): void {
    if (fileResults.length === 0) {
      return;
    }

    const content = fileResults.map((result) => JSON.stringify(result)).join('\n') + '\n';
    fs.appendFileSync(this.runsJsonlPath, content, 'utf8');
  }

  public writeGraphSnapshot(snapshot: WorkspaceGraphSnapshot): void {
    fs.writeFileSync(this.graphPath, JSON.stringify(snapshot, null, 2), 'utf8');
  }

  public updateGraphIndex(runMeta: WorkspaceRunMeta): void {
    const current = this.readGraphIndex();
    const next: WorkspaceGraphIndex = {
      schemaVersion: 1,
      latestRunId: runMeta.runId,
      runs: [...current.runs.filter((run) => run.runId !== runMeta.runId), runMeta]
    };

    fs.writeFileSync(this.graphIndexPath, JSON.stringify(next, null, 2), 'utf8');
  }

  public getArtifactPaths(): { runsJsonlPath: string; graphPath: string; graphIndexPath: string } {
    return {
      runsJsonlPath: this.runsJsonlPath,
      graphPath: this.graphPath,
      graphIndexPath: this.graphIndexPath
    };
  }

  public writeRunDetailReport(report: WorkspaceRunDetailReport): string {
    const reportPath = this.getRunDetailPath(report.runId);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    return reportPath;
  }

  public getRunDetailPath(runId: string): string {
    return path.join(this.metricsDir, `workspace-run-detail-${runId}.json`);
  }

  private readGraphIndex(): WorkspaceGraphIndex {
    if (!fs.existsSync(this.graphIndexPath)) {
      return {
        schemaVersion: 1,
        latestRunId: null,
        runs: []
      };
    }

    try {
      const raw = fs.readFileSync(this.graphIndexPath, 'utf8');
      const parsed = JSON.parse(raw) as WorkspaceGraphIndex;
      if (!Array.isArray(parsed.runs)) {
        return {
          schemaVersion: 1,
          latestRunId: null,
          runs: []
        };
      }
      return parsed;
    } catch {
      return {
        schemaVersion: 1,
        latestRunId: null,
        runs: []
      };
    }
  }
}
