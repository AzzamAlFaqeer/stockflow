# Screenshot capture (GitHub Actions)

`../../.github/workflows/screenshots.yml` builds the Flutter web app, starts
the API in demo mode (in-memory data), drives the web build with Playwright
and uploads the screenshots as a workflow artifact named `app-screenshots`.

Run it: Actions tab -> "screenshots" -> Run workflow. It never runs on push.

## How a capture step works

A Flutter web app draws to a canvas, so widgets are not DOM elements. The
script clicks the `flt-semantics-placeholder` once, after which every widget
has a `<flt-semantics>` node carrying its label. Steps click widgets by their
visible label and screenshot after each navigation.

`steps.json` is the shot list. One entry per screenshot:

```json
{
  "stopOnFailure": true,
  "steps": [
    { "shot": "01-login.png", "actions": [] },
    { "shot": "02-register-filled.png", "actions": [
      { "tap": "Create account" },
      { "type": { "into": "Email", "text": "demo@example.com" } },
      { "tap": "Register", "settle": 2000 }
    ] },
    { "shot": "03-detail.png", "actions": [
      { "tapContains": "Whole blood" },
      { "scroll": 600 }
    ] }
  ]
}
```

Actions in one step, in order:

- `{ "tap": "label" }` - click the widget whose label equals the text.
- `{ "tapContains": "text" }` - click the widget whose label contains it
  (use for list tiles that include amounts/dates in the label).
- `{ "type": { "into": "field label", "text": "..." } }` - type into a field.
- `{ "scroll": 600 }` - mouse-wheel down (negative scrolls up).
- `{ "wait": 1500 }` - fixed wait in ms.
- `{ "tapXY": [x, y] }` - last resort, raw coordinates (viewport 420x860).
- Any action accepts `"settle": ms` to wait after it.

Labels are the app's own UI text, in the language the app starts in. On a
failed step the script saves `FAILED-<shot>` with whatever is on screen and
prints the labels it can see, which tells you the exact text to use.

## Honesty rules (match the repo README)

- These are web-demo screenshots with demo/seed data, not device screenshots.
  Say so wherever they are published.
- Use only synthetic demo accounts/data, never real personal data.
- Screens that cannot run on the web (camera, push tokens, maps keys) should
  be listed in the README as not captured, not faked.

## Repo adjustments checklist

1. Workflow env: `FLUTTER_APP_DIR`, `API_DIR`, `API_PORT`.
2. The API demo switch: the workflow assumes `npm start` (in-memory repository) plus a
   `/health` endpoint. Rename to the API's real demo flag/route.
3. The Flutter `--dart-define=API_URL=...`: keep only if the app reads
   the API URL from a dart-define; otherwise point the app at localhost the
   way it already does (config file, default in demo flavor, etc.).
4. Fill in `steps.json` with every screen and flow of the app.
