import { memo, useCallback } from 'react';
import { Download } from 'lucide-react';
import { useToastContext } from '@librechat/client';
import type { ExtraProps } from 'react-markdown';
import type { TableFormat } from '~/utils/spreadsheet';
import type { TranslationKeys } from '~/hooks';
import { downloadTable } from '~/utils/spreadsheet';
import { useLocalize } from '~/hooks';

type TTableExportProps = {
  node?: ExtraProps['node'];
};

type TExportOption = {
  format: TableFormat;
  label: TranslationKeys;
  ariaLabel: TranslationKeys;
};

const EXPORT_OPTIONS: TExportOption[] = [
  { format: 'csv', label: 'com_ui_table_csv', ariaLabel: 'com_ui_download_table_csv' },
  { format: 'xlsx', label: 'com_ui_table_excel', ariaLabel: 'com_ui_download_table_excel' },
];

const TableExport = memo(function TableExport({ node }: TTableExportProps) {
  const localize = useLocalize();
  const { showToast } = useToastContext();

  const download = useCallback(
    (format: TableFormat) => {
      if (!node) {
        return;
      }
      downloadTable(node, format).catch((error: Error) => {
        console.error('Error exporting table:', error);
        showToast({ status: 'error', message: localize('com_ui_table_export_error') });
      });
    },
    [node, localize, showToast],
  );

  if (!node) {
    return null;
  }

  return (
    <div className="mt-1 flex justify-end gap-1 text-xs text-text-secondary">
      {EXPORT_OPTIONS.map(({ format, label, ariaLabel }) => (
        <button
          key={format}
          type="button"
          aria-label={localize(ariaLabel)}
          onClick={() => download(format)}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Download className="size-3.5" aria-hidden="true" />
          {localize(label)}
        </button>
      ))}
    </div>
  );
});
TableExport.displayName = 'TableExport';

export default TableExport;
