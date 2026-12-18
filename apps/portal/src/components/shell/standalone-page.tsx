import { useEffect, useEffectEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AomiButton,
  AomiLogo,
  AomiSheet,
  LoadingPane,
  SheetFootnote,
  SheetHeader,
  useAomiWalletKit,
  useWalletPicker,
  WalletPicker,
  WalletPickerProvider,
  WidgetScope,
  type SheetPurpose,
} from "@aomi-labs/widget/host-composition";

/**
 * A connect or sign page: the page background, a small Aomi wordmark and one
 * sheet. Signed out (or a guest, unless `guest` allows it), the page opens
 * the real wallet picker with `purpose`; once the session lands the picker
 * closes and `children` (the page's own sheet) takes its place.
 */
export function StandalonePage(props: {
  purpose: SheetPurpose;
  /** A guest session is enough for this page. */
  guest?: boolean;
  /** Under "Sign in" when the picker was closed signed out. */
  footnote?: ReactNode;
  children: ReactNode;
}) {
  return (
    <WidgetScope>
      <WalletPickerProvider>
        <main className="bg-aomi-bg text-aomi-fg relative h-full w-full">
          {/* Brand mark: the logo scales with its font size (allowed literal). */}
          <Link
            to="/"
            aria-label="Aomi"
            className="absolute left-5 top-4 text-[17px]"
          >
            <AomiLogo />
          </Link>
          <Gate {...props} />
        </main>
      </WalletPickerProvider>
    </WidgetScope>
  );
}

function Gate({
  purpose,
  guest = false,
  footnote,
  children,
}: Parameters<typeof StandalonePage>[0]) {
  const kit = useAomiWalletKit();
  const { open, openPicker, closePicker, sheet } = useWalletPicker();
  const failed = kit.accountStatus === "error";
  const restoring =
    kit.accountStatus === "loading" ||
    (!kit.accountStatus && kit.isReady === false && !kit.accountError);
  const signedIn =
    !failed &&
    !restoring &&
    Boolean(
      kit.accountGuest ? guest && kit.accountGuestUserId : kit.accountUser,
    );
  const choosing = sheet.step === "choose" && sheet.mode === "sign-in";
  const openSignIn = useEffectEvent(() => {
    if (!open) openPicker({ purpose });
  });
  useEffect(() => {
    if (!restoring && !failed && !signedIn) openSignIn();
  }, [restoring, failed, signedIn, kit.accountError]);
  useEffect(() => {
    if (signedIn && choosing) closePicker();
  }, [signedIn, choosing, closePicker]);

  if (open && !choosing) return <WalletPicker backdrop={false} />;
  if (failed)
    return (
      <AomiSheet backdrop={false}>
        <SheetHeader
          title="Couldn’t load your account"
          description={purpose.text}
          onClose={() => window.location.assign("/")}
        />
        <div className="px-5 pb-5">
          <AomiButton
            variant="primary"
            className="h-10 w-full"
            onClick={() => void kit.refreshAccount?.()}
          >
            Retry
          </AomiButton>
        </div>
      </AomiSheet>
    );
  if (restoring)
    return <LoadingPane label="Loading" className="absolute inset-0" />;
  if (signedIn) return <>{children}</>;
  if (open) return <WalletPicker backdrop={false} purpose={purpose} />;
  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={purpose.title ?? "Sign in to Aomi"}
        description={purpose.text}
        onClose={() => window.location.assign("/")}
      />
      <div className="flex flex-col gap-4 px-5 pb-5">
        <AomiButton
          variant="primary"
          className="h-10 w-full"
          onClick={() => openPicker({ purpose })}
        >
          Sign in
        </AomiButton>
        {footnote ? <SheetFootnote>{footnote}</SheetFootnote> : null}
      </div>
    </AomiSheet>
  );
}
