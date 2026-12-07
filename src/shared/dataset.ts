import type { DatasetRow, DefectCategoryActive } from './types.ts';

/**
 * Deterministic seeded PRNG (Mulberry32) so the 210-row calibrated
 * dataset (30 rows per defect category × 7 categories) is 100%
 * reproducible across browser, server, and CSV exports.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalNoise(rand: () => number, stdDev: number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z * stdDev;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round(v: number, decimals = 1): number {
  const factor = Math.pow(10, decimals);
  return Math.round(v * factor) / factor;
}

export const ACTIVE_CATEGORIES: DefectCategoryActive[] = [
  'pothole',
  'water_leak',
  'garbage_dump',
  'streetlight',
  'waterlogging',
  'electrical_hazard',
  'footpath_sign',
];

export const ROWS_PER_CATEGORY = 30; // 30 × 7 = 210 total rows (24 train / 6 test per category at 80/20)

/**
 * Sensible domain bounds for each Indian civic defect category so
 * OLS linear extrapolation never outputs unrealistic extremes
 * (e.g., ₹60k to sweep a roadside waste pile).
 */
export const CATEGORY_TARGET_BOUNDS: Record<
  DefectCategoryActive,
  {
    severity: [number, number];
    costInr: [number, number];
    slaHours: [number, number];
  }
> = {
  garbage_dump: {
    severity: [14, 68],
    costInr: [400, 4500],
    slaHours: [4, 24],
  },
  water_leak: {
    severity: [22, 82],
    costInr: [900, 9500],
    slaHours: [4, 24],
  },
  pothole: {
    severity: [18, 94],
    costInr: [1200, 22000],
    slaHours: [8, 72],
  },
  streetlight: {
    severity: [18, 78],
    costInr: [800, 9500],
    slaHours: [8, 48],
  },
  waterlogging: {
    severity: [24, 86],
    costInr: [1000, 8500],
    slaHours: [3, 24],
  },
  electrical_hazard: {
    severity: [48, 96],
    costInr: [1000, 9000],
    slaHours: [2, 12],
  },
  footpath_sign: {
    severity: [12, 62],
    costInr: [700, 7500],
    slaHours: [18, 72],
  },
};

/**
 * 210-row Calibrated Indian Civic Infrastructure Sample Dataset
 * (30 rows per defect category × 7 categories).
 *
 * Calibrated against realistic Indian municipal maintenance rates
 * (CPWD/PWD patch schedules, Jal Board pipe sleeve repairs,
 * Swachhata-MoHUA tipper collection, and DISCOM fault crews) for the
 * CBSE Class 11 AI Capstone Supervised Linear Regression model.
 * Contains ZERO Google Maps content or scraped private records.
 */
