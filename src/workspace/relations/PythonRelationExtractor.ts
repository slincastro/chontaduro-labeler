import * as fs from 'fs';
import * as path from 'path';
import { ExtractedRelation } from '../types';

export class PythonRelationExtractor {
  public extract(filePath: string, fileId: string, fileContent: string, workspaceRoot: string): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const lines = fileContent.split('\n');

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (!line || line.startsWith('#')) {
        continue;
      }

      this.extractImportRelations(line, filePath, fileId, workspaceRoot, relations);
      this.extractExtendsRelations(line, fileId, relations);
    }

    return relations;
  }

  private extractImportRelations(
    line: string,
    filePath: string,
    fileId: string,
    workspaceRoot: string,
    relations: ExtractedRelation[]
  ): void {
    const importMatch = line.match(/^import\s+(.+)$/);
    if (importMatch) {
      const modules = importMatch[1]
        .split(',')
        .map((part) => part.trim().split(/\s+as\s+/i)[0].trim())
        .filter(Boolean);

      for (const moduleName of modules) {
        relations.push(this.buildImportRelation(moduleName, filePath, fileId, workspaceRoot));
      }
      return;
    }

    const fromImportMatch = line.match(/^from\s+([A-Za-z0-9_\.]+|\.+[A-Za-z0-9_\.]*)\s+import\s+/);
    if (fromImportMatch) {
      const moduleName = fromImportMatch[1].trim();
      relations.push(this.buildImportRelation(moduleName, filePath, fileId, workspaceRoot));
    }
  }

  private extractExtendsRelations(line: string, fileId: string, relations: ExtractedRelation[]): void {
    const classMatch = line.match(/^class\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)\s*:/);
    if (!classMatch) {
      return;
    }

    const bases = classMatch[1]
      .split(',')
      .map((base) => base.trim())
      .filter(Boolean);

    for (const base of bases) {
      const normalizedBase = base.replace(/\[.*\]/g, '').replace(/\(.*\)/g, '').trim();
      if (!normalizedBase) {
        continue;
      }

      relations.push({
        sourceFileId: fileId,
        targetFileId: `symbol:${normalizedBase}`,
        relationType: 'EXTENDS',
        targetKind: 'unresolved',
        confidence: 0.5
      });
    }
  }

  private buildImportRelation(moduleName: string, filePath: string, fileId: string, workspaceRoot: string): ExtractedRelation {
    const resolution = this.resolveImportModuleToFileId(moduleName, filePath, workspaceRoot);

    return {
      sourceFileId: fileId,
      targetFileId: resolution.targetFileId,
      relationType: 'IMPORTS',
      targetKind: resolution.targetKind,
      confidence: resolution.targetKind === 'workspace' ? 1 : 0.6
    };
  }

  private resolveImportModuleToFileId(
    moduleName: string,
    sourceFilePath: string,
    workspaceRoot: string
  ): { targetFileId: string; targetKind: 'workspace' | 'external' | 'unresolved' } {
    const candidates = this.buildImportCandidates(moduleName, sourceFilePath, workspaceRoot);

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return {
          targetFileId: this.toFileId(candidate, workspaceRoot),
          targetKind: 'workspace'
        };
      }
    }

    if (moduleName.startsWith('.')) {
      return {
        targetFileId: `unresolved:${moduleName}`,
        targetKind: 'unresolved'
      };
    }

    return {
      targetFileId: `external:${moduleName}`,
      targetKind: 'external'
    };
  }

  private buildImportCandidates(moduleName: string, sourceFilePath: string, workspaceRoot: string): string[] {
    const candidates: string[] = [];

    if (moduleName.startsWith('.')) {
      const dotPrefix = moduleName.match(/^\.+/)?.[0] ?? '.';
      const levelsUp = Math.max(0, dotPrefix.length - 1);
      const remainder = moduleName.slice(dotPrefix.length);
      let baseDir = path.dirname(sourceFilePath);

      for (let i = 0; i < levelsUp; i++) {
        baseDir = path.dirname(baseDir);
      }

      const relSegments = remainder ? remainder.split('.') : [];
      const resolvedBase = path.join(baseDir, ...relSegments);

      candidates.push(`${resolvedBase}.py`);
      candidates.push(path.join(resolvedBase, '__init__.py'));
      if (relSegments.length === 0) {
        candidates.push(path.join(baseDir, '__init__.py'));
      }

      return candidates;
    }

    const modulePath = path.join(workspaceRoot, ...moduleName.split('.'));
    candidates.push(`${modulePath}.py`);
    candidates.push(path.join(modulePath, '__init__.py'));

    return candidates;
  }

  private toFileId(filePath: string, workspaceRoot: string): string {
    return path.relative(workspaceRoot, filePath).split(path.sep).join('/');
  }
}
