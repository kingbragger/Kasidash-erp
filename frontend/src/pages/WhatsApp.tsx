import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MessageCircle, Send, Users } from 'lucide-react';
import { formatDateTime } from '@/lib/utils';

export default function WhatsApp() {
  const [conversations, setConversations] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const { companyId } = useAuth();

  useEffect(() => {
    loadConversations();
  }, [companyId]);

  async function loadConversations() {
    try {
      const res = await fetch('/api/webhooks/whatsapp/conversations', {
        headers: { 'X-Company-Id': companyId || '' },
      });
      if (res.ok) setConversations((await res.json()).conversations || []);
    } catch (err) {
      console.error('WhatsApp load error:', err);
    } finally {
      setLoading(false);
    }
  }

  async function openConv(conv: any) {
    setSelected(conv);
    try {
      const res = await fetch(`/api/webhooks/whatsapp/conversations/${conv.id}/messages`, {
        headers: { 'X-Company-Id': companyId || '' },
      });
      if (res.ok) setMessages((await res.json()).messages || []);
    } catch (err) {
      console.error('Failed to load messages:', err);
    }
  }

  async function sendMessage() {
    const input = document.getElementById('wa-input') as HTMLInputElement | null;
    if (!input || !selected?.id) return;
    const text = input.value.trim();
    if (!text) return;
    try {
      await fetch('/api/webhooks/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Company-Id': companyId || '' },
        body: JSON.stringify({ to: selected.customer?.phone || '', type: 'text', content: text, conversationId: selected.id }),
      });
      input.value = '';
    } catch (err) {
      console.error('Send failed:', err);
    }
  }

  return (
    <div className="flex h-full flex-col gap-4 lg:flex-row">
      {/* Conversations list */}
      <div className="flex-1 min-w-[300px] border-r border-input flex flex-col">
        <Card className="flex-1 flex flex-col overflow-hidden">
          <CardHeader>
            <CardTitle className="text-sm">WhatsApp Inbox</CardTitle>
            <CardDescription className="text-xs">Shared company inbox</CardDescription>
          </CardHeader>
          <div className="flex-1 overflow-hidden flex flex-col">
            <Input placeholder="Search conversations..." className="w-full mb-2" />
            <div className="flex-1 overflow-y-auto">
              {loading ? (
                <div className="p-4 text-center text-muted-foreground">Loading conversations...</div>
              ) : conversations.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">No WhatsApp conversations yet.</div>
              ) : (
                <div className="divide-y divide-input">
                  {conversations.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => openConv(c)}
                      className={cn('w-full flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-accent', selected?.id === c.id ? 'bg-primary/10 border-l-2 border-primary' : '')}
                    >
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 shrink-0">
                        <Users className="h-5 w-5" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{c.customer?.company_name || c.customer?.first_name || 'Customer'}</div>
                        <div className="text-xs text-muted-foreground truncate">{c.lastMessagePreview || 'No messages yet'}</div>
                      </div>
                      <div className="text-xs text-muted-foreground">{formatDateTime(c.updated_at)}</div>
                      {c.unread_count > 0 && <span className="h-5 w-5 rounded-full bg-primary text-white text-[10px] flex items-center justify-center">{c.unread_count}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Conversation detail */}
      <div className="flex-1 min-w-[400px] flex flex-col border-l border-input">
        {!selected ? (
          <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
            <MessageCircle className="h-12 w-12 opacity-30 mb-2" />
            <p>Select a conversation to view messages</p>
          </div>
        ) : (
          <div className="flex flex-col h-full">
            <Card className="flex-1 flex flex-col overflow-hidden border-t-0 border-x-0 border-b-0">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
                    <Users className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{selected.customer?.company_name || selected.customer?.first_name || 'Customer'}</div>
                    <div className="text-xs text-muted-foreground">{selected.customer?.phone || ''}</div>
                  </div>
                  <span className="ml-auto text-xs font-medium text-green-600">Online</span>
                  <Badge variant="verified" className="h-6 w-6 min-w-[28px] justify-center ml-2"><span className="text-[10px]">✓</span></Badge>
                </div>
              </CardHeader>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 ? (
                  <div className="text-center text-muted-foreground">No messages yet.</div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={cn('flex gap-3', m.direction === 'outbound' ? 'flex-row-reverse' : 'flex-row')}>
                      <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold">
                        {m.direction === 'outbound' ? 'ME' : (m.customer?.first_name?.[0] || 'C')}
                      </div>
                      <div className={cn('max-w-[80%] p-3 rounded-2xl text-sm', m.direction === 'outbound' ? 'bg-primary text-primary-foreground rounded-tr-none' : 'bg-muted text-foreground rounded-tl-none')}>
                        <div className="font-medium text-[10px] mb-1 opacity-70">{m.direction === 'outbound' ? 'You' : m.customer?.first_name || 'Customer'}</div>
                        {m.type === 'text' ? m.content : `[${m.type}]`}
                        <div className="text-[10px] mt-1 text-opacity-60">{formatDateTime(m.sent_at)}</div>
                        <span className="text-[9px] text-opacity-50 ml-1">✓</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
            <div className="p-3 border-t border-input bg-background">
              <div className="flex items-center gap-2">
                <Input id="wa-input" placeholder="Type a message..." className="flex-1" />
                <Button onClick={sendMessage} size="sm"><Send className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function cn(...classes: any[]) {
  return classes.filter(Boolean).join(' ');
}
