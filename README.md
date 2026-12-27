# WorkflowXRay

**Zero-install GitHub Actions DAG visualizer, 14-rule security & reliability auditor, 2026 USD cost simulator, safe autofix diff, and SARIF 2.1.0 CLI — running 100% locally in your browser or Node.js.**

> **Live Demo (zero install, zero uploads):** [https://jaimecab.github.io/WorkflowXRay/](https://jaimecab.github.io/WorkflowXRay/)

![WorkflowXRay Interactive DAG & 2026 Cost Simulator](./assets/hero-demo.png)

---

## Why WorkflowXRay?

Auditing GitHub Actions normally requires jumping between three separate tools: a YAML linter, a security scanner CLI, and a billing spreadsheet. **WorkflowXRay** unifies the immediate triage loop into one fast, offline-first workspace:

- **Interactive Execution DAG** — topological job layers, `needs:` edges colored by max upstream/downstream severity, matrix cardinality badges (`×N`), dynamic `fromJSON()` markers, and click-to-filter findings.
- **14 Deterministic Rules (`GHA-001`–`GHA-014`)** — catches pwn-request (`pull_request_target` + head checkout), script injection (`${{ github.event.* }}` inside `run:`), `workflow_run` artifact poisoning, `write-all` / multi-job broad write scopes, unpinned third-party actions, self-hosted runners on PRs, unpinned container/service images, inline secrets in `run:`, missing `timeout-minutes`, heavy/macOS matrices, missing caches, and missing `concurrency.cancel-in-progress`.
- **Official 2026 USD Cost Simulator** — live per-job ceil-minute calculation across `Public ($0.00/min)` and `Private` pools (`$12` Free / `$18` Team / `$300` Enterprise).
- **Safe Autofix Diff** — inserts least-privilege `permissions: { contents: read }`, `concurrency.cancel-in-progress: true`, `timeout-minutes: 20`, and moves inline `${{ github.event.* }}` / `${{ secrets.* }}` references out of `run:` into safe `env:` hints. **Never invents 40-char commit SHAs** — recommends `pinact run` instead.
- **SARIF 2.1.0 & PR Markdown Export** — upload findings directly to GitHub Code Scanning or paste a formatted audit summary into a PR review.
- **Drag-and-drop `.yml` / `.zip` offline** — secondary optional `owner/repo` fetch (subject to GitHub's 60 req/h unauthenticated API limit; gracefully falls back to offline drop).

![WorkflowXRay Safe Autofix Diff](./assets/autofix-demo.png)

### Demo Animation

![WorkflowXRay Walkthrough](./assets/demo.gif)

---

## Honest Positioning vs Existing Tools

WorkflowXRay is designed to **complement**, not replace, dedicated deep analyzers:

| Tool | Strength | How WorkflowXRay Complements It |
|---|---|---|
| [`zizmor`](https://github.com/zizmorcore/zizmor) (Rust) | Deep taint/dataflow & template analysis | Instant browser DAG + 2026 cost simulation + zero-install triage |
| [`actionlint`](https://github.com/rhysd/actionlint) (Go/WASM) | Exact workflow syntax & expression typing | Visual job graph, matrix billing impact, safe autofix diff & PR Markdown |
| [`poutine`](https://github.com/boostsecurityio/poutine) (Go) | Supply-chain org-wide scanning | Single-file/ZIP offline preview without installing Go/Rust/Python |

---

## 2026 GitHub Actions Billing Rates Used

All cost estimates follow official 2026 GitHub-hosted per-minute USD rates with per-job ceil-minute rounding:

| Runner Class | Public Repo | Private Repo (USD/min) | Relative to Linux x64 |
|---|---|---|---|
| `ubuntu-slim` | `$0.000` | `$0.002` | `0.33×` |
| `ubuntu-arm` | `$0.000` | `$0.005` | `0.83×` |
| `ubuntu-latest` | `$0.000` | `$0.006` | `1.00×` |
| `windows-latest` | `$0.000` | `$0.010` | `1.67×` |
| `macos-latest` | `$0.000` | `$0.062` | `10.33×` |
| `self-hosted` | `$0.000` | `$0.000` (infra excluded) | — |

Included monthly USD pools modeled: **Free `$12`**, **Team `$18`**, **Enterprise `$300`**.

---

## Rule Reference (`GHA-001`–`GHA-014`)

| Rule | Severity | Description |
|---|---|---|
| `GHA-001` | CRITICAL | `pull_request_target` checks out untrusted PR head (`refs/pull/` or `head.sha/ref`) |
| `GHA-002` | CRITICAL | Untrusted `${{ github.event.* }}` expression interpolated directly inside `run:` |
| `GHA-003` | HIGH | `permissions: write-all` or broad top-level write scopes across multiple jobs / untrusted triggers |
| `GHA-004` | MEDIUM | Missing explicit `permissions:` block |
| `GHA-005` | HIGH | Third-party action not pinned to a 40-char commit SHA |
| `GHA-006` | MEDIUM | Official `actions/*` or `github/*` action using a floating tag |
| `GHA-007` | HIGH | Self-hosted runner exposed to `pull_request`, `pull_request_target`, or `issue_comment` |
| `GHA-008` | MEDIUM | Missing `timeout-minutes` on non-reusable job |
| `GHA-009` | HIGH | Unpinned container or service image (`:latest` or untagged) |
| `GHA-010` | MEDIUM | Secret interpolated directly inside `run:` shell text |
| `GHA-011` | LOW | Build/test job has no dependency cache detected |
| `GHA-012` | MEDIUM | Heavy matrix (`≥12` jobs or `≥4` macOS jobs) or dynamic `fromJSON()` matrix |
| `GHA-013` | HIGH | `workflow_run` artifact poisoning (privileged download + execution/write scopes) |
| `GHA-014` | LOW | Missing `concurrency.cancel-in-progress: true` on `pull_request` or `push` |

---

## What's New in `v0.2.0`

- **Spec-exact GitHub Actions `strategy.matrix` engine** (`tests/matrix_spec.mjs`, **9/9 PASS**): fixes `include`-only phantom jobs (2 jobs = `$16.00/mo`, not 3 / `$22.00/mo`), matches official GitHub Docs `fruit/animal/color/shape/banana` (exact **6** jobs), handles `exclude` + re-add, array `runs-on`, typed `deepEqual`, and GitHub's 256-job cap.
- **Interactive Matrix Expansion Inspector** showing every resolved job (`base`, `base+include`, `include-only`), runner class, and exact 2026 USD cost.
- **Multi-Workflow Repo Rollup Strip** with aggregate monthly USD, total Critical/High count, and single **Export All SARIF 2.1.0**.
- **What-If Cost Optimizer** (live toggles for `ubuntu-slim`, gating `macos-latest` to `main`, and `concurrency.cancel-in-progress`).
- **Hardened image pinning & YAML guard** (512 KB size limit + detects floating tags like `node:20`, `postgres:16`, and `localhost:5000/app:latest`).
- **Engineering-blueprint redesign** with keyboard `Escape` filter clearing, ARIA roles, and mobile `390×844` responsiveness.

## Independent 20-Workflow Benchmark

Run locally anytime with `node tests/benchmark_20.mjs` (Node.js ≥ 18, single runtime dependency `js-yaml`):

| Metric | Measured Result |
|---|---|
| Unseen workflows parsed | **20 / 20** (10 vulnerable + 10 hardened patterns incl. `workflow_call`, `fromJSON()`, YAML anchors, `exclude`/`include`) |
| Vulnerable rule recall (`GHA-001`..`GHA-013`) | **11 / 11 (100.0%)** |
| High/Critical false positives on clean workflows | **0** |
| Average parse + audit latency | **0.42 ms / workflow** (Node v26.13.1) |
| 24× macOS matrix math check (200 runs × 5 min) | **`$1,488.00/mo` private · `$0.00/mo` public** |
| Autofix YAML validity & zero invented SHAs | **PASS** |
| SARIF 2.1.0 & CLI exit codes (`0` clean / `2` threshold) | **PASS** |

> Scope note: `benchmark_20.mjs` is a deterministic synthetic regression & hold-out suite covering common GitHub Actions patterns. It does not replace full taint analysis for complex nested reusable workflows or composite shell scripts.

---

## CLI Quickstart

```bash
git clone https://github.com/jaimecab/WorkflowXRay.git
cd WorkflowXRay
npm install

# Audit a directory (exits 2 if HIGH/CRITICAL findings exist)
node cli/workflowxray.mjs check .github/workflows --runs 250 --mins 4

# Public repository mode ($0.00/min) + SARIF 2.1.0 + PR Markdown summary
node cli/workflowxray.mjs check .github/workflows --public --sarif results.sarif --md report.md --fail-on high
```

### Flags

- `--public` — bill GitHub-hosted runners at `$0.00/min`
- `--runs <n>` — estimated workflow runs/month (default: `200`)
- `--mins <n>` — estimated minutes/job (default: `4`)
- `--sarif <path>` — write SARIF 2.1.0 report
- `--json <path>` — write full JSON results
- `--md <path>` — write Markdown PR summary
- `--fail-on <level>` — `critical | high | medium | low | none` (default: `high`)
- `--quiet` — print summary line only

---

## License

Apache-2.0 — see [LICENSE](./LICENSE).
