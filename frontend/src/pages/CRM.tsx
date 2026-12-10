import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, Phone, Target } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';

export default function CRM() {
  const [customers, setCustomers] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [opps, setOpps] = useState<any[]>([]);
  const { companyId } = useAuth();

  useEffect(() => {
    loadData();
  }, [companyId]);

  async function loadData() {
    try {
      const [cRes, lRes, oRes] = await Promise.all([
        fetch('/api/customers', { headers: { 'X-Company-Id': companyId || '' } }),
        fetch('/api/leads', { headers: { 'X-Company-Id': companyId || '' } }),
        fetch('/api/opportunities', { headers: { 'X-Company-Id': companyId || '' } }),
      ]);
      if (cRes.ok) setCustomers((await cRes.json()).customers || []);
      if (lRes.ok) setLeads((await lRes.json()).leads || []);
      if (oRes.ok) setOpps((await oRes.json()).opportunities || []);
    } catch (err) {
      console.error('CRM load error:', err);
    }
  }

  function Section({ title, icon: Icon, data, empty }: { title: string; icon: React.ComponentType<{ className?: string }>; data: any[]; empty: string }) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Icon className="h-4 w-4" /> {title}
          </CardTitle>
          <span className="text-xs font-medium text-muted-foreground">{data.length}</span>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="overflow-x-auto">
            <Table size="sm">
              <TableHeader>
                <TableRow>
                  {data.length > 0 ? Object.keys(data[0]).map((k) => <TableHead key={k} className="text-xs">{k}</TableHead>) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-4">
                      {empty}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.map((row, i) => (
                    <TableRow key={i}>
                      {Object.values(row).map((v, j) => (
                        <TableCell key={j} className="text-xs">
                          {String(v)}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customer Relationship Management</h1>
          <p className="text-muted-foreground">Customers, leads, and sales pipeline</p>
        </div>
        <Button>Add Customer</Button>
      </div>

      <div className="grid gap-4 md:grid-cols-1 lg:grid-cols-3">
        <div className="col-span-2 lg:col-span-2">
          <Tabs defaultValue="customers" className="w-full">
            <TabsList className="w-full">
              <TabsTrigger value="customers" className="flex-1">Customers ({customers.length})</TabsTrigger>
              <TabsTrigger value="leads" className="flex-1">Leads ({leads.length})</TabsTrigger>
              <TabsTrigger value="opportunities" className="flex-1">Opportunities ({opps.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="customers">
              <Section title="Customer Directory" icon={Users} data={customers.map((c) => ({ Name: c.company_name || `${c.first_name} ${c.last_name}`, Email: c.email || '-', Phone: c.phone || '-', Status: c.status, Type: c.customer_type, Assigned: c.assignedEmployee?.first_name || '-' }))} empty="No customers yet." />
            </TabsContent>
            <TabsContent value="leads">
              <Section title="Lead Pipeline" icon={Target} data={leads.map((l) => ({ Name: `${l.first_name} ${l.last_name}`, Company: l.company_name || '-', Email: l.email || '-', Score: l.score, Status: l.status, Source: l.source || '-' }))} empty="No leads yet." />
            </TabsContent>
            <TabsContent value="opportunities">
              <Section title="Sales Opportunities" icon={Phone} data={opps.map((o) => ({ Title: o.title, Customer: o.customer?.company_name || o.customer?.first_name || '-', Value: formatCurrency(o.value || 0), Stage: o.stage, Probability: `${o.probability}%`, Assigned: o.assignedEmployee?.first_name || '-' }))} empty="No opportunities yet." />
            </TabsContent>
          </Tabs>
        </div>

        <div className="lg:col-span-1">
          <Card>
            <CardHeader><CardTitle>Quick Stats</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/50">
                <div><div className="text-xs text-muted-foreground">Total Customers</div><div className="font-bold">{customers.length}</div></div>
                <div className="text-2xl font-bold text-primary">{customers.length}</div>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/50">
                <div><div className="text-xs text-muted-foreground">Active Leads</div><div className="font-bold">{leads.filter((l) => l.status !== 'lost' && l.status !== 'converted').length}</div></div>
                <div className="text-2xl font-bold text-green-600">{leads.filter((l) => l.status !== 'lost' && l.status !== 'converted').length}</div>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/50">
                <div><div className="text-xs text-muted-foreground">Pipeline Value</div><div className="font-bold">{formatCurrency(opps.reduce((s: number, o: any) => s + (o.value || 0), 0))}</div></div>
                <div className="text-2xl font-bold text-blue-600">{formatCurrency(opps.reduce((s: number, o: any) => s + (o.value || 0), 0))}</div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
