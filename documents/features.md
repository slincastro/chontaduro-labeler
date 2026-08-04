# Chontaduro Labeler - Feature Review and Summary

## 1. Product Surface

The plugin adds a dedicated sidebar container in VS Code named Chontaduro with a webview called Metricas Por Archivo.

Main user entry points:

- Activity bar icon: opens the Chontaduro panel.
- View title actions:
	- Previous file
	- Next file
	- Open settings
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

### 2.2 File navigation workflow for labeling

- Supports sequential navigation through project files using next/previous.
- Includes a refactoring checkbox (Debe refactorizarse) for the current file.
- On navigation, persists the current file labeling + metrics to JSONL.
- Resets checkbox after moving to the next file.

### 2.3 Metrics persistence and export-like behavior

- Uses JSONL as the active persistence format:
	- File: metrics-data/metrics.jsonl
	- One JSON record per processed file
	- Includes metadata (uuid, timestamp, filename, full path, language, refactoring flag)
	- Includes all computed metric values for that file
- UI button labeled Abrir CSV currently opens the JSONL file (backward compatibility behavior).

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
- toggleRefactoring
- openCsvFile
- getSettings
- saveSettings
- highlightDuplicatedCode
- highlightLoops
- highlightMethods
- highlightMaxDepth
- highlightIfs
- highlightConstructors
- highlightLambdas
- webviewReady

Main inbound extension messages (extension to webview):

- setLanguageInfo
- setSettings
- openSettings
- resetRefactoringCheckbox

## 7. Feature Gaps and Observations

- CSV terminology remains in UI/actions, but active storage is JSONL.
- README settings section is outdated versus implemented OpenAI settings.
- Navigation language coverage is narrower than registered metric support.

## 8. Practical User Journey (Current)

1. Open Chontaduro sidebar.
2. Inspect live metrics for the current file.
3. Use collapsibles and highlight actions to inspect hotspots.
4. Mark whether the file needs refactoring.
5. Navigate to next/previous file.
6. Persist labeled metrics automatically into metrics-data/metrics.jsonl.
7. Optionally configure OpenAI and use SRP AI analysis.

