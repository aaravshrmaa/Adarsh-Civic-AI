import 'dotenv/config';
import express from 'express';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getDepartmentRouting, mapScoreToSeverityTier } from './src/shared/helplines.ts';
import { predictAllTargets, REGRESSION_MODEL_VERSION } from './src/shared/regression.ts';
import {
  CATEGORY_LABELS,
  type AnalyzeDefectResponse,
  type BoundingBox,
  type DatasetRow,
  type DefectCategory,
  type DefectFeatures,
  type RoadContext,
  type Stage1VisionResult,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

interface CachedStage1Entry {
  stage1Base: Stage1VisionResult;
  rawText: string;
  modelName: string;
}

// Session cache of real verified Gemini Stage 1 extractions keyed by image SHA-256.
// Avoids burning duplicate tokens when rescanning the same photo during a viva demo.
const STAGE1_CACHE_MAX = 30;
const stage1Cache = new Map<string, CachedStage1Entry>();
let primaryCooldownUntil = 0;

function getCachedStage1(hash: string): CachedStage1Entry | undefined {
  const entry = stage1Cache.get(hash);
  if (!entry) return undefined;
  // Refresh LRU recency
  stage1Cache.delete(hash);
  stage1Cache.set(hash, entry);
  return entry;
}

function setCachedStage1(hash: string, entry: CachedStage1Entry): void {
  if (stage1Cache.has(hash)) stage1Cache.delete(hash);
  stage1Cache.set(hash, entry);
  if (stage1Cache.size > STAGE1_CACHE_MAX) {
    const oldestKey = stage1Cache.keys().next().value;
    if (oldestKey) stage1Cache.delete(oldestKey);
  }
}

function isQuotaOrRateError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.toLowerCase().includes('quota') ||
    msg.toLowerCase().includes('rate limit')
  );
}

const ALLOWED_CATEGORIES: DefectCategory[] = [
  'pothole',
  'water_leak',
  'garbage_dump',
  'streetlight',
  'waterlogging',
  'electrical_hazard',
  'footpath_sign',
  'no_defect',
];

const STAGE1_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isCivicIssue: {
      type: Type.BOOLEAN,
      description:
        'True if the image clearly shows an outdoor public infrastructure or civic defect; false for selfies, indoor rooms, blank screens, documents, food, or unrelated objects.',
    },
    defectCategory: {
      type: Type.STRING,
      description:
        'Exactly one helper routing tag from: pothole, water_leak, garbage_dump, streetlight, waterlogging, electrical_hazard, footpath_sign, no_defect.',
    },
    title: {
      type: Type.STRING,
      description: 'Concise 4-8 word human-readable title describing the observed defect.',
    },
    summary: {
      type: Type.STRING,
      description: '2-sentence plain-language description of what is visibly wrong and why it matters.',
    },
    visualNotes: {
      type: Type.STRING,
      description:
        '1-2 sentences explaining the visual cues used to estimate area, depth, damage, and moisture (e.g. lane marking scale, shadow depth, standing water).',
    },
    extractionConfidence: {
      type: Type.NUMBER,
      description: 'Visual feature extraction confidence from 0 to 100.',
    },
    areaSqm: {
      type: Type.NUMBER,
      description: 'Estimated surface area of the defect in square meters (0.1 to 25.0).',
    },
    depthCm: {
      type: Type.NUMBER,
      description:
        'Estimated vertical depth, crack drop, waste pile height, or displacement in centimeters (0.5 to 45.0).',
    },
    structuralDamage: {
      type: Type.NUMBER,
      description: 'Visual structural degradation score from 0 to 100.',
    },
    publicSafetyRisk: {
      type: Type.NUMBER,
      description: 'Immediate accident, slip, electrical, or health hazard risk score from 0 to 100.',
    },
    trafficExposure: {
      type: Type.NUMBER,
      description: 'Estimated vehicular or pedestrian exposure score from 0 to 100 based on visible road width/setting.',
    },
    waterPresence: {
      type: Type.NUMBER,
      description: 'Percentage of standing water, active pipe flow, or moisture around the defect (0 to 100).',
    },
    hasBoundingBox: {
      type: Type.BOOLEAN,
      description: 'True if a primary defect region can be localized in the image.',
    },
    bboxYmin: {
      type: Type.INTEGER,
      description: 'Top Y coordinate of defect bounding box normalized 0 to 1000.',
    },
    bboxXmin: {
      type: Type.INTEGER,
      description: 'Left X coordinate of defect bounding box normalized 0 to 1000.',
    },
    bboxYmax: {
      type: Type.INTEGER,
      description: 'Bottom Y coordinate of defect bounding box normalized 0 to 1000.',
    },
    bboxXmax: {
      type: Type.INTEGER,
      description: 'Right X coordinate of defect bounding box normalized 0 to 1000.',
    },
    immediateSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 5 practical, concise immediate safety steps for an Indian citizen nearby.',
    },
    repairMethod: {
      type: Type.STRING,
      description: '1 concise sentence naming the standard municipal engineering fix (e.g. cold-mix bitumen patch, HDPE pipe sleeve clamp, LED luminaire replacement).',
    },
  },
  required: [
    'isCivicIssue',
    'defectCategory',
    'title',
    'summary',
    'visualNotes',
    'extractionConfidence',
    'areaSqm',
    'depthCm',
    'structuralDamage',
    'publicSafetyRisk',
    'trafficExposure',
    'waterPresence',
    'hasBoundingBox',
    'bboxYmin',
    'bboxXmin',
    'bboxYmax',
    'bboxXmax',
    'immediateSteps',
    'repairMethod',
  ],
};

