import { LEAD_TYPE_LABELS, type LeadType } from "@/lib/admin/collections";
import { TOPICS, topicBits, type Answers } from "@/lib/leads/contact-topics";
import { CalendarIcon, CarIcon, InboxIcon, PercentIcon, SearchIcon, ShieldCheckIcon, SwapIcon, WrenchIcon } from "@/components/stock/icons";

// What kind of request a lead is, in a word and an icon: the first thing read after the name. A general message from the guided contact
// form says its topic ("Buying", "Service") instead of "Message", which says less.
const ICONS = { enquiry: CarIcon, "test-drive": CalendarIcon, finance: PercentIcon, "trade-in": SwapIcon, sell: SwapIcon, "find-a-car": SearchIcon, warranty: ShieldCheckIcon, service: WrenchIcon, general: InboxIcon } as const;
const TOPIC_TYPE: Record<string, LeadType> = { buying: "enquiry", selling: "sell", finance: "finance", service: "service", bought: "warranty" };

export function leadKind(type: LeadType, topic?: string): { label: string; icon: LeadType } {
  if (!Object.hasOwn(ICONS, type)) type = "enquiry"; // a type no longer known (an "order" the Worker before #168 stored mid-deploy)
  if (type !== "general" || !topic) return { label: LEAD_TYPE_LABELS[type], icon: type };
  return { label: TOPICS.find((t) => t.id === topic)?.subject ?? LEAD_TYPE_LABELS.general, icon: TOPIC_TYPE[topic] ?? "general" };
}

// A test drive can be booked from a lead about buying, never from a warranty or service request (an engine light), however it came in.
export const canBookDrive = (type: LeadType, topic?: string) => !["warranty", "service"].includes(leadKind(type, topic).icon);

// The chips under the kind: the topic when the kind does not already say it, then the answers. Never a contact detail (topicBits).
export function leadChips(type: LeadType, topic: string | undefined, answers: Answers = {}): string[] {
  const subject = TOPICS.find((t) => t.id === topic)?.subject;
  // Each chip stands alone, so each starts with a capital ("This week"), where topicBits writes them for a running line.
  return [...(subject && subject !== leadKind(type, topic).label ? [subject] : []), ...topicBits(answers)].map((t) => t[0]!.toUpperCase() + t.slice(1));
}

export function LeadKind({ type, topic }: { type: LeadType; topic?: string }) {
  const { label, icon } = leadKind(type, topic);
  const Icon = ICONS[icon];
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-text">
      <Icon className="size-4 shrink-0 text-accent-text" />
      {label}
    </span>
  );
}

// The guided form's answers ("this week", "trade-in") as small chips, so they read as separate facts.
export function LeadTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="flex min-w-0 flex-wrap gap-1">
      {tags.map((t) => (
        <span key={t} title={t} className="inline-block h-6 max-w-full truncate rounded-full bg-hairline px-2 text-meta leading-6 text-text-2">
          {t}
        </span>
      ))}
    </span>
  );
}
