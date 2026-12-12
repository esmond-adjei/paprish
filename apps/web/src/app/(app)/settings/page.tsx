import type { Metadata } from "next";
import { SettingsPage } from "@/features/settings/SettingsPage";

export const metadata: Metadata = { title: "Settings, Paprish" };

export default function Settings() {
  return <SettingsPage />;
}
