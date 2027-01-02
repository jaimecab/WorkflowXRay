/**
 * WorkflowXRay Core Engine
 * Deterministic GitHub Actions parser, matrix expander, 14-rule security & reliability
 * auditor (GHA-001..GHA-014), 2026 USD cost estimator, safe autofix diff generator,
 * SARIF 2.1.0 exporter, and Markdown PR summary exporter.
 *
 * License: Apache-2.0
 */
import yaml from 'js-yaml';
import pkg from '../package.json' with { type: 'json' };

export const WORKFLOWXRAY_VERSION = pkg.version;

// Official 2026 GitHub Actions per-minute USD rates (public repositories = $0.00/min).
// Source: GitHub Docs — About billing for GitHub Actions (2026 USD per-minute pricing).
export const RUNNER_RATES_2026_USD = {
  'ubuntu-slim': 0.002,
  'ubuntu-arm': 0.005,
  'ubuntu-latest': 0.006,
  'windows-latest': 0.010,
  'macos-latest': 0.062,
  'self-hosted': 0.0,
};

export const MONTHLY_POOLS_USD = {
  free: 12,
  team: 18,
  enterprise: 300,
};

export const RULE_CATALOG = {
  'GHA-001': {
    id: 'GHA-001',
    severity: 'CRITICAL',
    category: 'Security',
    name: 'Pwn-Request checkout of untrusted PR head',
    short: 'pull_request_target checks out untrusted fork code, exposing secrets and write tokens.',
  },
  'GHA-002': {
    id: 'GHA-002',
    severity: 'CRITICAL',
    category: 'Security',
    name: 'Shell script injection via untrusted GitHub expression',
    short: 'Untrusted github.event.* data interpolated directly inside run: enables shell injection.',
  },
  'GHA-003': {
    id: 'GHA-003',
    severity: 'HIGH',
    category: 'Security',
    name: 'Overly broad write permissions',
    short: 'write-all or multi-job top-level write permissions widen blast radius across jobs.',
  },
  'GHA-004': {
    id: 'GHA-004',
    severity: 'MEDIUM',
    category: 'Security',
    name: 'Missing explicit permissions block',
    short: 'Omitting permissions: inherits default repository token scopes (often read-write on legacy repos).',
  },
  'GHA-005': {
    id: 'GHA-005',
    severity: 'HIGH',
    category: 'Supply Chain',
    name: 'Third-party action not pinned to commit SHA',
    short: 'Floating tags or branches on third-party actions can be silently repointed.',
  },
  'GHA-006': {
    id: 'GHA-006',
    severity: 'MEDIUM',
    category: 'Supply Chain',
    name: 'Official action uses floating tag',
    short: 'Consider pinning actions/* or github/* references to verified 40-char commit SHAs.',
  },
  'GHA-007': {
    id: 'GHA-007',
    severity: 'HIGH',
    category: 'Security',
    name: 'Self-hosted runner exposed to PR trigger',
    short: 'Fork pull requests can execute arbitrary commands on persistent self-hosted machines.',
  },
  'GHA-008': {
    id: 'GHA-008',
    severity: 'MEDIUM',
    category: 'Cost & Reliability',
    name: 'Missing timeout-minutes on job',
    short: 'Default job timeout is 360 minutes; hung steps can exhaust monthly runner budgets.',
  },
  'GHA-009': {
    id: 'GHA-009',
    severity: 'HIGH',
    category: 'Supply Chain',
    name: 'Unpinned container or service image',
    short: 'Floating :latest or untagged images reduce reproducibility and increase supply-chain risk.',
  },
  'GHA-010': {
    id: 'GHA-010',
    severity: 'MEDIUM',
    category: 'Security',
    name: 'Secret interpolated directly inside run: block',
    short: 'Pass secrets via step env: variables instead of embedding ${{ secrets.* }} in shell text.',
  },
  'GHA-011': {
    id: 'GHA-011',
    severity: 'LOW',
    category: 'Cost & Reliability',
    name: 'Build/test job has no dependency cache detected',
    short: 'Enabling dependency caching reduces repeated installs and billable runner minutes.',
  },
  'GHA-012': {
    id: 'GHA-012',
    severity: 'MEDIUM',
    category: 'Cost & Reliability',
    name: 'Heavy or dynamic matrix expansion',
    short: 'Large matrices (or macOS matrices) multiply per-minute runner billing rapidly.',
  },
  'GHA-013': {
    id: 'GHA-013',
    severity: 'HIGH',
    category: 'Security',
    name: 'workflow_run artifact poisoning risk',
    short: 'Downloading artifacts in a privileged workflow_run job can execute untrusted fork payloads.',
  },
  'GHA-014': {
    id: 'GHA-014',
    severity: 'LOW',
    category: 'Cost & Reliability',
    name: 'Missing concurrency cancel-in-progress guard',
    short: 'Rapid pushes to the same PR/branch waste runner minutes running superseded builds.',
  },
};

const SHA40_RE = /@[0-9a-f]{40}$/i;
const UNTRUSTED_EXPR_RE =
  /\$\{\{\s*github\.event\.(?:issue\.title|issue\.body|pull_request\.title|pull_request\.body|pull_request\.head\.ref|pull_request\.head\.label|comment\.body|discussion\.title|discussion\.body|review\.body|review_comment\.body|commits\[[^\]]*\]\.message|head_commit\.message|workflow_run\.head_branch|workflow_run\.display_title)\s*\}\}/i;
const UNTRUSTED_EXPR_GLOBAL_RE = new RegExp(UNTRUSTED_EXPR_RE.source, 'gi');
const SECRET_IN_RUN_RE = /\$\{\{\s*secrets\.([A-Za-z0-9_]+)\s*\}\}/g;
const REF_HEAD_CHECKOUT_RE = /github\.event\.pull_request\.head\.(sha|ref)|refs\/pull\//i;
const MAX_YAML_BYTES = 512 * 1024;

