import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/utils';


export default function Badges() {
  const [badges, setBadges] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { companyId } = useAuth();

  useEffect(() => {
    loadBadges();
  }, [companyId]);

  async function loadBadges() {
    try {
      const res = await fetch('/api/badges', {
        headers: { 'X-Company-Id': companyId || '' },
      });
      if (res.ok) setBadges((await res.json()).badges || []);
    } catch (err) {
      console.error('Failed to load badges:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Verified Employee Badges</h1>
          <p className="text-muted-foreground">Internal company verification — not Meta verification</p>
        </div>
        <Button>Grant Badge</Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Verified Employees</CardTitle>
          <CardDescription>Employees with official company verification badges</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Employee</TableHead>
                  <TableHead className="text-center">Employee No.</TableHead>
                  <TableHead>Position</TableHead>
                  <TableHead className="text-center">Department</TableHead>
                  <TableHead className="text-center">Badge</TableHead>
                  <TableHead className="text-center">Verified</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 flex items-center justify-center text-muted-foreground">
                      Loading badges...
                    </TableCell>
                  </TableRow>
                ) : badges.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 flex items-center justify-center text-muted-foreground">
                      No verified badges yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  badges.map((b) => {
                    const emp = b.employee || {};
                    return (
                      <TableRow key={b.id}>
                        <TableCell className="font-medium">{emp.first_name} {emp.last_name}</TableCell>
                        <TableCell className="text-center text-sm text-muted-foreground">{emp.employee_number}</TableCell>
                        <TableCell className="text-sm">{emp.position || '-'}</TableCell>
                        <TableCell className="text-center text-sm">{b.department?.name || '-'}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant="verified" className="h-7 w-7 min-w-[32px] justify-center">
                            <span className="text-xs">✓</span>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center text-sm">{formatDate(b.verified_at)}</TableCell>
                        <TableCell className="text-center">
                          <Badge variant={b.status === 'active' ? 'success' : 'secondary'}>{b.status}</Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
