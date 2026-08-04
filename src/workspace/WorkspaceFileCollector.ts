import * as vscode from 'vscode';

export class WorkspaceFileCollector {
  public async collectPythonFiles(): Promise<vscode.Uri[]> {
    const includePattern = '**/*.py';
    const excludePattern = '**/{.venv,venv,__pycache__,.git,node_modules}/**';
    const files = await vscode.workspace.findFiles(includePattern, excludePattern);

    return files.sort((a, b) => a.fsPath.localeCompare(b.fsPath));
  }
}
