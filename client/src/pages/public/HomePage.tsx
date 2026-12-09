import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  FileBadge2,
  Fingerprint,
  History,
  ScanLine,
  ShieldCheck,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { QrCode } from '@/components/QrCode';
import { Button } from '@/components/ui/button';
import { VerifyForm } from './VerifyForm';

const steps: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: Store, title: 'Merchant applies', text: 'Register the instrument and apply for verification online.' },
  { icon: ClipboardCheck, title: 'Officer inspects', text: 'A Legal Metrology Officer records the inspection with photographs.' },
  { icon: FileBadge2, title: 'Approver certifies', text: 'A separate approver reviews the evidence and issues a signed certificate.' },
  { icon: ScanLine, title: 'Anyone verifies', text: 'Customers scan the QR code to see the live status of the certificate.' },
];

const features: Array<{ icon: LucideIcon; title: string; text: string }> = [
  { icon: Fingerprint, title: 'Tamper-evident seals', text: 'Every certificate carries a signed seal. Edited or forged QR codes are rejected on scan.' },
  { icon: ScanLine, title: 'Live status on every scan', text: 'Revoked or expired certificates show as such the moment they change. No stale paper.' },
  { icon: Users, title: 'Separation of duties', text: 'The officer who inspects can never approve their own case. Roles are enforced on the server.' },
  { icon: History, title: 'Complete audit trail', text: 'Every status change, decision and admin action is recorded with who did it and when.' },
  { icon: BellRing, title: 'Expiry reminders', text: 'Merchants are reminded before certificates lapse, so instruments stay in force.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Public checks need both numbers, so nobody can browse the register by certificate number.' },
];

const SAMPLE = {
  number: 'MV-2026-000123',
  serial: 'PS300-48217',
  instrument: 'Platform scale, 300 kg × 50 g',
  holder: 'Sharma Provision Store, Jaipur',
  issued: '14 Dec 2026',
  validUntil: '14 Dec 2027',
};

