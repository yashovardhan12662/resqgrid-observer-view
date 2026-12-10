import { executeApprovedOrder } from "../../resq/tools/logistics";
import { mcpTool } from "../adapter";

export default mcpTool(executeApprovedOrder);
