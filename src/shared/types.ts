export type DefectCategory =
  | 'pothole'
  | 'water_leak'
  | 'garbage_dump'
  | 'streetlight'
  | 'waterlogging'
  | 'electrical_hazard'
  | 'footpath_sign'
  | 'no_defect';

export type DefectCategoryActive = Exclude<DefectCategory, 'no_defect'>;

export type RoadContext = 'municipal' | 'highway';

export type SeverityTier = 'Low' | 'Moderate' | 'High' | 'Critical';

export type TicketStatus = 'Reported' | 'Acknowledged' | 'Dispatched' | 'Resolved';

export type FeatureKey =
  | 'areaSqm'
  | 'depthCm'
  | 'structuralDamage'
  | 'publicSafetyRisk'
  | 'trafficExposure'
  | 'isHighway'
  | 'waterPresence';

export type TargetKey = 'severityScore' | 'repairCostInr' | 'slaHours';

export interface DefectFeatures {
  areaSqm: number;          // x1: Estimated surface area in m² (0.1 - 25)
  depthCm: number;          // x2: Estimated depth / displacement height in cm (0.5 - 45)
  structuralDamage: number; // x3: Structural damage rating (0 - 100)
  publicSafetyRisk: number; // x4: Public hazard / injury risk rating (0 - 100)
  trafficExposure: number;  // x5: Road / pedestrian traffic exposure (0 - 100)
  isHighway: number;        // x6: 0 = Municipal Road, 1 = National Highway
  waterPresence: number;    // x7: Moisture / standing water percentage (0 - 100)
}

export interface DatasetRow extends DefectFeatures {
  id: string;
  category: Exclude<DefectCategory, 'no_defect'>;
  severityScore: number;   // y1: 0 - 100
  repairCostInr: number;   // y2: ₹ INR
  slaHours: number;        // y3: hours to resolve
  source: 'calibrated' | 'user_feedback';
}

export interface BoundingBox {
  ymin: number; // normalized 0..1000
  xmin: number; // normalized 0..1000
  ymax: number; // normalized 0..1000
  xmax: number; // normalized 0..1000
}

export interface FeatureContribution {
  key: FeatureKey;
  label: string;
  unit: string;
  value: number;
  coefficient: number;
  contribution: number; // b_i * x_i
}

export interface TargetPrediction {
  target: TargetKey;
  predicted: number;
  rangeLow: number;
  rangeHigh: number;
  intercept: number;
  contributions: FeatureContribution[];
  modelR2: number;
  modelRmse: number;
}

export interface RegressionMetrics {
  mae: number;
  mse: number;
  rmse: number;
  r2: number;
  trainCount: number;
  testCount: number;
}

export interface PredictionPoint {
  id: string;
  xValue?: number;
  actual: number;
  predicted: number;
  error: number; // actual - predicted
  split: 'train' | 'test';
  source: 'calibrated' | 'user_feedback';
}

export interface SimpleRegressionResult {
  feature: FeatureKey;
  target: TargetKey;
  slope: number;      // m
  intercept: number;  // c
  correlationR: number; // Pearson r
  metrics: RegressionMetrics;
  points: PredictionPoint[];
  xMin: number;
  xMax: number;
}

export interface MultipleRegressionResult {
  target: TargetKey;
  activeFeatures: FeatureKey[];
  intercept: number; // b0
  coefficients: Record<FeatureKey, number>; // raw-unit slopes b_i
  standardizedWeights: Record<FeatureKey, number>; // unit-free importance
  metrics: RegressionMetrics;
  points: PredictionPoint[];
  stabilizer: number;
}

export interface HelplineEntry {
  number: string;
  label: string;
  scope: string;
  urgent: boolean;
}

export interface DepartmentRouting {
  name: string;
  shortName: string;
  jurisdiction: string;
  portalName: string;
  portalUrl: string;
  helplines: HelplineEntry[];
}

export interface ReportLocation {
  lat: number;
  lng: number;
  formattedAddress: string;
  city: string;
  state: string;
  postalCode: string;
  landmarkNote: string;
  source: 'gps' | 'map_click' | 'places_search' | 'manual';
}

export interface Stage1VisionResult {
  isCivicIssue: boolean;
  defectCategory: DefectCategory;
  defectLabel: string;
  title: string;
  summary: string;
  visualNotes: string;
  extractionConfidence: number; // 0..100
  features: DefectFeatures;
  boundingBox: BoundingBox | null;
  immediateSteps: string[];
  repairMethod: string;
}

export interface AnalyzeDefectResponse {
  stage1: Stage1VisionResult;
  predictions: {
    severity: TargetPrediction;
    repairCostInr: TargetPrediction;
    slaHours: TargetPrediction;
  };
  severityTier: SeverityTier;
  routing: DepartmentRouting;
  audit: {
    modelName: string;
    latencyMs: number;
    trainingRows: number;
    testRows: number;
    trainSplitRatio: number;
    regressionScope?: string;
    modelVersion?: string;
    rawStage1Json: string;
    responseSchemaSummary: Record<string, string>;
  };
}

