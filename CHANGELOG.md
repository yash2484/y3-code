# Updates

What changed in each version of y3 Code, my personal build on top of T3 Code. T3 Code has its own version numbers, so an entry says when y3 Code moves to a new T3 Code release. All versions so far are based on T3 Code 0.1.18.

## Version 1.7.2, 2 January 2027

Subagents come first in an open agent on Home.

- The running subagents are now above the command it runs and "This turn". Before, they were at the bottom, under the changed files. Only a question or an approval comes before them.
- They have the full width of the card, so more of each subagent's name and latest progress fits.
- Fixed: a subagent's name was cut short even when the rest of its line was empty. The card of a thread in the sidebar had the same fault.

## Version 1.7.1, 1 January 2027

An open agent on Home shows its work instead of its plan.

- "This turn" has your last message and the agent's latest notes since then, each with the number of commands it ran and files it changed. The button above them shows the earlier ones.
- Your answers to its questions stay under the same message, and so does work it picks up again by itself, such as after a background command.
- The plan is gone from Home. An agent that moved on without ticking every step left its old plan there, sometimes for days.
- When T3 Code has not loaded all of a very long turn, the card says that some steps are only in the chat.
- An agent's line on Home is no longer only a short last sentence such as "This changes nothing." It has the sentence before it too.

## Version 1.7, 31 December 2026

A smaller message box, a quicker `/` menu, the pictures agents look at, and new icons.

