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
import { WorkspaceAnalysisSummary, WorkspaceFileResult, WorkspaceRunDetailItem, WorkspaceRunDetailReport, WorkspaceRunMeta } from './types';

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
    const classIndex = new Map<string, string[]>();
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
        this.registerDeclaredClasses(classIndex, fileId, relationExtractor.collectDeclaredClassNames(content));
        const hash = this.computeHash(content);
        const cachedEntry = cache.get(fileId);

        if (cachedEntry && cachedEntry.hash === hash) {
          filesSkipped += 1;
          const skipReason = 'unchanged_file_hash_cache_hit';
          fileResults.push({
            runId,
            fileId,
            filePath,
            language: 'python',
            status: 'skipped',
            skipReason,
            hash,
            mtimeMs: stat.mtimeMs,
            metrics: cachedEntry.metrics,
            relations: cachedEntry.relations,
            relationsExtracted: cachedEntry.relations.length,
            analyzedAt: new Date().toISOString()
          });
          this.output.appendLine(`skip file=${fileId} reason=${skipReason}`);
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

    const graphSnapshot = this.graphBuilder.build(runId, fileResults, classIndex);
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

    const processedItems = fileResults
      .filter((result) => result.status === 'success')
      .map((result) => this.toRunDetailItem(result));
    const skippedItems = fileResults
      .filter((result) => result.status === 'skipped')
      .map((result) => this.toRunDetailItem(result));
    const errorItems = fileResults
      .filter((result) => result.status === 'failed')
      .map((result) => this.toRunDetailItem(result));

    const runDetailReport: WorkspaceRunDetailReport = {
      runId,
      schemaVersion: 1,
      createdAt: endedAt.toISOString(),
      summary: {
        filesTotal: meta.filesTotal,
        processed: processedItems.length,
        skipped: skippedItems.length,
        failed: errorItems.length
      },
      processed: processedItems,
      skipped: skippedItems,
      errors: errorItems
    };

    const runDetailPath = storage.writeRunDetailReport(runDetailReport);

    this.output.appendLine(`Workspace analysis run ${runId}`);
    this.output.appendLine(`filesTotal=${meta.filesTotal}, filesAnalyzed=${meta.filesAnalyzed}, filesSkipped=${meta.filesSkipped}, filesFailed=${meta.filesFailed}, durationMs=${meta.durationMs}`);

    const artifactPaths = storage.getArtifactPaths();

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
      artifacts: {
        ...artifactPaths,
        runDetailPath
      }
    };
  }

  private toRunDetailItem(result: WorkspaceFileResult): WorkspaceRunDetailItem {
    return {
      fileId: result.fileId,
      filePath: result.filePath,
      analyzedAt: result.analyzedAt,
      status: result.status,
      skipReason: result.skipReason,
      error: result.error,
      relationsExtracted: result.relationsExtracted
    };
  }

  private registerDeclaredClasses(classIndex: Map<string, string[]>, fileId: string, classNames: string[]): void {
    for (const className of classNames) {
      const candidates = classIndex.get(className) ?? [];
      if (!candidates.includes(fileId)) {
        candidates.push(fileId);
      }
      classIndex.set(className, candidates.sort((a, b) => a.localeCompare(b)));
    }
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
