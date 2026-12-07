import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { BookOpen, Camera, FileText, MapPin } from 'lucide-react';
import { CapstoneVivaLab } from './components/CapstoneVivaLab.tsx';
import { FullMapView } from './components/FullMapView.tsx';
import { ReportDetailDrawer } from './components/ReportDetailDrawer.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { ScannerWorkspace } from './components/ScannerWorkspace.tsx';
import { getDepartmentRouting, mapScoreToSeverityTier } from './shared/helplines.ts';
import { predictAllTargets, REGRESSION_MODEL_VERSION } from './shared/regression.ts';
import type {
  ActualOutcomeFeedback,
  AnalyzeDefectResponse,
  CivicReport,
  ReportLocation,
  TicketStatus,
} from './shared/types.ts';
import {
  extractFeedbackDatasetRows,
  loadLastInferenceFromStorage,
  loadReportsFromStorage,
  saveLastInferenceToStorage,
  saveReportsToStorage,
} from './utils/imageAndStorage.ts';

type ActiveTab = 'overview' | 'reports' | 'map' | 'capstone';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() ?? '';

function migrateReportsIfNeeded(stored: CivicReport[]): CivicReport[] {
  const needsMigration = stored.some(
    (r) => r.stage1.isCivicIssue && r.audit?.modelVersion !== REGRESSION_MODEL_VERSION,
  );
  if (!needsMigration) return stored;

  const feedback = extractFeedbackDatasetRows(stored);
  const upgraded = stored.map((r) => {
    if (!r.stage1.isCivicIssue || r.audit?.modelVersion === REGRESSION_MODEL_VERSION) return r;
    const reg = predictAllTargets(r.stage1.features, feedback, 0.8, r.stage1.defectCategory);
    const tier = mapScoreToSeverityTier(reg.severity.predicted);
    return {
      ...r,
      predictions: {
        severity: reg.severity,
        repairCostInr: reg.repairCostInr,
        slaHours: reg.slaHours,
      },
      severityTier: tier,
      routing: getDepartmentRouting(r.stage1.defectCategory, r.roadContext, tier),
      audit: {
        ...r.audit,
        trainingRows: reg.trainCount,
        testRows: reg.testCount,
        regressionScope: reg.scope,
        modelVersion: REGRESSION_MODEL_VERSION,
      },
    };
  });
  saveReportsToStorage(upgraded);
  return upgraded;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [reports, setReports] = useState<CivicReport[]>(() =>
    migrateReportsIfNeeded(loadReportsFromStorage()),
  );
  const [lastInference, setLastInference] = useState<AnalyzeDefectResponse | null>(() => {
    const stored = loadLastInferenceFromStorage();
    if (!stored || !stored.stage1.isCivicIssue || stored.audit?.modelVersion === REGRESSION_MODEL_VERSION) {
      return stored;
    }
    const reg = predictAllTargets(stored.stage1.features, [], 0.8, stored.stage1.defectCategory);
    const tier = mapScoreToSeverityTier(reg.severity.predicted);
    const upgraded: AnalyzeDefectResponse = {
      ...stored,
      predictions: {
        severity: reg.severity,
        repairCostInr: reg.repairCostInr,
        slaHours: reg.slaHours,
      },
      severityTier: tier,
      routing: getDepartmentRouting(
        stored.stage1.defectCategory,
        stored.stage1.features.isHighway === 1 ? 'highway' : 'municipal',
        tier,
      ),
      audit: {
        ...stored.audit,
        trainingRows: reg.trainCount,
        testRows: reg.testCount,
        regressionScope: reg.scope,
        modelVersion: REGRESSION_MODEL_VERSION,
      },
    };
    saveLastInferenceToStorage(upgraded);
    return upgraded;
  });
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [focusedMapReportId, setFocusedMapReportId] = useState<string | null>(null);
  const [pendingPinLocation, setPendingPinLocation] = useState<ReportLocation | null>(null);
  const [scanFocusTrigger, setScanFocusTrigger] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [mapsQuotaReached, setMapsQuotaReached] = useState(false);

  // Listen for global Google Maps Platform Tier 1 / Tier 2 quota events
  useEffect(() => {
    const handler = () => setMapsQuotaReached(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  const notify = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const feedbackRows = useMemo(() => extractFeedbackDatasetRows(reports), [reports]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) ?? null,
    [reports, selectedReportId],
  );

  const persistReports = useCallback(
    (updater: (prev: CivicReport[]) => CivicReport[]) => {
      setReports((prev) => {
        const next = updater(prev);
        const ok = saveReportsToStorage(next);
        if (!ok) {
          notify('Browser storage limit reached; older items may be trimmed.');
        }
        return next;
      });
    },
    [notify],
  );

  const handleSaveReport = useCallback(
    (newReport: CivicReport) => {
      persistReports((prev) => [newReport, ...prev]);
    },
    [persistReports],
  );

  const handleUpdateStatus = useCallback(
    (id: string, status: TicketStatus) => {
      persistReports((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status, updatedAt: new Date().toISOString() } : r)),
      );
      notify(`Ticket ${id} marked as ${status}.`);
    },
    [persistReports, notify],
  );

  const handleSaveActualOutcome = useCallback(
    (id: string, outcome: ActualOutcomeFeedback) => {
      persistReports((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                status: 'Resolved',
                actualOutcome: outcome,
                updatedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      notify('Actual repair outcome saved — Linear Regression equations retrained.');
    },
    [persistReports, notify],
  );

  const handleDeleteReport = useCallback(
    (id: string) => {
      persistReports((prev) => prev.filter((r) => r.id !== id));
      setSelectedReportId(null);
      notify(`Report ${id} deleted.`);
    },
    [persistReports, notify],
  );

  const handleClearAll = useCallback(() => {
    persistReports(() => []);
    setSelectedReportId(null);
    notify('All local reports cleared.');
  }, [persistReports, notify]);

  const handleInferenceComplete = useCallback((res: AnalyzeDefectResponse) => {
    setLastInference(res);
    saveLastInferenceToStorage(res);
  }, []);

  const handleScanCta = () => {
    setActiveTab('overview');
    setScanFocusTrigger((n) => n + 1);
  };

  const handleViewOnMap = (report: CivicReport) => {
    setSelectedReportId(null);
    setFocusedMapReportId(report.id);
    setActiveTab('map');
  };

  const handleStartReportAtLocation = (loc: ReportLocation) => {
    setPendingPinLocation(loc);
    setActiveTab('overview');
    setScanFocusTrigger((n) => n + 1);
    notify('Map pin attached. Upload or pick a photo to complete scan.');
  };

  const hasMapsKey = MAPS_API_KEY.length > 0;

  const content = (
    <div className="min-h-screen flex flex-col bg-[#F6F6F8] text-[#111111]">
      {/* Required Google Maps Platform Demo Key Quota Banner */}
      {mapsQuotaReached && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 1-Row, 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F6F6F8]/90 backdrop-blur-md border-b border-[#E8E8ED]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-xl font-bold tracking-[-0.04em] text-[#111111] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Adarsh
          </button>

          {/* Zone 2: 4 concise single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'reports', label: 'Reports' },
                { id: 'map', label: 'Map' },
                { id: 'capstone', label: 'Capstone Lab' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'text-[#111111] underline decoration-2 underline-offset-8'
                    : 'text-[#5E5E69] hover:text-[#111111]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={handleScanCta}
            className="h-9 md:h-10 px-4 rounded-xl bg-[#111111] text-white text-xs md:text-sm font-medium hover:bg-[#262626] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Scan Issue
          </button>
        </div>
      </header>

      {/* Main Responsive Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-14">
        {activeTab === 'overview' && (
          <ScannerWorkspace
            hasMapsKey={hasMapsKey}
            reports={reports}
            feedbackRows={feedbackRows}
            pendingPinLocation={pendingPinLocation}
            onClearPendingPin={() => setPendingPinLocation(null)}
            onSaveReport={handleSaveReport}
            onSelectReport={(r) => setSelectedReportId(r.id)}
            onInferenceComplete={handleInferenceComplete}
            onNavigate={setActiveTab}
            onNotify={notify}
            focusTrigger={scanFocusTrigger}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsView
            reports={reports}
            onSelectReport={(r) => setSelectedReportId(r.id)}
            onStartNewScan={handleScanCta}
            onClearAll={handleClearAll}
            onNotify={notify}
          />
        )}

        {activeTab === 'map' && (
          <FullMapView
            hasMapsKey={hasMapsKey}
            reports={reports}
            focusedReportId={focusedMapReportId}
            onSelectReport={(r) => setSelectedReportId(r.id)}
            onStartReportAtLocation={handleStartReportAtLocation}
            onNotify={notify}
          />
        )}

        {activeTab === 'capstone' && (
          <CapstoneVivaLab
            feedbackRows={feedbackRows}
            lastInference={lastInference}
            onNotify={notify}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="hidden md:block border-t border-[#E8E8ED] py-6">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#686873]">
          <span>
            Adarsh · Civic Infrastructure Reporting &amp; Class 11 AI Capstone Prototype (SDG 11 · SDG 9 · SDG 6)
          </span>
          <span>
            For life-safety emergencies dial <a href="tel:112" className="font-mono font-semibold text-[#111111]">112</a> ·{' '}
            <a
              href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#111111] underline"
            >
              Google Maps Terms
            </a>
          </span>
        </div>
      </footer>

      {/* Mobile Bottom Thumb-Zone Navigation Bar (compact h-14 keeps sticky total <= 15% on mobile) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 backdrop-blur-md border-t border-[#E8E8ED] grid grid-cols-4"
      >
        {(
          [
            { id: 'overview', label: 'Scan', icon: Camera },
            { id: 'reports', label: 'Reports', icon: FileText },
            { id: 'map', label: 'Map', icon: MapPin },
            { id: 'capstone', label: 'Lab', icon: BookOpen },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[#111111]' : 'text-[#888894]'
              }`}
            >
              <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
              <span className="whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Slide-Over Report Detail Drawer */}
      <ReportDetailDrawer
        report={selectedReport}
        onClose={() => setSelectedReportId(null)}
        onUpdateStatus={handleUpdateStatus}
        onSaveActualOutcome={handleSaveActualOutcome}
        onDelete={handleDeleteReport}
        onViewOnMap={handleViewOnMap}
        onNotify={notify}
      />

      {/* Non-blocking Toast */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#111111] text-white text-xs font-medium px-4 py-2.5 rounded-xl shadow-lg max-w-[90vw] truncate"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );

  if (!hasMapsKey) {
    return content;
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      region="IN"
      language="en"
      libraries={['places', 'marker']}
    >
      {content}
    </APIProvider>
  );
}
