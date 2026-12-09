import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  FileBadge2,
  Fingerprint,
  History,
  QrCode,
  ScanLine,
  ShieldCheck,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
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

/** Static illustration of a verification result, used in the hero. */
function ResultPreview() {
  return (
    <div aria-hidden className="pointer-events-none absolute -top-24 -right-5 z-10 hidden w-64 rotate-2 rounded-xl border border-line bg-surface p-4 shadow-pop xl:block">
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 place-items-center rounded-lg bg-ok-soft text-ok">
          <CheckCircle2 className="size-4" />
        </span>
        <div>
          <p className="text-sm font-semibold text-ok">Valid certificate</p>
          <p className="text-[11px] text-ink-3">Signature verified · just now</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-[11px]">
        <div>
          <dt className="text-ink-3">Certificate</dt>
          <dd className="font-mono text-ink">MV-2026-000123</dd>
        </div>
        <div>
          <dt className="text-ink-3">Valid until</dt>
          <dd className="text-ink">14 Dec 2027</dd>
        </div>
      </dl>
    </div>
  );
}

export function HomePage() {
  return (
    <>
      <section className="relative isolate overflow-hidden border-b border-line">
        <div className="bg-grid absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_70%_60%_at_50%_0%,#000_40%,transparent_100%)]" />
        <div className="absolute top-[-12rem] left-1/2 -z-10 h-[28rem] w-[56rem] -translate-x-1/2 rounded-full bg-indigo-500/15 blur-3xl dark:bg-indigo-500/20" />

        <div className="mx-auto grid max-w-6xl gap-12 px-4 pt-16 pb-20 sm:px-8 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:pt-24 lg:pb-28">
          <div>
            <Link
              to="/verify"
              className="group mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 py-1 pr-3 pl-1 text-xs font-medium text-ink-2 shadow-card backdrop-blur transition-colors hover:border-line-strong"
            >
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-brand-ink">Live</span>
              Live QR verification for every certificate
              <ArrowRight className="size-3 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
            <h1 className="text-[40px] leading-[1.05] font-semibold tracking-[-0.035em] text-ink sm:text-6xl">
              Trust the scale.
              <br />
              <span className="bg-linear-to-r from-indigo-500 via-violet-500 to-indigo-400 bg-clip-text text-transparent">Check its certificate.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2">
              MetriVerify issues tamper-evident certificates for weighing and measuring instruments used in trade, and lets anyone
              check one in seconds.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/sign-up">
                  Register as a merchant <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link to="/sign-in">Sign in</Link>
              </Button>
            </div>
            <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-[13px] text-ink-3">
              {['Signed QR seals', 'Officer and approver kept separate', 'Full audit log'].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5 text-brand" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative xl:mt-16">
            <div className="rounded-2xl border border-line bg-surface/90 p-1.5 shadow-pop backdrop-blur">
              <div className="rounded-xl border border-line bg-surface p-6">
                <div className="mb-5 flex items-center gap-3">
                  <div className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
                    <QrCode className="size-5" />
                  </div>
                  <div>
                    <h2 className="font-semibold tracking-tight">Verify a certificate</h2>
                    <p className="text-[13px] text-ink-3">Scan the QR code, or enter both numbers below.</p>
                  </div>
                </div>
                <VerifyForm />
              </div>
            </div>
            <ResultPreview />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-[13px] font-medium text-brand">Why MetriVerify</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">Certificates you can check, not just file.</h2>
          <p className="mt-3 text-ink-2">
            Paper certificates are easy to copy and impossible to check at the counter. MetriVerify makes every certificate verifiable,
            from issue to expiry.
          </p>
        </div>
        <div className="mt-10 grid overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3 [&>*]:bg-surface gap-px">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title} className="p-6 transition-colors hover:bg-subtle/40">
              <div className="grid size-9 place-items-center rounded-lg border border-line bg-subtle text-ink-2">
                <Icon className="size-4" aria-hidden />
              </div>
              <h3 className="mt-4 text-[15px] font-semibold tracking-tight">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-3">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-line bg-surface/50">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-8">
          <p className="text-[13px] font-medium text-brand">The process</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight">How verification works</h2>
          <div className="relative mt-10">
          <div aria-hidden className="absolute top-5 right-[12%] left-[12%] hidden h-px bg-linear-to-r from-transparent via-line-strong to-transparent lg:block" />
          <ol className="relative grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {steps.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="relative">
                <div className="flex items-center gap-3 lg:flex-col lg:items-start">
                  <span className="relative grid size-10 place-items-center rounded-xl border border-line bg-surface text-brand shadow-card">
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="text-xs font-medium text-ink-3 lg:mt-3">Step {i + 1}</span>
                </div>
                <h3 className="mt-3 font-semibold tracking-tight">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-3">{text}</p>
              </li>
            ))}
          </ol>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-8">
        <div className="relative isolate overflow-hidden rounded-2xl border border-line bg-surface px-6 py-12 text-center shadow-card sm:px-12">
          <div className="absolute inset-x-0 -top-24 -z-10 mx-auto h-48 w-2/3 rounded-full bg-violet-500/15 blur-3xl" />
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Get your instruments certified</h2>
          <p className="mx-auto mt-3 max-w-lg text-ink-2">Register once, apply online and track every step, from inspection to a certificate your customers can check.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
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
