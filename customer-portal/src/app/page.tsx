"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Download,
  FileText,
  Headset,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  MessageSquareText,
  Pencil,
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

type BookingStatus = "pending" | "confirmed" | "in_progress" | "completed" | "cancelled" | "rejected";

type Booking = {
  id: string;
  propertyName: string;
  propertyAddress: string;
  bookingDate: string;
  amountMinor: string;
  currency: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
};

type BookingLoadStatus = "idle" | "loading" | "loaded" | "error";

type InvoicePaymentStatus = "pending" | "paid" | "overdue" | "void";

type Invoice = {
  id: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  amountMinor: string;
  currency: string;
  paymentStatus: InvoicePaymentStatus;
  hasDocument: boolean;
};

type InvoiceLoadStatus = "idle" | "loading" | "loaded" | "error";
type InvoiceData = {
  customerId: string;
  invoices: Invoice[];
  status: "loaded" | "error";
  error: string;
};

type CustomerProfile = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  addressLine: string | null;
};

type AuthenticatedCustomer = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  addressLine?: string | null;
};

type ProfileDraft = {
  fullName: string;
  phone: string;
  addressLine: string;
};

type ProfileData = {
  customerId: string;
  profile: CustomerProfile | null;
  status: "loaded" | "error";
  error: string;
};

type SupportCategory = "booking" | "payment" | "property" | "other";
type SupportStatus = "open" | "in_progress" | "resolved";
type SupportAuthorType = "customer" | "staff";

type SupportRequest = {
  id: string;
  subject: string;
  category: SupportCategory;
  status: SupportStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  latestMessage: string | null;
};

type RecentActivity = {
  id: string;
  icon: LucideIcon;
  tone: string;
  title: string;
  detail: string;
  timestamp: string;
  formattedTimestamp: string;
};

type SupportRequestDetail = Omit<SupportRequest, "latestMessage">;

type SupportMessage = {
  id: string;
  authorType: SupportAuthorType;
  message: string;
  createdAt: string;
};

type SupportListData = {
  customerId: string;
  requests: SupportRequest[];
  status: "loaded" | "error";
  error: string;
};

type SupportDetailData = {
  customerId: string;
  requestId: string;
  request: SupportRequestDetail | null;
  messages: SupportMessage[];
  status: "loading" | "loaded" | "error";
  error: string;
};

type SupportFormValues = {
  subject: string;
  category: string;
  message: string;
};

type AuthMode = "login" | "register";
type AuthStatus = "checking" | "authenticated" | "unauthenticated" | "error";
type AuthFormValues = {
  fullName: string;
  email: string;
  password: string;
  phone: string;
};

const navigation: NavigationItem[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "My Bookings", icon: Building2 },
  { label: "Invoices", icon: FileText },
  { label: "Support", icon: Headset },
  { label: "My Profile", icon: UserRound },
];

const initialAuthForm: AuthFormValues = {
  fullName: "",
  email: "",
  password: "",
  phone: "",
};

const BOOKING_STATUSES: BookingStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "rejected",
];
const INVOICE_PAYMENT_STATUSES: InvoicePaymentStatus[] = [
  "pending",
  "paid",
  "overdue",
  "void",
];
const INVOICE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUPPORT_CATEGORIES: SupportCategory[] = ["booking", "payment", "property", "other"];
const SUPPORT_STATUSES: SupportStatus[] = ["open", "in_progress", "resolved"];
const SUPPORT_ID_PATTERN = INVOICE_ID_PATTERN;
const ACTIVE_BOOKING_STATUSES = new Set<BookingStatus>([
  "pending",
  "confirmed",
  "in_progress",
]);
const BOOKING_AVATAR_COLORS = [
  "bg-[#e9eee7] text-[#527253]",
  "bg-[#f3ece4] text-[#a1744f]",
  "bg-[#e9edf4] text-[#667a9a]",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function supportRequestDetailFromUnknown(value: unknown): SupportRequestDetail | undefined {
  if (!isRecord(value)) return undefined;
  const { id, subject, category, status, createdAt, updatedAt, resolvedAt } = value;
  if (
    typeof id !== "string" ||
    !SUPPORT_ID_PATTERN.test(id) ||
    typeof subject !== "string" ||
    typeof category !== "string" ||
    !SUPPORT_CATEGORIES.includes(category as SupportCategory) ||
    typeof status !== "string" ||
    !SUPPORT_STATUSES.includes(status as SupportStatus) ||
    typeof createdAt !== "string" ||
    typeof updatedAt !== "string" ||
    (resolvedAt !== null && typeof resolvedAt !== "string")
  ) {
    return undefined;
  }
  return {
    id,
    subject,
    category: category as SupportCategory,
    status: status as SupportStatus,
    createdAt,
    updatedAt,
    resolvedAt,
  };
}

function supportMessageFromUnknown(value: unknown): SupportMessage | undefined {
  if (!isRecord(value)) return undefined;
  const { id, authorType, message, createdAt } = value;
  if (
    typeof id !== "string" ||
    typeof authorType !== "string" ||
    !["customer", "staff"].includes(authorType) ||
    typeof message !== "string" ||
    typeof createdAt !== "string"
  ) {
    return undefined;
  }
  return { id, authorType: authorType as SupportAuthorType, message, createdAt };
}

function supportRequestsFromResponse(value: unknown): SupportRequest[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.requests)) return undefined;
  const requests: SupportRequest[] = [];

  for (const item of value.requests) {
    const request = supportRequestDetailFromUnknown(item);
    if (
      !request ||
      !isRecord(item) ||
      (item.latestMessage !== null && typeof item.latestMessage !== "string")
    ) {
      return undefined;
    }
    requests.push({ ...request, latestMessage: item.latestMessage });
  }
  return requests;
}

function supportDetailFromResponse(value: unknown): {
  request: SupportRequestDetail;
  messages: SupportMessage[];
} | undefined {
  if (!isRecord(value) || !Array.isArray(value.messages)) return undefined;
  const request = supportRequestDetailFromUnknown(value.request);
  if (!request) return undefined;
  const messages = value.messages.map(supportMessageFromUnknown);
  if (messages.some((message) => !message)) return undefined;
  return { request, messages: messages as SupportMessage[] };
}

function createdSupportFromResponse(value: unknown): {
  request: SupportRequestDetail;
  message: SupportMessage;
} | undefined {
  if (!isRecord(value)) return undefined;
  const request = supportRequestDetailFromUnknown(value.request);
  const message = supportMessageFromUnknown(value.message);
  if (!request || !message) return undefined;
  return { request, message };
}

function formatSupportTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function customerFromResponse(value: unknown): AuthenticatedCustomer | undefined {
  if (!isRecord(value) || !isRecord(value.customer)) return undefined;
  const { id, email, fullName, phone } = value.customer;
  if (
    typeof id !== "string" ||
    typeof email !== "string" ||
    typeof fullName !== "string" ||
    (phone !== null && typeof phone !== "string")
  ) {
    return undefined;
  }
  const parsedCustomer: AuthenticatedCustomer = {
    id,
    email,
    fullName,
    phone,
  };
  if ("addressLine" in value.customer) {
    const addressLine = value.customer.addressLine;
    if (addressLine !== null && typeof addressLine !== "string") return undefined;
    parsedCustomer.addressLine = addressLine;
  }
  return parsedCustomer;
}

function profileFromResponse(value: unknown): CustomerProfile | undefined {
  const parsedCustomer = customerFromResponse(value);
  if (
    !parsedCustomer ||
    typeof parsedCustomer.addressLine === "undefined"
  ) {
    return undefined;
  }
  return {
    id: parsedCustomer.id,
    fullName: parsedCustomer.fullName,
    email: parsedCustomer.email,
    phone: parsedCustomer.phone,
    addressLine: parsedCustomer.addressLine,
  };
}

function bookingsFromResponse(value: unknown): Booking[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.bookings)) return undefined;
  const bookings: Booking[] = [];

  for (const item of value.bookings) {
    if (!isRecord(item)) return undefined;
    const {
      id,
      propertyName,
      propertyAddress,
      bookingDate,
      amountMinor,
      currency,
      status,
      createdAt,
      updatedAt,
    } = item;
    if (
      typeof id !== "string" ||
      typeof propertyName !== "string" ||
      typeof propertyAddress !== "string" ||
      typeof bookingDate !== "string" ||
      typeof amountMinor !== "string" ||
      !/^\d+$/.test(amountMinor) ||
      typeof currency !== "string" ||
      !/^[A-Z]{3}$/.test(currency) ||
      typeof status !== "string" ||
      !BOOKING_STATUSES.includes(status as BookingStatus) ||
      typeof createdAt !== "string" ||
      typeof updatedAt !== "string"
    ) {
      return undefined;
    }

    bookings.push({
      id,
      propertyName,
      propertyAddress,
      bookingDate,
      amountMinor,
      currency,
      status: status as BookingStatus,
      createdAt,
      updatedAt,
    });
  }
  return bookings;
}

function invoicesFromResponse(value: unknown): Invoice[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.invoices)) return undefined;
  const invoices: Invoice[] = [];

  for (const item of value.invoices) {
    if (!isRecord(item)) return undefined;
    const {
      id,
      invoiceNumber,
      issueDate,
      dueDate,
      amountMinor,
      currency,
      paymentStatus,
      hasDocument,
    } = item;
    if (
      typeof id !== "string" ||
      typeof invoiceNumber !== "string" ||
      typeof issueDate !== "string" ||
      (dueDate !== null && typeof dueDate !== "string") ||
      typeof amountMinor !== "string" ||
      !/^\d+$/.test(amountMinor) ||
      typeof currency !== "string" ||
      !/^[A-Z]{3}$/.test(currency) ||
      typeof paymentStatus !== "string" ||
      !INVOICE_PAYMENT_STATUSES.includes(paymentStatus as InvoicePaymentStatus) ||
      typeof hasDocument !== "boolean"
    ) {
      return undefined;
    }

    invoices.push({
      id,
      invoiceNumber,
      issueDate,
      dueDate,
      amountMinor,
      currency,
      paymentStatus: paymentStatus as InvoicePaymentStatus,
      hasDocument,
    });
  }
  return invoices;
}

