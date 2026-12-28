import { useEffect } from 'react';
import { useEqStore } from '../store/useEqStore';
import { useToastStore } from './useToast';

interface ShortcutOptions {
  onOpenSaveModal: () => void;
  disabled?: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return true;
  const role = target.getAttribute('role');
  return (
    role === 'button' ||
    role === 'switch' ||
    role === 'tab' ||
    role === 'slider' ||
    role === 'checkbox'
  );
}

/**
 * Application-wide pro audio keyboard shortcuts:
 * - Ctrl+Z: Undo
 * - Ctrl+Y / Ctrl+Shift+Z: Redo
 * - Ctrl+S: Save current preset
 * - Space: Toggle Master Bypass (when not focused on a button/interactive control)
 * - A / B: Switch between Slot A and Slot B
 */
export function useKeyboardShortcuts({ onOpenSaveModal, disabled = false }: ShortcutOptions) {
  useEffect(() => {
    if (disabled) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      if (ctrlOrMeta && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (isEditableElement(e.target)) return;
        e.preventDefault();
        if (useEqStore.getState().undo()) {
          useToastStore.getState().pushToast('Undid last change');
        }
        return;
      }

      if (
        (ctrlOrMeta && e.key.toLowerCase() === 'y') ||
        (ctrlOrMeta && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (isEditableElement(e.target)) return;
        e.preventDefault();
        if (useEqStore.getState().redo()) {
          useToastStore.getState().pushToast('Redid change');
        }
        return;
      }

      if (ctrlOrMeta && e.key.toLowerCase() === 's') {
        e.preventDefault();
        onOpenSaveModal();
        return;
      }

      if (isEditableElement(e.target) || ctrlOrMeta || e.altKey) return;

      if (e.code === 'Space') {
        if (isInteractiveControl(e.target)) return;
        e.preventDefault();
        useEqStore.getState().toggleMasterEnabled();
        return;
      }

      if (e.key.toLowerCase() === 'a') {
        useEqStore.getState().setActiveSlot('A');
      } else if (e.key.toLowerCase() === 'b') {
        useEqStore.getState().setActiveSlot('B');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onOpenSaveModal, disabled]);
}
