import { resolveViewedImageAsset } from "@t3tools/client-runtime/work-log/presentation";
import { isAssetUrlRefused } from "@t3tools/client-runtime/state/assets";
import { useAtomValue } from "@effect/atom-react";
import type { AssetResource } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { type ReactNode, use, useState } from "react";

import { useAssetUrls, useAssetUrlState, useShownImageAssetUrlState } from "../assets/assetUrls";
import { assetEnvironment } from "../state/assets";
import { useFilesystemReadAccess } from "../state/filesystem";
import { environmentPresentations } from "../state/presentation";
import { assetMediaActionsSource } from "../components/chat/ChatMarkdownMedia";
import { TimelineRowCtx, type WorkGroupViewedImage } from "../components/chat/timelineRowContext";
import { cn } from "../lib/utils";
import { thumbCounts } from "./viewedImages.logic";

/**
 * The pictures at `paths` as the large view shows them; `item` is null until its URL resolves.
 * `gone` names the ones the computer no longer has: agents often delete a screenshot after a look.
 */
export function useViewedImageItems(paths: ReadonlyArray<string>): {
  readonly items: ReadonlyArray<WorkGroupViewedImage>;
  readonly gone: ReadonlySet<string>;
} {
  const { threadRef, workspaceRoot, activeThreadEnvironmentId } = use(TimelineRowCtx);
  const gt = useGT();
  const fallbackName = gt({ context: "fallback name of an image without alt text" })`image`;
  const viewed = threadRef
    ? paths.flatMap((path) => {
        const asset = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return asset ? [{ path, asset }] : [];
      })
    : [];
  const environmentId = threadRef?.environmentId ?? activeThreadEnvironmentId;
  const resources = viewed.map(({ asset }) => asset.resource);
  const urls = useAssetUrls(environmentId, resources);
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const results = useAtomValue(
    assetEnvironment.createUrls({ environmentId, resources: canReadFiles ? resources : [] }),
  );
  const connectionPhase = useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId));
  const gone = new Set(
    viewed.flatMap(({ path }, index) => {
      const result = results[index];
      const refused =
        result?._tag === "Failure" &&
        isAssetUrlRefused({ _tag: "Failure" }, connectionPhase, result.waiting);
      return refused || !canReadFiles ? [path] : [];
    }),
  );
  const items = viewed.map(({ path, asset }, index) => {
    const url = urls[index];
    if (!url) return { path, item: null };
    const src = url + asset.srcFragment;
    const name = asset.alt.trim() || fallbackName;
    return {
      path,
      item: {
        src,
        name,
        actionsSource: assetMediaActionsSource({
          environmentId,
          resource: asset.resource,
          kind: "image",
          name: asset.alt || fallbackName,
          src,
          workspaceRoot,
        }),
      },
    };
  });
  return { items, gone };
}

const thumbClassName =
  "flex h-6 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-sm border border-border bg-muted transition-colors hover:border-foreground/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

/** Small pictures on the line of the action that opened them. A click opens the large view. */
export function ViewedImageThumbs({
  paths,
  gallery,
}: {
  paths: ReadonlyArray<string>;
  /** The pictures to page through, when there are more than the ones on this line. */
  gallery?: ReadonlyArray<WorkGroupViewedImage> | undefined;
}) {
  const { threadRef, workspaceRoot, onImageExpand } = use(TimelineRowCtx);
  const gt = useGT();
  const { items, gone } = useViewedImageItems(paths);
  const [broken, setBroken] = useState<ReadonlyArray<string>>([]);
  const viewed = items.filter(({ path }) => !gone.has(path) && !broken.includes(path));
  if (!threadRef || viewed.length === 0) return null;
  const { shown, more } = thumbCounts(viewed.length);
  const open = (path: string | undefined) => {
    const images = (gallery ?? viewed).flatMap(({ path, item }) => (item ? [{ path, item }] : []));
    const index = images.findIndex((image) => image.path === path);
    if (index >= 0) onImageExpand({ images: images.map(({ item }) => item), index });
  };
  return (
    // The line around it opens on a click.
    <span className="flex shrink-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
      {viewed.slice(0, shown).map(({ path }) => {
        const asset = resolveViewedImageAsset(path, {
          threadId: threadRef.threadId,
          workspaceRoot,
        });
        return asset ? (
          <Thumb
            key={path}
            environmentId={threadRef.environmentId}
            resource={asset.resource}
            srcFragment={asset.srcFragment}
            label={gt`Preview ${{ name: asset.alt }}`}
            onOpen={() => open(path)}
            onBroken={() => setBroken((current) => [...current, path])}
          />
        ) : null;
      })}
      {more > 0 ? (
        <button
          type="button"
          className={cn(thumbClassName, "min-w-7 px-1.5 text-xs text-secondary-label tabular-nums")}
          aria-label={gt`Show ${{ count: more }} more pictures`}
          onClick={() => open(viewed[shown]?.path)}
        >
          +{more}
        </button>
      ) : null}
    </span>
  );
}

function Thumb(props: {
  environmentId: EnvironmentId;
  resource: AssetResource;
  srcFragment: string;
  label: string;
  onOpen: () => void;
  onBroken: () => void;
}) {
  const url = useShownImageAssetUrlState(
    props.environmentId,
    props.resource,
    useAssetUrlState(props.environmentId, props.resource),
  );
  return (
    <button
      type="button"
      className={cn(thumbClassName, "w-9.5")}
      aria-label={props.label}
      onClick={props.onOpen}
    >
      {url._tag === "Success" ? (
        <img
          src={url.url + props.srcFragment}
          alt=""
          decoding="async"
          draggable={false}
          className="size-full object-cover object-top"
          onError={props.onBroken}
        />
      ) : null}
    </button>
  );
}

/** A line that is one button cannot hold the pictures, so they sit at its end. */
export function LineWithThumbs({
  paths,
  children,
}: {
  paths: ReadonlyArray<string> | undefined;
  children: ReactNode;
}) {
  if (!paths) return children;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <ViewedImageThumbs paths={paths} />
    </div>
  );
}
