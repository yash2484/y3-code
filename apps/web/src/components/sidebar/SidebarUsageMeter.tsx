import { useAtomValue } from "@effect/atom-react";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPoolWindow,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { TrendingUpIcon } from "lucide-react";
import { Fragment, memo, useEffect, useEffectEvent } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { limitReading, limitTone, openUsageLimits } from "../chat/ThreadDetailsUsage";
import { nextPoolReset } from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";

/** Keeps limits current while the meter is on screen. The shared cooldown spaces out the reads. */
function useLimitsAutoRefresh() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const connected = [...presentations]
    .filter(
      ([, presentation]) =>
        presentation.connection.phase === "connected" && presentation.serverConfig !== null,
    )
    .map(([environmentId]) => environmentId);
  const refreshConnected = useEffectEvent(() => {
    if (document.hidden) return;
    for (const environmentId of connected) {
      void settlePromise(() =>
        refreshUsageLimits(
          environmentId,
          () => refreshProviders({ environmentId, input: { limitsOnly: true, fresh: false } }),
          true,
        ),
      );
    }
  });
  const connectedKey = environmentIdsKey(connected);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server to reread provider limits when an environment connects and as the clock advances
  useEffect(() => {
    if (!connectedKey) return;
    refreshConnected();
    return minuteTick.subscribe(refreshConnected);
  }, [connectedKey]);
}

/** Subscription limits for every connected account, pinned above the sidebar's footer buttons. */
export const SidebarUsageMeter = memo(function SidebarUsageMeter() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const nowMinute = useNowMinute();
  useLimitsAutoRefresh();
  return <UsageMeter presentations={presentations} now={Date.parse(`${nowMinute}:00Z`)} />;
});

export function UsageMeter({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);

  const describe = (window: LimitPoolWindow) => {
    const { displayed, left, ahead, timeLeft } = limitReading(window, now, showUsed);
    const next = nextPoolReset(window, now);
    const resetsAt = next?.member.window.resetsAt;
    return {
      key: `${window.kind}:${window.id}`,
      label: window.label,
      displayed,
      ahead,
      // Always on screen, so only a low balance colors the bar; pace shows as an icon.
      tone: limitTone(left, false),
      tick: timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed),
      resetsIn: next ? formatDuration(next.at - now, m) : null,
      resetsAt: resetsAt
        ? formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m)
        : null,
      value: showUsed ? gt`${{ used: displayed }}% used` : gt`${{ left: displayed }}% left`,
    };
  };
  const pools = collectLimitPools(collectLimitAccounts(presentations), now)
    .map((pool) => ({
      driver: pool.driver,
      name: providerClients.get(pool.driver)?.label ?? pool.driver,
      windows: displayLimitWindows(pool).map(describe),
    }))
    .filter((pool) => pool.windows.length > 0);

  const reportsLimits = [...presentations.values()].some((presentation) =>
    presentation.serverConfig?.providers.some(
      (provider) => provider.enabled && provider.usageLimits !== undefined,
    ),
  );
  if (pools.length === 0 && !reportsLimits) return null;

  const spoken = pools.flatMap((pool) =>
    pool.windows.map((window) =>
      [
        `${pool.name} ${window.label}: ${window.value}`,
        ...(window.resetsIn
          ? [gt`Resets in ${{ duration: window.resetsIn }} · ${{ time: window.resetsAt ?? "" }}`]
          : []),
      ].join(". "),
    ),
  );

  return (
    <SharedTooltipTrigger
      side="top"
      render={
        <Link
          to="/usage"
          data-sidebar-usage-meter=""
          aria-label={[gt`Usage limits`, ...spoken].join(". ")}
          className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-md px-2 py-1.5 text-xs text-muted-foreground outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/[0.08]"
          onClick={() => {
            openUsageLimits();
            if (isMobile) setOpenMobile(false);
          }}
        />
      }
      label={
        <div className="flex flex-col gap-1.5">
          {pools.map((pool) => (
            <div key={pool.driver} className="flex flex-col gap-0.5">
              <span className="text-foreground">{pool.name}</span>
              {pool.windows.map((window) => (
                <span key={window.key} className="text-muted-foreground tabular-nums">
                  {window.label}: {window.value}
                  {window.resetsAt ? ` · ${window.resetsAt}` : ""}
                </span>
              ))}
            </div>
          ))}
          <span className="text-muted-foreground">{gt`Open usage`}</span>
        </div>
      }
    >
      {pools.length === 0 ? (
        <span className="flex justify-between gap-2">
          <span>{gt`Usage limits`}</span>
          <span>{gt`Unavailable`}</span>
        </span>
      ) : (
        pools.map((pool) => (
          <span key={pool.driver} className="flex items-start gap-2">
            <ProviderInstanceIcon
              driverKind={pool.driver}
              displayName={pool.name}
              iconClassName="size-4"
            />
            <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(1.5rem,1fr)_auto_auto] @max-[14.5rem]:grid-cols-[auto_minmax(1.5rem,1fr)_auto] items-center gap-x-2 gap-y-1">
              {pool.windows.map((window) => (
                <Fragment key={window.key}>
                  <span className="max-w-20 truncate">{window.label}</span>
                  <span className="relative h-1.5 rounded-full bg-muted-foreground/20 forced-colors:outline">
                    {window.displayed > 0 ? (
                      <span
                        className={cn(
                          "absolute inset-y-0 start-0 rounded-full forced-colors:bg-[Highlight]",
                          window.tone === "error"
                            ? "bg-error"
                            : window.tone === "warning"
                              ? "bg-warning"
                              : "bg-foreground/70",
                        )}
                        style={{ width: `max(${window.displayed}%, 6px)` }}
                      />
                    ) : null}
                    {window.tick !== null ? (
                      <span
                        className="absolute -inset-y-0.5 w-px bg-foreground/60"
                        style={{
                          insetInlineStart: `clamp(0px, ${window.tick}%, calc(100% - 1px))`,
                        }}
                      />
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center justify-end gap-0.5 font-medium tabular-nums",
                      window.tone === "error"
                        ? "text-error-foreground"
                        : window.tone === "warning"
                          ? "text-warning-foreground"
                          : "text-foreground",
                    )}
                  >
                    {window.ahead ? (
                      <TrendingUpIcon className="size-3 text-warning-foreground" aria-hidden />
                    ) : null}
                    {window.displayed}%
                  </span>
                  <span className="text-end whitespace-nowrap tabular-nums @max-[14.5rem]:hidden">
                    {window.resetsIn}
                  </span>
                </Fragment>
              ))}
            </span>
          </span>
        ))
      )}
    </SharedTooltipTrigger>
  );
}
