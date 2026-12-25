# Locator dashboard

Run Playwright tests normally. Successful self-healing resolutions are recorded under the ignored `alr/locator-dashboard-data/` directory.

Start the standalone local dashboard from the project root:

```sh
node alr/locatorDashboard.cjs
```

Open `http://127.0.0.1:4173`. The dashboard shows the latest healed locator for each key. **Update primary** previews the change to the matching `src/pages/<PageName>.ts` property; the source file is written only after confirmation. Sensitive locator values are redacted and cannot be updated from the dashboard.

To choose another port:

```sh
LOCATOR_DASHBOARD_PORT=4174 node alr/locatorDashboard.cjs
```
