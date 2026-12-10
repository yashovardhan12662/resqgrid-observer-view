import { auth, defineMcp } from "@lovable.dev/mcp-js";
import assessDisasterRisk from "./tools/assess-disaster-risk";
import assignVehicle from "./tools/assign-vehicle";
import calculateResourceDemand from "./tools/calculate-resource-demand";
import checkInventory from "./tools/check-inventory";
import compareSuppliers from "./tools/compare-suppliers";
import confirmDelivery from "./tools/confirm-delivery";
import createReliefOrder from "./tools/create-relief-order";
import executeApprovedOrder from "./tools/execute-approved-order";
import findSafeRoutes from "./tools/find-safe-routes";
import findSuppliers from "./tools/find-suppliers";
import forecastFutureDemand from "./tools/forecast-future-demand";
import getAffectedAreas from "./tools/get-affected-areas";
import getDisasterStatus from "./tools/get-disaster-status";
import getPrompt from "./tools/get-prompt";
import getSupplierDetails from "./tools/get-supplier-details";
import getVehicleLocations from "./tools/get-vehicle-locations";
import getWeatherAlerts from "./tools/get-weather-alerts";
import getWeatherForecast from "./tools/get-weather-forecast";
import optimizeResourceAllocation from "./tools/optimize-resource-allocation";
import optimizeVehicleAssignment from "./tools/optimize-vehicle-assignment";
import readResource from "./tools/read-resource";
import recalculateRoute from "./tools/recalculate-route";
import registerDisaster from "./tools/register-disaster";
import reportDeliveryIncident from "./tools/report-delivery-incident";
import requestOrderApproval from "./tools/request-order-approval";
import reserveInventory from "./tools/reserve-inventory";
import simulateReliefScenario from "./tools/simulate-relief-scenario";
import trackDelivery from "./tools/track-delivery";
import updateInventory from "./tools/update-inventory";
import updateVehicleStatus from "./tools/update-vehicle-status";

// Vite inlines the stable project ref; the published SUPABASE_URL may be a proxy.
const projectRef = import.meta.env["VITE_SUPABASE_PROJECT_ID"] ?? "project-ref-unset";

export default defineMcp({
  name: "resqgrid-mcp",
  title: "RESQGRID MCP Server",
  version: "0.1.0",
  instructions:
    "Tools for RESQGRID AI, an emergency response and relief supply coordination platform. Read tools cover disasters, weather, demand, suppliers, inventory, routes, fleet and deliveries. Write tools act as the signed-in user and are limited by that user's role. Relief orders always need approval from an emergency manager before stock is reserved or vehicles are dispatched; approvals are decided by a person in the app and cannot be granted through these tools. No route is certified safe: route results carry known hazards and a confidence figure and need ground verification. Scenario data is simulated unless a record says otherwise. Use read_resource for summaries and get_prompt for reusable task prompts.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [getDisasterStatus, registerDisaster, getAffectedAreas, assessDisasterRisk, getWeatherAlerts, getWeatherForecast, calculateResourceDemand, forecastFutureDemand, findSuppliers, compareSuppliers, getSupplierDetails, checkInventory, reserveInventory, updateInventory, optimizeResourceAllocation, optimizeVehicleAssignment, simulateReliefScenario, findSafeRoutes, recalculateRoute, getVehicleLocations, updateVehicleStatus, assignVehicle, createReliefOrder, requestOrderApproval, executeApprovedOrder, trackDelivery, reportDeliveryIncident, confirmDelivery, readResource, getPrompt],
});
