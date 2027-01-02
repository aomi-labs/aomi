import "@tanstack/react-start/server-only";
import { agentFileResponse } from "./agent-file";

export async function GET() {
  return agentFileResponse("agents.md", "text/markdown");
}