- The `/` menu lists the skills and commands you use most first. It counts from this version on, so the order improves as you pick things.
- Skills and commands have their own groups in that menu, with the first four of each. "All skills" and "All commands" open the rest of a longer group. Before, it was one long list.
- When an agent looks at a picture, a small copy is on the line of that action. It stays there when the finished turn folds. Click it to enlarge it, and use the arrow keys for the next one.
- A finished turn with more than 150 actions shows its pictures only once you open it, because T3 Code does not load the actions before that.
- The message box starts as one line and grows as you type. The model, effort, permissions and branch are in a row below it.
- Home, new threads and side chats keep the tall box, and so do a question, an approval and a window less than 640 pixels wide. Settings, Appearance has "One-line message box" to bring the tall one back everywhere.
- The icons are from [Phosphor](https://phosphoricons.com) in bold. About 25 keep their old drawing, because Phosphor has none that says the same, such as a closed or a draft pull request.
- Fixed in split view: a thread no longer leaves the split when you send a message from its pane, and undoing several archives brings every pane back.
- Ctrl+Enter starts a thread in the background and gives you an empty new one. In a split, that empty one now takes the active pane.

## Version 1.6, 31 December 2026

Two to four threads side by side. The split view comes from [t3code-quadrant](https://github.com/ozenalp22/t3code-quadrant) by ozenalp22, and is fitted here to y3 Code's Home, faces and menus.

- Right-click a thread and choose "Open in split view", or drag it from the sidebar to the edge of a pane. Alt+click adds it too. Before, one thread filled the window.
- Every pane is a full chat, so you can read, reply, approve and stop in each one. The blue outline marks the pane that the terminal, the right panel and the thread's details belong to.
- Each pane has its thread's face and name at the top, with buttons to make it fill the window or close it. A new thread has no face until its first message.
- Drag a pane by its top bar to move it, and drag the line between panes to resize them. The layout is still there after a restart.
- Ctrl+Alt with an arrow key goes to another pane, and with Shift it swaps two. Ctrl+Alt+Z fills the window with one, and Ctrl+\ closes it.
- The sidebar lists the panes under "Split view", which brings you back from Home or any other page. Click a thread that is not in the split and it takes over the active pane.
- A new thread started in a split gets a pane of its own. It takes the active one when there is no room, or when that is still an empty new thread.
- Archive or delete a thread here and its pane closes. Undo brings an archived one back to its place. A thread removed on another device can leave a pane that says "Thread unavailable", which you close yourself.
- A thread group's menu also has "Open in split view", for its first four threads. Groups are T3 Code's own, under Settings, Labs.
- Home always has the whole window.

## Version 1.5.3, 31 December 2026

Two more avatar styles.

- "Avatar style" also has Jerseys and Game balls.
- Each thread's jersey has its own color and number. A symbol takes the number's place when the agent needs you, is done or failed.
- Game balls have a face, which shows what the agent is doing.

## Version 1.5.2, 31 December 2026

Color in the sidebar tells you more about each thread.

- A row turns amber when its agent waits for you, and red when it failed.
- "Plan ready" appears in violet when an agent has written a plan and waits for your go. Before, the row said Done, and nothing once you had opened it.
- A thread with its own worktree shows its uncommitted lines, green for added and red for removed.
- A thread's branch shows in amber when its folder is now on a different branch, even if your row layout hides the branch. Before, only the hover card said so.
- The count of running subagents is blue, like the word Working.
- Settings, Appearance has "Sidebar colors" with a switch for each of these.

## Version 1.5.1, 31 December 2026

Two new looks for the avatars, both about basketball.

- Settings, Appearance has "Avatar style": Critters, Ballers or Hoop. Critters are the faces from before, and still the default.
- Ballers are players' heads with their own hair, skin and headband. Their expression shows what the agent is doing.
- Hoop is a backboard and a ball. The ball is on its way while the agent works, above the rim when it needs you, in the net when it is done, and off the rim under a red cross when it failed.
- Each thread keeps its own avatar in every style.
- "Thread faces" is now called "Thread avatars".
- A long error scrolls, so it no longer pushes a request or a question's choices out of view.

## Version 1.5, 31 December 2026

The sidebar shows what each agent is doing, and you can answer one without opening it.

- Every thread in the sidebar has its pixel face, the same one it has on Home. On a card it sits at the start of the top line, beside the project's colored icon.
- Hover a thread whose agent is working and its card shows the latest progress note, what it runs now, how many files it changed and what its subagents do. Before, the card listed only things like the branch and the model.
- Hover a thread that waits for you and you can approve or decline there, or answer a question that has one set of choices.
- Approve works only once the request has been on screen for half a second, so a click cannot land on one that has just appeared.
- If the window is too small to show enough of a request, the card says so and offers no buttons.
- While a computer is disconnected, its cards say so and their buttons are off.
- "Thread faces" in Settings, Appearance now covers the sidebar too.

## Version 1.4, 30 December 2026

Agents open in place on Home, and every thread has its own face.

- Click a running agent on Home and it opens right there. Before, a click left Home for the chat.
- An open agent shows what it runs right now, its plan, the files it changed and what each subagent is doing. Only the parts that exist are shown.
- You can approve or decline a request on Home, with the full request in view.
- A question with one set of choices can be answered on Home. Longer ones offer the chat.
- You can reply to an agent on Home, or stop it. Your reply uses the thread's own model and permissions.
- Text you typed for an agent stays when you close its row or leave Home, until the app reloads.
- If the agent asks something while you type, Home warns you before it sends your text as the answer.
- An open agent stays where it is while you read, even when it finishes or another one needs you.
- Each thread has its own pixel face, drawn for y3 Code. The eyes show whether it works, needs you, finished or stopped with an error.
- Settings, Appearance has "Thread faces": Every thread, Working or waiting, or None. With None you see the project icons from before.

## Version 1.3, 29 December 2026

Home is rebuilt around the message box, and it says what your agents are doing.

- Home starts with one headline, such as "2 agents working", "website needs you" or "Nothing running".
- T3 Code's own message box sits under the headline, so you can start a thread from Home. Home and the New thread page are now the same page.
- Text you leave in Home's message box is still there when you come back.
- Each running agent shows its latest progress note and how long it has been running. Before, Home showed its to-do step or your own last message.
- An agent that has not said anything yet shows "Getting started".
- A thread that needs an answer shows what it asks in amber.
- Subagents are a small count under their thread. Click it to see what each one is doing.
- Home has a Usage panel with what is left of your limits and the tokens used on each of the last 14 days. The chart needs a one-time Allow on the Usage page.
- The usage meter in the sidebar has the same new pixel bars, with more room for the percentage and the reset time.
- Home has a pixel background that is blue while agents work, amber when one needs you and dim when nothing runs.
- Chats have a faint dot pattern behind the message box. It ends before the messages, so it is never behind text you read.
- Home and chats each have their own background setting under Settings, Appearance: Glow, Horizon, Dots or None.
- A button at the top right turns the background on or off for the page you are on.
- The backgrounds never move. In a chat of about 97,000 characters, scrolling was as smooth with the background as without it.

## Version 1.2, 28 December 2026

The Updates page becomes Home, and shows only what is worth a look.

- Home lists the agents at work and what finished while you were away. Idle threads stay in the sidebar.
- Each working agent has one line with its current to-do step, or your last request when it has no to-do list, and a count of the subagents it started.
- You can remove a finished thread from Home, clear them all, or undo that. The thread itself stays where it was.
- A removed thread comes back when it has a new result.
- The list of finished threads folds, and stays folded the next time you open Home.
- Ctrl+H opens Home from anywhere. On Home, the arrow keys move through the threads and Enter opens one.
- Agents stay listed while T3 Code reconnects to the computer they run on, with a note that the line may be out of date.
- The shortcuts give way to open dialogs and to any shortcut you set on the same keys.

## Version 1.1, 27 December 2026

One page for everything that waits on you.

- The new Updates page lists your open threads: the ones that need you first, then the ones at work, then the rest.
- Each row shows the command, question or error the thread stopped on, and the agent's last message.
- The app opens on this page instead of an empty draft, and the logo leads to it too.
- A row under Search opens the page and shows how many threads need you.
- Ctrl+Shift+U opens the next thread that needs you, from anywhere in the app.
- Fixed: the "Needs you" card now shows "What it did". That part was always missing before.

## Version 1.0, 27 December 2026

The first full version, with the "Needs you" card.

- When an agent needs you while you are in another app, a small card appears at the top right of the screen. Your keyboard stays in the app you were using.
- The card can approve or decline a command, a file change or a permission. It can also allow the same thing for the rest of the session.
- You can pick one of the agent's answers on the card, or type your own.
- A thread that stopped with an error has a button that tells it to continue.
- A command can be approved from the card only when all of it is shown. Longer requests open the chat.
- The card can remind you again in 10 minutes, and Previous and Next go through the threads that wait.
- The card uses the colors of your T3 Code theme.
- The card is off by default. Turn it on under Settings, General, Notifications.
- A small Windows program draws the card. It runs only while the setting is on, and closes when you turn it off.

## Version 0.2, 27 December 2026

A new right-click menu for threads.

- Pin, Snooze, Settle and Unread are tiles at the top of the menu. Each keeps its place, so the same spot always does the same thing.
- Below them are actions for the thread's work: stop the agent, open the folder in your editor or file manager, start a new thread on the same branch, or open the pull request. Each one appears only when it applies.
- Copy has its own submenu, and actions you need less often are under More.
- Every action has an icon.
- The menu follows your T3 Code theme on Windows and Linux, instead of the plain system menu.
- The thread you right-clicked stays highlighted while its menu is open.

## Version 0.1, 26 December 2026

The first change: usage that is always visible.

- The session and weekly limits of every connected account are at the bottom of the sidebar, with a bar, a percentage and the time until each one resets.
- A bar turns amber when a limit runs low and red when it is nearly used up.
- A mark on the bar shows where even use would be, and an arrow warns you when you are ahead of it.
- The limits refresh by themselves. A click opens the Usage page.

## The numbers

These are running totals, to compare one version with the next.

| Version | T3 Code | Features | Tests added | T3 Code files edited |
| ------- | ------- | -------: | ----------: | -------------------: |
| 1.7.2   | 0.1.18  |       10 |         203 |                   59 |
| 1.7.1   | 0.1.18  |       10 |         202 |                   59 |
| 1.7     | 0.1.18  |       10 |         191 |                   59 |
| 1.6     | 0.1.18  |        9 |         164 |                   45 |
| 1.5.3   | 0.1.18  |        8 |         125 |                   28 |
| 1.5.1   | 0.1.18  |        7 |         115 |                   28 |
| 1.5     | 0.1.18  |        7 |         105 |                   27 |
| 1.4     | 0.1.18  |        6 |          89 |                   25 |
| 1.3     | 0.1.18  |        5 |          59 |                   25 |
| 1.2     | 0.1.18  |        4 |          49 |                   23 |
| 1.1     | 0.1.18  |        4 |          41 |                   23 |
| 1.0     | 0.1.18  |        3 |          34 |                   18 |
| 0.2     | 0.1.18  |        2 |          13 |                   12 |
| 0.1     | 0.1.18  |        1 |           4 |                    2 |

"Tests added" counts my automated tests. "T3 Code files edited" is best kept low, because each one can conflict when T3 Code updates.
