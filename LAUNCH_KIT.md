# WorkflowXRay — Distribution & Launch Kit

Prepared for **Week 1** of the staggered launch calendar. Review manually before posting — never post automated spam.

## Core Positioning

> **One-liner:** Drop any GitHub Actions YAML/ZIP to see its execution DAG, 14 security/reliability risks, exact 2026 USD cost simulation, safe autofix diff, and SARIF 2.1.0 export — 100% locally in your browser.

**Live Demo:** https://jaimecab.github.io/WorkflowXRay/
**Repo:** https://github.com/jaimecab/WorkflowXRay

---

## 1. Show HN (Hacker News)

**Title Options:**
1. `Show HN: WorkflowXRay – Client-side GitHub Actions DAG, 14-rule audit & 2026 cost sim`
2. `Show HN: Audit GitHub Actions workflows, DAGs, and 2026 USD costs locally in the browser`
3. `Show HN: WorkflowXRay – Zero-install GHA triage that complements zizmor and actionlint`

**Opening Comment:**
> Hi HN — I built WorkflowXRay (Apache-2.0) to make first-pass GitHub Actions triage instant without uploading private workflows or installing Go/Rust/Python toolchains.
>
> Live (100% browser-local): https://jaimecab.github.io/WorkflowXRay/
> Source + Node CLI: https://github.com/jaimecab/WorkflowXRay
>
> What it does:
> - Parses YAML via `js-yaml` into an interactive SVG DAG with `needs:` edges colored by max severity and matrix cardinality (`×N`, `include`/`exclude`, `fromJSON()`).
> - Runs 14 deterministic rules (`GHA-001`–`GHA-014`): pwn-request, script injection, `workflow_run` artifact poisoning, broad write scopes, unpinned actions/containers, self-hosted PR exposure, inline secrets, missing timeouts/caching/concurrency.
> - Models **2026 official GitHub Actions per-minute USD rates** (`ubuntu-slim` $0.002, `ubuntu-arm` $0.005, `ubuntu-latest` $0.006, `windows-latest` $0.010, `macos-latest` $0.062; public = $0.00) with Free ($12) / Team ($18) / Enterprise ($300) pool coverage.
> - Generates a safe autofix diff (never fabricates 40-char SHAs — points to `pinact run`) and exports SARIF 2.1.0 + PR Markdown.
>
> Honest framing: this does **not** replace `zizmor`'s deep taint analysis or `actionlint`'s expression type-checking — it complements them with a visual DAG + cost simulator + zero-install triage loop. Feedback and false-positive edge cases very welcome!

---

## 2. Reddit (`r/devops`, `r/github`, `r/selfhosted` — observe self-promo rules)

**`r/devops` Title:** `Built a 100% client-side GitHub Actions DAG + 2026 USD cost simulator + 14-rule audit (Apache-2.0)`
**Body focus:** Emphasize the 2026 billing math (`macos-latest` at `$0.062/min` = `10.33×` Linux x64; a 24-job matrix × 5 min × 200 runs/mo = `$1,488/mo` in private repos), share the exact 20-workflow benchmark table (`20/20 parsed`, `11/11` vuln recall, `0` High/Critical FP, `0.42 ms` avg), and clearly disclose affiliation as the author.

---

## 3. X / LinkedIn Short Thread

- **Post 1 (attach `assets/demo.gif`):** Most teams catch GitHub Actions cost bombs and pwn-request bugs *after* merging. I built **WorkflowXRay** (Apache-2.0, zero uploads): drop `.yml`/`.zip` → interactive DAG + 14 security rules + 2026 USD cost simulator + safe autofix diff + SARIF 2.1.0. Try it: https://jaimecab.github.io/WorkflowXRay/
- **Post 2 (attach `assets/hero-demo.png`):** Quick 2026 math check: private repo `macos-latest` is `$0.062/min` (10.33× `ubuntu-latest` `$0.006/min`). One unchecked 24× matrix running 200×/mo at 5 min = **`$1,488/mo`**. Public repos remain `$0.00/min`.
- **Post 3:** Doesn't invent fake SHAs (recommends `pinact run`), runs offline in 0.42 ms/workflow, and complements `zizmor` & `actionlint`. Source + CLI: https://github.com/jaimecab/WorkflowXRay

---

## 4. Likely Objections & Crisp Answers

- **"Why not just use `zizmor` or `actionlint`?"** — Use both! `zizmor` has far deeper Rust taint analysis; `actionlint` validates full expression typing. WorkflowXRay adds visual DAG + matrix expansion + 2026 USD cost math + safe diff in zero-install JS.
- **"Does `owner/repo` fetch send my private workflows anywhere?"** — No server exists; the browser calls `api.github.com` directly for public repos only (60 req/h unauth limit). Private workflows are dropped locally via `FileReader`/`fflate` and never leave RAM.
- **"Why doesn't autofix pin commit SHAs automatically?"** — Static browser tools without a trusted GitHub lookup shouldn't fabricate SHAs. WorkflowXRay explicitly tells you to run `pinact run`.
