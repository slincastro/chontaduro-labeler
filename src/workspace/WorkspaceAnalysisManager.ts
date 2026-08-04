import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { MetricFactory } from '../metrics/MetricFactory';
import { WorkspaceFileCollector } from './WorkspaceFileCollector';
import { WorkspaceIncrementalCache } from './cache/WorkspaceIncrementalCache';
import { GraphBuilder } from './graph/GraphBuilder';
import { RelationExtractorRegistry } from './relations/RelationExtractorRegistry';
import { WorkspaceGraphStorage } from './storage/WorkspaceGraphStorage';
import { WorkspaceAnalysisSummary, WorkspaceFileResult, WorkspaceRunMeta } from './types';

export class WorkspaceAnalysisManager {
  private readonly fileCollector = new WorkspaceFileCollector();
  private readonly relationRegistry = new RelationExtractorRegistry();
  private readonly graphBuilder = new GraphBuilder();

  constructor(private readonly output: vscode.OutputChannel) {}

  public async analyzePythonWorkspace(
    token: vscode.CancellationToken,
    onProgress?: (current: number, total: number, filePath: string) => void
  ): Promise<WorkspaceAnalysisSummary> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      throw new Error('No workspace folder found.');
    }

    const workspaceRoot = workspaceFolder.uri.fsPath;
    const runId = this.createRunId();
    const startedAt = new Date();

    const storage = new WorkspaceGraphStorage(workspaceRoot);
    storage.ensureStorage();

    const cache = new WorkspaceIncrementalCache(workspaceRoot);
    const files = await this.fileCollector.collectPythonFiles();

    const metrics = MetricFactory.getMetricsForLanguage('python');
    const relationExtractor = this.relationRegistry.getPythonExtractor();

    const fileResults: WorkspaceFileResult[] = [];
    let filesAnalyzed = 0;
    let filesSkipped = 0;
    let filesFailed = 0;

    for (let index = 0; index < files.length; index++) {
      if (token.isCancellationRequested) {
        break;
      }

      const fileUri = files[index];
      const filePath = fileUri.fsPath;
      const fileId = this.toFileId(filePath, workspaceRoot);
      onProgress?.(index + 1, files.length, filePath);

      try {
        const stat = fs.statSync(filePath);
        const document = await vscode.workspace.openTextDocument(fileUri);
        const content = document.getText();
        const hash = this.computeHash(content);
        const cachedEntry = cache.get(fileId);

        if (cachedEntry && cachedEntry.hash === hash) {
          filesSkipped += 1;
          fileResults.push({
            runId,
            fileId,
            filePath,
            language: 'python',
            status: 'skipped',
            hash,
            mtimeMs: stat.mtimeMs,
            metrics: cachedEntry.metrics,
            relations: cachedEntry.relations,
            relationsExtracted: cachedEntry.relations.length,
            analyzedAt: new Date().toISOString()
          });
          continue;
        }

        const metricValues: Record<string, number> = {};
        for (const metric of metrics) {
          const result = metric.extract(document);
          metricValues[metric.name] = result.value;
        }

        const relations = relationExtractor.extract(filePath, fileId, content, workspaceRoot);

        cache.set(fileId, hash, stat.mtimeMs, metricValues, relations);
        filesAnalyzed += 1;

        fileResults.push({
          runId,
          fileId,
          filePath,
          language: 'python',
          status: 'success',
          hash,
          mtimeMs: stat.mtimeMs,
          metrics: metricValues,
          relations,
          relationsExtracted: relations.length,
          analyzedAt: new Date().toISOString()
        });
      } catch (error: any) {
        filesFailed += 1;
        fileResults.push({
          runId,
          fileId,
          filePath,
          language: 'python',
          status: 'failed',
          error: error?.message ?? String(error),
          analyzedAt: new Date().toISOString(),
          relationsExtracted: 0,
          relations: []
        });
      }
    }

    cache.save();

    const graphSnapshot = this.graphBuilder.build(runId, fileResults);
    storage.appendFileResults(fileResults);
    storage.writeGraphSnapshot(graphSnapshot);

    const endedAt = new Date();
    const meta: WorkspaceRunMeta = {
      runId,
      schemaVersion: 1,
      workspaceRoot,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: endedAt.getTime() - startedAt.getTime(),
      language: 'python',
      filesTotal: files.length,
      filesAnalyzed,
      filesSkipped,
      filesFailed,
      graphNodeCount: graphSnapshot.nodes.length,
      graphEdgeCount: graphSnapshot.edges.length
    };

    storage.updateGraphIndex(meta);

    this.output.appendLine(`Workspace analysis run ${runId}`);
    this.output.appendLine(`filesTotal=${meta.filesTotal}, filesAnalyzed=${meta.filesAnalyzed}, filesSkipped=${meta.filesSkipped}, filesFailed=${meta.filesFailed}, durationMs=${meta.durationMs}`);

    return {
      meta,
      graphPreview: {
        nodeCount: graphSnapshot.nodes.length,
        edgeCount: graphSnapshot.edges.length,
        topConnectedNodes: graphSnapshot.nodes
          .map((node) => ({
            fileId: node.id,
            degree: node.inDegree + node.outDegree,
            inDegree: node.inDegree,
            outDegree: node.outDegree
          }))
          .sort((a, b) => b.degree - a.degree)
          .slice(0, 10)
      },
      artifacts: storage.getArtifactPaths()
    };
  }

  private createRunId(): string {
    return `run-${Date.now()}`;
  }

  private computeHash(content: string): string {
    return crypto.createHash('sha1').update(content).digest('hex');
  }

  private toFileId(filePath: string, workspaceRoot: string): string {
    return path.relative(workspaceRoot, filePath).split(path.sep).join('/');
  }
}
