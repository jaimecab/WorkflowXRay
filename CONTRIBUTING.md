# Contributing to WorkflowXRay

Thanks for helping make GitHub Actions workflows safer, faster, and more transparent.

## Local Setup

```bash
git clone https://github.com/jaimecab/WorkflowXRay.git
cd WorkflowXRay
npm install
node tests/benchmark_20.mjs

cd web
npm install
npm run dev
```

## Design Principles

1. **Zero invented security facts.** Never fabricate commit SHAs in autofix output — point maintainers to `pinact run` or Renovate/Dependabot instead.
2. **Honest 2026 pricing.** All runner cost math follows official GitHub Actions per-minute USD rates (`public = $0.00/min`, per-job ceil-minute rounding).
3. **Low false-positive bar.** Every new rule added to `shared/engine.mjs` must include both a vulnerable fixture and a benign/hardened counterpart in `tests/benchmark_20.mjs` with zero High/Critical false positives.
4. **Local-first by default.** Workflow YAML parsing, DAG rendering, cost calculation, and SARIF export run entirely client-side with zero uploads.

## Pull Request Checklist

- `node tests/benchmark_20.mjs` exits `0`.
- `npm --prefix web run build` builds cleanly into `docs/` with zero TypeScript errors.
- New rules follow IDs `GHA-0XX` and include clear `fixHint` + `RULE_CATALOG` entries.
