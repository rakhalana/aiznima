import { Link } from 'react-router-dom';
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page Not Found');

  return (
    <section className="mx-auto max-w-md py-16 text-center">
      <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
        404
      </p>
      <h1 className="mt-2 text-xl font-bold text-[var(--text-primary)]">Page not found</h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        The page you requested does not exist or may have moved.
      </p>
      <Link
        to="/"
        className="mt-5 inline-flex min-h-9 items-center justify-center rounded-lg border border-transparent bg-[var(--accent-solid)] px-3 text-xs font-semibold text-white shadow-token-xs transition-crisp hover:bg-[var(--accent-solid-hover)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2"
      >
        Back to Discover
      </Link>
    </section>
  );
}
