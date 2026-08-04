import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Metric, MetricResult } from '../metrics/Metric';
import { LanguageDetector } from '../language/LanguageDetector';

export class MetricsJSONLManager {
    private jsonlFilePath: string | null = null;
    private output: vscode.OutputChannel;
    
    constructor(
        private readonly metrics: Metric[],
        outputChannel: vscode.OutputChannel
    ) {
        this.output = outputChannel;
        this.initializeJSONLFile();
    }
    
    /**
     * Gets the number of files processed (number of records in the JSONL file)
     * @returns The number of files processed
     */
    public getProcessedFilesCount(): number {
        if (!this.jsonlFilePath || !fs.existsSync(this.jsonlFilePath)) {
            return 0;
        }
        
        try {
            const content = fs.readFileSync(this.jsonlFilePath, 'utf8');
            const lines = content.split('\n').filter(line => line.trim().length > 0);
            
            return lines.length;
        } catch (error) {
            this.output.appendLine(`Error counting processed files: ${error}`);
            return 0;
        }
    }
    
    /**
     * Initializes the JSONL file if it doesn't exist
     */
    private initializeJSONLFile(): void {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (workspaceFolder) {
            const metricsDir = path.join(workspaceFolder.uri.fsPath, 'metrics-data');
            this.jsonlFilePath = path.join(metricsDir, 'metrics.jsonl');
            
            // Create metrics directory if it doesn't exist
            if (!fs.existsSync(metricsDir)) {
                fs.mkdirSync(metricsDir, { recursive: true });
                this.output.appendLine(`Created metrics directory: ${metricsDir}`);
            }
            
            // Check if JSONL file exists, if not, create an empty file
            if (!fs.existsSync(this.jsonlFilePath)) {
                fs.writeFileSync(this.jsonlFilePath, '');
                this.output.appendLine(`Created metrics JSONL file: ${this.jsonlFilePath}`);
            }
        }
    }
    
    /**
     * Saves the document's metrics to the JSONL file
     * @param document The document to extract metrics from
     * @param needsRefactoring Whether the file needs refactoring
     */
    public saveMetricsToJSONL(document: vscode.TextDocument, needsRefactoring: boolean = false): void {
        if (!this.jsonlFilePath) return;

        try {
            const uuid = uuidv4();
            const timestamp = new Date().toISOString();
            const fileName = document.uri.fsPath.split('/').pop() || 'Unknown';
            const filePath = document.uri.fsPath;
            
            // Detect language
            const languageInfo = LanguageDetector.detectLanguage(document);
            const languageName = languageInfo.name;
            this.output.appendLine(`Detected language for JSONL: ${languageName}`);
            
            // Extract all metrics
            const metricValues: Record<string, number> = {};
            for (const metric of this.metrics) {
                const result = metric.extract(document);
                metricValues[metric.name] = result.value;
            }
            
            // Create JSON record
            const record = {
                uuid,
                timestamp,
                labelingDateTime: new Date().toLocaleString('en-US', { timeZone: 'America/Guayaquil' }),
                filename: fileName,
                filePath,
                language: languageName,
                needsRefactoring: needsRefactoring,
                metrics: metricValues
            };
            
            // Append to JSONL file
            fs.appendFileSync(this.jsonlFilePath, JSON.stringify(record) + '\n');
            this.output.appendLine(`Metrics saved to JSONL for file: ${fileName}`);
        } catch (error) {
            this.output.appendLine(`Error saving metrics to JSONL: ${error}`);
        }
    }
}