function unpaidInvoiceSummary(invoices: Invoice[]): { count: number; amount: string } {
  const unpaid = invoices.filter(
    (invoice) => invoice.paymentStatus === "pending" || invoice.paymentStatus === "overdue",
  );
  const totalsByCurrency = new Map<string, number>();
  for (const invoice of unpaid) {
    const minorAmount = Number(invoice.amountMinor);
    if (Number.isFinite(minorAmount)) {
      totalsByCurrency.set(
        invoice.currency,
        (totalsByCurrency.get(invoice.currency) ?? 0) + minorAmount,
      );
    }
  }

  const amount = Array.from(totalsByCurrency.entries())
    .map(([currency, totalMinor]) => formatInvoiceAmount(String(totalMinor), currency))
    .join(" · ");
  return {
    count: unpaid.length,
    amount: amount || "None due",
  };
}

function bookingStatusLabel(status: string): string {
  return status.replace("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatInvoiceAmount(amountMinor: string, currency: string): string {
  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    const amount = Number(amountMinor) / 10 ** fractionDigits;
    if (!Number.isFinite(amount)) return `${amountMinor} ${currency}`;
    return formatter.format(amount);
  } catch {
    return `${amountMinor} ${currency}`;
  }
}

function safeInvoiceFilename(contentDisposition: string | null, fallback: string): string {
  let filename: string | undefined;
  if (contentDisposition) {
    const encodedFilename = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
    if (encodedFilename) {
      try {
        filename = decodeURIComponent(encodedFilename.trim().replace(/^"|"$/g, ""));
      } catch {
        filename = undefined;
      }
    }
    if (!filename) {
      filename = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i)?.[1]
        ?? contentDisposition.match(/filename\s*=\s*([^;\s]+)/i)?.[1];
    }
  }

  const safeName = (filename ?? fallback)
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^A-Za-z0-9._-]/g, "_")
    .replace(/^\.+/, "");
  if (!safeName) return "invoice.pdf";
  return safeName.toLowerCase().endsWith(".pdf") ? safeName : `${safeName}.pdf`;
}

function formatBookingDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatBookingAmount(amountMinor: string, currency: string): string {
  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
    });
    const fractionDigits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    const amount = Number(amountMinor) / 10 ** fractionDigits;
    if (!Number.isFinite(amount)) return `${amountMinor} ${currency}`;
    return formatter.format(amount);
  } catch {
    return `${amountMinor} ${currency}`;
  }
}

function bookingInitials(propertyName: string): string {
  return propertyName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join("");
}

