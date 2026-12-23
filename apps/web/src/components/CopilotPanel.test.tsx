import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CopilotProvider, useCopilot } from './CopilotPanel.js';
import type { QuestionAnswer } from '../lib/copilot-client.js';
import type { ConversationClient } from '../lib/conversation-client.js';

function AskButton({ question }: { question: string }) {
  const copilot = useCopilot();
  return <button onClick={() => copilot?.ask(question)}>ask</button>;
}

const answer = (text: string): QuestionAnswer => ({
  source: 'rules',
  answer: text,
  citations: [],
  links: [{ label: 'Open the run', to: '/dashboard/runs/r1' }],
});

describe('CopilotPanel', () => {
  it('is closed until something is asked', () => {
    render(
      <CopilotProvider askImpl={async () => answer('x')}>
        <AskButton question="q" />
      </CopilotProvider>,
    );
    expect(screen.queryByTestId('copilot-panel')).toBeNull();
  });

  it('keeps the thread, oldest first, and answers a follow-up in the same log', async () => {
    render(
      <CopilotProvider askImpl={async (q) => answer(`answer to ${q}`)}>
        <AskButton question="what is failing" />
      </CopilotProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(await screen.findByText('answer to what is failing')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ask a follow-up'), {
      target: { value: 'which are flaky' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('answer to which are flaky')).toBeInTheDocument();
    const log = screen.getByRole('log');
    expect(log.textContent?.indexOf('what is failing')).toBeLessThan(
      log.textContent?.indexOf('which are flaky') ?? 0,
    );
    expect(screen.getAllByRole('link', { name: 'Open the run' })[0]).toHaveAttribute(
      'href',
      '/dashboard/runs/r1',
    );
  });

  it('closes on Escape and on the close button, and says so when an answer fails', async () => {
    render(
      <CopilotProvider
        askImpl={async () => {
          throw new Error('down');
        }}
      >
        <AskButton question="q" />
      </CopilotProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(await screen.findByText(/could not answer/u)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close the copilot' }));
    expect(screen.queryByTestId('copilot-panel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    fireEvent.keyDown(screen.getByTestId('copilot-panel'), { key: 'Escape' });
    expect(screen.queryByTestId('copilot-panel')).toBeNull();
  });

  it('restores the newest saved conversation and appends both turns', async () => {
    const appended: Array<{ id: string; role: string; content: string }> = [];
    const get = vi.fn(async () => ({
      conversation: {
        id: 'c1',
        title: 'Earlier',
        createdAt: '2026-12-19T10:00:00.000Z',
        updatedAt: '2026-12-19T10:01:00.000Z',
        messageCount: 3,
      },
      messages: [
        {
          id: 'm1',
          role: 'user' as const,
          content: 'old question',
          createdAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: 'm2',
          role: 'assistant' as const,
          content: 'old answer',
          createdAt: '2026-12-19T10:00:01.000Z',
        },
        {
          id: 'm3',
          role: 'tool' as const,
          content: 'tool output',
          createdAt: '2026-12-19T10:00:02.000Z',
        },
      ],
    }));
    const client: ConversationClient = {
      list: async () => [
        {
          id: 'c1',
          title: 'Earlier',
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:01:00.000Z',
          messageCount: 3,
        },
      ],
      get,
      create: async () => ({
        id: 'c2',
        title: 'new',
        createdAt: '2026-12-19T10:02:00.000Z',
        updatedAt: '2026-12-19T10:02:00.000Z',
        messageCount: 0,
      }),
      append: async (id, body) => {
        appended.push({ id, role: body.role, content: body.content });
        return {
          id: `m${String(appended.length)}`,
          role: body.role,
          content: body.content,
          createdAt: '2026-12-19T10:02:00.000Z',
        };
      },
    };
    render(
      <CopilotProvider conversationClient={client} askImpl={async (q) => answer(`answer to ${q}`)}>
        <AskButton question="new question" />
      </CopilotProvider>,
    );
    await waitFor(() => expect(get).toHaveBeenCalledWith('c1'));
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(await screen.findByText('answer to new question')).toBeInTheDocument();
    expect(screen.getByText('old question')).toBeInTheDocument();
    expect(screen.getByText(/old answer/u)).toBeInTheDocument();
    await waitFor(() =>
      expect(appended).toEqual([
        { id: 'c1', role: 'user', content: 'new question' },
        { id: 'c1', role: 'assistant', content: 'answer to new question' },
      ]),
    );
  });
});
