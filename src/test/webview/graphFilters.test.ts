import * as assert from 'assert';

// Plain JS module shared with the webview; required rather than imported because it is not
// part of the TypeScript program.
const graphFilters = require('../../../media/graph-filters') as {
  isTestFilePath(filePath: string): boolean;
};

const { isTestFilePath } = graphFilters;

suite('Graph test-file heuristic Test Suite', () => {
  test('Should detect the file name patterns supported before SPEC-005', () => {
    assert.strictEqual(isTestFilePath('src/test_service.py'), true);
    assert.strictEqual(isTestFilePath('src/service_test.py'), true);
    assert.strictEqual(isTestFilePath('src/service_tests.py'), true);
    assert.strictEqual(isTestFilePath('src/conftest.py'), true);
  });

  test('Should detect the file names that escaped the previous heuristic', () => {
    assert.strictEqual(isTestFilePath('src/tests.py'), true);
    assert.strictEqual(isTestFilePath('src/test.py'), true);
    assert.strictEqual(isTestFilePath('src/service_spec.py'), true);
  });

  test('Should detect the directory names supported before SPEC-005', () => {
    assert.strictEqual(isTestFilePath('test/service.py'), true);
    assert.strictEqual(isTestFilePath('tests/service.py'), true);
    assert.strictEqual(isTestFilePath('src/__tests__/service.py'), true);
    assert.strictEqual(isTestFilePath('spec/service.py'), true);
    assert.strictEqual(isTestFilePath('specs/service.py'), true);
  });

  test('Should detect the directory names that escaped the previous heuristic', () => {
    assert.strictEqual(isTestFilePath('testing/service.py'), true);
    assert.strictEqual(isTestFilePath('src/unit_tests/service.py'), true);
    assert.strictEqual(isTestFilePath('src/integration-tests/service.py'), true);
    assert.strictEqual(isTestFilePath('src/test_helpers/service.py'), true);
    assert.strictEqual(isTestFilePath('src/tests-e2e/service.py'), true);
  });

  test('Should detect a test directory at any depth', () => {
    assert.strictEqual(isTestFilePath('a/b/c/tests/d/service.py'), true);
  });

  test('Should not flag production files', () => {
    assert.strictEqual(isTestFilePath('src/service.py'), false);
    assert.strictEqual(isTestFilePath('src/app/main.py'), false);
    assert.strictEqual(isTestFilePath('service.py'), false);
  });

  test('Should not flag names that merely contain the word test', () => {
    // The separator requirement is what protects these.
    assert.strictEqual(isTestFilePath('src/latest.py'), false);
    assert.strictEqual(isTestFilePath('src/contest.py'), false);
    assert.strictEqual(isTestFilePath('src/testable.py'), false);
    assert.strictEqual(isTestFilePath('src/latest/service.py'), false);
    assert.strictEqual(isTestFilePath('src/contest/service.py'), false);
    assert.strictEqual(isTestFilePath('src/protest_data/service.py'), false);
  });

  test('Should not flag a bare _test.py or _spec.py with no stem', () => {
    assert.strictEqual(isTestFilePath('src/_test.py'), false);
    assert.strictEqual(isTestFilePath('src/_spec.py'), false);
  });

  test('Should not flag non-Python files that follow test naming', () => {
    assert.strictEqual(isTestFilePath('src/service_test.ts'), false);
    assert.strictEqual(isTestFilePath('src/test_service.js'), false);
  });

  test('Should normalize case and Windows separators', () => {
    assert.strictEqual(isTestFilePath('SRC\\Tests\\Service.py'), true);
    assert.strictEqual(isTestFilePath('SRC\\App\\Service.py'), false);
    assert.strictEqual(isTestFilePath('C:\\repo\\unit_tests\\service.py'), true);
  });

  test('Should treat empty and malformed input as not a test file', () => {
    assert.strictEqual(isTestFilePath(''), false);
    assert.strictEqual(isTestFilePath('/'), false);
    assert.strictEqual(isTestFilePath(undefined as unknown as string), false);
    assert.strictEqual(isTestFilePath(null as unknown as string), false);
  });

  test('Should flag a test directory even when the file itself looks like production code', () => {
    assert.strictEqual(isTestFilePath('tests/helpers/factory.py'), true);
  });
});
