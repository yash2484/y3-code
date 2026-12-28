import { useAtomValue } from "@effect/atom-react";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { part, plural, useGT } from "gt-react";

import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { useBackground } from "../pixels/backgroundSetting";
import { PixelBackdrop } from "../pixels/PixelBackdrop";
import { useAllEnvironmentShellsBootstrapped, useProjects } from "../state/entities";
import { homeStatus } from "./home.logic";
import { homeThreadsAtom } from "./homeState";

const useHomeStatus = () => homeStatus(useAtomValue(homeThreadsAtom).active);

/** What the user's agents are up to, in a few words. */
export function HomeHeadline() {
  const gt = useGT();
  const { tone, count, only } = useHomeStatus();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const projects = useProjects();
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const project =
    only &&
    projects.find(
      (candidate) =>
        candidate.environmentId === only.environmentId && candidate.id === only.projectId,
    );
  const text =
    tone === "working"
      ? gt`${plural({ count }, { one: part`${{ count }} agent working`, other: part`${{ count }} agents working` })}`
      : tone === "quiet"
        ? // Nothing is known yet while the threads load, which is not the same as nothing running.
          bootstrapped
          ? gt`Nothing running`
          : "\u00a0"
        : only
          ? gt`${{ name: project ? resolveProjectDisplayTitle(project, projects, groupingSettings) : only.title }} needs you`
          : gt`${{ count }} agents need you`;
  return (
    <h1 className="line-clamp-2 text-balance text-center pb-1 font-semibold text-3xl tracking-tight sm:text-4xl">
      {text}
    </h1>
  );
}

export function HomeBackdrop() {
  const { style } = useBackground("home");
  const { tone } = useHomeStatus();
  return style === null ? null : (
    <PixelBackdrop
      style={style}
      place="home"
      tone={tone}
      // Drawn for the least space above the headline, so it moves down with the rest.
      className={cn(
        "absolute inset-x-0 -z-1 h-120",
        style === "horizon" ? "top-0" : "top-[calc(var(--home-top)-3.5rem)]",
      )}
    />
  );
}

/** Behind a chat's message box, as high as the box, so it ends before the messages above it. */
export function ChatBackdrop({ height }: { readonly height: number }) {
  const { style } = useBackground("chat");
  return style === null ? null : (
    <PixelBackdrop
      style={style}
      place="chat"
      tone="working"
      className="absolute inset-x-0 bottom-0"
      height={height}
    />
  );
}
