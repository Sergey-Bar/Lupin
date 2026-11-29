import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { settingsClient } from '../test-utils.js';
import { FolderBrowser } from './FolderBrowser.js';

it('navigates into a folder, selects its full path and leaves cancellation separate', async () => {
  const browseFolders = vi.fn(async (path?: string) => ({
    path: path || '/home',
    parent: path ? '/home' : '/',
    roots: ['/'],
    truncated: false,
    folders: path ? [] : [{ name: 'my project', path: '/home/my project' }],
  }));
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <FolderBrowser
      client={settingsClient({ browseFolders })}
      initialPath=""
      onSelect={onSelect}
      onClose={onClose}
    />,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'my project' }));
  await waitFor(() => expect(browseFolders).toHaveBeenCalledWith('/home/my project'));
  await screen.findByText('No subfolders. You can select this folder.');
  await user.click(screen.getByRole('button', { name: 'Select this folder' }));
  expect(onSelect).toHaveBeenCalledWith('/home/my project');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onClose).toHaveBeenCalled();
});

it('does not allow selecting a path that failed to load', async () => {
  render(
    <FolderBrowser
      client={settingsClient({
        browseFolders: vi.fn().mockRejectedValue(new Error('Unavailable')),
      })}
      initialPath="/missing"
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Select this folder' })).toBeDisabled();
});

it('navigates home, up and to a root, and retries a failed read', async () => {
  const browseFolders = vi
    .fn()
    .mockResolvedValueOnce({
      path: '/start',
      parent: '/parent',
      roots: ['/root'],
      truncated: true,
      folders: [],
    })
    .mockRejectedValueOnce(new Error('temporarily unavailable'))
    .mockResolvedValue({
      path: '/parent',
      parent: '/',
      roots: ['/root'],
      truncated: false,
      folders: [],
    });
  const user = userEvent.setup();
  render(
    <FolderBrowser
      client={settingsClient({ browseFolders })}
      initialPath="/start"
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(await screen.findByText(/Showing the first 1,000 folders/u)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Up one folder' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Folders could not be loaded.');
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('/parent');
  await user.click(screen.getByRole('button', { name: '/root' }));
  await waitFor(() => expect(browseFolders).toHaveBeenCalledWith('/root'));
  await user.click(screen.getByRole('button', { name: 'Home' }));
  await waitFor(() => expect(browseFolders).toHaveBeenCalledWith(undefined));
});

it('responds when the native dialog closes', async () => {
  const onClose = vi.fn();
  render(
    <FolderBrowser
      client={settingsClient({
        browseFolders: vi.fn(async () => ({
          path: '/',
          parent: null,
          roots: [],
          folders: [],
          truncated: false,
        })),
      })}
      initialPath="/"
      onSelect={vi.fn()}
      onClose={onClose}
    />,
  );
  await screen.findByText('No subfolders. You can select this folder.');
  fireEvent(screen.getByRole('dialog'), new Event('close'));
  expect(onClose).toHaveBeenCalledOnce();
});
