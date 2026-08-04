# Chontaduro V2 Plan

## 1. Vision

Build on the current metrics foundation and evolve the plugin from per-file analysis into workspace-wide analysis.

V2 goal:

- Add one button to run analysis for the entire workspace.
- Compute metrics for all supported files.
- Detect relationships between files.
- Build and persist a graph representation.
- Enable graph exploration in the plugin UI.

## 2. Product Scope

### In scope

- Workspace scan command and button.
- Batch metrics extraction for all supported files.
- Relationship extraction between files.
- Graph persistence in a local storage format.
- Basic graph visualization and filtering in webview.
- Incremental rerun support.

### Out of scope for first V2 release

- Cloud sync.
- Multi-user collaboration.
- Heavy graph analytics (community detection, path ranking).
- Mandatory external graph database.

## 3. Functional Requirements

### 3.1 Workspace analysis trigger

- Add a button in the sidebar: Analyze Workspace.
- Add command palette entry: Chontaduro Analyze Workspace.
- Show progress notification with cancel support.

### 3.2 Workspace metrics run

- Discover all files matching supported language extensions.
- Reuse existing metric engine per file.
- Persist per-file metric results with runId and timestamp.
- Mark files with analysis status: success, failed, skipped.

### 3.3 Relationship extraction

For each file, extract relations like:

- imports
- exports
- references
- inheritance or implementation
- package or module dependency

Minimum viable relation set for V2.0:

- IMPORTS
- EXTENDS
- IMPLEMENTS

Optional for V2.1:

- CALLS
- USES_TYPE

### 3.4 Graph generation

- Build a graph from files and extracted relations.
- Include metric properties on nodes.
- Include relation type and confidence on edges.
- Compute basic derived indicators:
	- inDegree
	- outDegree
	- isolated node flag

### 3.5 Graph visualization

- Add new graph tab in the webview.
- Show nodes and edges.
- Allow filter by:
	- language
	- relation type
	- high complexity threshold
- Click node to show file metrics summary.

## 4. Storage Strategy

## 4.1 Recommended approach for V2.0

Use local files first, then make storage pluggable.

- metrics-data/workspace-runs.jsonl
	- One line per analyzed file in a run.
- metrics-data/workspace-graph.json
	- Full graph snapshot for latest run.
- metrics-data/workspace-graph-index.json
	- Run metadata and quick lookup.

Why this approach:

- Zero extra infrastructure.
- Easy to debug and export.
- Fast implementation with current architecture.

## 4.2 Optional V2.1 storage adapters

- SQLite adapter for larger workspaces.
- Neo4j adapter for advanced graph queries.

Design principle:

- Storage must be behind an interface so adapter can change without touching analysis logic.

## 5. Target Architecture Additions

Add these components:

- WorkspaceAnalysisManager
	- Orchestrates full run and progress.
- WorkspaceFileCollector
	- Discovers supported files.
- RelationExtractorRegistry
	- Registers relation extractors by language.
- LanguageRelationExtractor implementations
	- TypeScriptRelationExtractor
	- PythonRelationExtractor
	- CSharpRelationExtractor
- GraphBuilder
	- Builds nodes and edges and computes graph stats.
- GraphStorage
	- Persists graph and run artifacts.
- GraphQueryService
	- Serves filtered graph slices to UI.

## 6. Data Model

### Node

- id: file path normalized
- label: file name
- language: detected language
- metrics: metric map
- runId
- inDegree
- outDegree

### Edge

- id: source + relation + target
- source
- target
- relationType
- confidence
- runId

### Run metadata

- runId
- startedAt
- endedAt
- workspaceRoot
- filesTotal
- filesAnalyzed
- filesFailed
- graphNodeCount
- graphEdgeCount

## 7. Execution Flow

1. User clicks Analyze Workspace.
2. WorkspaceAnalysisManager creates runId and progress task.
3. WorkspaceFileCollector returns candidate files.
4. For each file:
	 - extract metrics
	 - extract relations
	 - append run record
5. GraphBuilder merges all data into a graph snapshot.
6. GraphStorage writes graph artifacts.
7. Webview receives completion event and renders graph tab.

## 8. Performance and Reliability

### Performance requirements

- Analyze 1000 files in under 2 minutes on a standard dev machine for V2.0 target.
- Keep UI responsive during run.

### Technical controls

- Process files in batches.
- Limit concurrency with worker queue.
- Cache unchanged files by hash and mtime.
- Support cancel token.
- Log failures per file and continue run.

## 9. UX Plan

### New UI elements

- Analyze Workspace primary button.
- Progress indicator and summary card.
- Graph tab with filters and legend.
- Last run metadata block.

### User outcomes

- Understand file complexity hotspots at workspace level.
- Understand dependency coupling and relation clusters.
- Export graph artifacts for external analysis.

## 10. Implementation Roadmap

### Phase 1: Workspace run foundation

- Add button and command.
- Implement WorkspaceAnalysisManager.
- Persist workspace-runs.jsonl.

### Phase 2: Relationship extraction MVP

- Add relation extractor interfaces.
- Implement IMPORTS, EXTENDS, IMPLEMENTS for TS and Python first.
- Build graph snapshot and persist workspace-graph.json.

### Phase 3: Graph UI

- Add graph tab and node details.
- Add relation and language filters.
- Add run summary panel.

### Phase 4: Incremental and quality

- Add unchanged-file skipping.
- Add stress tests for large workspaces.
- Improve error handling and telemetry logs.

## 11. Acceptance Criteria

1. User can run full workspace analysis from a button.
2. Plugin stores one full run artifact and one graph artifact locally.
3. Graph contains all analyzed files as nodes.
4. Graph contains extracted relations with correct source and target.
5. User can open graph view and filter by language and relation type.
6. Failed files do not break the full run.
7. Rerun updates graph and run metadata.

## 12. Risks and Mitigations

- Risk: relation extraction accuracy varies by language.
	- Mitigation: start with deterministic patterns and confidence scoring.

- Risk: large workspaces become slow.
	- Mitigation: incremental mode and concurrency limits.

- Risk: graph UI becomes cluttered.
	- Mitigation: default filters and node limit with focus mode.

## 13. Suggested Next Step

Create a V2 technical spike branch with two deliverables:

1. Analyze Workspace command plus workspace-runs.jsonl.
2. GraphBuilder plus workspace-graph.json using IMPORTS relations only.

This gives a vertical slice that validates performance, storage, and user value quickly.

