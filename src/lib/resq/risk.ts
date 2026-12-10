export interface RiskInput {
  /** Forecast rainfall over the next 24 hours, in millimetres. Null when weather data is unavailable. */
  rainfall24hMm: number | null;
  maxWindKmh: number | null;
  exposedPopulation: number;
  activeRoadClosures: number;
  openIncidents: number;
  criticalAreas: number;
  totalAreas: number;
}

export interface RiskAssessment {
  risk_score: number;
  severity: "low" | "moderate" | "high" | "critical";
  confidence: number;
  contributing_factors: { factor: string; points: number; detail: string }[];
  recommended_actions: string[];
}

export function severityForScore(score: number): RiskAssessment["severity"] {
  if (score >= 75) return "critical";
  if (score >= 50) return "high";
  if (score >= 25) return "moderate";
  return "low";
}

/** Transparent additive score (0-100): weather 35, exposure 30, access 20, area severity 15. */
export function assessRisk(input: RiskInput): RiskAssessment {
  const factors: RiskAssessment["contributing_factors"] = [];
  let confidence = 0.8;

  if (input.rainfall24hMm === null) {
    confidence -= 0.3;
    factors.push({ factor: "weather", points: 15, detail: "Weather data unavailable; a neutral mid value is assumed." });
  } else {
    const rain = Math.min(25, (input.rainfall24hMm / 100) * 25);
    const wind = Math.min(10, ((input.maxWindKmh ?? 0) / 80) * 10);
    factors.push({ factor: "weather", points: round1(rain + wind), detail: `${input.rainfall24hMm.toFixed(1)} mm rain forecast in 24h, wind up to ${(input.maxWindKmh ?? 0).toFixed(0)} km/h.` });
  }

  const exposure = Math.min(30, (input.exposedPopulation / 50000) * 30);
  factors.push({ factor: "population_exposure", points: round1(exposure), detail: `${input.exposedPopulation} people in affected areas (estimate).` });

  const access = Math.min(20, input.activeRoadClosures * 6 + input.openIncidents * 4);
  factors.push({ factor: "infrastructure_access", points: round1(access), detail: `${input.activeRoadClosures} reported road closure(s), ${input.openIncidents} open delivery incident(s).` });

  const areaShare = input.totalAreas > 0 ? input.criticalAreas / input.totalAreas : 0;
  if (input.totalAreas === 0) confidence -= 0.15;
  factors.push({ factor: "area_severity", points: round1(areaShare * 15), detail: `${input.criticalAreas} of ${input.totalAreas} affected areas rated critical.` });

  const score = Math.round(Math.min(100, factors.reduce((sum, f) => sum + f.points, 0)));
  const severity = severityForScore(score);
  const actions: string[] = [];
  if (severity === "critical" || severity === "high") actions.push("Prioritise water and medicine deliveries to the highest-priority camps.");
  if (input.activeRoadClosures > 0) actions.push("Verify reported road closures on the ground before committing routes.");
  if (input.rainfall24hMm !== null && input.rainfall24hMm >= 50) actions.push("Expect worsening access; pre-position stock near camps while roads are open.");
  if (input.openIncidents > 0) actions.push("Resolve open delivery incidents and replan the affected routes.");
  if (actions.length === 0) actions.push("Continue monitoring; no immediate escalation indicated.");

  return { risk_score: score, severity, confidence: Number(Math.max(0.2, confidence).toFixed(2)), contributing_factors: factors, recommended_actions: actions };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
