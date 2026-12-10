import { forecastFutureDemand } from "../../resq/tools/demand-tools";
import { mcpTool } from "../adapter";

export default mcpTool(forecastFutureDemand);
