# Maintaining y3 Code

`y3` is the branch with my changes. `main` is an untouched copy of T3 Code's `main`. Nothing is ever pushed to `upstream`.

## What this fork changes

| Feature        | Its own files                                                                                                                                                                                                                                                                                 | T3 Code files it edits                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Usage meter    | `components/sidebar/SidebarUsageMeter*`                                                                                                                                                                                                                                                       | `sidebar/SidebarChrome.tsx`, `chat/ThreadDetailsUsage.tsx`                                                                                                                                                                                                                                                                                                                                                               |
| Thread menu    | `sidebar/useSidebarThreadWorkActions.ts`, `contextMenuTiles.browser.test.ts`                                                                                                                                                                                                                  | `Sidebar.tsx`, `Sidebar.browser.test.tsx`, `sidebar/SidebarThreadRow.tsx`, `threadActionMenu.logic.ts`, `threadActionMenu.logic.test.ts`, `contextMenuFallback.ts`, `editorPreferences.ts`, `localApi.ts`, `remoteOpen.ts`, `packages/contracts/src/ipc.ts`                                                                                                                                                              |
| Needs you card | `apps/web/src/needsYouCard/`, `native/needs-you-card/`                                                                                                                                                                                                                                        | `appInit.tsx`, `ThreadNotificationCoordinator.tsx`, `settings/SettingsPanels.tsx`, `settings/settingsSearch.ts`, `vite-env.d.ts`, `test/fakeEnvironment.ts`                                                                                                                                                                                                                                                              |
| Home page      | `apps/web/src/home/`, `apps/web/src/pixels/`, `apps/web/src/faces/`, `apps/web/src/storedSetting.ts`                                                                                                                                                                                          | `ChatView.tsx` (the page of an empty new thread is Home), `chat/DraftHeroHeadline.tsx`, `chat/ChatHeader.tsx`, `chat/canvasStore.ts`, `appInit.tsx`, `CommandPalette.tsx`, `Sidebar.tsx` (the row under Search), `settings/AppearanceSettingsPanel.tsx`, `settings/settingsSearch.ts`, `settings/settingsSearch.test.ts`, `chat/DraftHeroHeadline.browser.test.tsx`, `test/fakeEnvironment.ts`                           |
| Sidebar cards  | `apps/web/src/sidebarAgents/`                                                                                                                                                                                                                                                                 | `sidebar/SidebarThreadRow.tsx`, `ThreadHoverCard.tsx`, `ui/shared-tooltip.tsx`, `test/fakeEnvironment.ts`                                                                                                                                                                                                                                                                                                                |
| Sidebar colors | `apps/web/src/sidebarColors/`                                                                                                                                                                                                                                                                 | `sidebar/SidebarThreadRow.tsx`, `settings/AppearanceSettingsPanel.tsx`, `settings/settingsSearch.ts`, `test/fakeEnvironment.ts`                                                                                                                                                                                                                                                                                          |
| Split view     | `chat/SplitThreadPanes.tsx`, `chat/SplitThreadButton.tsx`, `chat/SplitPaneHandover.tsx`, `chat/EmbeddedThread.tsx`, `chat/split*.ts`, `chat/useSplitPaneActions.ts`, `chat/LICENSE.quadrant`, `sidebar/SidebarSplitGroup.tsx`, `sidebar/Split*.tsx`, `threadSplit*.ts`, `splitThreadRoute.ts` | `ChatView.tsx`, `chat/ChatHeader.tsx`, `chat/ChatComposer.tsx`, `chat/useChatShortcuts.ts`, `chat/useComposerStash.ts`, `chat/threadContextDrag.ts`, `chat/threadContextDrop.logic.ts`, `CommandPalette.drag.ts`, `Sidebar.tsx`, `sidebar/SidebarThreadRow.tsx`, `sidebar/SidebarThreadGroup.tsx`, `threadActionMenu.logic.ts`, `hooks/useHandleNewThread.ts`, `lib/sideChatPane.ts`, `third-party-licenses.config.json` |
| This project   | `FORK.md`, `CHANGELOG.md`, `scripts/y3-version-numbers.sh`, `.github/readme/y3/`                                                                                                                                                                                                              | `README.md`                                                                                                                                                                                                                                                                                                                                                                                                              |

Paths are inside `apps/web/src` or its `components` folder unless they start with `packages`, `native` or `test`.

The split view is adapted from [t3code-quadrant](https://github.com/ozenalp22/t3code-quadrant), which releases a patch for each T3 Code version. For a new T3 Code release, compare with its patch before fixing conflicts in those files by hand.

## When T3 Code releases a new version

Follow stable release tags such as `v0.1.19`, not `main` or nightly tags. The interface has to match the installed desktop app.

1. Start from a clean checkout. Run `git fetch upstream --tags`.
2. Create `sync/<tag>` from `y3` and run `git merge <tag>`. A merge keeps published history intact, so no force push is needed.
3. Resolve conflicts by keeping what each feature does while using T3 Code's new code. If T3 Code now ships the same feature, prefer theirs and keep only what it lacks. Keep our `README.md`, and update the version in it.
4. Run `vp i`, then `vp run check` and the tests next to the files listed above.
5. Rebuild the card's program if `native/needs-you-card` changed, and run its `test.ps1`.
6. Build the interface into a new folder named after the version. Leave the folder in use alone until the desktop app itself has updated.
7. Try every feature listed in the README in the new build, then merge `sync/<tag>` into `y3`.
8. Give it a new version, as described below, and push.

## Versions

y3 Code has its own version numbers, separate from T3 Code's. Version 1.0 is the one that brought the "Needs you" card.

- **Middle number** (1.3 to 1.4): a new feature, or a feature that clearly works better.
- **Last number** (1.3 to 1.3.1): fixes, polish, or a T3 Code update with nothing new of mine.
- **First number** (1.x to 2.0): only when I say so.

A version gets its number when it is merged into `y3`. Fixes found while building or reviewing it are part of it. A fix gets a last number of its own only when it is for a version already in use.

To make a version, once its checks pass and it is merged into `y3`:

1. Add an entry at the top of `CHANGELOG.md`, with the version, the date and one line on what it is about. Then write one plain sentence for each change someone using the app would notice, and say what it was like before where that helps. Name the T3 Code release if it changed.
2. Check each sentence against the code. Leave out work nobody sees, such as refactors.
3. Add a row to "The numbers". `bash scripts/y3-version-numbers.sh <T3 Code tag> y3` prints the last two columns.
4. Update the version in `README.md`, then commit.
5. Tag that commit, always with three numbers: `git tag -a y3-1.4.0 -m "y3 Code 1.4, based on T3 Code 0.1.18"`.
6. Push the branch and that one tag: `git push origin y3 y3-1.4.0`.

Never run `git push --tags`, and never start a tag with `v`. This checkout holds T3 Code's own tags, and pushing one like `v0.1.18` starts T3 Code's release workflow in this fork.

## Build settings

`VITE_NEEDS_YOU_HELPER_DIR` is the folder with the card's program, set when building the interface. It is a path on my computer, so it is not in the repository. Without it, the card is left out.