const SCHEMA_SUMMARY_FOR_LAB: Record<string, string> = {
  isCivicIssue: 'BOOLEAN (gates out non-civic photos)',
  defectCategory: 'STRING enum (helper tag for Indian department routing)',
  areaSqm: 'NUMBER x₁ — Estimated defect surface area (m²)',
  depthCm: 'NUMBER x₂ — Estimated vertical depth / height (cm)',
  structuralDamage: 'NUMBER x₃ — Visual structural damage (0–100)',
  publicSafetyRisk: 'NUMBER x₄ — Public safety hazard rating (0–100)',
  trafficExposure: 'NUMBER x₅ — Visible road / footfall exposure (0–100)',
  waterPresence: 'NUMBER x₇ — Standing water / moisture level (0–100%)',
  boundingBox: 'INTEGER[4] — [ymin, xmin, ymax, xmax] normalized 0..1000',
  immediateSteps: 'STRING[] — Citizen safety precautions',
  repairMethod: 'STRING — Recommended municipal engineering fix',
};

function clamp(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeExtraSamples(raw: unknown): DatasetRow[] {
  if (!Array.isArray(raw)) return [];
  const valid: DatasetRow[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const cat = String(r.category || 'pothole');
    const safeCat =
      ALLOWED_CATEGORIES.includes(cat as DefectCategory) && cat !== 'no_defect'
        ? (cat as Exclude<DefectCategory, 'no_defect'>)
        : 'pothole';
    valid.push({
      id: String(r.id || `USR-${valid.length + 1}`).slice(0, 32),
      category: safeCat,
      areaSqm: clamp(r.areaSqm, 0.1, 25, 1.5),
      depthCm: clamp(r.depthCm, 0.5, 45, 8),
      structuralDamage: clamp(r.structuralDamage, 0, 100, 50),
      publicSafetyRisk: clamp(r.publicSafetyRisk, 0, 100, 50),
      trafficExposure: clamp(r.trafficExposure, 0, 100, 50),
      isHighway: Number(r.isHighway) === 1 ? 1 : 0,
      waterPresence: clamp(r.waterPresence, 0, 100, 20),
      severityScore: clamp(r.severityScore, 0, 100, 50),
      repairCostInr: clamp(r.repairCostInr, 400, 50000, 3500),
      slaHours: clamp(r.slaHours, 2, 72, 24),
      source: 'user_feedback',
    });
  }
  return valid;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = String(err instanceof Error ? err.message : err);
      const isTransient = msg.includes('503') || msg.includes('500') || msg.includes('UNAVAILABLE') || msg.includes('fetch failed');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: PRIMARY_MODEL, fallbackModel: FALLBACK_MODEL });
  });

  app.post('/api/analyze-defect', async (req, res) => {
    const startTime = Date.now();
    try {
      const { imageBase64, mimeType, roadContext, trainSplitRatio, extraSamples } = req.body ?? {};

      if (typeof imageBase64 !== 'string' || imageBase64.length < 100) {
        return res.status(400).json({ error: 'Please upload a valid image photo before scanning.' });
      }
      const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
      const safeMime = typeof mimeType === 'string' && allowedMimes.includes(mimeType) ? mimeType : 'image/jpeg';
      const safeRoadContext: RoadContext = roadContext === 'highway' ? 'highway' : 'municipal';
      const safeSplitRatio = clamp(trainSplitRatio, 0.65, 0.9, 0.8);
      const safeExtraSamples = sanitizeExtraSamples(extraSamples);

      // Strip data URL header if present
      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      if (cleanBase64.length > 7_500_000) {
        return res.status(413).json({ error: 'Image is too large. Please upload a photo under 5 MB.' });
      }

      const imageHash = createHash('sha256').update(cleanBase64).digest('hex');
      const cached = getCachedStage1(imageHash);

      let stage1: Stage1VisionResult;
      let rawText: string;
      let usedModelName: string;

      if (cached) {
        usedModelName = `${cached.modelName} (cached)`;
        rawText = cached.rawText;
        stage1 = {
          ...cached.stage1Base,
          features: {
            ...cached.stage1Base.features,
            isHighway: safeRoadContext === 'highway' ? 1 : 0,
          },
        };
      } else {
        const ai = getGeminiClient();

        const systemInstruction = [
          'You are the Stage 1 Visual Feature Extractor for Adarsh (Indian civic infrastructure inspection).',
          'Return realistic numeric features (areaSqm, depthCm, structuralDamage, publicSafetyRisk, trafficExposure, waterPresence) for downstream category-specific Linear Regression.',
          'Scale against Indian lane widths, curbs, bricks, tires, bins, or poles—do not exaggerate.',
          'Calibration: garbage_dump structuralDamage=0–22 unless a structure is broken; water_leak areaSqm=damaged zone+immediate pooling (0.5–8 m²), depthCm=1–15; pothole typically 0.3–3.5 m², depthCm=4–18; electrical_hazard small area (0.2–2.5 m²), high publicSafetyRisk (70–95 for live wires).',
          'defectCategory must be one of: pothole, water_leak, garbage_dump, streetlight, waterlogging, electrical_hazard, footpath_sign, no_defect.',
          'Non-civic photos (indoors, selfie, food, screenshot, pet): isCivicIssue=false, defectCategory=no_defect, hasBoundingBox=false, damage near 0.',
          'Bounding box: tight integer [0..1000] around primary defect (ymin<ymax, xmin<xmax).',
          'Keep immediateSteps concise (3-4 steps) for Indian citizens; NEVER invent phone numbers.',
        ].join(' ');

        const userPrompt = 'Extract structured continuous visual features and bounding box coordinates from this image.';

        const invokeModel = async (model: string) =>
          callGeminiWithRetry(() =>
            ai.models.generateContent({
              model,
              contents: {
                parts: [
                  {
                    inlineData: {
                      mimeType: safeMime,
                      data: cleanBase64,
                    },
                  },
                  { text: userPrompt },
                ],
              },
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                responseSchema: STAGE1_RESPONSE_SCHEMA,
                thinkingConfig: {
                  thinkingLevel:
                    model === FALLBACK_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
                },
              },
            }),
          );

        const now = Date.now();
        const modelOrder =
          now < primaryCooldownUntil
            ? [FALLBACK_MODEL]
            : [PRIMARY_MODEL, FALLBACK_MODEL];

        let response: Awaited<ReturnType<typeof invokeModel>> | null = null;
        usedModelName = modelOrder[0];
        let lastErr: unknown;

        for (let i = 0; i < modelOrder.length; i++) {
          const candidate = modelOrder[i];
          try {
            usedModelName = candidate;
            response = await invokeModel(candidate);
            break;
          } catch (err) {
            lastErr = err;
            const quotaHit = isQuotaOrRateError(err);
            const isTransient = String(err instanceof Error ? err.message : err).includes('503');
            if (candidate === PRIMARY_MODEL && quotaHit) {
              // Cool down primary for 60s and try the lightweight Flash-Lite model quota bucket
              primaryCooldownUntil = Date.now() + 60_000;
            }
            if ((quotaHit || isTransient) && i + 1 < modelOrder.length) {
              console.warn(
                `[/api/analyze-defect] ${candidate} unavailable/rate-limited; switching to ${modelOrder[i + 1]}`,
              );
              continue;
            }
            throw err;
          }
        }

        if (!response) {
          throw lastErr ?? new Error('Empty Gemini response.');
        }

        rawText = (response.text ?? '').trim();
        if (!rawText) {
          return res.status(502).json({ error: 'The AI model returned an empty response. Please try again.' });
        }

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          return res.status(502).json({ error: 'Could not parse structured JSON from AI response. Please retry.' });
        }

        const rawCategory = String(parsed.defectCategory || 'no_defect').toLowerCase().trim() as DefectCategory;
        const defectCategory: DefectCategory = ALLOWED_CATEGORIES.includes(rawCategory)
          ? rawCategory
          : 'no_defect';
        const isCivicIssue = Boolean(parsed.isCivicIssue) && defectCategory !== 'no_defect';

        const features: DefectFeatures = {
          areaSqm: isCivicIssue ? Math.round(clamp(parsed.areaSqm, 0.1, 25, 1.5) * 100) / 100 : 0.1,
          depthCm: isCivicIssue ? Math.round(clamp(parsed.depthCm, 0.5, 45, 6) * 10) / 10 : 0.5,
          structuralDamage: isCivicIssue ? Math.round(clamp(parsed.structuralDamage, 0, 100, 45)) : 0,
          publicSafetyRisk: isCivicIssue ? Math.round(clamp(parsed.publicSafetyRisk, 0, 100, 45)) : 0,
          trafficExposure: isCivicIssue ? Math.round(clamp(parsed.trafficExposure, 0, 100, 45)) : 0,
          isHighway: safeRoadContext === 'highway' ? 1 : 0,
          waterPresence: isCivicIssue ? Math.round(clamp(parsed.waterPresence, 0, 100, 15)) : 0,
        };

        let boundingBox: BoundingBox | null = null;
        if (isCivicIssue && parsed.hasBoundingBox) {
          const ymin = Math.round(clamp(parsed.bboxYmin, 0, 990, 200));
          const xmin = Math.round(clamp(parsed.bboxXmin, 0, 990, 150));
          const ymax = Math.round(clamp(parsed.bboxYmax, ymin + 10, 1000, 820));
          const xmax = Math.round(clamp(parsed.bboxXmax, xmin + 10, 1000, 850));
          boundingBox = { ymin, xmin, ymax, xmax };
        }

        const stepsRaw = Array.isArray(parsed.immediateSteps) ? parsed.immediateSteps : [];
        const immediateSteps = stepsRaw
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 5);

        stage1 = {
          isCivicIssue,
          defectCategory,
          defectLabel: CATEGORY_LABELS[defectCategory],
          title: String(parsed.title || CATEGORY_LABELS[defectCategory]).slice(0, 90),
          summary: String(
            parsed.summary ||
              (isCivicIssue
                ? 'Public infrastructure defect observed and quantified for regression triage.'
                : 'This photograph does not appear to contain a reportable outdoor civic defect.'),
          ).slice(0, 420),
          visualNotes: String(parsed.visualNotes || 'Visual dimensions estimated relative to street geometry.').slice(
            0,
            320,
          ),
          extractionConfidence: Math.round(clamp(parsed.extractionConfidence, 0, 100, 82)),
          features,
          boundingBox,
          immediateSteps:
            immediateSteps.length > 0
              ? immediateSteps
              : isCivicIssue
                ? ['Keep a safe distance from the hazard and alert oncoming commuters.', 'Avoid driving or walking directly across the damaged area.']
                : ['Capture a clear outdoor photo of a road pothole, water leak, waste pile, or broken streetlight and rescan.'],
          repairMethod: String(
            parsed.repairMethod ||
              (isCivicIssue
                ? 'Schedule site inspection by local municipal engineering team.'
                : 'No municipal repair required.'),
          ).slice(0, 220),
        };

        setCachedStage1(imageHash, {
          stage1Base: stage1,
          rawText,
          modelName: usedModelName,
        });
      }

      const { isCivicIssue, defectCategory, features } = stage1;

      // Stage 2: Run REAL category-specific Ordinary Least Squares Multiple Linear Regression
      // (so garbage removal is priced using waste-collection slopes, not highway bitumen-crater slopes)
      const reg = predictAllTargets(features, safeExtraSamples, safeSplitRatio, defectCategory);

      const severityTier = isCivicIssue
        ? mapScoreToSeverityTier(reg.severity.predicted)
        : 'Low';

      const routing = getDepartmentRouting(defectCategory, safeRoadContext, severityTier);

      const payload: AnalyzeDefectResponse = {
        stage1,
        predictions: {
          severity: isCivicIssue
            ? reg.severity
            : { ...reg.severity, predicted: 0, rangeLow: 0, rangeHigh: 0 },
          repairCostInr: isCivicIssue
            ? reg.repairCostInr
            : { ...reg.repairCostInr, predicted: 0, rangeLow: 0, rangeHigh: 0 },
          slaHours: isCivicIssue
            ? reg.slaHours
            : { ...reg.slaHours, predicted: 0, rangeLow: 0, rangeHigh: 0 },
        },
        severityTier,
        routing,
        audit: {
          modelName: usedModelName,
          latencyMs: Date.now() - startTime,
          trainingRows: reg.trainCount,
          testRows: reg.testCount,
          trainSplitRatio: safeSplitRatio,
          regressionScope: reg.scope,
          modelVersion: REGRESSION_MODEL_VERSION,
          rawStage1Json: rawText,
          responseSchemaSummary: SCHEMA_SUMMARY_FOR_LAB,
        },
      };

      return res.json(payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[/api/analyze-defect] Error:', msg);

      if (msg === 'MISSING_GEMINI_API_KEY' || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        return res.status(403).json({
          error:
            'Gemini API key is missing or unauthorized. Please check GEMINI_API_KEY in Settings > Secrets.',
        });
      }
      if (isQuotaOrRateError(err)) {
        return res.status(429).json({
          error:
            'Free-tier Gemini API quota reached across both Flash and Flash-Lite models. Wait ~1 minute to retry, or select a billing-enabled API key in Settings > Secrets.',
        });
      }
      return res.status(500).json({
        error: 'Unable to analyze this image right now. Please check your connection and try again.',
      });
    }
  });

  // Server-side proxy for Google Maps Geocoding REST API (avoids CORS & legacy JS Geocoder)
  // Docs: https://developers.google.com/maps/documentation/geocoding/requests-reverse-geocoding?utm_campaign=gmp_mcp_codeassist_v1_aistudio
  app.get('/api/geocode/reverse', async (req, res) => {
    try {
      const lat = Number(req.query.lat);
      const lng = Number(req.query.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({ error: { status: 'INVALID_ARGUMENT', message: 'Invalid latitude or longitude.' } });
      }

      const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
      if (!mapsKey) {
        return res.status(503).json({
          error: { status: 'UNAVAILABLE', message: 'Google Maps API key is not configured.' },
        });
      }

      const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      url.searchParams.set('latlng', `${lat.toFixed(6)},${lng.toFixed(6)}`);
      url.searchParams.set('language', 'en');
      url.searchParams.set('region', 'in');
      url.searchParams.set('key', mapsKey);

      const response = await fetch(url.toString());
      if (response.status === 429) {
        return res.status(429).json({
          error: { status: 'RESOURCE_EXHAUSTED', message: 'Google Maps Platform geocoding quota reached.' },
        });
      }

      const data = (await response.json()) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          formatted_address?: string;
          address_components?: Array<{ long_name: string; types: string[] }>;
        }>;
      };

      if (data.status === 'OVER_QUERY_LIMIT' || data.status === 'OVER_DAILY_LIMIT') {
        return res.status(429).json({
          error: { status: 'RESOURCE_EXHAUSTED', message: data.error_message || 'Geocoding quota exceeded.' },
        });
      }

      if (data.status === 'REQUEST_DENIED') {
        return res.status(403).json({
          error: {
            status: 'PERMISSION_DENIED',
            message: 'Reverse geocoding unavailable for this key configuration; coordinates saved directly.',
          },
        });
      }

      const top = data.results?.[0];
      if (!top) {
        return res.json({
          formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          city: '',
          state: '',
          postalCode: '',
        });
      }

      const getComp = (type: string) =>
        top.address_components?.find((c) => c.types.includes(type))?.long_name ?? '';

      return res.json({
        formattedAddress: top.formatted_address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        city: getComp('locality') || getComp('administrative_area_level_2') || getComp('sublocality_level_1'),
        state: getComp('administrative_area_level_1'),
        postalCode: getComp('postal_code'),
      });
    } catch (err) {
      console.error('[/api/geocode/reverse] Error:', err);
      return res.status(500).json({
        error: { status: 'INTERNAL', message: 'Failed to look up address for these coordinates.' },
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Adarsh server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
