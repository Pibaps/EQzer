import React, { useState } from 'react';
import { Save, X } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface SavePresetModalProps {
  isOpen: boolean;
  defaultDevice: string;
  onClose: () => void;
  onSave: (name: string, description: string, recommendedDevice?: string) => void;
}

const SavePresetForm: React.FC<{
  defaultDevice: string;
  onClose: () => void;
  onSave: (name: string, description: string, recommendedDevice?: string) => void;
}> = ({ defaultDevice, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a name for your preset.');
      return;
    }
    onSave(name.trim(), description.trim(), defaultDevice);
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 p-4 text-xs">
      <div className="space-y-1">
        <label htmlFor="preset-name-input" className="block font-semibold text-ink-primary">
          Preset Name
        </label>
        <input
          id="preset-name-input"
          type="text"
          maxLength={80}
          placeholder="e.g., Studio Headphones — Late Night Mix"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          className="h-9 w-full rounded-md border border-hairline bg-well px-3 text-xs text-ink-primary"
        />
        {error && (
          <p role="alert" className="text-[11px] font-medium text-[var(--status-danger)]">
            {error}
          </p>
        )}
      </div>

      <div className="space-y-1">
        <label htmlFor="preset-desc-input" className="block font-semibold text-ink-primary">
          Notes (Optional)
        </label>
        <textarea
          id="preset-desc-input"
          rows={2}
          maxLength={240}
          placeholder="Describe what this tuning is best for..."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-md border border-hairline bg-well p-2.5 text-xs text-ink-primary"
        />
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-hairline bg-panel px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-well"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-md bg-spruce px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-spruce-hover"
        >
          <Save className="h-3.5 w-3.5" />
          Save Preset
        </button>
      </div>
    </form>
  );
};

export const SavePresetModal: React.FC<SavePresetModalProps> = ({
  isOpen,
  defaultDevice,
  onClose,
  onSave,
}) => {
  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy="save-preset-title"
      maxWidthClass="max-w-md"
    >
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 id="save-preset-title" className="text-sm font-bold text-ink-primary">
          Save Custom Preset
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close save preset dialog"
          className="rounded p-1 text-ink-muted hover:bg-well hover:text-ink-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {isOpen && (
        <SavePresetForm defaultDevice={defaultDevice} onClose={onClose} onSave={onSave} />
      )}
    </ModalDialog>
  );
};
