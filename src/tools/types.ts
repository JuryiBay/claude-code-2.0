/** A request for the user to approve a side-effecting action. */
export interface ApprovalRequest {
  /** Tool name, e.g. "run_command". */
  tool: string;
  /** One-line human-readable description of what will happen. */
  summary: string;
  /** Optional extra detail (the command line, a diff, etc.). */
  detail?: string;
  /** Whether the action mutates state and therefore needs approval. */
  destructive: boolean;
}

/** Everything a tool needs from the surrounding session. */
export interface ToolContext {
  /** Absolute working directory the agent is sandboxed to. */
  cwd: string;
  /** Ask the user (or the policy) to approve a destructive action. */
  requireApproval(req: ApprovalRequest): Promise<boolean>;
}

/** The result of running a tool, fed back to the model. */
export interface ToolResult {
  /** Text returned to the model. */
  content: string;
  /** True when the result represents a failure. */
  isError?: boolean;
}

/** JSON Schema for a tool's arguments (the subset Ollama needs). */
export interface ToolParameters {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
}

/** A capability the agent can invoke. */
export interface Tool {
  /** Unique, snake_case name. */
  name: string;
  /** Description the model reads to decide when to call the tool. */
  description: string;
  /** JSON Schema describing the arguments. */
  parameters: ToolParameters;
  /** Read-only tools never need approval and are always safe to run. */
  readOnly: boolean;
  /** Execute the tool. Implementations validate `input` themselves. */
  run(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}
