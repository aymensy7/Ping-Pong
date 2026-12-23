# RALLY deployment

Rally uses a persistent Node.js process, WebSocket upgrades and a writable SQLite directory. The same process can host multiple independent rooms. This guide describes the deployment setup for Rally. The final verification was performed locally.

## Local or LAN setup

From the project root, run **npm ci** and **npm start** using Node.js 24.15 or later in the 24.x line. For a LAN match, add the host's exact HTTP origin to **ALLOWED_ORIGINS**, restart the process, and open that URL from both browsers. The [README](../README.md#play-on-two-computers-over-a-lan) shows a two-PC example.

Copy **.env.example** to **.env** before changing the configuration. Generate a session secret and place the output in **SESSION_SECRET** locally.

~~~sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
~~~

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| **PORT** | **3000** | HTTP and WebSocket port on **0.0.0.0** |
| **ALLOWED_ORIGINS** | **http://localhost:3000** and **http://127.0.0.1:3000** at the configured port | Comma-separated exact browser origins, including scheme and port when applicable |
| **SESSION_SECRET** | Temporary secret at startup | Stable session signing secret. Production requires at least 32 characters |
| **SESSION_TTL_MS** | **86400000** | Default authenticated session lifetime in milliseconds |
| **DB_PATH** | **data/rally.sqlite** | Writable SQLite database path |
| **WIN_SCORE** | **7** | Points required to win a match |
| **NODE_ENV** | Unset | **production** requires HTTPS origins and enables Secure session cookies |
| **TRUST_PROXY** | Unset | Set to **1** only behind exactly one trusted reverse proxy |

## HTTPS/WSS on a persistent Node host

1. Run **npm ci --omit=dev** and provision a writable, persistent disk for the SQLite database. Set **DB_PATH** to its location.
2. Configure **NODE_ENV=production**, a stable **SESSION_SECRET** and the public HTTPS origin in **ALLOWED_ORIGINS**. Use an origin such as **https://pong.example.com**, without a trailing slash.
3. Start **npm start** under your process manager. Give the reverse proxy exclusive access to the application port.
4. Configure a TLS certificate and forward WebSocket upgrades to the Node process. The browser uses WSS when the page is served over HTTPS.

Example location inside the TLS-configured nginx server block, with nginx as the sole trusted proxy:

~~~nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_read_timeout 60s;
}
~~~

Preserve the browser's Origin so Rally can match it against the allowlist. Keep **.env**, SQLite files and backups outside **client/**. In this configuration, direct traffic to Node bypasses the trusted-proxy boundary, so restrict the application port to nginx.

## Persistence and capacity

SQLite stores accounts, sessions and friend lists. Startup creates any missing tables, including **friends**. Back up SQLite with a consistent database backup method, or stop the process before making a filesystem backup. Retain the signing secret if existing session cookies should continue working after restart.

Queue entries, game rooms, scores, pending friend invitations and room codes are in memory. A restart clears that state. Use one Node process for the current architecture. Adding replicas would require shared matchmaking and room ownership.

## Verify the deployment

- Confirm both browsers reach the same HTTPS origin and open an authenticated **/ws** connection. Browser DevTools should show a **101** upgrade.
- Check that regular users can register, add a friend, accept an invitation and join a private room. Use four accounts to check two simultaneous rooms.
- Refresh one player during a match and reconnect within the default ten-second window. After a full restart, confirm that accounts and saved friends remain available.
- Monitor disk space, database errors, connection counts and event-loop stalls under the expected workload.
