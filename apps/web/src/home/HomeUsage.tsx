import { useAtomValue } from "@effect/atom-react";
import {
  enumerateDays,
  formatDayShort,
  formatTokens,
  makeWindow,
} from "@t3tools/shared/usageFormat";
import { Link } from "@tanstack/react-router";
import { T, useGT, useLocale } from "gt-react";
import { useState } from "react";

import { ProviderInstanceIcon } from "../components/chat/ProviderInstanceIcon";
import { openUsageLimits } from "../components/chat/ThreadDetailsUsage";
import { LimitMeter, useLimitPools } from "../components/sidebar/SidebarUsageMeter";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useNowMinute } from "../hooks/useNowMinute";
import { PixelCanvas, type PixelPainter } from "../pixels/PixelCanvas";
import { threshold } from "../pixels/pixels.logic";
import { environmentPresentations } from "../state/presentation";
import { useUsage } from "../state/usage";

const DAYS = 14;

/** What is left of the subscription limits, and the tokens used each day. */
export function HomeUsage() {
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const pools = useLimitPools(
    useAtomValue(environmentPresentations.presentationsWithProvidersAtom),
    now,
  );
  const latest = makeWindow(DAYS, new Date(now));
  // useUsage compares windows by identity, so the same days must stay the same object.
  const [window, setWindow] = useState(latest);
  if (latest.untilDay !== window.untilDay) setWindow(latest);
  const { shown } = useUsage(window);
  const byDay = new Map(shown?.merged.daily.map((day) => [day.day, day.totalTokens]));
  const days = (
    shown === null ? [] : enumerateDays(shown.window.sinceDay, shown.window.untilDay)
  ).map((day) => ({ day, tokens: byDay.get(day) ?? 0 }));
  const hasTokens = days.some(({ tokens }) => tokens > 0);
  if (pools.length === 0 && !hasTokens) return null;
  return (
    <section className="@container overflow-hidden rounded-2xl border border-foreground/10 bg-background/85 px-4 pt-3 pb-3.5 text-xs glass-backdrop">
      <h2 className="pb-3 font-medium text-sm">
        <Link
          to="/usage"
          onClick={openUsageLimits}
          className="-mx-1.5 rounded-md px-1.5 py-1 outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <T context="heading over usage limits and tokens used">Usage</T>
        </Link>
      </h2>
      <div className="grid gap-x-8 gap-y-3 @md:grid-cols-2">
        {pools.map((pool) => (
          <div key={pool.driver} className="contents">
            {pools.length > 1 ? (
              <span className="col-span-full flex items-center gap-1.5 text-muted-foreground">
                <ProviderInstanceIcon
                  driverKind={pool.driver}
                  displayName={pool.name}
                  iconClassName="size-3.5"
                />
                {pool.name}
              </span>
            ) : null}
            {pool.windows.map((limit) => (
              <LimitMeter key={limit.key} window={limit} />
            ))}
          </div>
        ))}
      </div>
      {hasTokens ? <DailyTokens days={days} /> : null}
    </section>
  );
}

const chartPainter =
  (shares: ReadonlyArray<number>): PixelPainter =>
  ({ columns, rows, color }) =>
  (column, row) => {
    const position = (column / columns) * shares.length;
    const index = Math.floor(position);
    // The space between two days.
    if (position - index > 0.88) return null;
    const share = shares[index]!;
    const height = 1 - row / rows;
    if (height > share) return null;
    const isToday = index === shares.length - 1;
    if (isToday) return [color, 1];
    return threshold(column, row) <= 0.25 + (0.75 * height) / share ? [color, 0.8] : null;
  };

function DailyTokens(props: {
  readonly days: ReadonlyArray<{ readonly day: string; readonly tokens: number }>;
}) {
  const { days } = props;
  const gt = useGT();
  const locale = useLocale();
  const most = Math.max(...days.map(({ tokens }) => tokens));
  const today = formatTokens(days.at(-1)!.tokens, locale);
  return (
    <figure className="pt-4">
      <div className="relative h-14">
        <PixelCanvas
          className="size-full text-info"
          cellSize={2}
          painter={chartPainter(days.map(({ tokens }) => tokens / most))}
        />
        <div aria-hidden className="absolute inset-0 flex">
          {days.map(({ day, tokens }) => (
            <SharedTooltipTrigger
              key={day}
              render={<span className="flex-1 rounded-xs hover:bg-foreground/8" />}
              label={gt`${{ day: formatDayShort(day, locale) }}: ${{ tokens: formatTokens(tokens, locale) }} tokens`}
            >
              {null}
            </SharedTooltipTrigger>
          ))}
        </div>
      </div>
      <figcaption className="flex justify-between gap-2 pt-1.5 text-muted-foreground tabular-nums">
        <span>{gt`Tokens, ${{ count: DAYS }} days`}</span>
        <span>{gt`Today ${{ tokens: today }}`}</span>
      </figcaption>
    </figure>
  );
}
