import { z } from 'zod/v4';

/**
 * Mobile device matrix and device-cloud contracts (plan 11.0 P4, P3).
 *
 * A matrix names one framework (Appium, Maestro or Detox), the app under test and the devices
 * to run it on. Each device names the cloud provider that will host it. The matrix is
 * validated offline by `lupin mobile verify` and by `POST /api/v1/mobile/matrix/validate`;
 * for Appium devices the API also returns the W3C WebDriver capabilities that a provider's
 * hub expects, so a mis-set device or OS version fails before a session is billed. Maestro
 * and Detox are not W3C WebDriver clients and return no capabilities preview — they go
 * through the provider's own API.
 */
export const DEVICE_CLOUD_PROVIDERS = [
  'browserstack',
  'saucelabs',
  'lambdatest',
  'kobiton',
] as const;
export const DeviceCloudProviderSchema = z.enum(DEVICE_CLOUD_PROVIDERS);
export type DeviceCloudProvider = z.infer<typeof DeviceCloudProviderSchema>;

export const MOBILE_FRAMEWORKS = ['appium', 'maestro', 'detox'] as const;
export const MobileFrameworkSchema = z.enum(MOBILE_FRAMEWORKS);
export type MobileFramework = z.infer<typeof MobileFrameworkSchema>;

export const MobilePlatformSchema = z.enum(['android', 'ios']);
export type MobilePlatform = z.infer<typeof MobilePlatformSchema>;

export const MobileDeviceSchema = z.object({
  /** The provider's device identifier, e.g. `Pixel 8` or `iPhone 15`. */
  id: z.string().trim().min(1).max(120),
  platform: MobilePlatformSchema,
  osVersion: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  realDevice: z.boolean().optional(),
  provider: DeviceCloudProviderSchema,
});
export type MobileDevice = z.infer<typeof MobileDeviceSchema>;

export const MobileAppSchema = z.object({
  /** Provider build id or local path / bundle id the device session launches. */
  id: z.string().trim().min(1).max(200),
  /** Optional https URL to fetch the build from; never a credential-bearing URL. */
  url: z
    .string()
    .url()
    .refine((value) => {
      const url = new URL(value);
      return url.protocol === 'https:' && url.username === '' && url.password === '';
    }, 'must be an https URL without credentials')
    .optional(),
});
export type MobileApp = z.infer<typeof MobileAppSchema>;

export const DeviceMatrixSchema = z
  .object({
    version: z.literal(1),
    framework: MobileFrameworkSchema,
    app: MobileAppSchema,
    devices: z.array(MobileDeviceSchema).min(1).max(100),
    /** How many parallel sessions the provider may run; devices are assigned round-robin. */
    shards: z.number().int().min(1).max(100).optional(),
  })
  .superRefine((matrix, context) => {
    const seen = new Set<string>();
    matrix.devices.forEach((device, index) => {
      const key = `${device.provider}:${device.platform}:${device.id.toLowerCase()}`;
      if (seen.has(key)) {
        context.addIssue({
          code: 'custom',
          path: ['devices', index, 'id'],
          message: `duplicate device ${device.id} for ${device.provider}/${device.platform}`,
        });
      }
      seen.add(key);
    });
  });
export type DeviceMatrix = z.infer<typeof DeviceMatrixSchema>;

/** A device with the two optional defaults filled in. */
export interface NormalizedMobileDevice extends Omit<MobileDevice, 'realDevice'> {
  realDevice: boolean;
}

/** A matrix with the two optional defaults filled in, as the API returns and the CLI prints. */
export interface NormalizedDeviceMatrix extends Omit<DeviceMatrix, 'devices' | 'shards'> {
  devices: NormalizedMobileDevice[];
  shards: number;
}

export function normalizeDeviceMatrix(matrix: DeviceMatrix): NormalizedDeviceMatrix {
  return {
    ...matrix,
    devices: matrix.devices.map((device) => ({
      ...device,
      realDevice: device.realDevice ?? false,
    })),
    shards: matrix.shards ?? 1,
  };
}

export const MobileProviderSchema = z.object({
  id: DeviceCloudProviderSchema,
  name: z.string().min(1),
  hubUrl: z.string().url(),
  optionsKey: z.string().min(1),
  transport: z.enum(['w3c-webdriver', 'vendor-api']),
});
export type MobileProvider = z.infer<typeof MobileProviderSchema>;

export const MobileMatrixPreviewSchema = z.object({
  deviceId: z.string().min(1),
  provider: DeviceCloudProviderSchema,
  hubUrl: z.string().url(),
  transport: z.enum(['w3c-webdriver', 'vendor-api']),
  /** W3C `alwaysMatch` capabilities for Appium devices; `null` for Maestro and Detox. */
  capabilities: z.record(z.string(), z.unknown()).nullable(),
});
export type MobileMatrixPreview = z.infer<typeof MobileMatrixPreviewSchema>;

export const MobileProvidersResponseSchema = z.object({
  providers: z.array(MobileProviderSchema),
});
export type MobileProvidersResponse = z.infer<typeof MobileProvidersResponseSchema>;

export const MobileMatrixValidationResponseSchema = z.object({
  matrix: DeviceMatrixSchema,
  previews: z.array(MobileMatrixPreviewSchema),
});
export type MobileMatrixValidationResponse = z.infer<typeof MobileMatrixValidationResponseSchema>;
