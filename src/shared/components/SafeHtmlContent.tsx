import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';

interface SafeHtmlContentProps {
  html: string;
  className?: string;
  contentRef?: React.RefObject<HTMLDivElement | null>;
}

function toggleSpoiler(el: HTMLElement): void {
  const revealed = el.classList.toggle('is-revealed');
  el.setAttribute('aria-expanded', String(revealed));
  el.setAttribute(
    'aria-label',
    revealed ? 'Spoiler revealed, click to hide' : 'Hidden spoiler, click to reveal',
  );
}

/**
 * Renders sanitized AniList HTML and upgrades `.markdown_spoiler` spans into
 * accessible click-and-keyboard reveal controls so inline spoilers stay hidden until clicked.
 */
export function SafeHtmlContent({
  html,
  className = '',
  contentRef,
}: SafeHtmlContentProps) {
  const localRef = useRef<HTMLDivElement | null>(null);
  const resolvedRef = contentRef ?? localRef;

  useEffect(() => {
    const container = resolvedRef.current;
    if (!container) {
      return;
    }

    const spoilers = container.querySelectorAll<HTMLElement>('.markdown_spoiler');
    spoilers.forEach((spoiler) => {
      spoiler.setAttribute('role', 'button');
      spoiler.setAttribute('tabindex', '0');
      spoiler.setAttribute('aria-expanded', String(spoiler.classList.contains('is-revealed')));
      if (!spoiler.getAttribute('aria-label')) {
        spoiler.setAttribute('aria-label', 'Hidden spoiler, click to reveal');
      }
    });
  }, [html, resolvedRef]);

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const spoiler = (event.target as HTMLElement | null)?.closest<HTMLElement>('.markdown_spoiler');
    if (spoiler) {
      event.stopPropagation();
      toggleSpoiler(spoiler);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    const spoiler = (event.target as HTMLElement | null)?.closest<HTMLElement>('.markdown_spoiler');
    if (spoiler) {
      event.preventDefault();
      event.stopPropagation();
      toggleSpoiler(spoiler);
    }
  };

  return (
    <div
      ref={resolvedRef}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
