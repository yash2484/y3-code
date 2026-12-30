import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { useEnvironmentQuery } from "../state/query";
import { vcsEnvironment } from "../state/vcs";

/**
 * The lines changed in a worktree since its last commit, or null when there are none. Only
 * uncommitted ones: the total against the base branch would make the server fetch from the remote
 * for every row in view.
 */
export function useUncommittedLines(
  worktree: { readonly environmentId: EnvironmentId; readonly path: string } | null,
) {
  const { data } = useEnvironmentQuery(
    worktree === null
      ? null
      : vcsEnvironment.status({
          environmentId: worktree.environmentId,
          input: { cwd: worktree.path, includeRemote: false },
        }),
  );
  if (worktree === null) return null;
  const { insertions = 0, deletions = 0 } = data?.workingTree ?? {};
  return insertions + deletions === 0 ? null : { insertions, deletions };
}
