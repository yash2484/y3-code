import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { useRetainedValue } from "../components/Sidebar.logic";
import { useEnvironmentQuery } from "../state/query";
import { vcsEnvironment } from "../state/vcs";

/**
 * The lines changed in a worktree since its last commit, or null when there are none. Only
 * uncommitted ones: the total against the base branch would make the server fetch from the remote
 * for every row in view. A row out of view keeps its last count: without it the row could lose a
 * line, and the list would jump while it scrolls.
 */
export function useUncommittedLines(
  worktree: { readonly environmentId: EnvironmentId; readonly path: string } | null,
  isInView: boolean,
) {
  const { data } = useEnvironmentQuery(
    worktree === null || !isInView
      ? null
      : vcsEnvironment.status({
          environmentId: worktree.environmentId,
          input: { cwd: worktree.path, includeRemote: false },
        }),
  );
  const status = useRetainedValue(
    worktree && JSON.stringify([worktree.environmentId, worktree.path]),
    data,
  );
  if (worktree === null) return null;
  const { insertions = 0, deletions = 0 } = status?.workingTree ?? {};
  return insertions + deletions === 0 ? null : { insertions, deletions };
}
