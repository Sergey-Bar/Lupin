import React from 'react';
import { isNothingYet } from '../lib/nothing-yet.js';
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ButtonLink,
} from '@lupin/ui';
import { useResource, type Resource } from '../hooks/useResource.js';
import { ConfirmAction } from './ConfirmAction.js';
import {
  ROLE_SCOPES,
  TOKEN_ROLES,
  type AccessTokenSummary,
  type HealthClient,
  type TokenRole,
  type WhoAmI,
} from '../lib/health-client.js';
import { ago } from '../lib/health-view.js';
import { CopyButton, PageFrame, PageBody, PageHeader, Panel, Quiet } from './kit.js';
import { ConnectRunnerPanel, PairDevicePanel } from './Pairing.js';

/**
 * Sign-in, and the gate that asks for it.
 *
 * With `ACCESS_CONTROL=open` the API answers `whoami` with the admin and the gate renders its
 * children. Enforced, a caller with no role sees one field: an access token from an admin, or
 * the installation key.
 */
export function AccessGate({
  health,
  children,
}: {
  health: HealthClient;
  children: (who: WhoAmI) => React.ReactNode;
}): React.ReactElement {
  const [version, setVersion] = React.useState(0);
  const who = useResource<WhoAmI>(() => health.whoami(), [health, version]);
  if (who.status === 'loading') {
    // The status role is here because the skeleton is hidden from assistive technology: without
    // it a screen-reader user is told nothing while the gate waits, and a browser sweep sees a
    // blank page.
    return (
      <div role="status" aria-label="Loading" aria-busy="true">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (who.status === 'error') {
    return (
      <EmptyState
        headingLevel={2}
        title={isNothingYet(who.message) ? 'Nothing set up yet' : 'Could not reach the API'}
        description={
          isNothingYet(who.message)
            ? 'This install has not been configured. Start with setup, then come back here.'
            : who.message
        }
      />
    );
  }
  if (who.value.role === null) {
    return <SignIn health={health} onSignedIn={() => setVersion((value) => value + 1)} />;
  }
  return <>{children(who.value)}</>;
}

/**
 * One field, for whoever reaches an install that enforces access control with no
 * credential. Exported for the app-wide gate in `routes/__root.tsx`.
 */
/** Why the provider's sign-in was refused, from `/?signin=<reason>` (`routes/oidc.ts`). */
const SIGN_IN_REFUSALS: Record<string, string> = {
  expired: 'That sign-in took too long or was started elsewhere. Try again.',
  failed: 'The identity provider’s answer could not be verified. Try again.',
  domain: 'Your email domain is not allowed to sign in to this install.',
  unverified: 'Your identity provider has not verified your email address.',
  'not-invited': 'You signed in, but nobody has given you access to this install yet.',
  disabled: 'Your account on this install is disabled. Ask an admin.',
  'email-taken': 'Another sign-in already uses your email address on this install. Ask an admin.',
};

function refusalFromLocation(): string | null {
  const reason = new URLSearchParams(window.location.search).get('signin');
  return reason === null ? null : (SIGN_IN_REFUSALS[reason] ?? 'Single sign-on failed.');
}

export function SignIn({
  health,
  onSignedIn,
}: {
  health: HealthClient;
  onSignedIn: () => void;
}): React.ReactElement {
  const [credential, setCredential] = React.useState('');
  const [error, setError] = React.useState<string | null>(refusalFromLocation);
  const [busy, setBusy] = React.useState(false);
  const [sso, setSso] = React.useState<'yes' | 'no' | 'unknown'>('no');
  const [check, setCheck] = React.useState(0);
  const id = React.useId();
  React.useEffect(() => {
    let live = true;
    // A failed read is said, with a retry, rather than read as "no single sign-on" (MNT-187).
    health
      .signInMethods?.()
      .then((methods) => {
        if (live) setSso(methods.oidc ? 'yes' : 'no');
      })
      .catch(() => {
        if (live) setSso('unknown');
      });
    return () => {
      live = false;
    };
  }, [health, check]);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    health
      .signIn(credential)
      .then(() => {
        setCredential('');
        onSignedIn();
      })
      .catch((failure: unknown) => {
        const detail = (failure as { detail?: unknown }).detail;
        setError(typeof detail === 'string' ? detail : 'Sign-in failed');
      })
      .finally(() => setBusy(false));
  };
  return (
    <PageFrame data-testid="sign-in" className="h-auto items-center justify-center py-16">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4" aria-label="Sign in">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        {sso === 'yes' ? (
          <ButtonLink href="/api/v1/auth/oidc/start" className="w-full">
            Sign in with single sign-on
          </ButtonLink>
        ) : null}
        {sso === 'unknown' ? (
          <p className="text-sm text-warning">
            Single sign-on could not be checked.{' '}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCheck((count) => count + 1)}
            >
              Check again
            </Button>
          </p>
        ) : null}
        <p className="text-sm text-fg-muted">
          {sso === 'yes' ? 'Or paste' : 'Paste'} the access token an admin gave you, or the
          installation key.
        </p>
        <Input
          id={`${id}-credential`}
          label="Token or key"
          type="password"
          autoComplete="current-password"
          value={credential}
          required
          onChange={(event) => setCredential(event.target.value)}
        />
        {error === null ? null : (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || credential.trim() === ''}
          className="min-h-11 w-full"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </PageFrame>
  );
}

