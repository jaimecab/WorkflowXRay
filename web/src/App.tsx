import { useCallback, useMemo, useRef, useState } from 'react';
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
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  DollarSign,
  Cpu,
  Clock,
  Globe,
  Lock,
} from 'lucide-react';
import {
  analyzeWorkflow,
  generateAutofix,
  MONTHLY_POOLS_USD,
  toMarkdownReport,
  toSarif,
  type Finding,
  type Severity,
} from '../../shared/engine.mjs';
import { PRESETS } from '../../shared/presets.mjs';
import DagView from './DagView.tsx';

interface LoadedFile {
  path: string;
  content: string;
}

type BottomTab = 'findings' | 'autofix' | 'cost';

const SEV_BADGE_CLASSES: Record<Severity, string> = {
  CRITICAL: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  HIGH: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  MEDIUM: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  LOW: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
};

export default function App() {
  const [files, setFiles] = useState<LoadedFile[]>(
    PRESETS.map((p) => ({ path: p.filePath, content: p.yaml }))
  );
  const [activePath, setActivePath] = useState<string>(PRESETS[0].filePath);
  const [isPublic, setIsPublic] = useState<boolean>(PRESETS[0].isPublic);
  const [runsPerMonth, setRunsPerMonth] = useState<number>(PRESETS[0].runsPerMonth);
  const [avgMinPerJob, setAvgMinPerJob] = useState<number>(PRESETS[0].avgMinPerJob);
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<BottomTab>('findings');
  const [repoSlug, setRepoSlug] = useState<string>('');
  const [fetchStatus, setFetchStatus] = useState<{ kind: 'idle' | 'loading' | 'ok' | 'err'; msg: string }>({
    kind: 'idle',
    msg: '',
  });
  const [copiedMd, setCopiedMd] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeFile = files.find((f) => f.path === activePath) || files[0];

  const updateActiveContent = useCallback(
    (newYaml: string) => {
      setFiles((prev) => prev.map((f) => (f.path === activeFile.path ? { ...f, content: newYaml } : f)));
    },
    [activeFile.path]
  );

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

  const autofix = useMemo(() => {
    if (!analysis) return null;
    return generateAutofix(activeFile.content, analysis);
  }, [activeFile.content, analysis]);

  const filteredFindings: Finding[] = useMemo(() => {
    if (!analysis) return [];
    if (!selectedJob) return analysis.findings;
    return analysis.findings.filter((f) => f.job === selectedJob || f.job === '(workflow)');
  }, [analysis, selectedJob]);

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
        if (r.ok) {
          fetched.push({ path: `.github/workflows/${item.name}`, content: await r.text() });
        }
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

  const handleExportSarif = () => {
    if (!analysis) return;
    const sarif = toSarif(analysis);
    const blob = new Blob([JSON.stringify(sarif, null, 2)], { type: 'application/sarif+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeFile.path.split('/').pop()?.replace(/\.ya?ml$/i, '') || 'workflow'}.sarif`;
    a.click();
    URL.revokeObjectURL(url);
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

  return (
    <div
      className="flex min-h-screen flex-col bg-slate-950 text-slate-100"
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
      {/* Drag overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-cyan-400 bg-slate-900/90 px-10 py-8 text-center">
            <FolderUp className="mx-auto mb-3 h-10 w-10 text-cyan-400" />
            <div className="text-lg font-semibold text-white">Drop .yml, .yaml, or .zip workflows</div>
            <div className="mt-1 text-xs text-slate-400">100% local in your browser — nothing leaves your machine</div>
          </div>
        </div>
      )}

      {/* Top Header */}
      <header className="border-b border-slate-800/90 bg-slate-950/95 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-indigo-500 text-slate-950 shadow-lg shadow-cyan-500/20">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">WorkflowXRay</h1>
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                  v0.1.0 · Local-First
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                GitHub Actions DAG Visualizer · 14 Security/Reliability Rules · 2026 USD Cost Simulator · SARIF 2.1.0
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Public / Private billing toggle */}
            <div className="flex items-center rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[11px] font-semibold">
              <button
                onClick={() => setIsPublic(false)}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  !isPublic ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Lock className="h-3 w-3" /> Private (USD)
              </button>
              <button
                onClick={() => setIsPublic(true)}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  isPublic ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Globe className="h-3 w-3" /> Public ($0)
              </button>
            </div>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/60 hover:text-white"
            >
              <FolderUp className="h-3.5 w-3.5 text-cyan-400" />
              Drop .yml / .zip
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".yml,.yaml,.zip"
              multiple
              className="hidden"
              onChange={(e) => void ingestFiles(e.target.files)}
            />

            <button
              onClick={handleExportSarif}
              disabled={!analysis}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/60 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-cyan-400" />
              Export SARIF
            </button>

            <button
              onClick={() => void handleCopyMarkdown()}
              disabled={!analysis}
              className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
            >
              {copiedMd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMd ? 'Copied PR MD' : 'Copy PR Markdown'}
            </button>
          </div>
        </div>

        {/* Presets & secondary owner/repo fetch row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Presets:</span>
            {PRESETS.map((p) => {
              const active = activePath === p.filePath;
              return (
                <button
                  key={p.id}
                  onClick={() => loadPreset(p.id)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-cyan-500/70 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={(e) => void handleFetchRepo(e)} className="flex items-center gap-1.5">
            <div className="relative flex items-center">
              <Github className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={repoSlug}
                onChange={(e) => setRepoSlug(e.target.value)}
                placeholder="owner/repo (optional)"
                className="w-48 rounded-md border border-slate-800 bg-slate-900 py-1 pl-8 pr-2 text-[11px] text-slate-200 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              Fetch
            </button>
          </form>
        </div>

        {fetchStatus.kind !== 'idle' && (
          <div
            className={`mt-2 rounded-md border px-3 py-1.5 text-[11px] ${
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
      <div className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[370px_1fr]">
        {/* Left Pane: File Switcher + YAML Editor + 2026 Cost Sliders */}
        <aside className="flex flex-col gap-3 rounded-xl border border-slate-800/90 bg-slate-900/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <FileCode2 className="h-4 w-4 text-cyan-400" />
              Workflow Files ({files.length})
            </div>
            <span className="font-mono text-[10px] text-slate-500">Offline · JS-YAML</span>
          </div>

          <select
            value={activeFile.path}
            onChange={(e) => {
              setActivePath(e.target.value);
              setSelectedJob(null);
            }}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-cyan-200 focus:border-cyan-500 focus:outline-none"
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
            className="min-h-[290px] flex-1 resize-none rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200 focus:border-cyan-500/70 focus:outline-none"
          />

          {/* 2026 Cost Simulator Sliders */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/90 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-200">2026 Cost Simulator</span>
              <span className="font-mono text-[10px] text-slate-500">
                {isPublic ? 'Public $0.00' : 'Per-min ceil'}
              </span>
            </div>
            <div className="space-y-2.5">
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Runs / month</span>
                  <span className="font-mono font-semibold text-cyan-300">{runsPerMonth}</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={2000}
                  step={10}
                  value={runsPerMonth}
                  onChange={(e) => setRunsPerMonth(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-slate-400">Est. minutes / job</span>
                  <span className="font-mono font-semibold text-cyan-300">{avgMinPerJob} min</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={30}
                  step={1}
                  value={avgMinPerJob}
                  onChange={(e) => setAvgMinPerJob(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>
            <div className="mt-2.5 border-t border-slate-800/80 pt-2 font-mono text-[10px] leading-relaxed text-slate-400">
              2026 USD/min: <span className="text-slate-300">slim $0.002</span> ·{' '}
              <span className="text-slate-300">arm $0.005</span> ·{' '}
              <span className="text-slate-300">x64 $0.006</span> ·{' '}
              <span className="text-slate-300">win $0.010</span> ·{' '}
              <span className="text-amber-300">mac $0.062</span>
            </div>
          </div>
        </aside>

        {/* Right Pane: KPIs + DAG + Tabs */}
        <main className="flex min-w-0 flex-col gap-3">
          {parseError && (
            <div className="flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>YAML parse error: {parseError}</span>
            </div>
          )}

          {/* 4 KPI Cards */}
          {analysis && (
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Est. Monthly Cost</span>
                  <DollarSign className="h-3.5 w-3.5 text-amber-400" />
                </div>
                <div className={`mt-1 font-mono text-2xl font-bold ${analysis.monthlyCostUsd > MONTHLY_POOLS_USD.team ? 'text-amber-300' : 'text-cyan-300'}`}>
                  ${analysis.monthlyCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {isPublic
                    ? 'Public repo ($0.00/min GitHub-hosted)'
                    : `Free pool $${MONTHLY_POOLS_USD.free}: ${analysis.poolCoveragePct.free}% covered`}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Critical / High Risks</span>
                  {critHigh > 0 ? (
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                </div>
                <div className={`mt-1 font-mono text-2xl font-bold ${critHigh > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {critHigh}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {analysis.counts.CRITICAL}C · {analysis.counts.HIGH}H · {analysis.counts.MEDIUM}M · {analysis.counts.LOW}L
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Expanded Jobs / Run</span>
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">{analysis.totalJobsPerRun}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {analysis.jobs.length} definition(s) · ${analysis.costPerRunUsd.toFixed(4)}/run
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>Parse Latency</span>
                  <Clock className="h-3.5 w-3.5 text-emerald-400" />
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-emerald-300">{analysis.parseMs} ms</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  Triggers: {analysis.triggers.slice(0, 3).join(', ') || 'none'}
                </div>
              </div>
            </div>
          )}

          {/* Interactive SVG DAG */}
          {analysis && (
            <section className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-semibold text-slate-200">
                    Execution DAG — <span className="text-cyan-300">{analysis.name}</span>
                  </h2>
                  {selectedJob && (
                    <button
                      onClick={() => setSelectedJob(null)}
                      className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200"
                    >
                      Filtered: {selectedJob} ×
                    </button>
                  )}
                </div>
                <span className="text-[10px] text-slate-400">
                  Click any job node to filter findings · Edges colored by downstream/upstream max severity
                </span>
              </div>
              <DagView
                jobs={analysis.jobs}
                selectedJob={selectedJob}
                onSelectJob={setSelectedJob}
                isPublic={isPublic}
              />
            </section>
          )}

          {/* Bottom Tabbed Panel */}
          {analysis && autofix && (
            <section className="flex flex-1 flex-col rounded-xl border border-slate-800/90 bg-slate-900/60">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 pt-2">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setActiveTab('findings')}
                    className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                      activeTab === 'findings'
                        ? 'border-cyan-400 text-cyan-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Security & Cost Findings ({filteredFindings.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('autofix')}
                    className={`flex items-center gap-1 border-b-2 px-3 py-2 text-xs font-semibold transition ${
                      activeTab === 'autofix'
                        ? 'border-cyan-400 text-cyan-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Safe Autofix Diff ({autofix.changes.length})
                  </button>
                  <button
                    onClick={() => setActiveTab('cost')}
                    className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                      activeTab === 'cost'
                        ? 'border-cyan-400 text-cyan-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Matrix & Cost Breakdown
                  </button>
                </div>

                {activeTab === 'autofix' && autofix.changes.length > 0 && (
                  <button
                    onClick={handleApplyAutofix}
                    className="mb-1.5 flex items-center gap-1 rounded-md bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                  >
                    <Sparkles className="h-3 w-3" /> Apply Safe Diff to Editor
                  </button>
                )}
              </div>

              <div className="max-h-[340px] flex-1 overflow-auto p-3.5">
                {/* Tab 1: Findings */}
                {activeTab === 'findings' && (
                  filteredFindings.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <ShieldCheck className="mb-2 h-8 w-8 text-emerald-400" />
                      <div className="text-sm font-semibold text-emerald-300">Clean across rules GHA-001..GHA-014</div>
                      <div className="mt-1 text-xs text-slate-400">
                        Tip: complement static rules with <span className="font-mono text-slate-300">zizmor</span> or{' '}
                        <span className="font-mono text-slate-300">actionlint</span> for deep taint/expression checking.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {filteredFindings.map((f, idx) => (
                        <div
                          key={`${f.id}-${f.job}-${idx}`}
                          className="rounded-lg border border-slate-800 bg-slate-950/90 p-3"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${SEV_BADGE_CLASSES[f.severity]}`}
                            >
                              {f.severity}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-cyan-300">{f.id}</span>
                            <span className="text-xs font-semibold text-slate-100">{f.title.replace(/`/g, '')}</span>
                            <span className="ml-auto font-mono text-[10px] text-slate-500">
                              {f.job} · L{f.line}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{f.detail.replace(/`/g, '')}</p>
                          <pre className="mt-2 overflow-x-auto rounded border border-slate-800/80 bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                            {f.fixHint}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {/* Tab 2: Safe Autofix Diff */}
                {activeTab === 'autofix' && (
                  <div className="space-y-3">
                    {autofix.changes.length === 0 ? (
                      <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">
                        No automatic safe text edits needed for this workflow.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 font-mono text-[11px]">
                        {autofix.diffRows.map((row, i) => (
                          <div
                            key={i}
                            className={`flex gap-3 px-3 py-0.5 whitespace-pre ${
                              row.type === 'add'
                                ? 'bg-emerald-500/15 text-emerald-200'
                                : row.type === 'del'
                                ? 'bg-rose-500/15 text-rose-200 line-through decoration-rose-400/60'
                                : 'text-slate-400'
                            }`}
                          >
                            <span className="w-8 shrink-0 text-right text-slate-600 select-none">
                              {row.oldLine ?? ''}
                            </span>
                            <span className="w-8 shrink-0 text-right text-slate-600 select-none">
                              {row.newLine ?? ''}
                            </span>
                            <span className="w-3 shrink-0 select-none">
                              {row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}
                            </span>
                            <span>{row.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {autofix.manualActions.length > 0 && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                        <div className="mb-1.5 text-[11px] font-semibold text-amber-200">
                          Manual / External Verification Required (WorkflowXRay never invents commit SHAs)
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

                {/* Tab 3: Matrix & Cost Breakdown */}
                {activeTab === 'cost' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      {(['free', 'team', 'enterprise'] as const).map((tier) => {
                        const pool = MONTHLY_POOLS_USD[tier];
                        const over = analysis.poolOverageUsd[tier];
                        const pct = analysis.poolCoveragePct[tier];
                        return (
                          <div key={tier} className="rounded-lg border border-slate-800 bg-slate-950 p-3">
                            <div className="flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-400">
                              <span>{tier} Pool</span>
                              <span className="font-mono font-bold text-slate-200">${pool}/mo</span>
                            </div>
                            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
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
                                : `Within included pool (${pct}% coverage headroom)`}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950">
                      <table className="w-full text-left font-mono text-[11px]">
                        <thead className="border-b border-slate-800 bg-slate-900/90 text-[10px] uppercase text-slate-400">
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
                              <td className="px-3 py-2 text-right font-bold text-amber-300">
                                ${r.monthlyCostUsd.toFixed(2)}
                              </td>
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

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 px-5 py-2 text-[10px] text-slate-500">
        <span>
          WorkflowXRay v0.1.0 · Apache-2.0 · 100% browser-local parsing (your YAML never leaves your device unless you fetch a public GitHub repo)
        </span>
        <span>
          Complements <a className="text-slate-400 underline hover:text-cyan-300" href="https://github.com/zizmorcore/zizmor" target="_blank" rel="noreferrer">zizmor</a> &amp;{' '}
          <a className="text-slate-400 underline hover:text-cyan-300" href="https://github.com/rhysd/actionlint" target="_blank" rel="noreferrer">actionlint</a>
        </span>
      </footer>
    </div>
  );
}
