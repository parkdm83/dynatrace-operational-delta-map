# AI Coding Agent Instructions

## DQL - Dynatrace Query Language

Before writing any DQL query, the agent must always use the knowledge base (`get_dql_knowledgebase` tool) to search for relevant DQL documentation, syntax, and examples, whenever the tool is available.

## UI Components - Strato

Before using any Strato UI component, the agent must always use the knowledge base tools to search for relevant component documentation and usage examples, whenever the tools are available:

- Use the `list_strato_components` tool to search for available Strato components by name or keyword.
- Use the `get_strato_component` tool to retrieve detailed documentation, props, and code examples for a specific component.
- Use the `get_strato_usecases` tool to get code for specific component use cases and patterns.

## Build Quality Rules

- **Important**: Use Strato Design System components wherever possible!
- **Important**: `npm run build` must pass without errors!
- **Important**: `npm run lint` must pass without errors!

## Project Overview

This repository contains a **Dynatrace App** built with the Dynatrace App Toolkit "dt-app", running on **Dynatrace AppEngine**. Use the **App Toolkit** during development and CI (`dt-app dev`, `dt-app build`, `dt-app deploy`, `dt-app publish`).

**Operational Data Map** compares two equal, non-overlapping periods to identify service and host changes around a deployment or incident. The overview ranks investigation targets. Service details compare matching elapsed-time windows by endpoint and link to representative traces.

## Core Concepts

### Dynatrace Apps

- UI is **TypeScript/React** using **Strato Design System** components for consistent Dynatrace UX.
- Backend logic runs inside the **Dynatrace JavaScript runtime**. Let the app execute backend code, primarily to call external URLs (e.g., third‑party APIs) that shouldn't be invoked directly from the browser.
- Apps can use **Intents** for cross-app communication
- Apps can provide **Actions** and **Widgets** to extend Dynatrace.

### Grail

- **Grail** stores observability data (logs, metrics, events, traces, business events).
- **DQL** is used to query Grail.

### DQL (Dynatrace Query Language)

DQL is a **pipeline-style query language** for Grail: you start with a data source (e.g., `fetch logs` or `timeseries` for metrics), then add pipe‑separated commands like `filter`, `summarize`, `sort`, and `makeTimeseries` to transform and aggregate results. Typical patterns include counting events, building time series, and grouping by dimensions (e.g., host or status).

### Platform Services

A set of services are available to Dynatrace Apps to read and write data. Every service provides a typescript **client sdk** to interact with it. Common services include:

- **Grail Query Service**: Query Dynatrace Grail data using DQL. Prefer using the `useDql` React hook from `@dynatrace-sdk/react-hooks` in UI code, but the low‑level client `@dynatrace-sdk/client-query` is also available.
- **Document Service** (a.k.a. document store): CRUD API for storing **app-generated, user-created content** such as dashboards and notebooks. Protected by IAM; each document lives in the context of an SSO user. Supports sharing and optional history/snapshots. Apps can also ship **ready-made documents**. Use `@dynatrace-sdk/client-document` to interact with it.
- **(User) App State Service**: Store and retrieve user‑specific or app‑specific key/value data. Used for caching or user preferences. Use `@dynatrace-sdk/client-state` to interact with it.

## Strato Design System

The **Strato Design System** is Dynatrace's official design system and component library. It provides React components, design tokens (colors, borders, shadows), and icons to build consistent UIs that align with Dynatrace's look and feel.

Available packages:

- `@dynatrace/strato-components` — React component library. Includes stable primitives (Button, ProgressBar, ProgressCircle, Skeleton, SkeletonText, AppRoot, Container, Divider, Flex, Grid, Surface, Heading, Link, List, Paragraph, Strikethrough, Strong, Text, TextEllipsis) as well as Charts (TimeseriesChart, HistogramChart, HoneycombChart, SingleValue, PieChart, ...), Content (Accordion, Chip, HealthIndicator, MessageContainer, ...), Editors (CodeEditor, DQLEditor), Filters (FilterBar, FilterField, SegmentSelector, TimeframeSelector), Forms (Checkbox, Radio, Select, Switch, TextInput, ...), Layouts (AppHeader, HelpMenu, InputGroup, Page, TitleBar), Navigation (AppLink, Breadcrumbs, Menu, Tabs), Overlays (Modal, Overlay, Sheet, Tooltip), Tables (DataTable, SimpleTable)
- `@dynatrace/strato-design-tokens` — design tokens (colors, spacing, typography) for consistent styling.
- `@dynatrace/strato-geo` — map visualization primitives.
- `@dynatrace/strato-icons` — Strato icon library.

### Working with Table components

When using table components from Strato, prefer `DataTable` from `@dynatrace/strato-components/tables` for advanced features like sorting, filtering, pagination, and selection. Use `SimpleTable` for basic tabular data without interactivity, mostly used for Markdown rendering.

Table API:

- Tables require the `data` and `columns` props
- Column definitions must include `id`, `header`, and `accessor` (string path or function)

