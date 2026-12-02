import type { ExtraProps } from 'react-markdown';
import type { ColInfo } from 'xlsx';
import { triggerDownload } from './downloadFile';
import { CLEANUP_REGEX } from './citations';

type TableNode = NonNullable<ExtraProps['node']>;
type TableChild = TableNode['children'][number];
type XlsxModule = typeof import('xlsx');

export type TableFormat = 'csv' | 'xlsx';

const SKIPPED_TAGS = new Set(['citation', 'composite-citation', 'annotation']);
const CELL_TAGS = new Set(['th', 'td']);
const NUMBER_PATTERN = /^-?(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)(?:\.\d+)?$/;
const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const CSV_SPECIAL = /[",\r\n]/;
const MAX_SAFE_DIGITS = 15;
const MIN_COLUMN_WIDTH = 6;
const MAX_COLUMN_WIDTH = 60;
const MIME_TYPES: Record<TableFormat, string> = {
  csv: 'text/csv;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

let xlsxPromise: Promise<XlsxModule> | null = null;

const loadXlsx = async (): Promise<XlsxModule> => {
  xlsxPromise ??= import('xlsx').catch((error) => {
    xlsxPromise = null;
    throw error;
  });
  return xlsxPromise;
};

const isHidden = (node: TableNode): boolean => {
  const hidden = node.properties.ariaHidden;
  return hidden === true || hidden === 'true';
};

const textOf = (node: TableChild): string => {
  if (node.type === 'text') {
    return node.value;
  }
  if (node.type !== 'element') {
    return '';
  }
  if (node.tagName === 'br') {
    return '\n';
  }
  if (node.tagName === 'img') {
    return String(node.properties.alt ?? '');
  }
  if (SKIPPED_TAGS.has(node.tagName) || isHidden(node)) {
    return '';
  }
  return node.children.map(textOf).join('');
};

const normalize = (text: string): string =>
  text
    .replace(CLEANUP_REGEX, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();

const isCell = (node: TableChild): node is TableNode =>
  node.type === 'element' && CELL_TAGS.has(node.tagName);

const rowsOf = (node: TableChild): string[][] => {
  if (node.type !== 'element') {
    return [];
  }
  if (node.tagName === 'tr') {
    return [node.children.filter(isCell).map((cell) => normalize(textOf(cell)))];
  }
  return node.children.flatMap(rowsOf);
};

/** Visible cell text of a rendered markdown table, header row first; citation badges are left out. */
export const tableToRows = (table: TableNode): string[][] => table.children.flatMap(rowsOf);

/** Plain numbers only ("1,234", "-3.5"); leading zeros and values past 15 digits stay text. */
export const toNumber = (value: string): number | null => {
  if (!NUMBER_PATTERN.test(value)) {
    return null;
  }
  if (value.replace(/\D/g, '').length > MAX_SAFE_DIGITS) {
    return null;
  }
  return Number(value.replace(/,/g, ''));
};

const csvCell = (value: string): string => {
  const guarded =
    value.length > 1 && FORMULA_PREFIX.test(value) && toNumber(value) === null
      ? `'${value}`
      : value;
  return CSV_SPECIAL.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
};

/**
 * RFC 4180 CSV with a UTF-8 BOM so Excel reads accents correctly. Text starting with
 * `= + - @` gets a leading apostrophe so a spreadsheet never runs it as a formula.
 */
export const toCsv = (rows: string[][]): string =>
  `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;

const columnWidths = (rows: string[][]): ColInfo[] =>
  rows
    .reduce<number[]>((widths, row) => {
      row.forEach((value, index) => {
        const longest = Math.max(...value.split('\n').map((line) => line.length));
        widths[index] = Math.max(widths[index] ?? 0, longest);
      });
      return widths;
    }, [])
    .map((width) => ({
      wch: Math.min(Math.max(width, MIN_COLUMN_WIDTH) + 2, MAX_COLUMN_WIDTH),
    }));

/** One-sheet workbook; plain numbers become numeric cells, everything else stays text. */
export const toXlsx = async (rows: string[][]): Promise<ArrayBuffer> => {
  const { utils, write } = await loadXlsx();
  const sheet = utils.aoa_to_sheet(rows.map((row) => row.map((value) => toNumber(value) ?? value)));
  sheet['!cols'] = columnWidths(rows);
  const book = utils.book_new(sheet, 'Table');
  return write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
};

const pad = (value: number): string => String(value).padStart(2, '0');

export const tableFilename = (format: TableFormat, date: Date = new Date()): string =>
  `table-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}.${format}`;

export const downloadTable = async (table: TableNode, format: TableFormat): Promise<void> => {
  const rows = tableToRows(table);
  const content = format === 'csv' ? toCsv(rows) : await toXlsx(rows);
  const blob = new Blob([content], { type: MIME_TYPES[format] });
  triggerDownload(URL.createObjectURL(blob), tableFilename(format));
};
