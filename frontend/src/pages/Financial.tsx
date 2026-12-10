import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { BarChart, Bar, ResponsiveContainer } from 'recharts';
import { formatCurrency } from '@/lib/utils';

export default function Financial() {
  const [entries, setEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { companyId } = useAuth();

  useEffect(() => {
    loadData();
  }, [companyId]);

  async function loadData() {
    try {
      const res = await fetch('/api/financial/journal-entries', { headers: { 'X-Company-Id': companyId || '' } });
      if (res.ok) setEntries((await res.json()).journalEntries || []);
    } catch (err) {
      console.error('Financial load error:', err);
    } finally {
      setLoading(false);
    }
  }

  const totalDebit = entries.reduce((s: number, e: any) => s + (e.total_debit || 0), 0);
  const totalCredit = entries.reduce((s: number, e: any) => s + (e.total_credit || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Financial Management</h1>
          <p className="text-muted-foreground">Double-entry bookkeeping and financial statements</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <div className="p-4 rounded-xl border bg-muted/50">
          <div className="text-xs text-muted-foreground">Total Debits</div>
          <div className="text-xl font-bold">{formatCurrency(totalDebit)}</div>
        </div>
        <div className="p-4 rounded-xl border bg-muted/50">
          <div className="text-xs text-muted-foreground">Total Credits</div>
          <div className="text-xl font-bold">{formatCurrency(totalCredit)}</div>
        </div>
        <div className="p-4 rounded-xl border bg-muted/50">
          <div className="text-xs text-muted-foreground">Difference</div>
          <div className="text-xl font-bold">{formatCurrency(totalDebit - totalCredit)}</div>
        </div>
        <div className="p-4 rounded-xl border bg-muted/50">
          <div className="text-xs text-muted-foreground">Journal Entries</div>
          <div className="text-xl font-bold">{entries.length}</div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Debits vs Credits</CardTitle>
            <CardDescription>Journal entry totals</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={entries.slice(0, 10).reverse()}>
                  <Bar dataKey="total_debit" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="total_credit" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Journal Entries</CardTitle>
            <CardDescription>Posted financial transactions</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table size="sm">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-24">Journal #</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Date</TableHead>
                    <TableHead className="text-right">Debit</TableHead>
                    <TableHead className="text-right">Credit</TableHead>
                    <TableHead className="text-center">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 flex items-center justify-center text-muted-foreground">
                        Loading...
                      </TableCell>
                    </TableRow>
                  ) : entries.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-24 flex items-center justify-center text-muted-foreground">
                        No journal entries.
                      </TableCell>
                    </TableRow>
                  ) : (
                    entries.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">{e.journal_number}</TableCell>
                        <TableCell className="text-sm">{e.description}</TableCell>
                        <TableCell className="text-right text-sm text-muted-foreground">{e.transaction_date}</TableCell>
                        <TableCell className="text-right text-sm">{formatCurrency(e.total_debit)}</TableCell>
                        <TableCell className="text-right text-sm">{formatCurrency(e.total_credit)}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant="success">{e.status}</Badge>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
