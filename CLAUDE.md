# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Project Does

**Figma Plugin + Local Implementation Bridge**: A Figma Dev Mode plugin that selects a node, generates an implementation plan (enriched with FigmaToCode HTML/CSS output), sends it to a local NestJS server via WebSocket, and the server spawns `claude` CLI to implement the code — streaming output back to the plugin UI in real time.

```
[Figma Dev Mode] → select node
  → code.ts: buildPlan() generates plan + FigmaToCode HTML/CSS
  → Plugin UI: user enters cwd + branch, clicks "Implement"
  → WebSocket (ws://localhost:38756)
  → NestJS ImplementGateway → ExecutorService
  → spawn('claude --print "{prompt}" --output-format stream-json')
  → stdout streamed back to Plugin UI
```

## Commands

```bash
npm run dev          # plugin (esbuild --watch) + server (nest --watch) concurrently
npm run build        # esbuild: code.ts → code.js (one-shot)
npm run watch        # esbuild --watch (plugin only)
npm run typecheck    # tsc --noEmit (type-check only, no emit)
npm run server:dev   # NestJS watch only
npm run server:build # NestJS production build
npm run lint         # ESLint
```

## Project Structure

```
figma-plugin-test/
├── code.ts              # Figma plugin main thread (runs inside Figma sandbox)
├── ui.html              # Plugin UI (vanilla JS, WebSocket client)
├── manifest.json        # Figma plugin config (editorType: dev, capability: inspect)
├── esbuild.plugin.mjs   # Build script: bundles code.ts → code.js (IIFE)
├── tsconfig.json        # Type-check only (noEmit: true); esbuild does actual compilation
├── shared/src/index.ts  # Shared types between plugin ↔ server
├── server/src/
│   ├── implement/
│   │   ├── implement.gateway.ts   # WebSocket gateway on port 38756
│   │   └── implement.service.ts   # Builds Claude prompt from ImplementRequest
│   └── executor/
│       └── executor.service.ts    # Spawns claude CLI, parses stream-json, streams output
└── third_party/FigmaToCode/       # Git submodule (bernaferrari/FigmaToCode)
    └── packages/backend/src/      # HTML/CSS code generation from Figma nodes
```

## Architecture Details

### Plugin main thread (`code.ts`)

- Runs inside Figma's sandboxed JS environment; `figma` global is always available.
- **FigmaToCode integration**: On "Generate Plan", calls `nodesToJSON()` (Figma's `exportAsync({ format: "JSON_REST_V1" })` internally) then `htmlMain()` to produce HTML + CSS, which are appended to the plan text.
- `buildPlan()` is async because of FigmaToCode's async Figma API calls.
- Persists `cwd` and `branch` across sessions via `figma.clientStorage`.

### Build system

esbuild bundles `code.ts` and all its imports (including FigmaToCode backend) into a single IIFE `code.js`. Plain `tsc` is not used for compilation because `module: "none"` cannot resolve imports.

**Virtual package pattern** for FigmaToCode imports in `code.ts`:
- TypeScript sees → `src/ftc/*.d.ts` (clean typed declarations, no type errors)
- esbuild sees → actual FigmaToCode source via `alias` in `esbuild.plugin.mjs`

```javascript
// esbuild.plugin.mjs aliases
'figmatocode/nodesToJSON' → third_party/FigmaToCode/packages/backend/src/altNodes/jsonNodeConversion.ts
'figmatocode/htmlMain'    → third_party/FigmaToCode/packages/backend/src/html/htmlMain.ts
'types'                   → third_party/FigmaToCode/packages/types/src/index.ts
```

`react`/`react-dom` are marked `external` — they appear only as string literals in FigmaToCode's generated output, not as real imports.

### WebSocket protocol

Types live in `shared/src/index.ts`. Plugin UI → Server: `ImplementRequest` (plan, nodeId, cwd, branch, fileKey). Server → Plugin UI: `ServerMessage` union (connected | output | done | stopped | error).

### Server (`server/`)

- NestJS app. HTTP on port 3000 (`/health`), WebSocket on port 38756.
- `ExecutorService.execute()` runs `git checkout` (or `git checkout -b`) before spawning claude.
- Claude is invoked as: `claude --print "{prompt}" --output-format stream-json --verbose`
- `stream-json` output is parsed line-by-line: `assistant` events → text/tool_use blocks are streamed; `thinking` blocks are filtered; `tool_result` lines are shown truncated.
- On macOS, opens a Terminal.app window tailing `/tmp/claude-figma-output.log` for full ANSI output.

### Prompt construction (`implement.service.ts`)

```
You are a frontend engineer implementing a React component from a Figma design.

Node information: name / type / id
{plan}   ← includes layout, fills, children tree, FigmaToCode HTML/CSS, Figma MCP hints

Please implement the component now. Follow the existing project conventions.
```

The plan instructs Claude to call `mcp__Figma__get_design_context` and `mcp__Figma__get_screenshot` for pixel-accurate reference before writing code.

### FigmaToCode settings (`code.ts: FTC_SETTINGS`)

```typescript
{ framework: 'HTML', htmlGenerationMode: 'html', embedImages: false, embedVectors: false }
```

`embedImages: false` skips async image export calls (keeps plan generation fast).

## Key Constraints

- `manifest.json` → `capabilities: ["inspect"]` — read-only Figma API; no node mutations.
- `manifest.json` → `networkAccess` only allows `ws://localhost:38756` and `http://localhost:3000`.
- `code.ts` has no `import`/`export` for Figma built-in types (they're global via `plugin-typings`), but esbuild-resolved imports from FigmaToCode are at the top.
- `third_party/FigmaToCode` is a git submodule. Its untracked content (compiled `.js` files) is suppressed via `ignore = untracked` in `.gitmodules`.
