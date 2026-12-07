import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  Phone,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { DEMO_SAMPLE_PHOTOS, type DemoSamplePhoto } from '../data/demoSamples.ts';
import {
  getDepartmentRouting,
  getSeverityColor,
  mapScoreToSeverityTier,
} from '../shared/helplines.ts';
import {
  ALL_FEATURE_KEYS,
  fitMultipleLinearRegression,
  formatInr,
  formatInrCompact,
  predictAllTargets,
} from '../shared/regression.ts';
import {
  FEATURE_META,
  type AnalyzeDefectResponse,
  type CivicReport,
  type DatasetRow,
  type ReportLocation,
  type RoadContext,
} from '../shared/types.ts';
import {
  buildCpgramsDraft,
  compressImageBlob,
  createThumbnailDataUrl,
  fetchAndCompressAsset,
  formatRelativeDate,
  generateTicketId,
} from '../utils/imageAndStorage.ts';
import { LocationPickerMap } from './LocationPickerMap.tsx';
import { ProgressRing } from './ProgressRing.tsx';
import { ResilientImage } from './ResilientImage.tsx';

const SCAN_STAGES = [
  'Step 1 · Reading visual features (X₁…X₇)',
  'Localizing primary defect bounding box',
  'Step 2 · Running Linear Regression (Y)',
  'Matching Indian department & helplines',
];

interface ScannerWorkspaceProps {
  hasMapsKey: boolean;
  reports: CivicReport[];
  feedbackRows: DatasetRow[];
  pendingPinLocation: ReportLocation | null;
  onClearPendingPin: () => void;
  onSaveReport: (report: CivicReport) => void;
  onSelectReport: (report: CivicReport) => void;
  onInferenceComplete: (result: AnalyzeDefectResponse) => void;
  onNavigate: (tab: 'overview' | 'reports' | 'map' | 'capstone') => void;
  onNotify: (msg: string) => void;
  focusTrigger: number;
}