function isUnpinnedContainerImage(imageRaw) {
  const img = String(imageRaw || '').trim();
  if (!img) return false;
  if (img.includes('@sha256:')) return false;
  // Separate host:port prefix if present before checking tag
  const lastSlash = img.lastIndexOf('/');
  const lastColon = img.lastIndexOf(':');
  if (lastColon <= lastSlash) return true; // no tag at all
  const tag = img.slice(lastColon + 1).toLowerCase();
  if (tag === 'latest' || tag === 'edge' || tag === 'nightly' || tag === 'canary') return true;
  if (/^\d+$/.test(tag)) return true; // single floating major tag like node:20 or postgres:16
  return false;
}
const HIGH_RISK_SCOPES = new Set(['contents', 'packages', 'id-token', 'security-events', 'actions', 'deployments']);

export function classifyRunner(runsOnRaw) {
  const s = Array.isArray(runsOnRaw)
    ? runsOnRaw.join(' ').toLowerCase()
    : String(runsOnRaw ?? 'ubuntu-latest').toLowerCase();
  if (s.includes('self-hosted')) return { key: 'self-hosted', label: 'self-hosted', rate: 0 };
  if (s.includes('macos') || s.includes('mac-')) {
    return { key: 'macos-latest', label: 'macOS', rate: RUNNER_RATES_2026_USD['macos-latest'] };
  }
  if (s.includes('windows')) {
    return { key: 'windows-latest', label: 'Windows', rate: RUNNER_RATES_2026_USD['windows-latest'] };
  }
  if (s.includes('ubuntu-slim')) {
    return { key: 'ubuntu-slim', label: 'Linux slim', rate: RUNNER_RATES_2026_USD['ubuntu-slim'] };
  }
  if (s.includes('arm') || s.includes('ubuntu-24.04-arm') || s.includes('ubuntu-22.04-arm')) {
    return { key: 'ubuntu-arm', label: 'Linux arm64', rate: RUNNER_RATES_2026_USD['ubuntu-arm'] };
  }
  return { key: 'ubuntu-latest', label: 'Linux x64', rate: RUNNER_RATES_2026_USD['ubuntu-latest'] };
}

export function normalizeTriggers(onField) {
  if (!onField) return [];
  if (typeof onField === 'string') return [onField];
  if (Array.isArray(onField)) return onField.map(String);
  if (typeof onField === 'object') return Object.keys(onField);
  return [];
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}

export function expandMatrix(strategy) {
  if (!strategy || !strategy.matrix) {
    return {
      combos: [{}],
      provenance: ['default'],
      dynamic: false,
      count: 1,
      truncated: false,
      exceedsGitHubLimit: false,
      totalBeforeCap: 1,
    };
  }
  const mat = strategy.matrix;
  if (typeof mat === 'string' && mat.toLowerCase().includes('fromjson')) {
    return {
      combos: [{}],
      provenance: ['dynamic'],
      dynamic: true,
      count: 1,
      truncated: false,
      exceedsGitHubLimit: false,
      totalBeforeCap: 1,
    };
  }
  if (typeof mat !== 'object' || Array.isArray(mat)) {
    return {
      combos: [{}],
      provenance: ['default'],
      dynamic: false,
      count: 1,
      truncated: false,
      exceedsGitHubLimit: false,
      totalBeforeCap: 1,
    };
  }

  const includes = Array.isArray(mat.include) ? mat.include.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
  const excludes = Array.isArray(mat.exclude) ? mat.exclude.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
  const baseKeys = Object.keys(mat).filter((k) => k !== 'include' && k !== 'exclude');
  const baseKeySet = new Set(baseKeys);
  const GITHUB_MAX_MATRIX_JOBS = 256;

  let dynamic = false;
  const staticBaseKeys = [];
  for (const k of baseKeys) {
    const vals = mat[k];
    if (typeof vals === 'string' && vals.toLowerCase().includes('fromjson')) {
      dynamic = true;
      continue;
    }
    if (Array.isArray(vals) && vals.length > 0) {
      staticBaseKeys.push(k);
    }
  }

  if (staticBaseKeys.length === 0 && includes.length === 0) {
    return {
      combos: [{}],
      provenance: [dynamic ? 'dynamic' : 'default'],
      dynamic,
      count: 1,
      truncated: false,
      exceedsGitHubLimit: false,
      totalBeforeCap: 1,
    };
  }

  // Step 1: Build Cartesian product ONLY when static base dimensions exist.
  // For include-only matrices, baseCombos MUST be empty (no phantom `{}` job!).
  let baseCombos = [];
  let totalBeforeCap = 0;
  let truncated = false;

  if (staticBaseKeys.length > 0) {
    totalBeforeCap = staticBaseKeys.reduce((acc, k) => acc * mat[k].length, 1);
    baseCombos = [{}];
    for (const k of staticBaseKeys) {
      const vals = mat[k];
      const next = [];
      for (const c of baseCombos) {
        for (const v of vals) {
          next.push({ ...c, [k]: v });
          if (next.length > GITHUB_MAX_MATRIX_JOBS * 4) {
            truncated = true;
            break;
          }
        }
        if (truncated) break;
      }
      baseCombos = next;
      if (truncated) break;
    }
  }

  // Step 2: Apply `exclude` FIRST against baseCombos using deep equality.
  if (excludes.length > 0 && baseCombos.length > 0) {
    baseCombos = baseCombos.filter(
      (c) => !excludes.some((ex) => {
        const exKeys = Object.keys(ex);
        if (exKeys.length === 0) return false;
        return exKeys.every((ek) => Object.prototype.hasOwnProperty.call(c, ek) && deepEqual(c[ek], ex[ek]));
      })
    );
  }

  const baseProvenance = baseCombos.map(() => 'base');
  const extraCombos = [];
  const extraProvenance = [];

  // Step 3: Official GitHub Actions `include` semantics:
  // - Match ONLY against `baseCombos` (never against previously appended `extraCombos`).
  // - An `include` matches a base combo if every key present in `include` that belongs to `baseKeySet`
  //   deep-equals that base combo's value. (If `include` has zero base keys, it matches ALL base combos.)
  // - If >=1 base combo matches: merge added keys onto each match without overwriting original base keys.
  // - If 0 base combos match (or baseCombos is empty): append as a brand-new standalone combo.
  for (const inc of includes) {
    const incKeys = Object.keys(inc);
    let matchedCount = 0;
    if (baseCombos.length > 0) {
      for (let i = 0; i < baseCombos.length; i++) {
        const c = baseCombos[i];
        const matches = incKeys.every((k) => !baseKeySet.has(k) || deepEqual(c[k], inc[k]));
        if (matches) {
          const merged = { ...c };
          for (const k of incKeys) {
            if (!baseKeySet.has(k)) {
              merged[k] = inc[k];
            }
          }
          baseCombos[i] = merged;
          baseProvenance[i] = 'base+include';
          matchedCount++;
        }
      }
    }
    if (matchedCount === 0) {
      extraCombos.push({ ...inc });
      extraProvenance.push('include-only');
    }
  }

  const allCombos = [...baseCombos, ...extraCombos];
  const allProvenance = [...baseProvenance, ...extraProvenance];
  const finalTotal = Math.max(allCombos.length, truncated ? totalBeforeCap + extraCombos.length : allCombos.length);
  const exceedsGitHubLimit = finalTotal > GITHUB_MAX_MATRIX_JOBS;
  const cappedCombos = allCombos.slice(0, GITHUB_MAX_MATRIX_JOBS);
  const cappedProvenance = allProvenance.slice(0, GITHUB_MAX_MATRIX_JOBS);

  return {
    combos: cappedCombos,
    provenance: cappedProvenance,
    dynamic,
    count: cappedCombos.length,
    truncated: truncated || allCombos.length > GITHUB_MAX_MATRIX_JOBS,
    exceedsGitHubLimit,
    totalBeforeCap: finalTotal,
  };
}

