import { redirect } from "next/navigation";

// The monthly report is now Results' Month view, printed from its header (#223, option A). Emails sent before link here.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { month } = await searchParams;
  redirect(month ? `/results?month=${encodeURIComponent(month)}` : "/results");
}
