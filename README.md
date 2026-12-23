# RALLY

Rally is a two-player browser Pong game. Find an opponent in the public queue, invite an online friend, or share a private room code. One server can run several independent matches at the same time.

![Live Rally match showing the portrait court, scoreboard, music volume and effects controls](docs/screenshots/05-live-match.png)

## Quick start

Install **Node.js 24.15 or later in the 24.x line** and use a browser with a keyboard. Run these commands from the project folder containing package.json.

~~~sh
node --version
npm ci
npm start
~~~

Open <http://localhost:3000>. For a two-player test on one PC, open a regular browser window and a private window, or use two separate browser profiles. Create a different account in each window. Usernames use **3–20 ASCII letters, digits, or underscores**. Passwords use **6–128 Unicode characters**.

## Start a match

| Mode | Steps |
| --- | --- |
| Public queue | Both players select **Find a match**. The server pairs the first two available players in the queue. |
| Friend invitation | Open **Friends**, enter an existing username, and select **Add friend** to save it to your list. Select **Invite** when that friend is online and available. The recipient selects **Accept** or **Decline**. Invitations expire after 60 seconds. |
| Room code | In **Room code**, the host selects **Create room** and shares the eight-character code. The other player enters it in **Join with a code** and selects **Join room**. Codes are case-insensitive, expire after five minutes, and can be used once. |

All three modes start the same two-player game. Different pairs can be in different rooms concurrently. Each account can occupy one match at a time.

## Play

- **A / left arrow** moves your paddle left. **D / right arrow** moves it right.
- You see your paddle at the bottom and your score first. Hit the ball past the other paddle to score. Edge hits return the ball at sharper angles.
- A new match starts after a **three-second countdown**. The default target is **seven points**.
- **Music volume** starts at 20%. Set it to 0% to silence the soundtrack. **Mute effects** controls paddle-hit and goal sounds separately. Audio starts after you interact with the lobby or match.
- Both players select **Rematch** to play again. **Return to lobby** cancels a queue entry or a waiting room code, or forfeits an unfinished match.
- An unexpected disconnect pauses the match for up to **10 seconds** while the server holds the player's place. Reconnect with the same account to resume. Logging out ends the session immediately.

## Screenshots

Captured in Chromium on a local Rally server using demo accounts. Select a screenshot to see it at full size.

| Sign-in screen | Lobby with an online friend |
| --- | --- |
| [![Rally sign-in screen and illustrated Pong court](docs/screenshots/01-login.png)](docs/screenshots/01-login.png) | [![Lobby with public matchmaking, friends, and code controls](docs/screenshots/02-lobby.png)](docs/screenshots/02-lobby.png) |

| Incoming friend invitation | Waiting for a private match |
| --- | --- |
| [![Friend invitation with Accept and Decline buttons](docs/screenshots/03-friend-invitation.png)](docs/screenshots/03-friend-invitation.png) | [![Room code displayed while the host waits](docs/screenshots/04-room-code.png)](docs/screenshots/04-room-code.png) |

## Play on two computers over a LAN

1. On the host computer, copy .env.example to .env. In PowerShell, use **Copy-Item .env.example .env**. Find the host's LAN IPv4 address with **ipconfig** on Windows or **ip addr** on Linux.
2. Set **ALLOWED_ORIGINS** to include the exact URL the players will open. For a host at **192.168.1.20**, use this example and replace the address with yours.

   ~~~ini
   PORT=3000
   ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://192.168.1.20:3000
   ~~~

3. On the host, run **npm start** after saving .env. If the host firewall blocks the connection, allow inbound TCP 3000 for that private network.
4. On both computers, open <http://192.168.1.20:3000> using the host's actual IP, sign in with different accounts, and choose any of the three match modes.

For a stable session across server restarts, set **SESSION_SECRET** in .env to a generated value. Keep .env out of version control. See [Deployment](docs/DEPLOYMENT.md) for all configuration values and the HTTPS/WSS setup.

## Architecture

| Layer | Responsibility |
| --- | --- |
| Browser | [Network](client/network.js) opens the authenticated WebSocket and measures round-trip latency. [Input](client/input.js) sends direction changes. [Interpolation](client/interpolation.js) smooths remote motion and reconciles the predicted local paddle. [Renderer](client/renderer.js) draws the portrait court on Canvas. |
| Lobby and rooms | [Lobby](server/lobby.js) assigns each pair to its own [Room](server/room.js). [Friends](server/friends.js) manages presence and invitations. [Room codes](server/room-codes.js) reserves waiting codes. |
| Simulation | [Game](server/game.js) controls motion, collisions, scoring and win state. [Server](server/index.js) advances rooms at 60 Hz and sends snapshots at 30 Hz. |
| Persistence | [SQLite schema](database/schema.sql) stores accounts, sessions and friend lists. Active games, the queue, invitations and room codes live in server memory. |

The browser authenticates over HTTP and then connects to **/ws** using its session cookie. It sends movement intent and receives authoritative snapshots. The client buffers snapshots for 100 ms and predicts only its own paddle. A server restart clears live matches and waiting requests. Accounts and friend lists remain in SQLite. Existing logins also survive when the same database and session secret are reused.

## Tests and documentation

~~~sh
npm test
~~~

The final documentation build passed **20 tests** on Node.js 24.24.0. These cover physics, interpolation, authentication, reconnect and rematch, separate concurrent rooms, invite acceptance, and room code validation and lifecycle. See the [implementation notes](docs/IMPLEMENTATION_NOTES.md) for details.

- [Deployment guide](docs/DEPLOYMENT.md)