const MATRIX_EXPR_RE = /\$\{\{\s*matrix((?:\.[A-Za-z0-9_-]+|\['[^']+'\]|\["[^"]+"\]|\[\d+\])+)\s*\}\}/g;

function resolveMatrixPath(combo, rawPath) {
  const segs = [];
  const segRe = /\.([A-Za-z0-9_-]+)|\['([^']+)'\]|\["([^"]+)"\]|\[(\d+)\]/g;
  let m;
  while ((m = segRe.exec(rawPath)) !== null) {
    if (m[1] !== undefined) segs.push(m[1]);
    else if (m[2] !== undefined) segs.push(m[2]);
    else if (m[3] !== undefined) segs.push(m[3]);
    else if (m[4] !== undefined) segs.push(Number(m[4]));
  }
  let cur = combo;
  for (const s of segs) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[s];
  }
  return cur;
}

function resolveMatrixRunsOn(runsOnRaw, combo) {
  const replaceExpr = (val) =>
    String(val).replace(MATRIX_EXPR_RE, (_, pathExpr) => {
      const resolved = resolveMatrixPath(combo, pathExpr);
      return resolved !== undefined && resolved !== null ? String(resolved) : 'ubuntu-latest';
    });
  if (Array.isArray(runsOnRaw)) {
    return runsOnRaw.map(replaceExpr);
  }
  if (typeof runsOnRaw === 'string') {
    return replaceExpr(runsOnRaw);
  }
  return runsOnRaw;
}

function findLine(yamlText, needle, fromLine = 1) {
  if (!needle) return fromLine;
  const lines = yamlText.split(/\r?\n/);
  for (let i = Math.max(0, fromLine - 1); i < lines.length; i++) {
    if (lines[i].includes(needle)) return i + 1;
  }
  return fromLine;
}

function findJobStartLine(yamlText, jobId) {
  const lines = yamlText.split(/\r?\n/);
  const re = new RegExp(`^\\s{2}${jobId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`);
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

function getWriteScopes(perms) {
  if (!perms) return [];
  if (perms === 'write-all') return ['write-all'];
  if (typeof perms === 'object') {
    return Object.entries(perms)
      .filter(([, v]) => String(v).toLowerCase() === 'write')
      .map(([k]) => k);
  }
  return [];
}

function hasExplicitConcurrencyCancel(doc) {
  const c = doc.concurrency;
  if (!c || typeof c !== 'object') return false;
  return Boolean(c['cancel-in-progress']);
}

export function analyzeWorkflow(yamlText, options = {}) {
  const t0 = performance.now();
  const isPublic = options.isPublic ?? false;
  const runsPerMonth = Math.max(1, Number(options.runsPerMonth ?? 200));
  const avgMinPerJob = Math.max(1, Number(options.avgMinPerJob ?? 4));
  const filePath = options.filePath || '.github/workflows/workflow.yml';

  if (typeof yamlText !== 'string' || yamlText.length > MAX_YAML_BYTES) {
    throw new Error('Workflow YAML exceeds 512 KB safety limit.');
  }
  const doc = yaml.load(yamlText);
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error('Invalid GitHub Actions YAML document.');
  }

  const rawOn = doc.on ?? doc['true'] ?? doc[true];
  const triggers = normalizeTriggers(rawOn);
  const topPerms = doc.permissions;
  const rawJobs = doc.jobs && typeof doc.jobs === 'object' ? doc.jobs : {};
  const jobEntries = Object.entries(rawJobs).filter(([, j]) => j && typeof j === 'object');
  const jobCount = jobEntries.length;

  const hasPrTarget = triggers.includes('pull_request_target');
  const hasPr = triggers.includes('pull_request') || hasPrTarget;
  const hasIssueComment = triggers.includes('issue_comment');
  const hasWorkflowRun = triggers.includes('workflow_run');
  const hasPush = triggers.includes('push');

  const findings = [];
  const jobs = [];
  const runnerTotals = {};
  let costPerRunUsd = 0;

  // GHA-003 (top-level): flag `write-all` unconditionally; flag scoped top-level writes only when
  // either the workflow has >1 job (widening blast radius to unrelated jobs) OR it grants a high-risk
  // scope alongside an untrusted trigger (pull_request_target / workflow_run / issue_comment).
  const topWriteScopes = getWriteScopes(topPerms);
  const hasUntrustedTrigger = hasPrTarget || hasWorkflowRun || hasIssueComment;
  if (topWriteScopes.includes('write-all')) {
    findings.push({
      id: 'GHA-003',
      severity: 'HIGH',
      category: RULE_CATALOG['GHA-003'].category,
      job: '(workflow)',
      line: findLine(yamlText, 'permissions:'),
      title: 'Top-level `permissions: write-all` grants unrestricted token access',
      detail: 'Every job in this workflow inherits full read/write scopes. Set `permissions: { contents: read }` at workflow level and elevate only the specific job that needs write.',
      fixHint: 'permissions:\n  contents: read',
    });
  } else if (
    topWriteScopes.length > 0 &&
    (jobCount > 1 || (hasUntrustedTrigger && topWriteScopes.some((s) => HIGH_RISK_SCOPES.has(s))))
  ) {
    findings.push({
      id: 'GHA-003',
      severity: 'HIGH',
      category: RULE_CATALOG['GHA-003'].category,
      job: '(workflow)',
      line: findLine(yamlText, 'permissions:'),
      title: `Overly broad top-level write permissions (${topWriteScopes.join(', ')})`,
      detail:
        jobCount > 1
          ? `Top-level write access (${topWriteScopes.join(', ')}) applies to all ${jobCount} jobs. Scope writes to the single job that requires them.`
          : `Top-level high-risk write scope (${topWriteScopes.join(', ')}) combined with ${triggers.join(', ')} widens blast radius.`,
      fixHint: 'permissions:\n  contents: read',
    });
  } else if (
    topPerms === undefined &&
    jobCount > 0 &&
    !jobEntries.every(([, j]) => j.permissions !== undefined)
  ) {
    findings.push({
      id: 'GHA-004',
      severity: 'MEDIUM',
      category: RULE_CATALOG['GHA-004'].category,
      job: '(workflow)',
      line: 1,
      title: 'No explicit top-level permissions block',
      detail: 'Missing `permissions:` inherits repository/org defaults (often read-write on legacy repositories).',
      fixHint: 'permissions:\n  contents: read',
    });
  }

  // GHA-014: missing concurrency cancel-in-progress on PR/push workflows
  if ((hasPr || hasPush) && !hasExplicitConcurrencyCancel(doc)) {
    const anyJobConcurrency = jobEntries.some(([, j]) => j.concurrency && typeof j.concurrency === 'object' && j.concurrency['cancel-in-progress']);
    if (!anyJobConcurrency) {
      findings.push({
        id: 'GHA-014',
        severity: 'LOW',
        category: RULE_CATALOG['GHA-014'].category,
        job: '(workflow)',
        line: 1,
        title: 'Missing `concurrency.cancel-in-progress: true`',
        detail: 'Rapid pushes to the same PR or branch keep older runs alive, burning extra runner minutes.',
        fixHint: 'concurrency:\n  group: ${{ github.workflow }}-${{ github.ref }}\n  cancel-in-progress: true',
      });
    }
  }

  for (const [jobId, job] of jobEntries) {
    const jobStartLine = findJobStartLine(yamlText, jobId);
    const needsRaw = job.needs;
    const needs = Array.isArray(needsRaw) ? needsRaw.map(String) : needsRaw ? [String(needsRaw)] : [];
    const matrix = expandMatrix(job.strategy);
    const steps = Array.isArray(job.steps) ? job.steps : [];
    const isReusableCall = typeof job.uses === 'string';

    // Exact 2026 USD cost per matrix combo (rounded UP per minute per job)
    let jobCostPerRun = 0;
    const runnerLabels = new Set();
    const expandedJobs = [];
    const estMin = Math.ceil(
      Math.max(1, Number(job['timeout-minutes'] ? Math.min(avgMinPerJob, job['timeout-minutes']) : avgMinPerJob))
    );
    for (let ci = 0; ci < matrix.combos.length; ci++) {
      const combo = matrix.combos[ci];
      const prov = matrix.provenance[ci] || 'base';
      const rInfo = classifyRunner(resolveMatrixRunsOn(job['runs-on'], combo));
      runnerLabels.add(rInfo.label);
      const comboCost = isReusableCall || isPublic ? 0 : estMin * rInfo.rate;
      if (!isReusableCall) {
        jobCostPerRun += comboCost;
        if (!runnerTotals[rInfo.label]) {
          runnerTotals[rInfo.label] = { label: rInfo.label, rate: rInfo.rate, jobs: 0, minutesPerRun: 0, costPerRunUsd: 0 };
        }
        runnerTotals[rInfo.label].jobs += 1;
        runnerTotals[rInfo.label].minutesPerRun += estMin;
        runnerTotals[rInfo.label].costPerRunUsd += comboCost;
      }
      expandedJobs.push({
        combo,
        provenance: prov,
        runnerLabel: rInfo.label,
        ratePerMin: rInfo.rate,
        estMin,
        costPerRunUsd: Number(comboCost.toFixed(4)),
        monthlyCostUsd: Number((comboCost * runsPerMonth).toFixed(2)),
      });
    }
    costPerRunUsd += jobCostPerRun;

    const jobFindings = [];
    const pushFinding = (f) => {
      const item = {
        ...f,
        category: RULE_CATALOG[f.id]?.category || 'General',
        job: jobId,
        line: f.line ?? jobStartLine,
      };
      findings.push(item);
      jobFindings.push(item);
    };

    // GHA-003 (job-level write-all)
    if (job.permissions === 'write-all') {
      pushFinding({
        id: 'GHA-003',
        severity: 'HIGH',
        line: findLine(yamlText, 'write-all', jobStartLine),
        title: 'Job uses `permissions: write-all`',
        detail: 'Grant only the exact scopes required (e.g. `contents: read`, `pull-requests: write`).',
        fixHint: 'permissions:\n  contents: read',
      });
    }

    // GHA-008: missing timeout-minutes
    if (!isReusableCall && job['timeout-minutes'] === undefined) {
      pushFinding({
        id: 'GHA-008',
        severity: 'MEDIUM',
        title: 'Missing `timeout-minutes` on job',
        detail: 'Default timeout is 360 minutes — a hung step can burn 6 hours of runner budget.',
        fixHint: 'timeout-minutes: 20',
      });
    }

    // GHA-007: self-hosted runner exposed to PR / comment triggers
    if ((hasPr || hasIssueComment) && [...runnerLabels].includes('self-hosted')) {
      pushFinding({
        id: 'GHA-007',
        severity: 'HIGH',
        line: findLine(yamlText, 'self-hosted', jobStartLine),
        title: 'Self-hosted runner exposed to untrusted PR/comment trigger',
        detail: 'External fork PRs or comments can execute arbitrary code on persistent self-hosted machines.',
        fixHint: 'Use ephemeral GitHub-hosted `ubuntu-latest` for untrusted triggers.',
      });
    }

    // GHA-009: unpinned container or service image
    const imgs = [];
    if (job.container) imgs.push(typeof job.container === 'string' ? job.container : job.container.image);
    if (job.services && typeof job.services === 'object') {
      for (const svc of Object.values(job.services)) {
        if (svc && svc.image) imgs.push(svc.image);
      }
    }
    for (const img of imgs.filter(Boolean)) {
      if (isUnpinnedContainerImage(img)) {
        pushFinding({
          id: 'GHA-009',
          severity: 'HIGH',
          line: findLine(yamlText, String(img), jobStartLine),
          title: `Unpinned container image \`${img}\``,
          detail: 'Floating `:latest` or untagged container images break reproducibility and widen supply-chain risk.',
          fixHint: `Pin \`${img}\` to an explicit immutable version tag or @sha256 digest.`,
        });
      }
    }

    // GHA-012: heavy, oversized (>256), or dynamic matrix
    if (matrix.exceedsGitHubLimit) {
      pushFinding({
        id: 'GHA-012',
        severity: 'HIGH',
        line: findLine(yamlText, 'matrix:', jobStartLine),
        title: `Matrix exceeds GitHub's 256-job limit (${matrix.totalBeforeCap} combinations)`,
        detail: `GitHub Actions enforces a maximum of 256 jobs per matrix workflow run. This definition expands to ${matrix.totalBeforeCap} jobs and will fail or truncate.`,
        fixHint: 'Split matrix dimensions or exclude non-essential combinations so total jobs stay <= 256.',
      });
    } else if (matrix.dynamic || matrix.count >= 12 || (matrix.count >= 4 && [...runnerLabels].includes('macOS'))) {
      pushFinding({
        id: 'GHA-012',
        severity: 'MEDIUM',
        line: findLine(yamlText, 'matrix:', jobStartLine),
        title: matrix.dynamic
          ? 'Dynamic `fromJSON()` matrix (unbounded static size)'
          : `Heavy matrix (${matrix.count}× jobs, runners: ${[...runnerLabels].join(', ')})`,
        detail: matrix.dynamic
          ? 'Dynamic `fromJSON()` matrix cardinality is unknown statically and can spike runner billing.'
          : `Expands to ${matrix.count} billable runner jobs per trigger (macOS = $0.062/min = 10.33× Linux x64).`,
        fixHint: 'Gate full matrix behind `push: [main]` or `schedule:` and run a fast smoke matrix on PRs.',
      });
    }

    let hasCache = false;
    let hasBuildOrTest = false;
    let downloadsArtifact = false;
    let executesArtifact = false;
    let artifactLine = jobStartLine;

    for (const st of steps) {
      if (!st || typeof st !== 'object') continue;
      const uses = typeof st.uses === 'string' ? st.uses.trim() : '';
      const run = typeof st.run === 'string' ? st.run : '';
      const withStr = st.with ? JSON.stringify(st.with) : '';

      if (/^actions\/cache(?:\/restore)?@/i.test(uses) || withStr.includes('"cache"')) hasCache = true;
      if (/\b(pytest|npm test|npm run build|cargo build|go test|mvn test|pnpm test|yarn test)\b/i.test(run)) {
        hasBuildOrTest = true;
      }

      if (uses.startsWith('actions/download-artifact') || /\bgh\s+run\s+download\b/i.test(run)) {
        downloadsArtifact = true;
        artifactLine = findLine(yamlText, uses || 'gh run download', jobStartLine);
      }
      if (/\b(unzip|tar\s+-|chmod\s+\+x|\.\/|bash\s+|sh\s+|python\s+|node\s+)/i.test(run)) {
        executesArtifact = true;
      }

      // GHA-001: pwn-request
      if (hasPrTarget && uses.startsWith('actions/checkout') && REF_HEAD_CHECKOUT_RE.test(withStr)) {
        pushFinding({
          id: 'GHA-001',
          severity: 'CRITICAL',
          line: findLine(yamlText, 'actions/checkout', jobStartLine),
          title: 'Pwn-Request: `pull_request_target` checks out untrusted PR head',
          detail: 'Executing code from an untrusted fork PR under `pull_request_target` exposes repository secrets and write tokens.',
          fixHint: 'Switch trigger to `pull_request`, or remove `ref: ${{ github.event.pull_request.head.* }}`.',
        });
      }

      // GHA-002: script injection
      if (run && UNTRUSTED_EXPR_RE.test(run)) {
        const expr = run.match(UNTRUSTED_EXPR_RE)[0];
        pushFinding({
          id: 'GHA-002',
          severity: 'CRITICAL',
          line: findLine(yamlText, expr.slice(0, 28), jobStartLine),
          title: 'Shell script injection via untrusted GitHub expression',
          detail: `Expression \`${expr}\` interpolated directly inside \`run:\` allows arbitrary shell command execution.`,
          fixHint: `env:\n  UNTRUSTED_VAL: ${expr}\nrun: |\n  printf '%s\\n' "$UNTRUSTED_VAL"`,
        });
      }

      // GHA-010: secret interpolated inside run:
      SECRET_IN_RUN_RE.lastIndex = 0;
      const secretMatch = run ? SECRET_IN_RUN_RE.exec(run) : null;
      if (secretMatch) {
        pushFinding({
          id: 'GHA-010',
          severity: 'MEDIUM',
          line: findLine(yamlText, secretMatch[0], jobStartLine),
          title: `Secret \`${secretMatch[1]}\` interpolated directly inside \`run:\``,
          detail: 'Pass secrets via step `env:` rather than interpolating `${{ secrets.* }}` inside shell text.',
          fixHint: `env:\n  ${secretMatch[1]}: ${secretMatch[0]}\nrun: |\n  # use "$${secretMatch[1]}"`,
        });
      }

      // GHA-005 / GHA-006: action SHA pinning
      if (uses && !uses.startsWith('./') && !uses.startsWith('docker://') && uses.includes('@')) {
        if (!SHA40_RE.test(uses)) {
          const isOfficial = uses.startsWith('actions/') || uses.startsWith('github/');
          if (!isOfficial) {
            pushFinding({
              id: 'GHA-005',
              severity: 'HIGH',
              line: findLine(yamlText, uses, jobStartLine),
              title: `Third-party action not pinned to commit SHA: \`${uses}\``,
              detail: 'Mutable branches/tags can be silently repointed in a supply-chain compromise.',
              fixHint: `Run \`pinact run\` (never invent SHAs manually) to pin \`${uses}\` to a verified 40-char SHA.`,
            });
          } else {
            pushFinding({
              id: 'GHA-006',
              severity: 'MEDIUM',
              line: findLine(yamlText, uses, jobStartLine),
              title: `Official action uses floating tag: \`${uses}\``,
              detail: 'Consider pinning to a 40-char commit SHA via `pinact` or Dependabot for strict immutability.',
              fixHint: `Run \`pinact run\` to pin \`${uses}\`.`,
            });
          }
        }
      }
    }

    // GHA-013: workflow_run artifact poisoning
    const jobWriteScopes = getWriteScopes(job.permissions);
    const jobIsPrivileged = jobWriteScopes.length > 0 || topWriteScopes.length > 0 || JSON.stringify(job).includes('secrets.');
    if (hasWorkflowRun && downloadsArtifact && (executesArtifact || jobIsPrivileged)) {
      pushFinding({
        id: 'GHA-013',
        severity: 'HIGH',
        line: artifactLine,
        title: 'workflow_run artifact poisoning risk',
        detail: 'This privileged `workflow_run` job downloads an artifact produced by an untrusted upstream run and executes shell commands or accesses write tokens/secrets.',
        fixHint: 'Treat downloaded artifacts as untrusted data: never extract/execute them in a job with write permissions or secrets; validate checksums & isolate in a read-only job.',
      });
    }

    // GHA-011: missing cache on build/test
    if (hasBuildOrTest && !hasCache && !isReusableCall) {
      pushFinding({
        id: 'GHA-011',
        severity: 'LOW',
        title: 'Build/test job has no dependency cache detected',
        detail: 'Adding `cache:` to `setup-node`/`setup-python`/`actions/cache` trims billable runner minutes.',
        fixHint: 'Add `cache: npm` or `cache: pip` to your setup action.',
      });
    }

    jobs.push({
      id: jobId,
      name: job.name || jobId,
      needs,
      runners: [...runnerLabels],
      matrixCount: matrix.count,
      matrixDynamic: matrix.dynamic,
      matrixTruncated: matrix.truncated,
      exceedsGitHubLimit: matrix.exceedsGitHubLimit,
      totalMatrixBeforeCap: matrix.totalBeforeCap,
      expandedJobs,
      isReusableCall,
      uses: job.uses || null,
      estMinPerCombo: estMin,
      costPerRunUsd: Number(jobCostPerRun.toFixed(4)),
      monthlyCostUsd: Number((jobCostPerRun * runsPerMonth).toFixed(2)),
      findingCount: jobFindings.length,
      maxSeverity: jobFindings.some((f) => f.severity === 'CRITICAL')
        ? 'CRITICAL'
        : jobFindings.some((f) => f.severity === 'HIGH')
        ? 'HIGH'
        : jobFindings.some((f) => f.severity === 'MEDIUM')
        ? 'MEDIUM'
        : jobFindings.length
        ? 'LOW'
        : 'CLEAN',
    });
  }

  // Topological layer assignment for DAG layout
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const depth = new Map();
  const getDepth = (id, stack = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    const j = jobMap.get(id);
    const d =
      j && j.needs.length
        ? 1 + Math.max(...j.needs.filter((n) => jobMap.has(n)).map((n) => getDepth(n, stack)), 0)
        : 0;
    depth.set(id, d);
    return d;
  };
  for (const j of jobs) j.layer = getDepth(j.id);

  const SEV_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  findings.sort((a, b) => (SEV_ORDER[a.severity] ?? 9) - (SEV_ORDER[b.severity] ?? 9) || a.id.localeCompare(b.id));

  const monthlyCostUsd = Number((costPerRunUsd * runsPerMonth).toFixed(2));
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;

  const costByRunner = Object.values(runnerTotals).map((r) => ({
    ...r,
    costPerRunUsd: Number(r.costPerRunUsd.toFixed(4)),
    monthlyCostUsd: Number((r.costPerRunUsd * runsPerMonth).toFixed(2)),
  }));

  const totalJobsPerRun = jobs.reduce((acc, j) => acc + (j.isReusableCall ? 1 : j.matrixCount), 0);

  return {
    filePath,
    name: doc.name || 'Workflow',
    triggers,
    isPublic,
    runsPerMonth,
    avgMinPerJob,
    jobs,
    totalJobsPerRun,
    findings,
    counts,
    costPerRunUsd: Number(costPerRunUsd.toFixed(4)),
    monthlyCostUsd,
    costByRunner,
    poolCoveragePct: {
      free: isPublic ? 100 : Math.min(100, Math.round((MONTHLY_POOLS_USD.free / Math.max(monthlyCostUsd, 0.01)) * 100)),
      team: isPublic ? 100 : Math.min(100, Math.round((MONTHLY_POOLS_USD.team / Math.max(monthlyCostUsd, 0.01)) * 100)),
      enterprise: isPublic
        ? 100
        : Math.min(100, Math.round((MONTHLY_POOLS_USD.enterprise / Math.max(monthlyCostUsd, 0.01)) * 100)),
    },
    poolOverageUsd: {
      free: isPublic ? 0 : Number(Math.max(0, monthlyCostUsd - MONTHLY_POOLS_USD.free).toFixed(2)),
      team: isPublic ? 0 : Number(Math.max(0, monthlyCostUsd - MONTHLY_POOLS_USD.team).toFixed(2)),
      enterprise: isPublic ? 0 : Number(Math.max(0, monthlyCostUsd - MONTHLY_POOLS_USD.enterprise).toFixed(2)),
    },
    parseMs: Number((performance.now() - t0).toFixed(2)),
  };
}

/**
 * Deterministic safe autofix generator.
 * Never invents commit SHAs — flags floating tags in `manualActions` with `pinact run`.
 */
export function generateAutofix(yamlText, analysis) {
  let lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  const changes = [];
  const manualActions = [];

  // 1. Move untrusted ${{ github.event.* }} expressions inside run: lines into safe env var hints
  let exprCounter = 0;
  const newLines = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (UNTRUSTED_EXPR_RE.test(line)) {
      const m = line.match(UNTRUSTED_EXPR_RE);
      const expr = m[0];
      const indent = (line.match(/^(\s*)/) || ['', ''])[1];
      const varName = `UNTRUSTED_INPUT_${++exprCounter}`;
      const replaced = line.replace(UNTRUSTED_EXPR_GLOBAL_RE, `"$${varName}"`);
      changes.push(`L${i + 1}: Replaced inline \`${expr}\` with \`"$${varName}"\` (add \`env: { ${varName}: ${expr} }\` on the step)`);
      newLines.push(`${indent}# WorkflowXRay autofix: define env.${varName}: ${expr} on this step`);
      newLines.push(replaced);
      continue;
    }
    SECRET_IN_RUN_RE.lastIndex = 0;
    const sm = SECRET_IN_RUN_RE.exec(line);
    if (sm && !/^\s*[A-Za-z0-9_]+\s*:/.test(line)) {
      const secretName = sm[1];
      const indent = (line.match(/^(\s*)/) || ['', ''])[1];
      const replaced = line.replace(new RegExp(`\\$\\{\\{\\s*secrets\\.${secretName}\\s*\\}\\}`, 'g'), `"$${secretName}"`);
      changes.push(`L${i + 1}: Replaced inline \`secrets.${secretName}\` with \`"$${secretName}"\` (bind via step \`env:\`)`);
      newLines.push(`${indent}# WorkflowXRay autofix: define env.${secretName}: \${{ secrets.${secretName} }} on this step`);
      newLines.push(replaced);
      continue;
    }
    newLines.push(line);
  }
  lines = newLines;

  // 2. Insert missing top-level permissions: contents: read
  const hasPermFinding = analysis.findings.some((f) => f.id === 'GHA-004');
  if (hasPermFinding && !lines.some((l) => /^permissions\s*:/.test(l))) {
    const jobsIdx = lines.findIndex((l) => /^jobs\s*:/.test(l));
    const insertAt = jobsIdx >= 0 ? jobsIdx : 1;
    lines.splice(insertAt, 0, 'permissions:', '  contents: read', '');
    changes.push(`L${insertAt + 1}: Inserted least-privilege top-level \`permissions: { contents: read }\``);
  }

  // 3. Insert missing concurrency cancel-in-progress
  const hasConcFinding = analysis.findings.some((f) => f.id === 'GHA-014');
  if (hasConcFinding && !lines.some((l) => /^concurrency\s*:/.test(l))) {
    const jobsIdx = lines.findIndex((l) => /^jobs\s*:/.test(l));
    const insertAt = jobsIdx >= 0 ? jobsIdx : 1;
    lines.splice(
      insertAt,
      0,
      'concurrency:',
      '  group: ${{ github.workflow }}-${{ github.ref }}',
      '  cancel-in-progress: true',
      ''
    );
    changes.push(`L${insertAt + 1}: Inserted \`concurrency.cancel-in-progress: true\` guard`);
  }

  // 4. Insert missing timeout-minutes: 20 on jobs
  const missingTimeoutJobs = new Set(analysis.findings.filter((f) => f.id === 'GHA-008').map((f) => f.job));
  if (missingTimeoutJobs.size > 0) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      out.push(lines[i]);
      const jm = lines[i].match(/^  ([A-Za-z0-9_-]+)\s*:\s*$/);
      if (jm && missingTimeoutJobs.has(jm[1])) {
        out.push('    timeout-minutes: 20');
        changes.push(`Job \`${jm[1]}\`: Inserted \`timeout-minutes: 20\``);
      }
    }
    lines = out;
  }

  // 5. Collect manual actions (never invent 40-char commit SHAs!)
  const unpinned = analysis.findings.filter((f) => f.id === 'GHA-005' || f.id === 'GHA-006');
  if (unpinned.length > 0) {
    manualActions.push('Run `pinact run` (or Renovate/Dependabot SHA pinning) to replace floating action tags with verified 40-char commit SHAs.');
  }
  if (analysis.findings.some((f) => f.id === 'GHA-001')) {
    manualActions.push('Replace `pull_request_target` with `pull_request` or remove `ref: ${{ github.event.pull_request.head.* }}`.');
  }
  if (analysis.findings.some((f) => f.id === 'GHA-003')) {
    manualActions.push('Remove broad top-level write permissions; declare narrow write scopes only on the single publishing job.');
  }
  if (analysis.findings.some((f) => f.id === 'GHA-007')) {
    manualActions.push('Move PR-triggered jobs off `self-hosted` onto ephemeral `ubuntu-latest` runners.');
  }
  if (analysis.findings.some((f) => f.id === 'GHA-013')) {
    manualActions.push('Isolate `workflow_run` artifact verification into a read-only job with zero secrets.');
  }
  if (analysis.findings.some((f) => f.id === 'GHA-009')) {
    manualActions.push('Pin container/service images to immutable version tags or `@sha256:...` digests.');
  }

  const fixedYaml = lines.join('\n');
  const origLines = yamlText.replace(/\r\n/g, '\n').split('\n');
  const diffRows = computeSimpleDiff(origLines, lines);

  return {
    originalYaml: yamlText,
    fixedYaml,
    changes,
    manualActions,
    diffRows,
    changedLineCount: diffRows.filter((r) => r.type !== 'ctx').length,
  };
}

