import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GraphBuilder } from '../../../workspace/graph/GraphBuilder';
import { PythonRelationExtractor } from '../../../workspace/relations/PythonRelationExtractor';
import { WorkspaceFileResult } from '../../../workspace/types';

suite('PythonRelationExtractor Test Suite', () => {
  test('Should collect class names from multiline class headers', () => {
    const extractor = new PythonRelationExtractor();
    const content = `
      @decorator
      class BaseService:
        pass

      class DerivedService(
        BaseService,
        AnotherMixin,
      ):
        pass
    `;

    assert.deepStrictEqual(extractor.collectDeclaredClassNames(content), ['BaseService', 'DerivedService']);
  });

  test('Should resolve inheritance edges from multiline imports and class bases', () => {
    const extractor = new PythonRelationExtractor();
    const builder = new GraphBuilder();
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'chontaduro-relations-'));

    try {
      const packageDir = path.join(workspaceRoot, 'package');
      fs.mkdirSync(packageDir, { recursive: true });

      const baseFilePath = path.join(packageDir, 'base_service.py');
      const derivedFilePath = path.join(packageDir, 'derived_service.py');
      fs.writeFileSync(baseFilePath, 'class BaseService:\n  pass\n', 'utf8');
      fs.writeFileSync(
        derivedFilePath,
        `from package.base_service import (\n  BaseService,\n)\n\nclass DerivedService(\n  BaseService,\n):\n  pass\n`,
        'utf8'
      );

      const baseFileId = 'package/base_service.py';
      const derivedFileId = 'package/derived_service.py';
      const relations = extractor.extract(derivedFilePath, derivedFileId, fs.readFileSync(derivedFilePath, 'utf8'), workspaceRoot);
      const classIndex = new Map<string, string[]>([
        ['BaseService', [baseFileId]],
        ['DerivedService', [derivedFileId]]
      ]);

      const fileResults: WorkspaceFileResult[] = [
        {
          runId: 'run-1',
          fileId: baseFileId,
          filePath: baseFilePath,
          language: 'python',
          status: 'success',
          metrics: {},
          relations: [],
          analyzedAt: '2026-08-04T00:00:00.000Z'
        },
        {
          runId: 'run-1',
          fileId: derivedFileId,
          filePath: derivedFilePath,
          language: 'python',
          status: 'success',
          metrics: {},
          relations,
          analyzedAt: '2026-08-04T00:00:00.000Z'
        }
      ];

      const graph = builder.build('run-1', fileResults, classIndex);
      const extendsEdge = graph.edges.find((edge) => edge.source === derivedFileId && edge.relationType === 'EXTENDS');
      const importEdge = graph.edges.find((edge) => edge.source === derivedFileId && edge.relationType === 'IMPORTS');
      const baseNode = graph.nodes.find((node) => node.id === baseFileId);

      assert.ok(importEdge, 'Expected the multiline import to be recognized as an edge.');
      assert.ok(extendsEdge, 'Expected the base class to be resolved as a workspace edge.');
      assert.strictEqual(extendsEdge?.target, baseFileId);
      assert.strictEqual(baseNode?.inDegree, 2);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});