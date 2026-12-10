import { z } from "zod";

/**
 * Weather adapter. Live data comes from Open-Meteo (no key needed). If the service cannot be
 * reached, callers get `available: false` and must lower their confidence; nothing is invented.
 * Swap the provider by replacing `fetchForecast`.
 */
export interface ForecastPoint {
  forecast_timestamp: string;
  rainfall: number;
  temperature: number;
  wind_speed: number;
}

export interface ForecastResult {
  available: boolean;
  source: string;
  fetched_at: string;
  points: ForecastPoint[];
  error?: string;
}

const openMeteoSchema = z.object({
  hourly: z.object({
    time: z.array(z.string()),
    precipitation: z.array(z.number().nullable()),
    temperature_2m: z.array(z.number().nullable()),
    wind_speed_10m: z.array(z.number().nullable()),
  }),
});

export async function fetchForecast(latitude: number, longitude: number, hours: number): Promise<ForecastResult> {
  const fetchedAt = new Date().toISOString();
  const clamped = Math.min(168, Math.max(1, Math.round(hours)));
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&hourly=precipitation,temperature_2m,wind_speed_10m&forecast_hours=${clamped}&timezone=UTC`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { available: false, source: "Open-Meteo", fetched_at: fetchedAt, points: [], error: `Weather service returned ${res.status}` };
    const parsed = openMeteoSchema.safeParse(await res.json());
    if (!parsed.success) return { available: false, source: "Open-Meteo", fetched_at: fetchedAt, points: [], error: "Weather service returned an unexpected format" };
    const h = parsed.data.hourly;
    const points = h.time.map((t, i) => ({
      forecast_timestamp: `${t}:00Z`,
      rainfall: h.precipitation[i] ?? 0,
      temperature: h.temperature_2m[i] ?? 0,
      wind_speed: h.wind_speed_10m[i] ?? 0,
    }));
    return { available: true, source: "Open-Meteo forecast (live)", fetched_at: fetchedAt, points };
  } catch (error) {
    return { available: false, source: "Open-Meteo", fetched_at: fetchedAt, points: [], error: error instanceof Error ? error.message : "Weather service unreachable" };
  }
}

export interface WeatherAlert {
  alert_type: string;
  severity: "advisory" | "warning" | "severe";
  description: string;
  start_time: string;
  expiry_time: string;
  source: string;
  is_simulated: boolean;
}

/** Threshold-based alerts from a forecast. These are derived indicators, not official warnings. */
export function deriveAlerts(forecast: ForecastResult): WeatherAlert[] {
  if (!forecast.available || forecast.points.length === 0) return [];
  const next24 = forecast.points.slice(0, 24);
  const first = next24[0];
  const last = next24[next24.length - 1];
  if (!first || !last) return [];
  const rain = next24.reduce((sum, p) => sum + p.rainfall, 0);
  const wind = Math.max(...next24.map((p) => p.wind_speed));
  const base = { start_time: first.forecast_timestamp, expiry_time: last.forecast_timestamp, source: "Derived from Open-Meteo forecast thresholds (not an official warning)", is_simulated: false };
  const alerts: WeatherAlert[] = [];
  if (rain >= 100) alerts.push({ ...base, alert_type: "extreme_rainfall", severity: "severe", description: `${rain.toFixed(0)} mm of rain forecast in the next 24 hours.` });
  else if (rain >= 50) alerts.push({ ...base, alert_type: "heavy_rainfall", severity: "warning", description: `${rain.toFixed(0)} mm of rain forecast in the next 24 hours.` });
  else if (rain >= 20) alerts.push({ ...base, alert_type: "rainfall", severity: "advisory", description: `${rain.toFixed(0)} mm of rain forecast in the next 24 hours.` });
  if (wind >= 60) alerts.push({ ...base, alert_type: "high_wind", severity: wind >= 90 ? "severe" : "warning", description: `Wind up to ${wind.toFixed(0)} km/h forecast.` });
  return alerts;
}

/** Rainfall assumed by the demonstration flood scenario, used only for simulated disasters. */
export const SIMULATED_SCENARIO_RAIN_MM = 120;

export function simulatedScenarioAlert(disasterName: string): WeatherAlert {
  const now = new Date();
  return {
    alert_type: "extreme_rainfall",
    severity: "severe",
    description: `SIMULATED for the "${disasterName}" demonstration: ${SIMULATED_SCENARIO_RAIN_MM} mm of rain in 24 hours. This is not a real weather warning.`,
    start_time: now.toISOString(),
    expiry_time: new Date(now.getTime() + 24 * 3600 * 1000).toISOString(),
    source: "RESQGRID simulation",
    is_simulated: true,
  };
}
