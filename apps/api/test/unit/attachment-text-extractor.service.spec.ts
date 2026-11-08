import {
  AttachmentTextExtractorService, docxXmlToText, MAX_ATTACHMENT_BYTES, MAX_STORED_CHARS, normalizeExtractedText,
} from '../../src/modules/counsellor/services/attachment-text-extractor.service';
import { DomainException } from '../../src/common/filters/domain.exception';
import { docxParagraph, makeDocx, makePdf, makeTextlessPdf } from './fixtures/counsellor-attachment-fixtures';

async function expectDomainError(work: Promise<unknown>, code: string, status: number) {
  const err = await work.then(() => null, e => e);
  expect(err).toBeInstanceOf(DomainException);
  expect((err as DomainException).code).toBe(code);
  expect((err as DomainException).getStatus()).toBe(status);
}

describe('AttachmentTextExtractorService', () => {
  const extractor = new AttachmentTextExtractorService();

  describe('PDF', () => {
    it('extracts the real text of a one-page PDF', async () => {
      const pdf = makePdf([['II PUC Marks Card 2026', 'Physics 88', 'Mathematics 95']]);
      const result = await extractor.extract('marks-card.pdf', pdf);
      expect(result.kind).toBe('pdf');
      expect(result.mimeType).toBe('application/pdf');
      expect(result.pageCount).toBe(1);
      expect(result.text).toContain('II PUC Marks Card 2026');
      expect(result.text).toContain('Physics 88');
      expect(result.text).toContain('Mathematics 95');
      expect(result.text).not.toMatch(/\[Page \d\]/);
      expect(result.truncated).toBe(false);
    });

    it('labels pages of a multi-page PDF', async () => {
      const result = await extractor.extract('report.pdf', makePdf([['Semester 1 SGPA 8.4'], ['Semester 2 SGPA 8.9']]));
      expect(result.pageCount).toBe(2);
      expect(result.text).toBe('[Page 1]\nSemester 1 SGPA 8.4\n\n[Page 2]\nSemester 2 SGPA 8.9');
    });

    it('rejects a PDF with no text layer (scanned) instead of guessing', async () => {
      await expectDomainError(extractor.extract('scan.pdf', makeTextlessPdf()), 'ATTACHMENT_UNREADABLE', 422);
    });

    it('rejects a corrupt PDF', async () => {
      await expectDomainError(
        extractor.extract('broken.pdf', Buffer.from('%PDF-1.4\nthis is not really a pdf')),
        'ATTACHMENT_UNREADABLE', 422,
      );
    });
  });

  describe('DOCX', () => {
    it('extracts paragraphs, tables, tabs and XML entities', async () => {
      const docx = await makeDocx(
        docxParagraph('Statement of Marks')
        + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Chemistry</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>91</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
        + '<w:p><w:r><w:t>Result:</w:t></w:r><w:r><w:tab/><w:t>Distinction &amp; Rank &lt;100&gt;</w:t></w:r></w:p>'
        + '<w:p><w:r><w:delText>deleted revision</w:delText><w:instrText>PAGE</w:instrText></w:r></w:p>',
      );
      const result = await extractor.extract('marks.docx', docx);
      expect(result.kind).toBe('docx');
      expect(result.text).toContain('Statement of Marks');
      expect(result.text).toMatch(/Chemistry\s+91/);
      expect(result.text).toContain('Result:\tDistinction & Rank <100>');
      expect(result.text).not.toContain('deleted revision');
      expect(result.text).not.toContain('PAGE');
    });

    it('rejects a zip that is not a Word document', async () => {
      const JSZip = (await import('jszip')).default;
      const zip = new JSZip();
      zip.file('hello.txt', 'hi');
      const buf = await zip.generateAsync({ type: 'nodebuffer' });
      await expectDomainError(extractor.extract('fake.docx', buf), 'ATTACHMENT_UNREADABLE', 422);
    });
  });

  describe('TXT', () => {
    it('decodes UTF-8 (with BOM) and normalizes line endings', async () => {
      const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('KCET rank: 4521\r\nCategory: 2AG\r\n', 'utf8')]);
      const result = await extractor.extract('notes.txt', buf);
      expect(result).toMatchObject({ kind: 'txt', mimeType: 'text/plain', text: 'KCET rank: 4521\nCategory: 2AG' });
    });

    it('decodes UTF-16LE files saved by Windows Notepad', async () => {
      const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('ಕನ್ನಡ 97', 'utf16le')]);
      expect((await extractor.extract('marks.txt', buf)).text).toBe('ಕನ್ನಡ 97');
    });

    it('rejects a binary file renamed to .txt', async () => {
      await expectDomainError(extractor.extract('photo.txt', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00])), 'ATTACHMENT_UNSUPPORTED_TYPE', 415);
    });

    it('rejects an empty or whitespace-only file', async () => {
      await expectDomainError(extractor.extract('blank.txt', Buffer.from('   \n\n ')), 'ATTACHMENT_UNREADABLE', 422);
      await expectDomainError(extractor.extract('empty.txt', Buffer.alloc(0)), 'ATTACHMENT_UNREADABLE', 422);
    });
  });

  describe('type and size limits', () => {
    it.each([
      ['photo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])],
      ['resume.doc', Buffer.from('legacy word')],
      ['script.exe', Buffer.from('MZ')],
      ['noextension', Buffer.from('plain')],
    ])('rejects unsupported file %s', async (name, buf) => {
      await expectDomainError(extractor.extract(name, buf), 'ATTACHMENT_UNSUPPORTED_TYPE', 415);
    });

    it('rejects a file whose content does not match its extension', async () => {
      await expectDomainError(extractor.extract('marks.pdf', Buffer.from('just text, not a PDF')), 'ATTACHMENT_UNSUPPORTED_TYPE', 415);
      await expectDomainError(extractor.extract('marks.docx', makePdf([['x']])), 'ATTACHMENT_UNSUPPORTED_TYPE', 415);
    });

    it('rejects files over 10 MB', async () => {
      await expectDomainError(extractor.extract('big.txt', Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x61)), 'ATTACHMENT_TOO_LARGE', 413);
    });

    it('caps stored text and flags it as truncated', () => {
      const { text, truncated } = normalizeExtractedText('a'.repeat(MAX_STORED_CHARS + 50));
      expect(text).toHaveLength(MAX_STORED_CHARS);
      expect(truncated).toBe(true);
    });
  });

  it('docxXmlToText ignores text outside <w:t> runs', () => {
    expect(docxXmlToText('<w:p><w:pPr><w:rStyle w:val="Title"/></w:pPr><w:r><w:t>Hello</w:t></w:r></w:p>')).toBe('Hello\n');
  });
});
