import { optimizeResourceAllocation } from "../../resq/tools/planning";
import { mcpTool } from "../adapter";

export default mcpTool(optimizeResourceAllocation);
