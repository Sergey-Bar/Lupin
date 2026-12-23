import { describe, expect, it } from 'vitest';
import {
  deviceCloudProvider,
  deviceCloudProviders,
  deviceMatrixPreview,
  w3cCapabilities,
} from './device-clouds.js';
import { DeviceMatrixSchema } from '@lupin/shared-contracts';

const base = {
  version: 1 as const,
  framework: 'appium' as const,
  app: { id: 'app-build-1' },
  devices: [
    {
      id: 'Pixel 8',
      platform: 'android' as const,
      osVersion: '14',
      realDevice: true,
      provider: 'browserstack' as const,
    },
    {
      id: 'iPhone 15',
      platform: 'ios' as const,
      realDevice: false,
      provider: 'saucelabs' as const,
    },
  ],
  shards: 1,
};

describe('device cloud capability previews', () => {
  it('lists the four providers as Appium W3C hubs with their options namespace', () => {
    expect(deviceCloudProviders().map((provider) => provider.id)).toEqual([
      'browserstack',
      'saucelabs',
      'lambdatest',
      'kobiton',
    ]);
    expect(deviceCloudProvider('browserstack')).toMatchObject({
      hubUrl: 'https://hub-cloud.browserstack.com/wd/hub',
      optionsKey: 'bstack:options',
      transport: 'w3c-webdriver',
    });
    expect(deviceCloudProvider('firebase')).toBeUndefined();
  });

  it('builds Android and iOS Appium capabilities, with platformVersion only when named', () => {
    const matrix = DeviceMatrixSchema.parse(base);
    expect(w3cCapabilities(matrix, matrix.devices[0]!)).toEqual({
      platformName: 'Android',
      'appium:automationName': 'UiAutomator2',
      'appium:deviceName': 'Pixel 8',
      'appium:platformVersion': '14',
      'appium:app': 'app-build-1',
    });
    expect(w3cCapabilities(matrix, matrix.devices[1]!)).toEqual({
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:deviceName': 'iPhone 15',
      'appium:app': 'app-build-1',
    });
  });

  it('uses the app build URL when given and the device display name over its id', () => {
    const matrix = DeviceMatrixSchema.parse({
      ...base,
      app: { id: 'build-1', url: 'https://cdn.example.com/app.apk' },
      devices: [{ ...base.devices[0], name: 'Pixel eight' }],
    });
    expect(w3cCapabilities(matrix, matrix.devices[0]!)).toMatchObject({
      'appium:deviceName': 'Pixel eight',
      'appium:app': 'https://cdn.example.com/app.apk',
    });
  });

  it('marks Maestro and Detox as vendor-api with no capabilities preview', () => {
    for (const framework of ['maestro', 'detox'] as const) {
      const matrix = DeviceMatrixSchema.parse({ ...base, framework });
      expect(w3cCapabilities(matrix, matrix.devices[0]!)).toBeNull();
      expect(deviceMatrixPreview(matrix).map((preview) => preview.transport)).toEqual([
        'vendor-api',
        'vendor-api',
      ]);
    }
  });

  it('returns one preview per device in matrix order with each provider hub', () => {
    const matrix = DeviceMatrixSchema.parse(base);
    expect(deviceMatrixPreview(matrix)).toEqual([
      {
        deviceId: 'Pixel 8',
        provider: 'browserstack',
        hubUrl: 'https://hub-cloud.browserstack.com/wd/hub',
        transport: 'w3c-webdriver',
        capabilities: expect.objectContaining({ platformName: 'Android' }),
      },
      {
        deviceId: 'iPhone 15',
        provider: 'saucelabs',
        hubUrl: 'https://ondemand.us-west-1.saucelabs.com/wd/hub',
        transport: 'w3c-webdriver',
        capabilities: expect.objectContaining({ platformName: 'iOS' }),
      },
    ]);
  });
});
