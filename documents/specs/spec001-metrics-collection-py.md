# SPEC-001: Workspace Metrics and Relations Graph (Python-first)

## 1. Document Control

- Spec ID: SPEC-001
- Name: Workspace Metrics and Relations Graph (Python-first)
- Status: Draft for implementation
- Target release: V2.0 (Python-first)
- Owner: Chontaduro Labeler maintainers

## 2. Context

Current plugin behavior is focused on per-file metrics in a sidebar, with JSONL persistence for labeled files and optional AI metric (SRP). V2 requires moving to workspace-wide analysis with a single user action, relationship discovery between files, and graph persistence/visualization.

This spec reuses the existing metric foundation and current architecture layers:

- VS Code integration and commands
- provider/orchestration services
- metric registry and language-specific metric extractors
- JSONL persistence pattern
- webview message pattern

## 3. Problem Statement

Users can evaluate one file at a time, but cannot answer workspace-level questions such as:

- Which files are highly coupled?
- Where are complexity hotspots concentrated?
- Which modules are isolated or central?

The plugin needs an end-to-end workspace analysis flow that produces reusable graph artifacts.

## 4. Goals and Non-goals

### 4.1 Goals

1. Add one button/command to analyze the full workspace.
2. Run metrics for all Python files in the workspace for V2.0.
3. Extract file relations for Python.
4. Generate and store a file graph with node metrics and typed edges.
5. Render a graph view in webview with basic filters.

### 4.2 Non-goals (V2.0)

1. Multi-language relation extraction beyond Python.
2. Mandatory graph database dependency.
3. Advanced graph algorithms (pagerank/community detection).
4. Cloud sync and collaborative workflows.

## 5. Scope (Python-first)

### 5.1 In scope

- File set: `**/*.py` excluding `**/.venv/**`, `**/venv/**`, `**/__pycache__/**`, `**/.git/**`, `**/node_modules/**`.
- Metrics: reuse existing Python metrics from current registry.
- Relations:
	- IMPORTS (module-level imports)
	- EXTENDS (class inheritance)
	- IMPLEMENTS-like equivalent in Python represented as EXTENDS for abstract base classes/mixins
- Storage artifacts:
	- `metrics-data/workspace-runs.jsonl`
	- `metrics-data/workspace-graph.json`
	- `metrics-data/workspace-graph-index.json`

### 5.2 Out of scope in this spec

- CALLS graph
- function-level graph
- symbol-level graph

## 6. User Stories

1. As a developer, I click Analyze Workspace and receive a progress summary without freezing VS Code.
2. As a reviewer, I open a graph tab and identify highly connected Python files.
3. As an architect, I filter graph edges by relation type and inspect complexity metrics on selected nodes.
4. As a maintainer, I rerun analysis and compare run metadata over time.

## 7. Functional Requirements

### FR-1 Workspace Analyze Trigger

- Add a primary action in sidebar: Analyze Workspace.
- Add command palette action: `chontaduro.analyzeWorkspace`.
- Show progress notification with cancel support.

Acceptance checks:

- Button and command both start the same run flow.
- Cancel request stops remaining file processing safely.

### FR-2 Python File Discovery

- Discover files from workspace root using include/exclude globs.
- Normalize paths to workspace-relative IDs.

Acceptance checks:

- File count in run metadata equals discovered candidates (minus skipped by incremental mode).

### FR-3 Workspace Metrics Extraction

- For each Python file, execute existing Python metric extractors.
- Capture per-file status: `success | failed | skipped`.
- Continue on individual file errors.

Acceptance checks:

- Failed files are logged but do not abort run.

### FR-4 Python Relation Extraction

- Parse each Python file and collect:
	- module imports (`import x`, `from x import y`)
	- class inheritance targets (`class A(B)`)
- Resolve target paths best effort within workspace.
- Persist unresolved relations with `targetKind: external`.

Acceptance checks:

- Graph edges contain relation type and source file for every extracted relation.

### FR-5 Graph Build and Persistence

- Build one graph snapshot per run.
- Node represents one file.
- Edge represents one relation.
- Include node metric properties and basic graph measures (`inDegree`, `outDegree`, `isIsolated`).

Acceptance checks:

- Graph node count equals analyzed Python files (success + failed optional, see NFR note).
- Graph edge count equals extracted relations after dedup.

### FR-6 Graph Visualization in Webview

- Add Graph tab next to current metrics UI.
- Minimum interactions:
	- zoom/pan
	- filter by relation type
	- filter by metric threshold (e.g., cognitive complexity)
	- click node to open summary and quick-open file action

Acceptance checks:

- Selecting a node shows filename, top metrics, degree, and relation counts.

### FR-7 Incremental Rerun

- Skip unchanged files using hash + mtime snapshot.
- Recompute only changed files and rebuild graph snapshot.

Acceptance checks:

- Run metadata reports skipped files.

## 8. Non-functional Requirements

### NFR-1 Performance

- Target: 1000 Python files analyzed in <= 120 seconds on standard dev machine.
- Keep UI responsive; work must run asynchronously.

### NFR-2 Reliability

- Any single-file parse failure must not fail entire run.
- Output files must remain valid JSON/JSONL even if run is canceled.

### NFR-3 Security

- No external network calls required for workspace graph flow.
- Webview rendering must avoid unsafe inline dynamic script injection.

### NFR-4 Observability

- Emit run summary logs to output channel:
	- filesTotal
	- filesAnalyzed
	- filesSkipped
	- filesFailed
	- durationMs

## 9. Data Contracts

## 9.1 TypeScript domain contracts (target)

