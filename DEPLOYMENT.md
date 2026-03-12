# PDF Upload Automator — Deployment Guide

## 📁 Files
- `dashboard.html` → Frontend UI (open in browser or host as static file)
- `server.js` → Node.js + Playwright backend
- `package.json` → Dependencies

---

## 🚀 Local Setup

```bash
# 1. Install dependencies (also installs Chromium via Playwright)
npm install

# 2. Start the server
npm start
# → Running on http://localhost:3000

# 3. Open dashboard.html in your browser
# → Set API URL to: http://localhost:3000
```

---

## ☁️ Deploy on Railway

### Step 1 — Push to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USER/pdf-automator.git
git push -u origin main
```

### Step 2 — Create Railway project
1. Go to https://railway.app → "New Project"
2. Select "Deploy from GitHub repo" → pick your repo
3. Railway auto-detects Node.js

### Step 3 — Set environment variables (optional)
In Railway dashboard → Variables:
```
PORT=3000
NODE_ENV=production
```

### Step 4 — Add Playwright system deps
Create a file `nixpacks.toml` in your project root:
```toml
[phases.setup]
nixPkgs = [
  "chromium",
  "nss",
  "nspr",
  "atk",
  "cups",
  "xorg.libXcomposite",
  "xorg.libXdamage",
  "xorg.libXrandr",
  "xorg.libXcursor",
  "xorg.libXi",
  "xorg.libXtst",
  "xorg.libX11",
  "libgbm",
  "expat",
  "dbus",
  "at-spi2-core",
  "libxkbcommon",
  "pango",
  "cairo"
]
```

### Step 5 — Deploy
Railway will build and deploy automatically. You'll get a URL like:
`https://pdf-automator-production.up.railway.app`

→ Paste this URL into the **Backend API URL** field in the dashboard.

---

## ☁️ Deploy on Render

### Step 1 — Push to GitHub (same as above)

### Step 2 — Create Render Web Service
1. Go to https://render.com → "New Web Service"
2. Connect your GitHub repo
3. Settings:
   - **Environment**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance type**: Standard (needs at least 512MB RAM for Playwright)

### Step 3 — Add Playwright Chromium deps
Render uses Debian. Create a `render.yaml` in project root:
```yaml
services:
  - type: web
    name: pdf-automator
    env: node
    buildCommand: npm install && npx playwright install-deps chromium
    startCommand: npm start
    envVars:
      - key: PORT
        value: 10000
      - key: PLAYWRIGHT_BROWSERS_PATH
        value: /opt/render/project/.playwright
```

### Step 4 — Deploy
After push, Render auto-deploys. Your URL will be:
`https://pdf-automator.onrender.com`

→ Set this as your API URL in the dashboard frontend.

---

## 🔧 Troubleshooting

**Playwright can't find elements on the page?**
- The `extractLink` function uses generic selectors. If the tlajomulco form uses custom selectors, open the page in a normal browser, inspect the upload `<input>` and submit `<button>`, and update the selectors in `server.js` accordingly.
- Screenshots are saved to `/tmp/debug_screenshot.png` and `/tmp/debug_submit.png` when elements aren't found.

**CORS errors?**
- The backend has CORS enabled for all origins. If you need to restrict it, edit the `cors()` options in `server.js`.

**Memory issues on Render free tier?**
- Playwright needs ~300-400MB RAM. Use the Standard plan on Render, or Railway Hobby ($5/mo).

---

## 📡 API Reference

### `GET /health`
Returns `{ status: "ok" }` — used by the dashboard to check connectivity.

### `POST /upload`
Upload a single PDF.
- Body: `multipart/form-data` with field `pdf`
- Returns: `{ success, fileName, link, timestamp }`

### `POST /upload-bulk`
Upload up to 20 PDFs at once.
- Body: `multipart/form-data` with field `pdfs[]`
- Returns: `{ results: [...] }`
