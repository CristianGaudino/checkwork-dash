import { ActButton } from "@/components/admin/ActButton";
import { rowButton, rowButtonStrong } from "@/components/admin/kit";
import { publishPostAction } from "@/app/marketing/actions";
import { FORMAT_LABELS } from "@/lib/admin/networks";
import type { SocialPost } from "@/lib/admin/collections";
import { SavedPreview } from "@/components/admin/PostPreview";
import { networksOf } from "@/lib/admin/marketing";

export const postName = (p: { network: string; format?: keyof typeof FORMAT_LABELS }) => `${p.network} ${(p.format ? FORMAT_LABELS[p.format] : "Post").toLowerCase()}`;
// "the Facebook post, Ford Focus": how a row's buttons name the post.
export const postLabel = (p: Pick<SocialPost, "format" | "carTitle"> & { network: string }) => `the ${postName(p)}${p.carTitle ? `, ${p.carTitle}` : ""}`;

// Post a waiting post now, or a pair (#313: Facebook and Instagram made together, `ps` both) with both previews behind tabs; confirming
// posts both. Says so for one held until the network approves us (`held`: its network holds posts now, heldNetworks). Either asks first,
// with the preview. A row's primary action (`strong`), or an item in its menu.
// `className`: ml-auto in a list row, so a button that wraps under the words keeps to the right edge (#126).
export function PostNow({ ps, held = false, strong = true, className = "" }: { ps: SocialPost[]; held?: boolean; strong?: boolean; className?: string }) {
  const p = ps[0];
  const where = networksOf(ps);
  const verb = held ? "Finish post" : "Post now";
  return (
    <ActButton
      act={publishPostAction.bind(null, p.id)}
      confirm={{
        ...(held ? { title: "Finish this post?", text: `It is saved and goes out once ${p.network} approves us.` } : { title: ps.length > 1 ? "Post both now?" : "Post this now?", text: `It goes out on ${where} at once.` }),
        yes: held ? verb : ps.length > 1 ? "Post both" : verb,
        safe: true,
        // The post as it will go, seen before the yes (#301).
        show: <SavedPreview posts={ps} />,
      }}
      label={`${verb}: ${postName({ ...p, network: where })}${p.carTitle ? `, ${p.carTitle}` : ""}`}
      className={`${strong ? rowButtonStrong : rowButton} ${className}`}
    >
      {verb}
    </ActButton>
  );
}
