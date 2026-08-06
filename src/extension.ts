import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { StatusBarAlignment } from 'vscode';
import { MetricFactory } from './metrics/MetricFactory';
import { LanguageDetector, LanguageInfo } from './language/LanguageDetector';
import { NavigationManager } from './navigation/NavigationManager';
import { MetricsRenderer } from './metrics/renderization/MetricsRenderer';
import { MessageHandlerRegistry } from './webview/MessageHandlerRegistry';
import { WebviewSurfaceRegistry, WebviewSurface, SidebarMode, deriveSidebarMode } from './webview/WebviewSurfaceRegistry';
import { DashboardPanelController } from './webview/DashboardPanelController';
import { WorkspaceAnalysisManager } from './workspace/WorkspaceAnalysisManager';
import { GraphQueryService } from './workspace/graph/GraphQueryService';
import { GraphViewStateStorage, GraphViewState } from './workspace/storage/GraphViewStateStorage';
import {
  ILineCountViewProvider,
  NavigateHandler,
  WebviewReadyHandler,
  GetSettingsHandler,
  SaveSettingsHandler,
  AnalyzeWorkspaceHandler,
  OpenDashboardHandler,
  CancelWorkspaceAnalysisHandler,
  OpenRunDetailReportHandler,
  LoadWorkspaceGraphHandler,
  OpenGraphNodeFileHandler,
  SaveGraphViewStateHandler,
  LoadGraphViewStateHandler,
  GraphLayoutSummaryHandler,
  GraphEncodingSummaryHandler,
  GraphGroupingSummaryHandler,
  StartOpenAIRequestHandler,
  EndOpenAIRequestHandler,
  HighlightDuplicatedCodeHandler,
  HighlightLoopsHandler,
  HighlightMethodsHandler,
  HighlightMaxDepthHandler,
  HighlightIfsHandler,
  HighlightConstructorsHandler,
  HighlightLambdasHandler
} from './webview/MessageHandlers';

const output = vscode.window.createOutputChannel("LineCounter");
output.appendLine('Canal LineCounter iniciado');

let statusBarItem: vscode.StatusBarItem;
let isLoading = false;

MetricFactory.initializeRegistry();

interface WorkspaceFileSummary {
  totalFiles: number;
  totalTypes: number;
  byType: Array<{
    type: string;
    count: number;
  }>;
}

export function activate(context: vscode.ExtensionContext) {
  output.appendLine("Activando extensión chontaduro");
  
  statusBarItem = vscode.window.createStatusBarItem(StatusBarAlignment.Right, 100);
  statusBarItem.text = "$(symbol-misc)";
  statusBarItem.tooltip = "Chontaduro Labeler";
  statusBarItem.command = 'lineCounterView.focus';
  context.subscriptions.push(statusBarItem);
  statusBarItem.show();

  statusBarItem.text = "$(symbol-misc)";
  
  const provider = new LineCountViewProvider(context.extensionUri, context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('lineCounterView', provider),
    { dispose: () => provider.dispose() }
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lineCounterView.focus', () => {
      vscode.commands.executeCommand('workbench.view.extension.lineCounterContainer');
    })
  );

    vscode.window.onDidChangeActiveTextEditor(() => {
      if (provider.hasAnyView) {
        provider.update();
      }
    });

    vscode.workspace.onDidChangeTextDocument(() => {
      if (provider.hasAnyView) {
        provider.update();
      }
    });
    
  context.subscriptions.push(
    vscode.commands.registerCommand('lineCounterView.openSettings', () => {
      if (provider.hasAnyView) {
        provider.openSettings();
      }
    })
  );
  
  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.startLoading', () => {
      startLoading();
    })
  );
  
  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.stopLoading', () => {
      stopLoading();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lineCounterView.navigatePrevious', () => {
      if (provider.hasAnyView) {
        provider.navigateFile('prev');
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('lineCounterView.navigateNext', () => {
      if (provider.hasAnyView) {
        provider.navigateFile('next');
      }
    })
  );
  
  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.updateAIMetrics', () => {
      if (provider.hasAnyView) {
        provider.update();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.analyzeWorkspace', async () => {
      await provider.analyzeWorkspace();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.cancelWorkspaceAnalysis', () => {
      provider.cancelWorkspaceAnalysis();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('chontaduro.openDashboardTab', () => {
      provider.openDashboard();
    })
  );
}