/** Embossed brass seal, drawn as one flat ink. */
function BrassSeal() {
  const ring = 'VERIFIED · LEGAL METROLOGY · VERIFIED · LEGAL METROLOGY · ';
  return (
    <svg viewBox="0 0 120 120" className="size-24 -rotate-12 text-[#8a5a12]" aria-hidden>
      <defs>
        <path id="mv-seal-ring" d="M60,60 m-43,0 a43,43 0 1,1 86,0 a43,43 0 1,1 -86,0" />
      </defs>
      <circle cx="60" cy="60" r="56" fill="#f3e6cb" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="51" fill="none" stroke="currentColor" strokeWidth="0.75" strokeDasharray="2 2.4" />
      <text fill="currentColor" fontSize="7.4" letterSpacing="1.2" fontFamily="'IBM Plex Mono', monospace" fontWeight={500}>
        <textPath href="#mv-seal-ring">{ring}</textPath>
      </text>
      <circle cx="60" cy="60" r="34" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <path d="M46 61l9 9 19-20" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The hero moment: a certificate of verification as the customer would scan it. */
function CertificateSheet() {
  const rows: Array<[string, string, boolean?]> = [
    ['Instrument', SAMPLE.instrument],
    ['Serial number', SAMPLE.serial, true],
    ['Certificate holder', SAMPLE.holder],
    ['Issued', SAMPLE.issued],
    ['Valid until', SAMPLE.validUntil],
  ];
  return (
    <figure aria-label="Example certificate of verification" className="relative mx-auto w-full max-w-[460px]">
      <div className="relative rounded-xl border border-[#e2d9c6] bg-[#fcfaf5] p-6 text-[#1c1a17] shadow-[0_24px_48px_-24px_rgb(28_26_23/0.35),0_2px_4px_rgb(28_26_23/0.06)] sm:p-8">
        <div className="flex items-start justify-between gap-4 border-b border-[#e7dfcf] pb-4">
          <div>
            <p className="text-xs text-[#6d665c]">Legal Metrology Directorate</p>
            <p className="mt-1 text-lg font-medium">Certificate of verification</p>
          </div>
          <p className="font-mono text-xs text-[#6d665c]">Example</p>
        </div>

        <p className="mt-5 text-xs text-[#6d665c]">Certificate number</p>
        <p className="mt-1 font-mono text-2xl font-medium tracking-[0.02em] tabular-nums">{SAMPLE.number}</p>

        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
          {rows.map(([k, v, mono]) => (
            <div key={k} className="contents">
              <dt className="text-[#6d665c]">{k}</dt>
              <dd className={mono ? 'font-mono tabular-nums' : ''}>{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 flex items-end justify-between gap-4 border-t border-[#e7dfcf] pt-5">
          <div className="flex items-center gap-3">
            <div className="rounded-md border border-[#e7dfcf] bg-white p-1">
              <QrCode value={`https://metriverify-fawn.vercel.app/verify/${SAMPLE.number}?serial=${SAMPLE.serial}`} size={72} label="QR code on the example certificate" />
            </div>
            <p className="max-w-[9rem] text-xs leading-4 text-[#6d665c]">Scan to check the live status</p>
          </div>
          <div className="-mr-2 -mb-2 shrink-0 sm:-mr-4 sm:-mb-4">
            <BrassSeal />
          </div>
        </div>
      </div>

      <figcaption className="mt-4 flex items-center gap-2 text-sm text-ink-2">
        <CheckCircle2 className="size-4 text-ok" aria-hidden />
        <span>
          <span className="font-medium text-ok">Valid</span> · signature verified · in force until {SAMPLE.validUntil}
        </span>
      </figcaption>
    </figure>
  );
}

export function HomePage() {
  return (
    <>
      <section className="border-b border-line">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-8 lg:min-h-[calc(100dvh-57px)] lg:grid-cols-[1fr_minmax(0,460px)] lg:gap-16 lg:py-20">
          <div>
            <h1 className="max-w-xl text-4xl leading-[1.08] font-medium tracking-[-0.02em] text-ink sm:text-[56px] sm:tracking-[-0.03em]">
              Check the certificate behind every trade scale
            </h1>
            <p className="mt-6 max-w-[36rem] text-lg leading-7 text-ink-2">
              MetriVerify issues tamper-evident certificates for weighing and measuring instruments used in trade. Anyone can check
              one in seconds, by scanning its QR code or entering two numbers.
            </p>

            <div className="mt-8 max-w-xl rounded-card border border-line bg-surface p-5 shadow-card">
              <VerifyForm compact />
            </div>

            <Link
              to="/sign-up"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-brand-hover"
            >
              Merchant? Register your instruments <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>

          <CertificateSheet />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
        <div className="max-w-2xl">
          <h2 className="text-3xl leading-tight font-medium tracking-[-0.01em]">Certificates you can check, not just file</h2>
          <p className="mt-4 text-ink-2">
            Paper certificates are easy to copy and impossible to check at the counter. MetriVerify makes every certificate verifiable,
            from issue to expiry.
          </p>
        </div>
        <ul className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="border-t border-line pt-5">
              <div className="flex items-center gap-2.5">
                <Icon className="size-[18px] text-ink-3" strokeWidth={1.5} aria-hidden />
                <h3 className="font-medium">{title}</h3>
              </div>
              <p className="mt-2 text-sm leading-6 text-ink-2">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
          <h2 className="text-3xl leading-tight font-medium tracking-[-0.01em]">How verification works</h2>
          <ol className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            {steps.map(({ icon: Icon, title, text }, i) => (
              <li key={title}>
                <div className="flex items-center justify-between border-b border-line pb-3">
                  <span className="font-mono text-sm text-ink-3 tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                  <Icon className="size-[18px] text-ink-3" strokeWidth={1.5} aria-hidden />
                </div>
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-24 sm:px-8">
        <div className="flex flex-col gap-8 rounded-card border border-line bg-surface p-8 shadow-card sm:p-12 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h2 className="text-2xl leading-tight font-medium sm:text-3xl">Get your instruments certified</h2>
            <p className="mt-3 text-ink-2">Register once, apply online and track every step, from inspection to a certificate your customers can check.</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/sign-up">
                Create a merchant account <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link to="/verify">Verify a certificate</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
