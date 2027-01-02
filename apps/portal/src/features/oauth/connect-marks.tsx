import { ConnectionMark } from "@aomi-labs/widget/host-composition";

/** Origins that prove whose mark to draw; a client's name never does. */
const BRANDED = ["https://chatgpt.com", "https://claude.ai"];

/** Aomi's mark, then the app's: its tile stays empty until the app is known. */
export const connectMarks = (destination?: string, loading = false) => [
  <ConnectionMark key="aomi" kind="portal" name="Aomi" size={24} />,
  loading ? null : (
    <ConnectionMark
      key="app"
      kind="ai"
      name={destination && BRANDED.includes(destination) ? destination : ""}
      size={24}
    />
  ),
];