### Importing Strato Components

When importing Strato components, follow these guidelines to ensure optimal bundle size and performance:

1. **Never** import from `@dynatrace/strato-components` package root
2. **Always** import from the specific category subdirectory (e.g., `/layouts`, `/typography`, `/tables`)
3. **Wrong**: `import { Flex, Heading } from "@dynatrace/strato-components";`
4. **Correct**:

   ```typescript
   import { Flex } from "@dynatrace/strato-components/layouts";
   import { Heading } from "@dynatrace/strato-components/typography";
   ```

**TypeScript Definitions**: All Strato packages have TypeScript definitions located directly in the package root under each component folder. For example:

- `node_modules/@dynatrace/strato-components/forms/select/Select.d.ts` - Main Select component
- `node_modules/@dynatrace/strato-components/forms/select/SelectOption.d.ts` - Select.Option component
- Pattern: `node_modules/@dynatrace/strato-components/<category>/<component>/<Component>.d.ts`

**Important**: Always check the `.d.ts` files directly in `node_modules/@dynatrace/strato-components/` to understand component APIs. Do NOT look for a separate `types/` subdirectory.

## Client SDKs

Dynatrace provides TypeScript client SDKs to interact with platform services. Each service has its own package, for example: `@dynatrace-sdk/client-query`, `@dynatrace-sdk/client-document`, `@dynatrace-sdk/client-state`. Those packages are autogenerated from the service OpenAPI specs and have the following characteristics:

- Exported clients call service endpoints, such as `queryExecutionClient` or `documentClient`.
- Example:

  ```typescript
  const result = await queryExecutionClient.queryExecute({ body: { query } });
  ```

**Important**: Prefer using the higher‑level React hooks from `@dynatrace-sdk/react-hooks` in UI code, as they encapsulate state management, polling, and error handling.

## Other SDKs

- React hooks — `@dynatrace-sdk/react-hooks`: React hooks for DQL (useDql), documents, app state, settings and other platform services. Prefer using these in UI code. Request and response types match the low‑level client SDKs. Example:

  ```typescript
  const { data, error, isLoading } = useDocument({ id: documentId });
  ```

-- Common React Hooks:
--- `useDql(query: string)` - Execute DQL queries
--- `useDocument({ id: string })` - Fetch a single document
--- `useListDocuments(params)` - List all documents (requires `document:documents:read` scope)
--- `useAppState({ key: string })` and `useUserAppState({ key: string })` - Read app (user) state
--- `useSetAppState()` and `useSetUserAppState()` - Write app (user) state. Returns an execute function.
--- `useAppFunction({ name: string, data: any })` - Call backend functions
-- All update/set/POST hooks return an execute function that you can call to perform the action.

- Units & formatting — `@dynatrace-sdk/units`: Convert values to human‑readable strings (e.g., bytes → KiB/MB) and ensure consistent unit formatting across UI and functions.
- App Environment — `@dynatrace-sdk/app-environment`: Read app/environment context (IDs, URLs, current user) directly in the app
- User Preferences — `@dynatrace-sdk/user-preferences`: Retrieve the logged‑in user's theme, language, regional format, and timezone to adapt UI/formatting. Can not be used to store custom user settings. Use the App State service for that.

## Development Workflow

### Commands

Use Node.js 24 and the `dt-app` version pinned in `package.json` (currently 1.20.0). Run commands from the repository root.

```bash
npm run start -- --environment-url "$tenantUrl" --no-open  # Start dev server with hot reload
npm run build            # Compile and bundle the app into dist/
npm run deploy -- --environment-url "$tenantUrl" --no-open  # Build and deploy to the selected environment
npm run typecheck        # Check TypeScript
npm run lint             # Run ESLint across the entire project
npm test                 # Run analysis and data tests
npm run create:function  # Scaffold a new backend function (Dynatrace JS runtime)
npm run create:action    # Scaffold a new Action (extends Dynatrace platform actions)
npm run update           # Update dt-app and SDK dependencies to latest compatible versions
```

### Configuration

- **App Metadata**: `app.config.json` defines app name, ID, version, and required scopes
- **Environment URL**: Keep the placeholder `environmentUrl` in `app.config.json` and pass the target with `--environment-url`. Advance the app version when deploying a changed bundle over an installed version. AppEngine rejects a bundle whose checksum differs from the installed bundle with the same version.
- **Scopes**: Add required permissions to `app.config.json` `scopes` array (e.g., `storage:logs:read`, `document:documents:read`, `document:documents:write`, `state:app-states:read`, `state:app-states:write`)

## Source Structure

```text
app.config.json              # App metadata: name, ID, version, environmentUrl, scopes
package.json                 # npm scripts and dependencies
eslint.config.mjs            # ESLint flat config (security + Strato import rules)
ui/
  main.tsx                   # React app entry point (ReactDOM.createRoot)
  tsconfig.json              # TypeScript config for UI code
  app/
    App.tsx                  # Root component: router setup and route definitions
    analysis/                # Periods, delta calculations, scoring, and unit tests
    components/              # Overview controls, heatmap, ranking, and entity details
    data/                    # DQL builders, Grail SDK, decoding, and Demo Mode
    pages/
      Home.tsx               # "/" route — Operational Delta Map
  assets/                    # Static images and SVGs bundled with the app
```

