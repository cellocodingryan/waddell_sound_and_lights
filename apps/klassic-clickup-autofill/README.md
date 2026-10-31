# Klassic ClickUp Autofill

Small Express app for pulling Klassic client shows from the Waddell Sound & Lights API, summarizing actual labor time, and tracking which shows have been submitted to the ClickUp form.

## Run

```bash
cd apps/klassic-clickup-autofill
npm install
npm start
```

Open `http://localhost:4320`.

## Desktop Launcher

After cloning or moving the repository, install (or reinstall) the Ubuntu
launcher from the app's current location:

```bash
apps/klassic-clickup-autofill/install-ubuntu-launcher.sh
```

The installer records the current absolute app directory in the installed
launchers, so they continue to work regardless of where the repository lives.
For daily use without a terminal, open the installed launcher from Ubuntu
Applications or the desktop.

To launch the source shortcut directly instead, set
`KLASSIC_CLICKUP_AUTOFILL_DIR` to the app's absolute directory before opening:

```text
apps/klassic-clickup-autofill/Klassic ClickUp Autofill.desktop
```

The launcher starts the local app as your desktop user, chooses a free port if Docker is already using `4320`, and opens Firefox to the right page. It writes logs to `data/desktop-launch.log`.

If the normal launcher appears to do nothing, open:

```text
apps/klassic-clickup-autofill/Klassic ClickUp Autofill Debug.desktop
```

It runs the same launcher with a visible terminal. Early launch details are written to `data/desktop-launcher.log`.

## Configuration

Environment variables:

- `PORT`: local port, defaults to `4320`
- `WADDELL_API_BASE`: Waddell API origin, defaults to `http://localhost:3000`
- `WADDELL_USERNAME`: Waddell login email/username for automatic login
- `WADDELL_PASSWORD`: Waddell login password for automatic login
- `CLICKUP_FORM_URL`: ClickUp form URL
- `CLICKUP_FULL_NAME`: Name to submit to the ClickUp form
- `CLICKUP_EMAIL`: Email to submit to the ClickUp form
- `CLICKUP_BROWSER`: Browser used for one-click autofill, defaults to `chromium`; use `firefox` if you specifically want Firefox
- `CLICKUP_BROWSER_PATH`: Optional explicit browser executable path
- `CLICKUP_BROWSER_HEADLESS`: Set to `true` for invisible browser automation, defaults to `false`

Copy `.env_example` to `.env` and fill in the Waddell credentials for automatic login:

```bash
cp .env_example .env
```

Example:

```bash
WADDELL_API_BASE=http://localhost:3000 npm start
```

## ClickUp Autofill

Use `Fill ClickUp` on a show to open the ClickUp form in a local Chrome/Chromium window and fill matching fields automatically. The local app uses Playwright to drive the browser because browsers do not let the localhost page directly edit a different website after it opens ClickUp.

If Playwright cannot find a browser, install one with:

```bash
npx playwright install chromium
```

If you run the app through Docker, rebuild the service after dependency changes:

```bash
docker compose -f docker-compose.dev.yaml build klassic-clickup-autofill
docker compose -f docker-compose.dev.yaml up -d klassic-clickup-autofill
```

For a visible browser window, run the app directly on your desktop instead of Docker:

```bash
docker compose -f docker-compose.dev.yaml stop klassic-clickup-autofill
cd apps/klassic-clickup-autofill
npm start
```

Docker does not automatically have access to your desktop display, so the one-click visible Firefox flow is intended for local `npm start`.

The bookmarklet helper remains as a fallback:

1. Open `Autofill Helper`.
2. Drag `Klassic Autofill` to your bookmarks bar once.
3. Use `Fill ClickUp` on a show.
4. If automatic filling fails, click the `Klassic Autofill` bookmarklet on the ClickUp form tab.

The helper matches fields by visible label text. If ClickUp uses different labels, update the labels in `Autofill Helper`.

Submission tracking is stored in `data/submissions.json`.
