import {
  BellIcon,
  CardholderIcon,
  CreditCardIcon,
  GearSixIcon,
  type IconComponent,
  KeyIcon,
  PaletteIcon,
  PulseIcon,
  RobotIcon,
  ShieldWarningIcon,
  UserIcon,
} from "@aomi-labs/widget/icons";

export type SettingsSection = {
  slug: string;
  title: string;
  icon: IconComponent;
  group: "account" | "related" | "planned";
};

export const settingsSections: SettingsSection[] = [
  { slug: "general", title: "General", icon: UserIcon, group: "account" },
  {
    slug: "appearance",
    title: "Appearance",
    icon: PaletteIcon,
    group: "account",
  },
  { slug: "secrets", title: "Secrets", icon: KeyIcon, group: "account" },
  { slug: "billing", title: "Billing", icon: CreditCardIcon, group: "account" },
  {
    slug: "integrations",
    title: "Integrations",
    icon: GearSixIcon,
    group: "account",
  },
  { slug: "channels", title: "Bot setup", icon: RobotIcon, group: "related" },
  { slug: "wallets", title: "Wallets", icon: CardholderIcon, group: "related" },
  {
    slug: "observability",
    title: "Observability",
    icon: PulseIcon,
    group: "related",
  },
  {
    slug: "notifications",
    title: "Notifications",
    icon: BellIcon,
    group: "planned",
  },
  {
    slug: "danger",
    title: "Danger zone",
    icon: ShieldWarningIcon,
    group: "planned",
  },
];

export function getSettingsSection(slug: string) {
  return settingsSections.find((section) => section.slug === slug);
}