function computeSimpleDiff(a, b) {
  // Compact line-based LCS diff suitable for workflow files (<500 lines)
  const n = a.length;
  const m = b.length;
  if (n + m > 1200) {
    return [
      ...a.map((text, i) => ({ type: 'del', oldLine: i + 1, newLine: null, text })),
      ...b.map((text, i) => ({ type: 'add', oldLine: null, newLine: i + 1, text })),
    ];
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'ctx', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'del', oldLine: i + 1, newLine: null, text: a[i] });
      i++;
    } else {
      rows.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < n) rows.push({ type: 'del', oldLine: i + 1, newLine: null, text: a[i++] });
  while (j < m) rows.push({ type: 'add', oldLine: null, newLine: j + 1, text: b[j++] });
  return rows;
}

function severityToSarifLevel(sev) {
  if (sev === 'CRITICAL' || sev === 'HIGH') return 'error';
  if (sev === 'MEDIUM') return 'warning';
  return 'note';
}

export function toSarif(analyses, version = WORKFLOWXRAY_VERSION) {
  const list = Array.isArray(analyses) ? analyses : [analyses];
  const rulesMap = new Map();
  const results = [];

  for (const analysis of list) {
    const uri = analysis.filePath || '.github/workflows/workflow.yml';
    for (const f of analysis.findings) {
      if (!rulesMap.has(f.id)) {
        const meta = RULE_CATALOG[f.id] || { id: f.id, name: f.title, short: f.detail, severity: f.severity };
        rulesMap.set(f.id, {
          id: meta.id,
          name: meta.name,
          shortDescription: { text: meta.short },
          fullDescription: { text: f.detail },
          defaultConfiguration: { level: severityToSarifLevel(meta.severity) },
          properties: {
            tags: ['security', 'github-actions', meta.category?.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'ci'],
          },
        });
      }
      results.push({
        ruleId: f.id,
        level: severityToSarifLevel(f.severity),
        message: { text: `[${f.job}] ${f.title} — ${f.detail}` },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri },
              region: { startLine: Math.max(1, Number(f.line || 1)) },
            },
          },
        ],
      });
    }
  }

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'WorkflowXRay',
            version,
            informationUri: 'https://github.com/jaimecab/WorkflowXRay',
            rules: [...rulesMap.values()],
          },
        },
        results,
      },
    ],
  };
}

