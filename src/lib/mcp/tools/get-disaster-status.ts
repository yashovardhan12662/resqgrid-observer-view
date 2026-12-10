import { getDisasterStatus } from "../../resq/tools/disaster";
import { mcpTool } from "../adapter";

export default mcpTool(getDisasterStatus);
