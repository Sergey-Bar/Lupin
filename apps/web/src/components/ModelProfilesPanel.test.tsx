import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ModelProfile } from '@lupin/shared-contracts';
import { settingsClient } from '../test-utils.js';
import { expectNoBlockingAxeViolations } from '../test-axe.js';
import { ModelProfilesPanel } from './ModelProfilesPanel.js';
import { ToastProvider } from './Toasts.js';

const base: ModelProfile = {
  id: '00000000-0000-4000-8000-000000000001',
  workspaceId: 'ws-1',
  name: 'Local coding',
  provider: 'ollama',
  model: 'qwen2.5-coder:7b',
  endpoint: 'http://localhost:11434',
  temperature: 0.2,
  maxTokens: 8192,
  systemPrompt: null,
  status: 'pending',
  active: false,
  zeroDataRetention: false,
  approvedBy: null,
  approvedAt: null,
  reviewNote: null,
  createdBy: 'user:operator',
  createdAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
  updatedBy: null,
};

function panel(profiles: ModelProfile[], overrides = {}, canAdminister = true) {
  const client = settingsClient({
    listModelProfiles: vi.fn(async () => profiles),
    createModelProfile: vi.fn(async (body) => ({
      ...base,
      ...body,
      id: '00000000-0000-4000-8000-000000000002',
    })),
    updateModelProfile: vi.fn(async (id, body) => ({ ...base, ...body, id })),
    deleteModelProfile: vi.fn(async () => undefined),
    approveModelProfile: vi.fn(async (id) => ({ ...base, id, status: 'approved' as const })),
    rejectModelProfile: vi.fn(async (id, reason) => ({
      ...base,
      id,
      status: 'rejected' as const,
      reviewNote: reason,
    })),
    activateModelProfile: vi.fn(async (id) => ({
      ...base,
      id,
      status: 'approved' as const,
      active: true,
    })),
    ...overrides,
  });
  const view = render(
    <ToastProvider>
      <ModelProfilesPanel client={client} canAdminister={canAdminister} />
    </ToastProvider>,
  );
  return { client, ...view };
}

