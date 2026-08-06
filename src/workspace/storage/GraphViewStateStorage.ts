import * as vscode from 'vscode';

/**
 * Cross-surface graph view state. `activeTab` was dropped in SPEC-003: the dashboard no longer
 * has a tab bar, so there is no tab to remember.
 */
export interface GraphViewState {
  relationTypes?: Array<'IMPORTS' | 'EXTENDS'>;
  minMetricName?: string;
  minMetricValue?: number;
  searchText?: string;
  excludeTestFiles?: boolean;
  selectedNodeId?: string;
  /** Rings of relations kept around the selected node. 0 means "no focus" (SPEC-005 FR-3). */
  focusDepth?: number;
  /** Graph drawing mode. `semantic` is the experimental View 2.0 (SPEC-006 FR-7). */
  layoutMode?: 'circular' | 'semantic';
  /** Path segments kept when collapsing files into folders. 0 = one node per file (SPEC-008). */
  groupingLevel?: number;
  zoom?: number;
  panX?: number;
  panY?: number;
}

export class GraphViewStateStorage {
  private static readonly key = 'chontaduro.graphViewState';

  constructor(private readonly workspaceState: vscode.Memento) {}

  public load(): GraphViewState {
    return (this.workspaceState.get<GraphViewState>(GraphViewStateStorage.key) ?? {
      relationTypes: ['IMPORTS', 'EXTENDS'],
      minMetricName: '',
      minMetricValue: 0,
      searchText: '',
      excludeTestFiles: false,
      focusDepth: 1,
      layoutMode: 'circular',
      groupingLevel: 0
    });
  }

  public async save(state: GraphViewState): Promise<void> {
    await this.workspaceState.update(GraphViewStateStorage.key, state);
  }
}
