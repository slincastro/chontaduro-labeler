import * as vscode from 'vscode';
import { WebviewSurfaceRegistry } from './WebviewSurfaceRegistry';

export type DashboardMessageListener = (message: any, webview: vscode.Webview) => void;

/**
 * Owns the lifecycle of the Chontaduro Dashboard panel: create, reveal, close, reopen.
 *
 * The panel reference is paired with an `alive` flag flipped synchronously inside
 * onDidDispose, so a stale reference can never be revealed or written to. If a reveal
 * still fails (VS Code disposed the panel before delivering the event), the reference is
 * discarded and a fresh panel is created instead of surfacing "Webview is disposed".
 */
export class DashboardPanelController {
  private static readonly viewType = 'chontaduroDashboard';

  private panel?: vscode.WebviewPanel;
  private alive = false;
  private visible = false;
  private messageDisposable?: vscode.Disposable;
  private disposeDisposable?: vscode.Disposable;
  private viewStateDisposable?: vscode.Disposable;

  private readonly visibilityEmitter = new vscode.EventEmitter<boolean>();
  public readonly onDidChangeVisibility = this.visibilityEmitter.event;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly output: vscode.OutputChannel,
    private readonly registry: WebviewSurfaceRegistry
  ) {}

  /** The panel exists. It may be sitting behind another editor tab. */
  public get isOpen(): boolean {
    return !!this.panel && this.alive;
  }

  /**
   * The panel is on screen. This, not `isOpen`, is what the sidebar mode follows: with the
   * dashboard open but hidden behind a code file, the user is reading code and wants metrics.
   */
  public get isVisible(): boolean {
    return this.isOpen && this.visible;
  }

  /**
   * Reveals the existing panel or creates a new one.
   * @returns the panel when it was newly created, undefined when an existing one was revealed.
   */
  public openOrReveal(onMessage: DashboardMessageListener): vscode.WebviewPanel | undefined {
    if (this.isOpen && this.reveal()) {
      return undefined;
    }

    // Either there was no panel, or the reference was stale: start clean.
    this.detach();

    const panel = vscode.window.createWebviewPanel(
      DashboardPanelController.viewType,
      'Chontaduro Dashboard',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')]
      }
    );

    this.panel = panel;
    this.alive = true;
    this.visible = panel.visible;
    this.registry.register('dashboard', panel.webview, () => this.alive);

    this.messageDisposable = panel.webview.onDidReceiveMessage((message) => {
      onMessage(message, panel.webview);
    });

    this.viewStateDisposable = panel.onDidChangeViewState(() => {
      this.handleViewStateChange(panel);
    });

    this.disposeDisposable = panel.onDidDispose(() => {
      this.handleDispose(panel);
    });

    this.output.appendLine('dashboardOpened');
    this.visibilityEmitter.fire(this.isVisible);

    return panel;
  }

  public close(): void {
    const panel = this.panel;
    if (!panel || !this.alive) {
      this.detach();
      return;
    }

    // Triggers onDidDispose, which performs the cleanup.
    panel.dispose();
  }

  public dispose(): void {
    this.close();
    this.visibilityEmitter.dispose();
  }

  private reveal(): boolean {
    const panel = this.panel;
    if (!panel) {
      return false;
    }

    try {
      panel.reveal(vscode.ViewColumn.Active);
      this.output.appendLine('dashboardRevealed');
      return true;
    } catch (error: any) {
      this.output.appendLine(
        `dashboardTargetDisposed surface=dashboard operation=reveal reason=${error?.message ?? String(error)}`
      );
      return false;
    }
  }

  /**
   * The panel moved between tabs, columns or focus. Only a change in on-screen state matters.
   */
  private handleViewStateChange(panel: vscode.WebviewPanel): void {
    if (this.panel !== panel) {
      return;
    }

    if (panel.visible === this.visible) {
      return;
    }

    this.visible = panel.visible;
    this.output.appendLine(`dashboardVisibilityChanged visible=${this.visible}`);
    this.visibilityEmitter.fire(this.isVisible);
  }

  /**
   * Idempotent teardown for a panel that VS Code has disposed.
   */
  private handleDispose(panel: vscode.WebviewPanel): void {
    if (this.panel !== panel) {
      return;
    }

    this.detach();
    this.output.appendLine('dashboardClosed');
    this.visibilityEmitter.fire(false);
  }

  /**
   * Drops every reference to the current panel without firing visibility events.
   */
  private detach(): void {
    this.alive = false;
    this.visible = false;
    this.panel = undefined;
    this.registry.unregister('dashboard');
    this.messageDisposable?.dispose();
    this.messageDisposable = undefined;
    this.viewStateDisposable?.dispose();
    this.viewStateDisposable = undefined;
    this.disposeDisposable?.dispose();
    this.disposeDisposable = undefined;
  }
}
