import { useMemo } from 'react';
import type { JobNode } from '../../shared/engine.mjs';

interface DagViewProps {
  jobs: JobNode[];
  selectedJob: string | null;
  onSelectJob: (jobId: string | null) => void;
  isPublic: boolean;
}

const SEV_STYLE: Record<string, { border: string; glow: string; badge: string; edge: string }> = {
  CRITICAL: {
    border: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.25)',
    badge: '#e11d48',
    edge: '#fb7185',
  },
  HIGH: {
    border: '#f59e0b',
    glow: 'rgba(245, 158, 11, 0.22)',
    badge: '#d97706',
    edge: '#f59e0b',
  },
  MEDIUM: {
    border: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.16)',
    badge: '#0284c7',
    edge: '#38bdf8',
  },
  LOW: {
    border: '#94a3b8',
    glow: 'rgba(148, 163, 184, 0.12)',
    badge: '#475569',
    edge: '#64748b',
  },
  CLEAN: {
    border: '#34d399',
    glow: 'rgba(52, 211, 153, 0.16)',
    badge: '#059669',
    edge: '#34d399',
  },
};

const NODE_W = 228;
const NODE_H = 88;
const COL_GAP = 72;
const ROW_GAP = 26;
const PAD_X = 30;
const PAD_Y = 26;

