import type { Tool, ToolContext, ToolResult } from './types';
import type { OllamaTool } from '../api/ollama';
import { readFileTool } from './readFile';
import { writeFileTool } from './writeFile';
import { editFileTool } from './editFile';
import { listDirTool } from './listDir';
import { runCommandTool } from './runCommand';
import { grepTool } from './grep';
import { globTool } from './glob';

/** Every tool the agent can use, in a sensible presentation order. */
export const tools: Tool[] = [
  readFileTool,
  listDirTool,
  globTool,
  grepTool,
  editFileTool,
  writeFileTool,
  runCommandTool,
];

/** Convert the registry into the tool schema Ollama expects. */
export function toApiTools(): OllamaTool[] {
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

export function findTool(name: string): Tool | undefined {
  return tools.find((t) => t.name === name);
}

/** Run a tool by name, turning any thrown error into an error result. */
export async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const tool = findTool(name);
  if (!tool) {
    return { content: `Unknown tool "${name}".`, isError: true };
  }
  try {
    return await tool.run(input, ctx);
  } catch (e) {
    return { content: `Error: ${e instanceof Error ? e.message : String(e)}`, isError: true };
  }
}
