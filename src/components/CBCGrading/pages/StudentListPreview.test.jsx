import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StudentListPreview from './StudentListPreview';
import { learnerAPI } from '../../../services/api';

vi.mock('../../../services/api', () => ({ learnerAPI: { getAll: vi.fn() } }));

describe('student list previews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    learnerAPI.getAll.mockResolvedValue({ data: [{ id: '1', firstName: 'Amina', lastName: 'Test' }], pagination: { total: 1, pages: 1 } });
  });
  it.each([
    ['active', { status: 'ACTIVE' }],
    ['boys', { status: 'ACTIVE', gender: 'MALE' }],
    ['girls', { status: 'ACTIVE', gender: 'FEMALE' }],
    ['inactive', { status: 'INACTIVE' }],
  ])('loads the %s population', async (segment, expected) => {
    render(<StudentListPreview segment={segment} filters={{ grade: 'GRADE_3' }} onBack={() => {}} />);
    await waitFor(() => expect(learnerAPI.getAll).toHaveBeenCalledWith({ page: 1, limit: 50, grade: 'GRADE_3', ...expected }));
    expect(await screen.findByText('Amina Test')).toBeInTheDocument();
  });
});
