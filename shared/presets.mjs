/**
 * Curated realistic GitHub Actions presets for WorkflowXRay.
 */
export const PRESETS = [
  {
    id: 'vulnerable-release',
    label: 'Vulnerable Release + Pwn-Request',
    filePath: '.github/workflows/release-pr.yml',
    isPublic: false,
    runsPerMonth: 250,
    avgMinPerJob: 4,
    yaml: `name: PR Triage & Release Preview
on:
  pull_request_target:
    types: [opened, synchronize]
  workflow_run:
    workflows: ["CI"]
    types: [completed]

permissions: write-all

jobs:
  triage:
    name: Triage PR Metadata
    runs-on: ubuntu-latest
    steps:
      - name: Checkout untrusted fork head
        uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - name: Echo PR title
        run: |
          echo "Reviewing: \${{ github.event.pull_request.title }}"
      - name: Run third-party labeler
        uses: acme-tools/auto-labeler@main

  build_preview:
    name: Build Preview Container
    needs: triage
    runs-on: self-hosted
    container: node:latest
    steps:
      - name: Build and test
        run: npm run build && npm test
      - name: Deploy preview
        run: |
          curl -H "Authorization: Bearer \${{ secrets.PREVIEW_TOKEN }}" https://preview.example.com/hook

  publish_artifacts:
    name: Publish Upstream Artifact
    needs: build_preview
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - name: Download artifact from workflow_run
        uses: actions/download-artifact@v4
      - name: Extract and publish
        run: |
          unzip dist.zip -d out
          bash out/deploy.sh
`,
  },
  {
    id: 'macos-cost-bomb',
    label: 'macOS Matrix Cost Bomb',
    filePath: '.github/workflows/cross-platform.yml',
    isPublic: false,
    runsPerMonth: 200,
    avgMinPerJob: 5,
    yaml: `name: Cross-Platform Desktop Matrix
on:
  push:
    branches: [main, develop]
  pull_request:

permissions:
  contents: read

jobs:
  lint:
    name: Lint & Typecheck
    runs-on: ubuntu-slim
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af
        with:
          node-version: 22
          cache: npm
      - run: npm ci && npm test

  desktop_matrix:
    name: Build Native Binaries
    needs: lint
    runs-on: \${{ matrix.os }}
    timeout-minutes: 30
    strategy:
      fail-fast: false
      matrix:
        os: [macos-latest, windows-latest, ubuntu-latest]
        node: [18, 20, 22, 24]
        arch: [x64, arm64]
        exclude:
          - os: ubuntu-latest
            arch: arm64
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af
        with:
          node-version: \${{ matrix.node }}
          cache: npm
      - run: npm run build

  package_release:
    name: Sign & Bundle
    needs: desktop_matrix
    runs-on: macos-latest
    steps:
      - run: echo "Bundle artifacts"
`,
  },
  {
    id: 'monorepo-ci',
    label: 'Multi-Stage Monorepo CI',
    filePath: '.github/workflows/monorepo.yml',
    isPublic: false,
    runsPerMonth: 350,
    avgMinPerJob: 3,
    yaml: `name: Monorepo CI Pipeline
on:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  detect_changes:
    name: Detect Affected Packages
    runs-on: ubuntu-slim
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - run: echo "Detecting diffs"

  api_tests:
    name: API Service Tests
    needs: detect_changes
    runs-on: ubuntu-latest
    timeout-minutes: 15
    services:
      postgres:
        image: postgres:16.4
      redis:
        image: redis:latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/setup-python@a26af69be951a213d495a4c3e4e4022e16d87065
        with:
          python-version: "3.12"
          cache: pip
      - run: pytest

  web_build:
    name: Web Frontend Build
    needs: detect_changes
    runs-on: ubuntu-arm
    timeout-minutes: 12
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af
        with:
          node-version: 22
          cache: npm
      - run: npm run build

  e2e:
    name: Playwright E2E
    needs: [api_tests, web_build]
    runs-on: ubuntu-latest
    timeout-minutes: 25
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - run: npx playwright test

  deploy_staging:
    name: Deploy Staging
    needs: e2e
    uses: ./.github/workflows/deploy-reusable.yml
`,
  },
  {
    id: 'hardened-reference',
    label: 'Hardened Reference CI',
    filePath: '.github/workflows/ci-hardened.yml',
    isPublic: true,
    runsPerMonth: 200,
    avgMinPerJob: 3,
    yaml: `name: Hardened Reference CI
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    name: Unit Tests (SHA-Pinned)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/setup-node@39370e3970a6d050c480ffad4ff0ed4d3fdee5af
        with:
          node-version: "22"
          cache: npm
      - run: npm ci && npm test

  security_scan:
    name: Static Audit
    needs: test
    runs-on: ubuntu-slim
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02
        with:
          name: audit-report
          path: report.sarif
`,
  },
];
