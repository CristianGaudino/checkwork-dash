import { AddLeadForm } from "@/components/admin/AddLeadForm";
import { PageHeader, Panel } from "@/components/admin/kit";
import { carCards } from "@/lib/admin/car-cards";
import { LEAD_TYPE_LABELS, getSettings, salesTeam } from "@/lib/admin/collections";
import { HAND_SOURCES, HAND_SOURCE_LABELS, SALES_LEAD_TYPES } from "@/lib/admin/leads";
import { adminCars } from "@/lib/admin/stock-admin";
import { currentMember } from "@/lib/permissions";
import { forSale } from "@/lib/stock/types";

export const metadata = { title: "Add a lead" };

// A lead taken by phone or in person (#294), from Leads' header and the tab bar's +. The cars for sale to pick from, newest first, as the
// test drive booking lists them.
export default async function Page() {
  const [cars, { team }, me] = await Promise.all([adminCars(), getSettings(), currentMember()]);
  return (
    <>
      <PageHeader title="Add a lead" back={{ href: "/leads", label: "Leads" }} />
      <Panel label="Add a lead">
        <AddLeadForm cars={carCards(cars.filter(forSale).sort((a, b) => Number(b.id) - Number(a.id)))} team={salesTeam(team)} me={me.name} types={SALES_LEAD_TYPES.map((t) => [t, LEAD_TYPE_LABELS[t]])} sources={HAND_SOURCES.map((s) => [s, HAND_SOURCE_LABELS[s]])} />
      </Panel>
    </>
  );
}
