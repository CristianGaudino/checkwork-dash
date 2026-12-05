"use client";

import { useId, useState } from "react";
import type { SocialPost } from "@/lib/admin/collections";
import { FORMAT_LABELS, LAYOUT_LABELS, type Network, type PostFormat, type StoryLayout } from "@/lib/admin/networks";
import { useDealerFacts } from "@/components/DealerFacts";
import { BrandIcon } from "@/components/admin/BrandIcon";
import { press } from "@/components/ui";

// A phone-sized look at a post as it will appear on its network (#177). A feed post and a carousel are a card with the caption under the
// picture; a story and a reel fill the 9:16 screen, a story with its ready layout drawn over the car's photo (HTML and CSS, so it is the
// same on every device). Picture and video are the dealer's own; nothing here is a screenshot of a network.
export type PreviewProps = { network: Network; format: PostFormat; layout?: StoryLayout; text: string; photos: string[]; video?: string; title: string; price?: string; was?: string };

const bar = "bg-band/60 text-on-accent";

function Media({ src, className = "" }: { src?: string; className?: string }) {
  return <img src={src} alt="" className={`size-full object-cover ${className}`} />;
}

// What the picture's place says until one is picked.
function Pick({ children }: { children: React.ReactNode }) {
  return <div className="flex size-full items-center justify-center px-6 text-center text-meta text-text-2">{children}</div>;
}

export function PostPreview({ network, format, layout = "just-in", text, photos, video, title, price, was }: PreviewProps) {
  const { name } = useDealerFacts();
  const tall = format === "story" || format === "reel";
  return (
    <div className="mx-auto w-full max-w-72 overflow-hidden rounded-card border border-hairline bg-card" data-preview={format}>
      {!tall && (
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-band text-meta font-semibold text-on-accent">{name.slice(0, 1)}</span>
          <span className="min-w-0 flex-1 truncate text-meta font-medium">{name}</span>
          <span className="inline-flex items-center gap-1 text-meta text-text-2"><BrandIcon name={network} />{network}</span>
        </div>
      )}
      {/* A feed photo keeps its own shape (as cropped in the composer), no taller than 4:5, as the networks show it. A post with no photo goes
          as words only, so it shows none; anything else without its picture says what to pick, never a blank grey box (#301). */}
      {(tall || photos[0] || format === "carousel") && (
        <div className={`relative overflow-hidden bg-photo-bg ${tall ? "aspect-[9/16]" : photos[0] ? "" : "aspect-[4/5]"}`}>
          {format === "reel" || (format === "story" && !photos[0] && video) ? (
            video ? <video src={video} muted playsInline preload="metadata" className="size-full object-cover" /> : <Pick>Choose a video</Pick>
          ) : photos[0] ? (
            <Media src={photos[0]} className={tall ? "" : "block max-h-[22.5rem]"} />
          ) : (
            <Pick>{format === "carousel" ? "Pick at least 2 photos" : "Pick a photo"}</Pick>
          )}
          {format === "carousel" && photos.length > 1 && <span className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-meta font-medium ${bar}`}>1/{photos.length}</span>}
          {format === "story" && (
            <>
              <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-band/60 to-transparent p-3 text-on-accent">
                <span className="inline-flex size-6 items-center justify-center rounded-full bg-on-accent text-meta font-semibold text-band">{name.slice(0, 1)}</span>
                <span className="text-meta font-medium">{name}</span>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-2 bg-gradient-to-t from-band/80 via-band/40 to-transparent p-4 pt-16 text-on-accent">
                <span className="rounded-full bg-on-accent px-3 py-1 text-meta font-semibold text-band">{LAYOUT_LABELS[layout]}</span>
                <span className="text-heading font-bold leading-tight">{title}</span>
                {price && (
                  <span className="flex items-baseline gap-2 text-display font-bold leading-none">
                    {price}
                    {layout === "price-drop" && was && <s className="text-meta font-normal opacity-80">{was}</s>}
                  </span>
                )}
                <span className="mt-1 self-center rounded-full bg-on-accent px-5 py-2 text-meta font-semibold text-band">See it</span>
              </div>
            </>
          )}
          {format === "reel" && video && <p className="absolute inset-x-0 bottom-0 line-clamp-3 bg-gradient-to-t from-band/80 to-transparent p-3 pt-10 text-meta text-on-accent [overflow-wrap:anywhere]">{text}</p>}
        </div>
      )}
      {!tall || format === "story" ? (
        <p className="line-clamp-[12] whitespace-pre-line px-3 py-3 text-meta [overflow-wrap:anywhere]">{text || "Your text appears here."}</p>
      ) : (
        !video && <p className="px-3 py-3 text-meta [overflow-wrap:anywhere]">{text || "Your text appears here."}</p>
      )}
      <p className="sr-only">{FORMAT_LABELS[format]} on {network}</p>
    </div>
  );
}

// A post on Facebook and Instagram together (#301): one preview at a time, picked with two tabs in the house segmented track (ThemeSwitch's),
// so the second is never a long scroll under the first on a phone. One network: its preview alone. `children` is the shown network's preview.
// Arrow keys move between the tabs, as tabs do.
export function PreviewTabs({ networks, shown, onShow, children }: { networks: Network[]; shown: Network; onShow: (n: Network) => void; children: React.ReactNode }) {
  const id = useId();
  if (networks.length < 2) return <div className="px-4">{children}</div>;
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: networks.length - 1 }[e.key];
    if (!step) return;
    const next = networks[(networks.indexOf(shown) + step) % networks.length];
    onShow(next);
    e.currentTarget.querySelector<HTMLElement>(`#${CSS.escape(`${id}${next}`)}`)?.focus();
  };
  return (
    <div className="flex flex-col gap-3 px-4">
      <div role="tablist" aria-label="Preview on" onKeyDown={move} className="grid grid-cols-2 rounded-control bg-hairline p-1 dark:bg-surface dark:ring-1 dark:ring-inset dark:ring-hairline">
        {networks.map((n) => (
          <button
            key={n}
            id={`${id}${n}`}
            type="button"
            role="tab"
            aria-selected={n === shown}
            aria-controls={`${id}panel`}
            tabIndex={n === shown ? 0 : -1}
            onClick={() => onShow(n)}
            className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[calc(var(--radius-control)-4px)] px-3 text-meta font-medium ${n === shown ? "bg-card text-text shadow-[0_1px_3px_rgb(22_26_51/0.18)] dark:bg-hairline" : "text-text-2 hover:text-text"} ${press}`}
          >
            <BrandIcon name={n} />
            <span className="truncate">{n}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}panel`} aria-labelledby={`${id}${shown}`}>
        {children}
      </div>
    </div>
  );
}

// Saved posts as they will go: one alone, or a pair (#313) behind the same two tabs as the composer. The confirm before Post now shows it.
export function SavedPreview({ posts }: { posts: Pick<SocialPost, "network" | "format" | "layout" | "text" | "photos" | "video" | "carTitle">[] }) {
  const [shown, setShown] = useState(posts[0].network);
  const p = posts.find((x) => x.network === shown) ?? posts[0];
  const preview = <PostPreview network={p.network} format={p.format ?? "post"} layout={p.layout} text={p.text} photos={p.photos ?? []} video={p.video} title={p.carTitle ?? ""} />;
  return posts.length > 1 ? <PreviewTabs networks={posts.map((x) => x.network)} shown={p.network} onShow={setShown}>{preview}</PreviewTabs> : preview;
}
