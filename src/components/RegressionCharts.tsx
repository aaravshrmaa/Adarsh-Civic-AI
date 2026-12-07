import React from 'react';
import { formatInrCompact } from '../shared/regression.ts';
import type { PredictionPoint, TargetKey } from '../shared/types.ts';

function formatAxisTick(val: number, target: TargetKey): string {
  if (target === 'repairCostInr') return formatInrCompact(val);
  if (Math.abs(val) >= 100) return String(Math.round(val));
  return val.toFixed(0);
}

interface BestFitScatterChartProps {
  points: PredictionPoint[];
  slope: number;
  intercept: number;
  xLabel: string;
  yLabel: string;
  target: TargetKey;
  latestScanPoint?: { x: number; y: number } | null;
}

/**
 * Simple Linear Regression (y = m*x + c) Line of Best Fit SVG Plot
 */
export const BestFitScatterChart: React.FC<BestFitScatterChartProps> = ({
  points,
  slope,
  intercept,
  xLabel,
  yLabel,
  target,
  latestScanPoint,
}) => {
  const width = 560;
  const height = 300;
  const pad = { top: 20, right: 24, bottom: 44, left: 58 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const xs = points.map((p) => p.xValue ?? 0);
  const ys = points.map((p) => p.actual);
  if (latestScanPoint) {
    xs.push(latestScanPoint.x);
    ys.push(latestScanPoint.y);
  }

  const xMinRaw = Math.min(...xs, 0);
  const xMaxRaw = Math.max(...xs, 1);
  const xSpan = Math.max(1e-3, xMaxRaw - xMinRaw);
  const xMin = Math.max(0, xMinRaw - xSpan * 0.05);
  const xMax = xMaxRaw + xSpan * 0.05;

  const lineY1 = slope * xMin + intercept;
  const lineY2 = slope * xMax + intercept;

  const yMinRaw = Math.min(...ys, lineY1, lineY2);
  const yMaxRaw = Math.max(...ys, lineY1, lineY2);
  const ySpan = Math.max(1e-3, yMaxRaw - yMinRaw);
  const yMin = Math.max(0, yMinRaw - ySpan * 0.08);
  const yMax = yMaxRaw + ySpan * 0.08;

  const sx = (x: number) => pad.left + ((x - xMin) / (xMax - xMin)) * innerW;
  const sy = (y: number) => pad.top + innerH - ((y - yMin) / (yMax - yMin)) * innerH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => xMin + t * (xMax - xMin));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto min-w-[320px] select-none"
        role="img"
        aria-label={`Line of best fit scatter plot of ${xLabel} versus ${yLabel}`}
      >
        {/* Horizontal gridlines */}
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              y1={sy(tick)}
              x2={width - pad.right}
              y2={sy(tick)}
              stroke="#ECECF1"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={sy(tick) + 4}
              textAnchor="end"
              className="fill-[#686873] text-[10px] font-mono tabular-nums"
            >
              {formatAxisTick(tick, target)}
            </text>
          </g>
        ))}

        {/* X axis ticks */}
        {xTicks.map((tick, i) => (
          <text
            key={i}
            x={sx(tick)}
            y={height - pad.bottom + 16}
            textAnchor="middle"
            className="fill-[#686873] text-[10px] font-mono tabular-nums"
          >
            {tick < 10 ? tick.toFixed(1) : Math.round(tick)}
          </text>
        ))}

        {/* Axes */}
        <line
          x1={pad.left}
          y1={pad.top + innerH}
          x2={width - pad.right}
          y2={pad.top + innerH}
          stroke="#D4D4DC"
          strokeWidth="1"
        />
        <line
          x1={pad.left}
          y1={pad.top}
          x2={pad.left}
          y2={pad.top + innerH}
          stroke="#D4D4DC"
          strokeWidth="1"
        />

        {/* Train Points */}
        {points
          .filter((p) => p.split === 'train')
          .map((p) => (
            <circle
              key={p.id}
              cx={sx(p.xValue ?? 0)}
              cy={sy(p.actual)}
              r={p.source === 'user_feedback' ? 4.5 : 3.2}
              fill={p.source === 'user_feedback' ? '#16A34A' : '#B5B5C0'}
              fillOpacity={p.source === 'user_feedback' ? 0.95 : 0.65}
            />
          ))}

        {/* Unseen Test Points */}
        {points
          .filter((p) => p.split === 'test')
          .map((p) => (
            <circle
              key={p.id}
              cx={sx(p.xValue ?? 0)}
              cy={sy(p.actual)}
              r={3.8}
              fill="#111111"
              fillOpacity={0.85}
            />
          ))}

        {/* Line of Best Fit y = mx + c */}
        <line
          x1={sx(xMin)}
          y1={sy(Math.max(yMin, Math.min(yMax, lineY1)))}
          x2={sx(xMax)}
          y2={sy(Math.max(yMin, Math.min(yMax, lineY2)))}
          stroke="#111111"
          strokeWidth="2.5"
          strokeLinecap="round"
        />

        {/* Latest Scanned Photo Marker */}
        {latestScanPoint && (
          <g transform={`translate(${sx(latestScanPoint.x)}, ${sy(latestScanPoint.y)})`}>
            <polygon points="0,-7 7,0 0,7 -7,0" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.5" />
          </g>
        )}

        {/* Axis Labels */}
        <text
          x={pad.left + innerW / 2}
          y={height - 8}
          textAnchor="middle"
          className="fill-[#111111] text-[11px] font-medium"
        >
          {xLabel}
        </text>
        <text
          x={14}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90, 14, ${pad.top + innerH / 2})`}
          className="fill-[#111111] text-[11px] font-medium"
        >
          {yLabel}
        </text>
      </svg>
    </div>
  );
};

interface ActualVsPredictedChartProps {
  points: PredictionPoint[];
  target: TargetKey;
  label: string;
  latestPredicted?: number | null;
}

/**
 * Multiple Linear Regression Actual (y) vs Predicted (ŷ) Plot
 */
export const ActualVsPredictedChart: React.FC<ActualVsPredictedChartProps> = ({
  points,
  target,
  label,
  latestPredicted,
}) => {
  const width = 560;
  const height = 300;
  const pad = { top: 20, right: 24, bottom: 44, left: 58 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const vals = points.flatMap((p) => [p.actual, p.predicted]);
  if (typeof latestPredicted === 'number') vals.push(latestPredicted);
  const vMinRaw = Math.min(...vals);
  const vMaxRaw = Math.max(...vals);
  const span = Math.max(1e-3, vMaxRaw - vMinRaw);
  const vMin = Math.max(0, vMinRaw - span * 0.06);
  const vMax = vMaxRaw + span * 0.06;

  const sx = (v: number) => pad.left + ((v - vMin) / (vMax - vMin)) * innerW;
  const sy = (v: number) => pad.top + innerH - ((v - vMin) / (vMax - vMin)) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => vMin + t * (vMax - vMin));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto min-w-[320px] select-none"
        role="img"
        aria-label={`Actual versus predicted scatter plot for ${label}`}
      >
        {ticks.map((tick, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              y1={sy(tick)}
              x2={width - pad.right}
              y2={sy(tick)}
              stroke="#ECECF1"
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={sy(tick) + 4}
              textAnchor="end"
              className="fill-[#686873] text-[10px] font-mono tabular-nums"
            >
              {formatAxisTick(tick, target)}
            </text>
            <text
              x={sx(tick)}
              y={height - pad.bottom + 16}
              textAnchor="middle"
              className="fill-[#686873] text-[10px] font-mono tabular-nums"
            >
              {formatAxisTick(tick, target)}
            </text>
          </g>
        ))}

        {/* Perfect prediction diagonal y = ŷ */}
        <line
          x1={sx(vMin)}
          y1={sy(vMin)}
          x2={sx(vMax)}
          y2={sy(vMax)}
          stroke="#111111"
          strokeWidth="1.5"
          strokeDasharray="5 4"
          strokeOpacity="0.6"
        />

        {points
          .filter((p) => p.split === 'train')
          .map((p) => (
            <circle
              key={p.id}
              cx={sx(p.actual)}
              cy={sy(p.predicted)}
              r={p.source === 'user_feedback' ? 4.5 : 3}
              fill={p.source === 'user_feedback' ? '#16A34A' : '#B8B8C2'}
              fillOpacity={p.source === 'user_feedback' ? 0.95 : 0.55}
            />
          ))}

        {points
          .filter((p) => p.split === 'test')
          .map((p) => (
            <circle
              key={p.id}
              cx={sx(p.actual)}
              cy={sy(p.predicted)}
              r={4}
              fill="#111111"
              fillOpacity={0.9}
            />
          ))}

        {typeof latestPredicted === 'number' && (
          <g transform={`translate(${sx(latestPredicted)}, ${sy(latestPredicted)})`}>
            <polygon points="0,-7 7,0 0,7 -7,0" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.5" />
          </g>
        )}

        <text
          x={pad.left + innerW / 2}
          y={height - 8}
          textAnchor="middle"
          className="fill-[#111111] text-[11px] font-medium"
        >
          Actual {label} (y)
        </text>
        <text
          x={14}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90, 14, ${pad.top + innerH / 2})`}
          className="fill-[#111111] text-[11px] font-medium"
        >
          Predicted (ŷ)
        </text>
      </svg>
    </div>
  );
};

