"use client";

import { createContext, useContext, useState } from "react";
import { MailIcon, WhatsAppIcon } from "@/components/stock/icons";
import { NEW_TAB } from "@/components/ui";
import { waHref } from "@/lib/phone";
import { mailtoHref, type Reply } from "@/lib/leads/first-reply";
import { useAct } from "./ActSelect";
import { BUSY } from "./ActButton";
import { adminButtonQuiet, rowButton } from "./kit";
import { AITextarea } from "./AIWriter";
import { setStatusAction } from "@/app/leads/actions";

// The reply drafted on a lead (#298), shared by the draft box and the header's Email and WhatsApp, so both send the words written. `subject`:
// the email's subject line. Outside a lead (a test drive, a customer) there is none, and the links send the first reply or nothing.
const Draft = createContext<{ text: string; set: (t: string) => void; subject: string } | null>(null);

export function LeadDraftProvider({ subject, children }: { subject: string; children: React.ReactNode }) {
  const [text, set] = useState("");
  return <Draft.Provider value={{ text, set, subject }}>{children}</Draft.Provider>;
}
export const useLeadDraft = () => useContext(Draft);

// The draft when there is one, else `reply` (a first reply), else none.
const draftOr = (d: ReturnType<typeof useLeadDraft>, reply?: Reply): Reply | undefined => (d?.text.trim() ? { subject: d.subject, body: d.text.trim() } : reply);
export const whatsAppTo = (phone: string, d: ReturnType<typeof useLeadDraft>, reply?: Reply) => waHref(phone, draftOr(d, reply)?.body);
export const emailTo = (email: string, d: ReturnType<typeof useLeadDraft>, reply?: Reply) => mailtoHref(email, draftOr(d, reply));

// Email and WhatsApp in a page header (ContactButtons), filled with the draft once one is written.
export function DraftLink({ via, to, reply, className, children }: { via: "email" | "whatsapp"; to: string; reply?: Reply; className: string; children: React.ReactNode }) {
  const d = useLeadDraft();
  return via === "email" ? (
    <a href={emailTo(to, d, reply)} className={className}>{children}</a>
  ) : (
    <a href={whatsAppTo(to, d, reply) ?? undefined} {...NEW_TAB} className={className}>{children}</a>
  );
}

// The lead's reply box (AITextarea), its words kept where the send buttons and the header read them.
export function LeadReplyBox({ leadId }: { leadId: string }) {
  const d = useLeadDraft();
  return <AITextarea label="Reply draft" task="leadReply" rows={6} copy folded request={{ task: "leadReply", leadId }} onText={d?.set} />;
}

// Under the draft: send it on WhatsApp or by email, the words filled in, then, while the lead is new, the offer to mark it Contacted
// (with Undo), since sending it is the reply. Only the ways they can be reached; nothing until there is a draft.
export function SendDraft({ lead, phone, email }: { lead: { id: string; name: string; status: string }; phone?: string; email?: string }) {
  const d = useLeadDraft();
  const [sent, setSent] = useState(false);
  const [pending, run] = useAct();
  if (!d?.text.trim() || (!phone && !email)) return null;
  const wa = phone ? whatsAppTo(phone, d) : undefined;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2 max-sm:*:grow">
        {wa && (
          <a href={wa} {...NEW_TAB} onClick={() => setSent(true)} className={adminButtonQuiet}>
            <WhatsAppIcon className="size-4 shrink-0 text-whatsapp" />
            Send on WhatsApp<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        {email && (
          <a href={emailTo(email, d)} onClick={() => setSent(true)} className={adminButtonQuiet}>
            <MailIcon className="size-4 shrink-0" />
            Send email
          </a>
        )}
      </div>
      {sent && lead.status === "new" && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-row-alt px-3 py-2">
          <p className="text-meta">Sent it? Mark the lead contacted.</p>
          <button
            type="button"
            disabled={pending}
            aria-busy={pending || undefined}
            onClick={() => run(setStatusAction.bind(null, lead.id), { status: "contacted", from: "new" }, `${lead.name}: Contacted`, { status: "new", from: "contacted" }, { ok: () => setSent(false) })}
            className={`${rowButton} -mr-2 ${BUSY}`}
          >
            Mark contacted
          </button>
        </div>
      )}
    </div>
  );
}
