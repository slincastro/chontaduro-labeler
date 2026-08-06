import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as handlebars from 'handlebars';
import { SurfaceRenderContext } from './WebviewSurfaceRegistry';

export class Webview {

  private nonce(): string { return [...Array(16)].map(()=>Math.random().toString(36)[2]).join(''); }

  public getHtml(
    title: string,
    content: string,
    extensionUri: vscode.Uri,
    webview: vscode.Webview,
    context: SurfaceRenderContext
  ): string {
    const templatePath = path.join(extensionUri.fsPath,'media', 'template.html');
    const raw = fs.readFileSync(templatePath, 'utf8');

    const template = handlebars.compile(raw);

    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','styles.css')).toString();
    const jsUri  = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','webview.js')).toString();
    const graphFiltersUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','graph-filters.js')).toString();
    const graphLayoutUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','graph-layout.js')).toString();
    const graphEncodingUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','graph-encoding.js')).toString();
    const graphGroupingUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri,'media','graph-grouping.js')).toString();

    const isSidebar = context.surface === 'sidebar';
    const sidebarMode = isSidebar ? (context.sidebarMode ?? 'file') : undefined;

    return template({
      title,
      content,
      surface: context.surface,
      isSidebar,
      isDashboard: context.surface === 'dashboard',
      sidebarMode,
      isFileMode: sidebarMode === 'file',
      isFiltersMode: sidebarMode === 'filters',
      cssUri,
      jsUri,
      graphFiltersUri,
      graphLayoutUri,
      graphEncodingUri,
      graphGroupingUri,
      nonce: this.nonce()
    });
  }
}
