import { WorkspaceShell } from "@/components/workspace/shell";

// The workspace reads the session cookie and the database on every request.
export const dynamic = "force-dynamic";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <WorkspaceShell>{children}</WorkspaceShell>;
}
