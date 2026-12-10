import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate } from '@/lib/utils';

export default function Quotes() {
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { companyId } = useAuth();

  useEffect(() => {
    loadQuotes();
  }, [companyId]);

  async function loadQuotes() {
    try {
      const res = await fetch('/api/quotes', { headers: { 'X-Company-Id': companyId || '' } });
      if (res.ok) setQuotes((await res.json()).quotes || []);
    } catch (err) {
      console.error('Failed to load quotes:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Quotations</h1>
          <p className="text-muted-foreground">Create, send, and track customer quotes</p>
        </div>
        <Button>Create Quote</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Quotes</CardTitle>
          <CardDescription>Professional quotations with company branding</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Quote #</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center">Valid Until</TableHead>
                  <TableHead className="text-center">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow><TableCell colSpan={6} className="h-24 flex items-center justify-center text-muted-foreground">Loading quotes...</TableCell></TableRow>
                ) : quotes.length === 0 ? (
                  <TableRow><TableCell colSpan={6} className="h-24 flex items-center justify-center text-muted-foreground">No quotes yet.</TableCell></TableRow>
                ) : (
                  quotes.map((q) => (
                    <TableRow key={q.id}>
                      <TableCell className="font-medium">{q.quote_number}</TableCell>
                      <TableCell>{q.customer?.company_name || q.customer?.first_name || '-'}</TableCell>
                      <TableCell className="text-right font-medium">{formatCurrency(q.total || 0)}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant={q.status === 'accepted' ? 'success' : q.status === 'sent' ? 'warning' : 'secondary'}>{q.status}</Badge>
                      </TableCell>
                      <TableCell className="text-center text-sm">{formatDate(q.valid_until || q.created_at)}</TableCell>
                      <TableCell className="text-center text-sm text-muted-foreground">{formatDate(q.created_at)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
