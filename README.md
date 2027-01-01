<h1 align="center">y3 Code</h1>

<p align="center">My personal, unofficial build on top of T3 Code.</p>

> [!IMPORTANT]
> **y3 Code is an unofficial fork of the [T3 Code](https://github.com/pingdotgg/t3code) source code.** It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. If you want T3 Code itself, get it from [t3.codes](https://t3.codes).

I use T3 Code every day to run coding agents on my own computer. This repository holds the changes I wanted for myself. T3 Tools wrote nearly all of the code here. I add a small layer to the interface and keep it up to date with their releases.

## What I added

### 1. A Home page for running agents

<img src="./.github/readme/y3/home.png" width="800" alt="Home with the heading notes-app needs you above a message box, and three agents with pixel faces. One is open and shows two subagents, its current command, its notes since my last message, the files it changed and a reply box" />

The app opens on Home, pictured here with sample data. It shows what my agents are doing now, so I do not have to open each thread to find out.

- **Running agents:** each one shows its latest progress note and how long it has been running. A click opens it in place, with its subagents first, then its current command, its notes since my last message and changed files.
- **Threads that need me:** an approval or a question appears in amber, and the glow behind the page turns amber too. I can approve, decline or answer without leaving Home.
- **Replies:** I can send an agent a message or stop it from its open row.
- **Finished threads:** the results that came in while I was away. I can remove one, clear them all, undo that or fold the list.
- **Usage:** what is left of my limits, and the tokens used on each of the last 14 days.

The message box is T3 Code's own, so I can start a thread from Home. **Ctrl+H** brings me back to Home, and **Ctrl+Shift+U** opens the next thread that needs me.

### 2. Usage that is always visible

<img src="./.github/readme/y3/usage-meter.png" width="255" alt="Two pixel bars in the sidebar: 62 percent of the session limit left, resetting in 2 hours, and in amber 18 percent of the weekly limit left, resetting in 3 days 8 hours" />

The session and weekly limits of my agent subscriptions sit at the bottom of the sidebar. Each has a bar, the percentage left and the time until it resets. The bar turns amber when a limit runs low and red when it is nearly used up. An arrow warns me when I am using a limit faster than it refills. Before this, I had to open the Usage page or a thread's details to see them.

### 3. A better right-click menu for threads

<img src="./.github/readme/y3/thread-menu.png" width="238" alt="Thread menu with Pin, Snooze, Settle and Unread tiles above a list of actions with icons" />

Pin, Snooze, Settle and Unread are one click away at the top. Below them are the actions that apply to that thread, such as opening it in an editor, starting a new thread on its branch or opening its pull request. Less common actions move under Copy and More.

### 4. A "Needs you" card over other apps

<img src="./.github/readme/y3/needs-you-card.png" width="400" alt="A small card asking to approve a git push command, with Approve and Decline buttons and a summary of what the agent did" />

When an agent needs me while I am in another app, a small card appears at the top right of the screen. I can approve a command, answer a question or tell a stopped thread to continue, and my keyboard stays in the app I was using.

- A command can only be approved from the card when all of it is shown. Longer requests open the thread.
- A small Windows program draws the card. It runs only while the setting is on, and turning the setting off closes it.
- It works on Windows only, and it is off by default.

### 5. Pixel backgrounds

A pattern of dots sits behind Home, and a fainter one sits behind the message box in chats. The grid button at the top right turns it on or off for the page I am on. **Settings → Appearance** has a separate choice for Home and for chats: Glow, Horizon, Dots or None.

### 6. A face for every thread

Each thread gets its own small pixel face, and keeps it, on Home and in the sidebar. It changes to show whether the agent is working, needs me, finished or stopped with an error. **Settings → Appearance → Avatar style** offers five looks: critters, basketball players, a hoop, jerseys or game balls. **Thread avatars** shows them on every thread, only on those working or waiting, or not at all.

### 7. Answers from the sidebar

When I point at a thread in the sidebar, its card shows what the agent is doing: its latest note, the command it runs, the files it changed and its subagents. If it waits for me, I can approve, decline or answer from the card. The buttons work only once enough of the request is on screen to read.

### 8. Colors that mean something

In the sidebar, amber means a thread waits for me, red that it failed and violet that a plan is ready for my go. A thread with its own worktree also shows its uncommitted lines, and a branch turns amber when its folder has moved to another one. Each color has a switch under **Settings → Appearance → Sidebar colors**.

### 9. Several threads side by side

<img src="./.github/readme/y3/split-view.png" width="800" alt="Four threads in a two by two grid, each with its pixel face, name and message box. One waits for approval of a git push command. The sidebar lists the four under Split view" />

I can watch two to four agents at once, each in a full chat with its own message box. A command can be approved in any of the panes.

- **Opening:** I right-click a thread and choose **Open in split view**, or drag it from the sidebar to the edge of a pane. A thread group opens its first four threads together from its own menu.
- **Arranging:** a pane moves by its header, and the line between two panes sets their size. The layout is still there after a restart.
- **Finding it again:** the sidebar lists the panes under **Split view**, which leads back to them from Home or any other page. A thread I click elsewhere in the sidebar takes over the active pane.

**Ctrl+Alt+arrow** goes to the next pane, **Ctrl+Alt+Z** makes one fill the window and **Ctrl+\\** closes it. This part comes from [t3code-quadrant](https://github.com/ozenalp22/t3code-quadrant) by ozenalp22, which I fitted to Home, the faces and the thread menu.

### 10. A calmer chat

- **One-line message box:** it starts as one line and grows as I type. The model, effort, permissions and branch are in a row below it. **Settings → Appearance → One-line message box** brings the tall one back.
- **`/` menu:** skills and commands are in two groups, with the ones I use most first.
- **Pictures:** when an agent looks at a picture, a small copy is on the line of that action, also after the turn folds. A click enlarges it.
- **Icons:** they are from [Phosphor](https://phosphoricons.com), in bold.

## How it is built

T3 Code's desktop app can load a [custom frontend](./docs/user/custom-frontends.md). y3 Code uses that: the official app and server stay installed and unchanged, and my build replaces only the interface. I can switch back at any time with **View → Restore Bundled Frontend**.

My work lives on the `y3` branch, which starts from an official release tag. The current version is **y3 Code 1.7.2**, based on **T3 Code v0.1.18**. [CHANGELOG.md](./CHANGELOG.md) describes what changed in each version.

When T3 Code publishes a new release, I merge its tag into `y3`, fix any conflicts, run the checks and build again. [FORK.md](./FORK.md) has the steps and lists the files I changed.

## Build it yourself

This is a personal project, so I do not publish downloads or offer support. You are welcome to read the code, borrow from it or run it. A custom frontend has the same access to your computer as the desktop app, so read the code before you trust it.

You need Windows, Git Bash, the [T3 Code setup tools](./docs/operations/00_development.md#first-checkout) and the T3 Code desktop app at the version named above.

```bash
git clone -c core.longpaths=true -b y3 https://github.com/yash2484/y3-code.git
cd y3-code
vp i

# The program that draws the "Needs you" card. Keep this folder where it is.
bash native/needs-you-card/build.sh /c/y3-code/helper

# The interface
cd apps/web
VITE_NEEDS_YOU_HELPER_DIR='C:\y3-code\helper' vp build --outDir C:/y3-code/frontend --emptyOutDir
```

In the desktop app, press **Alt**, choose **View → Use Custom Frontend…** and select `C:\y3-code\frontend`. To turn on the card, go to **Settings → General → Notifications → Needs you card**.

## Known limits

- The 14-day chart on Home appears only after you open the Usage page once and allow T3 Code to read your usage.
- The interface still shows T3 Code's name and logo in places, because it comes from their source code.
- The text I added is in English only.
- I use and test this on one Windows laptop.

## Credit and license

T3 Code is made by [T3 Tools and its contributors](https://github.com/pingdotgg/t3code). Its source code, and my changes to it, are under the [MIT License](./LICENSE). The split view is from [t3code-quadrant](https://github.com/ozenalp22/t3code-quadrant), under [its own MIT License](./apps/web/src/components/chat/LICENSE.quadrant). Most icons are from [Phosphor Icons](https://github.com/phosphor-icons/core), under [their MIT License](./apps/web/src/icons/LICENSE.phosphor). The license does not cover T3 Tools' names, logos or other branding. See their [trademark policy](./TRADEMARK.md).

Please report bugs in T3 Code itself [to the T3 Code project](https://github.com/pingdotgg/t3code/issues), and only after checking that they also happen without this build.
