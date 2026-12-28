export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface Finding {
  id: string;
  severity: Severity;
  category: string;
  job: string;
  line: number;
  title: string;
  detail: string;
  fixHint: string;
}

export interface ExpandedMatrixJob {
  combo: Record<string, unknown>;
  provenance: 'base' | 'base+include' | 'include-only' | 'dynamic' | 'default';
  runnerLabel: string;
  ratePerMin: number;
  estMin: number;
  costPerRunUsd: number;
  monthlyCostUsd: number;
}

export interface MatrixExpansion {
  combos: Record<string, unknown>[];
  provenance: string[];
  dynamic: boolean;
  count: number;
  truncated: boolean;
  exceedsGitHubLimit: boolean;
  totalBeforeCap: number;
}

export interface JobNode {
  id: string;
  name: string;
  needs: string[];
  runners: string[];
  matrixCount: number;
  matrixDynamic: boolean;
  matrixTruncated: boolean;
  exceedsGitHubLimit: boolean;
  totalMatrixBeforeCap: number;
  expandedJobs: ExpandedMatrixJob[];
  isReusableCall: boolean;
  uses: string | null;
  estMinPerCombo: number;
  costPerRunUsd: number;
  monthlyCostUsd: number;
  findingCount: number;
  maxSeverity: Severity | 'CLEAN';
  layer: number;
}

export interface RunnerCostRow {
  label: string;
  rate: number;
  jobs: number;
  minutesPerRun: number;
  costPerRunUsd: number;
  monthlyCostUsd: number;
}

export interface AnalysisResult {
  filePath: string;
  name: string;
  triggers: string[];
  isPublic: boolean;
  runsPerMonth: number;
  avgMinPerJob: number;
  jobs: JobNode[];
  totalJobsPerRun: number;
  findings: Finding[];
  counts: Record<Severity, number>;
  costPerRunUsd: number;
  monthlyCostUsd: number;
  costByRunner: RunnerCostRow[];
  poolCoveragePct: { free: number; team: number; enterprise: number };
  poolOverageUsd: { free: number; team: number; enterprise: number };
  parseMs: number;
}

export interface DiffRow {
  type: 'ctx' | 'add' | 'del';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface AutofixResult {
  originalYaml: string;
  fixedYaml: string;
  changes: string[];
  manualActions: string[];
  diffRows: DiffRow[];
  changedLineCount: number;
}

export const WORKFLOWXRAY_VERSION: string;
export const RUNNER_RATES_2026_USD: Record<string, number>;
export const MONTHLY_POOLS_USD: { free: number; team: number; enterprise: number };
export const RULE_CATALOG: Record<string, { id: string; severity: Severity; category: string; name: string; short: string }>;
export function analyzeWorkflow(
  yamlText: string,
  options?: { filePath?: string; isPublic?: boolean; runsPerMonth?: number; avgMinPerJob?: number }
): AnalysisResult;
export function generateAutofix(yamlText: string, analysis: AnalysisResult): AutofixResult;
export function toSarif(analyses: AnalysisResult | AnalysisResult[], version?: string): Record<string, unknown>;
export function toMarkdownReport(analysis: AnalysisResult): string;
