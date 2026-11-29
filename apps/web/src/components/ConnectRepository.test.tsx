import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { settingsClient } from '../test-utils.js';
import { ConnectRepository } from './ConnectRepository.js';

it('lets the user browse for a project folder and cancel a subsequent selection', async () => {
  const user = userEvent.setup();
  const client = settingsClient({
    browseFolders: vi.fn(async () => ({
      path: '/project',
      parent: '/',
      roots: [],
      folders: [],
      truncated: false,
    })),
  });
  render(<ConnectRepository client={client} onConnected={vi.fn()} />);
  await user.click(screen.getByRole('button', { name: 'Browse…' }));
  await screen.findByText('No subfolders. You can select this folder.');
  await user.click(screen.getByRole('button', { name: 'Select this folder' }));
  expect(screen.getByLabelText('Folder path')).toHaveValue('/project');
  await user.click(screen.getByRole('button', { name: 'Browse…' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText('Folder path')).toHaveValue('/project');
});
