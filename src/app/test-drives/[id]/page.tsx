import { dealerProfile } from "@/lib/tenancy/current";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PersonPicker } from "@/components/admin/PersonPicker";
import { currentMember } from "@/lib/permissions";
import { MoveDrive } from "@/components/admin/AddDriveForm";
import { DriveStatusBadge } from "@/components/admin/badges";
import { DriveSteps } from "@/components/admin/DriveSteps";
import { Badge, Facts, PageHeader, Panel } from "@/components/admin/kit";
import { customersStore, drivesStore, getSettings, leadsStore, salesTeam } from "@/lib/admin/collections";
import { DRIVE_OUTCOME_LABELS, isOpenDrive, linked, slotData } from "@/lib/admin/drives";
import { isOpenLead } from "@/lib/admin/leads";
import { leadKind } from "@/components/admin/LeadKind";
import { dublinDay, fmtDateTime, fmtDay, fmtTime } from "@/lib/admin/format";
import { adminCars } from "@/lib/admin/stock-admin";
import { askedCar } from "@/lib/leads/journey";
import { forSale } from "@/lib/stock/types";
import { assignDriveAction } from "../actions";
import { ContactButtons } from "@/components/admin/ContactButtons";
import { ContactBar } from "@/components/admin/ContactBar";

export const metadata = { title: "Test drive" };

const when = (t: number) => `${fmtDay(dublinDay(t))}, ${fmtTime(t)}`;

// One booking: who, which car, when; its next step and who takes them out (each with Undo); and moving it to another free time.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await drivesStore.get(id);
  if (!d) notFound();
  const [cars, drives, settings, { hours }, me, leads, customers] = await Promise.all([adminCars(), drivesStore.list(), getSettings(), dealerProfile(), currentMember(), leadsStore.list(), customersStore.list()]);
  // Their lead and customer: by the ids the booking keeps, else by its email or phone. Never a warranty request or spam: not about a drive.
  const lead = linked(d.leadId, d, leads.filter((l) => l.type !== "warranty" && l.status !== "spam"));
  const customer = linked(d.customerId, d, customers);
  const car = askedCar(cars, d.carSlug); // by its id: an edit to the make, model or year gives the car a new slug
  const open = isOpenDrive(d);
  const team = salesTeam(settings.team);
  return (
    <>
      <PageHeader title={d.name} text={`${d.carTitle}, ${fmtDateTime(d.startsAt)}`} back={{ href: "/test-drives", label: "Test drives" }} actions={<ContactBar bar={<ContactButtons phone={d.phone} email={d.phone ? undefined : d.email || undefined} />}><ContactButtons phone={d.phone} email={d.email || undefined} /></ContactBar>} />
      <div className="grid grid-cols-1 gap-6 wide:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Read first; Change time opens the free times in the house dialog (#141). */}
          <Panel title="The booking" action={open ? <MoveDrive id={d.id} carSlug={d.carSlug} startsAt={d.startsAt} slots={{ ...slotData(drives, hours, d.id), windowMin: settings.driveSlotMinutes }} /> : undefined}>
            <Facts
              items={[
                ["When", when(d.startsAt)],
                ["Car", car ? <span key="c" className="flex flex-wrap items-center gap-2"><Link href={`/stock/${car.id}`} className="font-medium text-accent-text hover:underline">{d.carTitle}</Link>{open && !forSale(car) && <Badge tone="warn">No longer for sale</Badge>}</span> : d.carTitle],
                // Plain text: Call and Email are the buttons below.
                ["Phone", d.phone],
                ["Email", d.email ? <span key="e" className="[overflow-wrap:anywhere]">{d.email}</span> : "Not given"],
                ...(d.notes ? [["Notes", d.notes] as const] : []),
                ...(d.outcome || d.outcomeNote ? [["How it went", [d.outcome && DRIVE_OUTCOME_LABELS[d.outcome], d.outcomeNote].filter(Boolean).join(". ")] as const] : []),
                ...(lead ? [["Lead", <Link key="l" href={`/leads/${lead.id}`} className="font-medium text-accent-text hover:underline">{leadKind(lead.type, lead.topic).label}, {fmtDay(dublinDay(lead.createdAt), "day")} {fmtDay(dublinDay(lead.createdAt), "month")}</Link>] as const] : []),
                ...(customer ? [["Customer", <Link key="c" href={`/customers/${customer.id}`} className="font-medium text-accent-text hover:underline">{customer.name}</Link>] as const] : []),
                ["Booked", fmtDateTime(d.createdAt)],
              ] as const}
            />
          </Panel>
        </div>
        <div className="flex min-w-0 flex-col gap-6 narrow:order-first">
          <Panel title="Status" action={<DriveStatusBadge status={d.status} />}>
            {/* The steps due now, or Rebook once it is over. A confirmed drive still to come has none: Cancel only. */}
            <DriveSteps drive={d} page team={team} me={me.name} lead={lead !== undefined && isOpenLead(lead)} />
            <div className="flex flex-col gap-1">
              <label htmlFor="salesperson" className="text-meta text-text-2">Salesperson</label>
              <PersonPicker id="salesperson" label="Salesperson" team={team} value={d.assignedTo} me={me.name} action={assignDriveAction.bind(null, d.id)} />
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
