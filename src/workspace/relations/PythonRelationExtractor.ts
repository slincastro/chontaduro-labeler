import * as fs from 'fs';
import * as path from 'path';
import { ExtractedRelation } from '../types';
import { PythonAstClassSpec, PythonAstImportSpec, PythonAstParser } from './PythonAstParser';

interface ResolvedTarget {
  targetFileId: string;
  targetKind: 'workspace' | 'external' | 'unresolved';
  confidence: number;
}

export class PythonRelationExtractor {
  private readonly astParser = new PythonAstParser();

  public extract(filePath: string, fileId: string, fileContent: string, workspaceRoot: string): ExtractedRelation[] {
    const parsed = this.astParser.parse(fileContent);
    if (parsed) {
      return this.extractFromAst(filePath, fileId, workspaceRoot, parsed);
    }

    const relations: ExtractedRelation[] = [];
    const statements = this.splitLogicalStatements(fileContent);

    for (const statement of statements) {
      this.extractImportRelations(statement, filePath, fileId, workspaceRoot, relations);
      this.extractExtendsRelations(statement, fileId, relations);
    }

    return relations;
  }

  public collectDeclaredClassNames(fileContent: string): string[] {
    const parsed = this.astParser.parse(fileContent);
    if (parsed) {
      return parsed.classes.map((classSpec) => classSpec.name);
    }

    const classNames = new Set<string>();

    for (const statement of this.splitLogicalStatements(fileContent)) {
      const classMatch = statement.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\(([^)]*)\))?\s*:/);
      if (classMatch) {
        classNames.add(classMatch[1]);
      }
    }

    return Array.from(classNames);
  }

  private extractFromAst(
    filePath: string,
    fileId: string,
    workspaceRoot: string,
    parsed: { imports: PythonAstImportSpec[]; classes: PythonAstClassSpec[] }
  ): ExtractedRelation[] {
    const relations: ExtractedRelation[] = [];
    const aliasTargets = this.buildAliasTargets(parsed.imports, filePath, workspaceRoot);

    for (const importSpec of parsed.imports) {
      const resolution = this.resolveAstImportSpec(importSpec, filePath, workspaceRoot);
      relations.push({
        sourceFileId: fileId,
        targetFileId: resolution.targetFileId,
        relationType: 'IMPORTS',
        targetKind: resolution.targetKind,
        confidence: resolution.confidence
      });
    }

    for (const classSpec of parsed.classes) {
      for (const baseExpression of classSpec.bases) {
        const normalizedBase = this.normalizeBaseExpression(baseExpression);
        if (!normalizedBase) {
          continue;
        }

        const aliasTarget = this.resolveAliasTarget(normalizedBase, aliasTargets);
        if (aliasTarget) {
          relations.push({
            sourceFileId: fileId,
            targetFileId: aliasTarget.targetFileId,
            relationType: 'EXTENDS',
            targetKind: aliasTarget.targetKind,
            confidence: aliasTarget.confidence
          });
          continue;
        }

        const directResolution = this.resolveModuleReference(normalizedBase, filePath, workspaceRoot);
        if (directResolution.targetKind === 'workspace') {
          relations.push({
            sourceFileId: fileId,
            targetFileId: directResolution.targetFileId,
            relationType: 'EXTENDS',
            targetKind: directResolution.targetKind,
            confidence: directResolution.confidence
          });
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

    return relations;
  }

  private buildAliasTargets(
    imports: PythonAstImportSpec[],
    filePath: string,
    workspaceRoot: string
  ): Map<string, ResolvedTarget> {
    const aliasTargets = new Map<string, ResolvedTarget>();

    for (const importSpec of imports) {
      const resolution = this.resolveAstImportSpec(importSpec, filePath, workspaceRoot);
      const keys = this.getAliasKeys(importSpec);

      for (const key of keys) {
        if (!key) {
          continue;
        }

        if (!aliasTargets.has(key) || aliasTargets.get(key)?.targetKind !== 'workspace') {
          aliasTargets.set(key, resolution);
        }
      }
    }

    return aliasTargets;
  }

  private getAliasKeys(importSpec: PythonAstImportSpec): string[] {
    if (importSpec.kind === 'import') {
      const terminalSegment = importSpec.module.split('.').filter(Boolean).pop();
      return [importSpec.alias, terminalSegment].filter((value): value is string => Boolean(value));
    }

    return [importSpec.alias, importSpec.importedName].filter((value): value is string => Boolean(value) && value !== '*');
  }

  private resolveAliasTarget(normalizedBase: string, aliasTargets: Map<string, ResolvedTarget>): ResolvedTarget | null {
    const segments = normalizedBase.split('.').filter(Boolean);
    const aliasCandidate = segments[0];

    if (aliasCandidate && aliasTargets.has(aliasCandidate)) {
      return aliasTargets.get(aliasCandidate) ?? null;
    }

    if (aliasTargets.has(normalizedBase)) {
      return aliasTargets.get(normalizedBase) ?? null;
    }

    return null;
  }

  private resolveAstImportSpec(importSpec: PythonAstImportSpec, filePath: string, workspaceRoot: string): ResolvedTarget {
    if (importSpec.kind === 'import') {
      return this.resolveModuleReference(importSpec.module, filePath, workspaceRoot);
    }

    const relativePrefix = '.'.repeat(importSpec.level || 0);
    const baseModule = importSpec.module ? `${relativePrefix}${importSpec.module}` : relativePrefix;

    const candidateModules: string[] = [];
    if (importSpec.isStar) {
      candidateModules.push(baseModule || importSpec.module);
    } else {
      if (importSpec.importedName) {
        candidateModules.push(baseModule ? `${baseModule}.${importSpec.importedName}` : `${relativePrefix}${importSpec.importedName}`);
        candidateModules.push(importSpec.importedName);
      }
      candidateModules.push(baseModule);
    }

    for (const candidateModule of candidateModules.filter(Boolean)) {
      const resolution = this.resolveModuleReference(candidateModule, filePath, workspaceRoot);
      if (resolution.targetKind === 'workspace') {
        return resolution;
      }
    }

    const fallbackModule = candidateModules.find(Boolean) || importSpec.importedName || importSpec.module || 'unknown';
    if (fallbackModule.startsWith('.')) {
      return {
        targetFileId: `unresolved:${fallbackModule}`,
        targetKind: 'unresolved',
        confidence: 0.4
      };
    }

    return {
      targetFileId: `external:${fallbackModule}`,
      targetKind: 'external',
      confidence: 0.6
    };
  }

  private resolveModuleReference(moduleName: string, sourceFilePath: string, workspaceRoot: string): ResolvedTarget {
    const candidates = this.buildImportCandidates(moduleName, sourceFilePath, workspaceRoot);

    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return {
          targetFileId: this.toFileId(candidate, workspaceRoot),
          targetKind: 'workspace',
          confidence: 1
        };
      }
    }

    if (moduleName.startsWith('.')) {
      return {
        targetFileId: `unresolved:${moduleName}`,
        targetKind: 'unresolved',
        confidence: 0.4
      };
    }

    return {
      targetFileId: `external:${moduleName}`,
      targetKind: 'external',
      confidence: 0.6
    };
  }

  private normalizeBaseExpression(baseExpression: string): string {
    return baseExpression
      .replace(/\s+/g, '')
      .replace(/\((.*)\)$/g, '$1')
      .replace(/[\[(].*$/, (value) => {
        const bracketIndex = value.indexOf('[');
        const parenIndex = value.indexOf('(');
        const cutIndex = [bracketIndex, parenIndex]
          .filter((index) => index >= 0)
          .sort((a, b) => a - b)[0];
        return cutIndex >= 0 ? value.slice(0, cutIndex) : value;
      })
      .trim();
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

    const moduleSegments = moduleName.split('.').filter(Boolean);
    const sourceRoots = this.buildAbsoluteImportRoots(sourceFilePath, workspaceRoot);

    for (const root of sourceRoots) {
      const modulePath = path.join(root, ...moduleSegments);
      candidates.push(`${modulePath}.py`);
      candidates.push(path.join(modulePath, '__init__.py'));
    }

    return Array.from(new Set(candidates));
  }

  private buildAbsoluteImportRoots(sourceFilePath: string, workspaceRoot: string): string[] {
    const roots = new Set<string>();
    roots.add(workspaceRoot);

    // Common Python source roots.
    roots.add(path.join(workspaceRoot, 'src'));
    roots.add(path.join(workspaceRoot, 'python'));

    // Also try every ancestor from source file directory up to workspace root,
    // so imports like "from app..." resolve when code lives under src/app/...
    // or other nested package roots.
    let current = path.dirname(sourceFilePath);
    const normalizedWorkspace = path.resolve(workspaceRoot);
    while (current.startsWith(normalizedWorkspace)) {
      roots.add(current);
      const parent = path.dirname(current);
      if (parent === current) {
        break;
      }
      current = parent;
    }

    return Array.from(roots);
  }

  private toFileId(filePath: string, workspaceRoot: string): string {
    return path.relative(workspaceRoot, filePath).split(path.sep).join('/');
  }
}
