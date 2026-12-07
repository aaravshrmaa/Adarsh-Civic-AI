import type {
  DefectCategory,
  DepartmentRouting,
  HelplineEntry,
  RoadContext,
  SeverityTier,
} from './types.ts';

/**
 * Verified Indian National Civic & Emergency Helplines
 * Hardcoded deterministically on server & client so the AI model
 * can NEVER hallucinate an incorrect emergency phone number.
 */
export const INDIA_VERIFIED_HELPLINES: Record<string, HelplineEntry> = {
  ERSS_112: {
    number: '112',
    label: 'National Emergency (ERSS)',
    scope: 'Pan-India unified Police, Fire & Rescue emergency response',
    urgent: true,
  },
  NHAI_1033: {
    number: '1033',
    label: 'NHAI Highway Helpline',
    scope: '24x7 National Highways road defects, potholes & obstacles',
    urgent: true,
  },
  POWER_1912: {
    number: '1912',
    label: 'Electricity Fault Helpline',
    scope: 'National/State DISCOM power outage, pole & line faults',
    urgent: true,
  },
  SWACHHATA_1969: {
    number: '1969',
    label: 'Swachhata Helpline (MoHUA)',
    scope: 'Swachh Bharat Mission (Urban) waste & sanitation complaints',
    urgent: false,
  },
  FIRE_101: {
    number: '101',
    label: 'Fire & Rescue Helpline',
    scope: 'Immediate fire, sparking transformer or collapse rescue',
    urgent: true,
  },
  AMBULANCE_108: {
    number: '108',
    label: 'Emergency Ambulance',
    scope: 'Emergency medical & disaster response service',
    urgent: true,
  },
  DISASTER_1077: {
    number: '1077',
    label: 'District Disaster Control Room',
    scope: 'Severe flooding, monsoon waterlogging & structural hazards',
    urgent: false,
  },
};

export function mapScoreToSeverityTier(score: number): SeverityTier {
  if (score >= 78) return 'Critical';
  if (score >= 56) return 'High';
  if (score >= 32) return 'Moderate';
  return 'Low';
}

