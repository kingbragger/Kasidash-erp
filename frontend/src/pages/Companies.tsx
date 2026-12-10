import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';

export default function Companies() {
  const [companies, setCompanies] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { isPlatformOwner } = useAuth();

  useEffect(() => {
    loadCompanies();
  }, []);

  async function loadCompanies() {
    try {
      const res = await fetch('/api/auth/platform/companies', {
        headers: { 'X-Company-Id': '' },
      });
      if (res.ok) setCompanies((await res.json()).companies || []);
    } catch (err) {
      console.error('Failed to load companies:', err);
    } finally {
      setLoading(false);
    }
  }

  if (!isPlatformOwner) {
    return (
      <div className="py-10 text-center">
        <p className="text-muted-foreground">Platform owner access required.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Company Management</h1>
          <p className="text-muted-foreground">Manage all registered companies on the KasiDash platform</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Companies</CardTitle>
          <CardDescription>Company workspace administration</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Company</TableHead>
                  <TableHead>Trading Name</TableHead>
                  <TableHead className="text-center">Registration</TableHead>
                  <TableHead className="text-center">Country</TableHead>
                  <TableHead className="text-center">Currency</TableHead>
                  <TableHead className="text-center">Plan</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 flex items-center justify-center text-muted-foreground">
                      Loading companies...
                    </TableCell>
                  </TableRow>
                ) : companies.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 flex items-center justify-center text-muted-foreground">
                      No companies registered yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  companies.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-muted-foreground">{c.trading_name || '-'}</TableCell>
                      <TableCell className="text-center text-sm text-muted-foreground">{c.registration_number || '-'}</TableCell>
                      <TableCell className="text-center text-sm">{c.country}</TableCell>
                      <TableCell className="text-center text-sm">{c.currency}</TableCell>
                      <TableCell className="text-center text-sm">{c.plan}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant={c.status === 'active' ? 'success' : 'secondary'}>{c.status}</Badge>
                      </TableCell>
                      <TableCell className="text-center text-sm text-muted-foreground">{formatDate(c.created_at)}</TableCell>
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
