import { roleCan, type Permission, type Role } from "@/lib/permission-rules";
import { BUTTON_LABELS, EVENTS, eventList } from "@/lib/whatsapp/rules";

// The Help page's how-to topics (#143), as data: one topic per job, grouped as the menu is, each shown only to the roles it is for. Plain data and a pure function, so the page and the tests agree. `id` is the topic's #link (/help#whatsapp).
export type HelpTopic = { id: string; title: string; summary: string; steps?: string[]; points?: string[]; note?: string; href: string; go: string };
export type HelpGroup = { id: string; title: string; topics: HelpTopic[] };
type Ctx = { role: Role | null; synced: boolean; listingSite: string; oldStockDays: number };
type Rule = HelpTopic & { roles?: readonly Role[]; permission?: Permission };

// The people who work the leads and the stock day to day; finance comes for the figures, so their help is sales, margins and their account.
// WhatsApp is for these roles too: Finance has no WhatsApp alerts (#142, src/lib/notify-rules.ts).
const FLOOR: readonly Role[] = ["Owner", "Manager", "Sales"];

export function helpGroups({ role, synced, listingSite, oldStockDays }: Ctx): HelpGroup[] {
  const margins = roleCan(role, "margins");
  const alerts = eventList(oldStockDays);
  const groups: { id: string; title: string; topics: Rule[] }[] = [
    {
      id: "leads",
      title: "Leads",
      topics: [
        { id: "answer-lead", title: "Answer a new lead", summary: "Call, email or WhatsApp them, then set the status", steps: ["Open Leads and press the person's name.", "Call, email or WhatsApp them from the top of the lead.", "Set the status to Contacted so the team knows."], href: "/leads?status=new", go: "Go to leads", roles: FLOOR },
        { id: "add-lead", title: "Add a lead from a call or a walk-in", summary: "Their name, a phone or an email, and what they want", steps: ["Press Add a lead in Leads. On a phone, press + at the foot of the screen.", "Add their name, a phone or an email, and what they want.", "Press Add lead. Someone already on file is matched to their customer."], href: "/leads/new", go: "Add a lead", roles: FLOOR },
      ],
    },
    {
      id: "test-drives",
      title: "Test drives",
      topics: [{ id: "book-test-drive", title: "Book a test drive", summary: "Pick the car, the day and a free time", steps: ["Press Book a test drive on the Overview. On a phone, press + at the foot of the screen.", "Pick the car, the day and a free time.", "Requests from your website show under To do: press Confirm."], href: "/test-drives/new", go: "Book a test drive", roles: FLOOR }],
    },
    {
      id: "stock",
      title: "Stock",
      topics: [
        synced
          ? { id: "add-car", title: "Add or change a car", summary: `Cars come from ${listingSite}`, steps: [`Your cars come from ${listingSite}: add or change them there.`, "The website and this dashboard update by themselves.", ...(margins ? ["Its cost and prep are added here, on its page in Stock."] : [])], href: "/stock", go: "Go to stock", roles: FLOOR }
          : { id: "add-car", title: "Add a car", summary: "Photos, price and details, or a draft to finish later", steps: ["Press Add a car on the Overview or in Stock. On a phone, press + at the foot of the screen.", "Add the photos, the price and the details.", "Press Add car, or Save draft to finish it later."], href: "/stock/new", go: "Add a car", roles: FLOOR },
        synced
          ? { id: "record-sale", title: "Add sale details", summary: `When a car's ad comes down on ${listingSite}`, steps: [`When a car's ad comes down on ${listingSite}, it shows under To do.`, "Press Check, then It sold.", "Add the buyer and the price."], href: "/stock?view=sold", go: "Go to sold cars" }
          : { id: "record-sale", title: "Mark a car as sold", summary: "Add the buyer and the price", steps: ["Open Stock and find the car.", "Press Mark sold.", "Add the buyer and the price. It shows as Sold on your website."], href: "/stock", go: "Go to stock" },
      ],
    },
    {
      id: "marketing",
      title: "Marketing",
      topics: [{ id: "post-car", title: "Post a car to Facebook, Instagram or TikTok", summary: "Now, or on a day and time you choose", steps: ["Press New post on the Overview. On a phone, press + at the foot of the screen.", "Pick the car and the photos, and write a line or two. For opening hours or news, pick Not about a car.", "On TikTok, add a video.", "Post now, or choose a day and time."], href: "/marketing/new", go: "New post", roles: FLOOR }],
    },
    // Customers, as the menu groups them (#302): who they are, warranty claims, reviews; data requests for whoever handles them.
    {
      id: "customers",
      title: "Customers",
      topics: [
        { id: "customers", title: "Find and change a customer", summary: "Everyone who bought or got in touch, each person once", steps: ["Open Customers. Everyone who bought from you or got in touch is there once, however often they came back. A stock alert alone does not make a customer.", "Press their name to see what they bought, their leads and their test drives.", "Press Edit beside Details to change their email, phone or whether they agreed to offers. Press Add note to keep what they told you."], note: "If they ask for no more offers, press Do not contact. Only they can agree again, so it cannot be turned back on for them.", href: "/customers", go: "Go to customers" },
        { id: "warranty-claims", title: "Open a warranty claim", summary: "From a website request, or on what they bought", steps: ["Requests from your website show first in Warranty claims: press Open a claim on one.", "For a call or a visit, open the customer and press Open a claim beside the car.", "Move it along with Status: Booked in, Approved, Repaired, then Closed. A repaired claim leaves the open list."], href: "/aftersales", go: "Go to warranty claims" },
        { id: "reviews", title: "Ask for and answer reviews", summary: "A Google review ask with each sale, and replies from Reviews", steps: ["When you mark a car sold, leave Ask them for a Google review ticked.", "New Google reviews show in Reviews.", "Press Reply, write a few lines or press Write with AI, then Post reply. Anyone can read it on Google."], href: "/reviews", go: "Go to reviews", roles: FLOOR },
        { id: "data-requests", title: "When someone asks for their data", summary: "Send them a copy, or delete it", steps: ["Open Data requests and find them by the email or phone they gave you.", "If they asked what you hold, download a copy and send it to them.", "If they asked you to delete it, check it is really them, then erase it. Purchases stay for your accounts, without their name."], note: "The law gives you one month to answer.", href: "/data-requests", go: "Open data requests", permission: "data" },
      ],
    },
    {
      id: "reports",
      title: "Results and margins",
      topics: [
        { id: "reports", title: "See how you're doing", summary: margins ? "Sales, leads and stock, in a few sentences and the figures behind them" : "Your own leads and sales", steps: ["Open Results.", "Pick a month, or the last 3, 6 or 12 months.", "Print it, or save it as a PDF, from the top of the page.", ...(margins ? [] : ["Only your own leads and sales are counted."])], href: "/results", go: "Open results", permission: "reports" },
        { id: "margins", title: "See what each car makes", summary: "Price less cost, prep and warranty repairs", steps: ["Open Margins.", "Each car shows its price less its cost, prep and warranty repairs, before VAT.", "A car with no cost price is left out until it has one: To do lists them."], href: "/margins", go: "Open margins", permission: "margins" },
      ],
    },
    {
      id: "account",
      title: "Your account and team",
      topics: [
        // Worded as Settings, Notifications lists them (#295): new leads and bookings by pop-up or email, the rest by WhatsApp once it is set up.
        { id: "notifications", title: "Choose what reaches you", summary: "New leads by pop-up or email, and more by WhatsApp", steps: ["Open Settings, then Notifications, and press Edit.", "Tick how each one reaches you, and press Save.", "Pop-ups need turning on: under Notifications on this device, press Turn on on each phone or computer you use."], note: "To start with, the owner gets an email for each new lead, and everyone gets one when a lead is given to them.", href: "/settings?section=emails", go: "Open notifications" },
        // WhatsApp is one more way your alerts reach you, so it sits with the notifications, not in a place of its own.
        { id: "whatsapp", title: "Get new leads on WhatsApp", summary: "Leads on your phone, answered with a tap", steps: ["Open Settings, then Profile, and add your mobile phone.", "Open Notifications, press Edit and tick WhatsApp for the alerts you want.", "Press Save. Quiet hours hold alerts back while you are off."], href: "/settings?section=profile", go: "Open your profile", roles: FLOOR },
        { id: "whatsapp-how", title: "How WhatsApp replies work", summary: "A buyer gets in touch, you tap a reply", steps: ["A buyer gets in touch: a trade-in, a test drive, a question about a car.", "It lands on your phone as a WhatsApp message with the car, the photos and buttons to answer.", "Tap a reply: the buyer gets your answer, and the lead and the activity log are updated for you."], note: `Buyers who tick the WhatsApp box on a form get your replies on WhatsApp, and can stop at any time. Everyone else gets email. If WhatsApp reaches its monthly limit, replies go by email instead. Alerts your plan includes still go by WhatsApp.`, href: "/settings?section=emails", go: "Open notifications", roles: FLOOR },
        { id: "whatsapp-alerts", title: "What WhatsApp can tell you", summary: `${alerts.length} kinds of WhatsApp alert`, points: alerts.map((e) => `${e.label}: ${e.does} Buttons: ${EVENTS[e.id].buttons.map((b) => BUTTON_LABELS[b]).join(", ")}.`), href: "/settings?section=emails", go: "Choose your alerts", roles: FLOOR },
        { id: "add-team", title: "Add someone to your team", summary: "Their name, email, phone and role", steps: ["Open Settings, then Team, and press Add someone.", "Enter their name, email and mobile phone, and choose their role. Under the role it says what they can do.", "Press Edit on their row to choose what reaches them."], note: "Finance see the figures and margins, and are not given leads or test drives.", href: "/settings?section=team", go: "Open team settings", permission: "team" },
        { id: "billing", title: "Your plan and bills", summary: "This month's bill, your limits and past bills", steps: ["Open Billing to see this month's bill so far, with your plan and what is paid per use.", "Set a monthly limit on lookups, history checks and WhatsApp in Settings, Monthly limits. At a limit the service stops until next month, and you are told.", "Open a past bill to see what it was made of."], note: "Everything in your plan is included, social and ads among it: there are no add-ons. Lookups, history checks and WhatsApp messages past what your plan includes are paid per use. AI writing is included with fair use.", href: "/billing", go: "Open billing", permission: "billing" },
      ],
    },
  ];
  const shown = (t: Rule) => (!t.roles || (role !== null && t.roles.includes(role))) && (!t.permission || roleCan(role, t.permission));
  return groups
    .map((g) => ({ ...g, topics: g.topics.filter(shown) }))
    .filter((g) => g.topics.length > 0);
}
