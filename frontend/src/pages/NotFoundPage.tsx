import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/feedback';

export function NotFoundPage() {
  return (
    <div className="py-16">
      <EmptyState
        icon={Compass}
        title="Page not found"
        action={
          <Button asChild variant="secondary">
            <Link to="/">Go home</Link>
          </Button>
        }
      >
        The link may be mistyped, or the record may not be visible to your account.
      </EmptyState>
    </div>
  );
}
