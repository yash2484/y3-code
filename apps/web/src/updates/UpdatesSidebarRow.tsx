import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT } from "gt-react";
import { ListTodoIcon } from "lucide-react";

import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebarMobile,
} from "../components/ui/sidebar";
import { cn } from "../lib/utils";
import { hasUrgentAtom, waitingCountAtom } from "./updatesState";

export function UpdatesSidebarRow() {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOpen = useLocation({ select: (location) => location.pathname === "/updates" });
  const count = useAtomValue(waitingCountAtom);
  const isUrgent = useAtomValue(hasUrgentAtom);
  return (
    // On touchscreens the header's buttons take taps from a little below themselves.
    <SidebarMenu className="mt-1 pointer-coarse:mt-3">
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={isOpen}
          aria-current={isOpen ? "page" : undefined}
          aria-label={
            count > 0
              ? gt`${plural({ count }, { one: part`Updates, ${{ count }} thread needs you`, other: part`Updates, ${{ count }} threads need you` })}`
              : undefined
          }
          onClick={() => {
            if (isMobile) setOpenMobile(false);
            void navigate({ to: "/updates" });
          }}
        >
          <ListTodoIcon />
          <span className="flex-1 truncate">
            <T context="sidebar link to what is new in each open thread">Updates</T>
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
