import { CirclePlay } from 'lucide-react';

/**
 * The training-videos page. It is part of the static site (site/guides), not of
 * the console, so it is a plain anchor opening a new tab: a router Link would
 * look for it under /console, and leaving the tab would drop unsaved edits.
 */
export default function GuidesLink({ className, size = 17 }: { className: string; size?: number }) {
  return (
    <a href="/guides/" target="_blank" rel="noopener" className={className}>
      <CirclePlay size={size} />
      מרכז ההדרכות
    </a>
  );
}
