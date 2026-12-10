import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveAlerts, fetchForecast, simulatedScenarioAlert, type ForecastResult } from "@/lib/resq/weather";

afterEach(() => {
  vi.unstubAllGlobals();
});

const forecastOf = (hours: { rainfall: number; wind_speed: number }[]): ForecastResult => ({
  available: true,
  source: "test",
  fetched_at: "2026-01-01T00:00:00.000Z",
  points: hours.map((h, i) => ({ forecast_timestamp: `2026-01-01T${String(i % 24).padStart(2, "0")}:00:00Z`, temperature: 25, ...h })),
});
const hourly = (count: number, rainfall: number, wind_speed = 10) => Array.from({ length: count }, () => ({ rainfall, wind_speed }));
const kinds = (f: ForecastResult) => deriveAlerts(f).map((a) => `${a.alert_type}:${a.severity}`);

describe("live weather forecast", () => {
  it("reads hourly values, treats gaps as zero and labels the source as live", async () => {
    const body = { hourly: { time: ["2026-01-01T00:00", "2026-01-01T01:00"], precipitation: [4.5, null], temperature_2m: [24, 23], wind_speed_10m: [null, 30] } };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const forecast = await fetchForecast(17.385, 78.4867, 2);
    expect(forecast.available).toBe(true);
    expect(forecast.source).toBe("Open-Meteo forecast (live)");
    expect(forecast.points).toEqual([
      { forecast_timestamp: "2026-01-01T00:00:00Z", rainfall: 4.5, temperature: 24, wind_speed: 0 },
      { forecast_timestamp: "2026-01-01T01:00:00Z", rainfall: 0, temperature: 23, wind_speed: 30 },
    ]);
  });

  it("asks for between 1 hour and 7 days, whatever is requested", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await fetchForecast(17, 78, 0);
    await fetchForecast(17, 78, 5000);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("forecast_hours=1&");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("forecast_hours=168&");
  });
});

describe("weather alert thresholds", () => {
  it("raises no alert below 20 mm of rain and 60 km/h of wind", () => {
    expect(kinds(forecastOf(hourly(24, 0.8, 59)))).toEqual([]);
  });

  it("steps up from advisory to warning to severe at 20, 50 and 100 mm in 24 hours", () => {
    expect(kinds(forecastOf(hourly(20, 1)))).toEqual(["rainfall:advisory"]);
    expect(kinds(forecastOf(hourly(20, 2.5)))).toEqual(["heavy_rainfall:warning"]);
    expect(kinds(forecastOf(hourly(20, 5)))).toEqual(["extreme_rainfall:severe"]);
  });

  it("warns of wind from 60 km/h and treats 90 km/h as severe, alongside any rain alert", () => {
    expect(kinds(forecastOf(hourly(3, 0, 60)))).toEqual(["high_wind:warning"]);
    expect(kinds(forecastOf(hourly(20, 5, 90)))).toEqual(["extreme_rainfall:severe", "high_wind:severe"]);
  });

  it("counts only the next 24 hours", () => {
    const later = forecastOf([...hourly(24, 0), ...hourly(24, 10, 120)]);
    expect(deriveAlerts(later)).toEqual([]);
  });

  it("says its alerts are derived, not official, and never simulated", () => {
    const [alert] = deriveAlerts(forecastOf(hourly(24, 5)));
    expect(alert?.source).toMatch(/not an official warning/);
    expect(alert?.is_simulated).toBe(false);
    expect(alert?.start_time).toBe("2026-01-01T00:00:00Z");
    expect(alert?.expiry_time).toBe("2026-01-01T23:00:00Z");
  });

  it("raises nothing from an empty or unavailable forecast", () => {
    expect(deriveAlerts(forecastOf([]))).toEqual([]);
    expect(deriveAlerts({ ...forecastOf(hourly(24, 10)), available: false })).toEqual([]);
  });

  it("marks the demonstration alert as simulated and valid for 24 hours", () => {
    const alert = simulatedScenarioAlert("Musi River Flood");
    expect(alert.is_simulated).toBe(true);
    expect(alert.description).toMatch(/not a real weather warning/);
    expect(new Date(alert.expiry_time).getTime() - new Date(alert.start_time).getTime()).toBe(24 * 3600 * 1000);
  });
});
