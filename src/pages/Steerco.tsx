import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import html2canvas from 'html2canvas';
import {
  ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend, ReferenceLine,
} from 'recharts';
import {
  format, parseISO, differenceInDays, subDays, addDays, isValid,
} from 'date-fns';
import {
  Presentation, ChevronLeft, ChevronRight, Maximize2, Minimize2,
  Printer, Copy, Image, Check, Loader2, Calendar, AlertTriangle,
  CheckCircle2, Clock, Target, TrendingDown, ArrowRight, ShieldAlert,
  Scale, ListChecks, Layers, Sparkles,
} from 'lucide-react';
import { useTaskStore } from '../store/useTaskStore';
import { useDataStore } from '../store/useDataStore';
import { computeBurndown } from '../utils/burndown';
import {
  StatusBadge, SeverityBadge, MilestoneBadge, ProgressBar, Avatar,
} from '../components/ui/shared';
import type { Task, Milestone, Risk } from '../types';

type GanttRange = 'all' | 'quarter' | 'window';

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const RISK_COLOR: Record<string, string> = {
  critical: 'var(--danger)',
  high: 'var(--orange)',
  medium: 'var(--warning)',
  low: 'var(--success)',
};

function parseSafeDate(str?: string | null): Date | null {
  if (!str) return null;
  try {
    const d = parseISO(str);
    return isValid(d) ? d : null;
  } catch {
    return null;
  }
}

