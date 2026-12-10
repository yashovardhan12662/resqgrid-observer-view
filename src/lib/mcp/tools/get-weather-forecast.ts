import { getWeatherForecast } from "../../resq/tools/disaster";
import { mcpTool } from "../adapter";

export default mcpTool(getWeatherForecast);
