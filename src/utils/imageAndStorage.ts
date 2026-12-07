import type { AnalyzeDefectResponse, CivicReport, DatasetRow } from '../shared/types.ts';
import { formatInr } from '../shared/regression.ts';

const REPORTS_STORAGE_KEY = 'adarsh_civic_reports_v1';
const LAST_AUDIT_STORAGE_KEY = 'adarsh_last_inference_v1';

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Resizes and compresses any Blob/File on an HTML5 <canvas>
 * to keep Gemini payloads fast and prevent localStorage quota overflow.
 */
export async function compressImageBlob(
  blob: Blob,
  maxDimension = 720,
  quality = 0.76,
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode this image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] ?? '';
    return { dataUrl, base64, mimeType: 'image/jpeg', width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function createThumbnailDataUrl(sourceDataUrl: string, maxDim = 520): Promise<string> {
  const resp = await fetch(sourceDataUrl);
  const blob = await resp.blob();
  const compressed = await compressImageBlob(blob, maxDim, 0.72);
  return compressed.dataUrl;
}

export async function fetchAndCompressAsset(assetUrl: string): Promise<CompressedImageResult> {
  const resp = await fetch(assetUrl);
  if (!resp.ok) {
    throw new Error('Could not load sample photo asset.');
  }
  const blob = await resp.blob();
  return compressImageBlob(blob, 720, 0.76);
}

export function loadReportsFromStorage(): CivicReport[] {
  try {
    const raw = window.localStorage.getItem(REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CivicReport[]) : [];
  } catch {
    return [];
  }
}

export function saveReportsToStorage(reports: CivicReport[]): boolean {
  try {
    window.localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reports));
    return true;
  } catch {
    // Retry saving with reduced count if quota is full
    try {
      const trimmed = reports.slice(0, Math.max(1, reports.length - 1));
      window.localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(trimmed));
      return false;
    } catch {
      return false;
    }
  }
}

export function loadLastInferenceFromStorage(): AnalyzeDefectResponse | null {
  try {
    const raw = window.localStorage.getItem(LAST_AUDIT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AnalyzeDefectResponse;
  } catch {
    return null;
  }
}

export function saveLastInferenceToStorage(res: AnalyzeDefectResponse | null): void {
  try {
    if (!res) {
      window.localStorage.removeItem(LAST_AUDIT_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LAST_AUDIT_STORAGE_KEY, JSON.stringify(res));
    }
  } catch {
    // Non-fatal
  }
}

export function extractFeedbackDatasetRows(reports: CivicReport[]): DatasetRow[] {
  const rows: DatasetRow[] = [];
  for (const r of reports) {
    if (!r.actualOutcome || r.stage1.defectCategory === 'no_defect') continue;
    rows.push({
      id: r.id,
      category: r.stage1.defectCategory,
      areaSqm: r.stage1.features.areaSqm,
      depthCm: r.stage1.features.depthCm,
      structuralDamage: r.stage1.features.structuralDamage,
      publicSafetyRisk: r.stage1.features.publicSafetyRisk,
      trafficExposure: r.stage1.features.trafficExposure,
      isHighway: r.stage1.features.isHighway,
      waterPresence: r.stage1.features.waterPresence,
      severityScore: r.actualOutcome.actualSeverity,
      repairCostInr: r.actualOutcome.actualCostInr,
      slaHours: r.actualOutcome.actualSlaHours,
      source: 'user_feedback',
    });
  }
  return rows;
}

export function generateTicketId(): string {
  const year = new Date().getFullYear();
  const num = Math.floor(1000 + Math.random() * 9000);
  return `ADR-${year}-${num}`;
}

export function buildCpgramsDraft(report: CivicReport): string {
  const loc = report.location
    ? `${report.location.formattedAddress}${
        report.location.landmarkNote ? ` (Near: ${report.location.landmarkNote})` : ''
      } [GPS: ${report.location.lat.toFixed(5)}, ${report.location.lng.toFixed(5)}]`
    : 'Location to be confirmed on site';

  const f = report.stage1.features;
  return [
    `Subject: Civic Infrastructure Repair Request — ${report.stage1.title} (Ref: ${report.id})`,
    '',
    `To,`,
    `The Nodal Officer,`,
    `${report.routing.name} (${report.routing.jurisdiction})`,
    '',
    `Respected Sir / Madam,`,
    '',
    `I wish to report a public infrastructure defect observed at the following location:`,
    `• Location: ${loc}`,
    `• Road Type: ${report.roadContext === 'highway' ? 'National Highway Corridor' : 'Municipal / Local Road'}`,
    `• Defect Category: ${report.stage1.defectLabel}`,
    `• Observed Description: ${report.stage1.summary}`,
    '',
    `Preliminary AI Quantitative Estimates (for engineering review):`,
    `• Estimated Surface Area: ${f.areaSqm} m²  |  Estimated Depth: ${f.depthCm} cm`,
    `• Predicted Severity Score: ${report.predictions.severity.predicted} / 100 (${report.severityTier})`,
    `• Estimated Repair Cost: ${formatInr(report.predictions.repairCostInr.predicted)} (Indicative range: ${formatInr(report.predictions.repairCostInr.rangeLow)} – ${formatInr(report.predictions.repairCostInr.rangeHigh)})`,
    `• Suggested Resolution Timeline: ${report.predictions.slaHours.predicted} hours`,
    `• Suggested Engineering Action: ${report.stage1.repairMethod}`,
    '',
    `Kindly arrange a physical site inspection and necessary remedial action to ensure public safety.`,
    '',
    `Submitted via Adarsh Civic Reporter`,
    `Primary Helplines: ${report.routing.helplines.map((h) => `${h.number} (${h.label})`).join(', ')}`,
    `Note: Quantitative estimates are generated by a prototype linear regression model and require on-site officer verification.`,
  ].join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function reportsToCsv(reports: CivicReport[]): string {
  const headers = [
    'ticket_id',
    'created_at',
    'status',
    'title',
    'category',
    'road_context',
    'severity_tier',
    'predicted_severity',
    'predicted_cost_inr',
    'predicted_sla_hours',
    'area_sqm',
    'depth_cm',
    'structural_damage',
    'public_safety_risk',
    'traffic_exposure',
    'water_presence_pct',
    'department',
    'primary_helpline',
    'latitude',
    'longitude',
    'address',
    'actual_cost_inr',
    'actual_sla_hours',
  ];

  const escape = (v: unknown) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = [headers.join(',')];
  for (const r of reports) {
    rows.push(
      [
        r.id,
        r.createdAt,
        r.status,
        r.stage1.title,
        r.stage1.defectCategory,
        r.roadContext,
        r.severityTier,
        r.predictions.severity.predicted,
        r.predictions.repairCostInr.predicted,
        r.predictions.slaHours.predicted,
        r.stage1.features.areaSqm,
        r.stage1.features.depthCm,
        r.stage1.features.structuralDamage,
        r.stage1.features.publicSafetyRisk,
        r.stage1.features.trafficExposure,
        r.stage1.features.waterPresence,
        r.routing.shortName,
        r.routing.helplines[0]?.number ?? '',
        r.location?.lat ?? '',
        r.location?.lng ?? '',
        r.location?.formattedAddress ?? '',
        r.actualOutcome?.actualCostInr ?? '',
        r.actualOutcome?.actualSlaHours ?? '',
      ]
        .map(escape)
        .join(','),
    );
  }
  return rows.join('\n');
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
