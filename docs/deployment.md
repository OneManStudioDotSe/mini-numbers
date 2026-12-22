---
title: Install
layout: default
nav_order: 2
---

# Install Mini Numbers

Mini Numbers is one program that runs on your own server. Your website stays where it is; only the analytics
server runs here.

**It needs** 1 CPU, 1 GB of RAM (512 MB works for small sites) and a (sub)domain such as `stats.example.com`, so it
can use HTTPS.

- Most people: [Docker on a VPS](#docker-on-a-vps), about five minutes.
- Have an AI agent with access to your server? [Let it do the install](#let-an-ai-agent-install-it).
- Something else (a server panel, Railway, no Docker, your own computer): [Other ways to run it](#other-ways-to-run-it).

---

## Docker on a VPS

For Ubuntu and Debian servers. HTTPS is set up automatically.

1. **Point your domain at the server.** In your DNS settings, add an `A` record for `stats` (or any name) with your
   server's IP address.
2. **Install Docker** (skip if it's already installed):
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
3. **Download and start Mini Numbers** (replace the domain with yours):
   ```bash
   mkdir mini-numbers && cd mini-numbers
   curl -fsSLO https://raw.githubusercontent.com/OneManStudioDotSe/mini-numbers/main/docker-compose.yml
   echo "DOMAIN=stats.example.com" > .env
   docker compose up -d
   ```
4. **Open `https://stats.example.com`** and create your account. Do it right away: whoever gets there first creates
   it, and the setup closes 30 minutes after the start.

If something is off:

- **The page doesn't load.** Open ports 80 and 443 in your provider's firewall (Hetzner, DigitalOcean and others have
  one in their control panel).
- **Setup closed before you got to it.** `docker compose restart mini-numbers` opens it for another 30 minutes.
- **A login shows and you never made an account.** Someone else did. Remove the install with
  `docker compose down -v` (this deletes its data) and start again.

{: .tip }
Prefer PostgreSQL over SQLite? Download `docker-compose.postgres.yml` instead, add
`DB_PG_PASSWORD=YOUR_LONG_RANDOM_PASSWORD` to `.env`, and start it with
`docker compose -f docker-compose.postgres.yml up -d`. SQLite is fine for most sites.

---

## Let an AI agent install it

If you use an AI coding agent that can run commands on your server (Claude Code, Codex, Cursor and similar), paste
this prompt into it. It follows the Docker steps above, checks each one, and leaves the account for you to create,
so no password passes through the agent.

```text
Install Mini Numbers, a self-hosted web analytics server, on my server with Docker Compose.
The official guide is https://onemanstudiodotse.github.io/mini-numbers/deployment.html

First ask me for:
- the domain to use, for example stats.example.com
- how to reach the server (SSH user and host), unless you are already running on it

Then work through these steps. After each one, check that it worked. If a check fails, stop and
tell me what you saw; do not work around it.

1. Check the server: Ubuntu or Debian, at least 1 GB of RAM, and nothing listening on ports 80
   and 443. If another web server uses those ports, stop and ask me: the compose file cannot be
   used as it is.
2. Check DNS: `dig +short DOMAIN` must print this server's public IP address. If it does not,
   tell me which A record to add and wait for me.
3. If `docker compose version` fails, install Docker: curl -fsSL https://get.docker.com | sh
4. If ufw is active, allow 80/tcp, 443/tcp and 443/udp. Remind me to open the same ports in my
   hosting provider's firewall panel.
5. Create the folder ~/mini-numbers and, inside it:
   - download https://raw.githubusercontent.com/OneManStudioDotSe/mini-numbers/main/docker-compose.yml
   - write a file .env with the single line DOMAIN=<my domain>, then chmod 600 .env
6. Run `docker compose up -d`. Wait until `docker compose ps` shows mini-numbers as healthy and
   the Caddy log shows a certificate was obtained (`docker compose logs caddy`).
7. Check `curl -s https://DOMAIN/health`: it must answer with JSON that includes a version.

Rules:
- Do not create the account, and do not set ADMIN_PASSWORD or any other password. I create my
  account myself in the browser.
- Do not change or stop anything else that runs on this server.
- Use the image tag in the compose file (latest); do not build from source.

When it is running, tell me:
- to open https://DOMAIN now and create my account, because setup closes 30 minutes after the
  start (`docker compose restart mini-numbers` opens it again)
- the folder you installed into
- how to upgrade: `docker compose pull && docker compose up -d`
- how to back up, from the "After installing" section of the guide, and offer to schedule it
  nightly with cron
```

Afterwards, [verify the install](#after-installing) with the smoke test.

---

## Other ways to run it

Everywhere, your settings and data live in one folder: `/app/data` in the Docker image. Give it persistent storage.

Open the one that fits.

<details markdown="block">
<summary>A server panel (Coolify, Dokploy, CapRover, Easypanel)</summary>

Create a new app from a **Docker image**, add your domain in the panel (it takes care of HTTPS) and deploy:

| Setting | Value |
|---------|-------|
| Image | `ghcr.io/onemanstudiodotse/mini-numbers:latest` |
| Port | `8080` |
| Persistent storage (volume) | mount at `/app/data` |
| Environment variable | `TRUST_PROXY=true` |

Then open the domain and create your account. Setup stays open for 30 minutes after the app starts; restart the app to
open it again.

</details>

<details markdown="block">
<summary>Railway, Render, Fly.io</summary>

{: .note }
These steps follow each platform's documentation. They have not been tried on the platforms themselves.

- **Railway:** New project → **Deploy a Docker image** → `ghcr.io/onemanstudiodotse/mini-numbers:latest`. Add a
  **Volume** at `/app/data` and the variable `TRUST_PROXY=true`, then generate a domain under **Networking**.
- **Render** (paid plan, because free services can't keep files): fork the repository, then **New → Blueprint** and
  pick your fork. Render reads `render.yaml`, asks for `ADMIN_USERNAME` and `ADMIN_PASSWORD`, and skips the setup
  screen: sign in with that password.
- **Fly.io:**
  ```bash
  git clone https://github.com/OneManStudioDotSe/mini-numbers.git && cd mini-numbers
  fly launch --copy-config --no-deploy        # choose a unique app name when asked
  fly volumes create analytics_data --size 1
  fly deploy
  ```
  Fly stops the app when nobody visits. Scheduled email reports and data clean-up only run while it's awake; set
  `min_machines_running = 1` in `fly.toml` if you use them.

</details>

<details markdown="block">
<summary>Without Docker (Java and systemd)</summary>

For Ubuntu 24.04. On Ubuntu 22.04 or Debian 12, install Caddy from
[caddyserver.com/docs/install](https://caddyserver.com/docs/install) and Java 21 from
[adoptium.net](https://adoptium.net) first, then skip the `apt install` line.

```bash
sudo apt update && sudo apt install -y openjdk-21-jre-headless caddy
sudo useradd --system --home /opt/mini-numbers --shell /usr/sbin/nologin mini-numbers
sudo mkdir -p /opt/mini-numbers
sudo curl -fL -o /opt/mini-numbers/mini-numbers.jar \
  https://github.com/OneManStudioDotSe/mini-numbers/releases/latest/download/mini-numbers.jar
sudo chown -R mini-numbers:mini-numbers /opt/mini-numbers
sudo curl -fsSL -o /etc/systemd/system/mini-numbers.service \
  https://raw.githubusercontent.com/OneManStudioDotSe/mini-numbers/main/deploy/mini-numbers.service
sudo systemctl daemon-reload && sudo systemctl enable --now mini-numbers
```

Then replace the contents of `/etc/caddy/Caddyfile` with the lines below, run `sudo systemctl reload caddy` and open
`https://stats.example.com`. Your settings (`.env`) and database (`stats.db`) are stored in `/opt/mini-numbers`.

```
stats.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

</details>

<details markdown="block">
<summary>Behind your own web server</summary>

Already running nginx, Apache, Traefik or cPanel on a server you control? Those use ports 80 and 443, so don't use
the compose file. Run Mini Numbers on a local port and forward your (sub)domain to `http://127.0.0.1:8080`:

```bash
docker run -d --name mini-numbers --restart unless-stopped \
  -p 127.0.0.1:8080:8080 -v mini-numbers-data:/app/data -e TRUST_PROXY=true \
  ghcr.io/onemanstudiodotse/mini-numbers:latest
```

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

`TRUST_PROXY=true` makes Mini Numbers read the visitor's address from the `X-Forwarded-For` header your proxy adds.
Without it every visitor looks like your proxy: one "unique visitor", no countries. Only turn it on when a proxy sits
in front, otherwise visitors could fake their address.

</details>

<details markdown="block">
<summary>Shared hosting (cPanel)</summary>

Shared hosting can't run Mini Numbers: it only runs PHP websites, and Mini Numbers is a program that keeps running.
Keep your website there, run Mini Numbers on a small VPS (from about €4 a month) with
[Docker on a VPS](#docker-on-a-vps), and add the tracking script to your website as usual.

</details>

<details markdown="block">
<summary>Your own computer, to try it</summary>

```bash
docker run --rm -p 8080:8080 -v mini-numbers-data:/app/data ghcr.io/onemanstudiodotse/mini-numbers:latest
```

Or with Java 21: download `mini-numbers.jar` from the
[latest release](https://github.com/OneManStudioDotSe/mini-numbers/releases/latest) and run
`java -jar mini-numbers.jar`. Then open [http://localhost:8080](http://localhost:8080).

{: .note }
Signing in only works over HTTPS or on `localhost`, because the login cookie is secure-only. Opened by IP address over
plain HTTP, the login page tells you so.

</details>

<details markdown="block">
<summary>Skipping the setup screen</summary>

Set `ADMIN_PASSWORD=YOUR_LONG_PASSWORD` and `SERVER_SALT=YOUR_SALT` (the output of `openssl rand -hex 64`) before the
first start, in `.env` or as the platform's variables, and Mini Numbers starts ready to sign in as `admin`.

</details>

---

## After installing

**Upgrade.** Make a backup first, then:

- Docker Compose: `docker compose pull && docker compose up -d` (with the PostgreSQL file, add
  `-f docker-compose.postgres.yml` after `docker compose`)
- Java: download the new `mini-numbers.jar` over the old one, then `sudo systemctl restart mini-numbers`

Database changes are applied when the new version starts, and tracked websites get the new tracking script by
themselves. What changed is in the
[changelog](https://github.com/OneManStudioDotSe/mini-numbers/blob/main/CHANGELOG.md). To go back, restore your backup
and run the previous version (for Docker, pin it, e.g. `mini-numbers:1.6.0`).

**Back up.** Your settings and data are two files, `.env` and `stats.db`. Copy them with the service stopped:

```bash
# Docker Compose, inside the mini-numbers folder
docker compose stop mini-numbers
docker run --rm --volumes-from mini-numbers -v "$PWD":/backup alpine \
  tar czf /backup/mini-numbers-backup.tgz -C /app/data .
docker compose start mini-numbers
```

- Java: `sudo systemctl stop mini-numbers && sudo tar czf ~/mini-numbers-backup.tgz -C /opt/mini-numbers .env stats.db && sudo systemctl start mini-numbers`
- PostgreSQL: `docker compose -f docker-compose.postgres.yml exec -T postgres pg_dump -U analytics mini_numbers > backup.sql`,
  and run the Docker Compose backup too: it saves the `.env`, which holds the `SERVER_SALT`.
- Without stopping (SQLite): `sqlite3 stats.db ".backup mini-numbers-backup.db"`.

**Restore** (Docker Compose; replaces everything in the volume):

```bash
docker compose stop mini-numbers
docker run --rm --volumes-from mini-numbers -v "$PWD":/backup alpine \
  sh -c 'rm -rf /app/data/* && tar xzf /backup/mini-numbers-backup.tgz -C /app/data'
docker compose start mini-numbers
```

**Verify.** `scripts/smoke.sh` checks a running server end to end in about 30 seconds. Create a project named
"Smoke test" first (the test's page views land there), then:

```bash
curl -fsSLO https://raw.githubusercontent.com/OneManStudioDotSe/mini-numbers/main/scripts/smoke.sh && chmod +x smoke.sh
BASE_URL=https://stats.example.com PROJECT_KEY=YOUR_SMOKE_PROJECT_KEY ./smoke.sh
```

It asks for the admin password and prints one line per check. Run it after every upgrade. It signs in as `admin`;
with another username, put `ADMIN_USER=yourname` in front.

**Monitor.** `GET /health` answers `{"status":"healthy","state":"READY",…}` once setup is complete. Point an uptime
monitor at it, using GET (HEAD is refused).

**Settings** are listed in [Configuration](configuration). Something not working? See
[Troubleshooting](troubleshooting).