describe('Settings → AI → model profiles', () => {
  it('lists profiles, creates a pending one and shows its status without an activate button', async () => {
    const user = userEvent.setup();
    const { client, container } = panel([base]);
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    expect(within(row).getByText('Local coding')).toBeInTheDocument();
    expect(within(row).getByText('Pending approval')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Activate' })).toBeNull();
    expect(within(row).getByRole('button', { name: 'Approve' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Profile name'), 'Cloud');
    await user.selectOptions(screen.getByLabelText('Provider'), 'kilo');
    await user.type(screen.getByLabelText('Model ID'), 'kilo-coder');
    await user.clear(screen.getByLabelText('Endpoint'));
    await user.type(screen.getByLabelText('Endpoint'), 'https://kilo.test');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(client.createModelProfile).toHaveBeenCalled());
    expect(client.createModelProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Cloud',
        provider: 'kilo',
        model: 'kilo-coder',
        endpoint: 'https://kilo.test',
      }),
    );
    await expectNoBlockingAxeViolations(container);
  });

  it('approves a pending profile', async () => {
    const user = userEvent.setup();
    const { client } = panel([base]);
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    await user.click(within(row).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(client.approveModelProfile).toHaveBeenCalledWith(base.id));
  });

  it('activates an approved profile', async () => {
    const user = userEvent.setup();
    const approved = { ...base, status: 'approved' as const, approvedBy: 'user:admin' };
    const { client } = panel([approved]);
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    await user.click(within(row).getByRole('button', { name: 'Activate' }));
    await waitFor(() => expect(client.activateModelProfile).toHaveBeenCalledWith(base.id));
  });

  it('rejects with a reason and deletes only after typing the profile name', async () => {
    const user = userEvent.setup();
    const { client } = panel([base]);
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    await user.type(
      within(row).getByLabelText(`Rejection reason for ${base.name}`),
      'Endpoint is unreachable',
    );
    await user.click(within(row).getByRole('button', { name: 'Reject' }));
    await waitFor(() =>
      expect(client.rejectModelProfile).toHaveBeenCalledWith(base.id, 'Endpoint is unreachable'),
    );

    await user.click(within(row).getByRole('button', { name: 'Delete' }));
    const confirm = await screen.findByRole('button', { name: 'Yes, delete' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(`Type ${base.name} to confirm`), base.name);
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(client.deleteModelProfile).toHaveBeenCalledWith(base.id));
  });

  it('shows loading, empty and error states and hides administration actions without the role', async () => {
    const pending = render(
      <ToastProvider>
        <ModelProfilesPanel
          client={settingsClient({
            listModelProfiles: vi.fn(() => new Promise<ModelProfile[]>(() => undefined)),
          })}
          canAdminister={false}
        />
      </ToastProvider>,
    );
    expect(screen.getByText('Loading model profiles…')).toBeInTheDocument();
    pending.unmount();

    const empty = panel([], {}, false);
    expect(await screen.findByText('No model profiles yet.')).toBeInTheDocument();
    empty.unmount();

    const failing = panel([], {
      listModelProfiles: vi.fn(async () => {
        throw new Error('workspace unavailable');
      }),
    });
    expect(await screen.findByTestId('model-profiles-error')).toHaveTextContent(
      /could not be loaded/u,
    );
    failing.unmount();

    const queryOnly = panel(
      [
        { ...base, active: true, status: 'approved', reviewNote: 'Looks good' },
        { ...base, id: 'rejected-id', status: 'rejected' },
      ],
      {},
      false,
    );
    const rows = await screen.findAllByTestId(/model-profile-/u);
    expect(within(rows[0]!).getByText('Active')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Note: Looks good')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Rejected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    await expectNoBlockingAxeViolations(queryOnly.container);
  });

  it('validates the new-profile form before calling the API and submits valid optional fields', async () => {
    const user = userEvent.setup();
    const { client } = panel([]);
    await screen.findByText('No model profiles yet.');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.createModelProfile).not.toHaveBeenCalled();
    await screen.findByText('Name, model and endpoint are required.');

    await user.type(screen.getByLabelText('Profile name'), 'Broken');
    await user.type(screen.getByLabelText('Model ID'), 'model');
    await user.clear(screen.getByLabelText('Temperature (optional)'));
    await user.type(screen.getByLabelText('Temperature (optional)'), '9');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.createModelProfile).not.toHaveBeenCalled();
    await screen.findByText(
      'Temperature must be between 0 and 2, and max tokens a whole number above zero.',
    );

    await user.clear(screen.getByLabelText('Temperature (optional)'));
    await user.type(screen.getByLabelText('Temperature (optional)'), '0.3');
    await user.type(screen.getByLabelText('Max tokens (optional)'), '1.5');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.createModelProfile).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Max tokens (optional)'));
    await user.type(screen.getByLabelText('Max tokens (optional)'), '2048');
    await user.type(screen.getByLabelText('System prompt (optional)'), 'Be brief.');
    await user.click(screen.getByLabelText('Zero data retention'));
    await user.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() =>
      expect(client.createModelProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Broken',
          model: 'model',
          temperature: 0.3,
          maxTokens: 2048,
          systemPrompt: 'Be brief.',
          zeroDataRetention: true,
        }),
      ),
    );
  });

  it('refuses an empty rejection reason and shows a failed rejection', async () => {
    const user = userEvent.setup();
    const { client } = panel([base], {
      rejectModelProfile: vi.fn(async () => {
        throw new Error('rejection unavailable');
      }),
    });
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    await user.click(within(row).getByRole('button', { name: 'Reject' }));
    expect(client.rejectModelProfile).not.toHaveBeenCalled();
    await screen.findByText('Give a reason before rejecting.');
    await user.type(within(row).getByLabelText(`Rejection reason for ${base.name}`), 'Bad');
    await user.click(within(row).getByRole('button', { name: 'Reject' }));
    await screen.findByText('The request failed.');
  });

  it('shows a refusal when activation is attempted before approval', async () => {
    const user = userEvent.setup();
    const { client, container } = panel([{ ...base, status: 'approved' }], {
      activateModelProfile: vi.fn(async () => {
        const { SettingsApiError } = await import('../lib/settings-client.js');
        throw new SettingsApiError(
          409,
          'Only an approved profile can be active.',
          'CONFLICT',
          'Approve the profile first.',
        );
      }),
    });
    const row = await screen.findByTestId(`model-profile-${base.id}`);
    await user.click(within(row).getByRole('button', { name: 'Activate' }));
    expect(client.activateModelProfile).toHaveBeenCalledWith(base.id);
    expect(await screen.findByText(/Only an approved profile can be active/)).toBeInTheDocument();
    await expectNoBlockingAxeViolations(container);
  });
});
