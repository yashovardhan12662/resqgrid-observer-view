export interface ProductSpec {
  id: string;
  name: string;
  category: string;
  unit: string;
  per_person_per_day: number;
  per_person_once: number;
}

export interface DemandLine {
  product_id: string;
  resource_name: string;
  category: string;
  required_quantity: number;
  unit: string;
  priority: "critical" | "high" | "medium" | "low";
  calculation_method: string;
}

const CATEGORY_PRIORITY: Record<string, DemandLine["priority"]> = {
  water: "critical",
  medicine: "critical",
  food: "high",
  shelter: "medium",
  hygiene: "low",
  equipment: "low",
};

/** Requirement = people x daily ration x days, plus one-off items per person. */
export function calculateDemand(
  products: readonly ProductSpec[],
  population: number,
  days: number,
  categories?: readonly string[],
): DemandLine[] {
  const people = Math.max(0, Math.floor(population));
  const duration = Math.max(1, Math.floor(days));
  return products
    .filter((p) => !categories || categories.length === 0 || categories.includes(p.category))
    .map((p) => {
      const daily = Number(p.per_person_per_day);
      const once = Number(p.per_person_once);
      const quantity = Math.ceil(people * daily * duration + people * once);
      const parts: string[] = [];
      if (daily > 0) parts.push(`${people} people x ${daily} ${p.unit}/person/day x ${duration} day(s)`);
      if (once > 0) parts.push(`${people} people x ${once} ${p.unit}/person (one-off)`);
      return {
        product_id: p.id,
        resource_name: p.name,
        category: p.category,
        required_quantity: quantity,
        unit: p.unit,
        priority: CATEGORY_PRIORITY[p.category] ?? "medium",
        calculation_method: parts.join(" + ") || "no planning ration configured",
      };
    })
    .filter((line) => line.required_quantity > 0);
}

export interface ForecastInput {
  products: readonly ProductSpec[];
  population: number;
  days: number;
  /** Daily change in sheltered population, e.g. 0.05 = +5% per day. */
  dailyGrowthRate: number;
  /** Observed consumption per product per day, when available. */
  historicalDailyConsumption?: Readonly<Record<string, number>>;
  /** Stock on hand per product. */
  available?: Readonly<Record<string, number>>;
}

export interface ForecastResult {
  forecasted_demand: { product_id: string; resource_name: string; unit: string; quantity: number; per_day: number[] }[];
  resource_shortages: { product_id: string; resource_name: string; unit: string; shortfall: number; runs_out_on_day: number | null }[];
  confidence_score: number;
  assumptions: string[];
  data_limitations: string[];
}

export function forecastDemand(input: ForecastInput): ForecastResult {
  const days = Math.max(1, Math.floor(input.days));
  const hasHistory = Boolean(input.historicalDailyConsumption && Object.keys(input.historicalDailyConsumption).length > 0);
  const demand: ForecastResult["forecasted_demand"] = [];
  const shortages: ForecastResult["resource_shortages"] = [];
  for (const p of input.products) {
    const perDay: number[] = [];
    let total = 0;
    let runsOut: number | null = null;
    const stock = input.available?.[p.id];
    for (let day = 0; day < days; day += 1) {
      const people = input.population * (1 + input.dailyGrowthRate) ** day;
      const ration = people * Number(p.per_person_per_day) + (day === 0 ? people * Number(p.per_person_once) : 0);
      const observed = input.historicalDailyConsumption?.[p.id];
      // With history, blend the planning ration with observed use, scaled by population change.
      const value = observed === undefined ? ration : 0.5 * ration + 0.5 * observed * (1 + input.dailyGrowthRate) ** day;
      perDay.push(Math.ceil(value));
      total += value;
      if (stock !== undefined && runsOut === null && total > stock) runsOut = day + 1;
    }
    const quantity = Math.ceil(total);
    if (quantity === 0) continue;
    demand.push({ product_id: p.id, resource_name: p.name, unit: p.unit, quantity, per_day: perDay });
    if (stock !== undefined && quantity > stock) {
      shortages.push({ product_id: p.id, resource_name: p.name, unit: p.unit, shortfall: Math.ceil(quantity - stock), runs_out_on_day: runsOut });
    }
  }
  const confidence = Math.max(0.2, Math.min(0.9, (hasHistory ? 0.7 : 0.5) - 0.03 * (days - 1)));
  return {
    forecasted_demand: demand,
    resource_shortages: shortages,
    confidence_score: Number(confidence.toFixed(2)),
    assumptions: [
      `Population starts at ${Math.round(input.population)} and changes ${(input.dailyGrowthRate * 100).toFixed(1)}% per day.`,
      "Daily rations follow the planning ration configured per product; one-off items are issued on day 1.",
      hasHistory ? "Observed consumption is blended 50/50 with the planning ration." : "No consumption history was supplied; planning rations are used alone.",
    ],
    data_limitations: [
      "Population figures are estimates and are not verified head counts.",
      "Confidence falls with the forecast horizon; treat days beyond 3 as indicative only.",
      "Stock on hand reflects the last recorded inventory, which may lag physical stock.",
    ],
  };
}
