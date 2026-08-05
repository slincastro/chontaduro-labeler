import * as vscode from 'vscode';

/**
 * Physical UI surfaces the extension renders into.
 * SPEC-003 requires disjoint responsibilities: nothing is rendered by both.
 */
export type WebviewSurface = 'sidebar' | 'dashboard';

/**
 * Sidebar operating mode. Derived from dashboard visibility, never toggled manually.
 * - 'file'    : active file metrics, navigation, refactoring checkbox
 * - 'filters' : graph filters that drive the dashboard render
 */
export type SidebarMode = 'file' | 'filters';

export interface SurfaceRenderContext {
  surface: WebviewSurface;
  sidebarMode?: SidebarMode;
}

/**
 * The sidebar mode is a pure function of dashboard visibility (SPEC-003 §6.2): there is no
 * manual toggle, so the two states can never disagree with what the dashboard is doing.
 */
export function deriveSidebarMode(isDashboardOpen: boolean): SidebarMode {
  return isDashboardOpen ? 'filters' : 'file';
}

interface SurfaceEntry {
  webview: vscode.Webview;
  isAlive: () => boolean;
}

/**
 * Single owner of the live webview targets.
 *
 * Every operation that touches a webview (postMessage, html assignment) goes through
 * here so a disposed target degrades into a logged no-op instead of throwing. Two
 * layers guard each call: an ownership flag maintained by whoever registered the
 * surface, plus a try/catch for the window where VS Code has disposed the webview but
 * the corresponding onDidDispose event has not been delivered yet.
 */
export class WebviewSurfaceRegistry {
  private readonly entries = new Map<WebviewSurface, SurfaceEntry>();

  constructor(private readonly output: vscode.OutputChannel) {}

  public register(surface: WebviewSurface, webview: vscode.Webview, isAlive: () => boolean): void {
    this.entries.set(surface, { webview, isAlive });
  }

  public unregister(surface: WebviewSurface): void {
    this.entries.delete(surface);
  }

  public has(surface: WebviewSurface): boolean {
    return !!this.get(surface);
  }

  public get size(): number {
    return this.liveSurfaces().length;
  }

  /**
   * Returns the webview only when its owner still considers it alive.
   */
  public get(surface: WebviewSurface): vscode.Webview | undefined {
    const entry = this.entries.get(surface);
    if (!entry) {
      return undefined;
    }

    if (!entry.isAlive()) {
      this.entries.delete(surface);
      return undefined;
    }

    return entry.webview;
  }

  public surfaceOf(webview: vscode.Webview | undefined): WebviewSurface | undefined {
    if (!webview) {
      return undefined;
    }

    for (const [surface, entry] of this.entries) {
      if (entry.webview === webview) {
        return surface;
      }
    }

    return undefined;
  }

  public liveSurfaces(): WebviewSurface[] {
    return Array.from(this.entries.keys()).filter((surface) => !!this.get(surface));
  }

  public post(surface: WebviewSurface, message: any): boolean {
    const webview = this.get(surface);
    if (!webview) {
      return false;
    }

    return this.guard(surface, 'post', () => {
      webview.postMessage(message);
    });
  }

  public postAll(message: any): void {
    for (const surface of this.liveSurfaces()) {
      this.post(surface, message);
    }
  }

  /**
   * Broadcast to every live surface except one. Used for cross-surface state sync so the
   * originating webview never receives an echo of its own change.
   */
  public postToOthers(exclude: WebviewSurface | undefined, message: any): void {
    for (const surface of this.liveSurfaces()) {
      if (surface === exclude) {
        continue;
      }
      this.post(surface, message);
    }
  }

  public setHtml(surface: WebviewSurface, html: string): boolean {
    const webview = this.get(surface);
    if (!webview) {
      return false;
    }

    return this.guard(surface, 'setHtml', () => {
      webview.html = html;
    });
  }

  /**
   * Runs an operation against a surface, dropping the surface if it turns out to be disposed.
   */
  private guard(surface: WebviewSurface, operation: string, action: () => void): boolean {
    try {
      action();
      return true;
    } catch (error: any) {
      this.entries.delete(surface);
      this.output.appendLine(
        `dashboardTargetDisposed surface=${surface} operation=${operation} reason=${error?.message ?? String(error)}`
      );
      return false;
    }
  }
}
