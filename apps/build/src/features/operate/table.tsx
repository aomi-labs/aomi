// The Operate tables use the shared table recipe (`dataTable` from the
// widget): a card frame, the plain grey header, hairline rows and the shared
// row padding. `Card` adds the section heading above the frame.
import { dataTable, SectionHeader } from "@aomi-labs/widget/host-composition";

export const TH = dataTable.th;
export const TD = dataTable.td;

export function Card({
  title,
  right,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <SectionHeader as="h2" size="page" title={title} action={right} />
      <div className={dataTable.frame}>{children}</div>
    </section>
  );
}
