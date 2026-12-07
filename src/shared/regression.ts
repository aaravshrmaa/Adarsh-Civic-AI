import { CALIBRATED_DATASET, CATEGORY_TARGET_BOUNDS } from './dataset.ts';
import {
  FEATURE_META,
  TARGET_META,
  type DatasetRow,
  type DefectCategory,
  type DefectCategoryActive,
  type DefectFeatures,
  type FeatureContribution,
  type FeatureKey,
  type MultipleRegressionResult,
  type PredictionPoint,
  type RegressionMetrics,
  type SimpleRegressionResult,
  type TargetKey,
  type TargetPrediction,
} from './types.ts';

export type RegressionScope = DefectCategoryActive | 'all';

export const ALL_FEATURE_KEYS: FeatureKey[] = FEATURE_META.map((f) => f.key);

export const REGRESSION_MODEL_VERSION = 'v2-category-ols-210';

function resolveScope(category?: DefectCategory | 'all'): RegressionScope {
  if (!category || category === 'all' || category === 'no_defect') {
    return 'all';
  }
  return category;
}

function filterRowsByScope(
  baseRows: DatasetRow[],
  extraFeedbackRows: DatasetRow[],
  scope: RegressionScope,
): { base: DatasetRow[]; extra: DatasetRow[] } {
  if (scope === 'all') {
    return { base: baseRows, extra: extraFeedbackRows };
  }
  const base = baseRows.filter((r) => r.category === scope);
  const extra = extraFeedbackRows.filter((r) => r.category === scope);
  return {
    base: base.length >= 12 ? base : baseRows,
    extra,
  };
}

/**
 * Deterministic shuffle using seeded generator so Train/Test splits
 * are reproducible across browser and server.
 */
function seededIndices(length: number, seed = 42): number[] {
  const indices = Array.from({ length }, (_, i) => i);
  let s = seed >>> 0;
  for (let i = length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return indices;
}

export function splitTrainTest(
  baseRows: DatasetRow[],
  extraFeedbackRows: DatasetRow[] = [],
  trainRatio = 0.8,
): { train: DatasetRow[]; test: DatasetRow[] } {
  const order = seededIndices(baseRows.length, 42);
  const minTest = Math.max(4, Math.min(6, Math.floor(baseRows.length * 0.15)));
  const trainSize = Math.max(
    10,
    Math.min(baseRows.length - minTest, Math.round(baseRows.length * trainRatio)),
  );
  const train: DatasetRow[] = [];
  const test: DatasetRow[] = [];

  order.forEach((idx, pos) => {
    if (pos < trainSize) {
      train.push(baseRows[idx]);
    } else {
      test.push(baseRows[idx]);
    }
  });

  // User-logged actual repair outcomes feed directly into the training set (retraining loop)
  for (const row of extraFeedbackRows) {
    train.push(row);
  }

  return { train, test };
}

/**
 * Computes exact CBSE Class 11 Regression Evaluation Metrics:
 * MAE, MSE, RMSE, and R² (Coefficient of Determination).
 */
export function computeRegressionMetrics(
  actuals: number[],
  predicteds: number[],
  trainCount: number,
): RegressionMetrics {
  const n = actuals.length;
  if (n === 0) {
    return { mae: 0, mse: 0, rmse: 0, r2: 0, trainCount, testCount: 0 };
  }

  let absSum = 0;
  let sqSum = 0;
  let ySum = 0;
  for (let i = 0; i < n; i++) {
    const err = actuals[i] - predicteds[i];
    absSum += Math.abs(err);
    sqSum += err * err;
    ySum += actuals[i];
  }

  const yMean = ySum / n;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const diff = actuals[i] - yMean;
    ssTot += diff * diff;
  }

  const mae = absSum / n;
  const mse = sqSum / n;
  const rmse = Math.sqrt(mse);
  const r2 = ssTot > 1e-12 ? 1 - sqSum / ssTot : 0;

  return {
    mae,
    mse,
    rmse,
    r2,
    trainCount,
    testCount: n,
  };
}

/**
 * Simple Linear Regression: y = m*x + c
 * Calculates exact least-squares slope (m), intercept (c),
 * Pearson correlation coefficient (r), and held-out test metrics.
 */
