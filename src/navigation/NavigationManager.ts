import * as vscode from 'vscode';
import { HighlightManager } from '../highlight/HighlightManager';

/**
 * Sequential browser over the project files. Navigation has no side effects on disk:
 * moving between files only changes which document is shown in the editor.
 */
export class NavigationManager {
    private files: vscode.Uri[] = [];
    private currentIndex: number = 0;
    private highlightManager: HighlightManager;
    private output: vscode.OutputChannel;

    constructor(
        private readonly extensionUri: vscode.Uri,
        output: vscode.OutputChannel
    ) {
        this.highlightManager = new HighlightManager(this.extensionUri);
        this.output = output;
    }

    public get currentFileIndex(): number {
        return this.currentIndex;
    }

    public get currentFile(): vscode.Uri | undefined {
        if (this.files.length === 0) return undefined;
        return this.files[this.currentIndex];
    }

    public get hasFiles(): boolean {
        return this.files.length > 0;
    }

    public async loadProjectFiles(): Promise<void> {
        const csFiles = await vscode.workspace.findFiles('**/*.cs', '**/node_modules/**');
        const pyFiles = await vscode.workspace.findFiles('**/*.py', '**/node_modules/**');

        this.files = [...csFiles, ...pyFiles].sort((a, b) => a.fsPath.localeCompare(b.fsPath));

        const activeUri = vscode.window.activeTextEditor?.document.uri;
        this.currentIndex = this.files.findIndex(uri => uri.toString() === activeUri?.toString());
        if (this.currentIndex === -1 && this.files.length > 0) {
            this.currentIndex = 0;
        }
    }

    public async navigateFile(direction: 'next' | 'prev'): Promise<void> {
        if (this.files.length === 0) return;

        this.highlightManager.clearMethodHighlights();
        this.highlightManager.clearAllHighlights();

        if (direction === 'next') {
            this.currentIndex = (this.currentIndex + 1) % this.files.length;
        } else if (direction === 'prev') {
            this.currentIndex = (this.currentIndex - 1 + this.files.length) % this.files.length;
        }

        const uri = this.files[this.currentIndex];

        try {
            const doc = await vscode.workspace.openTextDocument(uri);
            await vscode.window.showTextDocument(doc, { preview: false });
        } catch (error) {
            this.output.appendLine(`Error opening file during navigation: ${error}`);
        }
    }
}
