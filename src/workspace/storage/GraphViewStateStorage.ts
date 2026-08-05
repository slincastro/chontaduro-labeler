import * as vscode from 'vscode';

export interface GraphViewState {
  activeTab?: 'metrics' | 'graph';
  relationTypes?: Array<'IMPORTS' | 'EXTENDS'>;
  minMetricName?: string;
  minMetricValue?: number;
  searchText?: string;
  excludeTestFiles?: boolean;
  selectedNodeId?: string;
  zoom?: number;
  panX?: number;
  panY?: number;
}

export class GraphViewStateStorage {
  private static readonly key = 'chontaduro.graphViewState';

  constructor(private readonly workspaceState: vscode.Memento) {}

  public load(): GraphViewState {
    return (this.workspaceState.get<GraphViewState>(GraphViewStateStorage.key) ?? {
      activeTab: 'metrics',
      relationTypes: ['IMPORTS', 'EXTENDS'],
      minMetricName: '',
      minMetricValue: 0,
      searchText: '',
      excludeTestFiles: false
    });
  }

  public async save(state: GraphViewState): Promise<void> {
    await this.workspaceState.update(GraphViewStateStorage.key, state);
  }
}
