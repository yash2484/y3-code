import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { CSSProperties } from "react";
import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { Sidebar, SidebarFooter, SidebarProvider } from "../ui/sidebar";
import { UsageMeter } from "./SidebarUsageMeter";

const now = Date.parse("2026-12-26T16:40:00.000Z");
const checkedAt = "2026-12-26T16:38:00.000Z";

function claude(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make("claude"),
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

const limits = (session: number, weekly: number): ServerProviderUsageLimits => ({
  checkedAt,
  windows: [
    {
      id: "five_hour",
      kind: "session",
      label: "Session",
      usedPercent: session,
      windowDurationMins: 300,
      resetsAt: "2026-12-26T21:10:00.000Z",
    },
    {
      id: "seven_day",
      kind: "weekly",
      label: "Weekly",
      usedPercent: weekly,
      windowDurationMins: 10_080,
      resetsAt: "2026-12-27T07:00:00.000Z",
    },
  ],
});

const renderMeter = (providers: readonly ServerProvider[], width = "18rem") =>
  render(
    <SidebarProvider style={{ "--sidebar-width": width } as CSSProperties}>
      <Sidebar>
        <SidebarFooter className="@container">
          <UsageMeter
            now={now}
            presentations={
              new Map([
                [
                  EnvironmentId.make("local"),
                  {
                    entry: { target: { label: "This computer" } },
                    serverConfig: { providers, usageLimitSources: [] },
                  },
                ],
              ])
            }
          />
          <button type="button">After</button>
        </SidebarFooter>
      </Sidebar>
    </SidebarProvider>,
  );

describe("UsageMeter", () => {
  it.each(["13rem", "18rem"])("fits every limit in a %s sidebar", async (width) => {
    await page.viewport(1280, 800);
    await using screen = await renderMeter([claude(limits(17, 95))], width);

    const meter = screen.getByRole("link", { name: /^Usage limits/ });
    await expect.element(meter).toBeVisible();
    await expect.element(meter).toHaveAccessibleName(/Session: 83% left.*Weekly: 5% left/);
    await expect.element(meter.getByText("83% left")).toBeVisible();
    await expect.element(meter.getByText("5% left", { exact: true })).toBeVisible();
    expect(meter.element().scrollWidth).toBeLessThanOrEqual(meter.element().clientWidth);

    const top = (text: string) =>
      meter.getByText(text, { exact: true }).element().getBoundingClientRect().top;
    expect(top("5% left")).toBeGreaterThan(top("83% left"));
  });

  it("shows every bar of two providers without scrolling", async () => {
    await page.viewport(1280, 800);
    const codex = {
      ...claude(limits(40, 60)),
      instanceId: ProviderInstanceId.make("codex"),
      driver: ProviderDriverKind.make("codex"),
    };
    await using screen = await renderMeter([claude(limits(17, 95)), codex]);

    const meter = screen.getByRole("link", { name: /^Usage limits/ });
    await expect.element(meter.getByText("60% left")).toBeVisible();
    await expect.element(meter.getByText("5% left", { exact: true })).toBeVisible();
    expect(meter.element().scrollHeight).toBeLessThanOrEqual(meter.element().clientHeight);
  });

  it("warns by what is left, not by pace alone", async () => {
    await using screen = await renderMeter([claude(limits(17, 85))]);
    // 17% used in the window's first 10% is ahead of pace, yet far from running out.
    await expect.element(screen.getByText("83% left")).not.toHaveClass("text-warning-foreground");
    await expect.element(screen.getByText("15% left")).toHaveClass("text-warning-foreground");
  });

  it("says so when a provider's limits cannot be read", async () => {
    await using screen = await renderMeter([
      claude({ checkedAt, windows: [], unavailable: { reason: "probeFailed" } }),
    ]);
    await expect.element(screen.getByRole("link", { name: "Usage limits" })).toBeVisible();
    await expect.element(screen.getByText("Unavailable")).toBeVisible();
  });

  it("renders nothing when no provider reports limits", async () => {
    await using screen = await renderMeter([]);
    await expect.element(screen.getByRole("button", { name: "After" })).toBeVisible();
    await expect.element(screen.getByRole("link")).not.toBeInTheDocument();
  });
});
