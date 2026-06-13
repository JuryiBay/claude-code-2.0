import type { Config } from '../config';
import type { Guard } from '../permissions/guard';
import { OllamaClient, type OllamaMessage } from '../api/ollama';
import { toApiTools, runTool } from '../tools/registry';
import type { ToolContext } from '../tools/types';
import { buildSystemPrompt } from './systemPrompt';
import * as render from '../ui/render';

/** Conversation state for a single REPL session. */
export interface Session {
  messages: OllamaMessage[];
}

export function createSession(): Session {
  return { messages: [] };
}

/** Safety cap on tool round-trips within a single user turn. */
const MAX_STEPS = 50;

/**
 * Run one user turn to completion: call the model, execute any tools it
 * requests, feed the results back, and repeat until it produces a final
 * answer with no further tool calls.
 */
export async function runTurn(
  client: OllamaClient,
  config: Config,
  guard: Guard,
  session: Session,
  userInput: string,
): Promise<void> {
  session.messages.push({ role: 'user', content: userInput });

  const system: OllamaMessage = { role: 'system', content: buildSystemPrompt(config) };
  const tools = toApiTools();
  const ctx: ToolContext = {
    cwd: config.cwd,
    requireApproval: (req) => guard.requireApproval(req),
  };

  for (let step = 0; step < MAX_STEPS; step++) {
    let printedText = false;
    let streamed = ''; // mirror of what the user saw, for crash recovery
    render.startSpinner('thinking');

    let result;
    try {
      result = await client.chat({
        model: config.model,
        messages: [system, ...session.messages],
        tools,
        temperature: config.temperature,
        numCtx: config.numCtx,
        onText: (delta) => {
          if (!printedText) {
            render.stopSpinner();
            render.assistantStart();
            printedText = true;
          }
          streamed += delta;
          render.assistantText(delta);
        },
      });
    } catch (err) {
      render.stopSpinner();
      if (printedText) render.assistantEnd();
      // Record whatever the user already saw so history matches the screen.
      if (streamed.trim()) {
        session.messages.push({ role: 'assistant', content: streamed });
      }
      render.error((err as Error).message);
      return;
    }

    render.stopSpinner();
    if (printedText) {
      render.assistantEnd();
    } else if (result.content.trim()) {
      // Some servers buffer text instead of streaming it — print it now.
      render.assistantStart();
      render.assistantText(result.content);
      render.assistantEnd();
    }

    session.messages.push({
      role: 'assistant',
      content: result.content,
      tool_calls: result.toolCalls.length > 0 ? result.toolCalls : undefined,
    });

    if (result.doneReason === 'length') {
      render.warn('(response was cut off by the context/length limit — try /clear or a larger CC2_NUM_CTX)');
    }

    if (result.toolCalls.length === 0) {
      // Nothing printed and no answer: surface thinking if we have it, else say so.
      if (!printedText && !result.content.trim()) {
        if (result.thinking.trim()) {
          render.info('(the model produced reasoning but no final answer; showing its reasoning)');
          render.assistantStart();
          render.assistantText(result.thinking.trim());
          render.assistantEnd();
        } else {
          render.warn('(the model returned an empty response)');
        }
      }
      return; // model is done with this turn
    }

    for (const call of result.toolCalls) {
      const name = call.function.name;
      const input = call.function.arguments ?? {};
      render.toolCall(name, summarize(name, input));
      if (call.argsError) {
        // Don't run a tool with truncated/garbage arguments — tell the model.
        const msg = `Tool call rejected: ${call.argsError}`;
        render.toolOutput(msg, true);
        session.messages.push({ role: 'tool', tool_name: name, content: msg });
        continue;
      }
      const toolResult = await runTool(name, input, ctx);
      render.toolOutput(toolResult.content, toolResult.isError);
      session.messages.push({ role: 'tool', tool_name: name, content: toolResult.content });
    }
  }

  render.warn('(stopped: reached the tool-iteration limit for one turn)');
}

/** Produce a short, human-friendly summary of a tool call's arguments. */
function summarize(name: string, input: Record<string, unknown>): string {
  const o = input ?? {};
  switch (name) {
    case 'run_command':
      return truncate(String(o.command ?? ''), 80);
    case 'grep':
      return String(o.pattern ?? '');
    case 'read_file':
    case 'write_file':
    case 'edit_file':
    case 'list_dir':
      return String(o.path ?? '');
    case 'glob':
      return String(o.pattern ?? '');
    default:
      return truncate(JSON.stringify(o), 80);
  }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '…' : s;
}
