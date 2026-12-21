import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import UnifiedInboxPage from './UnifiedInboxPage';

const mocks = vi.hoisted(() => ({
  fetchInbox: vi.fn(),
  getInboxMessages: vi.fn(),
  getParentDeliveryInbox: vi.fn(),
  getOutbox: vi.fn(),
  getAllNotices: vi.fn(),
}));

vi.mock('../../../contexts/ChatContext', () => ({
  useChat: () => ({
    conversations: [],
    fetchInbox: mocks.fetchInbox,
    openConversation: vi.fn(),
    sendMessage: vi.fn(),
    messagesByConv: {},
  }),
}));

vi.mock('../../../services/api/chat.api', () => ({
  chatAPI: {
    getOutbox: mocks.getOutbox,
  },
}));

vi.mock('../../../services/api', () => ({
  default: { notices: { getAll: mocks.getAllNotices } },
  communicationAPI: { getInboxMessages: mocks.getInboxMessages, getParentDeliveryInbox: mocks.getParentDeliveryInbox },
}));

describe('UnifiedInboxPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getInboxMessages.mockResolvedValue({ data: [] });
    mocks.getParentDeliveryInbox.mockResolvedValue({ data: [] });
    mocks.getOutbox.mockResolvedValue({ data: [] });
    mocks.getAllNotices.mockResolvedValue({ data: [] });
    mocks.fetchInbox.mockResolvedValue(undefined);
  });

  it('keeps the compose pane visible on mobile for parents', async () => {
    render(<UnifiedInboxPage user={{ id: 'parent-1', role: 'PARENT' }} />);
    await screen.findByText('Sample messages');

    fireEvent.click(screen.getByRole('button', { name: 'New message' }));

    expect(screen.getByText('Choose a channel')).toBeTruthy();
    const composePane = screen.getByText('Choose a channel').closest('section')?.parentElement;
    expect(composePane?.className).not.toContain('hidden');
  });
});
