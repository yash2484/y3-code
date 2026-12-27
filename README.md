<h1 align="center">y3 Code</h1>

<p align="center">My personal, unofficial build on top of T3 Code.</p>

> [!IMPORTANT]
> **y3 Code is an unofficial fork of the [T3 Code](https://github.com/pingdotgg/t3code) source code.** It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc. If you want T3 Code itself, get it from [t3.codes](https://t3.codes).

I use T3 Code every day to run coding agents on my own computer. This repository holds the changes I wanted for myself. T3 Tools wrote nearly all of the code here. I add a small layer to the interface and keep it up to date with their releases.

## What I added

### 1. Usage that is always visible

<img src="./.github/readme/y3/usage-meter.png" width="254" alt="Two bars in the sidebar: session usage at 83 percent with 4 hours 30 minutes to reset, and weekly usage at 45 percent" />

The session and weekly limits of my agent subscriptions sit at the bottom of the sidebar. Each has a bar, a percentage and the time until it resets. An arrow warns me when I am using a limit faster than it refills. Before this, I had to open the Usage page or a thread's details to see them.

### 2. A better right-click menu for threads

<img src="./.github/readme/y3/thread-menu.png" width="238" alt="Thread menu with Pin, Snooze, Settle and Unread tiles above a list of actions with icons" />

Pin, Snooze, Settle and Unread are one click away at the top. Below them are the actions that apply to that thread, such as opening it in an editor, starting a new thread on its branch or opening its pull request. Less common actions move under Copy and More.

### 3. A "Needs you" card over other apps

<img src="./.github/readme/y3/needs-you-card.png" width="400" alt="A small card asking to approve a git push command, with Approve and Decline buttons and a summary of what the agent did" />

When an agent needs me while I am in another app, a small card appears at the top right of the screen. I can approve a command, answer a question or tell a stopped thread to continue, and my keyboard stays in the app I was using.

- A command can only be approved from the card when all of it is shown. Longer requests open the thread.
- A small Windows program draws the card. It runs only while the setting is on, and turning the setting off closes it.
- It works on Windows only, and it is off by default.

## How it is built

T3 Code's desktop app can load a [custom frontend](./docs/user/custom-frontends.md). y3 Code uses that: the official app and server stay installed and unchanged, and my build replaces only the interface. I can switch back at any time with **View → Restore Bundled Frontend**.

My work lives on the `y3` branch, which starts from an official release tag. It is currently based on **T3 Code v0.1.18**.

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

- The interface still shows T3 Code's name and logo in places, because it comes from their source code.
- The text I added is in English only.
- I use and test this on one Windows laptop.

## Credit and license

T3 Code is made by [T3 Tools and its contributors](https://github.com/pingdotgg/t3code). Its source code, and my changes to it, are under the [MIT License](./LICENSE). The license does not cover T3 Tools' names, logos or other branding. See their [trademark policy](./TRADEMARK.md).

Please report bugs in T3 Code itself [to the T3 Code project](https://github.com/pingdotgg/t3code/issues), and only after checking that they also happen without this build.
