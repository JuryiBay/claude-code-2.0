import type { ApprovalRequest } from '../tools/types';
import { confirm } from '../ui/prompt';
import * as ansi from '../ui/ansi';

export type ApprovalMode = 'ask' | 'auto' | 'readonly';

export interface Guard {
  /** Current approval mode (mutable so the user can toggle it at runtime). */
  mode: ApprovalMode;
  /** Decide whether a destructive action may proceed. */
  requireApproval(req: ApprovalRequest): Promise<boolean>;
}

/**
 * Approval policy for side-effecting tools:
 *   - read-only actions always pass
 *   - "auto" approves everything
 *   - "readonly" blocks every destructive action
 *   - "ask" prompts the user per action
 */
export function createGuard(initial: ApprovalMode): Guard {
  const guard: Guard = {
    mode: initial,
    async requireApproval(req: ApprovalRequest): Promise<boolean> {
      if (!req.destructive) return true;
      if (guard.mode === 'auto') return true;
      if (guard.mode === 'readonly') {
        console.log(ansi.yellow(`  ⚠ blocked (read-only mode): ${req.summary}`));
        return false;
      }

      console.log();
      console.log(`  ${ansi.yellow('⚠')} ${ansi.bold(req.tool)}: ${req.summary}`);
      if (req.detail) console.log(ansi.dim(indent(req.detail)));
      return confirm('  Approve?');
    },
  };
  return guard;
}

function indent(s: string): string {
  return s
    .split('\n')
    .map((l) => '    ' + l)
    .join('\n');
}