## ESLint Enforcement

ESLint is configured in `eslint.config.mjs` using the flat config format. The following rules cause **CI failures** (set to `"error"`) and must not be violated:

- **No root Strato imports** — importing directly from `@dynatrace/strato-components` or `@dynatrace/strato-design-tokens` package roots is blocked. Always import from the specific subcategory path:

  ```typescript
  // Wrong — fails lint
  import { Flex } from "@dynatrace/strato-components";
  // Correct
  import { Flex } from "@dynatrace/strato-components/layouts";
  ```

- **No secrets** — `eslint-plugin-no-secrets` scans all source files for hardcoded credentials. A custom regex additionally detects Dynatrace API tokens (`dt0[a-zA-Z]{1}[0-9]{2}.\.[A-Z0-9]{8,24}\.[A-Z0-9]{64}`). Never commit tokens or keys.

- **No eval** — `no-eval` is enabled. Dynamic code execution is forbidden.

- **No deprecated APIs** — `@typescript-eslint/no-deprecated` flags calls to deprecated SDK methods or Strato component APIs.

**File-specific rule sets:**

| File pattern | Notes |
| --- | --- |
| `**/*.ts`, `**/*.tsx` (excluding `.action.*`, `.widget.*`, `.test.*`) | Full strict rule set including type-checked TypeScript rules |
| `**/*.action.ts`, `**/*.widget.tsx` | Same base rules; unsafe TypeScript access rules downgraded to warnings to accommodate the Dynatrace JS runtime environment |

Run `npm run lint` locally before pushing to catch violations early.

## Common Tasks

- **Add Route**: Update `Routes` and the app header in [ui/app/App.tsx](ui/app/App.tsx).
- **Query Data**: Use `useDql` hook with DQL query string (Dynatrace Query Language)
- **Style Components**: Import from `@dynatrace/strato-design-tokens/{colors,borders,box-shadows}` for design tokens

## Operational Delta Map checks

- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` from the repository root. Use Node.js 24.
- GitHub Actions runs the same checks on pull requests and pushes to main without tenant credentials.
- Keep DQL and Grail result decoding under `ui/app/data`. Reuse the same analysis and decoding for demo and real data. Real Data Mode stays the default.
- Keep the 500-entity-per-type, per-period cap for the overview. Search Smartscape independently and query selected services and their linked hosts by ID before aggregating metrics.
- Preserve exact equal-duration comparison windows and telemetry gaps. Account for Grail time-bin alignment when changing timeframes or intervals.
- Keep service chart selections available by drag, keyboard, and recommendation button. `investigationRanges.ts` pairs bins by elapsed time, recommends the largest qualifying p95 increase or the largest cumulative failure-count increase, and keeps gaps separate. Place the endpoint comparison and on-demand trace controls below the charts.
- Keep PDF export in `ui/app/report`. Use the active comparison and selected service rows so the report matches the UI. The report should contain the summary and each selected service's p95 latency, failure rate, and request count tables and charts in one file. Preserve the distinction between zero and missing data.
- Treat query errors and truncated results as incomplete. Preserve the distinction between missing values and documented zero-failure bins with observed requests.
- Keep scoring thresholds in `ui/app/analysis/scoringConfig.ts`. Service scoring uses the larger of the traffic impact bonus (requests normalized to 24 hours) and the estimated additional failures bonus. Add a persistence bonus from the longest run of at least two consecutive qualifying bins. Use the uncapped score for sort order and cap the displayed score at 100. Run the analysis tests when changing data interpretation, scoring, or limits.
- Use a target environment URL via the Toolkit command-line flag. See the README for DQL verification and AppShell smoke checks.

## Deployment and verification

- App ID `my.operational.delta.map` was deployed to the test environment at version `0.1.3` on 2026-11-30. Pass the authorized environment URL at runtime. In AppShell, the app route is `/ui/apps/my.operational.delta.map`.
- Before deploying or publishing, get explicit authorization for the target and action. Get explicit approval before directly controlling a browser or desktop and before using an existing login or SSO session. Use `--no-open` for Toolkit commands and open authentication only within the approved scope.
- AppShell verification on 2026-11-30 confirmed the `Operational Data Map` heading and the `비교 기간 Problem` ranking column and dialog on version `0.1.2`. The earlier AppShell check verified drag selection, aligned windows, endpoint values, and both representative trace links. Recommendation selection and bonus calculations have local analysis test coverage. The next AppShell smoke check should exercise both recommendation buttons and inspect the new point breakdown on a degraded service.
- PDF generation and rendering were verified locally with multiple demo services. AppShell verification should select services, download the PDF, and confirm the displayed periods, values, and charts in the downloaded file.