export function deactivate() {
  if (statusBarItem) {
    statusBarItem.dispose();
  }
}

export function startLoading() {
  if (isLoading) {
    return;
  }
  
  isLoading = true;
  statusBarItem.text = "$(sync~spin)";
}

export function stopLoading() {
  isLoading = false;
  statusBarItem.text = "$(symbol-misc)";
}


export class LineCountViewProvider implements vscode.WebviewViewProvider, ILineCountViewProvider {
  public navigationManager: NavigationManager;
  public metricsRenderer: MetricsRenderer;
  public currentLanguageInfo?: LanguageInfo;
  private workspaceAnalysisManager: WorkspaceAnalysisManager;
  private graphViewStateStorage: GraphViewStateStorage;
  private workspaceAnalysisCancellation?: vscode.CancellationTokenSource;
  private workspaceAnalysisRunning = false;
  private readonly surfaces: WebviewSurfaceRegistry;
  private readonly dashboard: DashboardPanelController;
  private sidebarAlive = false;
  private sidebarDisposables: vscode.Disposable[] = [];
  private currentMessageSurface?: WebviewSurface;

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly extensionContext: vscode.ExtensionContext
  ) {
    this.surfaces = new WebviewSurfaceRegistry(output);
    this.dashboard = new DashboardPanelController(this._extensionUri, output, this.surfaces);
    this.navigationManager = new NavigationManager(this._extensionUri, output);
    this.metricsRenderer = new MetricsRenderer(this._extensionUri, output, this.surfaces);
    this.workspaceAnalysisManager = new WorkspaceAnalysisManager(output);
    this.graphViewStateStorage = new GraphViewStateStorage(this.extensionContext.workspaceState);

    this.dashboard.onDidChangeVisibility((isVisible) => {
      this.onDashboardVisibilityChanged(isVisible);
    });
  }

  public get hasView(): boolean {
    return this.surfaces.has('sidebar');
  }

  public get hasAnyView(): boolean {
    return this.surfaces.size > 0;
  }

  public get sidebarMode(): SidebarMode {
    return deriveSidebarMode(this.dashboard.isVisible);
  }

  public dispose(): void {
    this.sidebarDisposables.forEach((disposable) => disposable.dispose());
    this.sidebarDisposables = [];
    this.dashboard.dispose();
  }

  private messageHandlerRegistry = new MessageHandlerRegistry();

  private initializeMessageHandlers(): void {
    this.messageHandlerRegistry.registerHandler('navigate', new NavigateHandler());
    this.messageHandlerRegistry.registerHandler('webviewReady', new WebviewReadyHandler());
    this.messageHandlerRegistry.registerHandler('getSettings', new GetSettingsHandler());
    this.messageHandlerRegistry.registerHandler('saveSettings', new SaveSettingsHandler());
    this.messageHandlerRegistry.registerHandler('analyzeWorkspace', new AnalyzeWorkspaceHandler());
    this.messageHandlerRegistry.registerHandler('openDashboard', new OpenDashboardHandler());
    this.messageHandlerRegistry.registerHandler('cancelWorkspaceAnalysis', new CancelWorkspaceAnalysisHandler());
    this.messageHandlerRegistry.registerHandler('openRunDetailReport', new OpenRunDetailReportHandler());
    this.messageHandlerRegistry.registerHandler('loadWorkspaceGraph', new LoadWorkspaceGraphHandler());
    this.messageHandlerRegistry.registerHandler('openGraphNodeFile', new OpenGraphNodeFileHandler());
    this.messageHandlerRegistry.registerHandler('saveGraphViewState', new SaveGraphViewStateHandler());
    this.messageHandlerRegistry.registerHandler('loadGraphViewState', new LoadGraphViewStateHandler());
    this.messageHandlerRegistry.registerHandler('graphLayoutSummary', new GraphLayoutSummaryHandler());
    this.messageHandlerRegistry.registerHandler('graphEncodingSummary', new GraphEncodingSummaryHandler());
    this.messageHandlerRegistry.registerHandler('graphGroupingSummary', new GraphGroupingSummaryHandler());
    this.messageHandlerRegistry.registerHandler('startOpenAIRequest', new StartOpenAIRequestHandler());
    this.messageHandlerRegistry.registerHandler('endOpenAIRequest', new EndOpenAIRequestHandler());
    this.messageHandlerRegistry.registerHandler('highlightDuplicatedCode', new HighlightDuplicatedCodeHandler());
    this.messageHandlerRegistry.registerHandler('highlightLoops', new HighlightLoopsHandler());
    this.messageHandlerRegistry.registerHandler('highlightMethods', new HighlightMethodsHandler());
    this.messageHandlerRegistry.registerHandler('highlightMaxDepth', new HighlightMaxDepthHandler());
    this.messageHandlerRegistry.registerHandler('highlightIfs', new HighlightIfsHandler());
    this.messageHandlerRegistry.registerHandler('highlightConstructors', new HighlightConstructorsHandler());
    this.messageHandlerRegistry.registerHandler('highlightLambdas', new HighlightLambdasHandler());
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this._extensionUri, 'media')]
    };

    if (this.messageHandlerRegistry.getRegisteredCommands().length === 0) {
      this.initializeMessageHandlers();
    }

    // A previous sidebar instance may still hold disposables from an earlier resolve cycle.
    this.sidebarDisposables.forEach((disposable) => disposable.dispose());
    this.sidebarDisposables = [];

    this.sidebarAlive = true;
    this.surfaces.register('sidebar', webviewView.webview, () => this.sidebarAlive);

    this.sidebarDisposables.push(
      webviewView.webview.onDidReceiveMessage((message) => {
        this.handleWebviewMessage(message, 'sidebar');
      })
    );

    this.sidebarDisposables.push(
      webviewView.onDidDispose(() => {
        this.sidebarAlive = false;
        this.surfaces.unregister('sidebar');
        this.sidebarDisposables.forEach((disposable) => disposable.dispose());
        this.sidebarDisposables = [];
      })
    );

    this.surfaces.post('sidebar', {
      command: 'dashboardVisibilityChanged',
      isVisible: this.dashboard.isVisible
    });

    this.loadProjectFiles().then(() => {
      this.update();
      this.sendWorkspaceFileSummary();
    });
  }

  /**
   * Single entry point for opening the dashboard, shared by the sidebar button and the
   * command palette action (SPEC-003 FR-1).
   */
  public openDashboard(): void {
    const createdPanel = this.dashboard.openOrReveal((message) => {
      this.handleWebviewMessage(message, 'dashboard');
    });

    if (createdPanel) {
      this.metricsRenderer.renderDashboardShell();
    }
  }

  private onDashboardVisibilityChanged(isVisible: boolean): void {
    output.appendLine(`sidebarModeChanged mode=${this.sidebarMode}`);

    // The sidebar toggles its blocks client-side, so the mode switch costs no HTML reload.
    this.surfaces.postAll({
      command: 'dashboardVisibilityChanged',
      isVisible
    });

    // Back to file mode: refresh so the metrics match whatever editor is now on screen,
    // instead of whatever was active the last time the sidebar rendered.
    if (!isVisible) {
      this.update();
    }
  }

  public postMessageToCurrentWebview(message: any): void {
    if (this.currentMessageSurface && this.surfaces.post(this.currentMessageSurface, message)) {
      return;
    }

    this.surfaces.postAll(message);
  }

  public sendDashboardVisibilityToCurrentWebview(): void {
    this.postMessageToCurrentWebview({
      command: 'dashboardVisibilityChanged',
      isVisible: this.dashboard.isVisible
    });
  }

  private handleWebviewMessage(message: any, sourceSurface: WebviewSurface): void {
    output.appendLine(`Received message from ${sourceSurface}: ${message.command}`);

    this.currentMessageSurface = sourceSurface;
    try {
      if (!this.messageHandlerRegistry.dispatch(message, this)) {
        output.appendLine(`No handler registered for command: ${message.command}`);
      }
    } finally {
      this.currentMessageSurface = undefined;
    }
  }

  private async loadProjectFiles() {
    await this.navigationManager.loadProjectFiles();
  }

  /**
   * Refreshes the sidebar for the active file. The dashboard is never re-rendered here:
   * per SPEC-003 FR-2 it carries no per-file metrics and is updated through messages only.
   */
  public update() {
    if (!this.surfaces.has('sidebar')) {
      return;
    }

    this.metricsRenderer.clearHighlights();

    const activeUri = vscode.window.activeTextEditor?.document.uri;
    const uri = activeUri ?? this.navigationManager.currentFile;
    if (!uri) {
      return;
    }

    vscode.workspace.openTextDocument(uri).then(document => {
      // Re-checked after the await: the sidebar may have been disposed while the document loaded.
      if (!this.surfaces.has('sidebar')) {
        return;
      }

      const fileName = uri.fsPath.split('/').pop() || 'Archivo';

      const languageInfo = LanguageDetector.detectLanguage(document);
      output.appendLine(`Detected language: ${languageInfo.name}`);

      this.currentLanguageInfo = languageInfo;

      const metrics = MetricFactory.getMetricsForLanguage(document.languageId.toLowerCase());

      this.metricsRenderer.renderMetrics(
        document,
        metrics,
        fileName,
        isLoading,
        { surface: 'sidebar', sidebarMode: this.sidebarMode }
      );

      setTimeout(() => {
        output.appendLine(`Sending language info: ${languageInfo.name}, ${languageInfo.icon}, ${languageInfo.color}`);
        this.surfaces.postAll({
          command: 'setLanguageInfo',
          name: languageInfo.name,
          icon: languageInfo.icon,
          color: languageInfo.color
        });
        this.sendWorkspaceFileSummary();
      }, 100);
    });
  }


  public async navigateFile(direction: 'next' | 'prev') {
    if (!this.navigationManager.hasFiles) return;

    this.metricsRenderer.clearHighlights();

    await this.navigationManager.navigateFile(direction);

    this.update();
  }

  /**
   * Settings belong to the sidebar (SPEC-003 §6.1), so the panel is never opened on the dashboard.
   */
  public openSettings() {
    output.appendLine('openSettings method called');

    if (!this.surfaces.has('sidebar')) {
      output.appendLine('No sidebar available');
      return;
    }

    output.appendLine('Sending openSettings message to sidebar');
    this.surfaces.post('sidebar', { command: 'openSettings' });
  }

  public sendSettings() {
    if (!this.hasAnyView) return;

    const config = vscode.workspace.getConfiguration('lineCounter');
    const apiKey = config.get<string>('openai.apiKey') || '';
    const model = config.get<string>('openai.model') || 'gpt-3.5-turbo';
    
    this.postMessageToCurrentWebview({
      command: 'setSettings',
      settings: {
        apiKey,
        model
      }
    });
    
    output.appendLine('Sent settings to webview');
  }
  
  public highlightDuplicatedCode(document: vscode.TextDocument, duplicatedBlocks: { startLine: number, endLine: number, blockId?: string }[]) {
    this.metricsRenderer.highlightDuplicatedCode(document, duplicatedBlocks);
  }
  
  public saveSettings(settings: { apiKey: string, model: string }) {
    const config = vscode.workspace.getConfiguration('lineCounter');
    config.update('openai.apiKey', settings.apiKey, true);
    config.update('openai.model', settings.model, true);
    
    output.appendLine('Saved settings to configuration');
    vscode.window.showInformationMessage('Configuración de OpenAI guardada correctamente');
  }
  
  public highlightMethods(document: vscode.TextDocument, methodBlocks: { startLine: number, endLine: number, size: number, name?: string }[]) {
    this.metricsRenderer.highlightMethods(document, methodBlocks);
  }
  
  public highlightLoops(document: vscode.TextDocument, loopBlocks: { startLine: number, endLine: number, loopType: string }[]) {
    this.metricsRenderer.highlightLoops(document, loopBlocks);
  }
  
  public highlightConstructors(document: vscode.TextDocument, constructorBlocks: { startLine: number, endLine: number, name?: string }[]) {
    this.metricsRenderer.highlightConstructors(document, constructorBlocks);
  }

  public async analyzeWorkspace(): Promise<void> {
    if (this.workspaceAnalysisRunning) {
      vscode.window.showInformationMessage('Workspace analysis is already running.');
      return;
    }

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      vscode.window.showErrorMessage('No workspace folder found.');
      return;
    }

    this.workspaceAnalysisRunning = true;
    this.workspaceAnalysisCancellation = new vscode.CancellationTokenSource();

    this.surfaces.postAll({ command: 'workspaceAnalysisStarted' });

    try {
      const summary = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Chontaduro: Analyzing Python workspace',
          cancellable: true
        },
        async (progress, token) => {
          token.onCancellationRequested(() => {
            this.workspaceAnalysisCancellation?.cancel();
          });

          const result = await this.workspaceAnalysisManager.analyzePythonWorkspace(
            this.workspaceAnalysisCancellation!.token,
            (current, total, filePath) => {
              progress.report({
                message: `${current}/${total} ${path.basename(filePath)}`,
                increment: total > 0 ? (100 / total) : 0
              });

              this.surfaces.postAll({
                command: 'workspaceAnalysisProgress',
                current,
                total,
                filePath
              });
            }
          );

          return result;
        }
      );

      if (this.workspaceAnalysisCancellation?.token.isCancellationRequested) {
        this.surfaces.postAll({ command: 'workspaceAnalysisCanceled' });
        vscode.window.showInformationMessage('Workspace analysis canceled.');
        return;
      }

      this.surfaces.postAll({
        command: 'workspaceAnalysisCompleted',
        summary
      });
      this.sendWorkspaceFileSummary();

      vscode.window.showInformationMessage(
        `Workspace analysis completed. Files analyzed: ${summary.meta.filesAnalyzed}, skipped: ${summary.meta.filesSkipped}, failed: ${summary.meta.filesFailed}`
      );
    } catch (error: any) {
      if (this.workspaceAnalysisCancellation?.token.isCancellationRequested) {
        this.surfaces.postAll({ command: 'workspaceAnalysisCanceled' });
        vscode.window.showInformationMessage('Workspace analysis canceled.');
      } else {
        this.surfaces.postAll({
          command: 'workspaceAnalysisFailed',
          error: error?.message ?? String(error)
        });
        vscode.window.showErrorMessage(`Workspace analysis failed: ${error?.message ?? String(error)}`);
      }
    } finally {
      this.workspaceAnalysisRunning = false;
      this.workspaceAnalysisCancellation?.dispose();
      this.workspaceAnalysisCancellation = undefined;
    }
  }

  public cancelWorkspaceAnalysis(): void {
    this.workspaceAnalysisCancellation?.cancel();
  }

  public async loadWorkspaceGraph(): Promise<void> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      return;
    }

    try {
      const graphQueryService = new GraphQueryService(workspaceFolder.uri.fsPath);
      const snapshot = graphQueryService.loadLatestSnapshot();
      this.postMessageToCurrentWebview({
        command: 'workspaceGraphLoaded',
        snapshot,
        // Derived from the metric registry rather than stored in the snapshot, so it stays
        // correct for snapshots produced before a metric declared its polarity.
        metricPolarity: MetricFactory.getMetricPolarities(),
        metricAggregation: MetricFactory.getMetricAggregations()
      });
      output.appendLine(`graphLoaded runId=${snapshot.runId} nodes=${snapshot.nodes.length} edges=${snapshot.edges.length}`);
    } catch (error: any) {
      this.postMessageToCurrentWebview({
        command: 'workspaceGraphLoadFailed',
        error: error?.message ?? String(error)
      });
      output.appendLine(`graphLoadFailed: ${error?.message ?? String(error)}`);
    }
  }

  public async openGraphNodeFile(filePath: string): Promise<void> {
    if (!this.hasAnyView) {
      return;
    }

    // Captured before awaiting: currentMessageSurface is cleared when dispatch returns.
    const originSurface = this.currentMessageSurface ?? 'dashboard';

    try {
      const doc = await vscode.workspace.openTextDocument(filePath);
      await vscode.window.showTextDocument(doc, { preview: false });
      this.surfaces.post(originSurface, {
        command: 'graphNodeOpenResult',
        ok: true
      });
      output.appendLine(`nodeOpened path=${filePath}`);
    } catch (error: any) {
      this.surfaces.post(originSurface, {
        command: 'graphNodeOpenResult',
        ok: false,
        error: error?.message ?? String(error)
      });
    }
  }

  /**
   * Filters live in the sidebar while the graph renders in the dashboard, so the persisted
   * state is the single source of truth and is echoed to every surface except the origin
   * (SPEC-003 FR-4). Skipping the origin keeps a webview from overwriting the control the
   * user is still typing into.
   */
  public async saveGraphViewState(state: GraphViewState): Promise<void> {
    // Captured before awaiting: currentMessageSurface is cleared when dispatch returns.
    const originSurface = this.currentMessageSurface;

    const previous = this.graphViewStateStorage.load();
    await this.graphViewStateStorage.save(state);

    if (previous.selectedNodeId && !state.selectedNodeId) {
      output.appendLine('graphSelectionCleared');
    }

    if (previous.focusDepth !== state.focusDepth) {
      output.appendLine(`graphFocusDepthChanged depth=${state.focusDepth ?? 'default'}`);
    }

    if (previous.layoutMode !== state.layoutMode) {
      output.appendLine(`graphLayoutModeChanged mode=${state.layoutMode ?? 'circular'}`);
    }

    if (previous.groupingLevel !== state.groupingLevel) {
      output.appendLine(`graphGroupingLevelChanged level=${state.groupingLevel ?? 0}`);
    }

    const targets = this.surfaces.liveSurfaces().filter((surface) => surface !== originSurface);
    if (targets.length > 0) {
      output.appendLine(`graphFiltersSynced from=${originSurface ?? 'unknown'} to=${targets.join(',')}`);
    }

    this.surfaces.postToOthers(originSurface, {
      command: 'graphViewStateSynced',
      state
    });
  }

  public async loadGraphViewState(): Promise<void> {
    if (!this.hasAnyView) {
      return;
    }

    const state = this.graphViewStateStorage.load();
    this.postMessageToCurrentWebview({
      command: 'graphViewStateLoaded',
      state
    });
  }

  public async openLatestRunDetailReport(): Promise<void> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      vscode.window.showErrorMessage('No workspace folder found.');
      return;
    }

    const metricsDir = path.join(workspaceFolder.uri.fsPath, 'metrics-data');
    const graphIndexPath = path.join(metricsDir, 'workspace-graph-index.json');

    if (!fs.existsSync(graphIndexPath)) {
      vscode.window.showWarningMessage('No workspace graph index found yet. Run Analyze Workspace first.');
      return;
    }

    try {
      const raw = fs.readFileSync(graphIndexPath, 'utf8');
      const parsed = JSON.parse(raw) as { latestRunId?: string | null };
      const latestRunId = parsed.latestRunId;

      if (!latestRunId) {
        vscode.window.showWarningMessage('No latest run found in workspace graph index.');
        return;
      }

      const reportPath = path.join(metricsDir, `workspace-run-detail-${latestRunId}.json`);
      if (!fs.existsSync(reportPath)) {
        vscode.window.showWarningMessage('Latest run detail report file was not found.');
        return;
      }

      const doc = await vscode.workspace.openTextDocument(reportPath);
      await vscode.window.showTextDocument(doc, { preview: false });
    } catch (error: any) {
      vscode.window.showErrorMessage(`Failed to open latest run detail report: ${error?.message ?? String(error)}`);
    }
  }

  /**
   * Role classification summary of the semantic layout (SPEC-006 NFR-5). The webview only sends
   * it when the result actually changes, so this does not fire on every repaint.
   */
  public logGraphLayoutSummary(summary: {
    hasAnchors?: boolean;
    anchorCounts?: Record<string, number>;
    unclassifiedCount?: number;
  }): void {
    if (!summary?.hasAnchors) {
      output.appendLine('graphLayoutNoAnchors');
      return;
    }

    const counts = summary.anchorCounts ?? {};
    output.appendLine(
      `graphLayoutAnchors entrypoint=${counts.entrypoint ?? 0} persistence=${counts.persistence ?? 0} ` +
      `messaging=${counts.messaging ?? 0} external=${counts.external ?? 0} ` +
      `unclassified=${summary.unclassifiedCount ?? 0}`
    );
  }

  /**
   * Reparto de bandas de anomalia y dominio de tamano (SPEC-007 NFR-5). El webview solo lo manda
   * cuando el reparto cambia, asi que no se dispara en cada repintado.
   */
  public logGraphEncodingSummary(summary: {
    bandCounts?: Record<string, number>;
    unscoredCount?: number;
    lineCountDomain?: { min?: number; max?: number; saturation?: number };
  }): void {
    const counts = summary?.bandCounts ?? {};
    const domain = summary?.lineCountDomain ?? {};

    output.appendLine(
      `graphNodeEncoding lineCount=${domain.min ?? 0}..${domain.max ?? 0} ` +
      `saturation=${Math.round(domain.saturation ?? 0)} ` +
      `bands=${counts['0'] ?? 0}/${counts['1'] ?? 0}/${counts['2'] ?? 0}/${counts['3'] ?? 0} ` +
      `unscored=${summary?.unscoredCount ?? 0}`
    );
  }

  /**
   * Resultado del agrupamiento del grafo (SPEC-008 NFR-4). El webview solo lo manda cuando el
   * resultado cambia, asi que no se dispara en cada repintado.
   */
  public logGraphGroupingSummary(summary: {
    level?: number;
    rootDepth?: number;
    files?: number;
    groups?: number;
    internalEdges?: number;
    droppedEdges?: number;
  }): void {
    output.appendLine(
      `graphGrouped level=${summary?.level ?? 0} rootDepth=${summary?.rootDepth ?? 0} ` +
      `files=${summary?.files ?? 0} ` +
      `groups=${summary?.groups ?? 0} internalEdges=${summary?.internalEdges ?? 0} ` +
      `droppedEdges=${summary?.droppedEdges ?? 0}`
    );
  }

  public sendWorkspaceFileSummary(): void {
    const summary = this.buildWorkspaceFileSummary();
    this.surfaces.postAll({
      command: 'workspaceFileSummary',
      summary
    });
  }

  private buildWorkspaceFileSummary(): WorkspaceFileSummary {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      return {
        totalFiles: 0,
        totalTypes: 0,
        byType: []
      };
    }

    const excludedDirs = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', 'out']);
    const typeCounter = new Map<string, number>();
    let totalFiles = 0;

    const walk = (dirPath: string): void => {
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          if (!excludedDirs.has(entry.name)) {
            walk(fullPath);
          }
          continue;
        }

        if (!entry.isFile()) {
          continue;
        }

        totalFiles += 1;
        const ext = path.extname(entry.name).toLowerCase();
        const type = ext ? ext.slice(1) : 'no_ext';
        typeCounter.set(type, (typeCounter.get(type) ?? 0) + 1);
      }
    };

    walk(workspaceFolder.uri.fsPath);

    const byType = Array.from(typeCounter.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));

    return {
      totalFiles,
      totalTypes: byType.length,
      byType
    };
  }
  
}