function authErrorMessage(payload: unknown, status: number): string {
  if (isRecord(payload) && typeof payload.error === "string") return payload.error;
  if (status === 401) return "Email or password is incorrect.";
  if (status === 409) return "An account with this email already exists.";
  if (status >= 500) return "Customer service is temporarily unavailable. Please try again.";
  return "We couldn't complete that request. Check your details and try again.";
}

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

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    Confirmed: "bg-[#edf6ef] text-[#3d7954]",
    "In progress": "bg-[#f0f3f8] text-[#5b7090]",
    "Action needed": "bg-[#fff4e8] text-[#a56a2e]",
    Pending: "bg-[#fff4e8] text-[#a56a2e]",
    "In Progress": "bg-[#f0f3f8] text-[#5b7090]",
    Completed: "bg-[#edf6ef] text-[#3d7954]",
    Cancelled: "bg-[#f1f2f1] text-[#707a73]",
    Rejected: "bg-[#fceeee] text-[#a84f4f]",
    Open: "bg-[#fff4e8] text-[#a56a2e]",
    Resolved: "bg-[#edf6ef] text-[#3d7954]",
    Paid: "bg-[#edf6ef] text-[#3d7954]",
    Overdue: "bg-[#fceeee] text-[#a84f4f]",
    Void: "bg-[#f1f2f1] text-[#707a73]",
  };
  const statusLabel = bookingStatusLabel(status);
  const style = styles[statusLabel] ?? styles[status] ?? "bg-[#f1f2f1] text-[#707a73]";

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ${style}`}
    >
      <span className="mr-1.5 size-1.5 rounded-full bg-current" aria-hidden="true" />
      {statusLabel}
    </span>
  );
}

export default function Home() {
  const [selectedPage, setSelectedPage] = useState<DashboardPage>("Overview");
  const [authStatus, setAuthStatus] = useState<AuthStatus>("checking");
  const [customer, setCustomer] = useState<AuthenticatedCustomer | null>(null);
  const [bookingData, setBookingData] = useState<{
    customerId: string;
    status: Exclude<BookingLoadStatus, "idle" | "loading">;
    bookings: Booking[];
    error: string;
  } | null>(null);
  const [bookingRetry, setBookingRetry] = useState(0);
  const [invoiceData, setInvoiceData] = useState<InvoiceData | null>(null);
  const [invoiceRetry, setInvoiceRetry] = useState(0);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const invoiceDownloadInFlight = useRef(new Set<string>());
  const [invoiceDownloadErrors, setInvoiceDownloadErrors] = useState<Record<string, string>>({});
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authForm, setAuthForm] = useState<AuthFormValues>(initialAuthForm);
  const [authPending, setAuthPending] = useState(false);
  const authRequestInFlight = useRef(false);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [authError, setAuthError] = useState("");
  const [authCheckError, setAuthCheckError] = useState("");
  const [authCheckAttempt, setAuthCheckAttempt] = useState(0);
  const [supportData, setSupportData] = useState<SupportListData | null>(null);
  const [supportRetry, setSupportRetry] = useState(0);
  const [supportDetailData, setSupportDetailData] = useState<SupportDetailData | null>(null);
  const [activeSupportRequestId, setActiveSupportRequestId] = useState<string | null>(null);
  const supportDetailRequestRef = useRef<string | null>(null);
  const [supportForm, setSupportForm] = useState<SupportFormValues>({
    subject: "",
    category: "",
    message: "",
  });
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const supportSubmitInFlight = useRef(false);
  const [supportFormError, setSupportFormError] = useState("");
  const [supportSubmitted, setSupportSubmitted] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySubmitting, setReplySubmitting] = useState(false);
  const replyInFlight = useRef(false);
  const [replyError, setReplyError] = useState("");
  const [replySubmitted, setReplySubmitted] = useState(false);
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [profileRetry, setProfileRetry] = useState(0);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>({
    fullName: "",
    phone: "",
    addressLine: "",
  });
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const profileRequestInFlight = useRef(false);
  const [profileSaveError, setProfileSaveError] = useState("");
  const authenticatedCustomerId =
    authStatus === "authenticated" ? customer?.id : undefined;
  const authenticatedCustomerIdRef = useRef<string | undefined>(authenticatedCustomerId);
  authenticatedCustomerIdRef.current = authenticatedCustomerId;

  function clearSupportState() {
    setSupportData(null);
    setSupportDetailData(null);
    setActiveSupportRequestId(null);
    supportDetailRequestRef.current = null;
    setSupportForm({ subject: "", category: "", message: "" });
    setSupportFormError("");
    setSupportSubmitted(false);
    setReplyDraft("");
    setReplyError("");
    setReplySubmitted(false);
  }

  useEffect(() => {
    const controller = new AbortController();

    async function checkCustomerSession() {
      setAuthStatus("checking");
      setAuthCheckError("");
      try {
        const response = await fetch("/api/customer/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (response.status === 401) {
          setBookingData(null);
          setProfileData(null);
          setInvoiceData(null);
          clearSupportState();
          setCustomer(null);
          setAuthStatus("unauthenticated");
          return;
        }

        const payload: unknown = await response.json().catch(() => undefined);
        if (!response.ok) {
          setAuthCheckError(authErrorMessage(payload, response.status));
          setAuthStatus("error");
          return;
        }

        const sessionCustomer = customerFromResponse(payload);
        const sessionProfile = profileFromResponse(payload);
        if (!sessionCustomer || !sessionProfile) {
          setAuthCheckError("Customer service returned an invalid account response.");
          setAuthStatus("error");
          return;
        }

        setCustomer(sessionCustomer);
        setBookingData(null);
        setProfileData({
          customerId: sessionProfile.id,
          profile: sessionProfile,
          status: "loaded",
          error: "",
        });
        setInvoiceData(null);
        clearSupportState();
        setAuthStatus("authenticated");
      } catch {
        if (controller.signal.aborted) return;
        setAuthCheckError("We couldn't check your account. Check your connection and try again.");
        setAuthStatus("error");
      }
    }

    void checkCustomerSession();
    return () => controller.abort();
  }, [authCheckAttempt]);

  useEffect(() => {
    const customerId = authenticatedCustomerId ?? "";
    if (authStatus !== "authenticated" || customerId.length === 0) return;

    const controller = new AbortController();

    async function loadBookings() {
      try {
        const response = await fetch("/api/customer/bookings", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          setBookingData(null);
          setProfileData(null);
          setInvoiceData(null);
          clearSupportState();
          setCustomer(null);
          setAuthStatus("unauthenticated");
          return;
        }

        const payload: unknown = await response.json().catch(() => undefined);
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setBookingData({
            customerId,
            status: "error",
            bookings: [],
            error: authErrorMessage(payload, response.status),
          });
          return;
        }

        const customerBookings = bookingsFromResponse(payload);
        if (!customerBookings) {
          setBookingData({
            customerId,
            status: "error",
            bookings: [],
            error: "Customer service returned invalid booking data.",
          });
          return;
        }

        setBookingData({
          customerId,
          status: "loaded",
          bookings: customerBookings,
          error: "",
        });
      } catch {
        if (controller.signal.aborted) return;
        setBookingData({
          customerId,
          status: "error",
          bookings: [],
          error: "We couldn't load your bookings. Check your connection and try again.",
        });
      }
    }

    void loadBookings();
    return () => controller.abort();
  }, [authStatus, bookingRetry, authenticatedCustomerId]);

  useEffect(() => {
    const customerId = authenticatedCustomerId ?? "";
    if (authStatus !== "authenticated" || customerId.length === 0) return;

    const controller = new AbortController();

    async function loadInvoices() {
      try {
        const response = await fetch("/api/customer/invoices", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        const payload: unknown = await response.json().catch(() => undefined);
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setInvoiceData({
            customerId,
            invoices: [],
            status: "error",
            error:
              response.status === 401
                ? "Your customer session has expired. Sign in again to view invoices."
                : authErrorMessage(payload, response.status),
          });
          return;
        }

        const customerInvoices = invoicesFromResponse(payload);
        if (!customerInvoices) {
          setInvoiceData({
            customerId,
            invoices: [],
            status: "error",
            error: "Customer service returned invalid invoice data.",
          });
          return;
        }

        setInvoiceData({
          customerId,
          invoices: customerInvoices,
          status: "loaded",
          error: "",
        });
      } catch {
        if (controller.signal.aborted) return;
        setInvoiceData({
          customerId,
          invoices: [],
          status: "error",
          error: "We couldn't load your invoices. Check your connection and try again.",
        });
      }
    }

    void loadInvoices();
    return () => controller.abort();
  }, [authStatus, authenticatedCustomerId, invoiceRetry]);

  useEffect(() => {
    const customerId = authenticatedCustomerId ?? "";
    if (authStatus !== "authenticated" || customerId.length === 0) return;

    const controller = new AbortController();

    async function loadSupportRequests() {
      try {
        const response = await fetch("/api/customer/support", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          setSupportData(null);
          setSupportDetailData(null);
          setActiveSupportRequestId(null);
          clearSupportState();
          setCustomer(null);
          setAuthStatus("unauthenticated");
          return;
        }

        const payload: unknown = await response.json().catch(() => undefined);
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setSupportData({
            customerId,
            requests: [],
            status: "error",
            error: authErrorMessage(payload, response.status),
          });
          return;
        }

        const requests = supportRequestsFromResponse(payload);
        if (!requests) {
          setSupportData({
            customerId,
            requests: [],
            status: "error",
            error: "Customer service returned invalid support request data.",
          });
          return;
        }
        setSupportData({ customerId, requests, status: "loaded", error: "" });
      } catch {
        if (controller.signal.aborted) return;
        setSupportData({
          customerId,
          requests: [],
          status: "error",
          error: "We couldn't load your support requests. Check your connection and try again.",
        });
      }
    }

    void loadSupportRequests();
    return () => controller.abort();
  }, [authStatus, authenticatedCustomerId, supportRetry]);

  useEffect(() => {
    const customerId = authenticatedCustomerId ?? "";
    if (authStatus !== "authenticated" || customerId.length === 0) return;
    if (profileData?.customerId === customerId) return;

    const controller = new AbortController();

    async function loadProfile() {
      try {
        const response = await fetch("/api/customer/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          setBookingData(null);
          setProfileData(null);
          setInvoiceData(null);
          clearSupportState();
          setCustomer(null);
          setAuthStatus("unauthenticated");
          return;
        }

        const payload: unknown = await response.json().catch(() => undefined);
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setProfileData({
            customerId,
            profile: null,
            status: "error",
            error: authErrorMessage(payload, response.status),
          });
          return;
        }

        const accountProfile = profileFromResponse(payload);
        if (!accountProfile || accountProfile.id !== customerId) {
          setProfileData({
            customerId,
            profile: null,
            status: "error",
            error: "Customer service returned invalid profile data.",
          });
          return;
        }

        setProfileData({
          customerId,
          profile: accountProfile,
          status: "loaded",
          error: "",
        });
        setCustomer(customerFromResponse(payload) ?? null);
      } catch {
        if (controller.signal.aborted) return;
        setProfileData({
          customerId,
          profile: null,
          status: "error",
          error: "We couldn't load your profile. Check your connection and try again.",
        });
      }
    }

    void loadProfile();
    return () => controller.abort();
  }, [authStatus, authenticatedCustomerId, profileData?.customerId, profileRetry]);

  const currentBookingData =
    authenticatedCustomerId && bookingData?.customerId === authenticatedCustomerId
      ? bookingData
      : null;
  const bookings =
    currentBookingData?.status === "loaded" ? currentBookingData.bookings : [];
  const bookingLoadStatus: BookingLoadStatus = !authenticatedCustomerId
    ? "idle"
    : currentBookingData?.status ?? "loading";
  const bookingError =
    currentBookingData?.status === "error" ? currentBookingData.error : "";
  const currentProfileData =
    authenticatedCustomerId && profileData?.customerId === authenticatedCustomerId
      ? profileData
      : null;
  const profile = currentProfileData?.profile ?? null;
  const profileLoadStatus = !authenticatedCustomerId
    ? "idle"
    : currentProfileData?.status ?? "loading";
  const profileError =
    currentProfileData?.status === "error" ? currentProfileData.error : "";
  const currentInvoiceData =
    authenticatedCustomerId && invoiceData?.customerId === authenticatedCustomerId
      ? invoiceData
      : null;
  const invoices =
    currentInvoiceData?.status === "loaded" ? currentInvoiceData.invoices : [];
  const invoiceLoadStatus: InvoiceLoadStatus = !authenticatedCustomerId
    ? "idle"
    : currentInvoiceData?.status ?? "loading";
  const invoiceError =
    currentInvoiceData?.status === "error" ? currentInvoiceData.error : "";
  const unpaidSummary = unpaidInvoiceSummary(invoices);
  const currentSupportData =
    authenticatedCustomerId && supportData?.customerId === authenticatedCustomerId
      ? supportData
      : null;
  const supportRequests = currentSupportData?.status === "loaded"
    ? currentSupportData.requests
    : [];
  const supportLoadStatus: InvoiceLoadStatus = !authenticatedCustomerId
    ? "idle"
    : currentSupportData?.status ?? "loading";
  const supportListError =
    currentSupportData?.status === "error" ? currentSupportData.error : "";
  const recentActivities: RecentActivity[] = [
    ...(bookingLoadStatus === "loaded"
      ? bookings.map((booking) => ({
          id: `booking-${booking.id}`,
          icon: Building2,
          tone: "bg-[#eaf4ed] text-[#3d7954]",
          title: "Booking",
          detail: `${booking.propertyName} · ${bookingStatusLabel(booking.status)}`,
          timestamp: booking.updatedAt,
          formattedTimestamp: formatSupportTimestamp(booking.updatedAt),
        }))
      : []),
    ...(invoiceLoadStatus === "loaded"
      ? invoices.map((invoice) => ({
          id: `invoice-${invoice.id}`,
          icon: FileText,
          tone: "bg-[#f2eefb] text-[#7963a9]",
          title: "Invoice",
          detail: `#${invoice.invoiceNumber} · ${formatInvoiceAmount(invoice.amountMinor, invoice.currency)}`,
          timestamp: invoice.issueDate,
          formattedTimestamp: formatBookingDate(invoice.issueDate),
        }))
      : []),
    ...(supportLoadStatus === "loaded"
      ? supportRequests.map((request) => ({
          id: `support-${request.id}`,
          icon: MessageSquareText,
          tone: "bg-[#edf2f8] text-[#5d7597]",
          title: "Support request",
          detail: `${request.subject} · ${bookingStatusLabel(request.status)}`,
          timestamp: request.updatedAt,
          formattedTimestamp: formatSupportTimestamp(request.updatedAt),
        }))
      : []),
  ]
    .sort((first, second) => Date.parse(second.timestamp) - Date.parse(first.timestamp))
    .slice(0, 5);
  const activityIsLoading = [
    bookingLoadStatus,
    invoiceLoadStatus,
    supportLoadStatus,
  ].some((status) => status === "idle" || status === "loading");
  const activityHasError = [
    bookingLoadStatus,
    invoiceLoadStatus,
    supportLoadStatus,
  ].some((status) => status === "error");
  const currentSupportDetail =
    authenticatedCustomerId &&
    supportDetailData?.customerId === authenticatedCustomerId &&
    supportDetailData.requestId === activeSupportRequestId
      ? supportDetailData
      : null;

  useEffect(() => {
    document.title =
      authStatus === "authenticated"
        ? `EstateHub | ${selectedPage}`
        : `EstateHub | ${authMode === "login" ? "Sign in" : "Create account"}`;
    if (authStatus === "authenticated") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [authMode, authStatus, selectedPage]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authPending || authRequestInFlight.current) return;

    setAuthError("");
    const fullName = authForm.fullName.trim();
    const email = authForm.email.trim();
    const phone = authForm.phone.trim();

    if (authMode === "register" && (fullName.length < 2 || fullName.length > 120)) {
      setAuthError("Enter your name using 2 to 120 characters.");
      return;
    }
    if (!email || email.length > 254) {
      setAuthError("Enter a valid email address.");
      return;
    }
    const passwordBytes = new TextEncoder().encode(authForm.password).byteLength;
    if (!authForm.password || passwordBytes > 72) {
      setAuthError("Password must be between 1 and 72 bytes.");
      return;
    }
    if (authMode === "register" && authForm.password.length < 12) {
      setAuthError("Choose a password with at least 12 characters.");
      return;
    }
    if (
      authMode === "register" &&
      phone &&
      (phone.length < 7 || phone.length > 40 || phone.replace(/\D/g, "").length < 7)
    ) {
      setAuthError("Enter a phone number with at least 7 digits, or leave it blank.");
      return;
    }

    const requestBody =
      authMode === "register"
        ? {
            fullName,
            email,
            password: authForm.password,
            ...(phone ? { phone } : {}),
          }
        : { email, password: authForm.password };

    authRequestInFlight.current = true;
    setAuthPending(true);
    try {
      const response = await fetch(`/api/customer/${authMode}`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const payload: unknown = await response.json().catch(() => undefined);
      if (!response.ok) {
        throw new Error(authErrorMessage(payload, response.status));
      }

      const signedInCustomer = customerFromResponse(payload);
      if (!signedInCustomer) {
        throw new Error("Customer service returned an invalid account response.");
      }

      setBookingData(null);
      setProfileData(null);
      setInvoiceData(null);
      clearSupportState();
      setCustomer(signedInCustomer);
      setAuthForm(initialAuthForm);
      setAuthStatus("authenticated");
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : "We couldn't sign you in. Please try again.",
      );
    } finally {
      authRequestInFlight.current = false;
      setAuthPending(false);
    }
  }

  function changeAuthMode(mode: AuthMode) {
    if (authPending || authRequestInFlight.current) return;
    setAuthMode(mode);
    setAuthError("");
    setAuthForm(initialAuthForm);
  }

  async function logout() {
    if (
      logoutPending ||
      profileRequestInFlight.current ||
      supportSubmitInFlight.current ||
      replyInFlight.current
    ) {
      return;
    }
    setLogoutPending(true);
    setLogoutError("");

    try {
      const response = await fetch("/api/session/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error("We couldn't sign you out. Please try again.");
      }

      setCustomer(null);
      setBookingData(null);
      setProfileData(null);
      setInvoiceData(null);
      clearSupportState();
      setAuthForm(initialAuthForm);
      setAuthMode("login");
      setAuthError("");
      setAuthStatus("unauthenticated");
    } catch (error) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "We couldn't sign you out. Please try again.",
      );
    } finally {
      setLogoutPending(false);
    }
  }

  function retryBookings() {
    setBookingData(null);
    setBookingRetry((retry) => retry + 1);
  }

  function retryProfile() {
    setProfileData(null);
    setProfileRetry((retry) => retry + 1);
    setProfileSaveError("");
  }

  function retryInvoices() {
    setInvoiceData(null);
    setInvoiceRetry((retry) => retry + 1);
  }

  function retrySupportRequests() {
    setSupportData(null);
    setSupportRetry((retry) => retry + 1);
  }

  async function downloadInvoice(invoice: Invoice) {
    if (invoiceDownloadInFlight.current.size > 0) return;
    if (!invoice.hasDocument) {
      setInvoiceDownloadErrors((errors) => ({
        ...errors,
        [invoice.id]: "The invoice document is not available yet.",
      }));
      return;
    }
    if (!INVOICE_ID_PATTERN.test(invoice.id)) {
      setInvoiceDownloadErrors((errors) => ({
        ...errors,
        [invoice.id]: "This invoice has an invalid document reference.",
      }));
      return;
    }

    invoiceDownloadInFlight.current.add(invoice.id);
    setDownloadingInvoiceId(invoice.id);
    setInvoiceDownloadErrors((errors) => {
      const updated = { ...errors };
      delete updated[invoice.id];
      return updated;
    });

    try {
      const response = await fetch(
        `/api/customer/invoices/${invoice.id}/download`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );
      if (response.status === 404) {
        setInvoiceDownloadErrors((errors) => ({
          ...errors,
          [invoice.id]: "The invoice document is not available yet. Please check back later.",
        }));
        return;
      }
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => undefined);
        setInvoiceDownloadErrors((errors) => ({
          ...errors,
          [invoice.id]:
            response.status === 401
              ? "Your customer session has expired. Sign in again to download invoices."
              : authErrorMessage(payload, response.status),
        }));
        return;
      }

      const contentType = response.headers
        .get("content-type")
        ?.split(";", 1)[0]
        .trim()
        .toLowerCase();
      if (contentType !== "application/pdf") {
        throw new Error("The invoice service did not return a PDF document.");
      }

      const pdf = await response.blob();
      const signature = new Uint8Array(await pdf.slice(0, 5).arrayBuffer());
      if (
        pdf.size < 5 ||
        new TextDecoder().decode(signature) !== "%PDF-"
      ) {
        throw new Error("The invoice service returned an invalid PDF document.");
      }

      const filename = safeInvoiceFilename(
        response.headers.get("content-disposition"),
        `${invoice.invoiceNumber}.pdf`,
      );
      const objectUrl = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      setInvoiceDownloadErrors((errors) => ({
        ...errors,
        [invoice.id]:
          error instanceof Error
            ? error.message
            : "We couldn't download this invoice. Please try again.",
      }));
    } finally {
      invoiceDownloadInFlight.current.delete(invoice.id);
      setDownloadingInvoiceId(null);
    }
  }

  async function openSupportRequest(requestId: string) {
    const customerId = authenticatedCustomerIdRef.current;
    if (!customerId || !SUPPORT_ID_PATTERN.test(requestId)) {
      setActiveSupportRequestId(requestId);
      supportDetailRequestRef.current = requestId;
      setSupportDetailData({
        customerId: customerId ?? "",
        requestId,
        request: null,
        messages: [],
        status: "error",
        error: "This support request could not be opened.",
      });
      return;
    }

    setActiveSupportRequestId(requestId);
    supportDetailRequestRef.current = requestId;
    setReplyError("");
    setReplySubmitted(false);
    setSupportDetailData({
      customerId,
      requestId,
      request: null,
      messages: [],
      status: "loading",
      error: "",
    });

    try {
      const response = await fetch(`/api/customer/support/${requestId}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (
        authenticatedCustomerIdRef.current !== customerId ||
        supportDetailRequestRef.current !== requestId
      ) {
        return;
      }

      if (response.status === 401) {
        clearSupportState();
        setCustomer(null);
        setAuthStatus("unauthenticated");
        return;
      }

      const payload: unknown = await response.json().catch(() => undefined);
      if (
        authenticatedCustomerIdRef.current !== customerId ||
        supportDetailRequestRef.current !== requestId
      ) {
        return;
      }
      if (!response.ok) {
        setSupportDetailData({
          customerId,
          requestId,
          request: null,
          messages: [],
          status: "error",
          error:
            response.status === 404
              ? "This support request is not available."
              : authErrorMessage(payload, response.status),
        });
        return;
      }

      const detail = supportDetailFromResponse(payload);
      if (!detail || detail.request.id !== requestId) {
        setSupportDetailData({
          customerId,
          requestId,
          request: null,
          messages: [],
          status: "error",
          error: "Customer service returned invalid support request data.",
        });
        return;
      }

      setSupportDetailData({
        customerId,
        requestId,
        request: detail.request,
        messages: detail.messages,
        status: "loaded",
        error: "",
      });
    } catch {
      if (
        authenticatedCustomerIdRef.current !== customerId ||
        supportDetailRequestRef.current !== requestId
      ) {
        return;
      }
      setSupportDetailData({
        customerId,
        requestId,
        request: null,
        messages: [],
        status: "error",
        error: "We couldn't open this request. Check your connection and try again.",
      });
    }
  }

  async function submitSupportRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (supportSubmitting || supportSubmitInFlight.current || !customer) return;

    setSupportFormError("");
    setSupportSubmitted(false);
    const subject = supportForm.subject.trim();
    const category = supportForm.category;
    const message = supportForm.message.trim();

    if (subject.length < 1 || subject.length > 200) {
      setSupportFormError("Subject must be between 1 and 200 characters.");
      return;
    }
    if (!SUPPORT_CATEGORIES.includes(category as SupportCategory)) {
      setSupportFormError("Choose a support category.");
      return;
    }
    if (message.length < 1 || message.length > 10000) {
      setSupportFormError("Message must be between 1 and 10,000 characters.");
      return;
    }

    const customerId = customer.id;
    supportSubmitInFlight.current = true;
    setSupportSubmitting(true);
    try {
      const response = await fetch("/api/customer/support", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, category, message }),
      });
      if (authenticatedCustomerIdRef.current !== customerId) return;

      if (response.status === 401) {
        clearSupportState();
        setCustomer(null);
        setAuthStatus("unauthenticated");
        return;
      }

      const payload: unknown = await response.json().catch(() => undefined);
      if (authenticatedCustomerIdRef.current !== customerId) return;
      if (!response.ok) {
        setSupportFormError(authErrorMessage(payload, response.status));
        return;
      }

      const created = createdSupportFromResponse(payload);
      if (!created || created.message.authorType !== "customer") {
        setSupportFormError("Customer service returned invalid support request data.");
        return;
      }

      const requestId = created.request.id;
      supportDetailRequestRef.current = requestId;
      setActiveSupportRequestId(requestId);
      setSupportDetailData({
        customerId,
        requestId,
        request: created.request,
        messages: [created.message],
        status: "loaded",
        error: "",
      });
      setSupportData((current) => {
        if (current?.customerId !== customerId || current.status !== "loaded") return current;
        const newRequest: SupportRequest = {
          ...created.request,
          latestMessage: created.message.message,
        };
        return {
          ...current,
          requests: [
            newRequest,
            ...current.requests.filter((request) => request.id !== requestId),
          ],
        };
      });
      setSupportForm({ subject: "", category: "", message: "" });
      setSupportSubmitted(true);
      setSupportRetry((retry) => retry + 1);
    } catch {
      if (authenticatedCustomerIdRef.current === customerId) {
        setSupportFormError("We couldn't submit your request. Check your connection and try again.");
      }
    } finally {
      supportSubmitInFlight.current = false;
      setSupportSubmitting(false);
    }
  }

  async function submitSupportReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customerId = customer?.id;
    const requestId = activeSupportRequestId;
    if (
      !customerId ||
      !requestId ||
      replySubmitting ||
      replyInFlight.current ||
      currentSupportDetail?.status !== "loaded"
    ) {
      return;
    }

    const message = replyDraft.trim();
    setReplyError("");
    setReplySubmitted(false);
    if (message.length < 1 || message.length > 10000) {
      setReplyError("Reply must be between 1 and 10,000 characters.");
      return;
    }

    replyInFlight.current = true;
    setReplySubmitting(true);
    try {
      const response = await fetch(`/api/customer/support/${requestId}/messages`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (
        authenticatedCustomerIdRef.current !== customerId ||
        supportDetailRequestRef.current !== requestId
      ) {
        return;
      }

      if (response.status === 401) {
        clearSupportState();
        setCustomer(null);
        setAuthStatus("unauthenticated");
        return;
      }

      const payload: unknown = await response.json().catch(() => undefined);
      if (
        authenticatedCustomerIdRef.current !== customerId ||
        supportDetailRequestRef.current !== requestId
      ) {
        return;
      }
      if (!response.ok) {
        setReplyError(
          response.status === 404
            ? "This support request is not available."
            : authErrorMessage(payload, response.status),
        );
        return;
      }

      const newMessage = isRecord(payload)
        ? supportMessageFromUnknown(payload.message)
        : undefined;
      if (!newMessage || newMessage.authorType !== "customer") {
        setReplyError("Customer service returned an invalid reply.");
        return;
      }

      setSupportDetailData((current) => {
        if (
          current?.customerId !== customerId ||
          current.requestId !== requestId ||
          current.status !== "loaded"
        ) {
          return current;
        }
        return { ...current, messages: [...current.messages, newMessage] };
      });
      setSupportData((current) => {
        if (current?.customerId !== customerId || current.status !== "loaded") return current;
        return {
          ...current,
          requests: current.requests.map((request) =>
            request.id === requestId
              ? { ...request, latestMessage: newMessage.message }
              : request,
          ),
        };
      });
      setReplyDraft("");
      setReplySubmitted(true);
      setSupportRetry((retry) => retry + 1);
    } catch {
      if (authenticatedCustomerIdRef.current === customerId) {
        setReplyError("We couldn't send your reply. Check your connection and try again.");
      }
    } finally {
      replyInFlight.current = false;
      setReplySubmitting(false);
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileSaving || profileRequestInFlight.current || !customer) return;

    setProfileSaveError("");
    setProfileSaved(false);
    const fullName = profileDraft.fullName.trim();
    const phone = profileDraft.phone.trim();
    const addressLine = profileDraft.addressLine.trim();

    if (fullName.length < 2 || fullName.length > 120) {
      setProfileSaveError("Name must be between 2 and 120 characters.");
      return;
    }
    if (
      phone &&
      (phone.length < 7 || phone.length > 40 || phone.replace(/\D/g, "").length < 7)
    ) {
      setProfileSaveError("Enter a phone number with at least 7 digits, or leave it blank.");
      return;
    }
    if (addressLine.length > 500) {
      setProfileSaveError("Address must be 500 characters or fewer.");
      return;
    }

    profileRequestInFlight.current = true;
    setProfileSaving(true);
    try {
      const response = await fetch("/api/customer/me", {
        method: "PATCH",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone: phone || null,
          addressLine: addressLine || null,
        }),
      });
      const payload: unknown = await response.json().catch(() => undefined);
      if (response.status === 401) {
        setProfileData(null);
        setBookingData(null);
        setInvoiceData(null);
        clearSupportState();
        setCustomer(null);
        setAuthStatus("unauthenticated");
        return;
      }
      if (!response.ok) {
        setProfileSaveError(authErrorMessage(payload, response.status));
        return;
      }

      const updatedProfile = profileFromResponse(payload);
      if (!updatedProfile || updatedProfile.id !== customer.id) {
        setProfileSaveError("Customer service returned invalid profile data.");
        return;
      }

      setProfileData({
        customerId: customer.id,
        profile: updatedProfile,
        status: "loaded",
        error: "",
      });
      setCustomer(customerFromResponse(payload) ?? customer);
      setProfileDraft({
        fullName: updatedProfile.fullName,
        phone: updatedProfile.phone ?? "",
        addressLine: updatedProfile.addressLine ?? "",
      });
      setEditingProfile(false);
      setProfileSaved(true);
    } catch {
      setProfileSaveError("We couldn't save your profile. Check your connection and try again.");
    } finally {
      profileRequestInFlight.current = false;
      setProfileSaving(false);
    }
  }

  if (authStatus !== "authenticated" || !customer) {
    const isRegistering = authMode === "register";

    return (
      <div className="min-h-screen bg-[#f7f8f6] text-[#17231d]">
        <div className="mx-auto flex min-h-screen max-w-[1600px]">
          <aside className="hidden w-[42%] shrink-0 flex-col justify-between bg-[#14251f] px-10 py-9 text-white lg:flex xl:px-14">
            <div className="flex items-center gap-3">
              <span className="grid size-10 place-items-center rounded-xl bg-[#a7c7a8] text-[#14251f]">
                <Building2 aria-hidden="true" size={20} strokeWidth={2} />
              </span>
              <span className="text-lg font-semibold tracking-[-0.03em]">
                Estate<span className="text-[#a7c7a8]">Hub</span>
              </span>
            </div>

            <div className="max-w-md">
              <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#c5d5c9]">
                <span className="size-1.5 rounded-full bg-[#a7c7a8]" aria-hidden="true" />
                Customer portal
              </p>
              <h1 className="text-4xl font-semibold leading-tight tracking-[-0.045em] xl:text-5xl">
                Your property journey, all in one place.
              </h1>
              <p className="mt-5 max-w-sm text-sm leading-6 text-[#b5c3b9]">
                Sign in to your customer account to continue to EstateHub.
              </p>
              <div className="mt-9 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#31483c] text-[#c5d5c9]">
                  <KeyRound aria-hidden="true" size={18} />
                </span>
                <div>
                  <p className="text-xs font-semibold text-white">Customer account access</p>
                  <p className="mt-1 text-[11px] leading-5 text-[#b5c3b9]">
                    Your sign-in session is handled by EstateHub.
                  </p>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[#829389]">EstateHub · Customer portal</p>
          </aside>

          <main className="flex min-w-0 flex-1 items-center justify-center px-5 py-8 sm:px-8 lg:px-12">
            <div className="w-full max-w-[460px]">
              <div className="mb-6 flex items-center justify-center gap-3 lg:hidden">
                <span className="grid size-9 place-items-center rounded-xl bg-[#14251f] text-[#a7c7a8]">
                  <Building2 aria-hidden="true" size={19} />
                </span>
                <span className="text-lg font-semibold tracking-[-0.03em] text-[#17231d]">
                  Estate<span className="text-[#54775b]">Hub</span>
                </span>
              </div>

              <section className="rounded-3xl border border-[#e7ebe6] bg-white p-6 shadow-[0_12px_42px_rgba(27,39,33,0.07)] sm:p-9">
                <div className="mb-7">
                  <span className="mb-5 grid size-11 place-items-center rounded-2xl bg-[#edf3ed] text-[#54775b]">
                    <UserRound aria-hidden="true" size={20} />
                  </span>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    EstateHub customer account
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#1b2921]">
                    {isRegistering ? "Create your account" : "Welcome back"}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[#77817b]">
                    {isRegistering
                      ? "Register to access your customer portal."
                      : "Sign in to continue to your customer portal."}
                  </p>
                </div>

                {authStatus === "checking" ? (
                  <div
                    role="status"
                    className="flex min-h-36 items-center justify-center gap-3 rounded-2xl bg-[#f7f9f6] text-sm text-[#68736d]"
                  >
                    <span
                      className="size-5 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                      aria-hidden="true"
                    />
                    Checking your customer session...
                  </div>
                ) : authStatus === "error" ? (
                  <div className="rounded-2xl border border-[#f1d8d5] bg-[#fff8f7] p-4">
                    <p role="alert" className="text-sm leading-6 text-[#9a4c46]">
                      {authCheckError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setAuthCheckAttempt((attempt) => attempt + 1)}
                      className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                    >
                      Try again
                    </button>
                  </div>
                ) : (
                  <>
                    <div
                      role="group"
                      aria-label="Choose sign-in or registration"
                      className="mb-6 grid grid-cols-2 rounded-xl bg-[#f3f5f2] p-1"
                    >
                      <button
                        type="button"
                        aria-pressed={!isRegistering}
                        disabled={authPending}
                        onClick={() => changeAuthMode("login")}
                        className={`min-h-10 rounded-lg text-xs font-semibold transition-colors ${
                          !isRegistering
                            ? "bg-white text-[#203b2c] shadow-sm"
                            : "text-[#77817b] hover:text-[#344139]"
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        Sign in
                      </button>
                      <button
                        type="button"
                        aria-pressed={isRegistering}
                        disabled={authPending}
                        onClick={() => changeAuthMode("register")}
                        className={`min-h-10 rounded-lg text-xs font-semibold transition-colors ${
                          isRegistering
                            ? "bg-white text-[#203b2c] shadow-sm"
                            : "text-[#77817b] hover:text-[#344139]"
                        } disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        Create account
                      </button>
                    </div>

                    <form
                      onSubmit={submitAuth}
                      onChange={() => setAuthError("")}
                      aria-busy={authPending}
                      className="grid gap-4"
                    >
                      {isRegistering && (
                        <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                          Full name
                          <input
                            required
                            autoComplete="name"
                            maxLength={120}
                            minLength={2}
                            value={authForm.fullName}
                            onChange={(event) =>
                              setAuthForm({ ...authForm, fullName: event.target.value })
                            }
                            className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            placeholder="Your full name"
                          />
                        </label>
                      )}

                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Email address
                        <span className="relative">
                          <Mail
                            aria-hidden="true"
                            size={16}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94a097]"
                          />
                          <input
                            required
                            type="email"
                            autoComplete="email"
                            maxLength={254}
                            value={authForm.email}
                            onChange={(event) =>
                              setAuthForm({ ...authForm, email: event.target.value })
                            }
                            className="h-11 w-full rounded-xl border border-[#dfe5df] pl-10 pr-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            placeholder="you@example.com"
                          />
                        </span>
                      </label>

                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Password
                        <span className="relative">
                          <KeyRound
                            aria-hidden="true"
                            size={16}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94a097]"
                          />
                          <input
                            required
                            type="password"
                            autoComplete={isRegistering ? "new-password" : "current-password"}
                            minLength={isRegistering ? 12 : undefined}
                            value={authForm.password}
                            onChange={(event) =>
                              setAuthForm({ ...authForm, password: event.target.value })
                            }
                            className="h-11 w-full rounded-xl border border-[#dfe5df] pl-10 pr-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            placeholder={isRegistering ? "At least 12 characters" : "Your password"}
                          />
                        </span>
                      </label>

                      {isRegistering && (
                        <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                          Phone <span className="font-normal text-[#89938d]">(optional)</span>
                          <input
                            type="tel"
                            autoComplete="tel"
                            maxLength={40}
                            value={authForm.phone}
                            onChange={(event) =>
                              setAuthForm({ ...authForm, phone: event.target.value })
                            }
                            className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            placeholder="Phone number"
                          />
                        </label>
                      )}

                      {authError && (
                        <p
                          id="auth-error"
                          role="alert"
                          className="rounded-xl border border-[#f1d8d5] bg-[#fff8f7] px-3.5 py-3 text-xs leading-5 text-[#9a4c46]"
                        >
                          {authError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={authPending}
                        className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#2f533c] disabled:cursor-not-allowed disabled:opacity-65"
                      >
                        {authPending && (
                          <span
                            className="size-4 animate-spin rounded-full border-2 border-white border-r-transparent"
                            aria-hidden="true"
                          />
                        )}
                        {authPending
                          ? isRegistering
                            ? "Creating account..."
                            : "Signing in..."
                          : isRegistering
                            ? "Create account"
                            : "Sign in"}
                      </button>
                    </form>

                    <p className="mt-5 text-center text-[10px] leading-5 text-[#929b95]">
                      Your session is managed by the EstateHub customer portal.
                    </p>
                  </>
                )}
              </section>
            </div>
          </main>
        </div>
      </div>
    );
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
                Submit a support request and our team will follow up.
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
              EstateHub customer portal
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
              </button>
              <span className="h-8 w-px bg-[#e9ece8]" aria-hidden="true" />
              <div className="flex items-center gap-2.5">
                <span
                  role="img"
                  aria-label={`${customer.fullName}, customer account`}
                  className="grid size-9 place-items-center rounded-full bg-[#e9eee7] text-xs font-semibold text-[#4c6a51]"
                >
                  {customer.fullName.trim().slice(0, 1).toUpperCase() || "C"}
                </span>
                <div className="hidden sm:block">
                  <p className="text-xs font-semibold text-[#26342b]">{customer.fullName}</p>
                  <p className="mt-0.5 text-[10px] text-[#87918b]">Customer account</p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                disabled={logoutPending || profileSaving || supportSubmitting || replySubmitting}
                aria-label={logoutPending ? "Signing out" : "Sign out"}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-[#dfe5df] px-3 text-xs font-semibold text-[#536158] transition-colors hover:bg-[#f8faf8] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {logoutPending ? (
                  <span
                    className="size-4 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                    aria-hidden="true"
                  />
                ) : (
                  <LogOut aria-hidden="true" size={15} />
                )}
                <span className="hidden sm:inline">
                  {logoutPending ? "Signing out..." : "Sign out"}
                </span>
              </button>
            </div>
          </header>

          {logoutError && (
            <p
              role="alert"
              className="mx-5 mt-4 rounded-xl border border-[#f1d8d5] bg-[#fff8f7] px-4 py-3 text-xs leading-5 text-[#9a4c46] sm:mx-8 lg:mx-10"
            >
              {logoutError}
            </p>
          )}

          <div className="mx-auto max-w-[1320px] px-5 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
            {selectedPage === "Overview" && (
              <>
            <section id="overview" aria-labelledby="welcome-heading">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <h2
                    id="welcome-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[32px]"
                  >
                    Welcome back, {customer.fullName}!
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Here&apos;s what&apos;s happening with your properties.
                  </p>
                </div>
              </div>
            </section>

            <section
              aria-label="Account summary with booking, invoice, and support request totals"
              className="mt-7 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
            >
              <MetricCard
                label="Total Bookings"
                value={bookingLoadStatus === "loaded" ? String(bookings.length).padStart(2, "0") : "—"}
                note={
                  bookingLoadStatus === "loading" || bookingLoadStatus === "idle"
                    ? "Loading your bookings"
                    : bookingLoadStatus === "error"
                      ? "Booking totals unavailable"
                      : "Across your properties"
                }
                icon={Building2}
                accent="bg-[#eef3ed] text-[#55765a]"
              />
              <MetricCard
                label="Active Bookings"
                value={
                  bookingLoadStatus === "loaded"
                    ? String(bookings.filter((booking) => ACTIVE_BOOKING_STATUSES.has(booking.status)).length).padStart(2, "0")
                    : "—"
                }
                note={
                  bookingLoadStatus === "loading" || bookingLoadStatus === "idle"
                    ? "Loading your bookings"
                    : bookingLoadStatus === "error"
                      ? "Booking totals unavailable"
                      : "Pending, confirmed, or in progress"
                }
                icon={CalendarDays}
                accent="bg-[#eff2f8] text-[#64799a]"
              />
              <MetricCard
                id="invoices"
                label="Pending Payments"
                value={
                  invoiceLoadStatus === "loaded"
                    ? unpaidSummary.amount
                    : "—"
                }
                note={
                  invoiceLoadStatus === "loaded"
                    ? `${unpaidSummary.count} ${unpaidSummary.count === 1 ? "unpaid invoice" : "unpaid invoices"}`
                    : invoiceLoadStatus === "error"
                      ? "Invoice totals unavailable"
                      : "Loading your invoices"
                }
                icon={CircleDollarSign}
                accent="bg-[#f8f1e9] text-[#a57b4d]"
              />
              <MetricCard
                label="Support Requests"
                value={supportLoadStatus === "loaded" ? String(supportRequests.length) : "—"}
                note={
                  supportLoadStatus === "loaded"
                    ? `${supportRequests.length} ${supportRequests.length === 1 ? "request" : "requests"} in your account`
                    : supportLoadStatus === "error"
                      ? "Support totals unavailable"
                      : "Loading your support requests"
                }
                icon={MessageSquareText}
                accent="bg-[#f2eef8] text-[#806b9f]"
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
                    <p className="mt-1 text-xs text-[#87918b]">Your latest account bookings</p>
                  </div>
                  <span className="rounded-full bg-[#f2f5f1] px-2.5 py-1 text-[10px] font-medium text-[#64746a]">
                    {bookingLoadStatus === "loaded"
                      ? `${bookings.length} ${bookings.length === 1 ? "booking" : "bookings"}`
                      : bookingLoadStatus === "loading" || bookingLoadStatus === "idle"
                        ? "Loading"
                        : bookingLoadStatus === "error"
                          ? "Unavailable"
                          : "No bookings"}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[660px] border-collapse text-left">
                    <thead>
                      <tr className="border-y border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                        <th scope="col" className="px-6 py-3 font-semibold">Property</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Booking ID</th>
                        <th scope="col" className="px-4 py-3 font-semibold">Date</th>
                        <th scope="col" className="px-6 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f2f0]">
                      {(bookingLoadStatus === "loading" || bookingLoadStatus === "idle") && (
                        <tr>
                          <td colSpan={4} className="px-6 py-8 text-center text-xs text-[#77817b]">
                            Loading your bookings...
                          </td>
                        </tr>
                      )}
                      {bookingLoadStatus === "error" && (
                        <tr>
                          <td colSpan={4} className="px-6 py-6 text-center">
                            <p role="alert" className="text-xs text-[#9a4c46]">{bookingError}</p>
                            <button
                              type="button"
                              onClick={retryBookings}
                              className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-[#dfe5df] px-3 text-xs font-semibold text-[#435c49] hover:bg-[#f8faf8]"
                            >
                              Retry
                            </button>
                          </td>
                        </tr>
                      )}
                      {bookingLoadStatus === "loaded" && bookings.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-6 py-8 text-center text-xs text-[#77817b]">
                            No bookings are associated with your customer account yet.
                          </td>
                        </tr>
                      )}
                      {bookingLoadStatus === "loaded" && bookings.slice(0, 3).map((booking, index) => (
                        <tr key={booking.id} className="transition-colors hover:bg-[#fcfdfc]">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <span
                                aria-hidden="true"
                                className={`grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-semibold ${BOOKING_AVATAR_COLORS[index % BOOKING_AVATAR_COLORS.length]}`}
                              >
                                {bookingInitials(booking.propertyName)}
                              </span>
                              <span>
                                <span className="block text-xs font-semibold text-[#2e3b33]">
                                  {booking.propertyName}
                                </span>
                                <span className="mt-1 flex items-center gap-1 text-[10px] text-[#89938d]">
                                  <MapPin aria-hidden="true" size={11} />
                                  {booking.propertyAddress}
                                </span>
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-4 text-xs font-medium text-[#657169]">
                            {booking.id}
                          </td>
                          <td className="px-4 py-4 text-xs text-[#657169]">{formatBookingDate(booking.bookingDate)}</td>
                          <td className="px-6 py-4">
                            <StatusBadge status={bookingStatusLabel(booking.status)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-[#edf0ed] px-6 py-3">
                  <p className="text-[10px] text-[#909a94]">
                    Booking details and totals are loaded for your authenticated customer account.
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
                    <p className="mt-1 text-xs text-[#87918b]">
                      Updates from your bookings, invoices, and support requests
                    </p>
                  </div>
                </div>
                {recentActivities.length > 0 ? (
                  <ol className="px-5 pb-2 sm:px-6">
                    {recentActivities.map(({ id, icon: Icon, tone, title, detail, timestamp, formattedTimestamp }, index) => (
                      <li key={id} className="relative flex gap-3.5 pb-5 last:pb-4">
                        {index < recentActivities.length - 1 && (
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
                          <time
                            dateTime={timestamp}
                            className="mt-1.5 block text-[10px] text-[#9aa29d]"
                          >
                            {formattedTimestamp}
                          </time>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p role="status" aria-live="polite" className="px-5 pb-6 text-xs text-[#77817b] sm:px-6">
                    {activityIsLoading
                      ? "Loading recent activity..."
                      : activityHasError
                        ? "Recent activity is unavailable right now."
                        : "No recent activity yet."}
                  </p>
                )}
                <div className="mx-5 border-t border-[#edf0ed] py-3 sm:mx-6">
                  <p className="text-[10px] text-[#909a94]">
                    Activity is based on the records linked to your customer account.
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
                    Need help with a booking, payment, or your account? Submit a support request and our team will follow up.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedPage("Support")}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                >
                  Submit a request
                  <ChevronRight aria-hidden="true" size={14} />
                </button>
              </div>
            </section>

            <footer className="mt-6 flex flex-col gap-1 pb-2 text-[10px] text-[#929b95] sm:flex-row sm:items-center sm:justify-between">
              <p>Your dashboard shows information linked to your customer account.</p>
              <p>EstateHub · Customer portal</p>
            </footer>
              </>
            )}

            {selectedPage === "My Bookings" && (
              <section aria-labelledby="all-bookings-heading">
                <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                      CUSTOMER ACCOUNT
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
                  <span className="text-xs text-[#87918b]">
                    {bookingLoadStatus === "loaded"
                      ? `${bookings.length} ${bookings.length === 1 ? "booking" : "bookings"}`
                      : bookingLoadStatus === "error"
                        ? "Bookings unavailable"
                        : "Loading bookings"}
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[740px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                          <th scope="col" className="px-6 py-4 font-semibold">Property</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Booking date</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Amount</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Booking ID</th>
                          <th scope="col" className="px-6 py-4 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f2f0]">
                        {(bookingLoadStatus === "idle" || bookingLoadStatus === "loading") && (
                          <tr>
                            <td colSpan={5} className="px-6 py-10 text-center text-xs text-[#77817b]">
                              Loading your bookings...
                            </td>
                          </tr>
                        )}
                        {bookingLoadStatus === "error" && (
                          <tr>
                            <td colSpan={5} className="px-6 py-8 text-center">
                              <p role="alert" className="text-xs text-[#9a4c46]">{bookingError}</p>
                              <button
                                type="button"
                                onClick={retryBookings}
                                className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-[#dfe5df] px-3 text-xs font-semibold text-[#435c49] hover:bg-[#f8faf8]"
                              >
                                Retry
                              </button>
                            </td>
                          </tr>
                        )}
                        {bookingLoadStatus === "loaded" && bookings.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-6 py-10 text-center text-xs text-[#77817b]">
                              No bookings are associated with your customer account yet.
                            </td>
                          </tr>
                        )}
                        {bookingLoadStatus === "loaded" && bookings.map((booking, index) => (
                          <tr key={booking.id} className="transition-colors hover:bg-[#fcfdfc]">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <span
                                  aria-hidden="true"
                                  className={`grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-semibold ${BOOKING_AVATAR_COLORS[index % BOOKING_AVATAR_COLORS.length]}`}
                                >
                                  {bookingInitials(booking.propertyName)}
                                </span>
                                <span>
                                  <span className="block text-xs font-semibold text-[#2e3b33]">
                                    {booking.propertyName}
                                  </span>
                                  <span className="mt-1 flex items-center gap-1 text-[10px] text-[#89938d]">
                                    <MapPin aria-hidden="true" size={11} />
                                    {booking.propertyAddress}
                                  </span>
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{formatBookingDate(booking.bookingDate)}</td>
                            <td className="px-4 py-4 text-xs font-medium text-[#46544a]">
                              {formatBookingAmount(booking.amountMinor, booking.currency)}
                            </td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{booking.id}</td>
                            <td className="px-6 py-4"><StatusBadge status={booking.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-[#edf0ed] px-6 py-3 text-[10px] text-[#909a94]">
                    These booking records are returned for your authenticated customer account.
                  </p>
                </div>
              </section>
            )}

            {selectedPage === "Invoices" && (
              <section aria-labelledby="invoices-heading">
                <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    CUSTOMER ACCOUNT
                  </p>
                  <h2
                    id="invoices-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    Invoices
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    View invoices and payment status for your customer account.
                  </p>
                  </div>
                  <span className="text-xs text-[#87918b]">
                    {invoiceLoadStatus === "loaded"
                      ? `${invoices.length} ${invoices.length === 1 ? "invoice" : "invoices"}`
                      : invoiceLoadStatus === "error"
                        ? "Invoices unavailable"
                        : "Loading invoices"}
                  </span>
                </div>

                <div className="overflow-hidden rounded-2xl border border-[#e9ece8] bg-white shadow-[0_2px_8px_rgba(27,39,33,0.025)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#edf0ed] bg-[#fafbfa] text-[10px] font-semibold uppercase tracking-[0.09em] text-[#8a948e]">
                          <th scope="col" className="px-6 py-4 font-semibold">Invoice number</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Issue date</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Due date</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Amount</th>
                          <th scope="col" className="px-4 py-4 font-semibold">Payment status</th>
                          <th scope="col" className="px-6 py-4 font-semibold">Document</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f2f0]">
                        {(invoiceLoadStatus === "idle" || invoiceLoadStatus === "loading") && (
                          <tr>
                            <td colSpan={6} className="px-6 py-10 text-center text-xs text-[#77817b]">
                              Loading your invoices...
                            </td>
                          </tr>
                        )}
                        {invoiceLoadStatus === "error" && (
                          <tr>
                            <td colSpan={6} className="px-6 py-8 text-center">
                              <p role="alert" className="text-xs text-[#9a4c46]">{invoiceError}</p>
                              <button
                                type="button"
                                onClick={retryInvoices}
                                className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-[#dfe5df] px-3 text-xs font-semibold text-[#435c49] hover:bg-[#f8faf8]"
                              >
                                Retry
                              </button>
                            </td>
                          </tr>
                        )}
                        {invoiceLoadStatus === "loaded" && invoices.length === 0 && (
                          <tr>
                            <td colSpan={6} className="px-6 py-10 text-center text-xs text-[#77817b]">
                              No invoices are associated with your customer account yet.
                            </td>
                          </tr>
                        )}
                        {invoiceLoadStatus === "loaded" && invoices.map((invoice) => (
                          <tr key={invoice.id} className="transition-colors hover:bg-[#fcfdfc]">
                            <td className="px-6 py-4 text-xs font-semibold text-[#344139]">
                              {invoice.invoiceNumber}
                            </td>
                            <td className="px-4 py-4 text-xs text-[#657169]">{formatBookingDate(invoice.issueDate)}</td>
                            <td className="px-4 py-4 text-xs text-[#657169]">
                              {invoice.dueDate ? formatBookingDate(invoice.dueDate) : "—"}
                            </td>
                            <td className="px-4 py-4 text-xs font-medium text-[#46544a]">
                              {formatInvoiceAmount(invoice.amountMinor, invoice.currency)}
                            </td>
                            <td className="px-4 py-4">
                              <StatusBadge status={invoice.paymentStatus} />
                            </td>
                            <td className="px-6 py-4">
                              {invoice.hasDocument ? (
                                <button
                                  type="button"
                                  disabled={downloadingInvoiceId !== null}
                                  onClick={() => void downloadInvoice(invoice)}
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#54775b] hover:text-[#315a3a] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {downloadingInvoiceId === invoice.id ? (
                                    <span
                                      className="size-3.5 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Download aria-hidden="true" size={14} />
                                  )}
                                  {downloadingInvoiceId === invoice.id ? "Downloading..." : "Download PDF"}
                                </button>
                              ) : (
                                <span className="text-xs text-[#89938d]">Document not available yet</span>
                              )}
                              {invoiceDownloadErrors[invoice.id] && (
                                <p role="alert" className="mt-2 max-w-[220px] text-[10px] leading-4 text-[#9a4c46]">
                                  {invoiceDownloadErrors[invoice.id]}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-[#edf0ed] px-6 py-3">
                    <p className="text-[10px] text-[#909a94]">
                      Invoice details are loaded for your authenticated customer account. PDF downloads require an available stored document.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {selectedPage === "Support" && (
              <section aria-labelledby="support-page-heading">
                <div className="mb-6">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    CUSTOMER SUPPORT
                  </p>
                  <h2
                    id="support-page-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    Support requests
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Create a request or follow up on a conversation with our support team.
                  </p>
                </div>

                <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                  <form
                    onSubmit={submitSupportRequest}
                    onChange={() => {
                      setSupportSubmitted(false);
                      setSupportFormError("");
                    }}
                    className="rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7"
                  >
                    <h3 className="text-base font-semibold text-[#26342b]">Create a request</h3>
                    <p className="mt-1 text-xs leading-5 text-[#87918b]">
                      Our team will respond in this conversation.
                    </p>
                    <div className="mt-5 grid gap-4">
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Subject
                        <input
                          required
                          maxLength={200}
                          value={supportForm.subject}
                          onChange={(event) =>
                            setSupportForm((current) => ({ ...current, subject: event.target.value }))
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                          placeholder="e.g. Question about my booking"
                        />
                      </label>
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Category
                        <select
                          required
                          value={supportForm.category}
                          onChange={(event) =>
                            setSupportForm((current) => ({ ...current, category: event.target.value }))
                          }
                          className="h-11 rounded-xl border border-[#dfe5df] bg-white px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                        >
                          <option value="" disabled>Select a category</option>
                          <option value="booking">Booking</option>
                          <option value="payment">Payment</option>
                          <option value="property">Property details</option>
                          <option value="other">Other</option>
                        </select>
                      </label>
                      <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                        Message
                        <textarea
                          required
                          maxLength={10000}
                          rows={5}
                          value={supportForm.message}
                          onChange={(event) =>
                            setSupportForm((current) => ({ ...current, message: event.target.value }))
                          }
                          className="resize-y rounded-xl border border-[#dfe5df] px-3 py-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                          placeholder="Tell us how we can help"
                        />
                      </label>
                    </div>
                    <div className="mt-5 flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={supportSubmitting || logoutPending}
                        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {supportSubmitting ? (
                          <span
                            className="size-3.5 animate-spin rounded-full border-2 border-white border-r-transparent"
                            aria-hidden="true"
                          />
                        ) : (
                          <Send aria-hidden="true" size={14} />
                        )}
                        {supportSubmitting ? "Sending..." : "Send request"}
                      </button>
                      <span className="text-[10px] text-[#909a94]">Subject up to 200 characters · Message up to 10,000</span>
                    </div>
                    {supportFormError && (
                      <p role="alert" className="mt-4 text-sm leading-6 text-[#9a4c46]">{supportFormError}</p>
                    )}
                    {supportSubmitted && (
                      <p role="status" className="mt-4 flex items-center gap-2 text-sm font-medium text-[#3d7954]">
                        <CheckCircle2 aria-hidden="true" size={17} />
                        Your support request was created.
                      </p>
                    )}
                  </form>

                  <div className="rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7">
                    <div className="mb-5 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-[#26342b]">Your requests</h3>
                        <p className="mt-1 text-xs text-[#87918b]">
                          {supportLoadStatus === "loaded"
                            ? `${supportRequests.length} ${supportRequests.length === 1 ? "conversation" : "conversations"}`
                            : supportLoadStatus === "error"
                              ? "Request list unavailable"
                              : "Loading request count"}
                        </p>
                      </div>
                      {supportLoadStatus === "error" && (
                        <button
                          type="button"
                          onClick={retrySupportRequests}
                          className="inline-flex min-h-9 items-center rounded-lg border border-[#dfe5df] px-3 text-xs font-semibold text-[#3f5946] hover:bg-[#f7f9f7]"
                        >
                          Retry
                        </button>
                      )}
                    </div>

                    {supportLoadStatus === "loading" || supportLoadStatus === "idle" ? (
                      <div role="status" className="flex min-h-40 items-center justify-center gap-3 text-sm text-[#68736d]">
                        <span
                          className="size-5 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                          aria-hidden="true"
                        />
                        Loading your requests...
                      </div>
                    ) : supportLoadStatus === "error" ? (
                      <div className="rounded-xl border border-[#f1d8d5] bg-[#fff8f7] p-4">
                        <p role="alert" className="text-sm leading-6 text-[#9a4c46]">
                          {supportListError || "Your support requests are unavailable right now."}
                        </p>
                        <button
                          type="button"
                          onClick={retrySupportRequests}
                          className="mt-3 inline-flex min-h-9 items-center rounded-lg bg-[#203b2c] px-3 text-xs font-semibold text-white hover:bg-[#2f533c]"
                        >
                          Try again
                        </button>
                      </div>
                    ) : supportRequests.length === 0 ? (
                      <div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-[#dfe5df] px-5 text-center">
                        <div>
                          <MessageSquareText aria-hidden="true" className="mx-auto text-[#8a9b8d]" size={22} />
                          <p className="mt-3 text-sm font-medium text-[#435047]">No support requests yet</p>
                          <p className="mt-1 text-xs text-[#87918b]">Create a request and it will appear here.</p>
                        </div>
                      </div>
                    ) : (
                      <ul className="max-h-[520px] space-y-2 overflow-y-auto pr-1">
                        {supportRequests.map((request) => (
                          <li key={request.id}>
                            <button
                              type="button"
                              onClick={() => void openSupportRequest(request.id)}
                              aria-current={activeSupportRequestId === request.id ? "true" : undefined}
                              className={`w-full rounded-xl border p-4 text-left transition-colors ${
                                activeSupportRequestId === request.id
                                  ? "border-[#9fb5a1] bg-[#f7faf7]"
                                  : "border-[#edf0ed] hover:border-[#d3dfd4] hover:bg-[#fbfcfb]"
                              }`}
                            >
                              <span className="flex flex-wrap items-start justify-between gap-2">
                                <span className="min-w-0">
                                  <span className="block truncate text-sm font-semibold text-[#26342b]">
                                    {request.subject}
                                  </span>
                                  <span className="mt-1 block text-[11px] text-[#87918b]">
                                    {request.category.charAt(0).toUpperCase() + request.category.slice(1)}
                                    {" · "}
                                    {formatSupportTimestamp(request.createdAt)}
                                  </span>
                                </span>
                                <StatusBadge status={request.status} />
                              </span>
                              <span className="mt-3 block truncate text-xs text-[#68736d]">
                                {request.latestMessage || "No latest message"}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {activeSupportRequestId && (
                  <section
                    aria-labelledby="support-conversation-heading"
                    className="mt-5 rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7"
                  >
                    {currentSupportDetail?.status === "loading" ? (
                      <div role="status" className="flex min-h-32 items-center justify-center gap-3 text-sm text-[#68736d]">
                        <span
                          className="size-5 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                          aria-hidden="true"
                        />
                        Loading conversation...
                      </div>
                    ) : currentSupportDetail?.status === "error" || !currentSupportDetail ? (
                      <div className="rounded-xl border border-[#f1d8d5] bg-[#fff8f7] p-4">
                        <p role="alert" className="text-sm leading-6 text-[#9a4c46]">
                          {currentSupportDetail?.error || "This conversation could not be loaded."}
                        </p>
                        <button
                          type="button"
                          onClick={() => void openSupportRequest(activeSupportRequestId)}
                          className="mt-3 inline-flex min-h-9 items-center rounded-lg bg-[#203b2c] px-3 text-xs font-semibold text-white hover:bg-[#2f533c]"
                        >
                          Retry
                        </button>
                      </div>
                    ) : currentSupportDetail.status === "loaded" && currentSupportDetail.request ? (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#edf0ed] pb-5">
                          <div>
                            <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#87918b]">
                              {currentSupportDetail.request.category} · Opened {formatSupportTimestamp(currentSupportDetail.request.createdAt)}
                            </p>
                            <h3 id="support-conversation-heading" className="text-lg font-semibold text-[#26342b]">
                              {currentSupportDetail.request.subject}
                            </h3>
                          </div>
                          <StatusBadge status={currentSupportDetail.request.status} />
                        </div>

                        <ol aria-label="Support conversation messages" className="my-5 space-y-4">
                          {currentSupportDetail.messages.map((message) => (
                            <li key={message.id} className="flex gap-3">
                              <span
                                className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
                                  message.authorType === "customer"
                                    ? "bg-[#e9eee7] text-[#4c6a51]"
                                    : "bg-[#edf1f4] text-[#5b7090]"
                                }`}
                                aria-hidden="true"
                              >
                                {message.authorType === "customer" ? "You" : "ST"}
                              </span>
                              <div className="min-w-0 flex-1 rounded-xl bg-[#f8faf8] px-4 py-3">
                                <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                                  <p className="text-xs font-semibold text-[#435047]">
                                    {message.authorType === "customer" ? "You" : "Support team"}
                                  </p>
                                  <time dateTime={message.createdAt} className="text-[10px] text-[#909a94]">
                                    {formatSupportTimestamp(message.createdAt)}
                                  </time>
                                </div>
                                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#4c5850]">
                                  {message.message}
                                </p>
                              </div>
                            </li>
                          ))}
                        </ol>
                        {currentSupportDetail.messages.length === 0 && (
                          <p className="my-5 text-sm text-[#87918b]">No messages in this conversation yet.</p>
                        )}

                        <form onSubmit={submitSupportReply} className="border-t border-[#edf0ed] pt-5">
                          <label htmlFor="support-reply" className="mb-2 block text-xs font-semibold text-[#435047]">
                            Reply to this request
                          </label>
                          <textarea
                            id="support-reply"
                            required
                            maxLength={10000}
                            rows={3}
                            value={replyDraft}
                            onChange={(event) => {
                              setReplyDraft(event.target.value);
                              setReplyError("");
                              setReplySubmitted(false);
                            }}
                            disabled={replySubmitting || logoutPending}
                            className="w-full resize-y rounded-xl border border-[#dfe5df] px-3 py-3 text-sm text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15 disabled:bg-[#f6f7f6]"
                            placeholder="Write a reply"
                          />
                          <div className="mt-3 flex flex-wrap items-center gap-3">
                            <button
                              type="submit"
                              disabled={replySubmitting || logoutPending}
                              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {replySubmitting ? (
                                <span
                                  className="size-3.5 animate-spin rounded-full border-2 border-white border-r-transparent"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Send aria-hidden="true" size={14} />
                              )}
                              {replySubmitting ? "Sending..." : "Send reply"}
                            </button>
                            {replySubmitted && (
                              <p role="status" className="text-xs font-medium text-[#3d7954]">
                                Reply sent.
                              </p>
                            )}
                          </div>
                          {replyError && (
                            <p role="alert" className="mt-3 text-sm leading-6 text-[#9a4c46]">{replyError}</p>
                          )}
                        </form>
                      </>
                    ) : null}
                  </section>
                )}
              </section>
            )}

            {selectedPage === "My Profile" && (
              <section aria-labelledby="profile-heading">
                <div className="mb-6">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#64806a]">
                    CUSTOMER ACCOUNT
                  </p>
                  <h2
                    id="profile-heading"
                    className="text-[27px] font-semibold tracking-[-0.045em] text-[#1b2921] sm:text-[30px]"
                  >
                    My profile
                  </h2>
                  <p className="mt-1.5 text-sm text-[#77817b]">
                    Review and update the details saved to your customer account.
                  </p>
                </div>

                <div className="max-w-3xl rounded-2xl border border-[#e9ece8] bg-white p-5 shadow-[0_2px_8px_rgba(27,39,33,0.025)] sm:p-7">
                  {profileLoadStatus === "loading" || profileLoadStatus === "idle" ? (
                    <div role="status" className="flex min-h-32 items-center justify-center gap-3 text-sm text-[#68736d]">
                      <span
                        className="size-5 animate-spin rounded-full border-2 border-[#54775b] border-r-transparent"
                        aria-hidden="true"
                      />
                      Loading your profile...
                    </div>
                  ) : profileLoadStatus === "error" || !profile ? (
                    <div className="rounded-2xl border border-[#f1d8d5] bg-[#fff8f7] p-4">
                      <p role="alert" className="text-sm leading-6 text-[#9a4c46]">
                        {profileError || "Your profile is unavailable right now."}
                      </p>
                      <button
                        type="button"
                        onClick={retryProfile}
                        className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c]"
                      >
                        Retry
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="mb-6 flex items-center gap-4 border-b border-[#edf0ed] pb-5">
                        <span className="grid size-12 place-items-center rounded-full bg-[#e9eee7] text-sm font-semibold text-[#4c6a51]">
                          {profile.fullName.trim().slice(0, 1).toUpperCase() || "C"}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[#26342b]">{profile.fullName}</p>
                          <p className="mt-1 text-xs text-[#87918b]">Customer account profile</p>
                        </div>
                      </div>

                      {editingProfile ? (
                        <form
                          onSubmit={submitProfile}
                          onChange={() => {
                            setProfileSaveError("");
                            setProfileSaved(false);
                          }}
                          aria-busy={profileSaving}
                          className="grid gap-5 sm:grid-cols-2"
                        >
                          <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                            Full name
                            <input
                              required
                              minLength={2}
                              maxLength={120}
                              value={profileDraft.fullName}
                              onChange={(event) =>
                                setProfileDraft({ ...profileDraft, fullName: event.target.value })
                              }
                              className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            />
                          </label>
                          <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                            Email <span className="font-normal text-[#89938d]">Read-only</span>
                            <input
                              type="email"
                              readOnly
                              value={profile.email}
                              className="h-11 cursor-not-allowed rounded-xl border border-[#e7ebe6] bg-[#f7f9f6] px-3 text-sm font-normal text-[#77817b] outline-none"
                            />
                          </label>
                          <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                            Phone <span className="font-normal text-[#89938d]">(optional)</span>
                            <input
                              type="tel"
                              maxLength={40}
                              value={profileDraft.phone}
                              onChange={(event) =>
                                setProfileDraft({ ...profileDraft, phone: event.target.value })
                              }
                              className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            />
                          </label>
                          <label className="grid gap-2 text-xs font-semibold text-[#435047]">
                            Address <span className="font-normal text-[#89938d]">(optional)</span>
                            <input
                              maxLength={500}
                              value={profileDraft.addressLine}
                              onChange={(event) =>
                                setProfileDraft({ ...profileDraft, addressLine: event.target.value })
                              }
                              className="h-11 rounded-xl border border-[#dfe5df] px-3 text-sm font-normal text-[#26342b] outline-none transition focus:border-[#77987b] focus:ring-2 focus:ring-[#77987b]/15"
                            />
                          </label>
                          {profileSaveError && (
                            <p
                              role="alert"
                              className="rounded-xl border border-[#f1d8d5] bg-[#fff8f7] px-3.5 py-3 text-xs leading-5 text-[#9a4c46] sm:col-span-2"
                            >
                              {profileSaveError}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2 sm:col-span-2">
                            <button
                              type="submit"
                              disabled={profileSaving}
                              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#203b2c] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2f533c] disabled:cursor-not-allowed disabled:opacity-65"
                            >
                              {profileSaving ? (
                                <span
                                  className="size-4 animate-spin rounded-full border-2 border-white border-r-transparent"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Save aria-hidden="true" size={14} />
                              )}
                              {profileSaving ? "Saving..." : "Save profile"}
                            </button>
                            <button
                              type="button"
                              disabled={profileSaving}
                              onClick={() => {
                                setProfileDraft({
                                  fullName: profile.fullName,
                                  phone: profile.phone ?? "",
                                  addressLine: profile.addressLine ?? "",
                                });
                                setProfileSaveError("");
                                setEditingProfile(false);
                              }}
                              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#dfe5df] bg-white px-4 text-xs font-semibold text-[#536158] transition-colors hover:bg-[#f8faf8] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <X aria-hidden="true" size={14} />
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="grid gap-5 sm:grid-cols-2">
                          {[
                            ["Full name", profile.fullName],
                            ["Email", profile.email],
                            ["Phone", profile.phone || "Not provided"],
                            ["Address", profile.addressLine || "Not provided"],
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
                                setProfileDraft({
                                  fullName: profile.fullName,
                                  phone: profile.phone ?? "",
                                  addressLine: profile.addressLine ?? "",
                                });
                                setProfileSaveError("");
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
                                Profile updated successfully.
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                      <p className="mt-6 border-t border-[#edf0ed] pt-4 text-[10px] text-[#909a94]">
                        Email is read-only. You can update your name, phone, and address.
                      </p>
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
