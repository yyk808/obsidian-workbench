# Native HTML pages

`nw-page` contains an ordinary HTML fragment. The plugin registers it as a Markdown code block and the browser parses and executes it in a separate document. No source rewriting, chart schema, or Codex host API emulation is involved.

- `runtime.ts`: the shared host, theme mapping, sizing, errors, and disposal. The exact same function is serialized into website/HTML exports.
- `frame.ts`: browser lifecycle and optional `NWPage.waitUntil(promise)` for asynchronous first render. No access to Obsidian or Node.
- `page.css`: native document layout and nonselectable display text, with editable-field exceptions. Editor selection and context menus are handled by `../widget-selection.ts`; frame clicks and right-click coordinates use the existing validated message channel. `../widget-source.ts` owns the bounded source editor and source-range mapping. Source edits use the note's normal save pipeline, and preview rendering reuses the registered Markdown processors.
- `index.ts`: assets and portable bootstrap.
- `policy.ts`: shared page and article resource policy. Publication emits `writing/runtime-policy.json`; Hugo and the hidden-page Worker both consume that generated file. Article content and visibility do not select different script policies.
- `assets/`: fixed upstream styles and native UI utilities from the locally installed visualize 1.0.41. `sources.json` records original files/URLs and checksums. Update these together; do not edit their visual styles per document. The host maps the complete public token palette to document roles in one place.

The optional styles and utilities in private builds are OpenAI-supplied runtime assets; this repository does not assign them a new license. The embedded Floating UI and Lucide distributions retain their headers; their licenses are in `licenses/`. They are bundled locally so basic controls do not depend on a CDN. Author-selected external libraries follow the same CDN resource policy as the source runtime.

Export stores authored source as an inert HTML attribute, passes the surrounding article through its existing sanitizer, then initializes pages in sandboxed frames. A page cannot reach the parent document or vault. PDF printing waits for every page and fails on reported initialization errors. A PDF prints the default authored state, not a previous editing session.

Browser verification: `PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node scripts/page-smoke.mjs`; optionally set `PLAYWRIGHT_EXECUTABLE_PATH` for an existing Chromium installation. Results go to `test-results/pages/`.

`page-vault-smoke.py` verifies the installed plugin and actual PDF output (`PDF_PYTHON` can point to a Python with pypdf). It temporarily disables Electron's background throttling for the test window and restores the previous value. `page-site-smoke.mjs` serves only local generated assets for checking the site theme and runtime.

`component-editor-smoke.py` uses a temporary note to check editor selection, context menus, source editing and undo, stable height/scroll position, source-range mapping, and the sandbox message bridge. Physical pointer input inside a sandboxed frame also needs a native UI check; scripted frame events do not cover that boundary. The script restores the previous tab and removes its fixture.
