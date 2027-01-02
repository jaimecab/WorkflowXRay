/**
 * WorkflowXRay Independent 20-Workflow Benchmark & Verification Suite
 * Tests 10 vulnerable workflows (GHA-001..GHA-013) + 10 clean hardened patterns,
 * 2026 USD cost math, safe autofix validity, SARIF 2.1.0 output, and CLI exit codes.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yaml from 'js-yaml';
import { analyzeWorkflow, generateAutofix, toSarif, toMarkdownReport } from '../shared/engine.mjs';

const SHA_CHECKOUT = '11bd71901bbe5b1630ceea73d27597364c9af683';
const SHA_NODE = '39370e3970a6d050c480ffad4ff0ed4d3fdee5af';
const SHA_PYTHON = 'a26af69be951a213d495a4c3e4e4022e16d87065';
const SHA_UPLOAD = 'ea165f8d65b6e75b540449e92b4886f43607fa02';

const VULNERABLE_WORKFLOWS = [
  {
    name: 'V01_pwn_request',
    expect: ['GHA-001'],
    yaml: `name: Pwn Request
on: pull_request_target
permissions:
  contents: read
jobs:
  pr:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - run: echo "Unsafe"
`,
  },
  {
    name: 'V02_script_injection_issue_title',
    expect: ['GHA-002'],
    yaml: `name: Issue Title Injection
on: issues
permissions:
  issues: write
jobs:
  label:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - run: echo "Title is \${{ github.event.issue.title }}"
`,
  },
  {
    name: 'V03_write_all_permissions',
    expect: ['GHA-003'],
    yaml: `name: Write All
on: push
permissions: write-all
jobs:
  deploy:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo "deploying"
`,
  },
  {
    name: 'V04_multi_job_top_write',
    expect: ['GHA-003'],
    yaml: `name: Multi Job Top Write
on: push
permissions:
  contents: write
jobs:
  lint:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo "lint"
  release:
    needs: lint
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: echo "release"
`,
  },
  {
    name: 'V05_third_party_unpinned',
    expect: ['GHA-005'],
    yaml: `name: Third Party Floating Tag
on: push
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: some-vendor/security-helper@main
`,
  },
  {
    name: 'V06_self_hosted_pr',
    expect: ['GHA-007'],
    yaml: `name: Self Hosted PR
on: pull_request
permissions:
  contents: read
jobs:
  ci:
    runs-on: self-hosted
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - run: echo "on bare metal"
`,
  },
  {
    name: 'V07_unpinned_container_image',
    expect: ['GHA-009'],
    yaml: `name: Unpinned Container
on: push
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    container: python:latest
    steps:
      - run: python --version
`,
  },
  {
    name: 'V08_unpinned_service_image',
    expect: ['GHA-009'],
    yaml: `name: Unpinned Service
on: push
permissions:
  contents: read
jobs:
  db_test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    services:
      cache:
        image: redis
    steps:
      - run: echo "ok"
`,
  },
  {
    name: 'V09_secret_in_run_and_missing_timeout',
    expect: ['GHA-010', 'GHA-008'],
    yaml: `name: Secret Inline
on: workflow_dispatch
permissions:
  contents: read
jobs:
  notify:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -H "X-Key: \${{ secrets.API_KEY }}" https://api.example.com
`,
  },
  {
    name: 'V10_workflow_run_artifact_poisoning',
    expect: ['GHA-013'],
    yaml: `name: Followup Workflow Run
on:
  workflow_run:
    workflows: ["PR Build"]
    types: [completed]
permissions:
  contents: read
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      pull-requests: write
    steps:
      - uses: actions/download-artifact@${SHA_UPLOAD}
        with:
          name: pr-output
      - run: |
          unzip pr-output.zip -d tmp
          bash tmp/post.sh
`,
  },
];

const CLEAN_WORKFLOWS = [
  {
    name: 'C01_hardened_node',
    yaml: `name: Hardened Node CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - uses: actions/setup-node@${SHA_NODE}
        with:
          node-version: 22
          cache: npm
      - run: npm test
`,
  },
  {
    name: 'C02_single_job_issues_write',
    yaml: `name: Label Issue
on: issues
permissions:
  issues: write
jobs:
  triage:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    env:
      ISSUE_TITLE: \${{ github.event.issue.title }}
    steps:
      - run: printf '%s\\n' "$ISSUE_TITLE"
`,
  },
  {
    name: 'C03_reusable_workflow_call',
    yaml: `name: Reusable Caller
on:
  workflow_dispatch:
permissions:
  contents: read
jobs:
  invoke:
    uses: ./.github/workflows/shared.yml
`,
  },
  {
    name: 'C04_yaml_anchors',
    yaml: `name: YAML Anchors
on: push
permissions:
  contents: read
concurrency:
  group: anchors-\${{ github.ref }}
  cancel-in-progress: true
env: &common_env
  NODE_ENV: test
jobs:
  unit:
    runs-on: ubuntu-slim
    timeout-minutes: 10
    env:
      <<: *common_env
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - run: echo "unit"
`,
  },
  {
    name: 'C05_pinned_container_and_service',
    yaml: `name: Pinned Images
on: push
permissions:
  contents: read
concurrency:
  group: img-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  integration:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    container: node:22.14.0-alpine
    services:
      postgres:
        image: postgres:16.4
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - run: echo "integration"
`,
  },
  {
    name: 'C06_safe_env_secret',
    yaml: `name: Safe Env Secret
on: workflow_dispatch
permissions:
  contents: read
jobs:
  sync:
    runs-on: ubuntu-arm
    timeout-minutes: 10
    steps:
      - name: Call API safely
        env:
          API_TOKEN: \${{ secrets.API_TOKEN }}
        run: |
          curl -H "Authorization: Bearer $API_TOKEN" https://api.example.com
`,
  },
  {
    name: 'C07_matrix_exclude_include',
    yaml: `name: Matrix Exclude Include
on:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: mat-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 15
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
        python: ["3.11", "3.12"]
        exclude:
          - os: windows-latest
            python: "3.11"
        include:
          - os: ubuntu-arm
            python: "3.13"
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - uses: actions/setup-python@${SHA_PYTHON}
        with:
          python-version: \${{ matrix.python }}
          cache: pip
      - run: pytest
`,
  },
  {
    name: 'C08_dynamic_fromjson_matrix',
    yaml: `name: Dynamic Matrix
on: workflow_dispatch
permissions:
  contents: read
jobs:
  fanout:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    strategy:
      matrix: \${{ fromJSON(needs.plan.outputs.matrix) }}
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - run: echo "ok"
`,
  },
  {
    name: 'C09_benign_workflow_run_status',
    yaml: `name: Workflow Run Log
on:
  workflow_run:
    workflows: ["CI"]
    types: [completed]
permissions:
  contents: read
jobs:
  summarize:
    runs-on: ubuntu-slim
    timeout-minutes: 5
    steps:
      - run: echo "Completed status check without downloading artifacts"
`,
  },
  {
    name: 'C10_job_scoped_write',
    yaml: `name: Multi Job Scoped Write
on: push
permissions:
  contents: read
concurrency:
  group: pub-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - uses: actions/upload-artifact@${SHA_UPLOAD}
        with:
          name: dist
          path: dist/
  publish:
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@${SHA_CHECKOUT}
      - run: echo "publishing"
`,
  },
];

let parsedCount = 0;
let vulnHits = 0;
let vulnExpected = 0;
let cleanHighCritFp = 0;
const latencies = [];
const allAnalyses = [];

console.log('=== WorkflowXRay 20-Workflow Unseen Benchmark ===');

for (const wf of VULNERABLE_WORKFLOWS) {
  const res = analyzeWorkflow(wf.yaml, { filePath: `.github/workflows/${wf.name}.yml`, isPublic: false, runsPerMonth: 200, avgMinPerJob: 4 });
  parsedCount++;
  latencies.push(res.parseMs);
  allAnalyses.push(res);
  const foundIds = new Set(res.findings.map((f) => f.id));
  for (const exp of wf.expect) {
    vulnExpected++;
    if (foundIds.has(exp)) vulnHits++;
    else throw new Error(`MISS in ${wf.name}: expected ${exp}, got [${[...foundIds].join(', ')}]`);
  }
  console.log(`PASS VULN  ${wf.name.padEnd(36)} expected=[${wf.expect.join(',')}] got=[${[...foundIds].join(',')}] (${res.parseMs}ms)`);
}

for (const wf of CLEAN_WORKFLOWS) {
  const res = analyzeWorkflow(wf.yaml, { filePath: `.github/workflows/${wf.name}.yml`, isPublic: false, runsPerMonth: 200, avgMinPerJob: 4 });
  parsedCount++;
  latencies.push(res.parseMs);
  allAnalyses.push(res);
  const highCrit = res.findings.filter((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH');
  if (highCrit.length > 0) {
    cleanHighCritFp += highCrit.length;
    console.log(`FAIL CLEAN ${wf.name.padEnd(36)} unexpected H/C: ${highCrit.map((f) => `${f.id}:${f.title}`).join('; ')}`);
  } else {
    console.log(`PASS CLEAN ${wf.name.padEnd(36)} H/C=0 (M=${res.counts.MEDIUM} L=${res.counts.LOW}) (${res.parseMs}ms)`);
  }
}

assert.equal(parsedCount, 20, 'Must parse all 20 workflows');
assert.equal(vulnHits, vulnExpected, 'All expected vulnerable rules must match');
assert.equal(cleanHighCritFp, 0, `Expected 0 High/Critical false positives on clean workflows, got ${cleanHighCritFp}`);

// Verify exact 2026 USD cost math on macOS 24x matrix (24 * 5m * $0.062 * 200 = $1,488.00/mo)
const costBombYaml = `name: Cost Bomb
on: push
permissions:
  contents: read
jobs:
  mac:
    runs-on: macos-latest
    timeout-minutes: 10
    strategy:
      matrix:
        node: [18, 20, 22, 24]
        cfg: [a, b, c, d, e, f]
    steps:
      - run: echo "hi"
`;
const costRes = analyzeWorkflow(costBombYaml, { isPublic: false, runsPerMonth: 200, avgMinPerJob: 5 });
assert.equal(costRes.totalJobsPerRun, 24);
assert.equal(costRes.monthlyCostUsd, 1488.0);
const costPub = analyzeWorkflow(costBombYaml, { isPublic: true, runsPerMonth: 200, avgMinPerJob: 5 });
assert.equal(costPub.monthlyCostUsd, 0.0);

// Verify matrix exclude/include exact count: (2*2 - 1) + 1 = 4 combos
const matRes = analyzeWorkflow(CLEAN_WORKFLOWS[6].yaml, { isPublic: false });
assert.equal(matRes.totalJobsPerRun, 4);

// Verify safe autofix produces valid YAML and never invents 40-char SHAs
const v9Fix = generateAutofix(VULNERABLE_WORKFLOWS[8].yaml, analyzeWorkflow(VULNERABLE_WORKFLOWS[8].yaml));
assert.ok(v9Fix.changes.length >= 2, 'Autofix should emit changes for V09');
const reparsed = yaml.load(v9Fix.fixedYaml);
assert.ok(reparsed && typeof reparsed === 'object', 'Autofix output must remain valid YAML');
assert.equal(reparsed.permissions?.contents, 'read');
assert.equal(reparsed.jobs?.notify?.['timeout-minutes'], 20);

const v5Fix = generateAutofix(VULNERABLE_WORKFLOWS[4].yaml, analyzeWorkflow(VULNERABLE_WORKFLOWS[4].yaml));
assert.ok(!/@[0-9a-f]{40}/i.test(v5Fix.fixedYaml), 'Autofix must NEVER invent commit SHAs');
assert.ok(v5Fix.manualActions.some((a) => a.includes('pinact')), 'Autofix must recommend pinact run');

// Verify SARIF 2.1.0 & Markdown report generation
const sarif = toSarif(allAnalyses);
assert.equal(sarif.version, '2.1.0');
assert.ok(Array.isArray(sarif.runs[0].tool.driver.rules) && sarif.runs[0].tool.driver.rules.length >= 10);
assert.ok(sarif.runs[0].results.length > 0);
const md = toMarkdownReport(allAnalyses[0]);
assert.ok(md.includes('WorkflowXRay Audit') && md.includes('zizmor'));

// Verify CLI exit codes (0 clean, 2 vulnerable) + --sarif output
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wxray-cli-'));
const cleanPath = path.join(tmpDir, 'clean.yml');
const vulnPath = path.join(tmpDir, 'vuln.yml');
const sarifPath = path.join(tmpDir, 'out.sarif');
fs.writeFileSync(cleanPath, CLEAN_WORKFLOWS[0].yaml, 'utf8');
fs.writeFileSync(vulnPath, VULNERABLE_WORKFLOWS[0].yaml, 'utf8');

execFileSync(process.execPath, ['cli/workflowxray.mjs', 'check', cleanPath, '--public', '--quiet'], {
  cwd: path.resolve('.'),
  stdio: 'pipe',
});
let vulnExit = 0;
try {
  execFileSync(process.execPath, ['cli/workflowxray.mjs', 'check', vulnPath, '--sarif', sarifPath, '--quiet'], {
    cwd: path.resolve('.'),
    stdio: 'pipe',
  });
} catch (err) {
  vulnExit = err.status;
}
assert.equal(vulnExit, 2, 'CLI must exit 2 on HIGH/CRITICAL findings');
const sarifDisk = JSON.parse(fs.readFileSync(sarifPath, 'utf8'));
assert.equal(sarifDisk.version, '2.1.0');
fs.rmSync(tmpDir, { recursive: true, force: true });

const avgMs = (latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2);
console.log(`\nSUMMARY: 20/20 parsed | vuln_TP=${vulnHits}/${vulnExpected} (100.0%) | clean_HighCrit_FP=${cleanHighCritFp} | avg_parse=${avgMs}ms | cost_math=PASS | autofix=PASS | SARIF=2.1.0 | CLI_exit=(0,2)`);

import { PRESETS } from '../shared/presets.mjs';
const demo = PRESETS.find(p => p.id === 'macos-cost-bomb');
const missingCache = yamlText => analyzeWorkflow(yamlText, demo).findings
  .filter(f => f.id === 'GHA-011').map(f => f.job);
assert.deepEqual(missingCache(demo.yaml), []);
const uncached = demo.yaml.replace(/ +cache: npm\s+(- run: npm run build)/, '      $1');
assert.deepEqual(missingCache(uncached), ['desktop_matrix']);
assert.deepEqual(missingCache(uncached.replace('- run: npm run build',
  '- uses: actions/cache/restore@v4\n        with: {path: ~/.npm, key: deps}\n      - run: npm run build')), []);