```ts
export type AnalysisStatus = 'success' | 'failed' | 'skipped';

export interface WorkspaceRunMeta {
	runId: string;
	workspaceRoot: string;
	startedAt: string;
	endedAt?: string;
	durationMs?: number;
	language: 'python';
	filesTotal: number;
	filesAnalyzed: number;
	filesSkipped: number;
	filesFailed: number;
	graphNodeCount: number;
	graphEdgeCount: number;
}

export interface WorkspaceFileResult {
	runId: string;
	fileId: string;
	filePath: string;
	language: 'python';
	status: AnalysisStatus;
	hash?: string;
	metrics?: Record<string, number>;
	error?: string;
	relationsExtracted?: number;
	analyzedAt: string;
}

export interface GraphNode {
	id: string;
	filePath: string;
	label: string;
	language: 'python';
	metrics: Record<string, number>;
	inDegree: number;
	outDegree: number;
	isIsolated: boolean;
}

export type RelationType = 'IMPORTS' | 'EXTENDS';

export interface GraphEdge {
	id: string;
	source: string;
	target: string;
	relationType: RelationType;
	targetKind: 'workspace' | 'external' | 'unresolved';
	confidence: number;
}

export interface WorkspaceGraphSnapshot {
	runId: string;
	createdAt: string;
	nodes: GraphNode[];
	edges: GraphEdge[];
}
```

## 9.2 Storage file contracts

### `metrics-data/workspace-runs.jsonl`

- One line per file result (`WorkspaceFileResult`).

### `metrics-data/workspace-graph.json`

- Full `WorkspaceGraphSnapshot` for latest run.

### `metrics-data/workspace-graph-index.json`

- Append-only run metadata list + pointer to latest runId.

## 10. UX Contract

### 10.1 Sidebar actions

- Analyze Workspace button visible in main metrics view header.
- Disabled while run is in progress.
- Cancel action shown when run is active.

### 10.2 States

- Idle: button enabled, shows last run summary if available.
- Running: progress bar + counts.
- Completed: summary card with quick actions (open graph, open artifacts).
- Failed: error banner with retry.

### 10.3 Graph tab

- Left panel filters.
- Center graph canvas.
- Right details panel for selected node/edge.

## 11. Architecture and Component Plan

Add components to current architecture:

1. `src/workspace/WorkspaceAnalysisManager.ts`
2. `src/workspace/WorkspaceFileCollector.ts`
3. `src/workspace/relations/PythonRelationExtractor.ts`
4. `src/workspace/relations/RelationExtractorRegistry.ts`
5. `src/workspace/graph/GraphBuilder.ts`
6. `src/workspace/storage/WorkspaceGraphStorage.ts`
7. `src/workspace/cache/WorkspaceIncrementalCache.ts`

Update existing modules:

1. `src/extension.ts`
	- register new command
	- wire provider callbacks/events
2. `src/webview/MessageHandlers.ts`
	- handle analyze, cancel, graph filters
3. `media/template.html`
	- add Analyze Workspace action + Graph tab shell
4. `media/webview.js`
	- send/receive run and graph messages

## 12. Implementation Plan

### Phase A - Vertical Slice (Python imports only)

Deliverables:

1. `Analyze Workspace` command + button.
2. Python file discovery and metrics extraction.
3. IMPORTS relation extraction.
4. `workspace-runs.jsonl` and `workspace-graph.json` output.

Definition of done:

- End-to-end run works on medium Python repo.

### Phase B - Full Python relation MVP

Deliverables:

1. EXTENDS extraction.
2. target resolution improvements.
3. degree computation and graph stats.

Definition of done:

- Node/edge counts stable across repeated runs on unchanged repo.

### Phase C - Graph UI

Deliverables:

1. Graph tab rendering.
2. relation-type and metric-threshold filters.
3. node detail and open-file action.

Definition of done:

- User can identify top-10 most connected files in <= 3 clicks.

### Phase D - Incremental + Hardening

Deliverables:

1. hash/mtime skip mode.
2. cancel safety and atomic writes.
3. benchmark and stress tests.

Definition of done:

- Rerun time reduced by >= 60% when <= 10% files changed.

## 13. Testing Strategy

### 13.1 Unit tests

- Python relation parser fixtures.
- GraphBuilder dedup and degree calculations.
- storage serialization integrity.

### 13.2 Integration tests

- Full run on sample workspace.
- canceled run behavior.
- rerun with unchanged files.

### 13.3 Acceptance tests

- Execute against real Python workspace with >= 200 files.
- validate artifacts and UI states.

## 14. Risks and Mitigation

1. Import resolution ambiguity in Python.
- Mitigation: keep `targetKind` and confidence score.

2. Large graph clutter in UI.
- Mitigation: default edge filter + node limit + search.

3. Performance regressions from repeated metric extraction.
- Mitigation: cache per-file extraction result during run.

4. Schema drift over versions.
- Mitigation: add `schemaVersion` field to graph artifacts.

## 15. Acceptance Criteria (Measurable)

1. A user starts workspace analysis from UI and from command palette.
2. Artifacts are generated in `metrics-data/` for every successful run.
3. Graph snapshot includes 100% of analyzed Python files as nodes.
4. IMPORTS and EXTENDS edges are persisted with type and source/target.
5. Failed files are reported and do not terminate run.
6. Graph tab supports relation filter and node detail panel.
7. Rerun skips unchanged files and reports skip count.

## 16. Rollout Plan

1. Release behind feature flag `lineCounter.workspaceGraph.enabled` (default false).
2. Internal validation on 2-3 repos.
3. Enable by default after performance and stability threshold met.

## 17. Open Decisions

1. Graph renderer library choice for webview (lightweight and CSP-safe).
2. Whether external dependencies should be included as virtual nodes in V2.0.
3. Whether failed files appear as graph nodes with `status=failed`.
