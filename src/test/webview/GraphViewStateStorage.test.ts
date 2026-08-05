import * as assert from 'assert';
import * as vscode from 'vscode';
import { GraphViewState, GraphViewStateStorage } from '../../workspace/storage/GraphViewStateStorage';

function createMemento(initial: Record<string, any> = {}): vscode.Memento {
  const store = new Map<string, any>(Object.entries(initial));
  return {
    keys: () => Array.from(store.keys()),
    get: <T>(key: string, defaultValue?: T) => (store.has(key) ? store.get(key) : defaultValue),
    update: async (key: string, value: any) => {
      if (value === undefined) {
        store.delete(key);
      } else {
        store.set(key, value);
      }
    }
  } as unknown as vscode.Memento;
}

suite('GraphViewStateStorage Test Suite', () => {
  test('Should default to both relation types and no filters', () => {
    const storage = new GraphViewStateStorage(createMemento());
    const state = storage.load();

    assert.deepStrictEqual(state.relationTypes, ['IMPORTS', 'EXTENDS']);
    assert.strictEqual(state.minMetricName, '');
    assert.strictEqual(state.minMetricValue, 0);
    assert.strictEqual(state.searchText, '');
    assert.strictEqual(state.excludeTestFiles, false);
  });

  test('Should not seed a tab in the default state', () => {
    // SPEC-003 FR-4: the dashboard has no tab bar, so no active tab is persisted.
    const storage = new GraphViewStateStorage(createMemento());

    assert.strictEqual('activeTab' in storage.load(), false);
  });

  test('Should round-trip filters, selection and viewport', async () => {
    const storage = new GraphViewStateStorage(createMemento());
    const saved: GraphViewState = {
      relationTypes: ['EXTENDS'],
      minMetricName: 'cognitiveComplexity',
      minMetricValue: 12,
      searchText: 'service',
      excludeTestFiles: true,
      selectedNodeId: 'src/app/service.py',
      zoom: 1.75,
      panX: -40,
      panY: 22
    };

    await storage.save(saved);

    assert.deepStrictEqual(storage.load(), saved);
  });

  test('Should overwrite a previously persisted state rather than merging it', async () => {
    const storage = new GraphViewStateStorage(createMemento());

    await storage.save({ relationTypes: ['IMPORTS'], selectedNodeId: 'a.py', zoom: 2 });
    await storage.save({ relationTypes: ['EXTENDS'] });

    const state = storage.load();
    assert.deepStrictEqual(state.relationTypes, ['EXTENDS']);
    assert.strictEqual(state.selectedNodeId, undefined);
    assert.strictEqual(state.zoom, undefined);
  });
});
