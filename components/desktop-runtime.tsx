"use client";

import { FocusCompanionBootstrap } from "./focus-companion-bootstrap";
import { DesktopShell } from "./desktop-shell";
import { OfflinePushRevampAnnouncement } from "./offline-push-revamp-announcement";
import { CloudBackupScheduler } from "./cloud-backup-scheduler";
import { RealityBridgeScheduler } from "./reality-bridge-scheduler";
import { WidgetScheduler } from "./widget/widget-scheduler";
import { CheckInScheduler } from "./screenshot/checkin-scheduler";
import { MediaMaintenanceScheduler } from "./media-maintenance-scheduler";
import { ShellPushRegistrar } from "./shell-push-registrar";
import { MusicProvider } from "@/lib/music-context";
import type { ThemeProfile } from "@/lib/theme-types";

export function DesktopRuntime(props: {
  initialThemeProfile?: ThemeProfile;
  initialThemeAssets?: Record<string, string>;
}) {
  return <MusicProvider>
    <DesktopShell {...props} />
    <FocusCompanionBootstrap />
    <OfflinePushRevampAnnouncement />
    <CloudBackupScheduler />
    <RealityBridgeScheduler />
    <WidgetScheduler />
    <CheckInScheduler />
    <MediaMaintenanceScheduler />
    <ShellPushRegistrar />
  </MusicProvider>;
}
