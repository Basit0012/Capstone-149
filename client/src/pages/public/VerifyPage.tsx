import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, CheckCircle2, Clock, HelpCircle, ShieldX, type LucideIcon } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, DetailList } from '@/components/ui/card';
import { ErrorAlert, Spinner } from '@/components/ui/feedback';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, instrumentTypeLabel, VERIFY_RESULT_LABEL } from '@/lib/format';
import type { PublicVerification, VerifyResult } from '@/lib/types';
import { VerifyForm } from './VerifyForm';

const look: Record<VerifyResult, { icon: LucideIcon; box: string; text: string }> = {
  VALID: { icon: CheckCircle2, box: 'bg-ok-soft border-ok/25', text: 'text-ok' },
  EXPIRING_SOON: { icon: Clock, box: 'bg-warn-soft border-warn/25', text: 'text-warn' },
  EXPIRED: { icon: AlertOctagon, box: 'bg-bad-soft border-bad/25', text: 'text-bad' },
  REVOKED: { icon: ShieldX, box: 'bg-bad-soft border-bad/25', text: 'text-bad' },
  SUPERSEDED: { icon: HelpCircle, box: 'bg-subtle border-line-strong', text: 'text-ink-2' },
  NOT_FOUND: { icon: HelpCircle, box: 'bg-subtle border-line-strong', text: 'text-ink-2' },
  INVALID: { icon: ShieldX, box: 'bg-bad-soft border-bad/25', text: 'text-bad' },
};

export function VerifyPage() {
  const { certificateNumber } = useParams();
  const [params] = useSearchParams();
  const seal = params.get('s');
  const serial = params.get('serial');
  const ready = !!certificateNumber && (!!seal || !!serial);

  const check = useQuery({
    queryKey: ['public-verify', certificateNumber, seal, serial],
    queryFn: () =>
      api.publicGet<PublicVerification>(`/public/verify/${encodeURIComponent(certificateNumber!)}`, seal ? { s: seal } : { serial }),
    enabled: ready,
    retry: false,
    staleTime: 0,
  });

  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">Verify a certificate</h1>
      <p className="mt-2 text-ink-2">
        The result is checked live against the MetriVerify register and the certificate’s digital signature.
      </p>

      <div className="mt-8 space-y-6">
        {ready && check.isPending && <Spinner label="Checking the certificate" />}
        {check.error && <ErrorAlert error={check.error} />}
        {check.data && <Result data={check.data} />}

        <Card className="p-6">
          <h2 className="mb-1 font-semibold">{ready ? 'Check another certificate' : 'Enter the certificate details'}</h2>
          <p className="mb-4 text-sm text-ink-3">
            Both numbers are needed, so certificates cannot be looked up by number alone. Scanning the QR code fills them in for you.
          </p>
          <VerifyForm compact defaults={{ certificateNumber: certificateNumber ?? '' }} />
        </Card>
      </div>
    </div>
  );
}

function Result({ data }: { data: PublicVerification }) {
  const l = look[data.result];
  const Icon = l.icon;
  const c = data.certificate;
  return (
    <section aria-live="polite" aria-label="Verification result" className={cn('overflow-hidden rounded-card border', l.box)}>
      <div className="flex items-start gap-4 px-6 py-5">
        <Icon className={cn('mt-0.5 size-8 shrink-0', l.text)} aria-hidden />
        <div>
          <p className={cn('text-xl font-semibold', l.text)} data-testid="verify-result">
            {VERIFY_RESULT_LABEL[data.result]}
          </p>
          <p className="mt-1 text-sm text-ink-2">{data.message}</p>
          <p className="mt-2 text-xs text-ink-3">Checked {formatDateTime(data.checkedAt)}</p>
        </div>
      </div>
      {c && (
        <div className="border-t border-black/5 bg-surface px-6 py-5">
          <DetailList
            items={[
              ['Certificate number', <span className="font-mono">{c.certificateNumber}</span>],
              ['Valid', `${formatDate(c.issueDate)} – ${formatDate(c.expiryDate)}`],
              ['Instrument', `${instrumentTypeLabel(c.instrumentType)} · ${c.manufacturer} ${c.model}`],
              ['Serial number', <span className="font-mono">{c.serialNumber}</span>],
              ['Capacity / class', `${c.capacity} · ${c.accuracyClass}`],
              ['Location', c.location],
              ['Business', c.businessName ?? '—'],
              ['Issued in', c.jurisdiction],
              ...(c.revokedOn ? ([['Revoked on', formatDate(c.revokedOn)]] as Array<[string, string]>) : []),
              ...(c.supersededBy
                ? ([['Replaced by', <Link className="font-mono text-brand hover:underline" to={`/verify/${c.supersededBy}`}>{c.supersededBy}</Link>]] as Array<[string, ReactNode]>)
                : []),
            ]}
          />
          {data.result !== 'VALID' && data.result !== 'EXPIRING_SOON' && (
            <p className="mt-4 text-sm text-ink-2">
              This certificate is not in force. If the instrument is in use for trade, you can report it to the local Legal Metrology
              office.
            </p>
          )}
        </div>
      )}
      {!c && (
        <div className="border-t border-black/5 bg-surface px-6 py-4 text-sm text-ink-2">
          Do not rely on this certificate. Check the numbers for typing mistakes, or scan the QR code on the original.
          <div className="mt-3">
            <Button asChild variant="secondary" size="sm">
              <Link to="/verify">Start again</Link>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