export function buildCalibratedDataset(): DatasetRow[] {
  const rand = mulberry32(20260843); // Seed referencing CBSE AI Code 843
  const rows: DatasetRow[] = [];
  let rowIndex = 1;

  for (let i = 0; i < ROWS_PER_CATEGORY; i++) {
    for (const category of ACTIVE_CATEGORIES) {
      // Spread intensities smoothly across minor, moderate, high, and severe cases
      const intensity = clamp((i + 0.25 + rand() * 0.5) / ROWS_PER_CATEGORY, 0.04, 0.98);
      // Include a balanced set of National Highway cases per category so x6 slope stays well-conditioned
      const highwayRate =
        category === 'pothole' || category === 'waterlogging' || category === 'streetlight'
          ? 0.28
          : 0.16;
      const isHighway = i % 6 === 5 || rand() < highwayRate * 0.45 ? 1 : 0;

      let areaSqm = 1.0;
      let depthCm = 4.0;
      let waterPresence = 15;
      let structuralDamage = 35;
      let publicSafetyRisk = 35;
      let trafficExposure = round(
        clamp(18 + rand() * 64 + isHighway * 16 + normalNoise(rand, 6), 8, 98),
        0,
      );

      let severityRaw = 40;
      let costRaw = 2500;
      let slaRaw = 24;

      if (category === 'garbage_dump') {
        // Sweeping, municipal tipper auto / mini-truck loading & disposal (₹400 – ₹4,500)
        areaSqm = 0.8 + rand() * 3.5 + intensity * 6.5; // 0.8 – 10.8 m²
        depthCm = 6 + rand() * 14 + intensity * 22; // 6 – 42 cm pile height
        waterPresence = rand() * 45;
        // Garbage does NOT normally damage road structure (typically 2 – 28/100)
        structuralDamage = round(clamp(3 + rand() * 14 + intensity * 12 + normalNoise(rand, 3), 0, 32), 0);
        publicSafetyRisk = round(
          clamp(12 + intensity * 40 + isHighway * 8 + (waterPresence / 100) * 8 + normalNoise(rand, 5), 8, 72),
          0,
        );

        severityRaw =
          8.5 +
          1.45 * areaSqm +
          0.22 * depthCm +
          0.16 * structuralDamage +
          0.32 * publicSafetyRisk +
          0.1 * trafficExposure +
          4.0 * isHighway +
          0.08 * waterPresence +
          normalNoise(rand, 2.1);

        costRaw =
          250 +
          120 * areaSqm +
          14 * depthCm +
          6 * structuralDamage +
          5 * publicSafetyRisk +
          3 * trafficExposure +
          350 * isHighway +
          4 * waterPresence +
          normalNoise(rand, 110);

        // Swachhata-MoHUA target: urgent overflowing dumps in 6–10 hrs, small heaps in 16–24 hrs
        slaRaw =
          27.5 -
          0.18 * publicSafetyRisk -
          0.07 * trafficExposure -
          0.42 * areaSqm -
          0.06 * depthCm -
          0.03 * structuralDamage -
          2.8 * isHighway -
          0.03 * waterPresence +
          normalNoise(rand, 1.1);
      } else if (category === 'water_leak') {
        // PVC/GI/HDPE supply pipe clamp, joint replacement & minor excavation (₹900 – ₹9,500)
        areaSqm = 0.5 + rand() * 2.5 + intensity * 6.2; // 0.5 – 9.2 m² wet/excavation zone
        depthCm = 1.5 + rand() * 5.0 + intensity * 10.0; // 1.5 – 16.5 cm
        waterPresence = 55 + rand() * 25 + intensity * 20;
        structuralDamage = round(clamp(16 + intensity * 56 + normalNoise(rand, 6), 10, 82), 0);
        publicSafetyRisk = round(
          clamp(16 + intensity * 48 + isHighway * 9 + normalNoise(rand, 6), 10, 82),
          0,
        );

        severityRaw =
          10.0 +
          1.35 * areaSqm +
          0.65 * depthCm +
          0.26 * structuralDamage +
          0.34 * publicSafetyRisk +
          0.12 * trafficExposure +
          5.5 * isHighway +
          0.06 * waterPresence +
          normalNoise(rand, 2.2);

        costRaw =
          420 +
          135 * areaSqm +
          48 * depthCm +
          24 * structuralDamage +
          8 * publicSafetyRisk +
          4 * trafficExposure +
          1400 * isHighway +
          5 * waterPresence +
          normalNoise(rand, 190);

        // Fast turnaround to save potable water & stop asphalt erosion (4 – 24 hrs)
        slaRaw =
          28.0 -
          0.17 * publicSafetyRisk -
          0.09 * structuralDamage -
          0.05 * trafficExposure -
          0.25 * areaSqm -
          0.12 * depthCm -
          3.2 * isHighway -
          0.03 * waterPresence +
          normalNoise(rand, 1.1);
      } else if (category === 'pothole') {
        // Cold-mix / hot-mix bitumen patch repair + tack coat & compaction (₹1,200 – ₹22,000)
        areaSqm = 0.25 + rand() * 1.8 + intensity * 5.2; // 0.25 – 7.25 m²
        depthCm = 3.0 + rand() * 7.5 + intensity * 17.5; // 3 – 28 cm
        waterPresence = rand() < 0.55 ? 25 + rand() * 70 : rand() * 20;
        structuralDamage = round(clamp(18 + intensity * 68 + normalNoise(rand, 6), 12, 95), 0);
        publicSafetyRisk = round(
          clamp(18 + intensity * 62 + isHighway * 10 + (waterPresence / 100) * 7 + normalNoise(rand, 6), 12, 96),
          0,
        );

        severityRaw =
          6.0 +
          1.75 * areaSqm +
          0.62 * depthCm +
          0.28 * structuralDamage +
          0.36 * publicSafetyRisk +
          0.13 * trafficExposure +
          6.8 * isHighway +
          0.06 * waterPresence +
          normalNoise(rand, 2.4);

        costRaw =
          600 +
          820 * areaSqm +
          115 * depthCm +
          30 * structuralDamage +
          8 * publicSafetyRisk +
          5 * trafficExposure +
          2800 * isHighway +
          8 * waterPresence +
          normalNoise(rand, 310);

        // Deep highway craters fixed within 8–18 hrs; shallow lane patches 48–72 hrs
        slaRaw =
          78.0 -
          0.42 * publicSafetyRisk -
          0.22 * structuralDamage -
          0.14 * trafficExposure -
          0.38 * depthCm -
          0.45 * areaSqm -
          11.0 * isHighway -
          0.04 * waterPresence +
          normalNoise(rand, 2.6);
      } else if (category === 'streetlight') {
        // LED luminaire / driver / MCB fix or tilted pole realignment (₹800 – ₹9,500)
        areaSqm = 0.2 + rand() * 0.9 + intensity * 1.4; // 0.2 – 2.5 m²
        depthCm = 1.5 + rand() * 8.0 + intensity * 15.0; // tilt/bracket displacement
        waterPresence = rand() * 35;
        structuralDamage = round(clamp(12 + intensity * 64 + normalNoise(rand, 6), 6, 88), 0);
        publicSafetyRisk = round(
          clamp(15 + intensity * 56 + isHighway * 9 + normalNoise(rand, 6), 10, 88),
          0,
        );

        severityRaw =
          7.5 +
          1.4 * areaSqm +
          0.35 * depthCm +
          0.26 * structuralDamage +
          0.42 * publicSafetyRisk +
          0.14 * trafficExposure +
          6.0 * isHighway +
          0.06 * waterPresence +
          normalNoise(rand, 2.1);

        costRaw =
          650 +
          280 * areaSqm +
          45 * depthCm +
          58 * structuralDamage +
          12 * publicSafetyRisk +
          6 * trafficExposure +
          1550 * isHighway +
          5 * waterPresence +
          normalNoise(rand, 230);

        // Dark busy arterial / leaning pole: 10–18 hrs; residential bulb: 30–48 hrs
        slaRaw =
          54.0 -
          0.28 * publicSafetyRisk -
          0.16 * structuralDamage -
          0.11 * trafficExposure -
          0.2 * depthCm -
          0.4 * areaSqm -
          7.5 * isHighway -
          0.03 * waterPresence +
          normalNoise(rand, 1.8);
      } else if (category === 'waterlogging') {
        // Jetting machine desilting & portable dewatering pump (₹1,000 – ₹8,500)
        areaSqm = 2.0 + rand() * 6.0 + intensity * 14.0; // 2 – 22 m² puddle spread
        depthCm = 3.0 + rand() * 8.0 + intensity * 20.0; // 3 – 31 cm standing water
        waterPresence = 72 + rand() * 28;
        structuralDamage = round(clamp(8 + intensity * 38 + normalNoise(rand, 5), 4, 58), 0);
        publicSafetyRisk = round(
          clamp(18 + intensity * 56 + isHighway * 9 + normalNoise(rand, 6), 12, 88),
          0,
        );

        severityRaw =
          9.0 +
          0.75 * areaSqm +
          0.62 * depthCm +
          0.18 * structuralDamage +
          0.38 * publicSafetyRisk +
          0.14 * trafficExposure +
          6.2 * isHighway +
          0.07 * waterPresence +
          normalNoise(rand, 2.2);

        costRaw =
          780 +
          115 * areaSqm +
          68 * depthCm +
          24 * structuralDamage +
          10 * publicSafetyRisk +
          6 * trafficExposure +
          1400 * isHighway +
          10 * waterPresence +
          normalNoise(rand, 240);

        // Emergency pumping on flooded roads: 3–8 hrs; minor side pooling: 14–22 hrs
        slaRaw =
          27.0 -
          0.15 * publicSafetyRisk -
          0.18 * depthCm -
          0.06 * trafficExposure -
          0.12 * areaSqm -
          0.04 * structuralDamage -
          3.4 * isHighway -
          0.02 * waterPresence +
          normalNoise(rand, 1.0);
      } else if (category === 'electrical_hazard') {
        // DISCOM emergency crew re-insulation, cutout / sagging wire fix (₹1,000 – ₹9,000)
        areaSqm = 0.2 + rand() * 1.1 + intensity * 2.0; // 0.2 – 3.3 m²
        depthCm = 2.0 + rand() * 7.0 + intensity * 14.0;
        waterPresence = rand() * 55;
        structuralDamage = round(clamp(18 + intensity * 60 + normalNoise(rand, 6), 12, 90), 0);
        publicSafetyRisk = round(
          clamp(48 + intensity * 44 + (waterPresence / 100) * 10 + normalNoise(rand, 5), 42, 98),
          0,
        );

        severityRaw =
          22.0 +
          1.1 * areaSqm +
          0.25 * depthCm +
          0.2 * structuralDamage +
          0.48 * publicSafetyRisk +
          0.1 * trafficExposure +
          4.5 * isHighway +
          0.08 * waterPresence +
          normalNoise(rand, 2.0);

        costRaw =
          850 +
          240 * areaSqm +
          45 * depthCm +
          52 * structuralDamage +
          14 * publicSafetyRisk +
          7 * trafficExposure +
          1500 * isHighway +
          8 * waterPresence +
          normalNoise(rand, 250);

        // Life-safety emergency: 2 – 12 hrs!
        slaRaw =
          15.5 -
          0.095 * publicSafetyRisk -
          0.025 * structuralDamage -
          0.02 * trafficExposure -
          0.02 * waterPresence -
          0.1 * areaSqm -
          0.03 * depthCm -
          1.4 * isHighway +
          normalNoise(rand, 0.55);
      } else {
        // footpath_sign: Paver block relaying, curbstone reset, or signboard repair (₹700 – ₹7,500)
        areaSqm = 0.3 + rand() * 1.6 + intensity * 4.0; // 0.3 – 5.9 m²
        depthCm = 1.0 + rand() * 5.0 + intensity * 10.0; // 1 – 16 cm
        waterPresence = rand() * 25;
        structuralDamage = round(clamp(12 + intensity * 52 + normalNoise(rand, 6), 6, 75), 0);
        publicSafetyRisk = round(
          clamp(10 + intensity * 40 + isHighway * 7 + normalNoise(rand, 5), 6, 65),
          0,
        );

        severityRaw =
          6.0 +
          1.35 * areaSqm +
          0.45 * depthCm +
          0.24 * structuralDamage +
          0.32 * publicSafetyRisk +
          0.11 * trafficExposure +
          4.2 * isHighway +
          0.04 * waterPresence +
          normalNoise(rand, 1.9);

        costRaw =
          550 +
          440 * areaSqm +
          52 * depthCm +
          30 * structuralDamage +
          8 * publicSafetyRisk +
          5 * trafficExposure +
          1200 * isHighway +
          4 * waterPresence +
          normalNoise(rand, 190);

        // Non-emergency civil repair: 18 – 72 hrs
        slaRaw =
          78.0 -
          0.42 * publicSafetyRisk -
          0.22 * structuralDamage -
          0.14 * trafficExposure -
          0.32 * depthCm -
          0.6 * areaSqm -
          8.5 * isHighway -
          0.03 * waterPresence +
          normalNoise(rand, 2.3);
      }

      areaSqm = round(clamp(areaSqm, 0.2, 24.5), 2);
      depthCm = round(clamp(depthCm, 1.0, 44.0), 1);
      waterPresence = round(clamp(waterPresence, 0, 100), 0);

      const bounds = CATEGORY_TARGET_BOUNDS[category];
      const severityScore = round(clamp(severityRaw, bounds.severity[0], bounds.severity[1]), 1);
      const repairCostInr =
        Math.round(clamp(costRaw, bounds.costInr[0], bounds.costInr[1]) / 50) * 50;
      const slaHours = round(clamp(slaRaw, bounds.slaHours[0], bounds.slaHours[1]), 1);

      rows.push({
        id: `CAL-${String(rowIndex).padStart(3, '0')}`,
        category,
        areaSqm,
        depthCm,
        structuralDamage,
        publicSafetyRisk,
        trafficExposure,
        isHighway,
        waterPresence,
        severityScore,
        repairCostInr,
        slaHours,
        source: 'calibrated',
      });
      rowIndex += 1;
    }
  }

  return rows;
}

export const CALIBRATED_DATASET: DatasetRow[] = buildCalibratedDataset();

export function datasetToCsv(rows: DatasetRow[]): string {
  const headers = [
    'id',
    'category',
    'area_sqm',
    'depth_cm',
    'structural_damage',
    'public_safety_risk',
    'traffic_exposure',
    'is_highway',
    'water_presence_pct',
    'severity_score',
    'repair_cost_inr',
    'sla_hours',
    'source',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.category,
        r.areaSqm,
        r.depthCm,
        r.structuralDamage,
        r.publicSafetyRisk,
        r.trafficExposure,
        r.isHighway,
        r.waterPresence,
        r.severityScore,
        r.repairCostInr,
        r.slaHours,
        r.source,
      ].join(','),
    );
  }
  return lines.join('\n');
}
