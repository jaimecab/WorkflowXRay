# WorkflowXRay `v0.2.0` — Distribution & Launch Kit

Prepared for **Week 1** of the staggered launch calendar. Review manually before posting — never post automated spam.

## Core Positioning

> **One-liner:** Drop any GitHub Actions YAML/ZIP to see its clickable DAG, spec-exact resolved matrix jobs, 14 security/reliability rules, 2026 USD cost + What-If optimizer, safe autofix diff, and SARIF 2.1.0 export — 100% locally in your browser or Node.js CLI.

**Live Demo:** https://jaimecab.github.io/WorkflowXRay/
**Repo & Release:** https://github.com/jaimecab/WorkflowXRay/releases/tag/v0.2.0

---

## 1. Show HN (Hacker News)

**Title Options:**
1. `Show HN: WorkflowXRay – Client-side GitHub Actions DAG, spec-exact matrix & 2026 cost sim`
2. `Show HN: Audit GitHub Actions workflows, matrices, and 2026 USD costs locally in the browser`
3. `Show HN: WorkflowXRay – Zero-install GHA triage that complements zizmor and actionlint`

**Opening Comment:**
> Hi HN — I built WorkflowXRay `v0.2.0` (Apache-2.0) to make first-pass GitHub Actions triage instant without uploading private workflows or installing Go/Rust/Python toolchains.
>
> Live (100% browser-local): https://jaimecab.github.io/WorkflowXRay/
> Source + Node CLI: https://github.com/jaimecab/WorkflowXRay
>
> What it does:
> - Parses YAML via `js-yaml` (512 KB cap) into a clickable SVG DAG with `needs:` edges colored by max severity and keyboard `Escape` filter reset.
> - Implements **spec-exact GitHub Actions `strategy.matrix` expansion** (`9/9` official spec tests in `tests/matrix_spec.mjs`: `include`-only produces 2 jobs / `$16.00`, official GitHub Docs `fruit/animal/color/shape/banana` produces exact 6 jobs, `exclude` first, typed `deepEqual`, array `runs-on`, 256-job cap) + an **Interactive Matrix Expansion Inspector**.
> - Runs 14 deterministic rules (`GHA-001`–`GHA-014`): pwn-request, script injection, `workflow_run` artifact poisoning, broad write scopes, unpinned actions/floating container tags (`node:20`, `postgres:16`, `localhost:5000/app:latest`), self-hosted PR exposure, inline secrets, missing timeouts/caching/concurrency.
> - Models **2026 official GitHub Actions per-minute USD rates** (`ubuntu-slim` $0.002, `ubuntu-arm` $0.005, `ubuntu-latest` $0.006, `windows-latest` $0.010, `macos-latest` $0.062; public = $0.00) with **Multi-Workflow Repo Rollup + Export All SARIF 2.1.0** and a **What-If Cost Optimizer** (`ubuntu-slim`, gating macOS to `main`, `cancel-in-progress`).
> - Generates a safe autofix diff (never fabricates 40-char SHAs — recommends `pinact run`) and exports SARIF 2.1.0 + PR Markdown.
>
> Honest framing: this does **not** replace `zizmor`'s deep Rust taint analysis or `actionlint`'s expression type-checking — it complements them with a visual DAG + matrix inspector + 2026 cost/What-If simulator. Feedback and false-positive edge cases very welcome!

---

## 2. Reddit (`r/devops`)

**Title:** `Built a 100% client-side GitHub Actions DAG, spec-exact matrix inspector & 2026 USD What-If cost simulator (Apache-2.0)`
**Body focus:** Highlight the 2026 billing math (`macos-latest` `$0.062/min` = `10.33×` Linux x64), explain how an independent audit caught matrix `include`-only phantom-job bugs (now covered by `9/9` official GitHub Docs spec tests), share the `20/20` unseen benchmark (`11/11` vuln TP, `0` H/C FP, `0.98 ms` avg), and clearly disclose authorship.

---

## 3. X / LinkedIn Thread

- **Post 1 (attach `assets/demo.gif`):** Most teams catch GitHub Actions cost bombs and pwn-request bugs *after* merging. I built **WorkflowXRay `v0.2.0`** (Apache-2.0, zero uploads): drop `.yml`/`.zip` → clickable DAG + spec-exact Matrix Inspector + 14 security rules + 2026 USD What-If Optimizer + Repo Rollup SARIF 2.1.0. Try it: https://jaimecab.github.io/WorkflowXRay/
- **Post 2 (attach `assets/cost-whatif.png`):** Quick 2026 math check: private repo `macos-latest` is `$0.062/min` (10.33× `ubuntu-latest` `$0.006/min`). One unchecked 24× matrix running 200×/mo at 5 min = **`$1,488/mo`**. Toggle `ubuntu-slim` + gating macOS to `main` + `cancel-in-progress` to see exact savings instantly.
- **Post 3:** Verified against `9/9` official GitHub matrix spec tests (`include`-only = 2 jobs / `$16`, `fruit/animal/banana` = 6 jobs) and `20/20` unseen workflows (`0` H/C FP). Complements `zizmor` & `actionlint`: https://github.com/jaimecab/WorkflowXRay

---

## 4. Likely Objections & Crisp Answers

- **"Why not just use `zizmor` or `actionlint`?"** — Use both! `zizmor` has far deeper Rust taint analysis; `actionlint` validates full expression typing. WorkflowXRay adds visual DAG + spec-exact matrix inspection + 2026 USD What-If savings in zero-install JS.
- **"Why doesn't autofix invent commit SHAs?"** — Static browser tools without a trusted lookup shouldn't fabricate SHAs. WorkflowXRay points you to `pinact run`.
- **"Does `owner/repo` fetch upload private code?"** — No server exists; the browser hits `api.github.com` directly for public repos only (60 req/h unauth limit). Private workflows dropped locally never leave RAM.
