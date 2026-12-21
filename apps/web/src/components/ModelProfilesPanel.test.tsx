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
  approvedBy: null,
  approvedAt: null,
  reviewNote: null,
  createdBy: 'user:operator',
  createdAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
  updatedBy: null,
};

function panel(profiles: ModelProfile[], overrides = {}) {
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
      <ModelProfilesPanel client={client} canAdminister />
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
