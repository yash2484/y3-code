import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { DiffStatLabel } from "../components/chat/DiffStatLabel";
import { useEnvironmentQuery } from "../state/query";
import { vcsEnvironment } from "../state/vcs";

/**
 * The lines changed in a worktree since its last commit. Only uncommitted ones: the total against
 * the base branch would make the server fetch from the remote for every row in view.
 */
export function UncommittedLines(props: {
  readonly environmentId: EnvironmentId;
  readonly worktreePath: string;
}) {
  const { data } = useEnvironmentQuery(
    vcsEnvironment.status({
      environmentId: props.environmentId,
      input: { cwd: props.worktreePath, includeRemote: false },
    }),
  );
  const { insertions = 0, deletions = 0 } = data?.workingTree ?? {};
  if (insertions === 0 && deletions === 0) return null;
  return (
    <DiffStatLabel
      additions={insertions}
      deletions={deletions}
      layout="inline"
      className="shrink-0 text-xs"
    />
  );
}
