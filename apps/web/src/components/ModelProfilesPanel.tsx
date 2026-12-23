import React from 'react';
import { Badge, Button, Checkbox, Input, Select, Textarea } from '@lupin/ui';
import type { ModelProfile, ModelProfileProvider } from '@lupin/shared-contracts';
import { explain, type SettingsClient } from '../lib/settings-client.js';
import { ConfirmAction } from './ConfirmAction.js';
import { Panel } from './kit.js';
import { useToast } from './Toasts.js';

const PROVIDER_OPTIONS = [
  { value: 'ollama', label: 'Ollama (local)' },
  { value: 'vllm', label: 'vLLM (local, OpenAI-compatible)' },
  { value: 'openai-compatible', label: 'OpenAI-compatible (cloud)' },
  { value: 'kilo', label: 'Kilo gateway (cloud)' },
  { value: 'anthropic', label: 'Anthropic (cloud)' },
  { value: 'google', label: 'Google Gemini (cloud)' },
];

function statusLabel(profile: ModelProfile): string {
  if (profile.active) return 'Active';
  if (profile.status === 'approved') return 'Approved';
  if (profile.status === 'rejected') return 'Rejected';
  return 'Pending approval';
}

function optionalNumber(raw: string): number | undefined | null {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function ModelProfilesPanel({
  client,
  canAdminister,
}: {
  client: SettingsClient;
  canAdminister: boolean;
}): React.ReactElement {
  const toast = useToast();
  const [version, setVersion] = React.useState(0);
  const [profiles, setProfiles] = React.useState<ModelProfile[] | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [provider, setProvider] = React.useState<ModelProfileProvider>('ollama');
  const [model, setModel] = React.useState('');
  const [endpoint, setEndpoint] = React.useState('http://localhost:11434');
  const [temperature, setTemperature] = React.useState('0.2');
  const [maxTokens, setMaxTokens] = React.useState('');
  const [systemPrompt, setSystemPrompt] = React.useState('');
  const [zeroDataRetention, setZeroDataRetention] = React.useState(false);
  const [rejectReason, setRejectReason] = React.useState<Record<string, string>>({});
  const id = React.useId();

  React.useEffect(() => {
    let live = true;
    setLoadError(null);
    void client.listModelProfiles().then(
      (value) => {
        if (live) setProfiles(value);
      },
      (error: unknown) => {
        if (live) setLoadError(explain(error, 'The model profiles could not be loaded.'));
      },
    );
    return () => {
      live = false;
    };
  }, [client, version]);

  const refresh = () => setVersion((count) => count + 1);
  const run = (action: () => Promise<unknown>, success: string) => {
    void action().then(
      () => {
        toast({ tone: 'success', title: success });
        refresh();
      },
      (error: unknown) => {
        toast({
          tone: 'danger',
          title: 'Model profiles',
          description: explain(error, 'The request failed.'),
        });
      },
    );
  };

  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (name.trim() === '' || model.trim() === '' || endpoint.trim() === '') {
      toast({
        tone: 'danger',
        title: 'New model profile',
        description: 'Name, model and endpoint are required.',
      });
      return;
    }
    const temperatureValue = optionalNumber(temperature);
    const maxTokensValue = optionalNumber(maxTokens);
    if (
      temperatureValue === null ||
      maxTokensValue === null ||
      (temperatureValue !== undefined && (temperatureValue < 0 || temperatureValue > 2)) ||
      (maxTokensValue !== undefined && (!Number.isInteger(maxTokensValue) || maxTokensValue < 1))
    ) {
      toast({
        tone: 'danger',
        title: 'New model profile',
        description:
          'Temperature must be between 0 and 2, and max tokens a whole number above zero.',
      });
      return;
    }
    run(
      () =>
        client
          .createModelProfile({
            name: name.trim(),
            provider,
            model: model.trim(),
            endpoint: endpoint.trim(),
            ...(temperatureValue === undefined ? {} : { temperature: temperatureValue }),
            ...(maxTokensValue === undefined ? {} : { maxTokens: maxTokensValue }),
            systemPrompt: systemPrompt.trim() === '' ? null : systemPrompt,
            zeroDataRetention,
          })
          .then(() => {
            setName('');
            setModel('');
            setSystemPrompt('');
            setZeroDataRetention(false);
          }),
      'Model profile saved for approval',
    );
  };

  return (
    <Panel title="Model profiles" data-testid="model-profiles">
      <div className="grid gap-4">
        <p className="max-w-measure text-sm text-fg-muted">
          Named model configurations for this workspace. A new profile stays pending until an admin
          approves it; only an approved profile can be activated, and one profile is active at a
          time. Editing an approved profile sends it back for approval.
        </p>

        {loadError !== null ? (
          <p role="alert" className="text-sm text-error" data-testid="model-profiles-error">
            {loadError}
          </p>
        ) : null}

        {profiles === null && loadError === null ? (
          <p className="text-sm text-fg-muted">Loading model profiles…</p>
        ) : null}

        {profiles !== null && profiles.length === 0 ? (
          <p className="text-sm text-fg-muted">No model profiles yet.</p>
        ) : null}

        {profiles !== null && profiles.length > 0 ? (
          <ul className="grid gap-2" aria-label="Model profiles">
            {profiles.map((profile) => (
              <li
                key={profile.id}
                data-testid={`model-profile-${profile.id}`}
                className="grid gap-2 rounded-xl border border-border p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-sm">{profile.name}</strong>
                  <Badge variant={profile.active ? 'default' : 'secondary'}>
                    {statusLabel(profile)}
                  </Badge>
                  {profile.zeroDataRetention ? (
                    <Badge variant="secondary">Zero data retention</Badge>
                  ) : null}
                </div>
                <p className="text-xs text-fg-muted">
                  {profile.provider} · {profile.model} · {profile.endpoint}
                </p>
                {profile.reviewNote === null ? null : (
                  <p className="text-xs text-fg-muted">Note: {profile.reviewNote}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {canAdminister && profile.status !== 'approved' ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        run(
                          () => client.approveModelProfile(profile.id),
                          `${profile.name} approved`,
                        )
                      }
                    >
                      Approve
                    </Button>
                  ) : null}
                  {canAdminister && profile.status !== 'pending' ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        run(
                          () => client.activateModelProfile(profile.id),
                          `${profile.name} activated`,
                        )
                      }
                    >
                      Activate
                    </Button>
                  ) : null}
                  {canAdminister && profile.status !== 'rejected' ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <Input
                        id={`${id}-reject-${profile.id}`}
                        label={`Rejection reason for ${profile.name}`}
                        value={rejectReason[profile.id] ?? ''}
                        onChange={(event) =>
                          setRejectReason((current) => ({
                            ...current,
                            [profile.id]: event.target.value,
                          }))
                        }
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          const reason = (rejectReason[profile.id] ?? '').trim();
                          if (reason === '') {
                            toast({
                              tone: 'danger',
                              title: 'Reject model profile',
                              description: 'Give a reason before rejecting.',
                            });
                            return;
                          }
                          run(
                            () => client.rejectModelProfile(profile.id, reason),
                            `${profile.name} rejected`,
                          );
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  ) : null}
                  {canAdminister ? (
                    <ConfirmAction
                      label="Delete"
                      title={`Delete ${profile.name}?`}
                      consequence="The profile is removed; if it was active, the workspace falls back to its installation AI settings."
                      typed={profile.name}
                      onConfirm={() => {
                        run(() => client.deleteModelProfile(profile.id), `${profile.name} deleted`);
                      }}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        <form className="grid gap-3" aria-label="New model profile" noValidate onSubmit={create}>
          <Input
            id={`${id}-name`}
            label="Profile name"
            value={name}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <Select
            id={`${id}-provider`}
            label="Provider"
            value={provider}
            options={PROVIDER_OPTIONS}
            onChange={(event) => setProvider(event.target.value as ModelProfileProvider)}
          />
          <Input
            id={`${id}-model`}
            label="Model ID"
            value={model}
            required
            onChange={(event) => setModel(event.target.value)}
          />
          <Input
            id={`${id}-endpoint`}
            label="Endpoint"
            type="url"
            value={endpoint}
            required
            onChange={(event) => setEndpoint(event.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              id={`${id}-temperature`}
              label="Temperature (optional)"
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={temperature}
              onChange={(event) => setTemperature(event.target.value)}
            />
            <Input
              id={`${id}-max-tokens`}
              label="Max tokens (optional)"
              type="number"
              min="1"
              step="1"
              value={maxTokens}
              onChange={(event) => setMaxTokens(event.target.value)}
            />
          </div>
          <Textarea
            id={`${id}-system-prompt`}
            label="System prompt (optional)"
            rows={3}
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              id={`${id}-zero-data-retention`}
              checked={zeroDataRetention}
              onChange={(event) => setZeroDataRetention(event.target.checked)}
            />
            <span>Zero data retention</span>
          </label>
          <div>
            <Button type="submit" variant="outline">
              Save profile
            </Button>
          </div>
        </form>
      </div>
    </Panel>
  );
}
