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
});
