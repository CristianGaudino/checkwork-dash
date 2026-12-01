import { redirect } from "next/navigation";

// Reports is now Results' 3, 6 or 12 months (#223, option A): an old link opens the same view there. /reports/export stays where it was.
export default async function Page({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { period = "12" } = await searchParams;
  redirect(`/results?period=${encodeURIComponent(period)}`);
}
