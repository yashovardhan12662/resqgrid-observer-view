import { optimizeVehicleAssignment } from "../../resq/tools/planning";
import { mcpTool } from "../adapter";

export default mcpTool(optimizeVehicleAssignment);
