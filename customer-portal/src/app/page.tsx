"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  Download,
  FileText,
  Headset,
  LayoutDashboard,
  Mail,
  MapPin,
  MessageSquareText,
  Pencil,
  Phone,
  Save,
  Send,
  UserRound,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type DashboardPage = "Overview" | "My Bookings" | "Invoices" | "Support" | "My Profile";

type NavigationItem = {
  label: DashboardPage;
  icon: LucideIcon;
};

type Booking = {
  property: string;
  location: string;
  reference: string;
  date: string;
  amount: string;
  status: "Confirmed" | "In progress" | "Action needed";
  initials: string;
  color: string;
};

type Invoice = {
  number: string;
  date: string;
  amount: string;
  status: "Paid" | "Pending" | "Overdue";
};

type CustomerProfile = {
  name: string;
  email: string;
  phone: string;
  address: string;
};

const navigation: NavigationItem[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "My Bookings", icon: Building2 },
  { label: "Invoices", icon: FileText },
  { label: "Support", icon: Headset },
  { label: "My Profile", icon: UserRound },
];

const bookings: Booking[] = [
  {
    property: "The Willow Residences",
    location: "Whitefield, Bengaluru",
    reference: "EH-2025-0842",
    date: "18 Mar 2025",
    amount: "₹25,000",
    status: "Confirmed",
    initials: "WR",
    color: "bg-[#e9eee7] text-[#527253]",
  },
  {
    property: "Marina One, Apartment 1204",
    location: "Thane West, Mumbai",
    reference: "EH-2025-0716",
    date: "02 Mar 2025",
    amount: "₹18,500",
    status: "In progress",
    initials: "MO",
    color: "bg-[#f3ece4] text-[#a1744f]",
  },
  {
    property: "Cedar Park Villa",
    location: "Sarjapur Road, Bengaluru",
    reference: "EH-2025-0631",
    date: "21 Feb 2025",
    amount: "₹32,000",
    status: "Action needed",
    initials: "CP",
    color: "bg-[#e9edf4] text-[#667a9a]",
  },
];

const invoices: Invoice[] = [
  { number: "INV-2084", date: "18 Mar 2025", amount: "₹25,000", status: "Pending" },
  { number: "INV-1972", date: "04 Mar 2025", amount: "₹18,500", status: "Paid" },
  { number: "INV-1846", date: "21 Feb 2025", amount: "₹32,000", status: "Overdue" },
];

const initialProfile: CustomerProfile = {
  name: "Rahul",
  email: "rahul.demo@example.com",
  phone: "+91 98765 43210",
  address: "Whitefield, Bengaluru",
};

const activities = [
  {
    icon: Check,
    tone: "bg-[#eaf4ed] text-[#3d7954]",
    title: "Booking confirmed",
    detail: "The Willow Residences · EH-2025-0842",
    time: "Today, 10:42 AM",
  },
  {
    icon: FileText,
    tone: "bg-[#f2eefb] text-[#7963a9]",
    title: "New invoice available",
    detail: "Invoice #INV-2084 · ₹25,000.00",
    time: "Yesterday, 4:18 PM",
  },
  {
    icon: CalendarDays,
    tone: "bg-[#edf2f8] text-[#5d7597]",
    title: "Site visit scheduled",
    detail: "Marina One · 22 Mar 2025, 11:00 AM",
    time: "18 Mar 2025",
  },
];

function MetricCard({
  label,
  value,
  note,
  icon: Icon,
  accent,
  trend,
  id,
}: {
  label: string;
  value: string;
  note: string;
  icon: LucideIcon;
  accent: string;
  trend?: "up" | "down";
  id?: string;
}) {
  return (
    <article
      id={id}
      className="rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-[#68736d]">{label}</p>
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${accent}`}>
          <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
        </span>
      </div>
      <p className="mt-4 text-[1.8rem] font-semibold tracking-[-0.045em] text-[#17231d]">
        {value}
      </p>
      <div className="mt-2 flex items-center gap-1.5 text-xs text-[#77817b]">
        {trend && (
          <span
            className={`inline-flex items-center gap-0.5 font-semibold ${
              trend === "up" ? "text-[#43815a]" : "text-[#b07749]"
            }`}
          >
            {trend === "up" ? (
              <ArrowUpRight aria-hidden="true" size={14} />
            ) : (
              <ArrowDownRight aria-hidden="true" size={14} />
            )}
            {trend === "up" ? "+1" : "-1"}
          </span>
        )}
        <span>{note}</span>
      </div>
    </article>
  );
}

function StatusBadge({ status }: { status: Booking["status"] | Invoice["status"] }) {
  const styles: Record<Booking["status"] | Invoice["status"], string> = {
    Confirmed: "bg-[#edf6ef] text-[#3d7954]",
    "In progress": "bg-[#f0f3f8] text-[#5b7090]",
    "Action needed": "bg-[#fff4e8] text-[#a56a2e]",
    Paid: "bg-[#edf6ef] text-[#3d7954]",
    Pending: "bg-[#fff4e8] text-[#a56a2e]",
    Overdue: "bg-[#fceeee] text-[#a84f4f]",
  };

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${styles[status]}`}
    >
      <span className="mr-1.5 size-1.5 rounded-full bg-current" aria-hidden="true" />
      {status}
    </span>
  );
}

