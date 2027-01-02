import "@tanstack/react-start/server-only";
import { agentFileResponse } from "./agent-file";

export async function GET() {
  return agentFileResponse("skill.md", "text/markdown");
}
