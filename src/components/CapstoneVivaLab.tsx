import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  RotateCcw,
} from 'lucide-react';
import {
  EMPATHY_MAP,
  FIVE_W_ONE_H,
  PREDICTIVE_QUESTIONS,
  PYTHON_SKLEARN_SNIPPET,
  VIVA_QA_CARDS,
  type VivaCard,
} from '../data/demoSamples.ts';
import { ACTIVE_CATEGORIES, CALIBRATED_DATASET, datasetToCsv } from '../shared/dataset.ts';
import { getSeverityColor, mapScoreToSeverityTier } from '../shared/helplines.ts';
import {
  ALL_FEATURE_KEYS,
  fitMultipleLinearRegression,
  fitSimpleLinearRegression,
  formatInr,
  formatInrCompact,
  predictAllTargets,
  type RegressionScope,
} from '../shared/regression.ts';
import {
  CATEGORY_LABELS,
  FEATURE_META,
  TARGET_META,
  type AnalyzeDefectResponse,
  type DatasetRow,
  type DefectFeatures,
  type FeatureKey,
  type TargetKey,
} from '../shared/types.ts';
import { downloadTextFile } from '../utils/imageAndStorage.ts';
import { ProgressRing } from './ProgressRing.tsx';
import {
  ActualVsPredictedChart,
  BestFitScatterChart,
  ErrorResidualChart,
} from './RegressionCharts.tsx';

type LabTab = 'scoping' | 'regression' | 'calculator' | 'dataset' | 'json' | 'viva';

const DEFAULT_CALC_FEATURES: DefectFeatures = {
  areaSqm: 2.4,
  depthCm: 12,
  structuralDamage: 62,
  publicSafetyRisk: 70,
  trafficExposure: 65,
  isHighway: 0,
  waterPresence: 45,
};

interface CapstoneVivaLabProps {
  feedbackRows: DatasetRow[];
  lastInference: AnalyzeDefectResponse | null;
  onNotify: (msg: string) => void;
}

