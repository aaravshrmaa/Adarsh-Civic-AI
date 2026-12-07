import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  MapPin,
  Phone,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { getSeverityColor } from '../shared/helplines.ts';
import { formatInr, formatInrCompact } from '../shared/regression.ts';
import {
  FEATURE_META,
  type ActualOutcomeFeedback,
  type CivicReport,
  type TicketStatus,
} from '../shared/types.ts';
import { buildCpgramsDraft, formatRelativeDate } from '../utils/imageAndStorage.ts';
import { ProgressRing } from './ProgressRing.tsx';
import { ResilientImage } from './ResilientImage.tsx';

const STATUS_OPTIONS: TicketStatus[] = ['Reported', 'Acknowledged', 'Dispatched', 'Resolved'];

interface ReportDetailDrawerProps {
  report: CivicReport | null;
  onClose: () => void;
  onUpdateStatus: (id: string, status: TicketStatus) => void;
  onSaveActualOutcome: (id: string, outcome: ActualOutcomeFeedback) => void;
  onDelete: (id: string) => void;
  onViewOnMap: (report: CivicReport) => void;
  onNotify: (msg: string) => void;
}

export const ReportDetailDrawer: React.FC<ReportDetailDrawerProps> = ({
  report,
  onClose,
  onUpdateStatus,
  onSaveActualOutcome,
  onDelete,
  onViewOnMap,
  onNotify,
}) => {
  const [showBbox, setShowBbox] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  const [actualSev, setActualSev] = useState('');
  const [actualCost, setActualCost] = useState('');
  const [actualSla, setActualSla] = useState('');
  const [actualNotes, setActualNotes] = useState('');

  useEffect(() => {
    if (!report) return;
    setConfirmDelete(false);
    setCopied(false);
    setActualSev(
      String(report.actualOutcome?.actualSeverity ?? Math.round(report.predictions.severity.predicted)),
    );
    setActualCost(
      String(report.actualOutcome?.actualCostInr ?? Math.round(report.predictions.repairCostInr.predicted)),
    );
    setActualSla(
      String(report.actualOutcome?.actualSlaHours ?? Math.round(report.predictions.slaHours.predicted)),
    );
    setActualNotes(report.actualOutcome?.notes ?? '');
  }, [report]);

  useEffect(() => {
    if (!report) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [report, onClose]);

  if (!report) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildCpgramsDraft(report));
      setCopied(true);
      onNotify('CPGRAMS complaint draft copied.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify('Unable to access clipboard.');
    }
  };

  const handleOutcomeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sev = Math.max(0, Math.min(100, Number(actualSev) || report.predictions.severity.predicted));
    const cost = Math.max(400, Math.min(50000, Number(actualCost) || report.predictions.repairCostInr.predicted));
    const sla = Math.max(1, Math.min(120, Number(actualSla) || report.predictions.slaHours.predicted));

    onSaveActualOutcome(report.id, {
      actualSeverity: Math.round(sev * 10) / 10,
      actualCostInr: Math.round(cost),
      actualSlaHours: Math.round(sla * 10) / 10,
      loggedAt: new Date().toISOString(),
      notes: actualNotes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Report ${report.id}`}>
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-xl bg-white h-full overflow-y-auto shadow-2xl border-l border-[#E8E8ED] flex flex-col">
        {/* Sticky Drawer Header */}
        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#EAEAEF] px-6 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs text-[#686873] tabular-nums">
              {report.id} · {formatRelativeDate(report.createdAt)}
            </p>
            <h2 className="text-base font-bold text-[#111111] truncate mt-0.5">
              {report.stage1.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail panel"
            className="w-10 h-10 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] flex items-center justify-center text-[#111111] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Annotated Photo */}
          <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-[#111111]">
            <ResilientImage
              src={report.imageDataUrl}
              alt={report.stage1.title}
              className="w-full h-full object-cover"
            />
            {showBbox && report.stage1.boundingBox && (
              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 w-full h-full"
              >
                <rect
                  x={report.stage1.boundingBox.xmin}
                  y={report.stage1.boundingBox.ymin}
                  width={Math.max(10, report.stage1.boundingBox.xmax - report.stage1.boundingBox.xmin)}
                  height={Math.max(10, report.stage1.boundingBox.ymax - report.stage1.boundingBox.ymin)}
                  fill="rgba(255,255,255,0.08)"
                  stroke="#FFFFFF"
                  strokeWidth="6"
                  rx="14"
                />
              </svg>
            )}
            {report.stage1.boundingBox && (
              <button
                type="button"
                onClick={() => setShowBbox((v) => !v)}
                className="absolute top-3 right-3 h-8 px-2.5 rounded-lg bg-black/70 text-white text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-sm cursor-pointer"
              >
                {showBbox ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showBbox ? 'Hide Box' : 'Show Box'}</span>
              </button>
            )}
          </div>

          {/* Triage Status Selector */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#111111] block">
              Ticket Status (Municipal Workflow)
            </label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#EFEFF2] rounded-xl">
              {STATUS_OPTIONS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onUpdateStatus(report.id, st)}
                  className={`py-2 px-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
                    report.status === st
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5E5E69] hover:text-[#111111]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Regression Output Summary */}
          <div className="bg-[#F6F6F8] rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs text-[#686873]">
                {report.stage1.defectLabel} ·{' '}
                <span style={{ color: getSeverityColor(report.severityTier) }} className="font-semibold">
                  {report.severityTier} Priority
                </span>
              </p>
              <p className="text-3xl font-bold font-display tabular-nums text-[#111111]">
                {report.predictions.severity.predicted.toFixed(1)}{' '}
                <span className="text-sm font-normal text-[#686873]">/ 100</span>
              </p>
              <p className="text-xs text-[#5E5E69] font-mono tabular-nums">
                Cost {formatInr(report.predictions.repairCostInr.predicted)} · Fix Time{' '}
                {report.predictions.slaHours.predicted} hrs
              </p>
            </div>
            <ProgressRing
              percent={report.predictions.severity.predicted}
              size={76}
              strokeWidth={7}
              color={getSeverityColor(report.severityTier)}
              trackColor="#E2E2E9"
            >
              <span className="font-mono text-sm font-semibold tabular-nums">
                {Math.round(report.predictions.severity.predicted)}
              </span>
            </ProgressRing>
          </div>

          <p className="text-sm text-[#3F3F46] leading-relaxed">{report.stage1.summary}</p>

          {/* 7 Extracted Independent Variables (X) */}
          <div className="border-t border-[#EAEAEF] pt-5 space-y-3">
            <h3 className="text-xs font-semibold text-[#111111]">
              Extracted Independent Variables (X)
            </h3>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
              {FEATURE_META.map((m) => (
                <div key={m.key} className="flex items-center justify-between border-b border-[#F2F2F5] pb-1.5">
                  <span className="text-[#5E5E69]">
                    <span className="font-mono text-[#111111] mr-1">{m.symbol}</span>
                    {m.shortLabel}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#111111]">
                    {m.key === 'isHighway'
                      ? report.stage1.features.isHighway === 1
                        ? '1 (Highway)'
                        : '0 (Municipal)'
                      : `${report.stage1.features[m.key]} ${m.unit === '/100' ? '/ 100' : m.unit}`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Location */}
          {report.location && (
            <div className="border-t border-[#EAEAEF] pt-5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <MapPin className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#111111]">Pinned Location</p>
                  <p className="text-sm text-[#3F3F46] mt-0.5 break-words">
                    {report.location.formattedAddress}
                  </p>
                  {report.location.landmarkNote && (
                    <p className="text-xs text-[#686873] mt-0.5">
                      Landmark: {report.location.landmarkNote}
                    </p>
                  )}
                  <p className="font-mono text-[11px] text-[#888894] tabular-nums mt-0.5">
                    {report.location.lat.toFixed(5)}, {report.location.lng.toFixed(5)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onViewOnMap(report)}
                className="h-9 px-3 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Show on Map
              </button>
            </div>
          )}

          {/* Department & Verified Helplines */}
          <div className="border-t border-[#EAEAEF] pt-5 space-y-2.5">
            <h3 className="text-xs font-semibold text-[#111111]">
              {report.routing.name}
            </h3>
            <div className="space-y-2">
              {report.routing.helplines.map((h) => (
                <div key={h.number} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#5E5E69] truncate">
                    {h.label} · {h.scope}
                  </span>
                  <a
                    href={`tel:${h.number}`}
                    className="h-8 px-3 rounded-lg bg-[#111111] text-white font-mono font-semibold tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{h.number}</span>
                  </a>
                </div>
              ))}
            </div>
          </div>

          {/* Safety Steps */}
          <div className="border-t border-[#EAEAEF] pt-5 space-y-2">
            <h3 className="text-xs font-semibold text-[#111111]">Immediate Safety Steps</h3>
            <ol className="space-y-1.5 text-xs text-[#3F3F46]">
              {report.stage1.immediateSteps.map((s, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-[#111111] tabular-nums">{idx + 1}.</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Test-Stage Feedback Loop: Log Actual Repair Outcome & Retrain Regression */}
          <form onSubmit={handleOutcomeSubmit} className="border-t border-[#EAEAEF] pt-5 space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-[#111111]">
                Test Stage · Log Actual Repair Outcome &amp; Retrain Model
              </h3>
              <p className="text-xs text-[#686873] mt-0.5">
                Enter real post-repair values to compare Actual (y) vs. Predicted (ŷ) error and add this row to the Linear Regression training set.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] text-[#5E5E69] block mb-1">Actual Severity</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={actualSev}
                  onChange={(e) => setActualSev(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] font-mono text-xs tabular-nums text-[#111111] focus:bg-white focus:border-[#111111] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#5E5E69] block mb-1">Actual Cost (₹)</label>
                <input
                  type="number"
                  min={400}
                  max={50000}
                  step={50}
                  value={actualCost}
                  onChange={(e) => setActualCost(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] font-mono text-xs tabular-nums text-[#111111] focus:bg-white focus:border-[#111111] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] text-[#5E5E69] block mb-1">Actual Hours</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  step={0.5}
                  value={actualSla}
                  onChange={(e) => setActualSla(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] font-mono text-xs tabular-nums text-[#111111] focus:bg-white focus:border-[#111111] focus:outline-none"
                />
              </div>
            </div>

            {report.actualOutcome && (
              <div className="bg-[#F6F6F8] rounded-xl p-3 text-xs font-mono tabular-nums text-[#111111] space-y-1">
                <p className="text-[#16A34A] font-sans font-medium">
                  Included in active training dataset
                </p>
                <p>
                  Error |y − ŷ|: Severity{' '}
                  {Math.abs(
                    report.actualOutcome.actualSeverity - report.predictions.severity.predicted,
                  ).toFixed(1)}{' '}
                  pts · Cost{' '}
                  {formatInrCompact(
                    Math.abs(
                      report.actualOutcome.actualCostInr -
                        report.predictions.repairCostInr.predicted,
                    ),
                  )}{' '}
                  · Time{' '}
                  {Math.abs(
                    report.actualOutcome.actualSlaHours - report.predictions.slaHours.predicted,
                  ).toFixed(1)}{' '}
                  hrs
                </p>
              </div>
            )}

            <button
              type="submit"
              className="h-10 px-4 rounded-xl bg-[#111111] text-white text-xs font-medium hover:bg-[#262626] transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{report.actualOutcome ? 'Update Outcome & Retrain' : 'Save Outcome & Retrain OLS'}</span>
            </button>
          </form>
        </div>

        {/* Footer Actions */}
        <div className="sticky bottom-0 bg-white border-t border-[#EAEAEF] px-6 py-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="h-10 px-4 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-2 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied Draft' : 'Copy CPGRAMS Letter'}</span>
          </button>

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-10 px-3.5 rounded-xl text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-9 px-3 rounded-lg bg-[#F6F6F8] text-xs font-medium text-[#111111] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onDelete(report.id)}
                className="h-9 px-3 rounded-lg bg-[#DC2626] text-xs font-medium text-white cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
