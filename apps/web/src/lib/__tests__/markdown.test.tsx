import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../markdown';

const source = '## Title\n\n| A | B |\n|---|:---:|\n| 1 | **2** |\n\nAfter table.';

describe('renderMarkdown', () => {
  it('keeps headings and tables as plain text by default (existing callers unchanged)', () => {
    const { container } = render(<div>{renderMarkdown(source)}</div>);
    expect(container.querySelector('h3, table')).toBeNull();
    expect(container.textContent).toContain('## Title');
  });

  it('renders headings and GFM tables when extended is enabled', () => {
    render(<div>{renderMarkdown(source, { extended: true })}</div>);
    expect(screen.getByRole('heading', { name: 'Title' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map(th => th.textContent)).toEqual(['A', 'B']);
    expect(screen.getByRole('cell', { name: '2' }).querySelector('strong')).not.toBeNull();
    expect(screen.getByText('After table.')).toBeInTheDocument();
  });

  it('does not treat a lone pipe in prose as a table', () => {
    const { container } = render(<div>{renderMarkdown('Use KCET | COMEDK ranks.', { extended: true })}</div>);
    expect(container.querySelector('table')).toBeNull();
  });
});
