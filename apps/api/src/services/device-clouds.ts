import {
  type DeviceMatrix,
  type MobileDevice,
  type MobileMatrixPreview,
  type MobileProvider,
} from '@lupin/shared-contracts';

/**
 * The four device clouds from plan 11.0 P3/P4, as Appium/W3C WebDriver hubs.
 *
 * The hub URLs are the providers' published Appium endpoints; `optionsKey` names the
 * vendor-options namespace a capability request adds under it (`bstack:options` and so on).
 * Nothing here contacts a provider: `mobileMatrixPreview` is pure and returns the W3C
 * `alwaysMatch` capabilities for each Appium device so a mis-set matrix is refused before a
 * paid session starts. Maestro and Detox do not speak W3C WebDriver and run through a
 * provider's own API, so their preview is `vendor-api` with no capabilities.
 *
 * **Not verified against a live account.** No provider credential exists in this repository,
 * so the URLs are the published values and the session flow is tested with a fake fetch; a
 * recorded live device-farm run is still what `quality.mobile` waits for.
 */
const CLOUDS: readonly MobileProvider[] = [
  {
    id: 'browserstack',
    name: 'BrowserStack',
    hubUrl: 'https://hub-cloud.browserstack.com/wd/hub',
    optionsKey: 'bstack:options',
    transport: 'w3c-webdriver',
  },
  {
    id: 'saucelabs',
    name: 'Sauce Labs',
    hubUrl: 'https://ondemand.us-west-1.saucelabs.com/wd/hub',
    optionsKey: 'sauce:options',
    transport: 'w3c-webdriver',
  },
  {
    id: 'lambdatest',
    name: 'LambdaTest',
    hubUrl: 'https://mobile-hub.lambdatest.com/wd/hub',
    optionsKey: 'lt:options',
    transport: 'w3c-webdriver',
  },
  {
    id: 'kobiton',
    name: 'Kobiton',
    hubUrl: 'https://api.kobiton.com/wd/hub',
    optionsKey: 'kobiton:options',
    transport: 'w3c-webdriver',
  },
];

export function deviceCloudProviders(): readonly MobileProvider[] {
  return CLOUDS;
}

export function deviceCloudProvider(id: string): MobileProvider | undefined {
  return CLOUDS.find((provider) => provider.id === id);
}

/**
 * W3C `alwaysMatch` capabilities for an Appium device, or `null` for a framework that is not
 * a WebDriver client. The app is the build URL when one was given, and the provider build id
 * otherwise; `platformVersion` is included only when the matrix named one.
 */
export function w3cCapabilities(
  matrix: DeviceMatrix,
  device: MobileDevice,
): Record<string, unknown> | null {
  if (matrix.framework !== 'appium') return null;
  const android = device.platform === 'android';
  const capabilities: Record<string, unknown> = {
    platformName: android ? 'Android' : 'iOS',
    'appium:automationName': android ? 'UiAutomator2' : 'XCUITest',
    'appium:deviceName': device.name ?? device.id,
    'appium:app': matrix.app.url ?? matrix.app.id,
  };
  if (device.osVersion !== undefined) capabilities['appium:platformVersion'] = device.osVersion;
  return capabilities;
}

/** One preview per device in the matrix, in matrix order, with its provider's hub. */
export function deviceMatrixPreview(matrix: DeviceMatrix): MobileMatrixPreview[] {
  return matrix.devices.map((device) => {
    const provider = deviceCloudProvider(device.provider);
    if (provider === undefined) {
      // The contract enum makes this unreachable; keeping the throw makes a future provider
      // added to one list and not the other a loud failure rather than a missing hub.
      throw new Error(`no device cloud is configured for provider ${device.provider}`);
    }
    const appium = matrix.framework === 'appium';
    return {
      deviceId: device.id,
      provider: provider.id,
      hubUrl: provider.hubUrl,
      transport: appium ? 'w3c-webdriver' : 'vendor-api',
      capabilities: w3cCapabilities(matrix, device),
    };
  });
}