export function fitSimpleLinearRegression(
  feature: FeatureKey,
  target: TargetKey,
  extraFeedbackRows: DatasetRow[] = [],
  trainRatio = 0.8,
  category: DefectCategory | 'all' = 'all',
): SimpleRegressionResult {
  const scope = resolveScope(category);
  const { base, extra } = filterRowsByScope(CALIBRATED_DATASET, extraFeedbackRows, scope);
  const { train, test } = splitTrainTest(base, extra, trainRatio);
  const n = train.length;

  let sumX = 0;
  let sumY = 0;
  for (const row of train) {
    sumX += row[feature];
    sumY += row[target];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const row of train) {
    const dx = row[feature] - meanX;
    const dy = row[target] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const slope = sxx > 1e-12 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;
  const correlationR = sxx > 1e-12 && syy > 1e-12 ? sxy / Math.sqrt(sxx * syy) : 0;

  const testActuals: number[] = [];
  const testPredicteds: number[] = [];
  const points: PredictionPoint[] = [];

  let xMin = Infinity;
  let xMax = -Infinity;

  for (const row of train) {
    const x = row[feature];
    const pred = slope * x + intercept;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    points.push({
      id: row.id,
      xValue: x,
      actual: row[target],
      predicted: pred,
      error: row[target] - pred,
      split: 'train',
      source: row.source,
    });
  }

  for (const row of test) {
    const x = row[feature];
    const pred = slope * x + intercept;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    testActuals.push(row[target]);
    testPredicteds.push(pred);
    points.push({
      id: row.id,
      xValue: x,
      actual: row[target],
      predicted: pred,
      error: row[target] - pred,
      split: 'test',
      source: row.source,
    });
  }

  const metrics = computeRegressionMetrics(testActuals, testPredicteds, train.length);

  return {
    feature,
    target,
    slope,
    intercept,
    correlationR,
    metrics,
    points,
    xMin: Number.isFinite(xMin) ? xMin : 0,
    xMax: Number.isFinite(xMax) ? xMax : 1,
  };
}

/**
 * Solves square linear system A * w = b via Gauss-Jordan elimination
 * with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const p = b.length;
  const aug = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < p; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < p; r++) {
      const val = Math.abs(aug[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const temp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = temp;
    }

    const pivot = aug[col][col];
    if (Math.abs(pivot) < 1e-12) continue;

    for (let c = col; c <= p; c++) {
      aug[col][c] /= pivot;
    }
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= p; c++) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  return aug.map((row) => row[p]);
}

/**
 * Multiple Linear Regression (Ordinary Least Squares):
 * y = b0 + b1*x1 + b2*x2 + ... + bk*xk
 *
 * When a defect category is provided (e.g. 'garbage_dump' or 'water_leak'),
 * OLS fits strictly on that category's historical rows + matching user feedback
 * so waste removal isn't priced using highway asphalt-crater rates.
 */
export function fitMultipleLinearRegression(
  target: TargetKey,
  activeFeatures: FeatureKey[] = ALL_FEATURE_KEYS,
  extraFeedbackRows: DatasetRow[] = [],
  trainRatio = 0.8,
  category: DefectCategory | 'all' = 'all',
  stabilizer?: number,
): MultipleRegressionResult {
  const scope = resolveScope(category);
  const { base, extra } = filterRowsByScope(CALIBRATED_DATASET, extraFeedbackRows, scope);
  const features = activeFeatures.length > 0 ? activeFeatures : ['publicSafetyRisk' as FeatureKey];
  const { train, test } = splitTrainTest(base, extra, trainRatio);
  const n = train.length;
  const p = features.length;
  // Tiny ridge stabilizer prevents noisy multicollinearity on smaller per-category subsets
  const lambda = stabilizer ?? (scope === 'all' ? 0.001 : 0.08);

  // 1. Compute training means & standard deviations
  const means = new Array<number>(p).fill(0);
  const sumSq = new Array<number>(p).fill(0);
  let yMean = 0;

  for (const row of train) {
    yMean += row[target];
    for (let j = 0; j < p; j++) {
      means[j] += row[features[j]];
    }
  }
  yMean /= n;
  for (let j = 0; j < p; j++) {
    means[j] /= n;
  }

  for (const row of train) {
    for (let j = 0; j < p; j++) {
      const diff = row[features[j]] - means[j];
      sumSq[j] += diff * diff;
    }
  }
  const stds = new Array<number>(p).fill(1);
  for (let j = 0; j < p; j++) {
    const variance = sumSq[j] / Math.max(1, n);
    stds[j] = variance > 1e-12 ? Math.sqrt(variance) : 1;
  }

  // 2. Build normal equation matrices (Z^T Z + lambda * I) w = Z^T (y - yMean)
  const ztz: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const zty = new Array<number>(p).fill(0);

  for (const row of train) {
    const yc = row[target] - yMean;
    const zRow = new Array<number>(p);
    for (let j = 0; j < p; j++) {
      zRow[j] = (row[features[j]] - means[j]) / stds[j];
      zty[j] += zRow[j] * yc;
    }
    for (let r = 0; r < p; r++) {
      for (let c = r; c < p; c++) {
        ztz[r][c] += zRow[r] * zRow[c];
      }
    }
  }
  for (let r = 0; r < p; r++) {
    for (let c = 0; c < r; c++) {
      ztz[r][c] = ztz[c][r];
    }
    ztz[r][r] += lambda;
  }

  const wStd = solveLinearSystem(ztz, zty);

  // 3. Unstandardize back to raw feature units
  const coefficients: Record<FeatureKey, number> = {
    areaSqm: 0,
    depthCm: 0,
    structuralDamage: 0,
    publicSafetyRisk: 0,
    trafficExposure: 0,
    isHighway: 0,
    waterPresence: 0,
  };
  const standardizedWeights: Record<FeatureKey, number> = {
    areaSqm: 0,
    depthCm: 0,
    structuralDamage: 0,
    publicSafetyRisk: 0,
    trafficExposure: 0,
    isHighway: 0,
    waterPresence: 0,
  };

  let intercept = yMean;
  for (let j = 0; j < p; j++) {
    const key = features[j];
    const rawCoef = wStd[j] / stds[j];
    coefficients[key] = rawCoef;
    standardizedWeights[key] = wStd[j];
    intercept -= rawCoef * means[j];
  }

  // 4. Evaluate on held-out Test split
  const testActuals: number[] = [];
  const testPredicteds: number[] = [];
  const points: PredictionPoint[] = [];

  const predictRow = (row: DefectFeatures): number => {
    let y = intercept;
    for (let j = 0; j < p; j++) {
      const key = features[j];
      y += coefficients[key] * row[key];
    }
    return y;
  };

  for (const row of train) {
    const pred = predictRow(row);
    points.push({
      id: row.id,
      actual: row[target],
      predicted: pred,
      error: row[target] - pred,
      split: 'train',
      source: row.source,
    });
  }

  for (const row of test) {
    const pred = predictRow(row);
    testActuals.push(row[target]);
    testPredicteds.push(pred);
    points.push({
      id: row.id,
      actual: row[target],
      predicted: pred,
      error: row[target] - pred,
      split: 'test',
      source: row.source,
    });
  }

  const metrics = computeRegressionMetrics(testActuals, testPredicteds, train.length);

  return {
    target,
    activeFeatures: features,
    intercept,
    coefficients,
    standardizedWeights,
    metrics,
    points,
    stabilizer: lambda,
  };
}

function getBoundsForTarget(target: TargetKey, scope: RegressionScope): [number, number] {
  if (scope !== 'all') {
    const b = CATEGORY_TARGET_BOUNDS[scope];
    if (target === 'severityScore') return b.severity;
    if (target === 'repairCostInr') return b.costInr;
    return b.slaHours;
  }
  const meta = TARGET_META[target];
  return [meta.min, meta.max];
}

export function predictFromModel(
  model: MultipleRegressionResult,
  input: DefectFeatures,
  category: DefectCategory | 'all' = 'all',
): TargetPrediction {
  const scope = resolveScope(category);
  const [minBound, maxBound] = getBoundsForTarget(model.target, scope);

  let rawSum = model.intercept;
  const contributions: FeatureContribution[] = [];

  for (const fMeta of FEATURE_META) {
    const coef = model.coefficients[fMeta.key] ?? 0;
    const val = input[fMeta.key];
    const contrib = coef * val;
    if (model.activeFeatures.includes(fMeta.key)) {
      rawSum += contrib;
      contributions.push({
        key: fMeta.key,
        label: fMeta.shortLabel,
        unit: fMeta.unit,
        value: val,
        coefficient: coef,
        contribution: contrib,
      });
    }
  }

  const clamped = Math.max(minBound, Math.min(maxBound, rawSum));
  const margin = 1.96 * model.metrics.rmse;
  const low = Math.max(minBound, clamped - margin);
  const high = Math.min(maxBound, clamped + margin);

  const formatNum = (n: number) =>
    model.target === 'repairCostInr' ? Math.round(n / 50) * 50 : Math.round(n * 10) / 10;

  return {
    target: model.target,
    predicted: formatNum(clamped),
    rangeLow: formatNum(low),
    rangeHigh: formatNum(high),
    intercept: model.intercept,
    contributions,
    modelR2: model.metrics.r2,
    modelRmse: model.metrics.rmse,
  };
}

export function predictAllTargets(
  features: DefectFeatures,
  extraFeedbackRows: DatasetRow[] = [],
  trainRatio = 0.8,
  category: DefectCategory | 'all' = 'all',
): {
  severity: TargetPrediction;
  repairCostInr: TargetPrediction;
  slaHours: TargetPrediction;
  trainCount: number;
  testCount: number;
  scope: RegressionScope;
} {
  const scope = resolveScope(category);
  const sevModel = fitMultipleLinearRegression(
    'severityScore',
    ALL_FEATURE_KEYS,
    extraFeedbackRows,
    trainRatio,
    scope,
  );
  const costModel = fitMultipleLinearRegression(
    'repairCostInr',
    ALL_FEATURE_KEYS,
    extraFeedbackRows,
    trainRatio,
    scope,
  );
  const slaModel = fitMultipleLinearRegression(
    'slaHours',
    ALL_FEATURE_KEYS,
    extraFeedbackRows,
    trainRatio,
    scope,
  );

  return {
    severity: predictFromModel(sevModel, features, scope),
    repairCostInr: predictFromModel(costModel, features, scope),
    slaHours: predictFromModel(slaModel, features, scope),
    trainCount: sevModel.metrics.trainCount,
    testCount: sevModel.metrics.testCount,
    scope,
  };
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatInrCompact(amount: number): string {
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(1)}L`;
  }
  if (amount >= 1000) {
    return `₹${(amount / 1000).toFixed(1)}k`;
  }
  return `₹${Math.round(amount)}`;
}
