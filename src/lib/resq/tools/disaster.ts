import { z } from "zod";
import { haversineKm } from "../geo";
import { assessRisk } from "../risk";
import { deriveAlerts, fetchForecast, SIMULATED_SCENARIO_RAIN_MM, simulatedScenarioAlert } from "../weather";
import { SIMULATION_NOTICE, ToolFailure, found, tool, unwrap, zId, zPoint } from "./types";

const disasterTypes = ["flood", "earthquake", "cyclone", "wildfire", "supply_disruption", "other"] as const;
const severities = ["low", "moderate", "high", "critical"] as const;

export const getDisasterStatus = tool({
  name: "get_disaster_status",
  title: "Get disaster status",
  category: "Disaster intelligence",
  description: "Retrieve active disasters with severity, affected regions and population. Filter by id, type or region.",
  input: {
    disaster_id: zId.optional().describe("Return only this disaster."),
    disaster_type: z.enum(disasterTypes).optional().describe("Filter by disaster type."),
    region: z.string().max(120).optional().describe("Filter by region name (partial match)."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    let query = db.from("disasters").select("*, affected_areas(name)").order("created_at", { ascending: false });
    if (input.disaster_id) query = query.eq("id", input.disaster_id);
    else query = query.neq("status", "closed");
    if (input.disaster_type) query = query.eq("disaster_type", input.disaster_type);
    if (input.region) query = query.ilike("region", `%${input.region.replace(/[%_]/g, "")}%`);
    const rows = unwrap(await query);
    return {
      disasters: rows.map((d) => ({
        disaster_id: d.id,
        name: d.name,
        disaster_type: d.disaster_type,
        severity: d.severity,
        affected_regions: d.affected_areas.map((a) => a.name),
        affected_population: d.affected_population,
        status: d.status,
        region: d.region,
        location: { lat: d.lat, lng: d.lng },
        source: d.source,
        is_simulated: d.is_simulated,
        last_updated: d.updated_at,
      })),
      notice: SIMULATION_NOTICE,
    };
  },
});

export const registerDisaster = tool({
  name: "register_disaster",
  title: "Register disaster",
  category: "Disaster intelligence",
  description: "Register a new emergency event. Requires a coordinator or manager. Mark it simulated when it is a drill or demonstration.",
  input: {
    disaster_type: z.enum(disasterTypes),
    name: z.string().min(3).max(120).describe("Short name for the event."),
    location: zPoint.extend({ region: z.string().max(120).optional() }),
    severity: z.enum(severities),
    description: z.string().max(2000),
    source: z.string().min(2).max(200).describe("Where the report came from."),
    affected_population: z.number().int().min(0).max(100_000_000).optional(),
    is_simulated: z.boolean().optional().describe("True for drills and demonstrations. Defaults to false."),
  },
  readOnly: false,
  handler: async ({ db, userId }, input) => {
    const row = unwrap(
      await db.from("disasters").insert({
        disaster_type: input.disaster_type,
        name: input.name,
        lat: input.location.lat,
        lng: input.location.lng,
        region: input.location.region ?? "",
        severity: input.severity,
        description: input.description,
        source: input.source,
        affected_population: input.affected_population ?? 0,
        is_simulated: input.is_simulated ?? false,
        created_by: userId,
      }).select("id").single(),
    );
    await db.from("notifications").insert({ event: "disaster.detected", title: `Emergency registered: ${input.name}`, body: input.description.slice(0, 240), severity: input.severity === "critical" || input.severity === "high" ? "critical" : "warning", entity_type: "disaster", entity_id: row.id });
    await db.from("audit_logs").insert({ actor_id: userId, action: "disaster.registered", entity_type: "disaster", entity_id: row.id, details: { source: input.source, severity: input.severity } });
    return { disaster_id: row.id, registration_status: "registered" };
  },
});

export const getAffectedAreas = tool({
  name: "get_affected_areas",
  title: "Get affected areas",
  category: "Disaster intelligence",
  description: "Retrieve the geographical areas affected by a disaster, with population, risk level and the shelters serving each area.",
  input: {
    disaster_id: zId,
    geographic_boundary: z.object({ min_lat: z.number(), max_lat: z.number(), min_lng: z.number(), max_lng: z.number() }).optional().describe("Optional bounding box."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const [areas, camps] = await Promise.all([
      db.from("affected_areas").select("*").eq("disaster_id", input.disaster_id).then(unwrap),
      db.from("relief_camps").select("*").eq("disaster_id", input.disaster_id).then(unwrap),
    ]);
    const box = input.geographic_boundary;
    const inBox = areas.filter((a) => !box || (a.lat >= box.min_lat && a.lat <= box.max_lat && a.lng >= box.min_lng && a.lng <= box.max_lng));
    return {
      affected_areas: inBox.map((a) => ({
        affected_area_id: a.id,
        name: a.name,
        coordinates: { lat: a.lat, lng: a.lng, radius_km: a.radius_km },
        population: a.population,
        risk_level: a.risk_level,
        is_simulated: a.is_simulated,
        accessible_shelters: camps
          .filter((c) => c.status !== "closed")
          .map((c) => ({ camp_id: c.id, name: c.name, distance_km: Number(haversineKm([a.lat, a.lng], [c.lat, c.lng]).toFixed(2)), occupancy: c.population, capacity: c.capacity, status: c.status }))
          .filter((c) => c.distance_km <= 6)
          .toSorted((x, y) => x.distance_km - y.distance_km),
      })),
      notice: "Shelter accessibility is by straight-line distance only and does not confirm that roads are passable.",
    };
  },
});

export const assessDisasterRisk = tool({
  name: "assess_disaster_risk",
  title: "Assess disaster risk",
  category: "Disaster intelligence",
  description: "Calculate a transparent 0-100 risk score for a disaster from the weather forecast, population exposure, reported road closures and open incidents.",
  input: { disaster_id: zId },
  readOnly: true,
  handler: async ({ db }, input) => {
    const disaster = found(await db.from("disasters").select("*").eq("id", input.disaster_id).maybeSingle(), "Disaster");
    const [areas, closures, incidents, forecast] = await Promise.all([
      db.from("affected_areas").select("population, risk_level").eq("disaster_id", disaster.id).then(unwrap),
      db.from("road_closures").select("id").eq("active", true).then(unwrap),
      db.from("delivery_incidents").select("id").eq("status", "open").then(unwrap),
      fetchForecast(disaster.lat, disaster.lng, 24),
    ]);
    const liveRain = forecast.available ? forecast.points.reduce((s, p) => s + p.rainfall, 0) : null;
    const liveWind = forecast.available ? Math.max(0, ...forecast.points.map((p) => p.wind_speed)) : null;
    const rain = disaster.is_simulated ? Math.max(liveRain ?? 0, SIMULATED_SCENARIO_RAIN_MM) : liveRain;
    const assessment = assessRisk({
      rainfall24hMm: rain,
      maxWindKmh: liveWind,
      exposedPopulation: areas.reduce((s, a) => s + a.population, 0) || disaster.affected_population,
      activeRoadClosures: closures.length,
      openIncidents: incidents.length,
      criticalAreas: areas.filter((a) => a.risk_level === "critical").length,
      totalAreas: areas.length,
    });
    return {
      disaster_id: disaster.id,
      ...assessment,
      data_sources: {
        weather: forecast.available ? forecast.source : `unavailable (${forecast.error ?? "unknown error"})`,
        weather_fetched_at: forecast.fetched_at,
        live_rainfall_24h_mm: liveRain,
        simulated_rainfall_applied: disaster.is_simulated ? SIMULATED_SCENARIO_RAIN_MM : null,
      },
      limitations: [
        disaster.is_simulated ? "This disaster is simulated: the rainfall figure comes from the demonstration scenario, not from live weather." : "Rainfall is a forecast, not an observation.",
        "Road closures and incidents are only those reported to this platform.",
      ],
    };
  },
});

export const getWeatherAlerts = tool({
  name: "get_weather_alerts",
  title: "Get weather alerts",
  category: "Weather monitoring",
  description: "Retrieve weather warnings near a location. Alerts are derived from forecast thresholds and are not official warnings; simulated scenario alerts are labelled.",
  input: {
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radius_km: z.number().min(1).max(500).describe("Search radius for simulated scenario alerts."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const [forecast, disasters] = await Promise.all([
      fetchForecast(input.latitude, input.longitude, 24),
      db.from("disasters").select("name, lat, lng, is_simulated, disaster_type, status").eq("status", "active").then(unwrap),
    ]);
    const simulated = disasters
      .filter((d) => d.is_simulated && d.disaster_type === "flood" && haversineKm([d.lat, d.lng], [input.latitude, input.longitude]) <= input.radius_km)
      .map((d) => simulatedScenarioAlert(d.name));
    return {
      alerts: [...deriveAlerts(forecast), ...simulated],
      weather_data_available: forecast.available,
      weather_error: forecast.error ?? null,
      fetched_at: forecast.fetched_at,
    };
  },
});

export const getWeatherForecast = tool({
  name: "get_weather_forecast",
  title: "Get weather forecast",
  category: "Weather monitoring",
  description: "Retrieve the hourly rainfall, temperature and wind forecast for a location from Open-Meteo.",
  input: {
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    forecast_hours: z.number().int().min(1).max(168),
  },
  readOnly: true,
  handler: async (_ctx, input) => {
    const forecast = await fetchForecast(input.latitude, input.longitude, input.forecast_hours);
    if (!forecast.available) throw new ToolFailure(`Weather forecast unavailable: ${forecast.error ?? "unknown error"}`);
    return {
      source: forecast.source,
      fetched_at: forecast.fetched_at,
      units: { rainfall: "mm/h", temperature: "°C", wind_speed: "km/h" },
      total_rainfall_mm: Number(forecast.points.reduce((s, p) => s + p.rainfall, 0).toFixed(1)),
      forecast: forecast.points,
    };
  },
});
