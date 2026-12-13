import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/shell/AppHeader";
import { DashboardShell } from "@/components/dashboard/DashboardShell";

export const Route = createFileRoute("/")({ component: HomeDashboardPage });

function HomeDashboardPage() {
  return (
    <div className="flex flex-col h-screen w-screen bg-[#090a0f] text-[#f2f2f4] overflow-hidden">
      <AppHeader />
      <DashboardShell />
    </div>
  );
}
