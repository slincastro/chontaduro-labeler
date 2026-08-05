# Chontaduro Labeler - Feature Review and Summary

## 1. Product Surface

The plugin exposes two surfaces with disjoint responsibilities:

- Sidebar (`Metricas Por Archivo`): the entry point. Launches workspace analysis, opens settings, opens the dashboard, and shows either the active file metrics or the graph filters.
- Chontaduro Dashboard (editor panel): the analysis surface. Graph view, metric plots and node/edge details.

The sidebar has two modes, derived from dashboard visibility:

- `file`: active file metrics (dashboard closed)
- `filters`: graph filters that drive the dashboard render (dashboard open)

Main user entry points:

- Activity bar icon: opens the Chontaduro panel.
- Sidebar actions:
	- Analyze Workspace / Cancel
	- Open Dashboard
- View title actions:
	- Previous file
	- Next file
	- Open settings
	- Analyze Workspace
	- Open Dashboard
- Status bar icon/state:
	- Idle state icon
	- Loading spinner while AI analysis is running

## 2. Core Functional Features

### 2.1 Live per-file metrics view

- Automatically recalculates metrics when:
	- Active editor changes
	- Document content changes
- Shows current file name and detected language badge (name, icon, color).
- Organizes metrics in collapsible cards:
	- Non-zero metrics (sorted descending)
	- AI-managed metrics section
	- Zero-value metrics section

### 2.2 File navigation

- Supports sequential navigation through project files using next/previous.
- Navigation has no side effects on disk: it only changes the active document and refreshes the sidebar.

### 2.3 Persistence

- Per-file metrics are ephemeral: computed on each render, never written to disk.
- The only persisted artifacts come from workspace analysis, under `metrics-data/`:
	- `workspace-runs.jsonl`
	- `workspace-graph.json`
	- `workspace-graph-index.json`
	- `workspace-run-detail-<runId>.json`
- Graph view preferences (filters, selection, zoom/pan) live in VS Code `workspaceState`, not in the user workspace.

Removed feature: the plugin originally supported manual labeling (a "Debe refactorizarse" checkbox persisted to `metrics-data/metrics.jsonl`). That flow and its storage were removed; the package name keeps the word "labeler" for publishing compatibility.

### 2.4 Interactive code highlighting from metric actions

From metric cards, the plugin can highlight relevant code in the active editor:

- Duplicated code blocks
- Loops
- Methods
- Max complexity/depth hotspot line
- If statements
- Constructors
- Lambda expressions

Highlight behavior includes colored decorations and automatic reveal/scroll to relevant ranges.

### 2.5 OpenAI-assisted SRP analysis

- AI metric: Single Responsibility Principle (SRP) compliance.
- Runs asynchronously and caches results in memory per document URI.
- While running:
	- Status bar shows loading spinner
	- AI metric area can display loading state
- On completion:
	- Updates the panel metrics
	- Shows result feedback to the user

## 3. Supported Languages

### 3.1 Language-aware metric catalogs registered

- csharp
- javascript
- typescript
- python
- java

### 3.2 Current navigation scan scope

The project file navigation currently scans only:

- .cs files
- .py files

So, although JS/TS/Java metrics exist, the guided next/previous labeling flow is currently centered on C# and Python files.

## 4. Metric Catalog by Scope

### 4.1 Common metrics

- lineCount
- codeDuplication
- codeDuplicationV2
- usingCount
- ifCount
- loopCount

### 4.2 Language-specific metrics

C# includes features such as:

- class count
- method count
- lambda count
- average method size
- method cohesion
- getter/setter count
- object type count
- interface constructor parameter count
- SRP (AI)
- cognitive complexity
- comment line count
- comment ratio
- constructor count
- nesting depth

JavaScript/TypeScript include subsets adapted to each language, including method/class/lambda/complexity/comment/constructor/object type/nesting/cohesion, plus interface constructor parameter count for TypeScript.

Python includes dedicated Python implementations for:

- lambda count
- method count
- comment line count
- comment ratio
- nesting depth
- cognitive complexity
- average method size
- class count
- constructor count
- object type count
- method cohesion

## 5. Configuration Features

Available workspace/user settings:

- lineCounter.openai.apiKey
- lineCounter.openai.model

Model options declared in extension config:

- gpt-3.5-turbo
- gpt-4
- gpt-4-turbo

The UI settings dropdown also includes gpt-4o.

## 6. Webview Interaction Contract

Main outbound UI commands (webview to extension):

- navigate
- webviewReady
- getSettings
- saveSettings
- analyzeWorkspace
- cancelWorkspaceAnalysis
- openDashboard
- loadWorkspaceGraph
- openGraphNodeFile
- saveGraphViewState
- loadGraphViewState
- openRunDetailReport
- highlightDuplicatedCode
- highlightLoops
- highlightMethods
- highlightMaxDepth
- highlightIfs
- highlightConstructors
- highlightLambdas

Main inbound extension messages (extension to webview):

- setLanguageInfo
- setSettings
- openSettings
- dashboardVisibilityChanged
- workspaceFileSummary
- workspaceAnalysisStarted / Progress / Completed / Canceled / Failed
- workspaceGraphLoaded / workspaceGraphLoadFailed
- graphViewStateLoaded / graphViewStateSynced
- graphNodeOpenResult

## 7. Feature Gaps and Observations

- README settings section is outdated versus implemented OpenAI settings.
- Navigation language coverage (.cs and .py) is narrower than registered metric support.
- Workspace analysis covers Python only, while metrics cover five languages.
- `openRunDetailReport` has a registered handler but no UI control that emits it.
- The published name still says "Labeler" although the labeling flow was removed.

## 8. Practical User Journey (Current)

1. Open the Chontaduro sidebar.
2. Inspect live metrics for the current file; use collapsibles and highlight actions to find hotspots.
3. Navigate to next/previous file to review another one.
4. Run Analyze Workspace to build the Python relations graph.
5. Open the Chontaduro Dashboard; the sidebar becomes the filter panel.
6. Filter from the sidebar, explore the graph and metric plots, open files from nodes.
7. Optionally configure OpenAI and use SRP AI analysis.

