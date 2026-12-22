---
title: Mobile approvals and devices
description: The installable approvals shell, the device matrix and the four device-cloud hubs, and what still needs a recorded device-farm run.
---

# Mobile approvals and devices

The mobile surface has two halves: approvals that work from a phone without a store build, and
a device matrix that names where mobile tests run. The first is shipped; the second prepares a
run and stops short of claiming one until a provider session is recorded.

## Approvals from a phone

`apps/mobile` is the installable PWA shell. It carries the offline approval queue
(`OfflineApprovalQueue` in `apps/mobile/src/shell.mjs`): an approval taken while offline is kept
in local storage and flushed when the API is reachable again, and a decision the API already
holds (404 or 409) is dropped rather than retried forever. The shell also registers a push
subscription through its service worker. There is no store-distributed native app yet; that is a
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
`lambdatest` or `kobiton`. `realDevice` defaults to false, `shards` defaults to 1, and a
duplicate device on the same provider and platform is refused. Validate the file offline, with
no provider credential and no network call:

```sh
lupin mobile verify --matrix .lupin/devices.json --json
```

The API validates the same contract: `POST /api/v1/mobile/matrix/validate` (viewer) returns the
normalised matrix and one preview per device. For **Appium** devices the preview is the W3C
`alwaysMatch` capability set (`platformName`, `appium:automationName` of `UiAutomator2` or
`XCUITest`, `appium:deviceName`, `appium:platformVersion` when named, and `appium:app`).
**Maestro** and **Detox** are not W3C WebDriver clients; their preview names the provider hub
with transport `vendor-api` and carries no capabilities. `GET /api/v1/mobile/providers` (viewer)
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
