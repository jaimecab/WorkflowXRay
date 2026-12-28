import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { unzipSync, strFromU8 } from 'fflate';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderUp,
  GitBranch,
  Github,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  DollarSign,
  Cpu,
  Clock,
  Globe,
  Lock,
  TrendingDown,
} from 'lucide-react';
import {
  analyzeWorkflow,
  generateAutofix,
  MONTHLY_POOLS_USD,
  RUNNER_RATES_2026_USD,
  toMarkdownReport,
  toSarif,
  WORKFLOWXRAY_VERSION,
  type Finding,
  type Severity,
} from '../../shared/engine.mjs';
import { PRESETS } from '../../shared/presets.mjs';
import DagView from './DagView.tsx';

interface LoadedFile {
  path: string;
  content: string;
}

type BottomTab = 'findings' | 'matrix' | 'autofix' | 'cost';

const SEV_BADGE_CLASSES: Record<Severity, string> = {
  CRITICAL: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  HIGH: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  MEDIUM: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  LOW: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

const PROV_CLASSES: Record<string, string> = {
  base: 'border-slate-700 bg-slate-900 text-slate-300',
  'base+include': 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  'include-only': 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  dynamic: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  default: 'border-slate-800 bg-slate-950 text-slate-400',
};

export default function App() {
  const [files, setFiles] = useState<LoadedFile[]>(
    PRESETS.map((p) => ({ path: p.filePath, content: p.yaml }))
  );
  const [activePath, setActivePath] = useState<string>(PRESETS[1].filePath);
  const [isPublic, setIsPublic] = useState<boolean>(PRESETS[1].isPublic);
  const [runsPerMonth, setRunsPerMonth] = useState<number>(PRESETS[1].runsPerMonth);
  const [avgMinPerJob, setAvgMinPerJob] = useState<number>(PRESETS[1].avgMinPerJob);
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BottomTab>('findings');
  const [repoSlug, setRepoSlug] = useState<string>('');
  const [fetchStatus, setFetchStatus] = useState<{ kind: 'idle' | 'loading' | 'ok' | 'err'; msg: string }>({
    kind: 'idle',
    msg: '',
  });
  const [copiedMd, setCopiedMd] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  // Configurable, transparent What-If cost estimator toggles & assumptions
  const [optSlimLinux, setOptSlimLinux] = useState(false);
  const [linuxTarget, setLinuxTarget] = useState<'ubuntu-slim' | 'ubuntu-arm'>('ubuntu-slim');
  const [optGateMacos, setOptGateMacos] = useState(false);
  const [mainBranchSharePct, setMainBranchSharePct] = useState(20);
  const [optConcurrency, setOptConcurrency] = useState(false);
  const [cancelReductionPct, setCancelReductionPct] = useState(25);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedJob(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const activeFile = files.find((f) => f.path === activePath) || files[0];

  const updateActiveContent = useCallback(
    (newYaml: string) => {
      setFiles((prev) => prev.map((f) => (f.path === activeFile.path ? { ...f, content: newYaml } : f)));
    },
    [activeFile.path]
  );

  // Analyze active workflow AND compute multi-workflow repository rollup
  const { analysis, parseError } = useMemo(() => {
    try {
      const res = analyzeWorkflow(activeFile.content, {
        filePath: activeFile.path,
        isPublic,
        runsPerMonth,
        avgMinPerJob,
      });
      return { analysis: res, parseError: null as string | null };
    } catch (err) {
      return { analysis: null, parseError: err instanceof Error ? err.message : String(err) };
    }
  }, [activeFile.content, activeFile.path, isPublic, runsPerMonth, avgMinPerJob]);

  const repoRollup = useMemo(() => {
    const parsed = [];
    let totalMonthly = 0;
    let totalCritHigh = 0;
    for (const f of files) {
      try {
        const res = analyzeWorkflow(f.content, {
          filePath: f.path,
          isPublic,
          runsPerMonth,
          avgMinPerJob,
        });
        parsed.push(res);
        totalMonthly += res.monthlyCostUsd;
        totalCritHigh += res.counts.CRITICAL + res.counts.HIGH;
      } catch {
        // skip broken file in rollup
      }
    }
    return {
      analyses: parsed,
      totalMonthly: Number(totalMonthly.toFixed(2)),
      totalCritHigh,
    };
  }, [files, isPublic, runsPerMonth, avgMinPerJob]);

  const autofix = useMemo(() => {
    if (!analysis) return null;
    return generateAutofix(activeFile.content, analysis);
  }, [activeFile.content, analysis]);

  const filteredFindings: Finding[] = useMemo(() => {
    if (!analysis) return [];
    if (!selectedJob) return analysis.findings;
    return analysis.findings.filter((f) => f.job === selectedJob || f.job === '(workflow)');
  }, [analysis, selectedJob]);

  // Matrix rows for selected job (or all jobs with matrixCount > 1 / expandedJobs)
  const matrixRows = useMemo(() => {
    if (!analysis) return [];
    const targetJobs = selectedJob
      ? analysis.jobs.filter((j) => j.id === selectedJob)
      : analysis.jobs;
    return targetJobs.flatMap((j) =>
      j.expandedJobs.map((ej, idx) => ({
        jobId: j.id,
        jobName: j.name,
        idx: idx + 1,
        exceedsLimit: j.exceedsGitHubLimit,
        ...ej,
      }))
    );
  }, [analysis, selectedJob]);

  // Configurable illustrative What-If estimate (explicitly user-tuned, never guaranteed savings)
  const whatIf = useMemo(() => {
    if (!analysis) return { optimizedMonthly: 0, savedUsd: 0, savedPct: 0 };
    const baseline = analysis.monthlyCostUsd;
    if (isPublic || baseline === 0) return { optimizedMonthly: 0, savedUsd: 0, savedPct: 0 };
    let next = 0;
    for (const r of analysis.costByRunner) {
      let rowMonthly = r.monthlyCostUsd;
      if (optSlimLinux && r.label === 'Linux x64') {
        rowMonthly = rowMonthly * (RUNNER_RATES_2026_USD[linuxTarget] / RUNNER_RATES_2026_USD['ubuntu-latest']);
      }
      if (optGateMacos && r.label === 'macOS') {
        rowMonthly = rowMonthly * (mainBranchSharePct / 100);
      }
      next += rowMonthly;
    }
    if (optConcurrency) {
      next = next * (1 - cancelReductionPct / 100);
    }
    const optimizedMonthly = Number(next.toFixed(2));
    const savedUsd = Number(Math.max(0, baseline - optimizedMonthly).toFixed(2));
    const savedPct = baseline > 0 ? Math.round((savedUsd / baseline) * 100) : 0;
    return { optimizedMonthly, savedUsd, savedPct };
  }, [analysis, isPublic, optSlimLinux, linuxTarget, optGateMacos, mainBranchSharePct, optConcurrency, cancelReductionPct]);

  const loadPreset = (presetId: string) => {
    const p = PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setFiles((prev) => {
      const exists = prev.some((f) => f.path === p.filePath);
      return exists
        ? prev.map((f) => (f.path === p.filePath ? { path: p.filePath, content: p.yaml } : f))
        : [{ path: p.filePath, content: p.yaml }, ...prev];
    });
    setActivePath(p.filePath);
    setIsPublic(p.isPublic);
    setRunsPerMonth(p.runsPerMonth);
    setAvgMinPerJob(p.avgMinPerJob);
    setSelectedJob(null);
    setFetchStatus({ kind: 'idle', msg: '' });
  };

  const ingestFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const loaded: LoadedFile[] = [];
    for (const file of Array.from(fileList)) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const entries = unzipSync(buf);
        for (const [name, data] of Object.entries(entries)) {
          if (/\.ya?ml$/i.test(name) && !name.includes('__MACOSX')) {
            loaded.push({ path: name, content: strFromU8(data) });
          }
        }
      } else if (/\.ya?ml$/i.test(file.name)) {
        loaded.push({ path: file.name, content: await file.text() });
      }
    }
    if (loaded.length === 0) {
      setFetchStatus({ kind: 'err', msg: 'No .yml/.yaml files found in dropped selection.' });
      return;
    }
    setFiles((prev) => {
      const map = new Map(prev.map((f) => [f.path, f]));
      for (const item of loaded) map.set(item.path, item);
      return [...map.values()];
    });
    setActivePath(loaded[0].path);
    setSelectedJob(null);
    setFetchStatus({ kind: 'ok', msg: `Loaded ${loaded.length} workflow file(s) locally (zero upload).` });
  };

  const handleFetchRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = repoSlug.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '');
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(cleaned)) {
      setFetchStatus({ kind: 'err', msg: 'Use format owner/repo (e.g. actions/starter-workflows).' });
      return;
    }
    const cacheKey = `wxray_repo_${cleaned}`;
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as LoadedFile[];
      if (parsed.length > 0) {
        setFiles(parsed);
        setActivePath(parsed[0].path);
        setSelectedJob(null);
        setFetchStatus({ kind: 'ok', msg: `Loaded ${parsed.length} workflow(s) for ${cleaned} (cached).` });
        return;
      }
    }
    setFetchStatus({ kind: 'loading', msg: `Fetching .github/workflows from ${cleaned}...` });
    try {
      const res = await fetch(`https://api.github.com/repos/${cleaned}/contents/.github/workflows`);
      if (res.status === 403 || res.status === 429) {
        setFetchStatus({
          kind: 'err',
          msg: 'GitHub unauthenticated API rate limit reached (60 req/h). Drop local .yml or .zip files directly instead.',
        });
        return;
      }
      if (!res.ok) {
        setFetchStatus({ kind: 'err', msg: `Could not fetch ${cleaned} (HTTP ${res.status}). Check repo visibility or drop a .zip.` });
        return;
      }
      const list = (await res.json()) as { name: string; download_url?: string }[];
      const yamlItems = list.filter((x) => /\.ya?ml$/i.test(x.name) && x.download_url).slice(0, 12);
      if (yamlItems.length === 0) {
        setFetchStatus({ kind: 'err', msg: `No workflows found in ${cleaned}/.github/workflows.` });
        return;
      }
      const fetched: LoadedFile[] = [];
      for (const item of yamlItems) {
        const r = await fetch(item.download_url!);
        if (r.ok) fetched.push({ path: `.github/workflows/${item.name}`, content: await r.text() });
      }
      sessionStorage.setItem(cacheKey, JSON.stringify(fetched));
      setFiles(fetched);
      setActivePath(fetched[0].path);
      setIsPublic(true);
      setSelectedJob(null);
      setFetchStatus({ kind: 'ok', msg: `Fetched ${fetched.length} workflow(s) from ${cleaned} (public = $0.00/min).` });
    } catch {
      setFetchStatus({ kind: 'err', msg: 'Network error fetching GitHub API. Offline .yml/.zip drop always works.' });
    }
  };

  const downloadSarifBundle = (allFiles: boolean) => {
    const payload = allFiles ? repoRollup.analyses : analysis ? [analysis] : [];
    if (payload.length === 0) return;
    const sarif = toSarif(payload, WORKFLOWXRAY_VERSION);
    const blob = new Blob([JSON.stringify(sarif, null, 2)], { type: 'application/sarif+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = allFiles
      ? 'workflowxray-repo.sarif'
      : `${activeFile.path.split('/').pop()?.replace(/\.ya?ml$/i, '') || 'workflow'}.sarif`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyMarkdown = async () => {
    if (!analysis) return;
    await navigator.clipboard.writeText(toMarkdownReport(analysis));
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
  };

  const handleApplyAutofix = () => {
    if (!autofix || autofix.changes.length === 0) return;
    updateActiveContent(autofix.fixedYaml);
  };

  const critHigh = analysis ? analysis.counts.CRITICAL + analysis.counts.HIGH : 0;
  const anyWhatIfActive = optSlimLinux || optGateMacos || optConcurrency;

  return (
    <div
      className="flex min-h-screen flex-col bg-[#080c14] text-slate-100"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void ingestFiles(e.dataTransfer.files);
      }}
    >
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#080c14]/85 backdrop-blur-sm">
          <div className="rounded-lg border-2 border-dashed border-amber-400 bg-slate-900 px-10 py-8 text-center">
            <FolderUp className="mx-auto mb-3 h-10 w-10 text-amber-400" />
            <div className="text-base font-bold uppercase tracking-wide text-white">Drop .yml, .yaml, or .zip workflows</div>
            <div className="mt-1 font-mono text-xs text-slate-400">Parsed locally in RAM — zero network uploads</div>
          </div>
        </div>
      )}

      {/* Blueprint Command Header */}
      <header className="border-b border-slate-800 bg-[#0b111d] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-amber-400/50 bg-amber-400/10 text-amber-300">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-mono text-base font-bold tracking-tight text-white">WORKFLOW<span className="text-amber-400">XRAY</span></h1>
                <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                  v{WORKFLOWXRAY_VERSION} · Apache-2.0
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Spec-exact GitHub Actions Matrix · 14 Security Rules · 2026 USD Cost &amp; What-If Simulator · SARIF 2.1.0
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded border border-slate-700 bg-slate-950 p-0.5 text-[11px] font-semibold" role="group" aria-label="Repository billing mode">
              <button
                type="button"
                aria-pressed={!isPublic}
                onClick={() => setIsPublic(false)}
                className={`flex items-center gap-1 rounded-sm px-2 py-1 font-mono transition ${
                  !isPublic ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Lock className="h-3 w-3" /> Private
              </button>
              <button
                type="button"
                aria-pressed={isPublic}
                onClick={() => setIsPublic(true)}
                className={`flex items-center gap-1 rounded-sm px-2 py-1 font-mono transition ${
                  isPublic ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="h-3 w-3" /> Public $0
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-200 hover:border-amber-400/60 hover:text-white focus:outline-none focus:ring-2 focus:ring-amber-400/60"
            >
              <FolderUp className="h-3.5 w-3.5 text-amber-400" />
              Drop .yml/.zip
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".yml,.yaml,.zip"
              multiple
              aria-label="Upload workflow YAML or ZIP files"
              className="hidden"
              onChange={(e) => void ingestFiles(e.target.files)}
            />

            <button
              type="button"
              onClick={() => downloadSarifBundle(false)}
              disabled={!analysis}
              className="flex items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] font-medium text-slate-200 hover:border-cyan-400/60 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-cyan-400/60"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              SARIF
            </button>

            <button
              type="button"
              onClick={() => void handleCopyMarkdown()}
              disabled={!analysis}
              className="flex items-center gap-1.5 rounded bg-amber-400 px-2.5 py-1.5 font-mono text-[11px] font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-amber-300"
            >
              {copiedMd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMd ? 'Copied!' : 'PR Markdown'}
            </button>
          </div>
        </div>

        {/* Presets & secondary owner/repo fetch row */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Presets:</span>
            {PRESETS.map((p) => {
              const active = activePath === p.filePath;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => loadPreset(p.id)}
                  className={`rounded border px-2 py-1 text-[11px] font-medium transition focus:outline-none focus:ring-2 focus:ring-amber-400/50 ${
                    active
                      ? 'border-amber-400/70 bg-amber-400/15 text-amber-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={(e) => void handleFetchRepo(e)} className="flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Github className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                aria-label="Optional public GitHub repository owner/repo"
                value={repoSlug}
                onChange={(e) => setRepoSlug(e.target.value)}
                placeholder="owner/repo (public)"
                className="w-40 rounded border border-slate-800 bg-slate-950 py-1 pl-7 pr-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none sm:w-48"
              />
            </div>
            <button
              type="submit"
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-200 hover:bg-slate-800"
            >
              Fetch
            </button>
          </form>
        </div>

        {/* Multi-Workflow Repository Rollup Strip */}
        {files.length > 1 && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/90 px-3 py-1.5 font-mono text-[10.5px]">
            <div className="flex flex-wrap items-center gap-3 text-slate-300">
              <span className="flex items-center gap-1 font-semibold text-amber-300">
                <Layers className="h-3.5 w-3.5" /> Repo Rollup ({repoRollup.analyses.length} files):
              </span>
              <span>
                Est. Total:{' '}
                <strong className="text-white">
                  ${repoRollup.totalMonthly.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/mo
                </strong>
              </span>
              <span>
                Total C/H:{' '}
                <strong className={repoRollup.totalCritHigh > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                  {repoRollup.totalCritHigh}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => downloadSarifBundle(true)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-cyan-300 hover:border-cyan-400/60"
            >
              Export All SARIF 2.1.0
            </button>
          </div>
        )}

        {fetchStatus.kind !== 'idle' && (
          <div
            role="status"
            className={`mt-2 rounded border px-3 py-1.5 font-mono text-[11px] ${
              fetchStatus.kind === 'err'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : fetchStatus.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-slate-700 bg-slate-900 text-slate-300'
            }`}
          >
            {fetchStatus.msg}
          </div>
        )}
      </header>

      {/* Main Workspace */}
      <div className="grid flex-1 grid-cols-1 gap-3 p-3 sm:p-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        {/* Left Pane: File Switcher + YAML Editor + Cost Sliders */}
        <aside className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-[#0b111d] p-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-300">
              <FileCode2 className="h-3.5 w-3.5 text-amber-400" />
              Workflow ({files.length})
            </div>
            <span className="font-mono text-[10px] text-slate-500">Offline · JS-YAML</span>
          </div>

          <select
            aria-label="Select workflow file"
            value={activeFile.path}
            onChange={(e) => {
              setActivePath(e.target.value);
              setSelectedJob(null);
            }}
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-amber-200 focus:border-amber-400 focus:outline-none"
          >
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>

          <textarea
            value={activeFile.content}
            onChange={(e) => updateActiveContent(e.target.value)}
            spellCheck={false}
            aria-label="Workflow YAML editor"
            className="min-h-[270px] flex-1 resize-none rounded border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 focus:border-amber-400/70 focus:outline-none"
          />

          {/* 2026 Cost Simulator Sliders */}
          <div className="rounded border border-slate-800 bg-slate-950 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-300">
                2026 Billing Model
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                {isPublic ? 'Public $0.00' : 'Per-min ceil'}
              </span>
            </div>
            <div className="space-y-2">
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-400">Runs / month</span>
                  <span className="font-bold text-amber-300">{runsPerMonth}</span>
                </div>
                <input
                  type="range"
                  aria-label="Estimated workflow runs per month"
                  min={10}
                  max={2000}
                  step={10}
                  value={runsPerMonth}
                  onChange={(e) => setRunsPerMonth(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span className="text-slate-400">Minutes / job</span>
                  <span className="font-bold text-amber-300">{avgMinPerJob}m</span>
                </div>
                <input
                  type="range"
                  aria-label="Estimated minutes per job"
                  min={1}
                  max={30}
                  step={1}
                  value={avgMinPerJob}
                  onChange={(e) => setAvgMinPerJob(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
              </div>
            </div>
            <div className="mt-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] leading-relaxed text-slate-400">
              USD/min: slim $0.002 · arm $0.005 · x64 $0.006 · win $0.010 ·{' '}
              <span className="text-amber-300">mac $0.062</span>
            </div>
          </div>
        </aside>

        {/* Right Pane */}
        <main className="flex min-w-0 flex-col gap-3">
          {parseError && (
            <div role="alert" className="flex items-center gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>YAML parse error: {parseError}</span>
            </div>
          )}

          {/* 4 Blueprint KPI Cards */}
          {analysis && (
            <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-[#0b111d] p-3">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Monthly Cost</span>
                  <DollarSign className="h-3.5 w-3.5 text-amber-400" />
                </div>
                <div className={`mt-1 font-mono text-xl font-bold sm:text-2xl ${analysis.monthlyCostUsd > MONTHLY_POOLS_USD.team ? 'text-amber-300' : 'text-cyan-300'}`}>
                  ${analysis.monthlyCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {isPublic
                    ? 'Public ($0.00/min)'
                    : `Free $${MONTHLY_POOLS_USD.free}: ${analysis.poolCoveragePct.free}% covered`}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0b111d] p-3">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Critical / High</span>
                  {critHigh > 0 ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                </div>
                <div className={`mt-1 font-mono text-xl font-bold sm:text-2xl ${critHigh > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {critHigh}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {analysis.counts.CRITICAL}C · {analysis.counts.HIGH}H · {analysis.counts.MEDIUM}M · {analysis.counts.LOW}L
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0b111d] p-3">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Expanded Jobs</span>
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-white sm:text-2xl">{analysis.totalJobsPerRun}</div>
                <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                  {analysis.jobs.length} def(s) · ${analysis.costPerRunUsd.toFixed(4)}/run
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#0b111d] p-3">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Parse Latency</span>
                  <Clock className="h-3.5 w-3.5 text-emerald-400" />
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-300 sm:text-2xl">{analysis.parseMs} ms</div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                  {analysis.triggers.slice(0, 3).join(', ') || 'none'}
                </div>
              </div>
            </div>
          )}

          {/* Execution DAG */}
          {analysis && (
            <section className="rounded-lg border border-slate-800 bg-[#0b111d] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-200">
                    DAG — <span className="text-amber-300">{analysis.name}</span>
                  </h2>
                  {selectedJob && (
                    <button
                      type="button"
                      onClick={() => setSelectedJob(null)}
                      className="rounded border border-amber-400/50 bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-200"
                    >
                      Job: {selectedJob} × (Esc)
                    </button>
                  )}
                </div>
                <span className="font-mono text-[10px] text-slate-500">
                  Click any node to filter findings &amp; inspect matrix expansion
                </span>
              </div>
              <DagView
                jobs={analysis.jobs}
                selectedJob={selectedJob}
                onSelectJob={(jid) => {
                  setSelectedJob(jid);
                  if (jid) {
                    const jobObj = analysis.jobs.find((j) => j.id === jid);
                    if (jobObj && jobObj.matrixCount > 1) setActiveTab('matrix');
                  }
                }}
                isPublic={isPublic}
              />
            </section>
          )}

          {/* Tabbed Inspector */}
          {analysis && autofix && (
            <section className="flex flex-1 flex-col rounded-lg border border-slate-800 bg-[#0b111d]">
              <div className="flex flex-wrap items-center justify-between gap-2 overflow-x-auto border-b border-slate-800 px-3 pt-1.5">
                <div className="flex items-center gap-1" role="tablist" aria-label="Workflow analysis panels">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'findings'}
                    onClick={() => setActiveTab('findings')}
                    className={`whitespace-nowrap border-b-2 px-2.5 py-2 font-mono text-[11px] font-semibold transition ${
                      activeTab === 'findings'
                        ? 'border-amber-400 text-amber-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Findings ({filteredFindings.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'matrix'}
                    onClick={() => setActiveTab('matrix')}
                    className={`whitespace-nowrap border-b-2 px-2.5 py-2 font-mono text-[11px] font-semibold transition ${
                      activeTab === 'matrix'
                        ? 'border-amber-400 text-amber-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Matrix Inspector ({matrixRows.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'autofix'}
                    onClick={() => setActiveTab('autofix')}
                    className={`flex items-center gap-1 whitespace-nowrap border-b-2 px-2.5 py-2 font-mono text-[11px] font-semibold transition ${
                      activeTab === 'autofix'
                        ? 'border-amber-400 text-amber-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Wrench className="h-3 w-3" />
                    Autofix Diff ({autofix.changes.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'cost'}
                    onClick={() => setActiveTab('cost')}
                    className={`flex items-center gap-1 whitespace-nowrap border-b-2 px-2.5 py-2 font-mono text-[11px] font-semibold transition ${
                      activeTab === 'cost'
                        ? 'border-amber-400 text-amber-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <TrendingDown className="h-3 w-3" />
                    Cost &amp; What-If
                  </button>
                </div>

                {activeTab === 'autofix' && autofix.changes.length > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyAutofix}
                    className="mb-1.5 flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    <Sparkles className="h-3 w-3" /> Apply Safe Diff
                  </button>
                )}
              </div>

              <div className="max-h-[360px] flex-1 overflow-auto p-3.5">
                {/* Tab 1: Findings */}
                {activeTab === 'findings' && (
                  filteredFindings.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <ShieldCheck className="mb-2 h-8 w-8 text-emerald-400" />
                      <div className="font-mono text-sm font-semibold text-emerald-300">Clean across rules GHA-001..GHA-014</div>
                      <div className="mt-1 text-xs text-slate-400">
                        Complement with <span className="font-mono text-slate-300">zizmor</span> or{' '}
                        <span className="font-mono text-slate-300">actionlint</span> for deep taint/expression checking.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredFindings.map((f, idx) => (
                        <div key={`${f.id}-${f.job}-${idx}`} className="rounded border border-slate-800 bg-slate-950 p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${SEV_BADGE_CLASSES[f.severity]}`}>
                              {f.severity}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-amber-300">{f.id}</span>
                            <span className="text-xs font-semibold text-slate-100">{f.title.replace(/`/g, '')}</span>
                            <span className="ml-auto font-mono text-[10px] text-slate-500">
                              {f.job} · L{f.line}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{f.detail.replace(/`/g, '')}</p>
                          <pre className="mt-2 overflow-x-auto rounded border border-slate-800 bg-[#0b111d] px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                            {f.fixHint}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {/* Tab 2: Spec-Exact Matrix Expansion Inspector */}
                {activeTab === 'matrix' && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        Official GitHub Actions semantics: <code className="text-cyan-300">exclude</code> applied first, then{' '}
                        <code className="text-amber-300">include</code> matched only against base combos (zero phantom jobs).
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {matrixRows.length} resolved job(s){matrixRows.some((m) => m.exceedsLimit) ? ' · EXCEEDS 256 LIMIT' : ''}
                      </span>
                    </div>
                    <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-slate-800 bg-slate-900 text-[10px] uppercase text-slate-400">
                          <tr>
                            <th className="px-3 py-2">#</th>
                            <th className="px-3 py-2">Job</th>
                            <th className="px-3 py-2">Origin</th>
                            <th className="px-3 py-2">Resolved Runner</th>
                            <th className="px-3 py-2">Matrix Variables</th>
                            <th className="px-3 py-2 text-right">$/Run</th>
                            <th className="px-3 py-2 text-right">$/Mo</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {matrixRows.slice(0, 64).map((m, i) => {
                            const kv = Object.entries(m.combo);
                            return (
                              <tr key={`${m.jobId}-${i}`} className="hover:bg-slate-900/60">
                                <td className="px-3 py-1.5 text-slate-500">{m.idx}</td>
                                <td className="px-3 py-1.5 font-semibold text-slate-200">{m.jobId}</td>
                                <td className="px-3 py-1.5">
                                  <span className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${PROV_CLASSES[m.provenance] || PROV_CLASSES.default}`}>
                                    {m.provenance}
                                  </span>
                                </td>
                                <td className={`px-3 py-1.5 ${m.runnerLabel === 'macOS' ? 'text-amber-300 font-semibold' : 'text-cyan-300'}`}>
                                  {m.runnerLabel}
                                </td>
                                <td className="px-3 py-1.5 text-slate-300">
                                  {kv.length === 0 ? '—' : kv.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}
                                </td>
                                <td className="px-3 py-1.5 text-right text-slate-300">${m.costPerRunUsd.toFixed(4)}</td>
                                <td className="px-3 py-1.5 text-right font-semibold text-amber-300">${m.monthlyCostUsd.toFixed(2)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {matrixRows.length > 64 && (
                      <div className="font-mono text-[10px] text-slate-500">Showing first 64 of {matrixRows.length} resolved jobs.</div>
                    )}
                  </div>
                )}

                {/* Tab 3: Safe Autofix Diff */}
                {activeTab === 'autofix' && (
                  <div className="space-y-3">
                    {autofix.changes.length === 0 ? (
                      <div className="rounded border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-slate-300">
                        No automatic safe text edits needed for this workflow.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950 font-mono text-[11px]">
                        {autofix.diffRows.map((row, i) => (
                          <div
                            key={i}
                            className={`flex gap-3 whitespace-pre px-3 py-0.5 ${
                              row.type === 'add'
                                ? 'bg-emerald-500/15 text-emerald-200'
                                : row.type === 'del'
                                ? 'bg-rose-500/15 text-rose-200 line-through decoration-rose-400/60'
                                : 'text-slate-400'
                            }`}
                          >
                            <span className="w-7 shrink-0 select-none text-right text-slate-600">{row.oldLine ?? ''}</span>
                            <span className="w-7 shrink-0 select-none text-right text-slate-600">{row.newLine ?? ''}</span>
                            <span className="w-3 shrink-0 select-none">{row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}</span>
                            <span>{row.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {autofix.manualActions.length > 0 && (
                      <div className="rounded border border-amber-500/30 bg-amber-500/10 p-3">
                        <div className="mb-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-amber-200">
                          Manual Verification Required (Zero Invented Commit SHAs)
                        </div>
                        <ul className="list-disc space-y-1 pl-4 text-[11px] text-amber-100/90">
                          {autofix.manualActions.map((act, i) => (
                            <li key={i}>{act}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 4: Cost & What-If Optimization Simulator */}
                {activeTab === 'cost' && (
                  <div className="space-y-4">
                    {/* Configurable Transparent What-If Simulator */}
                    <div className="rounded border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-300">
                            Illustrative What-If Cost Estimator
                          </div>
                          <div className="text-[11px] text-slate-400">
                            User-configurable assumptions only — not guaranteed savings. Actual bills depend on branch/PR ratios.
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="text-xs text-slate-400">
                            ${analysis.monthlyCostUsd.toFixed(2)} →{' '}
                            <strong className="text-base text-emerald-300">${whatIf.optimizedMonthly.toFixed(2)}/mo</strong>
                          </div>
                          <div className="text-[10.5px] font-bold text-amber-300">
                            {anyWhatIfActive
                              ? `Est. diff: -$${whatIf.savedUsd.toFixed(2)}/mo (${whatIf.savedPct}%)`
                              : 'Enable scenarios below'}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-3">
                        <div className="rounded border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-200 space-y-2">
                          <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" checked={optSlimLinux} onChange={(e) => setOptSlimLinux(e.target.checked)} className="accent-amber-400" />
                            <span>Migrate Linux x64 target</span>
                          </label>
                          <select
                            aria-label="Target Linux runner class"
                            value={linuxTarget}
                            onChange={(e) => setLinuxTarget(e.target.value as 'ubuntu-slim' | 'ubuntu-arm')}
                            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[10px] text-slate-200"
                          >
                            <option value="ubuntu-slim">ubuntu-slim ($0.002/m)</option>
                            <option value="ubuntu-arm">ubuntu-arm ($0.005/m)</option>
                          </select>
                          <div className="text-[9.5px] text-slate-500">Verify tool/Docker compatibility (e.g. gh-slimify) first.</div>
                        </div>
                        <div className="rounded border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-200 space-y-2">
                          <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" checked={optGateMacos} onChange={(e) => setOptGateMacos(e.target.checked)} className="accent-amber-400" />
                            <span>Gate macOS to <code>main</code></span>
                          </label>
                          <div>
                            <div className="flex justify-between font-mono text-[10px] text-slate-400">
                              <span>Assumed main share</span>
                              <span className="text-amber-300">{mainBranchSharePct}%</span>
                            </div>
                            <input
                              type="range"
                              aria-label="Assumed percentage of runs on main branch"
                              min={5}
                              max={80}
                              step={5}
                              value={mainBranchSharePct}
                              onChange={(e) => setMainBranchSharePct(Number(e.target.value))}
                              className="w-full accent-amber-400"
                            />
                          </div>
                        </div>
                        <div className="rounded border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-200 space-y-2">
                          <label className="flex cursor-pointer items-center gap-2">
                            <input type="checkbox" checked={optConcurrency} onChange={(e) => setOptConcurrency(e.target.checked)} className="accent-amber-400" />
                            <span><code>cancel-in-progress</code></span>
                          </label>
                          <div>
                            <div className="flex justify-between font-mono text-[10px] text-slate-400">
                              <span>Assumed cancelled runs</span>
                              <span className="text-amber-300">{cancelReductionPct}%</span>
                            </div>
                            <input
                              type="range"
                              aria-label="Assumed percentage of superseded PR runs cancelled"
                              min={5}
                              max={60}
                              step={5}
                              value={cancelReductionPct}
                              onChange={(e) => setCancelReductionPct(Number(e.target.value))}
                              className="w-full accent-amber-400"
                            />
                          </div>
                        </div>
                      </div>
                      {anyWhatIfActive && (
                        <div className="mt-2 font-mono text-[10px] text-slate-400">
                          Active assumptions:{' '}
                          {[
                            optSlimLinux ? `Linux x64 → ${linuxTarget} ($${RUNNER_RATES_2026_USD[linuxTarget].toFixed(3)}/m)` : null,
                            optGateMacos ? `macOS on ${mainBranchSharePct}% of runs` : null,
                            optConcurrency ? `${cancelReductionPct}% cancelled superseded runs` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                      {(['free', 'team', 'enterprise'] as const).map((tier) => {
                        const pool = MONTHLY_POOLS_USD[tier];
                        const over = analysis.poolOverageUsd[tier];
                        const pct = analysis.poolCoveragePct[tier];
                        return (
                          <div key={tier} className="rounded border border-slate-800 bg-slate-950 p-3">
                            <div className="flex items-center justify-between font-mono text-[10.5px] uppercase text-slate-400">
                              <span>{tier} Pool</span>
                              <span className="font-bold text-slate-200">${pool}/mo</span>
                            </div>
                            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                              <div
                                className={`h-full rounded-full ${over > 0 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                                style={{ width: `${Math.min(100, isPublic ? 0 : Math.round((analysis.monthlyCostUsd / pool) * 100))}%` }}
                              />
                            </div>
                            <div className="mt-1.5 font-mono text-[10px] text-slate-400">
                              {isPublic
                                ? 'Public repo: $0.00 overage'
                                : over > 0
                                ? `Overage: $${over.toFixed(2)}/mo (${pct}% covered)`
                                : `Within pool (${pct}% headroom)`}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="overflow-x-auto rounded border border-slate-800 bg-slate-950">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-slate-800 bg-slate-900 text-[10px] uppercase text-slate-400">
                          <tr>
                            <th className="px-3 py-2">Runner Class</th>
                            <th className="px-3 py-2">2026 Rate/min</th>
                            <th className="px-3 py-2">Jobs/Run</th>
                            <th className="px-3 py-2">Min/Run</th>
                            <th className="px-3 py-2 text-right">$/Run</th>
                            <th className="px-3 py-2 text-right">$/Month</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {analysis.costByRunner.map((r) => (
                            <tr key={r.label}>
                              <td className="px-3 py-2 font-semibold text-slate-200">{r.label}</td>
                              <td className="px-3 py-2 text-slate-400">${r.rate.toFixed(3)}</td>
                              <td className="px-3 py-2 text-slate-300">{r.jobs}</td>
                              <td className="px-3 py-2 text-slate-300">{r.minutesPerRun}</td>
                              <td className="px-3 py-2 text-right text-cyan-300">${r.costPerRunUsd.toFixed(4)}</td>
                              <td className="px-3 py-2 text-right font-bold text-amber-300">${r.monthlyCostUsd.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </main>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0b111d] px-5 py-2 font-mono text-[10px] text-slate-500">
        <span>
          WorkflowXRay v{WORKFLOWXRAY_VERSION} · Apache-2.0 · Official 2026 GitHub Actions matrix &amp; billing semantics · Zero uploads
        </span>
        <span>
          Complements <a className="text-slate-400 underline hover:text-amber-300" href="https://github.com/zizmorcore/zizmor" target="_blank" rel="noreferrer">zizmor</a> &amp;{' '}
          <a className="text-slate-400 underline hover:text-amber-300" href="https://github.com/rhysd/actionlint" target="_blank" rel="noreferrer">actionlint</a>
        </span>
      </footer>
    </div>
  );
}
