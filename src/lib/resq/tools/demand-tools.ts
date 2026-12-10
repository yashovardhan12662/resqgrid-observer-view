import { z } from "zod";
import { calculateDemand, forecastDemand } from "../demand";
import { loadProducts } from "./context";
import { ToolFailure, found, tool, unwrap, zId } from "./types";

const categories = ["water", "food", "medicine", "shelter", "hygiene", "equipment"] as const;

export const calculateResourceDemand = tool({
  name: "calculate_resource_demand",
  title: "Calculate resource demand",
  category: "Demand forecasting",
  description: "Calculate the supplies a relief camp needs for a number of days from its population and the planning ration of each resource. Shows the calculation for every line.",
  input: {
    camp_id: zId,
    affected_population: z.number().int().min(1).max(10_000_000).optional().describe("Overrides the camp's recorded population."),
    emergency_duration_days: z.number().int().min(1).max(60),
    resource_categories: z.array(z.enum(categories)).optional(),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const camp = found(await db.from("relief_camps").select("*").eq("id", input.camp_id).maybeSingle(), "Relief camp");
    const products = await loadProducts(db);
    const population = input.affected_population ?? camp.population;
    const lines = calculateDemand(products, population, input.emergency_duration_days, input.resource_categories);
    return {
      camp_id: camp.id,
      camp_name: camp.name,
      population_used: population,
      emergency_duration_days: input.emergency_duration_days,
      requirements: lines,
      assumptions: [
        "Rations are planning figures per person configured for each resource, not measured consumption.",
        input.affected_population ? "Population was supplied by the caller." : "Population is the camp's last recorded head count and may be out of date.",
      ],
      data_limitations: ["No allowance is made for special needs groups, spoilage or losses in transit."],
    };
  },
});

export const forecastFutureDemand = tool({
  name: "forecast_future_demand",
  title: "Forecast future demand",
  category: "Demand forecasting",
  description: "Estimate future resource demand for an affected area over several days, and the shortages against warehouse stock. Always returns its assumptions and data limitations.",
  input: {
    area_id: zId,
    forecast_days: z.number().int().min(1).max(30),
    population_estimate: z.number().int().min(1).max(10_000_000).optional().describe("People needing relief. Defaults to the population of camps serving the area."),
    daily_growth_rate: z.number().min(-0.5).max(1).optional().describe("Daily change in people needing relief, e.g. 0.05 for +5% a day. Defaults to 0.03."),
    historical_consumption: z.record(z.string(), z.number().min(0)).optional().describe("Observed daily consumption keyed by product id."),
  },
  readOnly: true,
  handler: async ({ db }, input) => {
    const area = found(await db.from("affected_areas").select("*").eq("id", input.area_id).maybeSingle(), "Affected area");
    const [products, camps, inventory] = await Promise.all([
      loadProducts(db),
      db.from("relief_camps").select("population, area_id").eq("disaster_id", area.disaster_id).then(unwrap),
      db.from("inventory").select("product_id, quantity, reserved_quantity").not("warehouse_id", "is", null).then(unwrap),
    ]);
    const campPopulation = camps.filter((c) => c.area_id === area.id).reduce((s, c) => s + c.population, 0);
    const population = input.population_estimate ?? (campPopulation > 0 ? campPopulation : Math.round(area.population * 0.15));
    if (population <= 0) throw new ToolFailure("No population estimate is available for this area.");
    const available: Record<string, number> = {};
    for (const i of inventory) available[i.product_id] = (available[i.product_id] ?? 0) + Math.max(0, i.quantity - i.reserved_quantity);
    const result = forecastDemand({
      products,
      population,
      days: input.forecast_days,
      dailyGrowthRate: input.daily_growth_rate ?? 0.03,
      ...(input.historical_consumption ? { historicalDailyConsumption: input.historical_consumption } : {}),
      available,
    });
    return {
      area_id: area.id,
      area_name: area.name,
      population_used: population,
      ...result,
      assumptions: [
        ...result.assumptions,
        input.population_estimate ? "Population was supplied by the caller." : campPopulation > 0 ? "Population is the head count of camps serving this area." : "No camp serves this area; 15% of the area's residents are assumed to need relief.",
        "Shortages compare against unreserved stock in all warehouses, which other areas also draw on.",
      ],
    };
  },
});
