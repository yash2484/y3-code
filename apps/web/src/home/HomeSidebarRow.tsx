import { useAtomValue } from "@effect/atom-react";
import { useLocation, useRouter } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { HouseIcon } from "lucide-react";

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarMobile,
} from "../components/ui/sidebar";
import { cn } from "../lib/utils";
import {
  HOME_ROW_ATTRIBUTE,
  hasUrgentAtom,
  openHome,
  shownHomeDraftAtom,
  waitingCountAtom,
} from "./homeState";

export function HomeSidebarRow() {
  const gt = useGT();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const shownDraftId = useAtomValue(shownHomeDraftAtom);
  const isOpen = useLocation({
    select: ({ pathname }) => pathname === "/" || pathname === `/draft/${shownDraftId}`,
  });
  const count = useAtomValue(waitingCountAtom);
  const isUrgent = useAtomValue(hasUrgentAtom);
  return (
    // On touchscreens the header's buttons take taps from a little below themselves.
    <SidebarMenu className="mt-1 pointer-coarse:mt-3">
      <SidebarMenuItem>
        <SidebarMenuButton
          {...{ [HOME_ROW_ATTRIBUTE]: "" }}
          isActive={isOpen}
          aria-current={isOpen ? "page" : undefined}
          aria-label={
            count > 0
              ? gt`${plural({ count }, { one: part`Home, ${{ count }} thread needs you`, other: part`Home, ${{ count }} threads need you` })}`
              : undefined
          }
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            openHome(router);
          }}
        >
          <HouseIcon />
          <span className="flex-1 truncate">
            <T context="sidebar link to the page the app opens on">Home</T>
          </span>
          {count > 0 ? (
            <span
              className={cn(
                "min-w-5 shrink-0 rounded-full px-1.5 text-center text-xs tabular-nums leading-5",
                isUrgent ? "bg-warning/15 text-warning-foreground" : "bg-muted",
              )}
            >
              {count}
            </span>
          ) : null}
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
