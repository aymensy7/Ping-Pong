# RALLY implementation notes

## How a match starts

1. The browser signs in through Express, then opens **/ws** with its session cookie. The server associates the socket with one account.
2. The public queue pairs two available accounts in FIFO order. An accepted friend invitation or a valid room code selects a specific pair. All three paths call **Lobby.startMatch** and create a separate **Room** with its own **Game**.
3. The server assigns fixed left and right sides, sends **matched**, and starts the three-second countdown. All active rooms advance through the same fixed-step server loop.
4. The browser sends sequenced direction changes. The server advances physics and broadcasts the room's snapshots, scores and match events to its two players.

## Persistent and live state

| State | Location | Behavior |
| --- | --- | --- |
| Accounts and login sessions | SQLite **users** and **sessions** tables | Passwords are stored as Argon2id hashes. Usernames keep their display spelling and use a normalized lookup key. Authenticated sessions have an absolute lifetime of 24 hours by default. |
| Saved friends | SQLite **friends** table | An owner-to-friend relationship is saved by username lookup. A player can receive an invitation from someone who saved them as a friend. |
| Queue, presence, invitations and room codes | Server memory | Presence tracks the active socket and room availability. An invitation can be accepted or declined by its recipient and expires after 60 seconds. A pending room code expires after five minutes and is consumed on join. |
| Matches, score, rematch votes and reconnect reservations | Server memory | Every match owns its own simulation. A match pauses for a disconnected player during the default 10-second grace window. Both players vote to rematch. |

Existing databases acquire the friends table automatically at startup. Reusing the same database and session secret preserves eligible login sessions across restarts. Rooms and waiting requests start fresh after restart.

## Physics, rendering and audio

- **server/game.js** simulates an 800 × 450 court at 60 Hz. Swept paddle collisions use the paddle position at the instant of impact and preserve the remaining time in the step. Bounce angles are capped at ±60°, and each paddle hit increases ball speed by 5% up to the 700-unit/s cap.
- **server/room.js** distributes match events, reconnect state and rematch votes to the room's two participants. The server sends state snapshots at 30 Hz.
- **client/renderer.js** rotates the court so each player sees their own paddle at the bottom. The client's 100 ms interpolation buffer smooths the remote paddle and ball. Own-paddle prediction reconciles against the sequence numbers acknowledged by the server. The ball follows server snapshots.
- **client/main.js** uses Web Audio to mix the looping MP3 and match effects on separate volume controls. The server emits **paddle_hit** and **point** events. The playback timing offsets paddle-hit sounds by the interpolation delay.

## WebSocket messages

The browser connects to **/ws** after HTTP authentication. The server checks the session and browser Origin before upgrading.

| Flow | Browser sends | Server sends |
| --- | --- | --- |
| Public matchmaking and game controls | **join**, **leave**, **rematch**, **input** with **seq** and **dir** | **welcome**, **queued**, **matched**, **countdown**, **state**, **paddle_hit**, **point**, **gameover**, **opponent_left**, **resumed**, **rematch_vote**, **lobby** |
| Friends | **friend_add** and **friend_invite** with **username**, **friend_answer** with **id** and **accept** | **friend_list**, **friend_presence**, **friend_invite_received**, **friend_invite_closed**, **friend_feedback** |
| Room codes | **room_create**, **room_join** with **code**, **leave** to cancel | **room_waiting** with **code**, then the regular match events once a guest joins |
| Connection | **ping** with **ts** | **pong**, **error**, **shutdown** |

The server accepts **ready** as an optional no-op. A snapshot includes **tick**, **status**, **remaining**, **ball**, **paddles**, **ackSeq**, **score**, **winner** and **serving**. Inputs provide **dir** as −1, 0 or 1. The server takes player identity and side from room membership.

## Verification and scope

- **npm test** covers 8 physics tests, 3 client synchronization tests and 9 HTTP/WebSocket integration tests.
- The concurrent-room test connects four clients and ends one match while the other continues. Separate cases cover a declined invitation, acceptance by the intended recipient, and room-code use, cancellation and expiry.
- The README shows the locally running client in Chromium. The documented production setup is guidance for a future deployment.
- The current deployment model is one Node process with multiple in-memory rooms. There is no measured capacity figure. The interface uses keyboard controls. Spectators, leaderboards, touch controls and account recovery are outside the current feature set.

