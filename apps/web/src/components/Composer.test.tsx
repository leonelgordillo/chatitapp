import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Composer } from './Composer';
import { Toaster } from './Toaster';

function setup(onSend = vi.fn(async () => {})) {
  const onTyping = vi.fn();
  render(
    <MemoryRouter>
      <Toaster>
        <Composer roomId="RoomAAAAAA" topic="Late night lo-fi" onSend={onSend} onTyping={onTyping} />
      </Toaster>
    </MemoryRouter>,
  );
  return { onSend, onTyping, textbox: screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement, user: userEvent.setup() };
}

describe('Composer', () => {
  it('sends text on Enter and clears the box', async () => {
    const { onSend, onTyping, textbox, user } = setup();
    await user.type(textbox, 'hello there{Enter}');
    expect(onSend).toHaveBeenCalledWith({ kind: 'text', roomId: 'RoomAAAAAA', body: 'hello there' });
    expect(onTyping).toHaveBeenCalled();
    expect(textbox.value).toBe('');
  });

  it('inserts a new line on Shift+Enter instead of sending', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(onSend).not.toHaveBeenCalled();
    expect(textbox.value).toBe('line one\nline two');
  });

  it('does not send blank messages', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('sends YouTube links as embeds, keeping any text around them', async () => {
    const { onSend, textbox, user } = setup();
    await user.type(textbox, 'https://youtu.be/dQw4w9WgXcQ{Enter}');
    expect(onSend).toHaveBeenLastCalledWith({ kind: 'youtube', roomId: 'RoomAAAAAA', url: 'https://youtu.be/dQw4w9WgXcQ' });

    await user.type(textbox, 'classic https://www.youtube.com/watch?v=dQw4w9WgXcQ{Enter}');
    expect(onSend).toHaveBeenLastCalledWith({
      kind: 'youtube',
      roomId: 'RoomAAAAAA',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      body: 'classic https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });
  });

  it('keeps the text and shows the error when sending fails', async () => {
    const { textbox, user } = setup(vi.fn(async () => Promise.reject(new Error("You're sending messages too quickly"))));
    await user.type(textbox, 'important{Enter}');
    expect(await screen.findByText("You're sending messages too quickly")).toBeTruthy();
    expect(textbox.value).toBe('important');
  });
});
