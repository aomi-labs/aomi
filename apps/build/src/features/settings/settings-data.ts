import {
  CreditCardIcon,
  type IconComponent,
  SlidersHorizontalIcon,
  WalletIcon,
} from "@aomi-labs/widget/icons";

export type SettingsSection = {
  slug: string;
  title: string;
  icon: IconComponent;
};

export const settingsSections: SettingsSection[] = [
  { slug: "general", title: "General", icon: SlidersHorizontalIcon },
  { slug: "billing", title: "Billing", icon: CreditCardIcon },
  { slug: "wallets", title: "Wallets", icon: WalletIcon },
];

export function getSettingsSection(slug: string) {
  return settingsSections.find((section) => section.slug === slug);
}
