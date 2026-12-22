import { describe, expect, it } from 'vitest';
import {
  DeviceMatrixSchema,
  MobileMatrixValidationResponseSchema,
  MobileProvidersResponseSchema,
} from './mobile.js';

const matrix = {
  version: 1,
  framework: 'appium',
  app: { id: 'bs://app-1', url: 'https://cdn.example.com/app.apk' },
  devices: [
    { id: 'Pixel 8', platform: 'android', osVersion: '14', provider: 'browserstack' },
    { id: 'iPhone 15', platform: 'ios', osVersion: '17', provider: 'saucelabs' },
  ],
};

describe('mobile device matrix contracts', () => {
  it('parses a matrix and defaults shards and realDevice', () => {
    const parsed = DeviceMatrixSchema.parse(matrix);
    expect(parsed.shards).toBe(1);
    expect(parsed.devices[0]?.realDevice).toBe(false);
    expect(parsed.devices.map((device) => device.provider)).toEqual(['browserstack', 'saucelabs']);
  });

  it('refuses a duplicate device on the same provider and platform, and a credential URL', () => {
    const duplicate = DeviceMatrixSchema.safeParse({
      ...matrix,
      devices: [matrix.devices[0], { ...matrix.devices[0], name: 'second' }],
    });
    expect(duplicate.success).toBe(false);
    expect(duplicate.error?.issues[0]?.message).toMatch(/duplicate device/u);
    expect(
      DeviceMatrixSchema.safeParse({
        ...matrix,
        app: { id: 'a', url: 'https://user:pass@cdn.example.com/app.apk' },
      }).success,
    ).toBe(false);
    expect(DeviceMatrixSchema.safeParse({ ...matrix, devices: [] }).success).toBe(false);
  });

  it('allows the same device id on two platforms or providers', () => {
    const parsed = DeviceMatrixSchema.parse({
      ...matrix,
      devices: [
        matrix.devices[0],
        { ...matrix.devices[0], provider: 'lambdatest' },
        { ...matrix.devices[0], platform: 'ios' },
      ],
    });
    expect(parsed.devices).toHaveLength(3);
  });

  it('parses provider metadata and a validation response with nullable capabilities', () => {
    expect(
      MobileProvidersResponseSchema.parse({
        providers: [
          {
            id: 'kobiton',
            name: 'Kobiton',
            hubUrl: 'https://api.kobiton.com/wd/hub',
            optionsKey: 'kobiton:options',
            transport: 'w3c-webdriver',
          },
        ],
      }).providers,
    ).toHaveLength(1);
    const validation = MobileMatrixValidationResponseSchema.parse({
      matrix: DeviceMatrixSchema.parse(matrix),
      previews: [
        {
          deviceId: 'iPhone 15',
          provider: 'saucelabs',
          hubUrl: 'https://ondemand.us-west-1.saucelabs.com/wd/hub',
          transport: 'vendor-api',
          capabilities: null,
        },
      ],
    });
    expect(validation.previews[0]?.capabilities).toBeNull();
  });

  it('refuses an unknown provider, framework and shard count', () => {
    expect(
      DeviceMatrixSchema.safeParse({
        ...matrix,
        devices: [{ ...matrix.devices[0], provider: 'firebase' }],
      }).success,
    ).toBe(false);
    expect(DeviceMatrixSchema.safeParse({ ...matrix, framework: 'xcuitest' }).success).toBe(false);
    expect(DeviceMatrixSchema.safeParse({ ...matrix, shards: 0 }).success).toBe(false);
  });
});
