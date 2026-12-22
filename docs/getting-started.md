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

The first time you open Mini Numbers, it says hello and shows what comes next. Press **Get started**, and one
screen asks for two things:

1. **Username** — the name you sign in with. There is no preset one; letters, numbers, `-` and `_`.
2. **Password** — at least 8 characters. **Generate** fills in a strong one and shows it, so you can save it in
   your password manager.

Press **Create account**. Mini Numbers starts straight away and shows the login page.

The same screen asks how much to keep about each visitor: Standard, Strict or Paranoid, each with what it stores
(see [Privacy](privacy)). Standard is preselected and right for most sites.

Everything else has a default and sits behind **Advanced settings**: storage (SQLite, one file, right for most
sites, or PostgreSQL), the port, allowed origins for the admin API, development mode and request limits. Open it
only if you need to change one.

Do this soon after starting the server: whoever opens the page first creates the account. To keep strangers out, the
setup closes 30 minutes after the server starts. Restart the server to open it again
(`docker compose restart mini-numbers` with Docker Compose).

Your choices are saved in a `.env` file. Hash rotation, data retention and email settings aren't on that
screen; add them to `.env` later if you need them (see [Configuration](configuration)).

{: .note }
Opened over plain HTTP (no HTTPS yet), the screen switches development mode on so that you can sign in, and says so.
Put the server behind HTTPS before you use it for a real site.

---

## 3. Create a project

Sign in, click **New project**, choose **Website** or **App**, enter a name and the domain (an app's bundle ID is
optional), and press **Next**. Mini Numbers shows the tracking code for that project; you can find it again later in
**Settings → Connect**. For a website it is one line, for example:

```html
<script async src="https://stats.example.com/tracker/tracker.min.js"
  data-project-key="YOUR_PROJECT_KEY"></script>
```

Paste it into every page of your website, just before `</head>`. Open your site, then the dashboard: your
visit shows up within seconds under **Real-Time**. For an Android, iOS or Flutter app, the **Android**, **iOS** and
**Flutter** tabs show the file to copy and three lines to add (see [Tracking from a native app](developers#tracking-from-a-native-app)).

No real site yet? **Demo project** in the sidebar creates a project filled with realistic sample data.

---

## 4. Track what matters (optional)

Count actions such as sign-ups or purchases from your site's JavaScript:

```javascript
MiniNumbers.track("signup");
MiniNumbers.track("purchase", { revenue: 29.99, currency: "EUR" });
```

They appear under **Events**. Turn them into **conversion goals** from the **Conversions** section. All tracker options are in [For developers](developers).
