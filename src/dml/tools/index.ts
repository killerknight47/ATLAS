import { ToolRegistry } from '../registry';
import { fileReadTool, fileWriteTool, fileEditTool, fileSearchTool, dirListTool } from './fileTools';
import { moeGenerateTool, moePlanTool, telemetryReadTool } from './moeTools';
import { echoMemoryTool } from './echoMemoryTool';
import { reportStatusTool, requestHumanInputTool, sendPromptTool } from './commTools';
import { poolStatusTool } from './poolTools';

export function createDefaultRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  for (const tool of [
    fileReadTool,
    fileWriteTool,
    fileEditTool,
    fileSearchTool,
    dirListTool,
    moeGenerateTool,
    moePlanTool,
    echoMemoryTool,
    telemetryReadTool,
    reportStatusTool,
    requestHumanInputTool,
    sendPromptTool,
    poolStatusTool,
  ]) {
    registry.register(tool);
  }
  return registry;
}
