import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';

export default function Employees() {
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const { companyId } = useAuth();

  useEffect(() => {
    loadEmployees();
  }, [companyId]);

  async function loadEmployees() {
    try {
      const res = await fetch('/api/employees', {
        headers: { 'X-Company-Id': companyId || '' },
      });
      if (res.ok) setEmployees((await res.json()).employees || []);
    } catch (err) {
      console.error('Failed to load employees:', err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Employee Management</h1>
          <p className="text-muted-foreground">Employees, roles, and permissions</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="text" placeholder="Search employees..." className="border border-input rounded-md px-3 py-2 text-sm w-64" />
          <Button>Add Employee</Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Company Employees</CardTitle>
          <CardDescription>Employee directory and verification status</CardDescription>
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
                  <TableHead className="text-center">Status</TableHead>
                  <TableHead className="text-center">Verified</TableHead>
                  <TableHead className="text-center">Role</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 flex items-center justify-center text-muted-foreground">
                      Loading employees...
                    </TableCell>
                  </TableRow>
                ) : employees.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 flex items-center justify-center text-muted-foreground">
                      No employees yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  employees.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="font-medium">{e.first_name} {e.last_name}</TableCell>
                      <TableCell className="text-center text-sm text-muted-foreground">{e.employee_number}</TableCell>
                      <TableCell className="text-sm">{e.position || '-'}</TableCell>
                      <TableCell className="text-center text-sm">{e.department?.name || '-'}</TableCell>
                      <TableCell className="text-center">
                        <Badge variant={e.status === 'active' ? 'success' : 'secondary'}>{e.status}</Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        {e.is_verified ? (
                          <Badge variant="verified" className="h-6 w-6 min-w-[28px] justify-center">
                            <span className="text-[10px]">✓</span>
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="h-6 w-6 min-w-[28px] justify-center">?</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-center text-sm">{e.role}</TableCell>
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
