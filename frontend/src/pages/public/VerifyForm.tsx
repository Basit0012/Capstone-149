import { zodResolver } from '@hookform/resolvers/zod';
import { Search } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';

export const verifySchema = z.object({
  certificateNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^MV-\d{4}-\d{6,}$/, 'Use the format MV-2026-000123'),
  serial: z.string().trim().min(1, 'Enter the serial number shown on the instrument').max(80),
});
export type VerifyInput = z.infer<typeof verifySchema>;

/** Manual check: certificate number plus the instrument's serial number. */
export function VerifyForm({ defaults, compact }: { defaults?: Partial<VerifyInput>; compact?: boolean }) {
  const navigate = useNavigate();
  const { register, handleSubmit, formState } = useForm<z.input<typeof verifySchema>, unknown, VerifyInput>({
    resolver: zodResolver(verifySchema),
    defaultValues: { certificateNumber: defaults?.certificateNumber ?? '', serial: defaults?.serial ?? '' },
  });
  const onSubmit = (v: VerifyInput) =>
    navigate(`/verify/${encodeURIComponent(v.certificateNumber)}?serial=${encodeURIComponent(v.serial)}`);

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className={compact ? 'grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start' : 'space-y-4'}>
      <Field label="Certificate number" error={formState.errors.certificateNumber?.message}>
        {(ids) => <Input {...ids} {...register('certificateNumber')} placeholder="MV-2026-000123" autoCapitalize="characters" spellCheck={false} />}
      </Field>
      <Field label="Instrument serial number" error={formState.errors.serial?.message}>
        {(ids) => <Input {...ids} {...register('serial')} placeholder="As printed on the data plate" spellCheck={false} />}
      </Field>
      <Button type="submit" size={compact ? 'md' : 'lg'} className={compact ? 'sm:mt-[26px]' : 'w-full'}>
        <Search /> Verify
      </Button>
    </form>
  );
}
