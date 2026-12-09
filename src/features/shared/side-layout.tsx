import type { ReactNode } from 'react';

/**
 * Two-column page body for forms (owner request 2026-12-09): the form keeps a readable width on the left, a help or
 * summary panel fills the rest on wide screens; on phones and tablets the panel follows the form.
 */
export function SideLayout({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,48rem)_minmax(320px,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
      <aside className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-24">{aside}</aside>
    </div>
  );
}

/** A quiet panel of short explanations: term → description. */
export function InfoPanel({ title, items }: { title: string; items: { term: string; description: ReactNode }[] }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-secondary bg-secondary_subtle p-5 md:p-6">
      <h2 className="text-md font-semibold text-primary">{title}</h2>
      <dl className="flex flex-col gap-4 text-sm">
        {items.map((item) => (
          <div key={item.term} className="flex flex-col gap-1">
            <dt className="font-semibold text-secondary">{item.term}</dt>
            <dd className="text-tertiary">{item.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
