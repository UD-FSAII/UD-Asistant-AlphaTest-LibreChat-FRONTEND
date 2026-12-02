import React from 'react';
import { read } from 'xlsx';
import remarkGfm from 'remark-gfm';
import ReactMarkdown from 'react-markdown';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ExtraProps } from 'react-markdown';
import { toCsv, toXlsx, toNumber, tableToRows, tableFilename } from '~/utils/spreadsheet';
import { unicodeCitation } from '~/components/Web/plugin';
import MarkdownLite from '../MarkdownLite';
import { useLocalize } from '~/hooks';

jest.mock('~/data-provider');
jest.mock('~/hooks');

type TableNode = NonNullable<ExtraProps['node']>;

const mockUseLocalize = useLocalize as jest.MockedFunction<typeof useLocalize>;

const parseTable = (markdown: string): TableNode => {
  let captured: TableNode | undefined;
  const Capture = ({ node }: ExtraProps) => {
    captured = node;
    return null;
  };
  render(
    <ReactMarkdown remarkPlugins={[remarkGfm, unicodeCitation]} components={{ table: Capture }}>
      {markdown}
    </ReactMarkdown>,
  );
  if (!captured) {
    throw new Error('no table rendered');
  }
  return captured;
};

const readBlob = (blob: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result ?? '');
    reader.onerror = () => reject(reader.error);
    if (as === 'text') {
      reader.readAsText(blob);
    } else {
      reader.readAsArrayBuffer(blob);
    }
  });

const tableMarkdown = [
  '| Program | Deadline | Credits |',
  '| --- | --- | --- |',
  '| CS BS | Jan 15 | 124 |',
  '| Data Science | Feb 1 | 120 |',
].join('\n');

describe('spreadsheet export', () => {
  it('reads header and body rows as the visible cell text', () => {
    const node = parseTable(
      [
        '| Course | Info |',
        '| --- | --- |',
        '| **CISC 108** | See [catalog](https://catalog.udel.edu) and `ABC` |',
      ].join('\n'),
    );

    expect(tableToRows(node)).toEqual([
      ['Course', 'Info'],
      ['CISC 108', 'See catalog and ABC'],
    ]);
  });

  it('leaves citation badges out of cells and keeps highlighted text', () => {
    const node = parseTable(
      [
        '| Term | Deadline |',
        '| --- | --- |',
        '| \ue203Fall\ue204\ue202turn0search1 | Jan 15 \ue202turn0search0 |',
      ].join('\n'),
    );

    expect(tableToRows(node)).toEqual([
      ['Term', 'Deadline'],
      ['Fall', 'Jan 15'],
    ]);
  });

  it('writes RFC 4180 CSV with a BOM and CRLF line endings', () => {
    const csv = toCsv([
      ['Name', 'Note'],
      ['Smith, J.', 'He said "hi"'],
      ['Multi', 'a\nb'],
    ]);

    expect(csv).toBe('\uFEFFName,Note\r\n"Smith, J.","He said ""hi"""\r\nMulti,"a\nb"\r\n');
  });

  it('keeps spreadsheet formulas from running but leaves numbers alone', () => {
    const csv = toCsv([['=SUM(A1:A2)', '+1 302 831 2792', '@cmd', '-5', '-', '1,234']]);

    expect(csv).toBe(`\uFEFF'=SUM(A1:A2),'+1 302 831 2792,'@cmd,-5,-,"1,234"\r\n`);
  });

  it('treats only plain numbers as numeric', () => {
    expect(toNumber('1,234')).toBe(1234);
    expect(toNumber('-3.5')).toBe(-3.5);
    expect(toNumber('0.25')).toBe(0.25);
    expect(toNumber('2026')).toBe(2026);
    expect(toNumber('00123')).toBeNull();
    expect(toNumber('12,34')).toBeNull();
    expect(toNumber('CISC 108')).toBeNull();
    expect(toNumber('$3,500')).toBeNull();
    expect(toNumber('1234567890123456')).toBeNull();
  });

  it('builds an xlsx workbook with numeric cells and text kept as text', async () => {
    const buffer = await toXlsx([
      ['Course', 'Credits', 'Code', 'Note'],
      ['CISC 108', '3', '00123', '=1+1'],
    ]);
    const sheet = read(buffer, { type: 'array', cellStyles: true }).Sheets.Table;

    expect(sheet.A1).toMatchObject({ t: 's', v: 'Course' });
    expect(sheet.B2).toMatchObject({ t: 'n', v: 3 });
    expect(sheet.C2).toMatchObject({ t: 's', v: '00123' });
    expect(sheet.D2).toMatchObject({ t: 's', v: '=1+1' });
    expect(sheet.D2.f).toBeUndefined();
    expect(sheet['!cols']).toHaveLength(4);
  });

  it('names files by date and time', () => {
    expect(tableFilename('csv', new Date(2026, 11, 2, 9, 5))).toBe('table-20261202-0905.csv');
    expect(tableFilename('xlsx', new Date(2026, 0, 31, 23, 59))).toBe('table-20260131-2359.xlsx');
  });
});

describe('TableExport under rendered tables', () => {
  const createObjectURL = jest.fn<string, [Blob]>();
  const downloads: string[] = [];

  beforeAll(() => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
  });

  beforeEach(() => {
    downloads.length = 0;
    createObjectURL.mockReset();
    createObjectURL.mockImplementation(() => 'blob:table');
    mockUseLocalize.mockReturnValue(((key: string) => key) as ReturnType<typeof useLocalize>);
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.getAttribute('download') ?? '');
    });
  });

  const lastBlob = (): Blob => createObjectURL.mock.calls[createObjectURL.mock.calls.length - 1][0];

  it('shows CSV and Excel buttons below the table, outside the scroll wrapper', () => {
    render(<MarkdownLite content={tableMarkdown} />);

    const wrapper = screen.getByRole('table').parentElement;
    const csvButton = screen.getByRole('button', { name: 'com_ui_download_table_csv' });
    const excelButton = screen.getByRole('button', { name: 'com_ui_download_table_excel' });

    expect(wrapper).toHaveClass('markdown-table-wrapper', 'w-full', 'max-w-full');
    expect(wrapper).not.toContainElement(csvButton);
    expect(csvButton).toHaveTextContent('com_ui_table_csv');
    expect(excelButton).toHaveTextContent('com_ui_table_excel');
  });

  it('downloads the table as CSV', async () => {
    render(<MarkdownLite content={tableMarkdown} />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_download_table_csv' }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]).toMatch(/^table-\d{8}-\d{4}\.csv$/);
    expect(lastBlob().type).toBe('text/csv;charset=utf-8');
    expect(await readBlob(lastBlob(), 'text')).toContain(
      'Program,Deadline,Credits\r\nCS BS,Jan 15,124\r\nData Science,Feb 1,120\r\n',
    );
  });

  it('downloads the table as an Excel workbook', async () => {
    render(<MarkdownLite content={tableMarkdown} />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_download_table_excel' }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]).toMatch(/^table-\d{8}-\d{4}\.xlsx$/);
    const sheet = read(await readBlob(lastBlob(), 'buffer'), { type: 'array' }).Sheets.Table;
    expect(sheet.A1).toMatchObject({ t: 's', v: 'Program' });
    expect(sheet.C2).toMatchObject({ t: 'n', v: 124 });
  });
});
