#!/usr/bin/env node
/**
 * WorkflowXRay CLI — offline GitHub Actions security, cost & SARIF auditor.
 * Usage:
 *   workflowxray check <file_or_dir> [options]
 *
 * Options:
 *   --public                Treat repo as public ($0.00/min GitHub-hosted)
 *   --runs <n>              Estimated workflow runs per month (default: 200)
 *   --mins <n>              Estimated minutes per job (default: 4)
 *   --sarif <path>          Write SARIF 2.1.0 report to file
 *   --json <path>           Write JSON analysis report to file
 *   --md <path>             Write Markdown PR summary to file
 *   --fail-on <level>       Exit 2 on findings >= critical|high|medium|low|none (default: high)
 *   --quiet                 Only print summary line
 */
import fs from 'node:fs';
import path from 'node:path';
import { analyzeWorkflow, toMarkdownReport, toSarif, WORKFLOWXRAY_VERSION } from '../shared/engine.mjs';

const SEV_RANK = { NONE: 99, LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

function printHelp() {
  console.log(`WorkflowXRay v${WORKFLOWXRAY_VERSION} — GitHub Actions DAG, Security, Cost & SARIF Auditor

Usage:
  workflowxray check <file_or_dir> [options]

Options:
  --public                Public repository ($0.00/min)
  --runs <n>              Estimated runs per month (default: 200)
  --mins <n>              Estimated minutes per job (default: 4)
  --sarif <path>          Export SARIF 2.1.0 report
  --json <path>           Export full JSON results
  --md <path>             Export Markdown summary report
  --fail-on <level>       critical | high | medium | low | none (default: high)
  --quiet                 Compact output
  -h, --help              Show help
`);
}

function collectYamlFiles(target) {
  const abs = path.resolve(target);
  const stat = fs.statSync(abs);
  if (stat.isFile()) return [abs];
  const out = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const full = path.join(abs, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectYamlFiles(full));
    } else if (/\.ya?ml$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) {
    return { help: true };
  }
  let cmd = 'check';
  let idx = 0;
  if (args[0] === 'check' || args[0] === 'scan') {
    cmd = args[0];
    idx = 1;
  }
  const opts = {
    cmd,
    target: null,
    isPublic: false,
    runsPerMonth: 200,
    avgMinPerJob: 4,
    sarifOut: null,
    jsonOut: null,
    mdOut: null,
    failOn: 'HIGH',
    quiet: false,
  };
  for (let i = idx; i < args.length; i++) {
    const a = args[i];
    if (a === '--public') opts.isPublic = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--runs') opts.runsPerMonth = Number(args[++i] || 200);
    else if (a === '--mins') opts.avgMinPerJob = Number(args[++i] || 4);
    else if (a === '--sarif') opts.sarifOut = args[++i];
    else if (a === '--json') opts.jsonOut = args[++i];
    else if (a === '--md') opts.mdOut = args[++i];
    else if (a === '--fail-on') opts.failOn = String(args[++i] || 'high').toUpperCase();
    else if (!opts.target && !a.startsWith('-')) opts.target = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!SEV_RANK[opts.failOn]) throw new Error(`Invalid --fail-on value: ${opts.failOn}`);
  if (!opts.target) throw new Error('Missing <file_or_dir> target.');
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv);
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  let files;
  try {
    files = collectYamlFiles(opts.target);
  } catch (err) {
    console.error(`Error reading target "${opts.target}": ${err.message}`);
    process.exit(1);
  }
  if (files.length === 0) {
    console.error(`No .yml/.yaml files found in "${opts.target}".`);
    process.exit(1);
  }

  const results = [];
  let totalCost = 0;
  let maxSevRank = 0;
  const aggCounts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };

  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/') || path.basename(file);
    try {
      const res = analyzeWorkflow(raw, {
        filePath: rel,
        isPublic: opts.isPublic,
        runsPerMonth: opts.runsPerMonth,
        avgMinPerJob: opts.avgMinPerJob,
      });
      results.push(res);
      totalCost += res.monthlyCostUsd;
      for (const f of res.findings) {
        aggCounts[f.severity] = (aggCounts[f.severity] || 0) + 1;
        maxSevRank = Math.max(maxSevRank, SEV_RANK[f.severity] || 0);
      }
      if (!opts.quiet) {
        console.log(
          `\n[${res.filePath}] ${res.name} | ${res.totalJobsPerRun} jobs/run | $${res.monthlyCostUsd.toFixed(2)}/mo | ${res.counts.CRITICAL}C ${res.counts.HIGH}H ${res.counts.MEDIUM}M ${res.counts.LOW}L (${res.parseMs} ms)`
        );
        for (const f of res.findings) {
          console.log(`  - ${f.severity.padEnd(8)} ${f.id} [L${f.line}] (${f.job}): ${f.title}`);
        }
      }
    } catch (err) {
      console.error(`Failed to parse ${rel}: ${err.message}`);
      process.exit(1);
    }
  }

  if (opts.sarifOut) {
    fs.writeFileSync(path.resolve(opts.sarifOut), JSON.stringify(toSarif(results), null, 2), 'utf8');
  }
  if (opts.jsonOut) {
    fs.writeFileSync(path.resolve(opts.jsonOut), JSON.stringify(results, null, 2), 'utf8');
  }
  if (opts.mdOut) {
    const md = results.map((r) => toMarkdownReport(r)).join('\n\n---\n\n');
    fs.writeFileSync(path.resolve(opts.mdOut), md, 'utf8');
  }

  console.log(
    `\nWorkflowXRay summary: ${results.length} file(s) | $${totalCost.toFixed(2)}/mo est. | ${aggCounts.CRITICAL}C ${aggCounts.HIGH}H ${aggCounts.MEDIUM}M ${aggCounts.LOW}L`
  );

  const threshold = SEV_RANK[opts.failOn];
  if (opts.failOn !== 'NONE' && maxSevRank >= threshold) {
    process.exit(2);
  }
  process.exit(0);
}

main();
