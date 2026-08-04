import * as fs from 'fs';
import * as path from 'path';
import { ExtractedRelation } from '../types';

export class PythonRelationExtractor {
  public extract(filePath: string, fileId: string, fileContent: string, workspaceRoot: string): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const statements = this.splitLogicalStatements(fileContent);

    for (const statement of statements) {
      this.extractImportRelations(statement, filePath, fileId, workspaceRoot, relations);
      this.extractExtendsRelations(statement, fileId, relations);
    }

    return relations;
  }

  public collectDeclaredClassNames(fileContent: string): string[] {
    const classNames = new Set<string>();

    for (const statement of this.splitLogicalStatements(fileContent)) {
      const classMatch = statement.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\(([^)]*)\))?\s*:/);
      if (classMatch) {
        classNames.add(classMatch[1]);
      }
    }

    return Array.from(classNames);
  }

  private splitLogicalStatements(fileContent: string): string[] {
    const statements: string[] = [];
    const lines = fileContent.split('\n');
    let currentStatement = '';
    let parenDepth = 0;
    let inStatement = false;

    const flushStatement = () => {
      const trimmed = currentStatement.trim();
      if (trimmed) {
        statements.push(trimmed);
      }
      currentStatement = '';
      parenDepth = 0;
      inStatement = false;
    };

    for (const rawLine of lines) {
      const line = this.stripInlineComment(rawLine).trim();
      if (!line) {
        if (inStatement) {
          continue;
        }
        continue;
      }

      if (!inStatement) {
        if (!this.startsInterestingStatement(line)) {
          continue;
        }

        currentStatement = line.replace(/\\\s*$/, '');
        parenDepth = this.getParenDepthDelta(line);
        inStatement = true;

        if (this.shouldFlushStatement(line, parenDepth)) {
          flushStatement();
        }

        continue;
      }

      currentStatement = `${currentStatement} ${line.replace(/\\\s*$/, '')}`;
      parenDepth += this.getParenDepthDelta(line);

      if (this.shouldFlushStatement(line, parenDepth)) {
        flushStatement();
      }
    }

    if (inStatement) {
      flushStatement();
    }

    return statements;
  }

  private startsInterestingStatement(line: string): boolean {
    return line.startsWith('import ') || line.startsWith('from ') || line.startsWith('class ');
  }

  private shouldFlushStatement(line: string, parenDepth: number): boolean {
    return !/\\\s*$/.test(line) && parenDepth <= 0;
  }

  private getParenDepthDelta(line: string): number {
    let delta = 0;
    for (const char of line) {
      if (char === '(') {
        delta += 1;
      } else if (char === ')') {
        delta -= 1;
      }
    }
    return delta;
  }

  private stripInlineComment(line: string): string {
    let inSingle = false;
    let inDouble = false;
    let escaped = false;

    for (let index = 0; index < line.length; index++) {
      const char = line[index];

      if (escaped) {
        escaped = false;
        continue;
      }

      if (char === '\\') {
        escaped = true;
        continue;
      }

      if (char === '"' && !inSingle) {
        inDouble = !inDouble;
        continue;
      }

      if (char === '\'' && !inDouble) {
        inSingle = !inSingle;
        continue;
      }

      if (char === '#' && !inSingle && !inDouble) {
        return line.slice(0, index);
      }
    }

    return line;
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
