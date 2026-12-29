# Maintaining y3 Code

`y3` is the branch with my changes. `main` is an untouched copy of T3 Code's `main`. Nothing is ever pushed to `upstream`.

## What this fork changes

| Feature        | Its own files                                                                | T3 Code files it edits                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usage meter    | `components/sidebar/SidebarUsageMeter*`                                      | `sidebar/SidebarChrome.tsx`, `chat/ThreadDetailsUsage.tsx`                                                                                                                                                                                                                                                                                                  |
| Thread menu    | `sidebar/useSidebarThreadWorkActions.ts`, `contextMenuTiles.browser.test.ts` | `Sidebar.tsx`, `sidebar/SidebarThreadRow.tsx`, `threadActionMenu.logic.ts`, `contextMenuFallback.ts`, `editorPreferences.ts`, `localApi.ts`, `remoteOpen.ts`, `packages/contracts/src/ipc.ts`                                                                                                                                                               |
| Needs you card | `apps/web/src/needsYouCard/`, `native/needs-you-card/`                       | `appInit.tsx`, `ThreadNotificationCoordinator.tsx`, `settings/SettingsPanels.tsx`, `settings/settingsSearch.ts`, `vite-env.d.ts`, `test/fakeEnvironment.ts`                                                                                                                                                                                                 |
| Home page      | `apps/web/src/home/`, `apps/web/src/pixels/`                                 | `ChatView.tsx` (the page of an empty new thread is Home), `chat/DraftHeroHeadline.tsx`, `chat/ChatHeader.tsx`, `chat/canvasStore.ts`, `appInit.tsx`, `CommandPalette.tsx`, `Sidebar.tsx` (the row under Search), `settings/AppearanceSettingsPanel.tsx`, `settings/settingsSearch.ts`, `chat/DraftHeroHeadline.browser.test.tsx`, `test/fakeEnvironment.ts` |
| This project   | `FORK.md`, `.github/readme/y3/`                                              | `README.md`                                                                                                                                                                                                                                                                                                                                                 |

Paths are inside `apps/web/src` or its `components` folder unless they start with `packages`, `native` or `test`.

## When T3 Code releases a new version

Follow stable release tags such as `v0.1.19`, not `main` or nightly tags. The interface has to match the installed desktop app.

1. Start from a clean checkout. Run `git fetch upstream --tags`.
2. Create `sync/<tag>` from `y3` and run `git merge <tag>`. A merge keeps published history intact, so no force push is needed.
3. Resolve conflicts by keeping what each feature does while using T3 Code's new code. If T3 Code now ships the same feature, prefer theirs and keep only what it lacks. Keep our `README.md`, and update the version in it.
4. Run `vp i`, then `vp run check` and the tests next to the files listed above.
5. Rebuild the card's program if `native/needs-you-card` changed, and run its `test.ps1`.
6. Build the interface into a new folder named after the version. Leave the folder in use alone until the desktop app itself has updated.
7. Try every feature listed in the README in the new build, then merge `sync/<tag>` into `y3` and push.

## Build settings

`VITE_NEEDS_YOU_HELPER_DIR` is the folder with the card's program, set when building the interface. It is a path on my computer, so it is not in the repository. Without it, the card is left out.
