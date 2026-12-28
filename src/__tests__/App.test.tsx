import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { SetupModal } from '../components/SetupModal';

describe('EQzer UI Components (Testing Library)', () => {
  it('renders App with neutral default preset, parametric inspector, and Undo/Redo flow', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Studio Reference (Flat)');
    expect(screen.getByLabelText('Selected band parametric controls')).toBeInTheDocument();

    // Add a parametric band and undo it
    const addBtn = screen.getByRole('button', { name: /^Band$/i });
    await user.click(addBtn);
    expect(screen.getByText(/11 bands/i)).toBeInTheDocument();

    const undoBtn = screen.getByRole('button', { name: 'Undo' });
    await user.click(undoBtn);
    expect(screen.getByText(/10 bands/i)).toBeInTheDocument();
  });

  it('SetupModal shows explicit loading state when apoStatus is null (never falsely says Not Installed)', () => {
    render(
      <SetupModal
        isOpen={true}
        apoStatus={null}
        isLoadingStatus={true}
        apoHealthy={false}
        syncError={null}
        configText=""
        audibleTestActive={false}
        onToggleAudibleTest={vi.fn()}
        onClose={vi.fn()}
        onRefresh={vi.fn().mockResolvedValue(null)}
      />
    );

    expect(screen.getByText(/Scanning Windows Audio Engine/i)).toBeInTheDocument();
    expect(screen.queryByText(/Not Installed Yet/i)).not.toBeInTheDocument();
  });

  it('SetupModal preserves tab state across parent re-renders even with new onClose reference', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <SetupModal
        isOpen={true}
        apoStatus={null}
        isLoadingStatus={false}
        apoHealthy={false}
        syncError={null}
        configText="# preview"
        audibleTestActive={false}
        onToggleAudibleTest={vi.fn()}
        onClose={() => {}}
        onRefresh={vi.fn().mockResolvedValue(null)}
      />
    );

    await user.click(screen.getByRole('tab', { name: /Troubleshoot/i }));
    expect(screen.getByText(/Live Generated eqzer\.txt/i)).toBeInTheDocument();

    // Simulate parent re-render with a brand-new inline onClose arrow function
    rerender(
      <SetupModal
        isOpen={true}
        apoStatus={null}
        isLoadingStatus={false}
        apoHealthy={false}
        syncError={null}
        configText="# preview updated"
        audibleTestActive={false}
        onToggleAudibleTest={vi.fn()}
        onClose={() => {}}
        onRefresh={vi.fn().mockResolvedValue(null)}
      />
    );

    // Tab must NOT reset!
    expect(screen.getByText(/Live Generated eqzer\.txt/i)).toBeInTheDocument();
  });

  it('BandInspector accepts multi-digit frequency input without mid-keystroke clamping and supports Undo', async () => {
    const user = userEvent.setup();
    render(<App />);

    const freqInput = screen.getByLabelText('Band frequency in Hz') as HTMLInputElement;
    await user.clear(freqInput);
    await user.type(freqInput, '1500{Enter}');
    expect(Number(freqInput.value)).toBe(1500);

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      Number((screen.getByLabelText('Band frequency in Hz') as HTMLInputElement).value)
    ).not.toBe(1500);
  });

  it('SetupModal rolls back Start with Windows checkbox when backend returns an error in preview mode', async () => {
    const user = userEvent.setup();
    render(
      <SetupModal
        isOpen={true}
        initialTab="settings"
        apoStatus={null}
        isLoadingStatus={false}
        apoHealthy={false}
        syncError={null}
        configText="# preview"
        audibleTestActive={false}
        onToggleAudibleTest={vi.fn()}
        onClose={vi.fn()}
        onRefresh={vi.fn().mockResolvedValue(null)}
      />
    );

    const checkbox = screen.getByLabelText(/Start with Windows/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    await user.click(checkbox);
    // Preview mode returns ok: false, so checkbox must roll back to unchecked
    expect(checkbox.checked).toBe(false);
  });
});
