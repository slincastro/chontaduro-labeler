import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

export class WorkspaceFileCollector {
  public async collectPythonFiles(): Promise<vscode.Uri[]> {
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
    if (!workspaceFolder) {
      return [];
    }

    const root = workspaceFolder.uri.fsPath;
    const excludedDirs = new Set(['.venv', 'venv', '__pycache__', '.git', 'node_modules']);
    const files: vscode.Uri[] = [];

    const walk = (dirPath: string): void => {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          if (!excludedDirs.has(entry.name)) {
            walk(fullPath);
          }
          continue;
        }

        if (entry.isFile() && entry.name.endsWith('.py')) {
          files.push(vscode.Uri.file(fullPath));
        }
      }
    };

    walk(root);
    return files.sort((a, b) => a.fsPath.localeCompare(b.fsPath));
  }
}
