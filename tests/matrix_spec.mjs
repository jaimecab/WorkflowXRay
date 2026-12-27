/**
 * Official GitHub Actions `strategy.matrix` Specification Tests
 * Covers all Codex-reproduced bugs plus official GitHub Docs edge cases.
 */
import assert from 'node:assert/strict';
import { expandMatrix, analyzeWorkflow } from '../shared/engine.mjs';

// 1) Codex bug #1: include-only matrix MUST return 2 jobs (no phantom `{}` job!)
const incOnly = expandMatrix({
  matrix: {
    include: [
      { os: 'ubuntu-latest', node: 22 },
      { os: 'windows-latest', node: 22 },
    ],
  },
});
assert.equal(incOnly.count, 2, `Expected 2 jobs for include-only matrix, got ${incOnly.count}`);
assert.deepEqual(incOnly.combos, [
  { os: 'ubuntu-latest', node: 22 },
  { os: 'windows-latest', node: 22 },
]);
assert.deepEqual(incOnly.provenance, ['include-only', 'include-only']);

// 2) Codex bug #2: Official GitHub Actions Docs example (fruit, animal, color, shape, banana)
// Source: https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/running-variations-of-jobs-in-a-workflow
const officialDocs = expandMatrix({
  matrix: {
    fruit: ['apple', 'pear'],
    animal: ['cat', 'dog'],
    include: [
      { color: 'green' },
      { color: 'pink', animal: 'cat' },
      { fruit: 'apple', shape: 'circle' },
      { fruit: 'banana' },
      { fruit: 'banana', animal: 'cat' },
    ],
  },
});
assert.equal(officialDocs.count, 6, `Expected 6 jobs for official docs example, got ${officialDocs.count}`);
assert.deepEqual(officialDocs.combos, [
  { fruit: 'apple', animal: 'cat', color: 'pink', shape: 'circle' },
  { fruit: 'apple', animal: 'dog', color: 'green', shape: 'circle' },
  { fruit: 'pear', animal: 'cat', color: 'pink' },
  { fruit: 'pear', animal: 'dog', color: 'green' },
  { fruit: 'banana' },
  { fruit: 'banana', animal: 'cat' },
]);

// 3) Codex bug #3: Equivalent Ubuntu + Windows workflows MUST produce identical $16.00/mo cost
// 200 runs/mo * 5 min * ($0.006 + $0.010) = 200 * 5 * $0.016 = $16.00
const wfBase = `name: Base Matrix
on: push
permissions:
  contents: read
concurrency:
  group: base-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 10
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
    steps:
      - run: echo ok
`;
const wfIncOnly = `name: Include Only Matrix
on: push
permissions:
  contents: read
concurrency:
  group: inc-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: \${{ matrix.os }}
    timeout-minutes: 10
    strategy:
      matrix:
        include:
          - os: ubuntu-latest
          - os: windows-latest
    steps:
      - run: echo ok
`;
const rBase = analyzeWorkflow(wfBase, { isPublic: false, runsPerMonth: 200, avgMinPerJob: 5 });
const rInc = analyzeWorkflow(wfIncOnly, { isPublic: false, runsPerMonth: 200, avgMinPerJob: 5 });
assert.equal(rBase.totalJobsPerRun, 2);
assert.equal(rInc.totalJobsPerRun, 2);
assert.equal(rBase.monthlyCostUsd, 16.0);
assert.equal(rInc.monthlyCostUsd, 16.0);

// 4) Exclude + re-add via include
const exclReadd = expandMatrix({
  matrix: {
    os: ['ubuntu-latest', 'macos-latest'],
    node: [20, 22],
    exclude: [{ os: 'macos-latest', node: 20 }],
    include: [{ os: 'macos-latest', node: 20, experimental: true }],
  },
});
assert.equal(exclReadd.count, 4);
assert.deepEqual(exclReadd.combos[3], { os: 'macos-latest', node: 20, experimental: true });
assert.equal(exclReadd.provenance[3], 'include-only');

// 5) Exclude removes ALL base combos, include adds standalone job
const exclAll = expandMatrix({
  matrix: {
    os: ['ubuntu-latest'],
    exclude: [{ os: 'ubuntu-latest' }],
    include: [{ os: 'ubuntu-arm', custom: 1 }],
  },
});
assert.equal(exclAll.count, 1);
assert.deepEqual(exclAll.combos, [{ os: 'ubuntu-arm', custom: 1 }]);

