// Why a lead was lost, so the reports can say where sales go. A fixed list, so they can be counted.
export const LOST_REASONS = ["Bought elsewhere", "Price", "Finance declined", "Stopped replying", "Car sold to someone else", "Other"] as const;
export type LostReason = (typeof LOST_REASONS)[number];
// Why an enquiry was closed: it leaves the to-do lists and is no sale, won or lost, in the reports. A fixed list, no free text.
export const CLOSE_REASONS = ["No reply needed", "Not interested", "Duplicate", "Wrong number"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];
