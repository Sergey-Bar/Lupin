---
title: Mobile approvals and devices
description: The mobile shell primitives, the device matrix and the four device-cloud hubs, and what still needs a recorded device-farm run.
---

# Mobile approvals and devices

The mobile surface has two halves: approval primitives for a phone and a device matrix that
names where mobile tests run. The first is a tested module that a served app has not wired in
yet; the second prepares a run and stops short of claiming one until a provider session is
recorded.

## Approval primitives

`apps/mobile` holds the shell primitives and a web app manifest. `OfflineApprovalQueue` in
`apps/mobile/src/shell.mjs` keeps an approval taken offline in local storage and flushes it when
the API is reachable again; a decision the API already holds (404 or 409) is dropped rather
than retried forever. `subscribeToPush` and `registerMobileShell` are exported helpers for a
service worker and push subscription, but **nothing in a served app calls them yet** — the web
app does not register `/sw.js` or serve the mobile manifest, so push registration and the
phone install path remain deferred. There is no store-distributed native app either; that is a
recorded distribution decision, not an omission.

## Device matrix

A matrix names one framework, the app under test and one or more devices, each with the device
cloud that hosts it. Write it to `.lupin/devices.json`:

```json
{
  "version": 1,
  "framework": "appium",
  "app": { "id": "bs://build-1", "url": "https://cdn.example.com/app.apk" },
  "devices": [
    { "id": "Pixel 8", "platform": "android", "osVersion": "14", "provider": "browserstack" },
    { "id": "iPhone 15", "platform": "ios", "provider": "saucelabs" }
  ],
  "shards": 2
}
```

`framework` is `appium`, `maestro` or `detox`; `provider` is `browserstack`, `saucelabs`,
`lambdatest` or `kobiton`. `app.url` is https only and never carries credentials. `realDevice`
defaults to false and `shards` to 1 when normalised by the API or CLI, and a duplicate device
on the same provider and platform is refused. Validate the file offline, with
no provider credential and no network call:

```sh
lupin mobile verify --matrix .lupin/devices.json --json
```

The API validates the same contract: `POST /api/v1/mobile/matrix/validate` (viewer) returns the
normalised matrix and one preview per device. For **Appium** devices the preview is the base W3C
`alwaysMatch` capability set (`platformName`, `appium:automationName` of `UiAutomator2` or
`XCUITest`, `appium:deviceName`, `appium:platformVersion` when named, and `appium:app`).
Vendor options — where a provider expects flags such as its real-device switch — go in the
provider's own namespace named by `optionsKey` (`bstack:options` and so on) and are not added
to this preview. **Maestro** and **Detox** are not W3C WebDriver clients; their preview names
the provider hub with transport `vendor-api` and carries no capabilities. `GET /api/v1/mobile/providers` (viewer)
lists the four hubs and the vendor-options namespace each uses (`bstack:options`,
`sauce:options`, `lt:options`, `kobiton:options`).

## Device clouds

| Provider     | Appium hub                                        | Options namespace |
| ------------ | ------------------------------------------------- | ----------------- |
| BrowserStack | `https://hub-cloud.browserstack.com/wd/hub`       | `bstack:options`  |
| Sauce Labs   | `https://ondemand.us-west-1.saucelabs.com/wd/hub` | `sauce:options`   |
| LambdaTest   | `https://mobile-hub.lambdatest.com/wd/hub`        | `lt:options`      |
| Kobiton      | `https://api.kobiton.com/wd/hub`                  | `kobiton:options` |

The hub URLs are the providers' published endpoints. No provider credential lives in this
repository, so no live session has been started from here and the URLs are not a recorded
interoperability claim.

## What is deferred, and what would close it

The tool catalog carries deferred `appium`, `maestro` and `detox` recipe rows; the matrix and
preview prepare their inputs, but no device farm is wired into the runner yet. The mobile agent
still answers `501 AGENT_NOT_CONFIGURED`, `quality.mobile` stays `deferred`, and the tool matrix
marks all three tools `deferred`. Closing it needs one recorded device-farm run against a real
provider account, with the recipe recording and report the tool matrix requires — the same bar
every `execute` row meets.

## Related

- [Tools and support levels](tools.md)
- [What is not covered](not-covered.md)
- [Send results from any CI (CLI)](cli.md)
