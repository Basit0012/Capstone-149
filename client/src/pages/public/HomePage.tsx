import { ClipboardCheck, FileBadge2, QrCode, ScanLine, ShieldCheck, Store } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { VerifyForm } from './VerifyForm';

const steps = [
  { icon: Store, title: 'Merchant applies', text: 'Register the instrument and apply for verification online.' },
  { icon: ClipboardCheck, title: 'Officer inspects', text: 'A Legal Metrology Officer from your district records the inspection with photographs.' },
  { icon: FileBadge2, title: 'Approver certifies', text: 'A separate approver reviews the evidence and issues a signed certificate.' },
  { icon: ScanLine, title: 'Anyone verifies', text: 'Customers scan the QR code to see the live status of the certificate.' },
];

export function HomePage() {
  return (
    <>
      <section className="border-b border-line bg-surface">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:py-20">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-brand-ink">
              <ShieldCheck className="size-3.5" /> Legal metrology verification
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">
              Trust the scale.
              <br />
              Check its certificate.
            </h1>
            <p className="mt-4 max-w-xl text-lg text-ink-2">
              MetriVerify issues tamper-evident certificates for weighing and measuring instruments used in trade, and lets anyone
              check one in seconds.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/sign-up">Register as a merchant</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link to="/sign-in">Sign in</Link>
              </Button>
            </div>
          </div>
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-lg bg-brand-soft text-brand">
                <QrCode className="size-5" />
              </div>
              <div>
                <h2 className="font-semibold">Verify a certificate</h2>
                <p className="text-sm text-ink-3">Scan the QR code, or enter both numbers below.</p>
              </div>
            </div>
            <VerifyForm />
          </Card>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-8">
        <h2 className="text-xl font-semibold tracking-tight">How verification works</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="rounded-card border border-line bg-surface p-5">
              <div className="mb-3 flex items-center justify-between">
                <Icon className="size-5 text-brand" aria-hidden />
                <span className="text-xs font-medium text-ink-3">Step {i + 1}</span>
              </div>
              <h3 className="font-medium">{title}</h3>
              <p className="mt-1 text-sm text-ink-3">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
