import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShortcutsDialog } from '@/components/portal/shell-parts';

function Harness() {
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)}>Keyboard shortcuts</button><ShortcutsDialog open={open} onOpenChange={setOpen} manager /></>;
}

describe('Dialog keyboard focus', () => {
  it('moves focus into the dialog and returns it to the trigger after Esc', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: /Keyboard shortcuts/ });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('lists the manager-only "n" shortcut only for managers', async () => {
    const { rerender } = render(<ShortcutsDialog open onOpenChange={() => {}} manager />);
    expect(await screen.findByText('New request')).toBeInTheDocument();
    rerender(<ShortcutsDialog open onOpenChange={() => {}} manager={false} />);
    expect(screen.queryByText('New request')).toBeNull();
  });
});