export interface ActualOutcomeFeedback {
  actualSeverity: number;
  actualCostInr: number;
  actualSlaHours: number;
  loggedAt: string;
  notes: string;
}

export interface CivicReport {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: TicketStatus;
  imageDataUrl: string;
  isDemoSample: boolean;
  demoSampleName?: string;
  roadContext: RoadContext;
  location: ReportLocation | null;
  stage1: Stage1VisionResult;
  predictions: {
    severity: TargetPrediction;
    repairCostInr: TargetPrediction;
    slaHours: TargetPrediction;
  };
  severityTier: SeverityTier;
  routing: DepartmentRouting;
  audit: AnalyzeDefectResponse['audit'];
  actualOutcome?: ActualOutcomeFeedback;
}

export interface FeatureMeta {
  key: FeatureKey;
  symbol: string;
  label: string;
  shortLabel: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  description: string;
}

export const FEATURE_META: FeatureMeta[] = [
  {
    key: 'areaSqm',
    symbol: 'x₁',
    label: 'Defect Surface Area',
    shortLabel: 'Area',
    unit: 'm²',
    min: 0.1,
    max: 25,
    step: 0.1,
    description: 'Estimated area covered by the pothole, leak spread, waste pile, or damaged zone.',
  },
  {
    key: 'depthCm',
    symbol: 'x₂',
    label: 'Depth / Vertical Damage',
    shortLabel: 'Depth',
    unit: 'cm',
    min: 0.5,
    max: 45,
    step: 0.5,
    description: 'Estimated vertical drop, crack depth, pile height, or pole displacement.',
  },
  {
    key: 'structuralDamage',
    symbol: 'x₃',
    label: 'Structural Damage',
    shortLabel: 'Structural',
    unit: '/100',
    min: 0,
    max: 100,
    step: 1,
    description: 'How severely the asphalt, pipe, pole, or pavement base is broken.',
  },
  {
    key: 'publicSafetyRisk',
    symbol: 'x₄',
    label: 'Public Safety Risk',
    shortLabel: 'Safety Risk',
    unit: '/100',
    min: 0,
    max: 100,
    step: 1,
    description: 'Risk of accidents, skidding, electrical shock, or public health hazard.',
  },
  {
    key: 'trafficExposure',
    symbol: 'x₅',
    label: 'Traffic & Footfall Level',
    shortLabel: 'Traffic',
    unit: '/100',
    min: 0,
    max: 100,
    step: 1,
    description: 'Estimated vehicle or pedestrian movement passing through the damaged spot.',
  },
  {
    key: 'isHighway',
    symbol: 'x₆',
    label: 'National Highway Road',
    shortLabel: 'Highway',
    unit: '0/1',
    min: 0,
    max: 1,
    step: 1,
    description: 'Indicator variable: 0 for Municipal/Local Road, 1 for National Highway (NHAI).',
  },
  {
    key: 'waterPresence',
    symbol: 'x₇',
    label: 'Water / Moisture Level',
    shortLabel: 'Moisture',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    description: 'Percentage of standing water, active pipe flow, or monsoon saturation.',
  },
];

export const TARGET_META: Record<
  TargetKey,
  {
    label: string;
    shortLabel: string;
    unit: string;
    prefix: string;
    suffix: string;
    description: string;
    min: number;
    max: number;
  }
> = {
  severityScore: {
    label: 'Severity Score',
    shortLabel: 'Severity',
    unit: 'pts (0–100)',
    prefix: '',
    suffix: ' / 100',
    description: 'Continuous priority score answering "How severe is this defect?"',
    min: 0,
    max: 100,
  },
  repairCostInr: {
    label: 'Estimated Repair Cost',
    shortLabel: 'Repair Cost',
    unit: '₹ INR',
    prefix: '₹',
    suffix: '',
    description: 'Estimated Indian municipal maintenance cost answering "How much budget is needed?"',
    min: 400,
    max: 35000,
  },
  slaHours: {
    label: 'Target Fix Deadline (SLA)',
    shortLabel: 'Fix Within',
    unit: 'hours',
    prefix: '',
    suffix: ' hrs',
    description: 'Recommended resolution deadline (higher risk → shorter hours to fix).',
    min: 2,
    max: 72,
  },
};

export const CATEGORY_LABELS: Record<DefectCategory, string> = {
  pothole: 'Pothole / Road Damage',
  water_leak: 'Water Pipe Leakage',
  garbage_dump: 'Garbage / Waste Pileup',
  streetlight: 'Broken Streetlight',
  waterlogging: 'Drainage / Waterlogging',
  electrical_hazard: 'Electrical Wire Hazard',
  footpath_sign: 'Footpath / Sign Damage',
  no_defect: 'No Civic Defect Detected',
};
