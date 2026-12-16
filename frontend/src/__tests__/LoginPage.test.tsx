import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import LoginPage from '../pages/LoginPage';
import { api } from '../api';

const mockLogin = vi.fn();

vi.mock('../api', () => ({ api: vi.fn() }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ login: mockLogin }),
}));

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('submits credentials and calls login with returned access token', async () => {
    vi.mocked(api).mockResolvedValueOnce({ access_token: 'jwt-123' });

    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('jwt-123');
    });
  });

  it('displays error message when login fails', async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error('Invalid credentials'));

    render(<LoginPage />);
    fireEvent.change(screen.getByLabelText(/Username/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByText('Invalid credentials')).toBeInTheDocument();
    });
    expect(mockLogin).not.toHaveBeenCalled();
  });
});