export function toMarkdownReport(analysis) {
  const lines = [
    `## WorkflowXRay Audit — \`${analysis.name}\``,
    '',
    `| Metric | Value |`,
    `|---|---|`,
    `| File | \`${analysis.filePath}\` |`,
    `| Triggers | ${analysis.triggers.map((t) => `\`${t}\``).join(', ') || 'none'} |`,
    `| Jobs / Run (expanded) | **${analysis.totalJobsPerRun}** |`,
    `| Est. Monthly Cost (${analysis.isPublic ? 'Public repo' : `Private, ${analysis.runsPerMonth} runs/mo × ${analysis.avgMinPerJob} min`}) | **$${analysis.monthlyCostUsd.toFixed(2)}/mo** ($${analysis.costPerRunUsd.toFixed(4)}/run) |`,
    `| Findings | ${analysis.counts.CRITICAL} Critical · ${analysis.counts.HIGH} High · ${analysis.counts.MEDIUM} Medium · ${analysis.counts.LOW} Low |`,
    '',
  ];

  if (analysis.findings.length === 0) {
    lines.push('No issues detected across rules `GHA-001`..`GHA-014`.');
  } else {
    lines.push('### Findings', '', '| Rule | Severity | Job | Line | Issue |', '|---|---|---|---|---|');
    for (const f of analysis.findings) {
      lines.push(`| \`${f.id}\` | **${f.severity}** | \`${f.job}\` | L${f.line} | ${f.title} |`);
    }
  }

  lines.push(
    '',
    '> Pricing uses official 2026 GitHub Actions per-minute USD rates (`ubuntu-slim` $0.002, `ubuntu-arm` $0.005, `ubuntu-latest` $0.006, `windows-latest` $0.010, `macos-latest` $0.062; public repos $0.00). For deep taint analysis, complement with [`zizmor`](https://github.com/zizmorcore/zizmor) or [`actionlint`](https://github.com/rhysd/actionlint).'
  );
  return lines.join('\n');
}