function getInitials(name?: string): string {
  if (!name) return '—';
  return name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

async function captureSlideElement(el: HTMLElement, scale = 2): Promise<Blob> {
  const canvas = await html2canvas(el, {
    scale,
    useCORS: true,
    backgroundColor: null,
    logging: false,
    onclone: (clonedDoc) => {
      const root = clonedDoc.documentElement;
      const computed = getComputedStyle(document.documentElement);
      const props = Array.from(computed).filter((p) => p.startsWith('--'));
      props.forEach((p) => root.style.setProperty(p, computed.getPropertyValue(p)));
    },
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to render slide image'));
    }, 'image/png');
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

interface SlideShellProps {
  slideNumber: number;
  totalSlides: number;
  title: string;
  subtitle: string;
  projectName: string;
  projectCode?: string;
  projectStatus: string;
  asOfDate: string;
  slideRef: React.RefObject<HTMLDivElement | null>;
  isPresentMode?: boolean;
  children: React.ReactNode;
}

function SlideShell({
  slideNumber,
  totalSlides,
  title,
  subtitle,
  projectName,
  projectCode,
  projectStatus,
  asOfDate,
  slideRef,
  isPresentMode = false,
  children,
}: SlideShellProps) {
  const [busy, setBusy] = useState<'copy' | 'save' | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!slideRef.current) return;
    setBusy('copy');
    try {
      const blob = await captureSlideElement(slideRef.current);
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } finally {
      setBusy(null);
    }
  }

  async function handleSave() {
    if (!slideRef.current) return;
    setBusy('save');
    try {
      const blob = await captureSlideElement(slideRef.current);
      const dateSlug = new Date().toISOString().split('T')[0];
      downloadBlob(blob, `steerco-slide-${slideNumber}-${dateSlug}.png`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={`steerco-slide-wrapper${isPresentMode ? ' present' : ''}`}>
      {/* Slide Toolbar (hidden in print & present mode) */}
      {!isPresentMode && (
        <div className="steerco-slide-toolbar no-print">
          <div className="flex items-center gap-2">
            <span className="steerco-slide-pill">Slide {slideNumber} / {totalSlides}</span>
            <span className="steerco-slide-toolbar-title">{title}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCopy}
              disabled={busy !== null}
              title="Copy slide as PNG to paste into PowerPoint"
            >
              {busy === 'copy' ? (
                <Loader2 size={13} className="ws-spin" />
              ) : copied ? (
                <Check size={13} color="var(--success)" />
              ) : (
                <Copy size={13} />
              )}
              <span>{copied ? 'Copied' : 'Copy Slide'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSave}
              disabled={busy !== null}
              title="Download slide as PNG"
            >
              {busy === 'save' ? <Loader2 size={13} className="ws-spin" /> : <Image size={13} />}
              <span>PNG</span>
            </button>
          </div>
        </div>
      )}

      {/* PowerPoint 16:9 Slide Canvas */}
      <div ref={slideRef} className="steerco-slide-canvas">
        <div className="steerco-slide-accent-bar" />

        {/* Slide Header */}
        <header className="steerco-slide-header">
          <div className="steerco-slide-header-left">
            <div className="steerco-slide-kicker">
              <span>{projectCode ? `${projectCode} · ` : ''}{projectName}</span>
              <span className="steerco-dot">•</span>
              <span>STEERING COMMITTEE</span>
            </div>
            <h2 className="steerco-slide-title">{title}</h2>
            <p className="steerco-slide-subtitle">{subtitle}</p>
          </div>
          <div className="steerco-slide-header-right">
            <StatusBadge status={projectStatus as any} />
            <span className="steerco-slide-date">{asOfDate}</span>
          </div>
        </header>

        {/* Slide Body */}
        <div className="steerco-slide-body">{children}</div>

        {/* Slide Footer */}
        <footer className="steerco-slide-footer">
          <span>{projectName} — Steering Committee Briefing</span>
          <span>Slide {slideNumber} of {totalSlides}</span>
        </footer>
      </div>
    </section>
  );
}

export default function Steerco() {
  const tasks = useTaskStore((s) => s.tasks);
  const {
    projectConfig,
    milestones,
    risks,
    issues,
    actions,
    decisions,
  } = useDataStore();

  const [viewMode, setViewMode] = useState<'deck' | 'present'>('deck');
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [ganttRange, setGanttRange] = useState<GanttRange>('all');
  const [showTasksOnGantt, setShowTasksOnGantt] = useState(true);
  const [includeClosedTasksOnGantt, setIncludeClosedTasksOnGantt] = useState(true);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const slideRef0 = useRef<HTMLDivElement | null>(null);
  const slideRef1 = useRef<HTMLDivElement | null>(null);
  const slideRef2 = useRef<HTMLDivElement | null>(null);
  const slideRef3 = useRef<HTMLDivElement | null>(null);
  const slideRefs = [slideRef0, slideRef1, slideRef2, slideRef3];

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayStr = useMemo(() => format(today, 'yyyy-MM-dd'), [today]);
  const asOfFormatted = useMemo(() => format(today, 'MMM d, yyyy'), [today]);

  const projectName = projectConfig?.name || 'Project Workspace';
  const projectCode = projectConfig?.code || '';
  const projectStatus = projectConfig?.status || 'on-track';

  // ── Core Metrics ─────────────────────────────────────────────
  const activeTasks = useMemo(() => tasks.filter((t) => !t.isBacklog), [tasks]);
  const doneTasks = useMemo(() => activeTasks.filter((t) => t.status === 'done'), [activeTasks]);
  const inProgressTasks = useMemo(() => activeTasks.filter((t) => t.status === 'in-progress'), [activeTasks]);
  const blockedTasks = useMemo(
    () => activeTasks.filter((t) => t.status === 'blocked' || t.status === 'waiting'),
    [activeTasks]
  );
  const plannedTasks = useMemo(
    () => activeTasks.filter((t) => t.status === 'planned' || t.status === 'ready' || t.status === 'backlog'),
    [activeTasks]
  );
  const overdueTasks = useMemo(
    () => activeTasks.filter((t) => t.dueDate && t.dueDate < todayStr && !['done', 'cancelled'].includes(t.status)),
    [activeTasks, todayStr]
  );

  const completionPct = activeTasks.length > 0
    ? Math.round((doneTasks.length / activeTasks.length) * 100)
    : 0;

  // Burndown
  const burndown = useMemo(
    () => computeBurndown(tasks, projectConfig, milestones),
    [tasks, projectConfig, milestones]
  );

  // Milestones
  const sortedMilestones = useMemo(
    () =>
      [...milestones]
        .filter((m) => m.status !== 'cancelled')
        .sort((a, b) => (a.targetDate || '9999-99-99').localeCompare(b.targetDate || '9999-99-99')),
    [milestones]
  );

  const completedMilestonesCount = sortedMilestones.filter((m) => m.status === 'completed').length;
  const atRiskMilestonesCount = sortedMilestones.filter(
    (m) => m.status === 'delayed' || m.status === 'at-risk'
  ).length;
  const upcomingMilestones = useMemo(
    () => sortedMilestones.filter((m) => m.status !== 'completed'),
    [sortedMilestones]
  );

  // Risks & Issues
  const openRisks = useMemo(
    () =>
      [...risks]
        .filter((r) => r.status !== 'closed' && r.status !== 'accepted')
        .sort((a, b) => {
          const sevDiff = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
          if (sevDiff !== 0) return sevDiff;
          return b.probability * b.impact - a.probability * a.impact;
        }),
    [risks]
  );
  const criticalHighRisksCount = openRisks.filter(
    (r) => r.severity === 'critical' || r.severity === 'high'
  ).length;

  const openIssues = useMemo(
    () =>
      [...issues]
        .filter((i) => ['open', 'in-progress', 'escalated'].includes(i.status))
        .sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9)),
    [issues]
  );

  // Next Steps: Open Actions & Pending SteerCo Decisions
  const openActions = useMemo(
    () =>
      [...actions]
        .filter((a) => a.status !== 'done' && a.status !== 'cancelled')
        .sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99')),
    [actions]
  );

  const pendingDecisions = useMemo(
    () =>
      [...decisions]
        .filter((d) => ['decision-required', 'under-discussion', 'proposed'].includes(d.status))
        .sort((a, b) => {
          if (a.status === 'decision-required' && b.status !== 'decision-required') return -1;
          if (b.status === 'decision-required' && a.status !== 'decision-required') return 1;
          return (a.deadline || '9999-99-99').localeCompare(b.deadline || '9999-99-99');
        }),
    [decisions]
  );

  // ── Gantt Timeline Computations ──────────────────────────────
  const ganttData = useMemo(() => {
    const milestoneMap = new Map<string, Milestone>();
    sortedMilestones.forEach((m) => milestoneMap.set(m.id, m));

    const visibleTasks = activeTasks.filter((t) => {
      if (t.status === 'cancelled') return false;
      if (!includeClosedTasksOnGantt && t.status === 'done') return false;
      return true;
    });

    // Resolve start/end date for each task
    const resolvedTasks = visibleTasks
      .map((t) => {
        const parentMilestone = t.milestoneId ? milestoneMap.get(t.milestoneId) : undefined;
        const endRaw = parseSafeDate(t.dueDate) || parseSafeDate(parentMilestone?.targetDate);
        const startRaw = parseSafeDate(t.startDate);
        const estDays = Math.max(3, Math.round((t.estimatedWorkload || 16) / 8));

        let start: Date | null = startRaw;
        let end: Date | null = endRaw;
        if (!start && end) {
          start = subDays(end, estDays);
        } else if (start && !end) {
          end = addDays(start, estDays);
        }
        if (start && end && end < start) {
          end = addDays(start, 2);
        }
        return { task: t, start, end };
      })
      .filter((item) => item.start && item.end) as { task: Task; start: Date; end: Date }[];

    // Group tasks under milestones
    const tasksByMilestone = new Map<string, { task: Task; start: Date; end: Date }[]>();
    const unlinkedTasks: { task: Task; start: Date; end: Date }[] = [];

    for (const item of resolvedTasks) {
      if (item.task.milestoneId && milestoneMap.has(item.task.milestoneId)) {
        const list = tasksByMilestone.get(item.task.milestoneId) || [];
        list.push(item);
        tasksByMilestone.set(item.task.milestoneId, list);
      } else {
        unlinkedTasks.push(item);
      }
    }

    // Sort tasks inside each milestone by start date
    tasksByMilestone.forEach((list) => list.sort((a, b) => a.start.getTime() - b.start.getTime()));
    unlinkedTasks.sort((a, b) => a.start.getTime() - b.start.getTime());

    // Determine timeline window
    let minDate: Date | null = parseSafeDate(projectConfig?.startDate);
    let maxDate: Date | null = parseSafeDate(projectConfig?.targetDate);

    for (const m of sortedMilestones) {
      const td = parseSafeDate(m.targetDate);
      const ad = parseSafeDate(m.actualDate);
      for (const d of [td, ad]) {
        if (!d) continue;
        if (!minDate || d < minDate) minDate = d;
        if (!maxDate || d > maxDate) maxDate = d;
      }
    }
    for (const item of resolvedTasks) {
      if (!minDate || item.start < minDate) minDate = item.start;
      if (!maxDate || item.end > maxDate) maxDate = item.end;
    }

    if (!minDate) minDate = subDays(today, 30);
    if (!maxDate) maxDate = addDays(today, 60);

    let startDate: Date;
    let endDate: Date;
    if (ganttRange === 'quarter') {
      const q = Math.floor(today.getMonth() / 3);
      startDate = new Date(today.getFullYear(), q * 3, 1);
      endDate = new Date(today.getFullYear(), q * 3 + 3, 0);
    } else if (ganttRange === 'window') {
      startDate = subDays(today, 45);
      endDate = addDays(today, 60);
    } else {
      startDate = subDays(minDate, 10);
      endDate = addDays(maxDate, 14);
    }

    if (endDate <= startDate) {
      endDate = addDays(startDate, 30);
    }

    const totalDays = Math.max(1, differenceInDays(endDate, startDate));
    const todayOffset = differenceInDays(today, startDate);
    const todayPct = (todayOffset / totalDays) * 100;
    const isTodayVisible = todayOffset >= 0 && todayOffset <= totalDays;

    // Generate clean axis ticks (6 to 8 evenly spaced labels)
    const tickCount = totalDays <= 45 ? 6 : 7;
    const ticks: { label: string; pct: number }[] = [];
    for (let i = 0; i <= tickCount; i++) {
      const d = addDays(startDate, Math.round((totalDays / tickCount) * i));
      const pct = (differenceInDays(d, startDate) / totalDays) * 100;
      ticks.push({
        label: format(d, totalDays > 220 ? 'MMM yy' : 'MMM d'),
        pct,
      });
    }

    const getPct = (d: Date) => (differenceInDays(d, startDate) / totalDays) * 100;

    return {
      startDate,
      endDate,
      totalDays,
      todayPct,
      isTodayVisible,
      ticks,
      getPct,
      tasksByMilestone,
      unlinkedTasks,
    };
  }, [
    sortedMilestones,
    activeTasks,
    projectConfig,
    ganttRange,
    includeClosedTasksOnGantt,
    today,
  ]);

  // ── Presentation Mode Keyboard & Fullscreen ──────────────────
  const TOTAL_SLIDES = 4;

  const prevSlide = useCallback(() => {
    setCurrentSlide((s) => Math.max(0, s - 1));
  }, []);

  const nextSlide = useCallback(() => {
    setCurrentSlide((s) => Math.min(TOTAL_SLIDES - 1, s + 1));
  }, []);

  useEffect(() => {
    if (viewMode !== 'present') return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        nextSlide();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prevSlide();
      } else if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          void document.exitFullscreen();
        } else {
          setViewMode('deck');
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, nextSlide, prevSlide]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  async function toggleFullscreen() {
    if (!document.fullscreenElement && stageRef.current) {
      await stageRef.current.requestFullscreen();
    } else if (document.fullscreenElement) {
      await document.exitFullscreen();
    }
  }

  function startPresenting(slideIdx = 0) {
    setCurrentSlide(slideIdx);
    setViewMode('present');
  }

  const SLIDE_NAMES = [
    'Executive Summary & Burndown',
    'Roadmap: Milestones & Tasks Gantt',
    'Key Risks & Mitigations',
    'Next Steps & Decisions',
  ];

  // ── Render Slides ────────────────────────────────────────────
  function renderSlide(index: number) {
    if (index === 0) {
      return (
        <SlideShell
          key="slide-0"
          slideNumber={1}
          totalSlides={TOTAL_SLIDES}
          title="Executive Summary & Delivery Burndown"
          subtitle={`Phase: ${projectConfig?.currentPhase || 'Execution'} · PM: ${projectConfig?.manager || 'Lead'} · Sponsor: ${projectConfig?.sponsor || 'Executive Sponsor'}`}
          projectName={projectName}
          projectCode={projectCode}
          projectStatus={projectStatus}
          asOfDate={asOfFormatted}
          slideRef={slideRefs[0]}
          isPresentMode={viewMode === 'present'}
        >
          {/* Executive Status Callout */}
          {projectConfig?.statusNote && (
            <div className="steerco-callout">
              <Sparkles size={15} color="var(--accent)" style={{ flexShrink: 0 }} />
              <span>{projectConfig.statusNote}</span>
            </div>
          )}

          {/* 4 Big PowerPoint KPI Cards */}
          <div className="steerco-kpi-row">
            <div className="steerco-kpi-box" style={{ '--kpi-color': 'var(--accent)' } as React.CSSProperties}>
              <div className="steerco-kpi-val">{completionPct}%</div>
              <div className="steerco-kpi-lbl">Tasks Completed</div>
              <div className="steerco-kpi-sub">{doneTasks.length} of {activeTasks.length} active tasks</div>
            </div>
            <div
              className="steerco-kpi-box"
              style={{ '--kpi-color': atRiskMilestonesCount > 0 ? 'var(--warning)' : 'var(--success)' } as React.CSSProperties}
            >
              <div className="steerco-kpi-val">{completedMilestonesCount} / {sortedMilestones.length}</div>
              <div className="steerco-kpi-lbl">Milestones Hit</div>
              <div className="steerco-kpi-sub">
                {atRiskMilestonesCount > 0 ? `${atRiskMilestonesCount} at risk / delayed` : 'All active gates on track'}
              </div>
            </div>
            <div
              className="steerco-kpi-box"
              style={{ '--kpi-color': criticalHighRisksCount > 0 ? 'var(--danger)' : 'var(--success)' } as React.CSSProperties}
            >
              <div className="steerco-kpi-val">{openRisks.length}</div>
              <div className="steerco-kpi-lbl">Open Risks</div>
              <div className="steerco-kpi-sub">
                {criticalHighRisksCount > 0 ? `${criticalHighRisksCount} critical / high` : 'No critical exposure'}
              </div>
            </div>
            <div
              className="steerco-kpi-box"
              style={{ '--kpi-color': pendingDecisions.length > 0 ? 'var(--purple)' : 'var(--teal)' } as React.CSSProperties}
            >
              <div className="steerco-kpi-val">{openActions.length}</div>
              <div className="steerco-kpi-lbl">Next Steps</div>
              <div className="steerco-kpi-sub">
                {pendingDecisions.length > 0 ? `${pendingDecisions.length} decisions needed` : 'Actions tracked'}
              </div>
            </div>
          </div>

          {/* Main Visual Row: Simple Burndown (Left) + Tasks Snapshot (Right) */}
          <div className="steerco-two-col">
            {/* Simple Burndown Card */}
            <div className="steerco-panel">
              <div className="steerco-panel-header">
                <div className="flex items-center gap-2">
                  <TrendingDown size={16} color="var(--accent)" />
                  <span className="steerco-panel-title">Simple Burndown Chart</span>
                </div>
                <span
                  className="badge"
                  style={{
                    background: `color-mix(in srgb, ${burndown.statusColor} 15%, transparent)`,
                    color: burndown.statusColor,
                    borderColor: `color-mix(in srgb, ${burndown.statusColor} 35%, transparent)`,
                    fontWeight: 700,
                  }}
                >
                  {burndown.statusLabel}
                </span>
              </div>

              {burndown.totalTasks === 0 ? (
                <div className="steerco-empty">No active tasks to plot burndown.</div>
              ) : (
                <div style={{ height: 220, width: '100%', paddingTop: 8 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={burndown.data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="steercoBurnFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="var(--accent)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.55} vertical={false} />
                      <XAxis dataKey="period" tick={{ fill: 'var(--text-muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--border)' }} />
                      <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 11 }} allowDecimals={false} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--bg-surface)',
                          borderColor: 'var(--border)',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                      {burndown.data.find((d) => d.isToday) && (
                        <ReferenceLine
                          x={burndown.data.find((d) => d.isToday)?.period}
                          stroke="var(--danger)"
                          strokeDasharray="3 3"
                          strokeOpacity={0.7}
                        />
                      )}
                      <Line
                        type="linear"
                        dataKey="Ideal"
                        name="Ideal Trajectory"
                        stroke="var(--text-muted)"
                        strokeDasharray="5 5"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="Remaining"
                        name="Actual Remaining Tasks"
                        stroke="var(--accent)"
                        strokeWidth={3}
                        fill="url(#steercoBurnFill)"
                        dot={{ r: 4, fill: 'var(--accent)', strokeWidth: 2, stroke: 'var(--bg-surface)' }}
                        connectNulls={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Tasks Breakdown & Focus */}
            <div className="steerco-panel">
              <div className="steerco-panel-header">
                <div className="flex items-center gap-2">
                  <ListChecks size={16} color="var(--accent)" />
                  <span className="steerco-panel-title">Tasks Status & Focus</span>
                </div>
                <span className="text-xs text-muted">{burndown.remainingTasks} open</span>
              </div>

              {/* Clean Segmented Progress Bar */}
              {activeTasks.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div className="steerco-stacked-bar">
                    {doneTasks.length > 0 && (
                      <div
                        style={{ width: `${(doneTasks.length / activeTasks.length) * 100}%`, background: 'var(--success)' }}
                        title={`Done: ${doneTasks.length}`}
                      />
                    )}
                    {inProgressTasks.length > 0 && (
                      <div
                        style={{ width: `${(inProgressTasks.length / activeTasks.length) * 100}%`, background: 'var(--accent)' }}
                        title={`In Progress: ${inProgressTasks.length}`}
                      />
                    )}
                    {blockedTasks.length > 0 && (
                      <div
                        style={{ width: `${(blockedTasks.length / activeTasks.length) * 100}%`, background: 'var(--danger)' }}
                        title={`Blocked / Waiting: ${blockedTasks.length}`}
                      />
                    )}
                    {plannedTasks.length > 0 && (
                      <div
                        style={{ width: `${(plannedTasks.length / activeTasks.length) * 100}%`, background: 'var(--border-strong)' }}
                        title={`Planned: ${plannedTasks.length}`}
                      />
                    )}
                  </div>
                  <div className="steerco-legend-row">
                    <span><i style={{ background: 'var(--success)' }} />Done ({doneTasks.length})</span>
                    <span><i style={{ background: 'var(--accent)' }} />In Progress ({inProgressTasks.length})</span>
                    <span><i style={{ background: 'var(--danger)' }} />Blocked ({blockedTasks.length})</span>
                    <span><i style={{ background: 'var(--border-strong)' }} />Planned ({plannedTasks.length})</span>
                  </div>
                </div>
              )}

              {/* Concise Key Tasks List */}
              <div className="steerco-compact-list">
                {blockedTasks.slice(0, 2).map((t) => (
                  <div key={t.id} className="steerco-compact-row danger">
                    <span className="steerco-pill danger">BLOCKED</span>
                    <span className="steerco-row-text truncate">{t.title}</span>
                    <span className="steerco-row-meta">{t.owner || 'Unassigned'}</span>
                  </div>
                ))}
                {overdueTasks
                  .filter((t) => t.status !== 'blocked' && t.status !== 'waiting')
                  .slice(0, 2)
                  .map((t) => (
                    <div key={t.id} className="steerco-compact-row warning">
                      <span className="steerco-pill warning">OVERDUE</span>
                      <span className="steerco-row-text truncate">{t.title}</span>
                      <span className="steerco-row-meta">{t.dueDate}</span>
                    </div>
                  ))}
                {inProgressTasks.slice(0, 3).map((t) => (
                  <div key={t.id} className="steerco-compact-row">
                    <span className="steerco-pill info">ACTIVE</span>
                    <span className="steerco-row-text truncate">{t.title}</span>
                    <span className="steerco-row-meta">{t.dueDate || 'Ongoing'}</span>
                  </div>
                ))}
                {activeTasks.length === 0 && (
                  <div className="steerco-empty">No active tasks recorded.</div>
                )}
              </div>
            </div>
          </div>
        </SlideShell>
      );
    }

    if (index === 1) {
      return (
        <SlideShell
          key="slide-1"
          slideNumber={2}
          totalSlides={TOTAL_SLIDES}
          title="Roadmap — Milestones & Tasks Gantt"
          subtitle={`${sortedMilestones.length} milestones · ${activeTasks.length} tasks · ${format(ganttData.startDate, 'MMM d')} – ${format(ganttData.endDate, 'MMM d, yyyy')}`}
          projectName={projectName}
          projectCode={projectCode}
          projectStatus={projectStatus}
          asOfDate={asOfFormatted}
          slideRef={slideRefs[1]}
          isPresentMode={viewMode === 'present'}
        >
          {/* Compact Gantt Controls (hidden when presenting or printing) */}
          {viewMode !== 'present' && (
            <div className="steerco-gantt-controls no-print">
              <div className="flex items-center gap-2">
                <Calendar size={13} color="var(--accent)" />
                <span className="text-xs font-semibold text-secondary">Window:</span>
                {(['all', 'quarter', 'window'] as GanttRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`steerco-chip${ganttRange === r ? ' active' : ''}`}
                    onClick={() => setGanttRange(r)}
                  >
                    {r === 'all' ? 'Full Project' : r === 'quarter' ? 'This Quarter' : '±60 Days'}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <label className="steerco-toggle-label">
                  <input
                    type="checkbox"
                    checked={showTasksOnGantt}
                    onChange={(e) => setShowTasksOnGantt(e.target.checked)}
                  />
                  <span>Show Tasks</span>
                </label>
                {showTasksOnGantt && (
                  <label className="steerco-toggle-label">
                    <input
                      type="checkbox"
                      checked={includeClosedTasksOnGantt}
                      onChange={(e) => setIncludeClosedTasksOnGantt(e.target.checked)}
                    />
                    <span>Include Done Tasks</span>
                  </label>
                )}
              </div>
            </div>
          )}

          {/* Slide-Fitted Gantt Chart (No horizontal scroll required) */}
          <div className="steerco-gantt-box">
            {/* Time Axis Header */}
            <div className="steerco-gantt-header">
              <div className="steerco-gantt-label-col">Milestone / Task</div>
              <div className="steerco-gantt-track-col">
                {ganttData.ticks.map((tick, idx) => (
                  <div
                    key={idx}
                    className="steerco-gantt-tick"
                    style={{ left: `${tick.pct}%` }}
                  >
                    <span>{tick.label}</span>
                  </div>
                ))}
                {ganttData.isTodayVisible && (
                  <div
                    className="steerco-gantt-today-head"
                    style={{ left: `${ganttData.todayPct}%` }}
                  >
                    <span>TODAY</span>
                  </div>
                )}
              </div>
              <div className="steerco-gantt-meta-col">Date / %</div>
            </div>

            {/* Gantt Body */}
            <div className="steerco-gantt-body">
              {sortedMilestones.length === 0 && ganttData.unlinkedTasks.length === 0 ? (
                <div className="steerco-empty" style={{ padding: 48 }}>
                  Add milestones or dated tasks to display the steering committee Gantt view.
                </div>
              ) : (
                <>
                  {sortedMilestones.map((m) => {
                    const targetD = parseSafeDate(m.targetDate);
                    const actualD = parseSafeDate(m.actualDate);
                    const targetPct = targetD ? ganttData.getPct(targetD) : null;
                    const actualPct = actualD ? ganttData.getPct(actualD) : null;
                    const mTasks = showTasksOnGantt ? ganttData.tasksByMilestone.get(m.id) || [] : [];

                    // Derive milestone span bar from earliest task (or 21d prior) to targetDate
                    let spanStartPct: number | null = null;
                    if (targetPct !== null) {
                      if (mTasks.length > 0) {
                        const earliest = mTasks.reduce(
                          (min, cur) => (cur.start < min ? cur.start : min),
                          mTasks[0].start
                        );
                        spanStartPct = Math.min(targetPct, ganttData.getPct(earliest));
                      } else if (targetD) {
                        spanStartPct = ganttData.getPct(subDays(targetD, 21));
                      }
                    }

                    const isCompleted = m.status === 'completed';
                    const isLate = m.targetDate && m.targetDate < todayStr && !isCompleted;
                    const mColor = isCompleted
                      ? 'var(--success)'
                      : m.status === 'delayed' || isLate
                      ? 'var(--danger)'
                      : m.status === 'at-risk'
                      ? 'var(--warning)'
                      : m.status === 'in-progress'
                      ? 'var(--accent)'
                      : 'var(--text-muted)';

                    return (
                      <div key={m.id} className="steerco-gantt-group">
                        {/* Milestone Row */}
                        <div className="steerco-gantt-row milestone">
                          <div className="steerco-gantt-label-col">
                            <span className="steerco-gantt-dot" style={{ background: mColor }} />
                            <span className="steerco-gantt-m-name" title={m.name}>{m.name}</span>
                          </div>
                          <div className="steerco-gantt-track-col">
                            {ganttData.isTodayVisible && (
                              <div className="steerco-gantt-today-line" style={{ left: `${ganttData.todayPct}%` }} />
                            )}

                            {/* Milestone span/progress bar */}
                            {spanStartPct !== null && targetPct !== null && targetPct > 0 && spanStartPct < 100 && (
                              <div
                                className="steerco-gantt-m-span"
                                style={{
                                  left: `${Math.max(0, spanStartPct)}%`,
                                  width: `${Math.max(1.5, Math.min(100, targetPct) - Math.max(0, spanStartPct))}%`,
                                  borderColor: mColor,
                                }}
                              >
                                <div
                                  className="steerco-gantt-m-fill"
                                  style={{ width: `${m.progress}%`, background: mColor }}
                                />
                              </div>
                            )}

                            {/* Milestone Target Diamond */}
                            {targetPct !== null && targetPct >= -2 && targetPct <= 102 && (
                              <div
                                className="steerco-gantt-diamond"
                                style={{
                                  left: `${Math.max(0, Math.min(100, targetPct))}%`,
                                  background: actualPct !== null ? 'var(--bg-surface)' : mColor,
                                  borderColor: mColor,
                                  borderStyle: actualPct !== null ? 'dashed' : 'solid',
                                }}
                                title={`${m.name} — Target: ${m.targetDate}`}
                              />
                            )}

                            {/* Milestone Actual Diamond (if completed on different date) */}
                            {actualPct !== null && actualPct >= -2 && actualPct <= 102 && (
                              <div
                                className="steerco-gantt-diamond actual"
                                style={{
                                  left: `${Math.max(0, Math.min(100, actualPct))}%`,
                                  background: mColor,
                                }}
                                title={`Actual: ${m.actualDate}`}
                              />
                            )}
                          </div>
                          <div className="steerco-gantt-meta-col">
                            <span style={{ color: mColor, fontWeight: 700 }}>{m.progress}%</span>
                            <span className="text-muted" style={{ fontSize: 10 }}>
                              {targetD ? format(targetD, 'MMM d') : 'TBD'}
                            </span>
                          </div>
                        </div>

                        {/* Child Task Gantt Bars */}
                        {mTasks.map(({ task, start, end }) => {
                          const sPct = ganttData.getPct(start);
                          const ePct = ganttData.getPct(end);
                          const leftPct = Math.max(0, Math.min(sPct, ePct));
                          const rightPct = Math.min(100, Math.max(sPct, ePct));
                          const visible = rightPct > 0 && leftPct < 100;
                          const widthPct = Math.max(2, rightPct - leftPct);
                          const isTaskLate = task.dueDate && task.dueDate < todayStr && task.status !== 'done';
                          const barColor =
                            task.status === 'done'
                              ? 'var(--success)'
                              : task.status === 'blocked' || isTaskLate
                              ? 'var(--danger)'
                              : task.status === 'waiting'
                              ? 'var(--warning)'
                              : task.status === 'in-progress'
                              ? 'var(--accent)'
                              : 'var(--text-muted)';

                          return (
                            <div key={task.id} className="steerco-gantt-row task">
                              <div className="steerco-gantt-label-col task">
                                <span className="steerco-gantt-t-name" title={task.title}>
                                  {task.title}
                                </span>
                                {task.owner && (
                                  <span className="steerco-owner-chip" title={task.owner}>
                                    {getInitials(task.owner)}
                                  </span>
                                )}
                              </div>
                              <div className="steerco-gantt-track-col">
                                {ganttData.isTodayVisible && (
                                  <div className="steerco-gantt-today-line" style={{ left: `${ganttData.todayPct}%` }} />
                                )}
                                {visible && (
                                  <div
                                    className="steerco-gantt-task-bar"
                                    style={{
                                      left: `${leftPct}%`,
                                      width: `${widthPct}%`,
                                      background: barColor,
                                      opacity: task.status === 'planned' ? 0.55 : 0.9,
                                    }}
                                    title={`${task.title} (${format(start, 'MMM d')} → ${format(end, 'MMM d')}) · ${task.status}`}
                                  />
                                )}
                              </div>
                              <div className="steerco-gantt-meta-col task">
                                <span style={{ color: barColor, fontWeight: 600 }}>
                                  {task.status === 'done' ? 'Done' : format(end, 'MMM d')}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}

                  {/* Unlinked Tasks if any */}
                  {showTasksOnGantt && ganttData.unlinkedTasks.length > 0 && (
                    <div className="steerco-gantt-group">
                      <div className="steerco-gantt-row milestone">
                        <div className="steerco-gantt-label-col">
                          <span className="steerco-gantt-dot" style={{ background: 'var(--text-muted)' }} />
                          <span className="steerco-gantt-m-name">Other Scheduled Tasks</span>
                        </div>
                        <div className="steerco-gantt-track-col">
                          {ganttData.isTodayVisible && (
                            <div className="steerco-gantt-today-line" style={{ left: `${ganttData.todayPct}%` }} />
                          )}
                        </div>
                        <div className="steerco-gantt-meta-col">—</div>
                      </div>
                      {ganttData.unlinkedTasks.slice(0, 6).map(({ task, start, end }) => {
                        const sPct = ganttData.getPct(start);
                        const ePct = ganttData.getPct(end);
                        const leftPct = Math.max(0, Math.min(sPct, ePct));
                        const rightPct = Math.min(100, Math.max(sPct, ePct));
                        const widthPct = Math.max(2, rightPct - leftPct);
                        const barColor =
                          task.status === 'done'
                            ? 'var(--success)'
                            : task.status === 'blocked'
                            ? 'var(--danger)'
                            : task.status === 'in-progress'
                            ? 'var(--accent)'
                            : 'var(--text-muted)';
                        return (
                          <div key={task.id} className="steerco-gantt-row task">
                            <div className="steerco-gantt-label-col task">
                              <span className="steerco-gantt-t-name" title={task.title}>{task.title}</span>
                              {task.owner && (
                                <span className="steerco-owner-chip" title={task.owner}>{getInitials(task.owner)}</span>
                              )}
                            </div>
                            <div className="steerco-gantt-track-col">
                              {ganttData.isTodayVisible && (
                                <div className="steerco-gantt-today-line" style={{ left: `${ganttData.todayPct}%` }} />
                              )}
                              {rightPct > 0 && leftPct < 100 && (
                                <div
                                  className="steerco-gantt-task-bar"
                                  style={{ left: `${leftPct}%`, width: `${widthPct}%`, background: barColor }}
                                />
                              )}
                            </div>
                            <div className="steerco-gantt-meta-col task">
                              <span style={{ color: barColor, fontWeight: 600 }}>
                                {task.status === 'done' ? 'Done' : format(end, 'MMM d')}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Gantt Legend */}
            <div className="steerco-gantt-legend">
              <span><strong className="steerco-diamond-icon" /> Milestone Target</span>
              <span><i style={{ background: 'var(--success)' }} /> Completed</span>
              <span><i style={{ background: 'var(--accent)' }} /> In Progress</span>
              <span><i style={{ background: 'var(--warning)' }} /> At Risk / Waiting</span>
              <span><i style={{ background: 'var(--danger)' }} /> Delayed / Blocked</span>
              <span><i style={{ background: 'var(--text-muted)' }} /> Planned</span>
              <span><b style={{ color: 'var(--danger)' }}>|</b> Today</span>
            </div>
          </div>
        </SlideShell>
      );
    }

    if (index === 2) {
      const counts = {
        critical: openRisks.filter((r) => r.severity === 'critical').length,
        high: openRisks.filter((r) => r.severity === 'high').length,
        medium: openRisks.filter((r) => r.severity === 'medium').length,
        low: openRisks.filter((r) => r.severity === 'low').length,
      };
      const topRisks = openRisks.slice(0, 5);
      const topIssues = openIssues.slice(0, 2);

      return (
        <SlideShell
          key="slide-2"
          slideNumber={3}
          totalSlides={TOTAL_SLIDES}
          title="Key Risks & Mitigations"
          subtitle={`${openRisks.length} active risks (${counts.critical} critical, ${counts.high} high) · ${openIssues.length} open issues`}
          projectName={projectName}
          projectCode={projectCode}
          projectStatus={projectStatus}
          asOfDate={asOfFormatted}
          slideRef={slideRefs[2]}
          isPresentMode={viewMode === 'present'}
        >
          {/* Risk Severity Summary Strip */}
          <div className="steerco-risk-strip">
            {(['critical', 'high', 'medium', 'low'] as const).map((sev) => (
              <div
                key={sev}
                className="steerco-risk-stat"
                style={{ borderTopColor: RISK_COLOR[sev] }}
              >
                <span className="steerco-risk-stat-num" style={{ color: RISK_COLOR[sev] }}>
                  {counts[sev]}
                </span>
                <span className="steerco-risk-stat-lbl">{sev}</span>
              </div>
            ))}
            <div className="steerco-risk-stat" style={{ borderTopColor: 'var(--border-strong)' }}>
              <span className="steerco-risk-stat-num">{risks.filter((r) => r.status === 'closed' || r.status === 'mitigated').length}</span>
              <span className="steerco-risk-stat-lbl">Mitigated / Closed</span>
            </div>
          </div>

          {/* Risks Table */}
          <div className="steerco-panel" style={{ flex: 1 }}>
            <div className="steerco-panel-header">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} color={counts.critical > 0 ? 'var(--danger)' : 'var(--warning)'} />
                <span className="steerco-panel-title">Top Active Risks</span>
              </div>
              {openRisks.length > 5 && (
                <span className="text-xs text-muted">Showing top 5 of {openRisks.length}</span>
              )}
            </div>

            {topRisks.length === 0 ? (
              <div className="steerco-empty" style={{ padding: 36 }}>
                <CheckCircle2 size={28} color="var(--success)" style={{ margin: '0 auto 8px' }} />
                <div>No active risks open — all identified risks are mitigated or closed.</div>
              </div>
            ) : (
              <div className="steerco-risk-list">
                {topRisks.map((r: Risk) => (
                  <div
                    key={r.id}
                    className="steerco-risk-row"
                    style={{ borderLeftColor: RISK_COLOR[r.severity] || 'var(--border)' }}
                  >
                    <div className="steerco-risk-left">
                      <div className="flex items-center gap-2 flex-wrap">
                        <SeverityBadge severity={r.severity} />
                        <span className="steerco-score-pill">P{r.probability} × I{r.impact}</span>
                        <span className="steerco-risk-title">{r.title}</span>
                      </div>
                      <div className="steerco-risk-mitigation">
                        <strong>Mitigation:</strong> {r.mitigationStrategy || 'Assessment in progress'}
                      </div>
                    </div>
                    <div className="steerco-risk-right">
                      <div className="flex items-center gap-1.5">
                        {r.owner && <Avatar name={r.owner} size={20} />}
                        <span>{r.owner || 'Unassigned'}</span>
                      </div>
                      {r.targetResolutionDate && (
                        <span className="text-muted" style={{ fontSize: 11 }}>
                          Target: {r.targetResolutionDate}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Escalated / Active Issues Callout (if any) */}
          {topIssues.length > 0 && (
            <div className="steerco-issue-banner">
              <div className="flex items-center gap-2" style={{ fontWeight: 700, fontSize: 12, color: 'var(--danger)', marginBottom: 6 }}>
                <ShieldAlert size={15} />
                <span>Active Blockers / Escalations ({openIssues.length})</span>
              </div>
              <div className="steerco-issue-grid">
                {topIssues.map((iss) => (
                  <div key={iss.id} className="steerco-issue-card">
                    <div className="flex items-center justify-between gap-2">
                      <span style={{ fontWeight: 600, fontSize: 12 }}>{iss.title}</span>
                      <SeverityBadge severity={iss.severity} />
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>
                      {iss.impact || iss.resolutionActions || 'Under active resolution'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SlideShell>
      );
    }

    // Slide 4: Next Steps, Upcoming Milestones & SteerCo Decisions
    return (
      <SlideShell
        key="slide-3"
        slideNumber={4}
        totalSlides={TOTAL_SLIDES}
        title="Next Steps, Upcoming Milestones & Decisions"
        subtitle={`${upcomingMilestones.length} upcoming milestones · ${openActions.length} open actions · ${pendingDecisions.length} pending decisions`}
        projectName={projectName}
        projectCode={projectCode}
        projectStatus={projectStatus}
        asOfDate={asOfFormatted}
        slideRef={slideRefs[3]}
        isPresentMode={viewMode === 'present'}
      >
        <div className="steerco-three-col">
          {/* Column 1: Upcoming Milestones */}
          <div className="steerco-panel">
            <div className="steerco-panel-header">
              <div className="flex items-center gap-2">
                <Target size={16} color="var(--accent)" />
                <span className="steerco-panel-title">Upcoming Milestones</span>
              </div>
              <span className="text-xs text-muted">{upcomingMilestones.length} left</span>
            </div>
            <div className="steerco-col-list">
              {upcomingMilestones.slice(0, 4).map((m) => {
                const diff = m.targetDate ? differenceInDays(parseISO(m.targetDate), today) : null;
                return (
                  <div key={m.id} className="steerco-next-card">
                    <div className="flex items-start justify-between gap-2">
                      <span className="steerco-next-title">{m.name}</span>
                      <MilestoneBadge status={m.status} />
                    </div>
                    <div className="steerco-next-meta">
                      <span>{m.targetDate || 'TBD'}</span>
                      {diff !== null && (
                        <span style={{ color: diff < 0 ? 'var(--danger)' : diff <= 14 ? 'var(--warning)' : 'var(--accent)', fontWeight: 600 }}>
                          {diff < 0 ? `${Math.abs(diff)}d late` : diff === 0 ? 'Today' : `in ${diff}d`}
                        </span>
                      )}
                      <span>· {m.owner || 'Lead'}</span>
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <ProgressBar value={m.progress} />
                    </div>
                  </div>
                );
              })}
              {upcomingMilestones.length === 0 && (
                <div className="steerco-empty">All milestones completed!</div>
              )}
            </div>
          </div>

          {/* Column 2: Next Steps / Priority Actions */}
          <div className="steerco-panel">
            <div className="steerco-panel-header">
              <div className="flex items-center gap-2">
                <ArrowRight size={16} color="var(--teal)" />
                <span className="steerco-panel-title">Priority Next Steps</span>
              </div>
              <span className="text-xs text-muted">{openActions.length} open</span>
            </div>
            <div className="steerco-col-list">
              {openActions.slice(0, 5).map((a) => {
                const isOverdue = Boolean(a.dueDate && a.dueDate < todayStr);
                return (
                  <div
                    key={a.id}
                    className="steerco-next-card"
                    style={{ borderLeft: `3px solid ${isOverdue ? 'var(--danger)' : 'var(--teal)'}` }}
                  >
                    <div className="steerco-next-title">{a.action}</div>
                    <div className="steerco-next-meta">
                      <span style={{ color: isOverdue ? 'var(--danger)' : 'var(--text-muted)', fontWeight: isOverdue ? 700 : 500 }}>
                        <Clock size={11} style={{ display: 'inline', marginRight: 3, verticalAlign: '-1px' }} />
                        {a.dueDate || 'Immediate'}
                        {isOverdue ? ' (Overdue)' : ''}
                      </span>
                      <span>· {a.owner || 'Team'}</span>
                    </div>
                  </div>
                );
              })}
              {openActions.length === 0 && (
                <div className="steerco-empty">No open action items.</div>
              )}
            </div>
          </div>

          {/* Column 3: Decisions Needed from SteerCo */}
          <div className="steerco-panel">
            <div className="steerco-panel-header">
              <div className="flex items-center gap-2">
                <Scale size={16} color="var(--purple)" />
                <span className="steerco-panel-title">SteerCo Decisions</span>
              </div>
              <span className="text-xs text-muted">{pendingDecisions.length} pending</span>
            </div>
            <div className="steerco-col-list">
              {pendingDecisions.slice(0, 4).map((d) => {
                const urgent = d.status === 'decision-required';
                return (
                  <div
                    key={d.id}
                    className="steerco-next-card"
                    style={{ borderLeft: `3px solid ${urgent ? 'var(--danger)' : 'var(--purple)'}` }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="steerco-next-title">{d.title}</span>
                      <span className={`badge ${urgent ? 'status-blocked' : 'status-in-progress'}`}>
                        {urgent ? 'Decision Needed' : d.status.replace(/-/g, ' ')}
                      </span>
                    </div>
                    {(d.decisionRequired || d.context) && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.4 }}>
                        {(d.decisionRequired || d.context).slice(0, 130)}
                        {(d.decisionRequired || d.context).length > 130 ? '…' : ''}
                      </div>
                    )}
                    <div className="steerco-next-meta" style={{ marginTop: 5 }}>
                      <span>Owner: {d.owner || 'PM'}</span>
                      {d.deadline && <span>· By {d.deadline}</span>}
                    </div>
                  </div>
                );
              })}
              {pendingDecisions.length === 0 && (
                <div className="steerco-empty">No pending Steering Committee decisions.</div>
              )}
            </div>
          </div>
        </div>
      </SlideShell>
    );
  }

  return (
    <div ref={stageRef} className={`steerco-page${viewMode === 'present' ? ' is-presenting' : ''}`}>
      {/* Top Control Bar (hidden on print) */}
      <div className="steerco-topbar no-print">
        <div>
          <div className="flex items-center gap-2.5">
            <Presentation size={22} color="var(--accent)" />
            <h1 className="page-title" style={{ margin: 0 }}>STEERCO Presentation</h1>
          </div>
          <p className="page-subtitle" style={{ marginTop: 4 }}>
            Steering Committee slide deck — Burndown, Gantt (Tasks & Milestones), Risks, Next Steps
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Deck vs Present switcher */}
          <div className="today-segment-control">
            <button
              type="button"
              className={`today-segment-btn${viewMode === 'deck' ? ' active' : ''}`}
              onClick={() => setViewMode('deck')}
            >
              <Layers size={13} />
              <span>All Slides</span>
            </button>
            <button
              type="button"
              className={`today-segment-btn${viewMode === 'present' ? ' active' : ''}`}
              onClick={() => startPresenting(currentSlide)}
            >
              <Presentation size={13} />
              <span>Present</span>
            </button>
          </div>

          {viewMode === 'present' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => window.print()}
            title="Print or Save as PDF"
          >
            <Printer size={14} />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>

      {viewMode === 'deck' ? (
        <div className="steerco-deck">
          {/* Quick Slide Jump Pills */}
          <div className="steerco-jump-bar no-print">
            {SLIDE_NAMES.map((name, idx) => (
              <button
                key={name}
                type="button"
                className="steerco-jump-pill"
                onClick={() => startPresenting(idx)}
                title={`Present starting from Slide ${idx + 1}`}
              >
                <span className="steerco-jump-num">{idx + 1}</span>
                <span>{name}</span>
              </button>
            ))}
          </div>

          {[0, 1, 2, 3].map((idx) => renderSlide(idx))}
        </div>
      ) : (
        <div className="steerco-present-stage">
          <div className="steerco-present-slide-holder">
            {renderSlide(currentSlide)}
          </div>

          {/* Slide Presenter Bottom Controls */}
          <div className="steerco-present-controls no-print">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={prevSlide}
              disabled={currentSlide === 0}
            >
              <ChevronLeft size={16} />
              <span>Previous</span>
            </button>

            <div className="steerco-present-dots">
              {SLIDE_NAMES.map((name, idx) => (
                <button
                  key={name}
                  type="button"
                  className={`steerco-present-dot${currentSlide === idx ? ' active' : ''}`}
                  onClick={() => setCurrentSlide(idx)}
                  title={`${idx + 1}. ${name}`}
                >
                  <span>{idx + 1}</span>
                  <span className="steerco-present-dot-lbl">{name.split(':')[0]}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={nextSlide}
                disabled={currentSlide === TOTAL_SLIDES - 1}
              >
                <span>Next</span>
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  setViewMode('deck');
                }}
              >
                Exit Present
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