export function getDepartmentRouting(
  category: DefectCategory,
  roadContext: RoadContext,
  severityTier: SeverityTier,
): DepartmentRouting {
  const isCritical = severityTier === 'Critical';

  // Highway override for road-corridor defects
  if (
    roadContext === 'highway' &&
    (category === 'pothole' ||
      category === 'waterlogging' ||
      category === 'footpath_sign' ||
      category === 'streetlight')
  ) {
    const helplines: HelplineEntry[] = [INDIA_VERIFIED_HELPLINES.NHAI_1033];
    if (isCritical) {
      helplines.push(INDIA_VERIFIED_HELPLINES.ERSS_112, INDIA_VERIFIED_HELPLINES.AMBULANCE_108);
    } else {
      helplines.push(INDIA_VERIFIED_HELPLINES.ERSS_112);
    }
    return {
      name: 'National Highways Authority of India (NHAI)',
      shortName: 'NHAI Highway Maintenance',
      jurisdiction: 'National Highway Corridor (MoRTH)',
      portalName: 'CPGRAMS / Rajmargyatra',
      portalUrl: 'https://pgportal.gov.in/',
      helplines,
    };
  }

  switch (category) {
    case 'pothole':
      return {
        name: 'Public Works Department (PWD) / Municipal Roads Wing',
        shortName: 'PWD / Municipal Roads',
        jurisdiction: 'State PWD or Local Nagar Nigam',
        portalName: 'CPGRAMS Grievance Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: isCritical
          ? [INDIA_VERIFIED_HELPLINES.ERSS_112, INDIA_VERIFIED_HELPLINES.NHAI_1033]
          : [INDIA_VERIFIED_HELPLINES.ERSS_112, INDIA_VERIFIED_HELPLINES.NHAI_1033],
      };

    case 'water_leak':
      return {
        name: 'Municipal Water Supply & Jal Board',
        shortName: 'Jal Board / Water Dept',
        jurisdiction: 'Urban Local Body Water Works',
        portalName: 'CPGRAMS / State Jal Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: isCritical
          ? [INDIA_VERIFIED_HELPLINES.DISASTER_1077, INDIA_VERIFIED_HELPLINES.ERSS_112]
          : [INDIA_VERIFIED_HELPLINES.SWACHHATA_1969, INDIA_VERIFIED_HELPLINES.DISASTER_1077],
      };

    case 'garbage_dump':
      return {
        name: 'Municipal Solid Waste & Sanitation Department',
        shortName: 'Sanitation / Nagar Nigam',
        jurisdiction: 'Swachh Bharat Mission (Urban — MoHUA)',
        portalName: 'Swachhata-MoHUA Portal',
        portalUrl: 'https://sbmurban.org/',
        helplines: [
          INDIA_VERIFIED_HELPLINES.SWACHHATA_1969,
          ...(isCritical ? [INDIA_VERIFIED_HELPLINES.ERSS_112] : []),
        ],
      };

    case 'streetlight':
      return {
        name: 'Municipal Electrical Wing / State DISCOM',
        shortName: 'DISCOM / Streetlight Dept',
        jurisdiction: 'Urban Lighting & Power Utility',
        portalName: 'CPGRAMS / State DISCOM Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: isCritical
          ? [
              INDIA_VERIFIED_HELPLINES.POWER_1912,
              INDIA_VERIFIED_HELPLINES.ERSS_112,
              INDIA_VERIFIED_HELPLINES.FIRE_101,
            ]
          : [INDIA_VERIFIED_HELPLINES.POWER_1912, INDIA_VERIFIED_HELPLINES.ERSS_112],
      };

    case 'electrical_hazard':
      return {
        name: 'State Electricity Distribution Company (DISCOM)',
        shortName: 'State DISCOM Emergency',
        jurisdiction: 'Power Supply & High-Tension Safety',
        portalName: 'CPGRAMS / State DISCOM Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: [
          INDIA_VERIFIED_HELPLINES.POWER_1912,
          INDIA_VERIFIED_HELPLINES.FIRE_101,
          INDIA_VERIFIED_HELPLINES.ERSS_112,
        ],
      };

    case 'waterlogging':
      return {
        name: 'Stormwater Drainage & Municipal Engineering Cell',
        shortName: 'Drainage / Flood Control',
        jurisdiction: 'Local Municipal Corporation',
        portalName: 'Swachhata-MoHUA / CPGRAMS',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: [
          INDIA_VERIFIED_HELPLINES.DISASTER_1077,
          INDIA_VERIFIED_HELPLINES.SWACHHATA_1969,
          ...(isCritical ? [INDIA_VERIFIED_HELPLINES.ERSS_112] : []),
        ],
      };

    case 'footpath_sign':
      return {
        name: 'Municipal Civil Works & Traffic Engineering Cell',
        shortName: 'Municipal Civil Works',
        jurisdiction: 'Urban Local Body / Traffic Police',
        portalName: 'CPGRAMS Grievance Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: [
          INDIA_VERIFIED_HELPLINES.ERSS_112,
          INDIA_VERIFIED_HELPLINES.SWACHHATA_1969,
        ],
      };

    default:
      return {
        name: 'General Civic Verification Desk',
        shortName: 'No Routing Required',
        jurisdiction: 'Citizen Self-Check',
        portalName: 'CPGRAMS Portal',
        portalUrl: 'https://pgportal.gov.in/',
        helplines: [INDIA_VERIFIED_HELPLINES.ERSS_112],
      };
  }
}

export function getSeverityColor(tier: SeverityTier): string {
  switch (tier) {
    case 'Critical':
      return '#DC2626';
    case 'High':
      return '#EA580C';
    case 'Moderate':
      return '#D97706';
    case 'Low':
      return '#16A34A';
  }
}