interface ErrorResidualChartProps {
  points: PredictionPoint[];
  target: TargetKey;
}

/**
 * Residual / Prediction Error Plot: e = y - ŷ around 0
 */
export const ErrorResidualChart: React.FC<ErrorResidualChartProps> = ({ points, target }) => {
  const testPts = points.filter((p) => p.split === 'test');
  const width = 560;
  const height = 220;
  const pad = { top: 18, right: 24, bottom: 38, left: 58 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const preds = testPts.map((p) => p.predicted);
  const errs = testPts.map((p) => p.error);
  const xMin = Math.min(...preds, 0);
  const xMax = Math.max(...preds, 1);
  const maxAbsErr = Math.max(1, ...errs.map((e) => Math.abs(e))) * 1.15;

  const sx = (x: number) =>
    pad.left + ((x - xMin) / Math.max(1e-3, xMax - xMin)) * innerW;
  const sy = (e: number) =>
    pad.top + innerH / 2 - (e / maxAbsErr) * (innerH / 2);

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto min-w-[320px] select-none"
        role="img"
        aria-label="Test set prediction error residual plot"
      >
        {[-maxAbsErr, 0, maxAbsErr].map((tick, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              y1={sy(tick)}
              x2={width - pad.right}
              y2={sy(tick)}
              stroke={tick === 0 ? '#111111' : '#ECECF1'}
              strokeWidth={tick === 0 ? 1.5 : 1}
              strokeDasharray={tick === 0 ? '4 4' : undefined}
            />
            <text
              x={pad.left - 8}
              y={sy(tick) + 4}
              textAnchor="end"
              className="fill-[#686873] text-[10px] font-mono tabular-nums"
            >
              {tick > 0 ? '+' : ''}
              {formatAxisTick(tick, target)}
            </text>
          </g>
        ))}

        {testPts.map((p) => (
          <g key={p.id}>
            <line
              x1={sx(p.predicted)}
              y1={sy(0)}
              x2={sx(p.predicted)}
              y2={sy(p.error)}
              stroke="#D0D0D9"
              strokeWidth="1.2"
            />
            <circle
              cx={sx(p.predicted)}
              cy={sy(p.error)}
              r={3.8}
              fill={Math.abs(p.error) > maxAbsErr * 0.65 ? '#EA580C' : '#111111'}
            />
          </g>
        ))}

        <text
          x={pad.left + innerW / 2}
          y={height - 8}
          textAnchor="middle"
          className="fill-[#5E5E69] text-[11px]"
        >
          Predicted Value (ŷ) — Unseen Testing Set ({testPts.length} rows)
        </text>
        <text
          x={14}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90, 14, ${pad.top + innerH / 2})`}
          className="fill-[#5E5E69] text-[11px]"
        >
          Error (y − ŷ)
        </text>
      </svg>
    </div>
  );
};
