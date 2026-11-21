import { createFileRoute } from "@tanstack/react-router";
import { AppHeader } from "@/components/shell/AppHeader";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { StatusFooter } from "@/components/shell/StatusFooter";

export const Route = createFileRoute("/settings")({ component: SettingsPage });

function SettingsPage() {
  return (
    <div className="flex flex-col h-screen w-screen bg-[#090a0f] text-[#f2f2f4] overflow-hidden">
      <AppHeader />
      <SettingsShell />
      <StatusFooter />
    </div>
  );
}
