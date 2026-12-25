import { pageFrame } from "@/components/control-plane/page";
import { SettingsNav } from "./settings-nav";

export function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={pageFrame}>
      <div className="grid gap-5 @3xl:grid-cols-[180px_minmax(0,1fr)] @3xl:items-start @3xl:gap-8">
        <div className="@3xl:sticky @3xl:top-8">
          <SettingsNav />
        </div>
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </div>
  );
}
