---
title: Getting started
layout: default
nav_order: 3
---

# Getting started

From a running server to your first visitor in four steps.

---

## 1. Install

Follow the [Install guide](deployment) for your kind of server. To look around on your own computer first:

```bash
docker run --rm -p 8080:8080 -v mini-numbers-data:/app/data ghcr.io/onemanstudiodotse/mini-numbers:latest
```

and open `http://localhost:8080`.

---

## 2. Create your account

The first time you open Mini Numbers, one screen asks for three things:

1. **Username** — the name you sign in with. There is no preset one; letters, numbers, `-` and `_`.
2. **Password** — at least 8 characters. **Generate** fills in a strong one and shows it, so you can save it in
   your password manager.
3. **Setup token** — see below.

Press **Create account**. Mini Numbers starts straight away and shows the login page.

Everything else has a default and sits behind **Advanced settings** on the same screen: storage (SQLite, one file,
right for most sites, or PostgreSQL), the privacy mode (Standard, Strict or Paranoid; see [Privacy](privacy)), the
port, allowed origins for the admin API, development mode and request limits. Open it only if you need to change
one.

The setup token proves the server is yours, so nobody else can finish the setup before you. It is printed when
Mini Numbers starts: `docker compose logs mini-numbers | grep "Setup token"` with Docker, otherwise the terminal
or log of the server. It changes at every start; set `SETUP_TOKEN` to choose your own.

Your choices are saved in a `.env` file. Hash rotation, data retention and email settings aren't on that
screen; add them to `.env` later if you need them (see [Configuration](configuration)).

{: .note }
Opened over plain HTTP (no HTTPS yet), the screen switches development mode on so that you can sign in, and says so.
Put the server behind HTTPS before you use it for a real site.

---

## 3. Create a project

Sign in, click **New project**, and enter your website's name and domain. Mini Numbers shows the tracking
snippet for that project, for example:

```html
<script async src="https://stats.example.com/tracker/tracker.min.js"
  data-project-key="YOUR_PROJECT_KEY"></script>
```

Paste it into every page of your website, just before `</head>`. Open your site, then the dashboard: your
visit shows up within seconds under **Real-Time**.

No real site yet? **Demo project** in the sidebar creates a project filled with realistic sample data.

---

## 4. Track what matters (optional)

Count actions such as sign-ups or purchases from your site's JavaScript:

```javascript
MiniNumbers.track("signup");
MiniNumbers.track("purchase", { revenue: 29.99, currency: "EUR" });
```

They appear under **Events**. Turn them into **conversion goals** from the **Conversions** section. All tracker options are in [For developers](developers).