// 6) Exclude removes ALL base combos with NO include -> 0 jobs
const emptyMat = expandMatrix({
  matrix: {
    os: ['ubuntu-latest'],
    exclude: [{ os: 'ubuntu-latest' }],
  },
});
assert.equal(emptyMat.count, 0);
assert.deepEqual(emptyMat.combos, []);

// 7) Array runs-on with matrix interpolation
const wfArrRunner = `name: Array Runner
on: push
permissions:
  contents: read
jobs:
  build:
    runs-on: [self-hosted, "\${{ matrix.os }}"]
    timeout-minutes: 10
    strategy:
      matrix:
        include:
          - os: linux
          - os: macos
    steps:
      - run: echo hi
`;
const rArr = analyzeWorkflow(wfArrRunner, { isPublic: false, runsPerMonth: 100, avgMinPerJob: 5 });
assert.equal(rArr.totalJobsPerRun, 2);
assert.equal(rArr.monthlyCostUsd, 0.0, 'self-hosted array runners must cost $0.00');
assert.equal(rArr.jobs[0].expandedJobs[0].runnerLabel, 'self-hosted');

// 8) >256 matrix limit detection
const over256 = expandMatrix({
  matrix: {
    a: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    b: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  },
});
assert.equal(over256.exceedsGitHubLimit, true);
assert.equal(over256.count, 256);
assert.equal(over256.totalBeforeCap, 272);

// 9) Non-string object/boolean values preserved via deepEqual
const typedMat = expandMatrix({
  matrix: {
    flag: [true, false],
    exclude: [{ flag: 'true' }], // string 'true' != boolean true
    include: [{ flag: true, extra: 'yes' }],
  },
});
assert.equal(typedMat.count, 2, 'Boolean true must NOT equal string "true"');
assert.deepEqual(typedMat.combos[0], { flag: true, extra: 'yes' });

// 10) Codex bug: Nested object matrix with runs-on: ${{ matrix.target.os }}
// Equivalent Ubuntu + Windows at 200 runs/mo * 5 min MUST produce $16.00 (NOT $12.00!)
const wfNested = `name: Nested Target Matrix
on: push
permissions:
  contents: read
concurrency:
  group: nested-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: \${{ matrix.target.os }}
    timeout-minutes: 10
    strategy:
      matrix:
        target:
          - os: ubuntu-latest
            arch: x64
          - os: windows-latest
            arch: x64
    steps:
      - run: echo ok
`;
const rNested = analyzeWorkflow(wfNested, { isPublic: false, runsPerMonth: 200, avgMinPerJob: 5 });
assert.equal(rNested.totalJobsPerRun, 2);
assert.equal(rNested.monthlyCostUsd, 16.0, `Expected $16.00 for nested target.os, got $${rNested.monthlyCostUsd}`);
assert.equal(rNested.jobs[0].expandedJobs[0].runnerLabel, 'Linux x64');
assert.equal(rNested.jobs[0].expandedJobs[1].runnerLabel, 'Windows');

// 11) Bracket access & deeply nested matrix path (matrix['target']['os'] & matrix.env.runner.os)
const wfBracket = `name: Bracket Access Matrix
on: push
permissions:
  contents: read
concurrency:
  group: bracket-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  bracket:
    runs-on: \${{ matrix['target']['os'] }}
    timeout-minutes: 10
    strategy:
      matrix:
        target:
          - os: ubuntu-latest
          - os: windows-latest
    steps:
      - run: echo ok
  deep:
    runs-on: \${{ matrix.env.runner.os }}
    timeout-minutes: 10
    strategy:
      matrix:
        env:
          - runner:
              os: macos-latest
    steps:
      - run: echo ok
`;
const rBracket = analyzeWorkflow(wfBracket, { isPublic: false, runsPerMonth: 200, avgMinPerJob: 5 });
// $16 (ubuntu + windows) + $62 (macos: 200 * 5 * 0.062) = $78.00
assert.equal(rBracket.monthlyCostUsd, 78.0, `Expected $78.00 for bracket + deep nested paths, got $${rBracket.monthlyCostUsd}`);

console.log('MATRIX_SPEC_ALL_PASSED (11/11 official GitHub Actions matrix tests incl. nested paths)');
