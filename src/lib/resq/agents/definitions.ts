/** The seven specialised agents. Safe to import in the browser. */
export interface AgentDefinition {
  key: string;
  name: string;
  role: string;
  responsibilities: string[];
  tools: string[];
}

export const AGENTS: readonly AgentDefinition[] = [
  {
    key: "disaster_intelligence",
    name: "Disaster Intelligence Agent",
    role: "Detects and assesses the emergency",
    responsibilities: ["Monitor weather alerts", "Assess disaster severity", "Identify affected regions"],
    tools: ["get_disaster_status", "get_weather_alerts", "get_weather_forecast", "get_affected_areas", "assess_disaster_risk"],
  },
  {
    key: "demand_forecasting",
    name: "Demand Forecasting Agent",
    role: "Works out what each camp needs",
    responsibilities: ["Calculate food, water and medicine needs", "Forecast future shortages", "Prioritise relief camps"],
    tools: ["calculate_resource_demand", "forecast_future_demand", "check_inventory"],
  },
  {
    key: "supplier_discovery",
    name: "Supplier Discovery Agent",
    role: "Finds who can cover the shortages",
    responsibilities: ["Search nearby suppliers", "Compare availability, price and reliability", "Recommend procurement options"],
    tools: ["find_suppliers", "compare_suppliers", "get_supplier_details", "check_inventory"],
  },
  {
    key: "resource_allocation",
    name: "Resource Allocation Agent",
    role: "Distributes available stock fairly",
    responsibilities: ["Optimise distribution across camps", "Respect vehicle capacity", "Test what-if scenarios"],
    tools: ["optimize_resource_allocation", "optimize_vehicle_assignment", "simulate_relief_scenario", "reserve_inventory"],
  },
  {
    key: "route_optimization",
    name: "Route Optimization Agent",
    role: "Plans routes around known hazards",
    responsibilities: ["Find feasible routes", "Flag reported closures", "Estimate arrival times"],
    tools: ["find_safe_routes", "recalculate_route", "get_vehicle_locations"],
  },
  {
    key: "logistics_coordinator",
    name: "Logistics Coordinator Agent",
    role: "Prepares orders and dispatches after approval",
    responsibilities: ["Consolidate the other agents' results", "Create proposed relief orders", "Request human approval", "Dispatch only approved orders"],
    tools: ["create_relief_order", "request_order_approval", "execute_approved_order", "assign_vehicle"],
  },
  {
    key: "monitoring",
    name: "Monitoring and Communication Agent",
    role: "Tracks deliveries and triggers replanning",
    responsibilities: ["Track deliveries and vehicles", "Detect delayed or blocked deliveries", "Replan routes around new closures"],
    tools: ["track_delivery", "report_delivery_incident", "confirm_delivery", "get_vehicle_locations"],
  },
];

export interface WorkflowStep {
  agent: string;
  label: string;
  /** The run pauses for the emergency manager before this step. */
  needsApproval?: boolean;
}

export const FULL_WORKFLOW: readonly WorkflowStep[] = [
  { agent: "disaster_intelligence", label: "Assess the emergency" },
  { agent: "demand_forecasting", label: "Estimate demand and shortages" },
  { agent: "supplier_discovery", label: "Find suppliers for shortages" },
  { agent: "resource_allocation", label: "Allocate stock and vehicles" },
  { agent: "route_optimization", label: "Plan route candidates" },
  { agent: "logistics_coordinator", label: "Prepare orders and request approval" },
  { agent: "logistics_coordinator", label: "Dispatch approved orders", needsApproval: true },
  { agent: "monitoring", label: "Track deliveries and replan" },
];

export const MONITOR_WORKFLOW: readonly WorkflowStep[] = [{ agent: "monitoring", label: "Track deliveries and replan" }];

export function workflowSteps(mode: string): readonly WorkflowStep[] {
  return mode === "monitor" ? MONITOR_WORKFLOW : FULL_WORKFLOW;
}

export function agentName(key: string): string {
  return AGENTS.find((a) => a.key === key)?.name ?? key;
}
