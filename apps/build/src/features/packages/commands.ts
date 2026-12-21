// Include the target on every remote operation, even when copied separately.
export function publishCommand(
  kind?: "agent" | "package",
  name?: string,
  promote = false,
) {
  if (typeof window === "undefined") return "Open Build in your browser to see the command."; 
  const target = window.location.origin;
  const selector = kind && name ? ` --${kind} ${shellWord(name)}` : "";
  return `AOMI_BUILD_URL=${shellWord(target)} aomi build publish${promote ? " --promote" : ""}${selector}`;
}

export function shellWord(value: string) {
  return /^[a-zA-Z0-9_./:-]+$/.test(value)
    ? value
    : "'" + value.replaceAll("'", "'\\''") + "'";
}