export const ScannerWorkspace: React.FC<ScannerWorkspaceProps> = ({
  hasMapsKey,
  reports,
  feedbackRows,
  pendingPinLocation,
  onClearPendingPin,
  onSaveReport,
  onSelectReport,
  onInferenceComplete,
  onNavigate,
  onNotify,
  focusTrigger,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const scannerSectionRef = useRef<HTMLElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeSampleName, setActiveSampleName] = useState<string | null>(null);
  const [roadContext, setRoadContext] = useState<RoadContext>('municipal');
  const [isScanning, setIsScanning] = useState(false);
  const [scanStageIdx, setScanStageIdx] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showBbox, setShowBbox] = useState(true);
  const [result, setResult] = useState<AnalyzeDefectResponse | null>(null);
  const [location, setLocation] = useState<ReportLocation | null>(pendingPinLocation);
  const [savedTicketId, setSavedTicketId] = useState<string | null>(null);
  const [copiedDraft, setCopiedDraft] = useState(false);
  const [contribTarget, setContribTarget] = useState<'severity' | 'cost' | 'sla'>('severity');

  // Sync pinned location if user came from Map "Report Here"
  useEffect(() => {
    if (pendingPinLocation) {
      setLocation(pendingPinLocation);
    }
  }, [pendingPinLocation]);

  // Trigger scroll & highlight when user clicks top bar "Scan Issue"
  useEffect(() => {
    if (focusTrigger > 0) {
      scannerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusTrigger]);

  // Progressive scan status cue while Gemini runs
  useEffect(() => {
    if (!isScanning) {
      setScanStageIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setScanStageIdx((prev) => (prev + 1) % SCAN_STAGES.length);
    }, 1150);
    return () => window.clearInterval(id);
  }, [isScanning]);

  // Live overview telemetry computed from saved reports & real OLS model R²
  const overviewStats = useMemo(() => {
    const sevModel = fitMultipleLinearRegression('severityScore', ALL_FEATURE_KEYS, feedbackRows, 0.8);
    const totalReports = reports.length;
    if (totalReports === 0) {
      return {
        totalReports: 0,
        resolvedCount: 0,
        avgSeverity: 0,
        avgSla: 0,
        totalBudgetInr: 0,
        modelR2Pct: Math.round(sevModel.metrics.r2 * 1000) / 10,
        modelRmse: Math.round(sevModel.metrics.rmse * 10) / 10,
        trainCount: sevModel.metrics.trainCount,
      };
    }
    let sevSum = 0;
    let slaSum = 0;
    let budgetSum = 0;
    let resolvedCount = 0;
    for (const r of reports) {
      sevSum += r.predictions.severity.predicted;
      slaSum += r.predictions.slaHours.predicted;
      budgetSum += r.predictions.repairCostInr.predicted;
      if (r.status === 'Resolved') resolvedCount += 1;
    }
    return {
      totalReports,
      resolvedCount,
      avgSeverity: Math.round((sevSum / totalReports) * 10) / 10,
      avgSla: Math.round((slaSum / totalReports) * 10) / 10,
      totalBudgetInr: Math.round(budgetSum),
      modelR2Pct: Math.round(sevModel.metrics.r2 * 1000) / 10,
      modelRmse: Math.round(sevModel.metrics.rmse * 10) / 10,
      trainCount: sevModel.metrics.trainCount,
    };
  }, [reports, feedbackRows]);

  const runLiveAnalysis = async (
    imageDataUrl: string,
    base64: string,
    mimeType: string,
    ctx: RoadContext,
    sampleLabel: string | null,
  ) => {
    setPreviewUrl(imageDataUrl);
    setActiveSampleName(sampleLabel);
    setIsScanning(true);
    setScanError(null);
    setResult(null);
    setSavedTicketId(null);
    setCopiedDraft(false);

    try {
      const resp = await fetch('/api/analyze-defect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          roadContext: ctx,
          trainSplitRatio: 0.8,
          extraSamples: feedbackRows,
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data?.error || 'Could not analyze image.');
      }

      const typed = data as AnalyzeDefectResponse;
      setResult(typed);
      onInferenceComplete(typed);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unexpected analysis error.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileSelected = async (file: File | undefined | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setScanError('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    try {
      const compressed = await compressImageBlob(file, 720, 0.76);
      await runLiveAnalysis(compressed.dataUrl, compressed.base64, compressed.mimeType, roadContext, null);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to prepare photo.');
    }
  };

  const handleSampleClick = async (sample: DemoSamplePhoto) => {
    setRoadContext(sample.defaultRoadContext);
    try {
      const compressed = await fetchAndCompressAsset(sample.imageUrl);
      await runLiveAnalysis(
        compressed.dataUrl,
        compressed.base64,
        compressed.mimeType,
        sample.defaultRoadContext,
        sample.label,
      );
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Failed to load sample photo.');
    }
  };

  // Flipping Municipal <-> National Highway immediately flips x₆ (0 <-> 1)
  // and recomputes all 3 real OLS Linear Regression equations + routing!
  const handleRoadContextToggle = (nextCtx: RoadContext) => {
    setRoadContext(nextCtx);
    if (!result || !result.stage1.isCivicIssue) return;

    const updatedFeatures = {
      ...result.stage1.features,
      isHighway: nextCtx === 'highway' ? 1 : 0,
    };
    const reg = predictAllTargets(
      updatedFeatures,
      feedbackRows,
      0.8,
      result.stage1.defectCategory,
    );
    const nextTier = mapScoreToSeverityTier(reg.severity.predicted);
    const nextRouting = getDepartmentRouting(result.stage1.defectCategory, nextCtx, nextTier);

    const updated: AnalyzeDefectResponse = {
      ...result,
      stage1: {
        ...result.stage1,
        features: updatedFeatures,
      },
      predictions: {
        severity: reg.severity,
        repairCostInr: reg.repairCostInr,
        slaHours: reg.slaHours,
      },
      severityTier: nextTier,
      routing: nextRouting,
    };
    setResult(updated);
    onInferenceComplete(updated);
    onNotify(
      nextCtx === 'highway'
        ? 'Updated x₆ = 1 (National Highway) — regression recalculated & routed to NHAI 1033.'
        : 'Updated x₆ = 0 (Municipal Road) — regression recalculated for local authority.',
    );
  };

  const handleReset = () => {
    setPreviewUrl(null);
    setActiveSampleName(null);
    setResult(null);
    setScanError(null);
    setSavedTicketId(null);
    setCopiedDraft(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const handleSubmitReport = async () => {
    if (!result || !previewUrl || !result.stage1.isCivicIssue) return;
    const id = generateTicketId();
    const now = new Date().toISOString();
    const thumb = await createThumbnailDataUrl(previewUrl, 520);

    const newReport: CivicReport = {
      id,
      createdAt: now,
      updatedAt: now,
      status: 'Reported',
      imageDataUrl: thumb,
      isDemoSample: Boolean(activeSampleName),
      demoSampleName: activeSampleName ?? undefined,
      roadContext,
      location,
      stage1: result.stage1,
      predictions: result.predictions,
      severityTier: result.severityTier,
      routing: result.routing,
      audit: result.audit,
    };

    onSaveReport(newReport);
    setSavedTicketId(id);
    onClearPendingPin();
    onNotify(`Report ${id} saved to local tracker.`);
  };

  const handleCopyDraft = async () => {
    if (!result || !previewUrl) return;
    const draftReport: CivicReport = {
      id: savedTicketId || 'DRAFT',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'Reported',
      imageDataUrl: '',
      isDemoSample: Boolean(activeSampleName),
      roadContext,
      location,
      stage1: result.stage1,
      predictions: result.predictions,
      severityTier: result.severityTier,
      routing: result.routing,
      audit: result.audit,
    };
    try {
      await navigator.clipboard.writeText(buildCpgramsDraft(draftReport));
      setCopiedDraft(true);
      onNotify('Formal CPGRAMS complaint draft copied.');
      window.setTimeout(() => setCopiedDraft(false), 2500);
    } catch {
      onNotify('Could not copy to clipboard automatically.');
    }
  };

  const activeContributionPred = useMemo(() => {
    if (!result) return null;
    if (contribTarget === 'cost') return result.predictions.repairCostInr;
    if (contribTarget === 'sla') return result.predictions.slaHours;
    return result.predictions.severity;
  }, [result, contribTarget]);

  const maxAbsContribution = useMemo(() => {
    if (!activeContributionPred) return 1;
    const vals = activeContributionPred.contributions.map((c) => Math.abs(c.contribution));
    return Math.max(0.01, ...vals);
  }, [activeContributionPred]);

  const recentReports = reports.slice(0, 5);

  return (
    <div className="space-y-8">
      {/* Compact Hero Title Strip */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-2">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#686873] mb-2">
            Civic Infrastructure Reporter · India · Linear Regression Prototype
          </p>
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.03em] leading-[1.1] text-[#111111]">
            Snap a street defect. Measure severity in seconds.
          </h1>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#EFEFF2] rounded-xl self-start md:self-auto shrink-0">
          <button
            type="button"
            onClick={() => handleRoadContextToggle('municipal')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              roadContext === 'municipal'
                ? 'bg-white text-[#111111] shadow-xs'
                : 'text-[#5E5E69] hover:text-[#111111]'
            }`}
          >
            Municipal Road
          </button>
          <button
            type="button"
            onClick={() => handleRoadContextToggle('highway')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              roadContext === 'highway'
                ? 'bg-white text-[#111111] shadow-xs'
                : 'text-[#5E5E69] hover:text-[#111111]'
            }`}
          >
            National Highway
          </button>
        </div>
      </section>

      {/* Main 2-Column Cal AI Hero Workspace */}
      <section
        ref={scannerSectionRef}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
      >
        {/* Left: Photo Scanner Viewfinder */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-[#E8E8ED] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[#111111]">
                Defect Scanner
              </h2>
              <p className="text-xs text-[#686873] mt-0.5">
                {activeSampleName
                  ? `Sample photo · ${activeSampleName}`
                  : 'Upload or capture a clear outdoor photo'}
              </p>
            </div>

            {previewUrl && !isScanning && (
              <div className="flex items-center gap-2 shrink-0">
                {result?.stage1.boundingBox && (
                  <button
                    type="button"
                    onClick={() => setShowBbox((v) => !v)}
                    className="h-9 px-3 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {showBbox ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showBbox ? 'Hide Box' : 'Show Box'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReset}
                  className="h-9 px-3 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>New Scan</span>
                </button>
              </div>
            )}
          </div>

          {/* 4:3 Viewfinder Frame */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              void handleFileSelected(file);
            }}
            className={`relative w-full aspect-[4/3] rounded-2xl overflow-hidden transition-colors ${
              previewUrl
                ? 'bg-[#111111]'
                : isDragging
                  ? 'bg-[#EFEFF2] border-2 border-dashed border-[#111111]'
                  : 'bg-[#F6F6F8] border border-dashed border-[#D2D2DC]'
            }`}
          >
            {previewUrl ? (
              <>
                <ResilientImage
                  src={previewUrl}
                  alt={result?.stage1.title || 'Uploaded infrastructure defect photograph'}
                  className="w-full h-full object-cover"
                />

                {/* Cal AI Viewfinder Corner Brackets */}
                <div className="pointer-events-none absolute inset-4">
                  <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-white/85 rounded-tl-md" />
                  <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-white/85 rounded-tr-md" />
                  <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-white/85 rounded-bl-md" />
                  <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-white/85 rounded-br-md" />
                </div>

                {/* Animated Laser Sweep during live Gemini Vision call */}
                {isScanning && (
                  <div className="absolute inset-0 bg-black/35 flex flex-col justify-end p-5">
                    <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white/35 via-white/10 to-transparent border-t-2 border-white animate-scan-sweep pointer-events-none" />
                    <div className="relative z-10 bg-black/75 backdrop-blur-md text-white rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs sm:text-sm font-medium">
                        {SCAN_STAGES[scanStageIdx]}
                      </span>
                      <span className="font-mono text-[11px] text-white/75 tabular-nums whitespace-nowrap shrink-0">
                        {scanStageIdx + 1} / {SCAN_STAGES.length}
                      </span>
                    </div>
                  </div>
                )}

                {/* Normalized 2D Bounding Box Overlay (0..1000 scale) */}
                {!isScanning && showBbox && result?.stage1.isCivicIssue && result.stage1.boundingBox && (
                  <svg
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 w-full h-full"
                    aria-label="Detected defect bounding box"
                  >
                    <rect
                      x={result.stage1.boundingBox.xmin}
                      y={result.stage1.boundingBox.ymin}
                      width={Math.max(
                        10,
                        result.stage1.boundingBox.xmax - result.stage1.boundingBox.xmin,
                      )}
                      height={Math.max(
                        10,
                        result.stage1.boundingBox.ymax - result.stage1.boundingBox.ymin,
                      )}
                      fill="rgba(255,255,255,0.08)"
                      stroke="#FFFFFF"
                      strokeWidth="6"
                      rx="14"
                    />
                  </svg>
                )}

                {/* Measured scrim bottom caption after scan */}
                {!isScanning && result && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4 pt-10 text-white">
                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{result.stage1.title}</p>
                        <p className="text-xs text-white/80 truncate mt-0.5">
                          {result.stage1.defectLabel} · {result.stage1.extractionConfidence}% vision confidence ·{' '}
                          <span className="font-mono tabular-nums">
                            {(result.audit.latencyMs / 1000).toFixed(1)}s
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-white border border-[#E8E8ED] flex items-center justify-center mb-4">
                  <Camera className="w-6 h-6 text-[#111111]" />
                </div>
                <p className="text-base font-semibold text-[#111111]">
                  Drop a photo here to scan
                </p>
                <p className="text-sm text-[#686873] mt-1 max-w-xs">
                  Potholes, water pipe leaks, overflowing garbage bins, or damaged streetlights.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-11 px-5 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="h-11 px-4 rounded-xl bg-white border border-[#E8E8ED] text-[#111111] text-sm font-medium hover:bg-[#EFEFF2] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </button>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              className="hidden"
            />
          </div>

          {scanError && (
            <div
              role="alert"
              className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs sm:text-sm text-[#991B1B] space-y-2"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
              {scanError.toLowerCase().includes('quota') && (
                <div className="pl-6">
                  <button
                    type="button"
                    onClick={() => onNavigate('capstone')}
                    className="text-xs font-semibold text-[#7F1D1D] underline hover:text-[#111111] cursor-pointer"
                  >
                    Demo manual Linear Regression sliders in Capstone Lab →
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 4 Instant Viva Demo Photo Presets (each triggers real live Gemini API!) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#686873]">
              <span className="font-medium text-[#111111]">Quick Demo Photos</span>
              <span>Runs live Gemini + OLS Regression</span>
            </div>
            <div className="grid grid-cols-4 gap-2.5">
              {DEMO_SAMPLE_PHOTOS.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={isScanning}
                  onClick={() => void handleSampleClick(sample)}
                  className={`group text-left rounded-xl overflow-hidden transition-all cursor-pointer disabled:opacity-50 ${
                    activeSampleName === sample.label
                      ? 'ring-2 ring-[#111111] ring-offset-2'
                      : 'hover:opacity-90'
                  }`}
                >
                  <div className="aspect-[4/3] w-full bg-[#EFEFF2] rounded-xl overflow-hidden">
                    <ResilientImage
                      src={sample.imageUrl}
                      alt={sample.label}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <span className="block text-[11px] font-medium text-[#111111] truncate mt-1.5">
                    {sample.shortLabel}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Cal AI Ring Summary (Idle) OR Live Two-Stage Regression Readout (Scanned) */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-[#E8E8ED] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 flex flex-col justify-between gap-6">
          {!result && !isScanning && (
            <>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-[#111111]">
                    {overviewStats.totalReports > 0 ? 'Logged Civic Summary' : 'Regression Model Ready'}
                  </h2>
                  <p className="text-xs text-[#686873] mt-0.5">
                    {overviewStats.totalReports > 0
                      ? `${overviewStats.totalReports} local report${overviewStats.totalReports === 1 ? '' : 's'} · ${overviewStats.resolvedCount} resolved`
                      : `Trained on ${overviewStats.trainCount} rows (80/20 split)`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('capstone')}
                  className="text-xs font-medium text-[#111111] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Open Capstone Lab</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Cal AI Signature Large Central Ring Card */}
              <div className="bg-[#F6F6F8] rounded-2xl p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
                <div className="text-center sm:text-left">
                  <p className="text-xs text-[#686873]">
                    {overviewStats.totalReports > 0
                      ? 'Mean Predicted Severity'
                      : 'Severity Regressor Fit (R²)'}
                  </p>
                  <p className="text-5xl font-bold font-display tracking-[-0.04em] tabular-nums text-[#111111] mt-1">
                    {overviewStats.totalReports > 0
                      ? overviewStats.avgSeverity.toFixed(1)
                      : `${overviewStats.modelR2Pct}%`}
                  </p>
                  <p className="text-xs text-[#5E5E69] mt-2 max-w-[260px]">
                    {overviewStats.totalReports > 0
                      ? `Average score out of 100 · Model RMSE ±${overviewStats.modelRmse} pts`
                      : `Variance explained on unseen test set · RMSE ±${overviewStats.modelRmse} pts`}
                  </p>
                </div>

                <ProgressRing
                  percent={
                    overviewStats.totalReports > 0
                      ? overviewStats.avgSeverity
                      : overviewStats.modelR2Pct
                  }
                  size={132}
                  strokeWidth={11}
                  color={
                    overviewStats.totalReports > 0
                      ? getSeverityColor(mapScoreToSeverityTier(overviewStats.avgSeverity))
                      : '#111111'
                  }
                  trackColor="#E3E3EA"
                  ariaLabel="Primary regression score ring"
                >
                  <span className="font-mono text-xl font-semibold tabular-nums text-[#111111]">
                    {overviewStats.totalReports > 0
                      ? Math.round(overviewStats.avgSeverity)
                      : `${Math.round(overviewStats.modelR2Pct)}%`}
                  </span>
                  <span className="text-[11px] text-[#686873]">
                    {overviewStats.totalReports > 0
                      ? mapScoreToSeverityTier(overviewStats.avgSeverity)
                      : 'R² Fit'}
                  </span>
                </ProgressRing>
              </div>

              {/* Three Signature Macro-Style Sub-Rings */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#F6F6F8] rounded-2xl p-4 flex flex-col items-center text-center">
                  <ProgressRing
                    percent={
                      overviewStats.totalReports > 0
                        ? Math.min(100, (overviewStats.totalBudgetInr / 150000) * 100)
                        : 72
                    }
                    size={64}
                    strokeWidth={6}
                    color="#111111"
                    trackColor="#E3E3EA"
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#111111]">
                      ₹
                    </span>
                  </ProgressRing>
                  <p className="font-mono text-base font-semibold tabular-nums text-[#111111] mt-2.5">
                    {overviewStats.totalReports > 0
                      ? formatInrCompact(overviewStats.totalBudgetInr)
                      : '₹ INR'}
                  </p>
                  <p className="text-xs text-[#686873] mt-0.5">
                    {overviewStats.totalReports > 0 ? 'Est. Budget' : 'Cost Model'}
                  </p>
                </div>

                <div className="bg-[#F6F6F8] rounded-2xl p-4 flex flex-col items-center text-center">
                  <ProgressRing
                    percent={
                      overviewStats.totalReports > 0
                        ? Math.max(12, 100 - (overviewStats.avgSla / 72) * 100)
                        : 68
                    }
                    size={64}
                    strokeWidth={6}
                    color="#D97706"
                    trackColor="#E3E3EA"
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#111111]">
                      {overviewStats.totalReports > 0 ? `${Math.round(overviewStats.avgSla)}h` : 'hrs'}
                    </span>
                  </ProgressRing>
                  <p className="font-mono text-base font-semibold tabular-nums text-[#111111] mt-2.5">
                    {overviewStats.totalReports > 0 ? `${overviewStats.avgSla} hrs` : 'SLA hrs'}
                  </p>
                  <p className="text-xs text-[#686873] mt-0.5">
                    {overviewStats.totalReports > 0 ? 'Avg Fix SLA' : 'Time Model'}
                  </p>
                </div>

                <div
                  className="bg-[#F6F6F8] rounded-2xl p-4 flex flex-col items-center text-center"
                  title="R² (Coefficient of Determination) measures how closely the regression line fits unseen test data from 0.0 to 1.0 (1.0 = 100% perfect fit)."
                >
                  <ProgressRing
                    percent={overviewStats.modelR2Pct}
                    size={64}
                    strokeWidth={6}
                    color="#16A34A"
                    trackColor="#E3E3EA"
                  >
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#111111]">
                      R²
                    </span>
                  </ProgressRing>
                  <p className="font-mono text-base font-semibold tabular-nums text-[#111111] mt-2.5">
                    {(overviewStats.modelR2Pct / 100).toFixed(2)}
                  </p>
                  <p className="text-xs text-[#686873] mt-0.5">Test R² Fit</p>
                </div>
              </div>

              {/* Clean 2-Stage Pipeline Explanation Row */}
              <div className="border-t border-[#EAEAEF] pt-4 space-y-2">
                <p className="text-xs font-medium text-[#111111]">
                  How Adarsh answers &ldquo;How much / How many?&rdquo;
                </p>
                <p className="text-xs text-[#5E5E69] leading-relaxed">
                  Stage 1 extracts 7 numeric measurements (area, depth, damage, safety, traffic, road type, moisture) from your photo using Gemini Vision. Stage 2 runs category-matched Least-Squares Linear Regression models (trained on 210 calibrated Indian municipal cases — 30 per defect type) to predict Severity, Cost (₹), and Fix Deadline (SLA hours).
                </p>
                {feedbackRows.length > 0 && (
                  <p className="text-xs font-medium text-[#16A34A]">
                    Includes {feedbackRows.length} resolved feedback row{feedbackRows.length === 1 ? '' : 's'} retrained into the regression equations.
                  </p>
                )}
              </div>
            </>
          )}

          {/* Scanning Skeleton */}
          {isScanning && (
            <div className="flex-1 flex flex-col justify-between gap-5 py-2">
              <div className="space-y-2">
                <div className="h-4 w-40 bg-[#EFEFF2] rounded-md" />
                <div className="h-3 w-56 bg-[#F4F4F7] rounded-md" />
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-6 flex items-center justify-between gap-4">
                <div className="space-y-3 flex-1">
                  <div className="h-3 w-28 bg-[#E5E5EC] rounded-md" />
                  <div className="h-12 w-32 bg-[#E5E5EC] rounded-xl" />
                  <div className="h-3 w-44 bg-[#EAEAEF] rounded-md" />
                </div>
                <div className="w-[124px] h-[124px] rounded-full border-[10px] border-[#E5E5EC] shrink-0" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="bg-[#F6F6F8] rounded-2xl p-4 h-32 flex flex-col items-center justify-center gap-2">
                    <div className="w-12 h-12 rounded-full border-[5px] border-[#E5E5EC]" />
                    <div className="h-3 w-14 bg-[#E5E5EC] rounded-md" />
                  </div>
                ))}
              </div>
              <p className="text-xs text-[#686873] text-center">
                Running live feature extraction and Least-Squares regression…
              </p>
            </div>
          )}

          {/* Non-Civic Photo Gatekeeper State */}
          {!isScanning && result && !result.stage1.isCivicIssue && (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4">
              <div className="w-14 h-14 rounded-2xl bg-[#F6F6F8] flex items-center justify-center">
                <AlertTriangle className="w-6 h-6 text-[#D97706]" />
              </div>
              <div className="max-w-sm space-y-1.5">
                <h2 className="text-lg font-semibold text-[#111111]">No Civic Defect Detected</h2>
                <p className="text-sm text-[#5E5E69] leading-relaxed">{result.stage1.summary}</p>
              </div>
              <p className="text-xs text-[#686873] max-w-sm">
                This acts as an anomaly/input gate check so unrelated photos do not distort municipal regression queues.
              </p>
              <button
                type="button"
                onClick={handleReset}
                className="h-11 px-5 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] transition-colors cursor-pointer"
              >
                Try Another Photo
              </button>
            </div>
          )}

          {/* Scanned Valid Defect — Cal AI Regression Readout */}
          {!isScanning && result && result.stage1.isCivicIssue && (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs text-[#686873]">
                    {result.stage1.defectLabel} · {roadContext === 'highway' ? 'National Highway (x₆ = 1)' : 'Municipal Road (x₆ = 0)'}
                  </p>
                  <h2 className="text-xl font-bold tracking-tight text-[#111111] mt-0.5">
                    {result.stage1.title}
                  </h2>
                </div>
                <span
                  className="text-xs font-semibold whitespace-nowrap shrink-0 mt-1"
                  style={{ color: getSeverityColor(result.severityTier) }}
                >
                  {result.severityTier} Priority
                </span>
              </div>

              {/* Primary Severity Regression Ring */}
              <div className="bg-[#F6F6F8] rounded-2xl p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#686873]">Predicted Severity Score (ŷ₁)</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl sm:text-5xl font-bold font-display tracking-[-0.04em] tabular-nums text-[#111111]">
                      {result.predictions.severity.predicted.toFixed(1)}
                    </span>
                    <span className="text-sm text-[#686873] font-mono tabular-nums">/ 100</span>
                  </div>
                  <p className="text-xs text-[#5E5E69] mt-1.5 font-mono tabular-nums">
                    Range: {result.predictions.severity.rangeLow.toFixed(1)} – {result.predictions.severity.rangeHigh.toFixed(1)} · R² = {result.predictions.severity.modelR2.toFixed(2)}
                  </p>
                </div>

                <ProgressRing
                  percent={result.predictions.severity.predicted}
                  size={106}
                  strokeWidth={10}
                  color={getSeverityColor(result.severityTier)}
                  trackColor="#E2E2E9"
                  ariaLabel={`Predicted severity ${result.predictions.severity.predicted} out of 100, ${result.severityTier}`}
                >
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#111111]">
                    {Math.round(result.predictions.severity.predicted)}
                  </span>
                  <span className="text-[10px] font-medium text-[#5E5E69]">
                    {result.severityTier}
                  </span>
                </ProgressRing>
              </div>

              {/* Three Macro Sub-Rings: Repair Cost, SLA Time, Surface Area */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-[#F6F6F8] rounded-2xl p-3.5 text-center flex flex-col items-center">
                  <ProgressRing
                    percent={Math.max(10, Math.min(100, (result.predictions.repairCostInr.predicted / 20000) * 100))}
                    size={54}
                    strokeWidth={5}
                    color="#111111"
                    trackColor="#E2E2E9"
                  >
                    <span className="font-mono text-[10px] font-semibold text-[#111111]">₹</span>
                  </ProgressRing>
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#111111] mt-2">
                    {formatInrCompact(result.predictions.repairCostInr.predicted)}
                  </p>
                  <p className="text-[11px] text-[#686873]">Est. Cost (ŷ₂)</p>
                </div>

                <div
                  className="bg-[#F6F6F8] rounded-2xl p-3.5 text-center flex flex-col items-center"
                  title="Target SLA deadline: higher risk issues get shorter hours to resolve."
                >
                  <ProgressRing
                    percent={Math.max(
                      12,
                      Math.min(100, 100 - (result.predictions.slaHours.predicted / 72) * 100),
                    )}
                    size={54}
                    strokeWidth={5}
                    color="#EA580C"
                    trackColor="#E2E2E9"
                  >
                    <span className="font-mono text-[10px] font-semibold text-[#111111]">SLA</span>
                  </ProgressRing>
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#111111] mt-2">
                    ≤ {result.predictions.slaHours.predicted} hrs
                  </p>
                  <p className="text-[11px] text-[#686873]">Fix Within (ŷ₃)</p>
                </div>

                <div className="bg-[#F6F6F8] rounded-2xl p-3.5 text-center flex flex-col items-center">
                  <ProgressRing
                    percent={Math.min(100, (result.stage1.features.areaSqm / 18) * 100)}
                    size={54}
                    strokeWidth={5}
                    color="#16A34A"
                    trackColor="#E2E2E9"
                  >
                    <span className="font-mono text-[10px] font-semibold text-[#111111]">m²</span>
                  </ProgressRing>
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#111111] mt-2">
                    {result.stage1.features.areaSqm} m²
                  </p>
                  <p className="text-[11px] text-[#686873]">
                    Depth {result.stage1.features.depthCm} cm
                  </p>
                </div>
              </div>

              {/* Explainable Regression Equation Contribution Bars (bᵢ × xᵢ) */}
              <div className="border-t border-[#EAEAEF] pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#111111]">
                    Equation Breakdown (bᵢ × xᵢ)
                  </span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#EFEFF2] rounded-lg">
                    {(
                      [
                        { id: 'severity', label: 'Severity' },
                        { id: 'cost', label: 'Cost ₹' },
                        { id: 'sla', label: 'Time' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setContribTarget(t.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          contribTarget === t.id
                            ? 'bg-white text-[#111111] shadow-xs'
                            : 'text-[#686873] hover:text-[#111111]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {activeContributionPred?.contributions.map((c) => {
                    const widthPct = Math.max(
                      4,
                      Math.round((Math.abs(c.contribution) / maxAbsContribution) * 100),
                    );
                    const fMeta = FEATURE_META.find((m) => m.key === c.key);
                    const formattedVal =
                      contribTarget === 'cost'
                        ? `${c.contribution >= 0 ? '+' : '−'}${formatInrCompact(Math.abs(c.contribution))}`
                        : `${c.contribution >= 0 ? '+' : '−'}${Math.abs(c.contribution).toFixed(1)}`;
                    return (
                      <div key={c.key} className="grid grid-cols-12 items-center gap-2 text-xs">
                        <span className="col-span-5 text-[#5E5E69] truncate">
                          <span className="font-mono text-[#111111] mr-1">{fMeta?.symbol}</span>
                          {c.label} ({c.value}
                          {c.unit === '0/1' ? '' : c.unit})
                        </span>
                        <div className="col-span-5 h-2 bg-[#EFEFF2] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor: c.contribution < 0 ? '#16A34A' : '#111111',
                            }}
                          />
                        </div>
                        <span className="col-span-2 text-right font-mono tabular-nums text-[11px] text-[#111111]">
                          {formattedVal}
                        </span>
                      </div>
                    );
                  })}
                  {activeContributionPred && (
                    <div className="flex items-center justify-between pt-1 text-[11px] text-[#686873] font-mono tabular-nums">
                      <span>
                        Intercept (b₀):{' '}
                        {contribTarget === 'cost'
                          ? formatInr(activeContributionPred.intercept)
                          : activeContributionPred.intercept.toFixed(1)}
                      </span>
                      <span>
                        Predicted ŷ ={' '}
                        {contribTarget === 'cost'
                          ? formatInr(activeContributionPred.predicted)
                          : contribTarget === 'sla'
                            ? `${activeContributionPred.predicted} hrs`
                            : `${activeContributionPred.predicted} pts`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Post-Scan Full-Width Action Split: Pin Location & Verified Indian Helplines */}
      {!isScanning && result && result.stage1.isCivicIssue && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Pin & Submit */}
          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E8E8ED] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#111111]">Pin Location & Save Report</h3>
                <p className="text-xs text-[#686873] mt-0.5">
                  Optional GPS or Google Maps pin for accurate municipal routing
                </p>
              </div>
              {savedTicketId && (
                <span className="text-xs font-mono font-semibold text-[#16A34A] whitespace-nowrap shrink-0">
                  Saved · {savedTicketId}
                </span>
              )}
            </div>

            <LocationPickerMap
              hasMapsKey={hasMapsKey}
              location={location}
              onChange={setLocation}
              severityTier={result.severityTier}
              severityScore={result.predictions.severity.predicted}
              onNotify={onNotify}
            />

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#EAEAEF]">
              {!savedTicketId ? (
                <button
                  type="button"
                  onClick={() => void handleSubmitReport()}
                  className="h-11 px-5 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Save to Reports Log</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="h-11 px-5 rounded-xl bg-[#111111] text-white text-sm font-medium hover:bg-[#262626] transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>View Saved Ticket</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleCopyDraft()}
                className="h-11 px-4 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-[#111111] text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedDraft ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
                <span>{copiedDraft ? 'Copied Draft' : 'Copy CPGRAMS Draft'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('capstone')}
                className="h-11 px-4 rounded-xl text-[#5E5E69] hover:text-[#111111] hover:bg-[#F6F6F8] text-sm font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Inspect in Lab</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Verified Department Routing, Helplines & Safety Steps */}
          <div className="lg:col-span-5 bg-white rounded-3xl border border-[#E8E8ED] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 space-y-5">
            <div>
              <p className="text-xs text-[#686873]">Routed Indian Civic Authority</p>
              <h3 className="text-base font-semibold text-[#111111] mt-0.5">
                {result.routing.name}
              </h3>
              <p className="text-xs text-[#5E5E69] mt-0.5">
                {result.routing.jurisdiction} ·{' '}
                <a
                  href={result.routing.portalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#111111] underline inline-flex items-center gap-0.5"
                >
                  <span>{result.routing.portalName}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#111111]">Verified National Helplines</p>
              <div className="divide-y divide-[#F0F0F4] border-y border-[#F0F0F4]">
                {result.routing.helplines.map((h) => (
                  <div key={h.number} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#111111]">{h.label}</p>
                      <p className="text-xs text-[#686873] truncate">{h.scope}</p>
                    </div>
                    <a
                      href={`tel:${h.number}`}
                      className={`h-9 px-3.5 rounded-xl font-mono text-xs font-semibold tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                        h.urgent
                          ? 'bg-[#111111] text-white hover:bg-[#262626]'
                          : 'bg-[#F6F6F8] text-[#111111] hover:bg-[#EFEFF2]'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{h.number}</span>
                    </a>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#686873]">
                Numbers are served from a verified static directory (never AI-generated). For life-threatening emergencies, dial 112 directly.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#111111]">Immediate Citizen Safety Steps</p>
              <ol className="space-y-2 text-sm text-[#3F3F46]">
                {result.stage1.immediateSteps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-[#111111] mt-0.5 tabular-nums w-4 shrink-0">
                      {i + 1}.
                    </span>
                    <span className="leading-snug text-[13px]">{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="border-t border-[#EAEAEF] pt-3.5 space-y-1">
              <p className="text-xs font-semibold text-[#111111]">Suggested Engineering Fix</p>
              <p className="text-xs text-[#5E5E69] leading-relaxed">{result.stage1.repairMethod}</p>
              <p className="text-[11px] text-[#888894] pt-1 leading-relaxed">
                Visual estimation cues: {result.stage1.visualNotes}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Recently Scanned Issues — Cal AI Log Row Style */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold tracking-tight text-[#111111]">
            Recently Logged Issues
          </h2>
          {reports.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-[#5E5E69] hover:text-[#111111] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>View all ({reports.length})</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {recentReports.length === 0 ? (
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#111111]">No civic reports saved yet</p>
              <p className="text-xs text-[#686873] mt-1">
                Pick any quick demo photo above or upload your own road defect image to run live Linear Regression and save your first ticket.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSampleClick(DEMO_SAMPLE_PHOTOS[0])}
              disabled={isScanning}
              className="h-10 px-4 rounded-xl bg-[#111111] text-white text-xs font-medium hover:bg-[#262626] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              Scan Pothole Sample
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-3xl border border-[#E8E8ED] divide-y divide-[#F0F0F4] overflow-hidden">
            {recentReports.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectReport(r)}
                className="w-full text-left p-4 sm:px-6 hover:bg-[#FAFAFC] transition-colors flex items-center justify-between gap-4 cursor-pointer"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 rounded-2xl overflow-hidden bg-[#EFEFF2] shrink-0">
                    <ResilientImage
                      src={r.imageDataUrl}
                      alt={r.stage1.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111111] truncate">{r.stage1.title}</p>
                    <p className="text-xs text-[#686873] truncate mt-0.5">
                      <span>{r.routing.shortName}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">
                        {formatInrCompact(r.predictions.repairCostInr.predicted)}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">
                        {r.predictions.slaHours.predicted} hrs
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{r.status}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatRelativeDate(r.createdAt)}</span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="hidden sm:block text-right">
                    <p
                      className="text-xs font-semibold"
                      style={{ color: getSeverityColor(r.severityTier) }}
                    >
                      {r.severityTier}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#888894]">{r.id}</p>
                  </div>
                  <ProgressRing
                    percent={r.predictions.severity.predicted}
                    size={44}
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
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
