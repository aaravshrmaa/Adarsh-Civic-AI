import React, { useMemo, useState } from 'react';
import { ChevronRight, Download, Plus, Search, Trash2 } from 'lucide-react';
import { getSeverityColor } from '../shared/helplines.ts';
import { formatInrCompact } from '../shared/regression.ts';
import {
  CATEGORY_LABELS,
  type CivicReport,
  type DefectCategory,
  type TicketStatus,
} from '../shared/types.ts';
import {
  downloadTextFile,
  formatRelativeDate,
  reportsToCsv,
} from '../utils/imageAndStorage.ts';
import { ProgressRing } from './ProgressRing.tsx';
import { ResilientImage } from './ResilientImage.tsx';

interface ReportsViewProps {
  reports: CivicReport[];
  onSelectReport: (report: CivicReport) => void;
  onStartNewScan: () => void;
  onClearAll: () => void;
  onNotify: (msg: string) => void;
}

const STATUS_TABS: Array<'All' | TicketStatus> = [
  'All',
  'Reported',
  'Acknowledged',
  'Dispatched',
  'Resolved',
];

export const ReportsView: React.FC<ReportsViewProps> = ({
  reports,
  onSelectReport,
  onStartNewScan,
  onClearAll,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | TicketStatus>('All');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DefectCategory>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'severity' | 'cost' | 'sla'>('newest');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports
      .filter((r) => {
        if (statusFilter !== 'All' && r.status !== statusFilter) return false;
        if (categoryFilter !== 'all' && r.stage1.defectCategory !== categoryFilter) return false;
        if (!q) return true;
        return (
          r.id.toLowerCase().includes(q) ||
          r.stage1.title.toLowerCase().includes(q) ||
          r.routing.name.toLowerCase().includes(q) ||
          (r.location?.formattedAddress.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'severity') {
          return b.predictions.severity.predicted - a.predictions.severity.predicted;
        }
        if (sortBy === 'cost') {
          return b.predictions.repairCostInr.predicted - a.predictions.repairCostInr.predicted;
        }
        if (sortBy === 'sla') {
          return a.predictions.slaHours.predicted - b.predictions.slaHours.predicted;
        }
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [reports, search, statusFilter, categoryFilter, sortBy]);

  const handleExportCsv = () => {
    downloadTextFile('adarsh_civic_reports.csv', reportsToCsv(reports), 'text/csv;charset=utf-8');
    onNotify('Exported reports as CSV.');
  };

  const handleExportJson = () => {
    downloadTextFile(
      'adarsh_civic_reports.json',
      JSON.stringify(reports, null, 2),
      'application/json;charset=utf-8',
    );
    onNotify('Exported reports as JSON.');
  };

  const retrainedCount = reports.filter((r) => Boolean(r.actualOutcome)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#111111]">
            Reports Log &amp; Officer Queue
          </h1>
          <p className="text-sm text-[#5E5E69] mt-1">
            {reports.length} stored locally in browser
            {retrainedCount > 0 ? ` · ${retrainedCount} with actual outcomes feeding OLS retraining` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {reports.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="h-10 px-3.5 rounded-xl bg-white border border-[#E8E8ED] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="h-10 px-3.5 rounded-xl bg-white border border-[#E8E8ED] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="h-10 px-3.5 rounded-xl bg-white border border-[#E8E8ED] hover:bg-[#FEF2F2] text-xs font-medium text-[#DC2626] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="h-10 px-3 rounded-xl bg-[#EFEFF2] text-xs font-medium text-[#111111] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="h-10 px-3 rounded-xl bg-[#DC2626] text-xs font-medium text-white cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              )}
            </>
          )}
          <button
            type="button"
            onClick={onStartNewScan}
            className="h-10 px-4 rounded-xl bg-[#111111] text-white text-xs font-medium hover:bg-[#262626] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Scan</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-white rounded-3xl border border-[#E8E8ED] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#888894] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ticket ID, title, department, or street address..."
              aria-label="Filter reports"
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-sm text-[#111111] placeholder:text-[#888894] focus:bg-white focus:border-[#111111] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | DefectCategory)}
              aria-label="Filter by defect category"
              className="h-10 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-xs font-medium text-[#111111] focus:bg-white focus:outline-none"
            >
              <option value="all">All Categories</option>
              {(Object.keys(CATEGORY_LABELS) as DefectCategory[])
                .filter((k) => k !== 'no_defect')
                .map((k) => (
                  <option key={k} value={k}>
                    {CATEGORY_LABELS[k]}
                  </option>
                ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort reports"
              className="h-10 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-xs font-medium text-[#111111] focus:bg-white focus:outline-none"
            >
              <option value="newest">Sort: Newest First</option>
              <option value="severity">Sort: Highest Severity</option>
              <option value="cost">Sort: Highest Est. Cost</option>
              <option value="sla">Sort: Shortest SLA</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F6F6F8] rounded-xl overflow-x-auto">
          {STATUS_TABS.map((tab) => {
            const count =
              tab === 'All' ? reports.length : reports.filter((r) => r.status === tab).length;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-white text-[#111111] shadow-xs'
                    : 'text-[#5E5E69] hover:text-[#111111]'
                }`}
              >
                {tab} <span className="font-mono tabular-nums opacity-70 ml-0.5">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Empty State vs List */}
      {reports.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E8E8ED] p-12 text-center space-y-3">
          <h2 className="text-lg font-semibold text-[#111111]">No reports saved yet</h2>
          <p className="text-sm text-[#686873] max-w-md mx-auto">
            Snap a photo or test one of the four Indian civic defect demo photos to run Linear Regression, inspect department routing, and save your first report here.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onStartNewScan}
              className="h-11 px-5 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] cursor-pointer"
            >
              Go to Photo Scanner
            </button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#E8E8ED] p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-[#111111]">No reports match your filters</p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusFilter('All');
              setCategoryFilter('all');
            }}
            className="text-xs font-medium text-[#111111] underline cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-[#E8E8ED] divide-y divide-[#F0F0F4] overflow-hidden">
          {filtered.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelectReport(r)}
              className="w-full text-left p-4 sm:px-6 hover:bg-[#FAFAFC] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#EFEFF2] shrink-0">
                  <ResilientImage
                    src={r.imageDataUrl}
                    alt={r.stage1.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-[#111111] truncate">{r.stage1.title}</p>
                  <p className="text-xs text-[#5E5E69] truncate">
                    <span className="font-mono tabular-nums">{r.id}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{r.routing.shortName}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{r.status}</span>
                    {r.actualOutcome ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="text-[#16A34A] font-medium">Retrained</span>
                      </>
                    ) : null}
                  </p>
                  <p className="text-xs text-[#888894] truncate">
                    {r.location?.formattedAddress || 'No GPS pin attached'} · {formatRelativeDate(r.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0 pl-20 sm:pl-0">
                <div className="grid grid-cols-2 gap-4 text-right font-mono tabular-nums">
                  <div>
                    <p className="text-xs font-semibold text-[#111111]">
                      {formatInrCompact(r.predictions.repairCostInr.predicted)}
                    </p>
                    <p className="text-[11px] font-sans text-[#888894]">Est. Cost</p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-[#111111]">
                      {r.predictions.slaHours.predicted} hrs
                    </p>
                    <p className="text-[11px] font-sans text-[#888894]">SLA</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <ProgressRing
                    percent={r.predictions.severity.predicted}
                    size={46}
                    strokeWidth={4.5}
                    color={getSeverityColor(r.severityTier)}
                    trackColor="#ECECF0"
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#111111]">
                      {Math.round(r.predictions.severity.predicted)}
                    </span>
                  </ProgressRing>
                  <ChevronRight className="w-4 h-4 text-[#888894]" />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
