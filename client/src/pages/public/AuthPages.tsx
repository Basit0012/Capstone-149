import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Alert, ErrorAlert } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { supabase } from '@/lib/supabase';

function AuthCard({ title, description, children, footer }: { title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-[calc(100dvh-8rem)] items-center justify-center overflow-hidden px-4 py-14">
      <div className="bg-grid absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_50%_50%_at_50%_40%,#000_30%,transparent_100%)]" />
      <div className="absolute top-1/4 left-1/2 -z-10 h-72 w-[32rem] -translate-x-1/2 rounded-full bg-indigo-500/10 blur-3xl" />
      <div className="w-full max-w-[400px]">
        <Card className="p-7 shadow-pop sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1.5 text-[13px] text-ink-3">{description}</p>}
          <div className="mt-6">{children}</div>
        </Card>
        {footer && <p className="mt-5 text-center text-[13px] text-ink-3">{footer}</p>}
      </div>
    </div>
  );
}

/** Only allow in-app redirects after sign-in (no open redirects). */
export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

const email = z.string().trim().toLowerCase().email('Enter a valid email address');
const password = z.string().min(10, 'Use at least 10 characters').max(72, 'Use at most 72 characters');

const signInSchema = z.object({ email, password: z.string().min(1, 'Enter your password') });

export function SignInPage() {
  const { session } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const form = useForm({ resolver: zodResolver(signInSchema), defaultValues: { email: '', password: '' } });
  const next = safeNext(params.get('next'));

  if (session) return <Navigate to={next} replace />;

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword(v);
    if (err) {
      setError(new Error(err.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : err.message));
      return;
    }
    navigate(next, { replace: true });
  });

  return (
    <AuthCard
      title="Sign in"
      description="Merchants, officers, laboratories and directorate staff."
      footer={
        <>
          New merchant?{' '}
          <Link to="/sign-up" className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <ErrorAlert error={error} />
        <Field label="Email" error={form.formState.errors.email?.message}>
          {(ids) => <Input {...ids} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Field label="Password" error={form.formState.errors.password?.message}>
          {(ids) => <Input {...ids} type="password" autoComplete="current-password" {...form.register('password')} />}
        </Field>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Sign in
        </Button>
        <Link to="/forgot-password" className="block text-center text-sm text-ink-3 hover:text-ink">
          Forgot password?
        </Link>
      </form>
    </AuthCard>
  );
}

const signUpSchema = z
  .object({ fullName: z.string().trim().min(2, 'Enter your full name').max(120), email, password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function SignUpPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm({ resolver: zodResolver(signUpSchema), defaultValues: { fullName: '', email: '', password: '', confirm: '' } });

  if (session) return <Navigate to="/dashboard" replace />;

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    // Role is NOT sent: the database makes every self-registered account a merchant.
    const { data, error: err } = await supabase.auth.signUp({
      email: v.email,
      password: v.password,
      options: { data: { full_name: v.fullName }, emailRedirectTo: `${window.location.origin}/dashboard` },
    });
    if (err) return setError(new Error(err.message));
    if (data.session) navigate('/dashboard', { replace: true });
    else setSentTo(v.email);
  });

  if (sentTo) {
    return (
      <AuthCard title="Check your email">
        <Alert tone="success" title="Confirm your address">
          We sent a confirmation link to {sentTo}. Open it to finish creating your account.
        </Alert>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create a merchant account"
      description="Register your instruments and apply for verification online. Staff accounts are created by the directorate."
      footer={
        <>
          Already registered?{' '}
          <Link to="/sign-in" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <ErrorAlert error={error} />
        <Field label="Full name" error={form.formState.errors.fullName?.message}>
          {(ids) => <Input {...ids} autoComplete="name" {...form.register('fullName')} />}
        </Field>
        <Field label="Email" error={form.formState.errors.email?.message}>
          {(ids) => <Input {...ids} type="email" autoComplete="email" {...form.register('email')} />}
        </Field>
        <Field label="Password" hint="At least 10 characters." error={form.formState.errors.password?.message}>
          {(ids) => <Input {...ids} type="password" autoComplete="new-password" {...form.register('password')} />}
        </Field>
        <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
          {(ids) => <Input {...ids} type="password" autoComplete="new-password" {...form.register('confirm')} />}
        </Field>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const form = useForm({ resolver: zodResolver(z.object({ email })), defaultValues: { email: '' } });
  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(v.email, {
      redirectTo: `${window.location.origin}/auth/set-password`,
    });
    if (err) return setError(new Error(err.message));
    setSent(true);
  });
  return (
    <AuthCard title="Reset your password" footer={<Link to="/sign-in" className="text-brand hover:underline">Back to sign in</Link>}>
      {sent ? (
        <Alert tone="success" title="Check your email">
          If an account exists for that address, we have sent a link to set a new password.
        </Alert>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <ErrorAlert error={error} />
          <Field label="Email" error={form.formState.errors.email?.message}>
            {(ids) => <Input {...ids} type="email" autoComplete="email" {...form.register('email')} />}
          </Field>
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

const setPasswordSchema = z
  .object({ password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

/** Landing page for password-reset and staff-invite links. */
export function SetPasswordPage() {
  const { session, initialising } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const form = useForm({ resolver: zodResolver(setPasswordSchema), defaultValues: { password: '', confirm: '' } });

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password: v.password });
    if (err) return setError(new Error(err.message));
    navigate('/dashboard', { replace: true });
  });

  if (!initialising && !session) {
    return (
      <AuthCard title="Link expired">
        <Alert tone="warning" title="This link is no longer valid">
          Password links work once and expire. <Link to="/forgot-password" className="font-medium underline">Request a new one</Link>.
        </Alert>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a password" description="You will use this with your email address to sign in.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <ErrorAlert error={error} />
        <Field label="New password" hint="At least 10 characters." error={form.formState.errors.password?.message}>
          {(ids) => <Input {...ids} type="password" autoComplete="new-password" {...form.register('password')} />}
        </Field>
        <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
          {(ids) => <Input {...ids} type="password" autoComplete="new-password" {...form.register('confirm')} />}
        </Field>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
          Save password
        </Button>
      </form>
    </AuthCard>
  );
}
