import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatInput } from '../components/ChatInput';
import type { UploadedAttachment } from '../../../hooks/useAiCounsellorChat';
import { ApiError } from '../../../lib/api-client';

vi.mock('../../../hooks/useSpeechRecognition', () => ({
  useSpeechRecognition: () => ({ listening: false, speechSupported: false, toggleListening: vi.fn() }),
}));

function pdf(name = 'marks-card.pdf', size = 2048): File {
  const file = new File(['%PDF-1.4'], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function uploaded(overrides: Partial<UploadedAttachment> = {}): UploadedAttachment {
  return {
    attachmentId: 'att_0123456789abcdef01234567', filename: 'marks-card.pdf', kind: 'pdf', sizeBytes: 2048,
    mimeType: 'application/pdf', pageCount: 1, charCount: 120, truncated: false, sessionId: 'sess-1',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function pick(files: File[]) {
  const input = screen.getByLabelText('Upload document') as HTMLInputElement;
  fireEvent.change(input, { target: { files } });
}

function renderInput(props: Partial<React.ComponentProps<typeof ChatInput>> = {}) {
  const onSend = vi.fn();
  const onUploadAttachment = vi.fn();
  const onRemoveAttachment = vi.fn().mockResolvedValue(undefined);
  const utils = render(
    <ChatInput
      onSend={onSend}
      disabled={false}
      onStop={vi.fn()}
      sessionId="sess-1"
      onUploadAttachment={onUploadAttachment}
      onRemoveAttachment={onRemoveAttachment}
      {...props}
    />,
  );
  return { ...utils, onSend, onUploadAttachment, onRemoveAttachment };
}

const textbox = () => screen.getByRole('textbox', { name: /message the ai counsellor/i });
const chips = () => within(screen.getByRole('list', { name: /attached files/i })).getAllByRole('listitem');

describe('Counsellor composer attachments', () => {
  it('uploads on pick, shows an uploading chip, then a ready chip, and blocks sending until the upload finishes', async () => {
    const upload = deferred<UploadedAttachment>();
    const { onUploadAttachment, onSend } = renderInput();
    onUploadAttachment.mockReturnValue(upload.promise);

    pick([pdf()]);
    expect(onUploadAttachment).toHaveBeenCalledWith(expect.objectContaining({ name: 'marks-card.pdf' }), expect.any(Function));
    expect(screen.getByText('Uploading…')).toBeInTheDocument();
    expect(chips()[0].querySelector('.cc-attachment-chip')).toHaveAttribute('data-state', 'uploading');

    fireEvent.change(textbox(), { target: { value: 'summarise my attached marks card' } });
    expect(screen.getByRole('button', { name: /send message/i })).toBeDisabled();
    fireEvent.keyDown(textbox(), { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();

    await act(async () => { upload.resolve(uploaded()); });
    expect(chips()[0].querySelector('.cc-attachment-chip')).toHaveAttribute('data-state', 'ready');
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    expect(textbox()).toHaveAttribute('placeholder', 'Ask a question about your attached file...');
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled();
  });

  it('sends the ready attachments with the question and clears the chips', async () => {
    const { onUploadAttachment, onSend } = renderInput();
    onUploadAttachment.mockResolvedValue(uploaded());
    pick([pdf()]);
    await screen.findByText('2 KB');

    fireEvent.change(textbox(), { target: { value: 'summarise my attached marks card' } });
    fireEvent.click(screen.getByRole('button', { name: /send message/i }));

    expect(onSend).toHaveBeenCalledWith('summarise my attached marks card', [uploaded()]);
    expect(screen.queryByRole('list', { name: /attached files/i })).not.toBeInTheDocument();
  });

  it('rejects unsupported and oversized files in the browser with an error chip, without uploading', () => {
    const { onUploadAttachment } = renderInput();
    pick([
      new File(['x'], 'photo.png', { type: 'image/png' }),
      pdf('huge.pdf', 10 * 1024 * 1024 + 1),
    ]);

    expect(onUploadAttachment).not.toHaveBeenCalled();
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map(a => a.textContent)).toEqual(['Only PDF, DOCX and TXT files can be attached.', 'Files can be at most 10 MB.']);
    expect(chips().every(li => li.querySelector('[data-state="error"]'))).toBe(true);
  });

  it('shows the server’s reason when an upload is rejected (e.g. a scanned PDF)', async () => {
    const { onUploadAttachment } = renderInput();
    onUploadAttachment.mockRejectedValue(new ApiError('No readable text was found in this PDF.', 'ATTACHMENT_UNREADABLE', 422));
    pick([pdf('scan.pdf')]);
    expect(await screen.findByRole('alert')).toHaveTextContent('No readable text was found in this PDF.');
  });

  it('maps a bare 413 from a proxy to the size limit message', async () => {
    const { onUploadAttachment } = renderInput();
    onUploadAttachment.mockRejectedValue(new ApiError('Request failed with status 413', undefined, 413));
    pick([pdf()]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Files can be at most 10 MB.');
  });

  it('removing a ready chip deletes the uploaded copy; removing an error chip just clears it', async () => {
    const { onUploadAttachment, onRemoveAttachment } = renderInput();
    onUploadAttachment.mockResolvedValue(uploaded());
    pick([pdf(), new File(['x'], 'notes.doc')]);
    await screen.findByText('2 KB');

    fireEvent.click(screen.getByRole('button', { name: 'Remove notes.doc' }));
    expect(onRemoveAttachment).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove marks-card.pdf' }));
    expect(onRemoveAttachment).toHaveBeenCalledWith(uploaded());
    expect(screen.queryByRole('list', { name: /attached files/i })).not.toBeInTheDocument();
  });

  it('cancelling an upload in progress deletes the file once it arrives', async () => {
    const upload = deferred<UploadedAttachment>();
    const { onUploadAttachment, onRemoveAttachment } = renderInput();
    onUploadAttachment.mockReturnValue(upload.promise);
    pick([pdf()]);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel uploading marks-card.pdf' }));
    expect(screen.queryByRole('list', { name: /attached files/i })).not.toBeInTheDocument();

    await act(async () => { upload.resolve(uploaded()); });
    expect(onRemoveAttachment).toHaveBeenCalledWith(uploaded());
    expect(screen.queryByText('marks-card.pdf')).not.toBeInTheDocument();
  });

  it('allows at most 3 files per message', async () => {
    const { onUploadAttachment } = renderInput();
    onUploadAttachment.mockImplementation((file: File) => Promise.resolve(uploaded({ filename: file.name, attachmentId: `att_${file.name}` })));
    pick([pdf('a.pdf'), pdf('b.pdf'), pdf('c.pdf'), pdf('d.pdf')]);

    expect(onUploadAttachment).toHaveBeenCalledTimes(3);
    expect(screen.getByRole('alert')).toHaveTextContent('You can attach up to 3 files to one message.');
    await waitFor(() => expect(screen.getAllByText('2 KB')).toHaveLength(3));
  });

  it('keeps chips when the first upload creates the conversation, and drops them when switching conversations', async () => {
    const { onUploadAttachment, onRemoveAttachment, rerender, onSend } = renderInput({ sessionId: null });
    onUploadAttachment.mockResolvedValue(uploaded({ sessionId: 'sess-new' }));
    pick([pdf()]);
    const props = { onSend, disabled: false, onStop: vi.fn(), onUploadAttachment, onRemoveAttachment };

    rerender(<ChatInput {...props} sessionId="sess-new" />);
    await screen.findByText('2 KB');
    expect(chips()).toHaveLength(1);

    rerender(<ChatInput {...props} sessionId="sess-other" />);
    expect(screen.queryByRole('list', { name: /attached files/i })).not.toBeInTheDocument();
    expect(onRemoveAttachment).toHaveBeenCalledWith(uploaded({ sessionId: 'sess-new' }));
  });

  it('disables the attach button when uploads are not wired up', () => {
    render(<ChatInput onSend={vi.fn()} disabled={false} onStop={vi.fn()} />);
    expect(screen.getByRole('button', { name: /attach document/i })).toBeDisabled();
  });
});