export default function Home() {
  const [selectedPage, setSelectedPage] = useState<DashboardPage>("Overview");
  const [supportSubject, setSupportSubject] = useState("");
  const [supportCategory, setSupportCategory] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [supportSubmitted, setSupportSubmitted] = useState(false);
  const [profile, setProfile] = useState(initialProfile);
  const [profileDraft, setProfileDraft] = useState(initialProfile);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState("");

  useEffect(() => {
    document.title = `EstateHub | ${selectedPage}`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [selectedPage]);

  function submitSupportRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSupportSubmitted(true);
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfile(profileDraft);
    setEditingProfile(false);
    setProfileSaved(true);
  }

  return (
    <div className="min-h-screen bg-[#f7f8f6] text-[#17231d]">
      <div className="mx-auto flex min-h-screen max-w-[1600px] flex-col md:flex-row">
        <aside className="flex shrink-0 flex-col bg-[#14251f] text-white md:min-h-screen md:w-[248px]">
          <div className="flex items-center justify-between px-5 py-5 md:px-7 md:py-7">
            <button
              type="button"
              onClick={() => setSelectedPage("Overview")}
              className="flex items-center gap-3"
              aria-label="EstateHub overview"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-[#a7c7a8] text-[#14251f]">
                <Building2 aria-hidden="true" size={19} strokeWidth={2} />
              </span>
              <span className="text-[17px] font-semibold tracking-[-0.03em]">
                Estate<span className="text-[#a7c7a8]">Hub</span>
              </span>
            </button>
            <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-medium tracking-wide text-[#c5d5c9] md:hidden">
              DEMO ACCOUNT
            </span>
          </div>

          <div className="hidden px-7 pb-5 md:block">
            <p className="text-[10px] font-semibold uppercase tracking-[0.17em] text-[#879a8e]">
              Customer portal
            </p>
          </div>

          <nav aria-label="Main navigation" className="px-3 pb-3 md:px-4 md:pt-3">
            <ul className="flex gap-1 overflow-x-auto md:flex-col md:gap-1.5">
              {navigation.map(({ label, icon: Icon }) => (
                <li key={label} className="shrink-0">
                  <button
                    type="button"
                    aria-current={selectedPage === label ? "page" : undefined}
                    onClick={() => setSelectedPage(label)}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors md:px-3.5 ${
                      selectedPage === label
                        ? "bg-white/10 text-white shadow-[inset_2px_0_0_#a7c7a8]"
                        : "text-[#aebdb3] hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <Icon aria-hidden="true" size={17} strokeWidth={1.8} />
                    <span>{label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-auto hidden px-4 pb-5 md:block">
            <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="mb-3 flex size-8 items-center justify-center rounded-full bg-[#31483c] text-[#c5d5c9]">
                <Headset aria-hidden="true" size={16} />
              </div>
              <p className="text-sm font-medium text-white">Need a hand?</p>
              <p className="mt-1 text-xs leading-5 text-[#aebdb3]">
                Our support team is here to help.
              </p>
              <button
                type="button"
                onClick={() => setSelectedPage("Support")}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#b8d2ba] hover:text-white"
              >
                Get in touch <ChevronRight aria-hidden="true" size={14} />
              </button>
            </div>
            <p className="mt-4 px-2 text-[10px] text-[#829389]">
              EstateHub customer portal · Sample data
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <header className="flex h-[76px] items-center justify-between border-b border-[#e9ece8] bg-white px-5 sm:px-8 lg:px-10">
            <div>
              <p className="text-xs text-[#859089]">Customer portal</p>
              <h1 className="mt-0.5 text-[15px] font-semibold tracking-[-0.02em] text-[#243129]">
                {selectedPage}
              </h1>
            </div>
            <div className="flex items-center gap-3 sm:gap-5">
              <button
                type="button"
                onClick={() => setSelectedPage("Overview")}
                aria-label="Go to overview and recent activity"
                className="relative grid size-10 place-items-center rounded-full text-[#647168] transition-colors hover:bg-[#f4f6f3]"
              >
                <Bell aria-hidden="true" size={19} strokeWidth={1.8} />
                <span className="absolute right-[9px] top-[8px] size-2 rounded-full border-2 border-white bg-[#5b9a6d]" />
              </button>
              <span className="h-8 w-px bg-[#e9ece8]" aria-hidden="true" />
              <div className="flex items-center gap-2.5">
                <span
                  role="img"
                  aria-label="Rahul, demo customer"
                  className="grid size-9 place-items-center rounded-full bg-[#e9eee7] text-xs font-semibold text-[#4c6a51]"
                >
                  R
                </span>
                <div className="hidden sm:block">
                  <p className="text-xs font-semibold text-[#26342b]">Rahul</p>
                  <p className="mt-0.5 text-[10px] text-[#87918b]">Demo customer</p>
                </div>
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1320px] px-5 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
            {selectedPage === "Overview" && (
              <>
            <section id="overview" aria-labelledby="welcome-heading">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-[#e4e9e2] bg-white px-2.5 py-1 text-[10px] font-medium tracking-wide text-[#64746a]">
                    <span className="size-1.5 rounded-full bg-[#6aa579]" aria-hidden="true" />
                    SAMPLE CUSTOMER DASHBOARD
                  </div>
                  <h2
                    id="welcome-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[32px]"
                  >
                    Welcome back, Rahul!
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Here&apos;s what&apos;s happening with your properties.
                  </p>
                </div>
                <p className="flex items-center gap-2 text-xs text-[#7b867f]">
                  <CalendarDays aria-hidden="true" size={15} />
                  Tuesday, 18 March 2025
                </p>
              </div>
            </section>

            <section
              aria-label="Sample account summary"
              className="mt-7 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
            >
              <MetricCard
                label="Total Bookings"
                value="08"
                note="Across all properties"
                icon={Building2}
                accent="bg-[#eef3ed] text-[#55765a]"
                trend="up"
              />
              <MetricCard
                label="Active Bookings"
                value="03"
                note="Currently in progress"
                icon={CalendarDays}
                accent="bg-[#eff2f8] text-[#64799a]"
                trend="up"
              />
              <MetricCard
                id="invoices"
                label="Pending Payments"
                value="₹25,000"
                note="1 invoice due 25 Mar"
                icon={CircleDollarSign}
                accent="bg-[#f8f1e9] text-[#a57b4d]"
              />
              <MetricCard
                label="Support Requests"
                value="01"
                note="No urgent requests"
                icon={MessageSquareText}
                accent="bg-[#f2eef8] text-[#806b9f]"
                trend="down"
              />
            </section>

            <div className="mt-7 grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(310px,0.9fr)]">
              <section
                id="bookings"
                aria-labelledby="bookings-heading"
                className="min-w-0 overflow-hidden rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]"
              >
                <div className="flex items-center justify-between px-5 py-5 sm:px-6">
                  <div>
                    <h2 id="bookings-heading" className="text-[15px] font-semibold text-[#233128]">
                      Recent bookings
                    </h2>
                    <p className="mt-1 text-xs text-[#87918b]">Your latest property activity</p>
                  </div>
                  <span className="rounded-full bg-[#f2f5f1] px-2.5 py-1 text-[10px] font-medium text-[#64746a]">
                    3 sample bookings
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[660px] border-collapse text-left">
                    <thead>
                      <tr className="border-y border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                        <th scope="col" className="px-6 py-3 font-semibold">Property</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Booking reference</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                        <th scope="col" className="px-6 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f2f0]">
                      {bookings.map((booking) => (
                        <tr key={booking.reference} className="transition-colors hover:bg-[#fcfdfc]">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <span
                                aria-hidden="true"
                                className={`grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-semibold ${booking.color}`}
                              >
                                {booking.initials}
                              </span>
                              <span>
                                <span className="block text-xs font-semibold text-[#2e3b33]">
                                  {booking.property}
                                </span>
                                <span className="mt-1 flex items-center gap-1 text-[10px] text-[#89938d]">
                                  <MapPin aria-hidden="true" size={11} />
                                  {booking.location}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-4 text-xs font-medium text-[#657169]">
                            {booking.reference}
                          </td>
                          <td className="px-4 py-4 text-xs text-[#657169]">{booking.date}</td>
                          <td className="px-6 py-4">
                            <StatusBadge status={booking.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-[#edf0ed] px-6 py-3">
                  <p className="text-[10px] text-[#909a94]">
                    Booking details shown are illustrative sample data.
                  </p>
                </div>
              </section>

              <section
                id="activity"
                aria-labelledby="activity-heading"
                className="rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]"
              >
                <div className="flex items-center justify-between px-5 py-5 sm:px-6">
                  <div>
                    <h2 id="activity-heading" className="text-[15px] font-semibold text-[#233128]">
                      Recent activity
                    </h2>
                    <p className="mt-1 text-xs text-[#87918b]">Updates from your account</p>
                  </div>
                  <span className="rounded-full bg-[#f2f5f1] px-2.5 py-1 text-[10px] font-medium text-[#64746a]">
                    Sample
                  </span>
                </div>
                <ol className="px-5 pb-2 sm:px-6">
                  {activities.map(({ icon: Icon, tone, title, detail, time }, index) => (
                    <li key={title} className="relative flex gap-3.5 pb-5 last:pb-4">
                      {index < activities.length - 1 && (
                        <span
                          aria-hidden="true"
                          className="absolute left-[17px] top-9 h-[calc(100%-25px)] w-px bg-[#e9ede9]"
                        />
                      )}
                      <span className={`relative z-10 grid size-[35px] shrink-0 place-items-center rounded-full ${tone}`}>
                        <Icon aria-hidden="true" size={15} strokeWidth={1.9} />
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <p className="text-xs font-semibold text-[#344139]">{title}</p>
                        <p className="mt-1 truncate text-[11px] text-[#77827b]">{detail}</p>
                        <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[#9aa29d]">
                          <Clock3 aria-hidden="true" size={11} />
                          {time}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mx-5 border-t border-[#edf0ed] py-3 sm:mx-6">
                  <p className="text-[10px] text-[#909a94]">
                    Activity feed is example content, not live account data.
                  </p>
                </div>
              </section>
            </div>

            <section
              id="support"
              aria-labelledby="support-heading"
              className="mt-5 grid gap-5 rounded-2xl border border-[#e4eae3] bg-[#edf3ed] p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-7 sm:py-6"
            >
              <div className="flex items-start gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-[#54775b] shadow-sm">
                  <Headset aria-hidden="true" size={20} strokeWidth={1.8} />
                </span>
                <div>
                  <h2 id="support-heading" className="text-sm font-semibold text-[#27382c]">
                    Here when you need us
                  </h2>
                  <p className="mt-1 max-w-lg text-xs leading-5 text-[#6f7d71]">
                    Questions about a booking or payment? Our customer care team is happy to help.
                    Sample support details are provided below.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <a
                  href="mailto:support@example.com?subject=EstateHub%20customer%20support"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                >
                  <Mail aria-hidden="true" size={15} />
                  Email support
                </a>
                <a
                  href="tel:+18005550142"
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#d6e0d6] bg-white px-4 text-xs font-semibold text-[#435c49] transition-colors hover:bg-[#f8fbf8]"
                >
                  <Phone aria-hidden="true" size={15} />
                  Call us
                </a>
              </div>
            </section>

            <footer className="mt-6 flex flex-col gap-1 pb-2 text-[10px] text-[#929b95] sm:flex-row sm:items-center sm:justify-between">
              <p>All customer, booking, payment, and activity details on this page are demo data.</p>
              <p>EstateHub · Customer portal preview</p>
            </footer>
              </>
            )}

            {selectedPage === "My Bookings" && (
              <section aria-labelledby="all-bookings-heading">
                <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                      SAMPLE BOOKING DATA
                    </p>
                    <h2
                      id="all-bookings-heading"
                      className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                    >
                      My bookings
                    </h2>
                    <p className="mt-1.5 text-sm text-[#77817b]">
                      Review the details and status of your property bookings.
                    </p>
                  </div>
                  <span className="text-xs text-[#87918b]">{bookings.length} demo bookings</span>
                </div>

                <div className="overflow-hidden rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                          <th scope="col" className="px-6 py-4 font-semibold">Property</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Booking date</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Amount</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Reference</th>
                          <th scope="col" className="px-6 py-4 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f2f0]">
                        {bookings.map((booking) => (
                          <tr key={booking.reference} className="transition-colors hover:bg-[#fcfdfc]">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <span
                                  aria-hidden="true"
                                  className={`grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-semibold ${booking.color}`}
                                >
                                  {booking.initials}
                                </span>
                                <span>
                                  <span className="block text-xs font-semibold text-[#2e3b33]">
                                    {booking.property}
                                  </span>
                                  <span className="mt-1 flex items-center gap-1 text-[10px] text-[#89938d]">
                                    <MapPin aria-hidden="true" size={11} />
                                    {booking.location}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{booking.date}</td>
                            <td className="px-4 py-4 text-xs font-medium text-[#46544a]">{booking.amount}</td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{booking.reference}</td>
                            <td className="px-6 py-4"><StatusBadge status={booking.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-[#edf0ed] px-6 py-3 text-[10px] text-[#909a94]">
                    Property, booking, amount, and date details are illustrative demo data.
                  </p>
                </div>
              </section>
            )}

            {selectedPage === "Invoices" && (
              <section aria-labelledby="invoices-heading">
                <div className="mb-6">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    SAMPLE BILLING DATA
                  </p>
                  <h2
                    id="invoices-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    Invoices
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    View sample invoices and payment statuses.
                  </p>
                </div>

                <div className="overflow-hidden rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                          <th scope="col" className="px-6 py-4 font-semibold">Invoice number</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Date</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Amount</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Payment status</th>
                          <th scope="col" className="px-6 py-4 font-semibold">Demo download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f2f0]">
                        {invoices.map((invoice) => (
                          <tr key={invoice.number} className="transition-colors hover:bg-[#fcfdfc]">
                            <td className="px-6 py-4 text-xs font-semibold text-[#344139]">
                              {invoice.number}
                            </td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{invoice.date}</td>
                            <td className="px-4 py-4 text-xs font-medium text-[#46544a]">{invoice.amount}</td>
                            <td className="px-4 py-4"><StatusBadge status={invoice.status} /></td>
                            <td className="px-6 py-4">
                              <a
                                href={`data:text/plain;charset=utf-8,${encodeURIComponent(
                                  `EstateHub DEMO invoice ${invoice.number}\nDate: ${invoice.date}\nAmount: ${invoice.amount}\nPayment status: ${invoice.status}\n\nSample only. This is not a real invoice.`,
                                )}`}
                                download={`${invoice.number}-demo.txt`}
                                onClick={() => setDownloadMessage(`Downloaded demo file for ${invoice.number}.`)}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#54775b] hover:text-[#315a3a]"
                              >
                                <Download aria-hidden="true" size={14} />
                                Download demo invoice
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-[#edf0ed] px-6 py-3">
                    <p className="text-[10px] text-[#909a94]">
                      These are sample records only. Download actions create a local demo text file; no billing service is contacted.
                    </p>
                    {downloadMessage && (
                      <p role="status" className="mt-2 text-xs font-medium text-[#3d7954]">
                        {downloadMessage}
                      </p>
                    )}
                  </div>
                </div>
              </section>
            )}

            {selectedPage === "Support" && (
              <section aria-labelledby="support-page-heading">
                <div className="mb-6">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    DEMO SUPPORT
                  </p>
                  <h2
                    id="support-page-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    How can we help?
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Send a sample support request. This form does not contact a support team.
                  </p>
                </div>

                <form
                  onSubmit={submitSupportRequest}
                  onChange={() => setSupportSubmitted(false)}
                  className="max-w-3xl rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7"
                >
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                      Subject
                      <input
                        required
                        maxLength={100}
                        value={supportSubject}
                        onChange={(event) => setSupportSubject(event.target.value)}
                        className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        placeholder="e.g. Question about my booking"
                      />
                    </label>
                    <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                      Category
                      <select
                        required
                        value={supportCategory}
                        onChange={(event) => setSupportCategory(event.target.value)}
                        className="h-11 rounded-xl border border-[#dfe5df] bg-white px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                      >
                        <option value="" disabled>Select a category</option>
                        <option value="booking">Booking</option>
                        <option value="payment">Payment</option>
                        <option value="property">Property details</option>
                        <option value="other">Other</option>
                      </select>
                    </label>
                  </div>
                  <label className="mt-5 grid gap-2 text-xs font-semibold text-[#435047]">
                    Message
                    <textarea
                      required
                      minLength={10}
                      maxLength={1000}
                      rows={5}
                      value={supportMessage}
                      onChange={(event) => setSupportMessage(event.target.value)}
                      className="resize-y rounded-xl border border-[#dfe5df] px-3 py-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                      placeholder="Tell us a little more (at least 10 characters)"
                    />
                  </label>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                    >
                      <Send aria-hidden="true" size={14} />
                      Submit demo request
                    </button>
                    <span className="text-[10px] text-[#909a94]">
                      Demo only · No request is sent or stored.
                    </span>
                  </div>
                  {supportSubmitted && (
                    <p role="status" className="mt-4 flex items-center gap-2 text-sm font-medium text-[#3d7954]">
                      <CheckCircle2 aria-hidden="true" size={17} />
                      Demo request submitted successfully. Nothing was sent to a server.
                    </p>
                  )}
                </form>
              </section>
            )}

            {selectedPage === "My Profile" && (
              <section aria-labelledby="profile-heading">
                <div className="mb-6">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    DEMO CUSTOMER PROFILE
                  </p>
                  <h2
                    id="profile-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    My profile
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Review or edit the sample customer details shown below.
                  </p>
                </div>

                <div className="max-w-3xl rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7">
                  <div className="mb-6 flex items-center gap-4 border-b border-[#edf0ed] pb-5">
                    <span className="grid size-12 place-items-center rounded-full bg-[#e9eee7] text-sm font-semibold text-[#4c6a51]">
                      {profile.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#26342b]">{profile.name}</p>
                      <p className="mt-1 text-xs text-[#87918b]">Demo customer profile</p>
                    </div>
                  </div>

                  {editingProfile ? (
                    <form onSubmit={submitProfile} className="grid gap-5 sm:grid-cols-2">
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Name
                        <input
                          required
                          value={profileDraft.name}
                          onChange={(event) =>
                            setProfileDraft({ ...profileDraft, name: event.target.value })
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        />
                      </label>
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Email
                        <input
                          type="email"
                          required
                          value={profileDraft.email}
                          onChange={(event) =>
                            setProfileDraft({ ...profileDraft, email: event.target.value })
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        />
                      </label>
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Phone
                        <input
                          type="tel"
                          required
                          value={profileDraft.phone}
                          onChange={(event) =>
                            setProfileDraft({ ...profileDraft, phone: event.target.value })
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        />
                      </label>
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Location
                        <input
                          required
                          value={profileDraft.address}
                          onChange={(event) =>
                            setProfileDraft({ ...profileDraft, address: event.target.value })
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2 sm:col-span-2">
                        <button
                          type="submit"
                          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                        >
                          <Save aria-hidden="true" size={14} />
                          Save demo profile
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProfileDraft(profile);
                            setEditingProfile(false);
                          }}
                          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#dfe5df] bg-white px-4 text-xs font-semibold text-[#536158] transition-colors hover:bg-[#f8faf8]"
                        >
                          <X aria-hidden="true" size={14} />
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid gap-5 sm:grid-cols-2">
                      {[
                        ["Name", profile.name],
                        ["Email", profile.email],
                        ["Phone", profile.phone],
                        ["Location", profile.address],
                      ].map(([label, value]) => (
                        <div key={label}>
                          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#89938d]">
                            {label}
                          </p>
                          <p className="mt-1.5 text-sm text-[#344139]">{value}</p>
                        </div>
                      ))}
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={() => {
                            setProfileDraft(profile);
                            setProfileSaved(false);
                            setEditingProfile(true);
                          }}
                          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                        >
                          <Pencil aria-hidden="true" size={14} />
                          Edit profile
                        </button>
                        {profileSaved && (
                          <p role="status" className="mt-3 flex items-center gap-2 text-sm font-medium text-[#3d7954]">
                            <CheckCircle2 aria-hidden="true" size={17} />
                            Demo profile saved in this page session only.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  <p className="mt-6 border-t border-[#edf0ed] pt-4 text-[10px] text-[#909a94]">
                    Demo only · Changes stay in this browser session and are not saved to an account or server.
                  </p>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
