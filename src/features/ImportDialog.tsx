import * as React from 'react';
import { AlertCircle, CheckCircle2, FileUp, Info } from 'lucide-react';
import { repo } from '@/data';
import { useAccounts, useAction, useCategories, useTransactions } from '@/hooks/useData';
import { parseTransactionsCsv, SAMPLE_CSV, downloadFile, type ImportRow, CSV_COLUMNS } from '@/lib/csv';
import { formatMoney } from '@/lib/money';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge, Field, Select, Switch } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const accounts = (useAccounts().data ?? []).filter((a) => !a.is_archived);
  const categories = useCategories().data ?? [];
  const existing = useTransactions().data ?? [];
  const [fileName, setFileName] = React.useState('');
  const [text, setText] = React.useState('');
  const [defaultAccount, setDefaultAccount] = React.useState('');
  const [dayFirst, setDayFirst] = React.useState(false);
  const [skipDuplicates, setSkipDuplicates] = React.useState(true);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => { if (!defaultAccount && accounts[0]) setDefaultAccount(accounts[0].id); }, [accounts, defaultAccount]);
  React.useEffect(() => { if (!open) { setText(''); setFileName(''); } }, [open]);

  const result = React.useMemo(
    () => (text ? parseTransactionsCsv(text, { accounts, categories, existing, defaultAccountId: defaultAccount || null, dayFirst }) : null),
    [text, accounts, categories, existing, defaultAccount, dayFirst],
  );
  const rows = result?.rows ?? [];
  const valid = rows.filter((r) => r.input && (!skipDuplicates || !r.duplicate));
  const invalid = rows.filter((r) => r.errors.length);
  const dups = rows.filter((r) => r.duplicate);

  const importAction = useAction(() => repo.createTransactions(valid.map((r) => r.input!)), {
    success: (n) => `Imported ${n} transaction${n === 1 ? '' : 's'}`,
    onSuccess: () => onOpenChange(false),
  });

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { setText(''); setFileName(`${f.name} — file is larger than 2 MB`); return; }
    setFileName(f.name);
    setText(await f.text());
  };

  const accName = (id: string) => accounts.find((a) => a.id === id);
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? '—';

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Import transactions from CSV" description="Preview and validate rows before anything is saved." className="sm:max-w-3xl"
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button disabled={!valid.length} loading={importAction.isPending} onClick={() => importAction.mutate(undefined)}>Import {valid.length || ''} row{valid.length === 1 ? '' : 's'}</Button>
      </>}>
      {accounts.length === 0 ? (
        <p className="rounded-md bg-secondary p-4 text-sm">Create an account before importing transactions.</p>
      ) : (
        <div className="space-y-4">
          <div
            className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}
          >
            <FileUp className="h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="mt-2 text-sm font-medium">{fileName || 'Drop a CSV file here'}</p>
            <p className="text-xs text-muted-foreground">Columns: {CSV_COLUMNS.join(', ')} (date, description, amount required)</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => inputRef.current?.click()}>Choose file</Button>
              <Button size="sm" variant="ghost" onClick={() => downloadFile('spendgood-import-template.csv', SAMPLE_CSV)}>Download template</Button>
            </div>
            <input ref={inputRef} type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV file" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Default account" htmlFor="imp-acc" hint="Used when a row's account is blank or unknown">
              <Select id="imp-acc" value={defaultAccount} onChange={(e) => setDefaultAccount(e.target.value)}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </Select>
            </Field>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 sm:mt-6">
              <label htmlFor="imp-dayfirst" className="text-sm">Dates are day-first (dd/mm)</label>
              <Switch id="imp-dayfirst" label="Dates are day-first" checked={dayFirst} onCheckedChange={setDayFirst} />
            </div>
            <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 sm:mt-6">
              <label htmlFor="imp-dups" className="text-sm">Skip duplicates</label>
              <Switch id="imp-dups" label="Skip duplicates" checked={skipDuplicates} onCheckedChange={setSkipDuplicates} />
            </div>
          </div>

          {result?.fatal && <p role="alert" className="flex gap-2 rounded-md bg-negative/10 p-3 text-sm text-negative"><AlertCircle className="h-4 w-4 shrink-0" />{result.fatal}</p>}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge tone="positive"><CheckCircle2 className="h-3 w-3" />{valid.length} ready</Badge>
                {invalid.length > 0 && <Badge tone="negative"><AlertCircle className="h-3 w-3" />{invalid.length} invalid (will be skipped)</Badge>}
                {dups.length > 0 && <Badge tone="warning"><Info className="h-3 w-3" />{dups.length} possible duplicate{dups.length === 1 ? '' : 's'}{skipDuplicates ? ' (skipped)' : ''}</Badge>}
              </div>
              <div className="max-h-[40vh] overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-secondary text-left"><tr>
                    <th className="px-2 py-2">Line</th><th className="px-2 py-2">Date</th><th className="px-2 py-2">Description</th>
                    <th className="px-2 py-2">Type</th><th className="px-2 py-2">Category</th><th className="px-2 py-2 text-right">Amount</th><th className="px-2 py-2">Status</th>
                  </tr></thead>
                  <tbody className="divide-y">
                    {rows.slice(0, 300).map((r: ImportRow) => {
                      const a = r.input ? accName(r.input.account_id) : undefined;
                      return (
                        <tr key={r.line} className={cn(r.errors.length ? 'bg-negative/5' : r.duplicate ? 'bg-warning/5' : '')}>
                          <td className="px-2 py-1.5 text-muted-foreground">{r.line}</td>
                          <td className="whitespace-nowrap px-2 py-1.5">{r.input?.date ?? r.raw.date}</td>
                          <td className="max-w-[180px] truncate px-2 py-1.5">{r.input?.description ?? r.raw.description}</td>
                          <td className="px-2 py-1.5">{r.input?.type ?? '—'}</td>
                          <td className="px-2 py-1.5">{r.input ? catName(r.input.category_id) : '—'}</td>
                          <td className="tabular whitespace-nowrap px-2 py-1.5 text-right">{r.input && a ? formatMoney(r.input.amount, a.currency) : r.raw.amount}</td>
                          <td className="px-2 py-1.5">
                            {r.errors.length ? <span className="text-negative">{r.errors.join('; ')}</span>
                              : r.warnings.length ? <span className="text-warning">{r.warnings.join('; ')}</span>
                              : <span className="text-positive">OK</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {rows.length > 300 && <p className="p-2 text-center text-xs text-muted-foreground">Showing first 300 of {rows.length} rows</p>}
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
