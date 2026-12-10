import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Settings as SettingsIcon, ShieldCheck, Bell, Mail } from 'lucide-react';

export default function Settings() {
  const [mfa, setMfa] = useState(false);
  const [notifications, setNotifications] = useState(true);
  const [emailNotifs, setEmailNotifs] = useState(true);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">System Settings</h1>
          <p className="text-muted-foreground">Platform configuration and preferences</p>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" /> Security
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-medium">Multifactor Authentication</Label>
                <p className="text-xs text-muted-foreground">Require MFA for privileged accounts</p>
              </div>
              <Switch checked={mfa} onCheckedChange={setMfa} />
            </div>
            <div className="pt-2">
              <Button variant="outline" size="sm" className="w-full">Configure MFA</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bell className="h-5 w-5" /> Notifications
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-medium">Push Notifications</Label>
                <p className="text-xs text-muted-foreground">Real-time alerts in the ERP</p>
              </div>
              <Switch checked={notifications} onCheckedChange={setNotifications} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-medium">Email Notifications</Label>
                <p className="text-xs text-muted-foreground">Receive email digests</p>
              </div>
              <Switch checked={emailNotifs} onCheckedChange={setEmailNotifs} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5" /> Email Configuration
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Label className="text-sm font-medium">SMTP Host</Label>
            <Input placeholder="smtp.example.com" />
            <Label className="text-sm font-medium">From Address</Label>
            <Input placeholder="noreply@kasidash.co.za" />
            <Button variant="outline" size="sm" className="w-full">Test Connection</Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SettingsIcon className="h-5 w-5" /> Platform Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Platform Owner</span>
              <span className="font-medium">Henry Ndlovu — Founder, CEO &amp; CTO</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Owner Company</span>
              <span className="font-medium">KasiDash &amp; BuildForge (Pty) Ltd</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Verification</span>
              <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-full bg-blue-500 flex items-center justify-center text-[10px] text-white">✓</span> Officially Verified</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Version</span>
              <span className="font-medium">1.0.0</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