/** When a token stops working, in words: "Never", "Expired", or the date. */
export function expiryText(expiresAt: string | null, now = new Date()): string {
  if (expiresAt === null) return 'Never';
  const at = new Date(expiresAt);
  if (at.getTime() <= now.getTime()) return 'Expired';
  return at.toISOString().slice(0, 10);
}

/** Issue and revoke access tokens. An admin's page; the API refuses anyone else. */
export function AccessPage({ health }: { health: HealthClient }): React.ReactElement {
  return (
    <AccessGate health={health}>{(who) => <AccessBody health={health} who={who} />}</AccessGate>
  );
}

function AccessBody({ health, who }: { health: HealthClient; who: WhoAmI }): React.ReactElement {
  const [version, setVersion] = React.useState(0);
  const tokens = useResource<AccessTokenSummary[]>(() => health.listTokens(), [health, version]);
  const [name, setName] = React.useState('');
  const [role, setRole] = React.useState<TokenRole>('viewer');
  const [projectId, setProjectId] = React.useState('');
  /** Days until a new token expires; '' is never. 90 by default: a token that never ends is a choice. */
  const [expiresIn, setExpiresIn] = React.useState('90');
  /** Empty is the whole role; otherwise the token is limited to these permissions. */
  const [scopes, setScopes] = React.useState<string[]>([]);
  const [issued, setIssued] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const id = React.useId();
  const describe = (failure: unknown) => {
    setError(errorDetail(failure));
  };
  const create = (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    health
      .createToken({
        name: name.trim(),
        role,
        ...(projectId.trim() === '' ? {} : { projectId: projectId.trim() }),
        ...(expiresIn === '' ? {} : { expiresInDays: Number(expiresIn) }),
        ...(role === 'uploader' || scopes.length === 0 ? {} : { scopes }),
      })
      .then((created) => {
        setIssued(created.token);
        setName('');
        setProjectId('');
        setScopes([]);
        setVersion((value) => value + 1);
      })
      .catch(describe);
  };
  return (
    <PageFrame data-testid="access-page" className="gap-4 sm:gap-6">
      <PageHeader
        title="Access"
        subtitle={`Signed in as ${who.role ?? 'nobody'} · access control ${who.mode}`}
        actions={
          <Button
            variant="ghost"
            onClick={() => void health.signOut().then(() => window.location.reload())}
          >
            Sign out
          </Button>
        }
      />
      <PageBody>
        {who.mode === 'open' ? (
          <Quiet data-testid="access-open">
            Access control is open: every caller is the operator. Set LUPIN_LAN_MODE=1 (or
            ACCESS_CONTROL=enforced) to require sign-in.
          </Quiet>
        ) : null}
        {who.role === 'admin' ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <PairDevicePanel health={health} />
            <ConnectRunnerPanel origin={window.location.origin} />
          </div>
        ) : null}
        <Panel title="Issue a token">
          <form
            onSubmit={create}
            className="grid gap-2 sm:grid-cols-[2fr_1fr_2fr_1fr_auto] sm:items-end"
            aria-label="Issue a token"
          >
            <Input
              id={`${id}-name`}
              label="Name"
              value={name}
              required
              onChange={(event) => setName(event.target.value)}
            />
            <Select
              id={`${id}-role`}
              label="Role"
              value={role}
              onChange={(event) => {
                setRole(event.target.value as TokenRole);
                setScopes([]);
              }}
              options={TOKEN_ROLES.map((entry) => ({ value: entry, label: entry }))}
            />
            <Input
              id={`${id}-project`}
              label={role === 'uploader' ? 'Project id (required)' : 'Project id (uploader only)'}
              value={projectId}
              required={role === 'uploader'}
              disabled={role !== 'uploader'}
              onChange={(event) => setProjectId(event.target.value)}
            />
            <Select
              id={`${id}-expires`}
              label="Expires"
              value={expiresIn}
              onChange={(event) => setExpiresIn(event.target.value)}
              options={[
                { value: '30', label: 'In 30 days' },
                { value: '90', label: 'In 90 days' },
                { value: '365', label: 'In a year' },
                { value: '', label: 'Never' },
              ]}
            />
            <Button type="submit" className="min-h-10">
              Issue
            </Button>
            <TokenScopesFieldset role={role} scopes={scopes} setScopes={setScopes} />
          </form>
          {issued === null ? null : (
            <div
              data-testid="issued-token"
              className="mt-3 flex items-center gap-2 rounded-xl bg-fg/5 p-3 text-sm"
            >
              <span className="min-w-0 flex-1 truncate tabular-nums">{issued}</span>
              <CopyButton text={issued} label="Copy token" />
              <span className="text-xs text-fg-muted">Shown once.</span>
            </div>
          )}
          {error === null ? null : (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
        </Panel>
        <TokensPanel
          health={health}
          tokens={tokens}
          onIssued={setIssued}
          onChanged={() => setVersion((value) => value + 1)}
          onError={describe}
        />
      </PageBody>
    </PageFrame>
  );
}

function errorDetail(failure: unknown): string {
  const detail = (failure as { detail?: unknown }).detail;
  return typeof detail === 'string' ? detail : 'The request failed';
}

function TokenScopesFieldset({
  role,
  scopes,
  setScopes,
}: {
  role: TokenRole;
  scopes: string[];
  setScopes: React.Dispatch<React.SetStateAction<string[]>>;
}): React.ReactElement | null {
  if (role === 'uploader') return null;
  return (
    <fieldset className="sm:col-span-5" data-testid="token-scopes">
      <legend className="text-xs text-fg-muted">
        Limit to (leave all unticked for the whole {role} role)
      </legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {ROLE_SCOPES[role].map((scope) => (
          <label key={scope} className="flex items-center gap-1 text-sm">
            <Checkbox
              checked={scopes.includes(scope)}
              onChange={(event) =>
                setScopes((current) =>
                  event.target.checked
                    ? [...current, scope]
                    : current.filter((entry) => entry !== scope),
                )
              }
            />
            <span className="tabular-nums text-xs">{scope}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TokensPanel({
  health,
  tokens,
  onIssued,
  onChanged,
  onError,
}: {
  health: HealthClient;
  tokens: Resource<AccessTokenSummary[]>;
  onIssued: (token: string) => void;
  onChanged: () => void;
  onError: (failure: unknown) => void;
}): React.ReactElement {
  return (
    <Panel title="Tokens">
      <TokensPanelBody
        health={health}
        tokens={tokens}
        onIssued={onIssued}
        onChanged={onChanged}
        onError={onError}
      />
    </Panel>
  );
}

function TokensPanelBody({
  health,
  tokens,
  onIssued,
  onChanged,
  onError,
}: {
  health: HealthClient;
  tokens: Resource<AccessTokenSummary[]>;
  onIssued: (token: string) => void;
  onChanged: () => void;
  onError: (failure: unknown) => void;
}): React.ReactElement {
  if (tokens.status === 'loading') return <Skeleton className="h-16 w-full" />;
  if (tokens.status === 'error') return <Quiet role="alert">{tokens.message}</Quiet>;
  if (tokens.value.length === 0) return <Quiet>No token has been issued.</Quiet>;
  return (
    <Table aria-label="Access tokens">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Role</TableHead>
          <TableHead className="hidden md:table-cell">Token</TableHead>
          <TableHead className="hidden sm:table-cell">Last used</TableHead>
          <TableHead>Expires</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tokens.value.map((token) => (
          <TokenRow
            key={token.id}
            token={token}
            health={health}
            onIssued={onIssued}
            onChanged={onChanged}
            onError={onError}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function TokenRoleBadge({
  token,
  active,
}: {
  token: AccessTokenSummary;
  active: boolean;
}): React.ReactElement {
  return (
    <Badge variant={active ? 'outline' : 'secondary'}>
      {active ? token.role : `${token.role} · revoked`}
    </Badge>
  );
}

function TokenScopes({ scopes }: { scopes: string[] | null | undefined }) {
  if (scopes === null || scopes === undefined) return null;
  return (
    <span className="ms-2 tabular-nums text-xs text-fg-muted" data-testid="token-scope-list">
      {scopes.join(', ')}
    </span>
  );
}

function TokenActions({
  token,
  health,
  onIssued,
  onChanged,
  onError,
}: {
  token: AccessTokenSummary;
  health: HealthClient;
  onIssued: (token: string) => void;
  onChanged: () => void;
  onError: (failure: unknown) => void;
}) {
  if (token.revokedAt !== null) return null;
  return (
    <>
      {health.rotateToken === undefined ? null : (
        <ConfirmAction
          label="Rotate"
          variant="outline"
          title={`Rotate ${token.name}?`}
          consequence="A new token is issued now. The old one keeps working for one more day, so a pipeline can switch to the new one, then stops."
          onConfirm={() => {
            health
              .rotateToken?.(token.id)
              .then((rotated) => {
                onIssued(rotated.token);
                onChanged();
              })
              .catch(onError);
          }}
        />
      )}
      <ConfirmAction
        label="Revoke"
        title={`Revoke ${token.name}?`}
        consequence="Every job and device using this token is refused from now on. A revoked token cannot be turned back on; issue a new one instead."
        typed={token.name}
        onConfirm={() => {
          health.revokeToken(token.id).then(onChanged).catch(onError);
        }}
      />
    </>
  );
}

function TokenRow({
  token,
  health,
  onIssued,
  onChanged,
  onError,
}: {
  token: AccessTokenSummary;
  health: HealthClient;
  onIssued: (token: string) => void;
  onChanged: () => void;
  onError: (failure: unknown) => void;
}): React.ReactElement {
  const active = token.revokedAt === null;
  return (
    <TableRow data-testid={`token-${token.id}`}>
      <TableCell>{token.name}</TableCell>
      <TableCell>
        <TokenRoleBadge token={token} active={active} />
        <TokenScopes scopes={token.scopes} />
      </TableCell>
      <TableCell className="hidden tabular-nums text-xs md:table-cell">
        {token.displayPrefix}…
      </TableCell>
      <TableCell className="hidden text-xs text-fg-muted sm:table-cell">
        {ago(token.lastUsedAt)}
      </TableCell>
      <TableCell className="text-xs text-fg-muted" data-testid="token-expires">
        {expiryText(token.expiresAt ?? null)}
      </TableCell>
      <TableCell className="flex gap-1">
        <TokenActions
          token={token}
          health={health}
          onIssued={onIssued}
          onChanged={onChanged}
          onError={onError}
        />
      </TableCell>
    </TableRow>
  );
}
