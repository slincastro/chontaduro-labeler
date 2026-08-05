import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { StatusBarAlignment } from 'vscode';
import { MetricsJSONLManager } from './jsonl/MetricsJSONLManager';
import { MetricFactory } from './metrics/MetricFactory';
import { LanguageDetector, LanguageInfo } from './language/LanguageDetector';
import { NavigationManager } from './navigation/NavigationManager';
import { MetricsRenderer } from './metrics/renderization/MetricsRenderer';
import { MessageHandlerRegistry } from './webview/MessageHandlerRegistry';
import { WorkspaceAnalysisManager } from './workspace/WorkspaceAnalysisManager';
import { GraphQueryService } from './workspace/graph/GraphQueryService';
import { GraphViewStateStorage, GraphViewState } from './workspace/storage/GraphViewStateStorage';
import { 
  ILineCountViewProvider,
  NavigateHandler,
  ToggleRefactoringHandler,
  WebviewReadyHandler,
  OpenCsvFileHandler,
  GetSettingsHandler,
  SaveSettingsHandler,
  AnalyzeWorkspaceHandler,
  CancelWorkspaceAnalysisHandler,
  OpenRunDetailReportHandler,
  LoadWorkspaceGraphHandler,
  OpenGraphNodeFileHandler,
  SaveGraphViewStateHandler,
  LoadGraphViewStateHandler,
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
    vscode.window.registerWebviewViewProvider('lineCounterView', provider)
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
      provider.openDashboardEditorTab();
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
  public _view?: vscode.WebviewView;
  public navigationManager: NavigationManager;
  public jsonlManager: MetricsJSONLManager;
  public needsRefactoring: boolean = false;
  public metricsRenderer: MetricsRenderer;
  public currentLanguageInfo?: LanguageInfo;
  private workspaceAnalysisManager: WorkspaceAnalysisManager;
  private graphViewStateStorage: GraphViewStateStorage;
  private workspaceAnalysisCancellation?: vscode.CancellationTokenSource;
  private workspaceAnalysisRunning = false;
  private editorPanel?: vscode.WebviewPanel;
  private readonly webviewTargets = new Set<vscode.Webview>();
  private currentMessageWebview?: vscode.Webview;

  constructor(
    private readonly _extensionUri: vscode.Uri,
    private readonly extensionContext: vscode.ExtensionContext
  ) {
    const defaultMetrics = MetricFactory.getCommonMetrics();
    this.navigationManager = new NavigationManager(this._extensionUri, output);
    this.jsonlManager = new MetricsJSONLManager(defaultMetrics, output);
    this.metricsRenderer = new MetricsRenderer(this._extensionUri, output);
    this.workspaceAnalysisManager = new WorkspaceAnalysisManager(output);
    this.graphViewStateStorage = new GraphViewStateStorage(this.extensionContext.workspaceState);
  }

  public get hasView(): boolean {
    return !!this._view;
  }

  public get hasAnyView(): boolean {
    return !!this._view || !!this.editorPanel;
  }

  private messageHandlerRegistry = new MessageHandlerRegistry();

  private initializeMessageHandlers(): void {
    this.messageHandlerRegistry.registerHandler('navigate', new NavigateHandler());
    this.messageHandlerRegistry.registerHandler('toggleRefactoring', new ToggleRefactoringHandler());
    this.messageHandlerRegistry.registerHandler('webviewReady', new WebviewReadyHandler());
    this.messageHandlerRegistry.registerHandler('openCsvFile', new OpenCsvFileHandler());
    this.messageHandlerRegistry.registerHandler('getSettings', new GetSettingsHandler());
    this.messageHandlerRegistry.registerHandler('saveSettings', new SaveSettingsHandler());
    this.messageHandlerRegistry.registerHandler('analyzeWorkspace', new AnalyzeWorkspaceHandler());
    this.messageHandlerRegistry.registerHandler('cancelWorkspaceAnalysis', new CancelWorkspaceAnalysisHandler());
    this.messageHandlerRegistry.registerHandler('openRunDetailReport', new OpenRunDetailReportHandler());
    this.messageHandlerRegistry.registerHandler('loadWorkspaceGraph', new LoadWorkspaceGraphHandler());
    this.messageHandlerRegistry.registerHandler('openGraphNodeFile', new OpenGraphNodeFileHandler());
    this.messageHandlerRegistry.registerHandler('saveGraphViewState', new SaveGraphViewStateHandler());
    this.messageHandlerRegistry.registerHandler('loadGraphViewState', new LoadGraphViewStateHandler());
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
    this._view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this._extensionUri, 'media')]
    };

    if (this.messageHandlerRegistry.getRegisteredCommands().length === 0) {
      this.initializeMessageHandlers();
    }

    this.webviewTargets.add(webviewView.webview);
    const messageDisposable = webviewView.webview.onDidReceiveMessage((message) => {
      this.handleWebviewMessage(message, webviewView.webview);
    });
    const disposeDisposable = webviewView.onDidDispose(() => {
      this.webviewTargets.delete(webviewView.webview);
      if (this._view === webviewView) {
        this._view = undefined;
      }
      messageDisposable.dispose();
    });

    this.extensionContext.subscriptions.push(messageDisposable, disposeDisposable);

    this.tryPostMessage(webviewView.webview, {
      command: 'dashboardVisibilityChanged',
      isOpen: this.isDashboardOpen()
    });

    this.loadProjectFiles().then(() => {
      this.update();
      this.sendWorkspaceFileSummary();
    });
  }

  public openDashboardEditorTab(): void {
    if (this.editorPanel) {
      this.editorPanel.reveal(vscode.ViewColumn.Active);
      this.broadcastDashboardVisibility();
      this.update();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'chontaduroDashboard',
      'Chontaduro Dashboard',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this._extensionUri, 'media')]
      }
    );

    this.editorPanel = panel;
    this.webviewTargets.add(panel.webview);
  this.broadcastDashboardVisibility();

    const messageDisposable = panel.webview.onDidReceiveMessage((message) => {
      this.handleWebviewMessage(message, panel.webview);
    });

    panel.onDidDispose(() => {
      this.webviewTargets.delete(panel.webview);
      if (this.editorPanel === panel) {
        this.editorPanel = undefined;
      }
      messageDisposable.dispose();
      this.broadcastDashboardVisibility();
    });

    this.loadProjectFiles().then(() => {
      this.update();
      this.sendWorkspaceFileSummary();
    });
  }

  public postMessageToCurrentWebview(message: any): void {
    if (this.currentMessageWebview) {
      const sent = this.tryPostMessage(this.currentMessageWebview, message);
      if (sent) {
        return;
      }
    }

    this.postMessageToAllWebviews(message);
  }

  public sendDashboardVisibilityToCurrentWebview(): void {
    this.postMessageToCurrentWebview({
      command: 'dashboardVisibilityChanged',
      isOpen: this.isDashboardOpen()
    });
  }

  private isDashboardOpen(): boolean {
    return !!this.editorPanel;
  }

  private broadcastDashboardVisibility(): void {
    this.postMessageToAllWebviews({
      command: 'dashboardVisibilityChanged',
      isOpen: this.isDashboardOpen()
    });
  }

  private tryPostMessage(webview: vscode.Webview, message: any): boolean {
    try {
      webview.postMessage(message);
      return true;
    } catch (error: any) {
      this.webviewTargets.delete(webview);

      if (this._view?.webview === webview) {
        this._view = undefined;
      }

      if (this.editorPanel?.webview === webview) {
        this.editorPanel = undefined;
      }

      if (this.currentMessageWebview === webview) {
        this.currentMessageWebview = undefined;
      }

      output.appendLine(`Skipped disposed webview target: ${error?.message ?? String(error)}`);
      return false;
    }
  }

  private postMessageToAllWebviews(message: any): void {
    for (const webview of Array.from(this.webviewTargets)) {
      this.tryPostMessage(webview, message);
    }
  }

  private handleWebviewMessage(message: any, sourceWebview: vscode.Webview): void {
    output.appendLine(`Received message from webview: ${message.command}`);

    this.currentMessageWebview = sourceWebview;
    try {
      if (!this.messageHandlerRegistry.dispatch(message, this)) {
        output.appendLine(`No handler registered for command: ${message.command}`);
      }
    } finally {
      this.currentMessageWebview = undefined;
    }
  }

  private async loadProjectFiles() {
    await this.navigationManager.loadProjectFiles();
  }

  public update() {
    if (this.webviewTargets.size === 0) {
      return;
    }
    
    this.metricsRenderer.clearHighlights();

    const activeUri = vscode.window.activeTextEditor?.document.uri;
    const uri = activeUri ?? this.navigationManager.currentFile;
    if (!uri) {
      return;
    }

    vscode.workspace.openTextDocument(uri).then(document => {
      const fileName = uri.fsPath.split('/').pop() || 'Archivo';
      
      const languageInfo = LanguageDetector.detectLanguage(document);
      output.appendLine(`Detected language: ${languageInfo.name}`);
      
      this.currentLanguageInfo = languageInfo;
      
      const metrics = MetricFactory.getMetricsForLanguage(document.languageId.toLowerCase());
      
      this.jsonlManager = new MetricsJSONLManager(metrics, output);
      const processedFilesCount = this.jsonlManager.getProcessedFilesCount();

      if (this._view) {
        this.metricsRenderer.renderMetrics(
          document,
          metrics,
          { webview: this._view.webview },
          fileName,
          processedFilesCount,
          isLoading,
          false,
          true
        );
      }

      if (this.editorPanel) {
        this.metricsRenderer.renderMetrics(
          document,
          metrics,
          { webview: this.editorPanel.webview },
          fileName,
          processedFilesCount,
          isLoading,
          true,
          false
        );
      }
      
      setTimeout(() => {
        output.appendLine(`Sending language info: ${languageInfo.name}, ${languageInfo.icon}, ${languageInfo.color}`);
        this.postMessageToAllWebviews({
          command: 'setLanguageInfo',
          name: languageInfo.name,
          icon: languageInfo.icon,
          color: languageInfo.color
        });
        this.sendWorkspaceFileSummary();
      }, 100); 
    });
  }


  public openJSONLFile() {
    const jsonlFilePath = this.getJSONLFilePath();
    
    if (jsonlFilePath && fs.existsSync(jsonlFilePath)) {
      output.appendLine(`Opening JSONL file: ${jsonlFilePath}`);
      
      vscode.workspace.openTextDocument(jsonlFilePath).then(doc => {
        vscode.window.showTextDocument(doc);
      }, (error: Error) => {
        output.appendLine(`Error opening JSONL file: ${error}`);
        vscode.window.showErrorMessage(`Failed to open JSONL file: ${error.message}`);
      });
    } else {
      output.appendLine('JSONL file not found');
      vscode.window.showWarningMessage('JSONL file not found or not yet created.');
    }
  }
  
  /**
   * For backward compatibility - opens the JSONL file
   */
  public openCsvFile() {
    this.openJSONLFile();
  }
  
  private getJSONLFilePath(): string | null {

    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (workspaceFolder) {
      const metricsDir = path.join(workspaceFolder.uri.fsPath, 'metrics-data');
      return path.join(metricsDir, 'metrics.jsonl');
    }
    return null;
  }

  public async navigateFile(direction: 'next' | 'prev') {
    if (!this.navigationManager.hasFiles) return;
    
    this.metricsRenderer.clearHighlights();

    this.navigationManager.setNeedsRefactoring(this.needsRefactoring);
    
    await this.navigationManager.navigateFile(direction);
    
    this.needsRefactoring = false;
    
    if (this._view) {
      this.tryPostMessage(this._view.webview, { command: 'resetRefactoringCheckbox' });
    }
    
    this.update();
  }

  
  public openSettings() {
    output.appendLine('openSettings method called');

    if (this.webviewTargets.size === 0) {
      output.appendLine('No view available');
      return;
    }
    
    output.appendLine('Sending openSettings message to webview');
    this.postMessageToAllWebviews({ command: 'openSettings' });
  }
  
  public sendSettings() {
    if (this.webviewTargets.size === 0) return;
    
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

    this.postMessageToAllWebviews({ command: 'workspaceAnalysisStarted' });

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

              this.postMessageToAllWebviews({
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
        this.postMessageToAllWebviews({ command: 'workspaceAnalysisCanceled' });
        vscode.window.showInformationMessage('Workspace analysis canceled.');
        return;
      }

      this.postMessageToAllWebviews({
        command: 'workspaceAnalysisCompleted',
        summary
      });
      this.sendWorkspaceFileSummary();

      vscode.window.showInformationMessage(
        `Workspace analysis completed. Files analyzed: ${summary.meta.filesAnalyzed}, skipped: ${summary.meta.filesSkipped}, failed: ${summary.meta.filesFailed}`
      );
    } catch (error: any) {
      if (this.workspaceAnalysisCancellation?.token.isCancellationRequested) {
        this.postMessageToAllWebviews({ command: 'workspaceAnalysisCanceled' });
        vscode.window.showInformationMessage('Workspace analysis canceled.');
      } else {
        this.postMessageToAllWebviews({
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
        snapshot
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
    if (this.webviewTargets.size === 0) {
      return;
    }

    try {
      const doc = await vscode.workspace.openTextDocument(filePath);
      await vscode.window.showTextDocument(doc, { preview: false });
      this.postMessageToCurrentWebview({
        command: 'graphNodeOpenResult',
        ok: true
      });
      output.appendLine(`nodeOpened path=${filePath}`);
    } catch (error: any) {
      this.postMessageToCurrentWebview({
        command: 'graphNodeOpenResult',
        ok: false,
        error: error?.message ?? String(error)
      });
    }
  }

  public async saveGraphViewState(state: GraphViewState): Promise<void> {
    await this.graphViewStateStorage.save(state);
    this.postMessageToAllWebviews({
      command: 'graphViewStateSynced',
      state
    });
  }

  public async loadGraphViewState(): Promise<void> {
    if (this.webviewTargets.size === 0) {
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

  public sendWorkspaceFileSummary(): void {
    const summary = this.buildWorkspaceFileSummary();
    this.postMessageToAllWebviews({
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
