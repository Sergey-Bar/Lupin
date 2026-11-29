/**
 * Deployment profiles: one install, sized by `LUPIN_PROFILE` (ADR-014).
 *
 * A profile sets **defaults only**. Every value it sets has its own variable, and an
 * explicit variable wins; a combination that contradicts itself is refused by the API's
 * startup policy (`checkExposurePolicy`), by name, rather than silently resolved here.
 *
 * Fields are added to {@link ProfileDefaults} as the setting they default lands, so the
 * table never carries a default that nothing reads.
 */
export const PROFILES = ['solo', 'startup', 'team', 'enterprise'] as const;
export type Profile = (typeof PROFILES)[number];

/**
 * The one profile that keeps the install on this machine: no account, no cloud and no
 * outbound call. Every other profile serves somebody else and is therefore not local-only.
 *
 * Stated once, here, so the API's startup policy, `/api/v1/features` and the web's navigation
 * cannot disagree about which profile that is.
 */
export const LOCAL_PROFILE: Profile = 'solo';

export function isLocalOnlyProfile(profile: Profile): boolean {
  return profile === LOCAL_PROFILE;
}

export interface ProfileDefaults {
  /** `ACCESS_CONTROL` when it is unset: only `solo` keeps ADR-006's single open operator. */
  accessControl: 'open' | 'enforced';
  /**
   * `AUTH_SSO_ENFORCED` when it is unset: a browser signs in through single sign-on only, and
   * the installation key works only under `LUPIN_BREAK_GLASS=1`. Tokens for CI still work.
   */
  ssoEnforced: boolean;
}

const DEFAULTS: Record<Profile, ProfileDefaults> = {
  solo: { accessControl: 'open', ssoEnforced: false },
  startup: { accessControl: 'enforced', ssoEnforced: false },
  team: { accessControl: 'enforced', ssoEnforced: false },
  enterprise: { accessControl: 'enforced', ssoEnforced: true },
};

export function resolveProfileDefaults(profile: Profile): ProfileDefaults {
  return DEFAULTS[profile];
}

export function isProfile(value: unknown): value is Profile {
  return typeof value === 'string' && (PROFILES as readonly string[]).includes(value);
}
