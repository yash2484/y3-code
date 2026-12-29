# y3 Code versions

These are the versions of y3 Code, my personal build on top of T3 Code. T3 Code has its own version numbers, so each entry names the T3 Code release it is built on.

| Version | Date       | T3 Code | Features | Tests added | T3 Code files edited |
| ------- | ---------- | ------- | -------: | ----------: | -------------------: |
| 0.4.0   | 2026-12-29 | 0.1.18  |        5 |          59 |                   25 |
| 0.3.0   | 2026-12-27 | 0.1.18  |        3 |          34 |                   18 |
| 0.2.0   | 2026-12-27 | 0.1.18  |        2 |          13 |                   12 |
| 0.1.0   | 2026-12-26 | 0.1.18  |        1 |           4 |                    2 |

The numbers are running totals. "Tests added" counts my automated tests. "T3 Code files edited" is best kept low: each one can conflict when T3 Code updates.

## 0.4.0

**New**

- Home shows what each running agent is doing, which threads need me, what finished while I was away, and my usage. The app opens on it.
- Pixel backgrounds for Home and for chats, with a button to turn them on or off.

**Better**

- The usage meter has pixel bars that turn amber when a limit runs low and red when it is nearly used up.

**Checked**

- 101 automated tests around the changes passed.
- A 27-step run of the built app against a real T3 Code server passed, with a stand-in for the AI model.
- In a chat of about 97,000 characters, scrolling took 16.7 ms per frame (median) with the background on and with it off. I measured this just before the last three small fixes.

## 0.3.0

**New**

- The "Needs you" card appears over other Windows apps when an agent needs me.

## 0.2.0

**New**

- The right-click menu for threads has quick tiles, icons and actions for the thread's work.

## 0.1.0

**New**

- Session and weekly usage limits are always visible at the bottom of the sidebar.