export default function DagView({ jobs, selectedJob, onSelectJob, isPublic }: DagViewProps) {
  const layout = useMemo(() => {
    const layers = new Map<number, JobNode[]>();
    let maxLayer = 0;
    for (const j of jobs) {
      maxLayer = Math.max(maxLayer, j.layer);
      const list = layers.get(j.layer) || [];
      list.push(j);
      layers.set(j.layer, list);
    }

    let maxRows = 1;
    for (const list of layers.values()) {
      maxRows = Math.max(maxRows, list.length);
    }

    const totalW = Math.max(580, PAD_X * 2 + (maxLayer + 1) * NODE_W + maxLayer * COL_GAP);
    const totalH = Math.max(220, PAD_Y * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP);

    const positions = new Map<string, { x: number; y: number; job: JobNode }>();
    for (let l = 0; l <= maxLayer; l++) {
      const list = layers.get(l) || [];
      const colH = list.length * NODE_H + Math.max(0, list.length - 1) * ROW_GAP;
      const startY = (totalH - colH) / 2;
      list.forEach((job, idx) => {
        positions.set(job.id, {
          x: PAD_X + l * (NODE_W + COL_GAP),
          y: startY + idx * (NODE_H + ROW_GAP),
          job,
        });
      });
    }

    const edges: { from: string; to: string; x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
    for (const j of jobs) {
      const target = positions.get(j.id);
      if (!target) continue;
      for (const n of j.needs) {
        const src = positions.get(n);
        if (!src) continue;
        const sev = j.maxSeverity === 'CRITICAL' || src.job.maxSeverity === 'CRITICAL'
          ? 'CRITICAL'
          : j.maxSeverity === 'HIGH' || src.job.maxSeverity === 'HIGH'
          ? 'HIGH'
          : j.maxSeverity;
        edges.push({
          from: n,
          to: j.id,
          x1: src.x + NODE_W,
          y1: src.y + NODE_H / 2,
          x2: target.x,
          y2: target.y + NODE_H / 2,
          color: (SEV_STYLE[sev] || SEV_STYLE.CLEAN).edge,
        });
      }
    }

    return { totalW, totalH, positions, edges };
  }, [jobs]);

  if (jobs.length === 0) {
    return (
      <div className="flex h-52 items-center justify-center text-sm text-slate-400">
        No jobs found in this workflow YAML.
      </div>
    );
  }

  return (
    <div className="wx-grid-bg relative overflow-x-auto overflow-y-auto rounded-lg border border-slate-800/90 bg-slate-950/90">
      <svg
        viewBox={`0 0 ${layout.totalW} ${layout.totalH}`}
        className="block h-auto min-h-[210px] w-full max-w-full"
        style={{ minWidth: Math.min(layout.totalW, 640) }}
        onClick={() => onSelectJob(null)}
      >
        <defs>
          {Object.entries(SEV_STYLE).map(([k, v]) => (
            <marker
              key={k}
              id={`arrow-${k}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill={v.edge} />
            </marker>
          ))}
        </defs>

        {layout.edges.map((e) => {
          const mx = (e.x1 + e.x2) / 2;
          const active = selectedJob === null || selectedJob === e.from || selectedJob === e.to;
          const markerKey =
            Object.entries(SEV_STYLE).find(([, s]) => s.edge === e.color)?.[0] || 'CLEAN';
          return (
            <path
              key={`${e.from}->${e.to}`}
              d={`M ${e.x1} ${e.y1} C ${mx} ${e.y1}, ${mx} ${e.y2}, ${e.x2 - 2} ${e.y2}`}
              fill="none"
              stroke={e.color}
              strokeWidth={active ? 2.4 : 1.3}
              strokeOpacity={active ? 0.9 : 0.25}
              markerEnd={`url(#arrow-${markerKey})`}
            />
          );
        })}

        {[...layout.positions.values()].map(({ x, y, job }) => {
          const st = SEV_STYLE[job.maxSeverity] || SEV_STYLE.CLEAN;
          const isSelected = selectedJob === job.id;
          const dimmed = selectedJob !== null && !isSelected;
          const runnerText = job.isReusableCall ? 'reusable workflow' : job.runners.join(' · ') || 'ubuntu';
          const shortName = job.name.length > 26 ? `${job.name.slice(0, 24)}…` : job.name;
          const shortRunner = runnerText.length > 22 ? `${runnerText.slice(0, 20)}…` : runnerText;
          const costLabel = job.isReusableCall
            ? 'external'
            : isPublic
            ? '$0.00/run'
            : `$${job.costPerRunUsd.toFixed(3)}/run`;

          return (
            <g
              key={job.id}
              transform={`translate(${x}, ${y})`}
              className="cursor-pointer transition-opacity"
              style={{ opacity: dimmed ? 0.45 : 1 }}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectJob(isSelected ? null : job.id);
              }}
            >
              <rect
                x="0"
                y="0"
                width={NODE_W}
                height={NODE_H}
                rx="11"
                fill="#0f172a"
                stroke={isSelected ? '#22d3ee' : st.border}
                strokeWidth={isSelected ? 2.6 : 1.6}
                style={{ filter: `drop-shadow(0 6px 14px ${st.glow})` }}
              />
              {/* Top accent bar */}
              <rect x="0" y="0" width={NODE_W} height="4" rx="2" fill={st.border} opacity="0.9" />

              {/* Severity pill */}
              <rect x="12" y="13" width="68" height="16" rx="4" fill={st.badge} />
              <text
                x="46"
                y="24"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {job.maxSeverity}
              </text>

              {/* Matrix count pill */}
              <rect x={NODE_W - 60} y="13" width="48" height="16" rx="4" fill="#1e293b" stroke="#334155" strokeWidth="1" />
              <text
                x={NODE_W - 36}
                y="24"
                textAnchor="middle"
                fill={job.matrixCount >= 4 ? '#fcd34d' : '#cbd5e1'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {job.matrixDynamic ? 'dyn' : `${job.matrixCount}×`}
              </text>

              {/* Job title */}
              <text
                x="12"
                y="49"
                fill="#f8fafc"
                fontSize="12.5"
                fontWeight="700"
                fontFamily="system-ui, -apple-system, sans-serif"
              >
                {shortName}
              </text>

              {/* Runner + cost row */}
              <text
                x="12"
                y="71"
                fill="#94a3b8"
                fontSize="10.5"
                fontFamily="ui-monospace, monospace"
              >
                {shortRunner}
              </text>
              <text
                x={NODE_W - 12}
                y="71"
                textAnchor="end"
                fill={job.costPerRunUsd >= 0.5 ? '#fbbf24' : '#67e8f9'}
                fontSize="10.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {costLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
