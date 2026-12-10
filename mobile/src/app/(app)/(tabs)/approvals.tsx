import { Button, Card, Input, Label, Spinner, Text, TextField } from 'heroui-native';
import { useCallback, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, RefreshControl, View } from 'react-native';
import { Screen } from '@/components/screen';
import { messages, problemMessage } from '@/i18n';
import { api, readApi, type ApiResult } from '@/lib/api';
import { blankApprovalTotal, decisionRequest, type Decision } from '@/lib/approval';
import { shiftDay } from '@/lib/booking-form';
import { todayInIstanbul } from '@/lib/config';
import { useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';

const t = messages.approvals;

async function loadQueue(signal: AbortSignal): Promise<ApiResult<Booking[]>> {
  const from = todayInIstanbul();
  const query = new URLSearchParams({ from, to: shiftDay(from, 90), needsDecision: 'true', limit: '100' });
  const rows = new Map<string, Booking>();
  do {
    const page = await readApi('/bookings', query, signal);
    if (!page.ok) return page;
    for (const booking of page.data.data)
      if (
        booking.agencyId &&
        (booking.status === 'PENDING' || (booking.status === 'CONFIRMED' && booking.pendingChange))
      )
        rows.set(booking.id, booking);
    if (!page.data.nextCursor) break;
    query.set('cursor', page.data.nextCursor);
  } while (!signal.aborted);
  return { ok: true, data: [...rows.values()] };
}

function interval(slot: Pick<Booking, 'start' | 'end' | 'units' | 'participants'>) {
  return [
    messages.detail.when(slot.start, slot.end),
    slot.units > 0 && messages.bookings.vehicles(slot.units),
    messages.bookings.people(slot.participants),
  ]
    .filter(Boolean)
    .join(' · ');
}

type Editor = { id: string; version: number; decision: Decision; value: string };

export default function Approvals() {
  const { me } = useSession();
  const { data, error, refreshing, refresh, refreshIfFocused, acceptWrite } = useBookingRead(loadQueue);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [validation, setValidation] = useState<string | null>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const open = (b: Booking, decision: Decision) => {
    setNotice(null);
    setValidation(null);
    setEditor({ id: b.id, version: b.version, decision, value: '' });
  };
  const startRefresh = useCallback(() => {
    setEditor(null);
    setValidation(null);
    void refresh();
  }, [refresh]);
  const submit = async (b: Booking) => {
    if (!editor || editor.id !== b.id || editor.version !== b.version || sending.current || error || refreshing) return;
    const request = decisionRequest(b, editor.decision, editor.value);
    if (!request.action) {
      setValidation(
        request.error === 'price'
          ? messages.form.amount
          : request.error === 'reason'
            ? t.reasonError
            : messages.errors.NOT_PENDING!,
      );
      return;
    }
    sending.current = true;
    setBusy(true);
    setValidation(null);
    try {
      const result = await api<Booking>('/bookings/' + encodeURIComponent(b.id) + '/' + request.action, {
        method: 'POST',
        body: request.body,
      });
      setEditor(null);
      if (result.ok) {
        acceptWrite((data ?? []).filter((row) => row.id !== b.id));
        setNotice(editor.decision === 'approve' ? t.approved : t.rejected);
      } else {
        setNotice(
          result.problem.status === 0 || result.problem.status >= 500 ? t.unknown : problemMessage(result.problem),
        );
      }
      await refreshIfFocused();
    } catch {
      setEditor(null);
      setNotice(t.unknown);
      await refreshIfFocused();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <Screen>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="flex-row items-center justify-between py-3">
          <Text type="h3" testID="approvals-title">
            {messages.tabs.approvals}
          </Text>
          <Button size="sm" variant="ghost" isDisabled={busy || refreshing} onPress={startRefresh}>
            {t.refresh}
          </Button>
        </View>
        {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
        {error && <Text className="text-danger">{error}</Text>}
        <FlatList
          data={data ?? []}
          keyExtractor={(b) => b.id}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-3 pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} enabled={!busy} onRefresh={startRefresh} />}
          ListEmptyComponent={refreshing && !data ? <Spinner /> : error ? undefined : <Text>{t.empty}</Text>}
          renderItem={({ item: b }) => {
            const change = b.pendingChange;
            const active = editor?.id === b.id && editor.version === b.version ? editor : null;
            const expiry = change?.holdExpiresAt ?? b.holdExpiresAt;
            const disabled = busy || refreshing || !!error;
            // What a blank amount approves, computed like the server (shown before saving).
            const blankTotal = change ? blankApprovalTotal(b) : null;
            return (
              <Card testID={'approval-' + b.number}>
                <Card.Header>
                  <Card.Title>
                    #{b.number} · {change ? t.changeRequest : t.newRequest}
                  </Card.Title>
                  <Card.Description>
                    {b.agencyName} · {b.activityName}
                  </Card.Description>
                </Card.Header>
                <Card.Body className="gap-2">
                  <Text>{b.leadGuestName}</Text>
                  <Text>{change ? t.current : t.requested}</Text>
                  <Text>{interval(b)}</Text>
                  {b.totalMinor !== null && (
                    <Text>
                      {messages.detail.total} · {messages.detail.price(b.totalMinor, b.currency)}
                    </Text>
                  )}
                  {change && (
                    <>
                      <Text>{t.requested}</Text>
                      <Text>{interval(change)}</Text>
                    </>
                  )}
                  {expiry && (
                    <Text className="text-muted">
                      {t.holdUntil} · {messages.approvals.deadline(expiry)}
                    </Text>
                  )}
                  {active ? (
                    <>
                      <TextField isDisabled={busy}>
                        <Label>{active.decision === 'approve' ? messages.form.total : t.reason}</Label>
                        <Input
                          testID="approval-input"
                          editable={!busy}
                          value={active.value}
                          maxLength={active.decision === 'approve' ? 18 : 500}
                          keyboardType={active.decision === 'approve' ? 'decimal-pad' : 'default'}
                          onChangeText={(value) => {
                            setEditor({ ...active, value });
                            setValidation(null);
                          }}
                        />
                      </TextField>
                      {active.decision === 'approve' && blankTotal !== null && (
                        <Text testID="approval-blank-total">
                          {t.preserveRate(messages.detail.price(blankTotal, b.currency))}
                        </Text>
                      )}
                      {validation && <Text className="text-danger">{validation}</Text>}
                      <Button testID="approval-save" isDisabled={disabled} onPress={() => void submit(b)}>
                        {t.save}
                      </Button>
                      <Button variant="ghost" isDisabled={busy} onPress={() => setEditor(null)}>
                        {messages.detail.cancel}
                      </Button>
                    </>
                  ) : (
                    <View className="flex-row gap-2">
                      {me?.permissions.includes('booking:update') && (
                        <Button
                          testID={'approve-' + b.number}
                          isDisabled={disabled}
                          size="sm"
                          onPress={() => open(b, 'approve')}
                        >
                          {t.approve}
                        </Button>
                      )}
                      {me?.permissions.includes('booking:cancel') && (
                        <Button
                          testID={'reject-' + b.number}
                          isDisabled={disabled}
                          size="sm"
                          variant="outline"
                          onPress={() => open(b, 'reject')}
                        >
                          {t.reject}
                        </Button>
                      )}
                    </View>
                  )}
                </Card.Body>
              </Card>
            );
          }}
        />
      </KeyboardAvoidingView>
    </Screen>
  );
}