export const CapstoneVivaLab: React.FC<CapstoneVivaLabProps> = ({
  feedbackRows,
  lastInference,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<LabTab>('regression');

  // Regression Lab controls
  const [regMode, setRegMode] = useState<'simple' | 'multiple'>('multiple');
  const [target, setTarget] = useState<TargetKey>('severityScore');
  const [regScope, setRegScope] = useState<RegressionScope>(() =>
    lastInference?.stage1.isCivicIssue && lastInference.stage1.defectCategory !== 'no_defect'
      ? lastInference.stage1.defectCategory
      : 'pothole',
  );
  const [simpleFeature, setSimpleFeature] = useState<FeatureKey>('publicSafetyRisk');
  const [selectedFeatures, setSelectedFeatures] = useState<FeatureKey[]>(ALL_FEATURE_KEYS);
  const [splitRatio, setSplitRatio] = useState<number>(0.8);

  // What-If Calculator sliders
  const [calcScope, setCalcScope] = useState<RegressionScope>(() =>
    lastInference?.stage1.isCivicIssue && lastInference.stage1.defectCategory !== 'no_defect'
      ? lastInference.stage1.defectCategory
      : 'pothole',
  );
  const [calcInput, setCalcInput] = useState<DefectFeatures>(
    lastInference?.stage1.isCivicIssue ? lastInference.stage1.features : DEFAULT_CALC_FEATURES,
  );

  // Dataset table pagination
  const [page, setPage] = useState(0);
  const pageSize = 12;
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  // Viva Q&A state
  const [vivaTopic, setVivaTopic] = useState<'All' | VivaCard['topic']>('All');
  const [openCardIds, setOpenCardIds] = useState<Record<number, boolean>>({ 1: true });

  const combinedDataset = useMemo(
    () => [...feedbackRows, ...CALIBRATED_DATASET],
    [feedbackRows],
  );

  const simpleModel = useMemo(
    () => fitSimpleLinearRegression(simpleFeature, target, feedbackRows, splitRatio, regScope),
    [simpleFeature, target, feedbackRows, splitRatio, regScope],
  );

  const multipleModel = useMemo(
    () => fitMultipleLinearRegression(target, selectedFeatures, feedbackRows, splitRatio, regScope),
    [target, selectedFeatures, feedbackRows, splitRatio, regScope],
  );

  const calcPredictions = useMemo(
    () => predictAllTargets(calcInput, feedbackRows, splitRatio, calcScope),
    [calcInput, feedbackRows, splitRatio, calcScope],
  );

  const toggleFeature = (key: FeatureKey) => {
    setSelectedFeatures((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev; // Keep at least 1 independent variable
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const activeMetrics = regMode === 'simple' ? simpleModel.metrics : multipleModel.metrics;
  const tMeta = TARGET_META[target];
  const fSimpleMeta = FEATURE_META.find((f) => f.key === simpleFeature)!;

  const formatMetric = (v: number, isSquared = false) => {
    if (target === 'repairCostInr') {
      if (isSquared) {
        if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M ₹²`;
        if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k ₹²`;
        return `${Math.round(v)} ₹²`;
      }
      return formatInr(v);
    }
    if (isSquared) return v.toFixed(1);
    return `${v.toFixed(2)} ${target === 'slaHours' ? 'hrs' : 'pts'}`;
  };

  const latestScanTargetValue = useMemo(() => {
    if (!lastInference?.stage1.isCivicIssue) return null;
    if (target === 'severityScore') return lastInference.predictions.severity.predicted;
    if (target === 'repairCostInr') return lastInference.predictions.repairCostInr.predicted;
    return lastInference.predictions.slaHours.predicted;
  }, [lastInference, target]);

  const filteredViva = useMemo(
    () =>
      vivaTopic === 'All'
        ? VIVA_QA_CARDS
        : VIVA_QA_CARDS.filter((c) => c.topic === vivaTopic),
    [vivaTopic],
  );

  const pageCount = Math.ceil(combinedDataset.length / pageSize);
  const pagedRows = combinedDataset.slice(page * pageSize, page * pageSize + pageSize);

  const handleDownloadDataset = () => {
    downloadTextFile(
      'adarsh_civic_regression_dataset.csv',
      datasetToCsv(combinedDataset),
      'text/csv;charset=utf-8',
    );
    onNotify(`Downloaded ${combinedDataset.length}-row CSV dataset.`);
  };

  const handleCopyPython = async () => {
    try {
      await navigator.clipboard.writeText(PYTHON_SKLEARN_SNIPPET);
      setCopiedCode(true);
      onNotify('Python scikit-learn script copied.');
      window.setTimeout(() => setCopiedCode(false), 2200);
    } catch {
      onNotify('Could not copy script.');
    }
  };

  const handleCopyJson = async () => {
    if (!lastInference) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastInference, null, 2));
      setCopiedJson(true);
      onNotify('Live inference JSON copied.');
      window.setTimeout(() => setCopiedJson(false), 2200);
    } catch {
      onNotify('Could not copy JSON.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="pt-2 space-y-2">
        <p className="text-xs font-medium text-[#686873]">
          CBSE Class 11 AI (Code 843) · Unit 4 Capstone Project &amp; Supervised Linear Regression
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-[#111111]">
          Capstone &amp; Viva Lab
        </h1>
        <p className="text-sm text-[#5E5E69] max-w-3xl">
          Live interactive documentation of every textbook concept behind Adarsh—from Design Thinking and SDGs to real Least-Squares Linear Regression (<span className="font-mono">y = mx + c</span>), Train–Test evaluation metrics, downloadable CSV dataset, API provenance, and Viva Q&amp;As.
        </p>
      </div>

      {/* 6 Single-Line Interactive Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#EFEFF2] rounded-2xl overflow-x-auto">
        {(
          [
            { id: 'regression', label: 'Linear Regression' },
            { id: 'scoping', label: 'Design Thinking' },
            { id: 'calculator', label: 'What-If Formula' },
            { id: 'dataset', label: 'Dataset & Python' },
            { id: 'json', label: 'Live JSON' },
            { id: 'viva', label: 'Viva Q&A (18)' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 text-xs font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? 'bg-white text-[#111111] shadow-xs'
                : 'text-[#5E5E69] hover:text-[#111111]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DESIGN THINKING & CAPSTONE SCOPING */}
      {activeTab === 'scoping' && (
        <div className="space-y-6">
          {/* UN SDGs */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#111111]">
                01. UN Sustainable Development Goals (SDGs)
              </h2>
              <p className="text-xs text-[#686873] mt-0.5">
                Social impact alignment required by the Class 11 AI Capstone handbook
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5">
                <p className="font-mono text-xs font-semibold text-[#111111]">SDG 11 · Primary</p>
                <h3 className="text-sm font-semibold text-[#111111]">
                  Sustainable Cities &amp; Communities
                </h3>
                <p className="text-xs text-[#5E5E69] leading-relaxed">
                  Faster, fairer triage of hazardous potholes, open drains, dark streets, and overflowing roadside waste.
                </p>
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5">
                <p className="font-mono text-xs font-semibold text-[#111111]">SDG 9 · Supporting</p>
                <h3 className="text-sm font-semibold text-[#111111]">
                  Industry, Innovation &amp; Infrastructure
                </h3>
                <p className="text-xs text-[#5E5E69] leading-relaxed">
                  Quantitative repair budget (₹) and SLA estimation for resilient urban roads and national highways.
                </p>
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5">
                <p className="font-mono text-xs font-semibold text-[#111111]">SDG 6 · Supporting</p>
                <h3 className="text-sm font-semibold text-[#111111]">
                  Clean Water &amp; Sanitation
                </h3>
                <p className="text-xs text-[#5E5E69] leading-relaxed">
                  Early reporting of leaking drinking-water mains, monsoon waterlogging, and Swachhata sanitation issues.
                </p>
              </div>
            </div>
          </div>

          {/* "Is There a Pattern?" + 5 Predictive Questions */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#111111]">
                02. &ldquo;Is There a Pattern?&rdquo; &amp; The 5 Predictive Questions
              </h2>
              <p className="text-xs text-[#5E5E69] mt-1 max-w-3xl leading-relaxed">
                Before applying AI, the textbook asks: <strong className="text-[#111111]">Is there a pattern?</strong> Yes—larger defect area, deeper vertical damage, heavier traffic, and standing water follow a measurable upward pattern in repair cost and severity. That is why Adarsh focuses on <strong className="text-[#111111]">Regression (&ldquo;How much or how many?&rdquo;)</strong> rather than stopping at simple Classification.
              </p>
            </div>
            <div className="divide-y divide-[#F0F0F4] border-y border-[#F0F0F4]">
              {PREDICTIVE_QUESTIONS.map((item) => (
                <div
                  key={item.q}
                  className={`py-3 px-2 grid grid-cols-1 md:grid-cols-12 gap-2 text-xs items-center ${
                    item.active ? 'bg-[#F6F6F8] rounded-xl px-3 my-1' : ''
                  }`}
                >
                  <span className="md:col-span-3 font-semibold text-[#111111]">{item.q}</span>
                  <span className="md:col-span-2 font-mono text-[#111111]">{item.technique}</span>
                  <span className="md:col-span-2 text-[#686873]">{item.role}</span>
                  <span className="md:col-span-5 text-[#5E5E69]">{item.example}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 5 Stages of Design Thinking */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-5">
            <h2 className="text-base font-semibold text-[#111111]">
              03. Design Thinking Framework (5 Stages)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {[
                { step: '1. Empathize', text: 'Mapped daily commuter pain points via a 4-quadrant Empathy Map.' },
                { step: '2. Define', text: 'Framed the core problem clearly using the 5W1H canvas below.' },
                { step: '3. Ideate', text: 'Compared manual forms vs. classification vs. photo-to-regression.' },
                { step: '4. Prototype', text: 'Built this working full-stack web app with live OLS math & maps.' },
                { step: '5. Test', text: 'Evaluated on 20% unseen test data + live actual-outcome retraining.' },
              ].map((st) => (
                <div key={st.step} className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5">
                  <p className="text-xs font-semibold text-[#111111]">{st.step}</p>
                  <p className="text-xs text-[#5E5E69] leading-relaxed">{st.text}</p>
                </div>
              ))}
            </div>

            {/* 4-Quadrant Empathy Map */}
            <div className="pt-2 space-y-3">
              <h3 className="text-xs font-semibold text-[#111111]">
                Empathy Map — Daily Indian Urban Commuter
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    { title: 'Says', items: EMPATHY_MAP.says },
                    { title: 'Thinks', items: EMPATHY_MAP.thinks },
                    { title: 'Does', items: EMPATHY_MAP.does },
                    { title: 'Feels', items: EMPATHY_MAP.feels },
                  ] as const
                ).map((q) => (
                  <div key={q.title} className="bg-[#F6F6F8] rounded-2xl p-4 space-y-2">
                    <p className="text-xs font-semibold text-[#111111]">{q.title}</p>
                    <ul className="space-y-1.5 text-xs text-[#5E5E69]">
                      {q.items.map((line, i) => (
                        <li key={i} className="leading-relaxed">
                          · {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 5W1H + Problem Decomposition */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#111111]">
                04. 5W1H Problem Framing Canvas
              </h2>
              <div className="divide-y divide-[#F0F0F4]">
                {FIVE_W_ONE_H.map((row) => (
                  <div key={row.key} className="py-2.5 grid grid-cols-12 gap-3 text-xs">
                    <span className="col-span-2 font-mono font-semibold text-[#111111]">
                      {row.key}
                    </span>
                    <span className="col-span-10 text-[#5E5E69] leading-relaxed">{row.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#111111]">
                05. Problem Decomposition
              </h2>
              <p className="text-xs text-[#686873]">
                Breaking &ldquo;slow urban defect repair&rdquo; into 4 atomic, testable units:
              </p>
              <ol className="space-y-3 text-xs">
                {[
                  {
                    t: 'Unit A · Photo Capture & Preprocessing',
                    d: 'Resize smartphone photo on HTML5 canvas to ≤ 960px JPEG & encode Base64.',
                  },
                  {
                    t: 'Unit B · Visual Feature Extraction (X)',
                    d: 'Gemini Vision reads 7 numeric independent variables + bounding box.',
                  },
                  {
                    t: 'Unit C · Linear Regression Engine (Y)',
                    d: 'Fits Ordinary Least Squares equations for Severity, Cost (₹), and Repair Time.',
                  },
                  {
                    t: 'Unit D · Geo-Pinning & Helpline Routing',
                    d: 'Google Maps pin + server-side reverse geocoding + deterministic India helplines.',
                  },
                ].map((u, idx) => (
                  <li key={u.t} className="bg-[#F6F6F8] rounded-2xl p-3.5 space-y-1">
                    <p className="font-semibold text-[#111111]">
                      <span className="font-mono mr-1.5">0{idx + 1}.</span>
                      {u.t}
                    </p>
                    <p className="text-[#5E5E69] leading-relaxed">{u.d}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE LINEAR REGRESSION LAB */}
      {activeTab === 'regression' && (
        <div className="space-y-6">
          {/* Controls Strip */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* Simple vs Multiple Toggle */}
              <div className="flex items-center gap-1 p-1 bg-[#F6F6F8] rounded-xl">
                <button
                  type="button"
                  onClick={() => setRegMode('simple')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    regMode === 'simple'
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5E5E69] hover:text-[#111111]'
                  }`}
                >
                  Simple (y = mx + c)
                </button>
                <button
                  type="button"
                  onClick={() => setRegMode('multiple')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    regMode === 'multiple'
                      ? 'bg-white text-[#111111] shadow-xs'
                      : 'text-[#5E5E69] hover:text-[#111111]'
                  }`}
                >
                  Multiple (7 Features)
                </button>
              </div>

              {/* Dependent Variable (Y) Selector */}
              <div className="flex items-center gap-1 p-1 bg-[#F6F6F8] rounded-xl">
                {(['severityScore', 'repairCostInr', 'slaHours'] as TargetKey[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTarget(t)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      target === t
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#5E5E69] hover:text-[#111111]'
                    }`}
                  >
                    {TARGET_META[t].shortLabel}
                  </button>
                ))}
              </div>
              {/* Category OLS Model Selector */}
              <select
                value={regScope}
                onChange={(e) => setRegScope(e.target.value as RegressionScope)}
                aria-label="Filter regression dataset by defect category"
                className="h-9 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-xs font-medium text-[#111111] focus:bg-white focus:border-[#111111] focus:outline-none cursor-pointer"
              >
                {ACTIVE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]} (30 rows)
                  </option>
                ))}
                <option value="all">All Categories Pooled (210 rows)</option>
              </select>
            </div>

            {/* Train / Test Split Selector */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-[#686873] whitespace-nowrap">Train / Test Split:</span>
              <div className="flex items-center gap-1 p-1 bg-[#F6F6F8] rounded-xl">
                {[0.7, 0.8, 0.85].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSplitRatio(r)}
                    className={`px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      splitRatio === r
                        ? 'bg-white text-[#111111] shadow-xs'
                        : 'text-[#5E5E69] hover:text-[#111111]'
                    }`}
                  >
                    {Math.round(r * 100)}/{Math.round((1 - r) * 100)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Exact CBSE Class 11 4-Metric Row (Computed Live on Held-Out Testing Set!) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-3xl border border-[#E8E8ED] p-5 space-y-1">
              <p className="text-xs text-[#686873]">MAE · Mean Absolute Error</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#111111]">
                {formatMetric(activeMetrics.mae)}
              </p>
              <p className="text-[11px] text-[#5E5E69]">
                Average <span className="font-mono">|y − ŷ|</span> in original unit
              </p>
            </div>
            <div className="bg-white rounded-3xl border border-[#E8E8ED] p-5 space-y-1">
              <p className="text-xs text-[#686873]">MSE · Mean Squared Error</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#111111]">
                {formatMetric(activeMetrics.mse, true)}
              </p>
              <p className="text-[11px] text-[#5E5E69]">
                Penalizes big errors <span className="font-mono">(y − ŷ)²</span>
              </p>
            </div>
            <div className="bg-white rounded-3xl border border-[#E8E8ED] p-5 space-y-1">
              <p className="text-xs text-[#686873]">RMSE · Root Mean Sq. Error</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#111111]">
                {formatMetric(activeMetrics.rmse)}
              </p>
              <p className="text-[11px] text-[#5E5E69]">
                Square root of MSE (original unit)
              </p>
            </div>
            <div className="bg-white rounded-3xl border border-[#E8E8ED] p-5 space-y-1">
              <p className="text-xs text-[#686873]">R² · Goodness of Fit</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-[#16A34A]">
                {activeMetrics.r2.toFixed(3)}{' '}
                <span className="text-sm font-normal text-[#5E5E69]">
                  ({(activeMetrics.r2 * 100).toFixed(1)}%)
                </span>
              </p>
              <p className="text-[11px] text-[#5E5E69]">
                Variance explained · {activeMetrics.trainCount} train / {activeMetrics.testCount} test
              </p>
            </div>
          </div>

          {/* Main Chart + Feature/Weights Side Column */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#111111]">
                    {regMode === 'simple'
                      ? `Line of Best Fit · ${fSimpleMeta.shortLabel} → ${tMeta.shortLabel}`
                      : `Actual (y) vs. Predicted (ŷ) · ${tMeta.label}`}
                  </h2>
                  <p className="text-xs text-[#686873] font-mono tabular-nums mt-0.5">
                    {regMode === 'simple'
                      ? `ŷ = ${simpleModel.slope >= 0 ? '' : '−'}${Math.abs(simpleModel.slope).toFixed(2)}·x ${
                          simpleModel.intercept >= 0 ? '+' : '−'
                        } ${Math.abs(simpleModel.intercept).toFixed(1)}   (Pearson r = ${simpleModel.correlationR.toFixed(3)})`
                      : `Using ${multipleModel.activeFeatures.length} independent variable${
                          multipleModel.activeFeatures.length === 1 ? '' : 's'
                        } · dashed line = perfect fit (y = ŷ)`}
                  </p>
                </div>
              </div>

              {regMode === 'simple' ? (
                <BestFitScatterChart
                  points={simpleModel.points}
                  slope={simpleModel.slope}
                  intercept={simpleModel.intercept}
                  xLabel={`${fSimpleMeta.label} (${fSimpleMeta.unit})`}
                  yLabel={`${tMeta.shortLabel} (${tMeta.unit})`}
                  target={target}
                  latestScanPoint={
                    lastInference?.stage1.isCivicIssue && latestScanTargetValue !== null
                      ? {
                          x: lastInference.stage1.features[simpleFeature],
                          y:
                            simpleModel.slope * lastInference.stage1.features[simpleFeature] +
                            simpleModel.intercept,
                        }
                      : null
                  }
                />
              ) : (
                <ActualVsPredictedChart
                  points={multipleModel.points}
                  target={target}
                  label={tMeta.shortLabel}
                  latestPredicted={latestScanTargetValue}
                />
              )}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-[#686873] pt-1 border-t border-[#F0F0F4]">
                <span>Gray dots: Training set ({activeMetrics.trainCount})</span>
                <span>Black dots: Unseen test set ({activeMetrics.testCount})</span>
                {feedbackRows.length > 0 && (
                  <span className="text-[#16A34A] font-medium">
                    Green dots: Retrained user feedback ({feedbackRows.length})
                  </span>
                )}
                {latestScanTargetValue !== null && (
                  <span className="text-[#DC2626] font-medium">
                    Red diamond: Your latest scanned photo
                  </span>
                )}
              </div>

              {/* Residual Error Chart */}
              <div className="pt-4 border-t border-[#EAEAEF] space-y-2">
                <h3 className="text-xs font-semibold text-[#111111]">
                  Prediction Error Check (Residual = Actual y − Predicted ŷ)
                </h3>
                <p className="text-[11px] text-[#686873]">
                  When points scatter randomly above and below zero without a curve, a linear model fits the pattern well.
                </p>
                <ErrorResidualChart
                  points={regMode === 'simple' ? simpleModel.points : multipleModel.points}
                  target={target}
                />
              </div>
            </div>

            {/* Right: Feature Selector & Learned Slopes Table */}
            <div className="lg:col-span-5 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-5">
              {regMode === 'simple' ? (
                <>
                  <div>
                    <h3 className="text-sm font-semibold text-[#111111]">
                      Choose 1 Independent Variable (x)
                    </h3>
                    <p className="text-xs text-[#686873] mt-0.5">
                      Compare how strongly each single variable correlates with {tMeta.shortLabel}.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    {FEATURE_META.map((f) => {
                      const active = simpleFeature === f.key;
                      return (
                        <button
                          key={f.key}
                          type="button"
                          onClick={() => setSimpleFeature(f.key)}
                          className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs transition-colors flex items-center justify-between cursor-pointer ${
                            active
                              ? 'bg-[#111111] text-white'
                              : 'bg-[#F6F6F8] text-[#111111] hover:bg-[#EFEFF2]'
                          }`}
                        >
                          <span>
                            <span className="font-mono mr-1.5 opacity-80">{f.symbol}</span>
                            {f.label}
                          </span>
                          <span className="font-mono text-[11px] opacity-75">{f.unit}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5 text-xs">
                    <p className="font-semibold text-[#111111]">Plain-English Slope Meaning</p>
                    <p className="text-[#5E5E69] leading-relaxed">
                      Every <span className="font-mono text-[#111111]">+1 {fSimpleMeta.unit}</span> increase in{' '}
                      <strong className="text-[#111111]">{fSimpleMeta.label}</strong> changes predicted{' '}
                      <strong className="text-[#111111]">{tMeta.shortLabel}</strong> by{' '}
                      <span className="font-mono font-semibold text-[#111111]">
                        {target === 'repairCostInr'
                          ? `${simpleModel.slope >= 0 ? '+' : '−'}${formatInr(Math.abs(simpleModel.slope))}`
                          : `${simpleModel.slope >= 0 ? '+' : '−'}${Math.abs(simpleModel.slope).toFixed(2)} ${
                              target === 'slaHours' ? 'hrs' : 'pts'
                            }`}
                      </span>
                      . Notice how switching to <strong className="text-[#111111]">Multiple Linear Regression</strong> raises R² dramatically!
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#111111]">
                        Learned Weights (Slopes bᵢ)
                      </h3>
                      <p className="text-xs text-[#686873] mt-0.5">
                        Toggle features on/off to see R² and RMSE change live.
                      </p>
                    </div>
                    {selectedFeatures.length < ALL_FEATURE_KEYS.length && (
                      <button
                        type="button"
                        onClick={() => setSelectedFeatures(ALL_FEATURE_KEYS)}
                        className="text-xs font-medium text-[#111111] underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Select all
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-[#F0F0F4] border-y border-[#F0F0F4]">
                    <div className="py-2 flex items-center justify-between text-xs">
                      <span className="text-[#686873]">
                        <span className="font-mono text-[#111111] mr-1.5">b₀</span>Intercept (baseline)
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#111111]">
                        {target === 'repairCostInr'
                          ? formatInr(multipleModel.intercept)
                          : multipleModel.intercept.toFixed(2)}
                      </span>
                    </div>
                    {FEATURE_META.map((f) => {
                      const enabled = selectedFeatures.includes(f.key);
                      const coef = multipleModel.coefficients[f.key];
                      const formattedCoef = !enabled
                        ? 'off'
                        : target === 'repairCostInr'
                          ? `${coef >= 0 ? '+' : '−'}${formatInr(Math.abs(coef))}`
                          : `${coef >= 0 ? '+' : '−'}${Math.abs(coef).toFixed(3)}`;
                      return (
                        <label
                          key={f.key}
                          className="py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer hover:bg-[#FAFAFC]"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() => toggleFeature(f.key)}
                              className="w-4 h-4 accent-[#111111] rounded cursor-pointer"
                            />
                            <span className={`truncate ${enabled ? 'text-[#111111]' : 'text-[#9A9AA6]'}`}>
                              <span className="font-mono mr-1">{f.symbol}</span>
                              {f.shortLabel}{' '}
                              <span className="text-[#888894]">({f.unit})</span>
                            </span>
                          </span>
                          <span
                            className={`font-mono tabular-nums font-semibold whitespace-nowrap shrink-0 ${
                              !enabled
                                ? 'text-[#9A9AA6]'
                                : coef < 0
                                  ? 'text-[#16A34A]'
                                  : 'text-[#111111]'
                            }`}
                          >
                            {formattedCoef}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-[#686873] leading-relaxed">
                    Solved via Ordinary Least Squares (minimizing sum of squared errors <span className="font-mono">Σ(yᵢ − ŷᵢ)²</span>). Negative slopes in Repair Time (SLA) show that higher safety risk triggers <strong className="text-[#111111]">faster</strong> dispatch deadlines.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: WHAT-IF INTERACTIVE EQUATION CALCULATOR */}
      {activeTab === 'calculator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Interactive Independent Variable Sliders (X)
                </h2>
                <p className="text-xs text-[#686873] mt-0.5">
                  Drag any feature below to prove live how linear regression updates all 3 outputs.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={calcScope}
                  onChange={(e) => setCalcScope(e.target.value as RegressionScope)}
                  aria-label="Choose defect category model"
                  className="h-9 px-3 rounded-xl bg-[#F6F6F8] border border-[#E8E8ED] text-xs font-medium text-[#111111] focus:bg-white focus:border-[#111111] focus:outline-none cursor-pointer"
                >
                  {ACTIVE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                  <option value="all">All Pooled</option>
                </select>
                {lastInference?.stage1.isCivicIssue && (
                  <button
                    type="button"
                    onClick={() => {
                      setCalcInput(lastInference.stage1.features);
                      if (lastInference.stage1.defectCategory !== 'no_defect') {
                        setCalcScope(lastInference.stage1.defectCategory);
                      }
                    }}
                    className="h-9 px-3 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] whitespace-nowrap cursor-pointer"
                  >
                    Load Last Scan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCalcInput(DEFAULT_CALC_FEATURES)}
                  className="h-9 px-2.5 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-[#111111] cursor-pointer"
                  aria-label="Reset sliders"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-4">
              {FEATURE_META.map((f) => {
                const val = calcInput[f.key];
                return (
                  <div key={f.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor={`slider-${f.key}`} className="font-medium text-[#111111]">
                        <span className="font-mono text-[#686873] mr-1.5">{f.symbol}</span>
                        {f.label}
                      </label>
                      <span className="font-mono font-semibold tabular-nums text-[#111111]">
                        {f.key === 'isHighway'
                          ? val === 1
                            ? '1 · National Highway'
                            : '0 · Municipal Road'
                          : `${val} ${f.unit}`}
                      </span>
                    </div>
                    {f.key === 'isHighway' ? (
                      <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFEFF2] rounded-xl max-w-xs">
                        {[
                          { v: 0, l: '0 · Municipal' },
                          { v: 1, l: '1 · Highway' },
                        ].map((opt) => (
                          <button
                            key={opt.v}
                            type="button"
                            onClick={() => setCalcInput((p) => ({ ...p, isHighway: opt.v }))}
                            className={`py-1.5 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                              val === opt.v
                                ? 'bg-white text-[#111111] shadow-xs'
                                : 'text-[#5E5E69]'
                            }`}
                          >
                            {opt.l}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <input
                        id={`slider-${f.key}`}
                        type="range"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        value={val}
                        onChange={(e) =>
                          setCalcInput((p) => ({ ...p, [f.key]: Number(e.target.value) }))
                        }
                        className="cal-slider"
                      />
                    )}
                    <p className="text-[11px] text-[#888894]">{f.description}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-5">
            <h2 className="text-base font-semibold text-[#111111]">
              Live Predicted Dependent Outputs (Ŷ)
            </h2>

            <div className="bg-[#F6F6F8] rounded-2xl p-5 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-[#686873]">Severity Score (ŷ₁)</p>
                <p className="font-display text-4xl font-bold tabular-nums text-[#111111] mt-1">
                  {calcPredictions.severity.predicted.toFixed(1)}
                </p>
                <p
                  className="text-xs font-semibold mt-1"
                  style={{
                    color: getSeverityColor(
                      mapScoreToSeverityTier(calcPredictions.severity.predicted),
                    ),
                  }}
                >
                  {mapScoreToSeverityTier(calcPredictions.severity.predicted)} Priority
                </p>
              </div>
              <ProgressRing
                percent={calcPredictions.severity.predicted}
                size={96}
                strokeWidth={9}
                color={getSeverityColor(
                  mapScoreToSeverityTier(calcPredictions.severity.predicted),
                )}
                trackColor="#E2E2E9"
              >
                <span className="font-mono text-base font-semibold tabular-nums">
                  {Math.round(calcPredictions.severity.predicted)}
                </span>
              </ProgressRing>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#F6F6F8] rounded-2xl p-4">
                <p className="text-xs text-[#686873]">Repair Cost (ŷ₂)</p>
                <p className="font-mono text-xl font-bold tabular-nums text-[#111111] mt-1">
                  {formatInr(calcPredictions.repairCostInr.predicted)}
                </p>
                <p className="font-mono text-[10px] text-[#888894] tabular-nums mt-1">
                  {formatInrCompact(calcPredictions.repairCostInr.rangeLow)} –{' '}
                  {formatInrCompact(calcPredictions.repairCostInr.rangeHigh)}
                </p>
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-4">
                <p className="text-xs text-[#686873]">Repair Time (ŷ₃)</p>
                <p className="font-mono text-xl font-bold tabular-nums text-[#111111] mt-1">
                  {calcPredictions.slaHours.predicted} hrs
                </p>
                <p className="font-mono text-[10px] text-[#888894] tabular-nums mt-1">
                  {calcPredictions.slaHours.rangeLow} – {calcPredictions.slaHours.rangeHigh} hrs
                </p>
              </div>
            </div>

            <div className="border-t border-[#EAEAEF] pt-4 space-y-2">
              <p className="text-xs font-semibold text-[#111111]">
                Live Substituted Severity Equation
              </p>
              <div className="bg-[#F6F6F8] rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-[#111111] tabular-nums break-words">
                ŷ₁ = {calcPredictions.severity.intercept.toFixed(2)}
                {calcPredictions.severity.contributions.map((c) => (
                  <span key={c.key}>
                    {' '}
                    {c.coefficient >= 0 ? '+' : '−'} ({Math.abs(c.coefficient).toFixed(2)} ×{' '}
                    {c.value})
                  </span>
                ))}{' '}
                = <strong>{calcPredictions.severity.predicted.toFixed(1)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: DATASET, APIs & PYTHON CODE */}
      {activeTab === 'dataset' && (
        <div className="space-y-6">
          {/* Honest Data & API Provenance */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#111111]">
                Exact Data Sources &amp; APIs Used
              </h2>
              <p className="text-xs text-[#686873] mt-0.5">
                Transparent breakdown of every live API, static dataset, and future-scope benchmark
              </p>
            </div>
            <div className="divide-y divide-[#F0F0F4] border-y border-[#F0F0F4] text-xs">
              {[
                {
                  name: 'Gemini API (gemini-4-hydrogen)',
                  type: 'Live Runtime API (Server-side)',
                  source: 'Google @google/genai SDK via Express proxy',
                  role: 'Stage 1 visual feature extractor converting uploaded photos into 7 numeric inputs (X) + bounding box + helper routing tag.',
                },
                {
                  name: 'Calibrated Civic Repair CSV (210 rows)',
                  type: 'Simulated / Calibrated Sample Dataset',
                  source: '30 rows × 7 civic categories modeled on Indian municipal PWD / Jal Board / Swachhata / DISCOM rates',
                  role: 'Trains & tests category-specific Ordinary Least Squares Linear Regression models (y = mx + c). Contains ZERO Google Maps data.',
                },
                {
                  name: 'User Feedback Outcomes',
                  type: 'Local Browser Storage (localStorage)',
                  source: 'Resolved reports logged by user/officer',
                  role: 'Appended live into the training split when you click "Save Outcome & Retrain OLS".',
                },
                {
                  name: 'Google Maps Platform',
                  type: 'Live Runtime APIs',
                  source: 'Maps JavaScript API, Places API (New), Geocoding REST API (server proxy)',
                  role: 'Interactive map pins (AdvancedMarker), Indian address autocomplete, and reverse geocoding.',
                },
                {
                  name: 'Indian National Helpline Directory',
                  type: 'Curated Verified Static Lookup',
                  source: 'india.gov.in · NHAI (1033) · MoHUA Swachhata (1969) · DISCOM (1912) · ERSS (112)',
                  role: 'Deterministic mapping so the AI model can never hallucinate an emergency phone number.',
                },
                {
                  name: 'RDD2022 (India) · Pothole-600 · TACO',
                  type: 'Future Scope Reference Datasets',
                  source: 'Open academic benchmarks (not trained inside this browser app)',
                  role: 'Recommended labelled image datasets if extending Stage 1 to an offline custom YOLOv8 / ResNet model.',
                },
              ].map((row) => (
                <div key={row.name} className="py-3 grid grid-cols-1 md:grid-cols-12 gap-2">
                  <span className="md:col-span-3 font-semibold text-[#111111]">{row.name}</span>
                  <span className="md:col-span-2 text-[#5E5E69]">{row.type}</span>
                  <span className="md:col-span-3 text-[#686873]">{row.source}</span>
                  <span className="md:col-span-4 text-[#3F3F46] leading-relaxed">{row.role}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 120-Row Dataset Viewer + Download CSV */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Training &amp; Testing Dataset ({combinedDataset.length} rows)
                </h2>
                <p className="text-xs text-[#686873] mt-0.5">
                  120 reproducible calibrated rows
                  {feedbackRows.length > 0 ? ` + ${feedbackRows.length} user-logged feedback rows` : ''} · Open in Excel or Google Colab
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadDataset}
                className="h-10 px-4 rounded-xl bg-[#111111] text-white text-xs font-medium hover:bg-[#262626] inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-[#EFEFF2] rounded-2xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F6F6F8] text-[#5E5E69] border-b border-[#EAEAEF]">
                    <th className="py-2.5 px-3 font-medium">ID</th>
                    <th className="py-2.5 px-3 font-medium">Category</th>
                    <th className="py-2.5 px-3 font-medium text-right">Area (m²)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Depth (cm)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Struct.</th>
                    <th className="py-2.5 px-3 font-medium text-right">Safety</th>
                    <th className="py-2.5 px-3 font-medium text-right">Traffic</th>
                    <th className="py-2.5 px-3 font-medium text-right">Hwy</th>
                    <th className="py-2.5 px-3 font-medium text-right">Water %</th>
                    <th className="py-2.5 px-3 font-semibold text-[#111111] text-right">Severity</th>
                    <th className="py-2.5 px-3 font-semibold text-[#111111] text-right">Cost (₹)</th>
                    <th className="py-2.5 px-3 font-semibold text-[#111111] text-right">SLA (h)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F2F5] font-mono tabular-nums">
                  {pagedRows.map((r) => (
                    <tr
                      key={r.id}
                      className={r.source === 'user_feedback' ? 'bg-[#F0FDF4]' : 'hover:bg-[#FAFAFC]'}
                    >
                      <td className="py-2 px-3 text-[#111111]">{r.id}</td>
                      <td className="py-2 px-3 font-sans text-[#5E5E69] whitespace-nowrap">
                        {CATEGORY_LABELS[r.category]}
                      </td>
                      <td className="py-2 px-3 text-right">{r.areaSqm.toFixed(1)}</td>
                      <td className="py-2 px-3 text-right">{r.depthCm.toFixed(1)}</td>
                      <td className="py-2 px-3 text-right">{r.structuralDamage}</td>
                      <td className="py-2 px-3 text-right">{r.publicSafetyRisk}</td>
                      <td className="py-2 px-3 text-right">{r.trafficExposure}</td>
                      <td className="py-2 px-3 text-right">{r.isHighway}</td>
                      <td className="py-2 px-3 text-right">{r.waterPresence}</td>
                      <td className="py-2 px-3 text-right font-semibold text-[#111111]">
                        {r.severityScore.toFixed(1)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-[#111111]">
                        {formatInr(r.repairCostInr)}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold text-[#111111]">
                        {r.slaHours.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between text-xs text-[#686873]">
              <span>
                Showing {page * pageSize + 1}–
                {Math.min((page + 1) * pageSize, combinedDataset.length)} of {combinedDataset.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="h-8 px-3 rounded-lg bg-[#F6F6F8] text-[#111111] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums">
                  {page + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={page >= pageCount - 1}
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  className="h-8 px-3 rounded-lg bg-[#F6F6F8] text-[#111111] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </div>

          {/* Equivalent Python scikit-learn Script */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#111111]">
                  Matching Python (scikit-learn) Script
                </h2>
                <p className="text-xs text-[#686873] mt-0.5">
                  Run the exact downloaded CSV in Python / Jupyter / Colab for your Class 11 practical file
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyPython()}
                className="h-9 px-3.5 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
            <pre className="bg-[#111111] text-[#F4F4F6] rounded-2xl p-4 overflow-x-auto font-mono text-xs leading-relaxed">
              <code>{PYTHON_SKLEARN_SNIPPET}</code>
            </pre>
          </div>

          {/* Ethics & Limitations */}
          <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-3">
            <h2 className="text-base font-semibold text-[#111111]">
              AI Ethics, Bias &amp; Limitations
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-[#5E5E69] leading-relaxed">
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1">
                <p className="font-semibold text-[#111111]">Camera &amp; Lighting Bias</p>
                <p>
                  Night glare, shadows, muddy water hiding pothole depth, or extreme camera zoom can skew estimated area (<span className="font-mono">x₁</span>) and depth (<span className="font-mono">x₂</span>).
                </p>
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1">
                <p className="font-semibold text-[#111111]">Human-in-the-Loop</p>
                <p>
                  Predicted ₹ cost and SLA hours are decision-support estimates only. A municipal engineer must verify the site before approving public expenditure.
                </p>
              </div>
              <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1">
                <p className="font-semibold text-[#111111]">Privacy &amp; Safety</p>
                <p>
                  Citizens should avoid capturing faces or vehicle number plates. API keys remain server-side, and emergency numbers are never generated by the LLM.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: LIVE SCAN JSON INSPECTOR */}
      {activeTab === 'json' && (
        <div className="bg-white rounded-3xl border border-[#E8E8ED] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#111111]">
                Live Scan Pipeline &amp; JSON Schema Inspector
              </h2>
              <p className="text-xs text-[#686873] mt-0.5">
                {lastInference
                  ? `Model: ${lastInference.audit.modelName} · Round-trip: ${lastInference.audit.latencyMs} ms · Split: ${lastInference.audit.trainingRows} train / ${lastInference.audit.testRows} test`
                  : 'Run any photo scan on the Overview tab to inspect its exact real JSON response here.'}
              </p>
            </div>
            {lastInference && (
              <button
                type="button"
                onClick={() => void handleCopyJson()}
                className="h-9 px-3.5 rounded-xl bg-[#F6F6F8] hover:bg-[#EFEFF2] text-xs font-medium text-[#111111] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedJson ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedJson ? 'Copied JSON' : 'Copy Full JSON'}</span>
              </button>
            )}
          </div>

          {!lastInference ? (
            <div className="bg-[#F6F6F8] rounded-2xl p-10 text-center text-sm text-[#5E5E69]">
              No live scan recorded in this session yet. Open <strong>Overview</strong> and click a quick demo photo or upload your own to inspect the constrained JSON schema output.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-2.5">
                <h3 className="text-xs font-semibold text-[#111111]">
                  Constrained Response Schema Fields
                </h3>
                <div className="divide-y divide-[#F0F0F4] border border-[#EFEFF2] rounded-2xl px-4 text-xs">
                  {Object.entries(lastInference.audit.responseSchemaSummary).map(([k, desc]) => (
                    <div key={k} className="py-2.5 space-y-0.5">
                      <p className="font-mono font-semibold text-[#111111]">{k}</p>
                      <p className="text-[#686873]">{desc}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div className="lg:col-span-7 space-y-2.5">
                <h3 className="text-xs font-semibold text-[#111111]">
                  Raw Two-Stage Response Payload
                </h3>
                <pre className="bg-[#111111] text-[#F4F4F6] rounded-2xl p-4 overflow-x-auto max-h-[520px] font-mono text-[11px] leading-relaxed">
                  <code>
                    {JSON.stringify(
                      {
                        stage1_vision_features: lastInference.stage1,
                        stage2_ols_predictions: {
                          severity: lastInference.predictions.severity.predicted,
                          repairCostInr: lastInference.predictions.repairCostInr.predicted,
                          slaHours: lastInference.predictions.slaHours.predicted,
                          severityTier: lastInference.severityTier,
                        },
                        deterministic_routing: lastInference.routing,
                      },
                      null,
                      2,
                    )}
                  </code>
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: 18 VIVA Q&A FLASHCARDS */}
      {activeTab === 'viva' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-white border border-[#E8E8ED] rounded-xl overflow-x-auto">
              {(
                [
                  'All',
                  'Capstone & DT',
                  'Linear Regression',
                  'Evaluation Metrics',
                  'Data & APIs',
                  'Ethics & Limits',
                ] as const
              ).map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() => setVivaTopic(topic)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    vivaTopic === topic
                      ? 'bg-[#111111] text-white'
                      : 'text-[#5E5E69] hover:text-[#111111]'
                  }`}
                >
                  {topic}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                const allOpen = filteredViva.every((c) => openCardIds[c.id]);
                const next: Record<number, boolean> = {};
                if (!allOpen) {
                  for (const c of filteredViva) next[c.id] = true;
                }
                setOpenCardIds(next);
              }}
              className="text-xs font-medium text-[#111111] underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {filteredViva.every((c) => openCardIds[c.id]) ? 'Collapse all' : 'Expand all'}
            </button>
          </div>

          <div className="bg-white rounded-3xl border border-[#E8E8ED] divide-y divide-[#F0F0F4] overflow-hidden">
            {filteredViva.map((card) => {
              const isOpen = Boolean(openCardIds[card.id]);
              return (
                <div key={card.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                    }
                    className="w-full text-left px-6 py-4 hover:bg-[#FAFAFC] transition-colors flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#686873]">
                        <span className="font-mono tabular-nums">Q{String(card.id).padStart(2, '0')}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{card.topic}</span>
                      </p>
                      <p className="text-sm font-semibold text-[#111111] mt-0.5">{card.question}</p>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#686873] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#686873] shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 pt-1 text-sm text-[#3F3F46] leading-relaxed max-w-3xl">
                      {card.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
