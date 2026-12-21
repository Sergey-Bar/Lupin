import React from 'react';
import { Button, Input } from '@lupin/ui';
import type { QualityGate, SettingsClient } from '../lib/settings-client.js';
import { ConfirmAction } from './ConfirmAction.js';

export function gateName(gate: QualityGate): string {
  return gate.id === 'global' ? 'Default gate' : gate.name;
}

export function parseGateDraft(
  threshold: string,
  current: number,
): { value: number; valid: boolean; changed: boolean } {
  const value = Number(threshold);
  const valid = threshold.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= 100;
  return { value, valid, changed: valid && value !== current };
}

export function GateEditForm({
  gate,
  client,
  id,
  threshold,
  setThreshold,
  value,
  valid,
  changed,
  busy,
  act,
}: {
  gate: QualityGate;
  client: SettingsClient;
  id: string;
  threshold: string;
  setThreshold: React.Dispatch<React.SetStateAction<string>>;
  value: number;
  valid: boolean;
  changed: boolean;
  busy: boolean;
  act: (action: () => Promise<unknown>, success: string) => Promise<void>;
}): React.ReactElement {
  return (
    <form
      aria-label={`Edit ${gate.name}`}
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void act(() => client.updateGate(gate.id, { passRateThreshold: value }), 'Gate updated');
      }}
    >
      <Input
        id={`${id}-rate`}
        label="Minimum pass rate (%)"
        type="number"
        inputMode="numeric"
        min={0}
        max={100}
        value={threshold}
        error={valid ? undefined : 'Use a number from 0 to 100.'}
        onChange={(event) => setThreshold(event.target.value)}
      />
      <Button type="submit" size="sm" loading={busy} disabled={!changed}>
        Save
      </Button>
      {gate.id === 'global' ? null : (
        <ConfirmAction
          label="Remove"
          title={`Remove the gate ${gate.name}?`}
          consequence="Its threshold no longer applies; the default gate's does."
          onConfirm={() => act(() => client.deleteGate(gate.id), 'Gate removed')}
        />
      )}
    </form>
  );
}

export function GateSharedNote({
  gate,
  sharedNote,
}: {
  gate: QualityGate;
  sharedNote: boolean;
}): React.ReactElement | null {
  if (gate.scope === 'workspace' || !sharedNote) return null;
  return (
    <p className="text-sm text-fg-muted">
      Every workspace shares this gate. An installation admin can change it.
    </p>
  );
}
