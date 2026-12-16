interface StatusBadgeProps {
  status: string;
}

const STATUS_STYLES: Record<string, { label: string; classes: string }> = {
  BOOKED: {
    label: "Booked",
    classes: "bg-[var(--status-neutral-bg)] text-[var(--status-neutral)] border-[#D6DCE2]",
  },
  CHECKED_IN: {
    label: "Checked In",
    classes: "bg-[var(--status-success-bg)] text-[var(--status-success)] border-[#BFE0D0]",
  },
  IN_PROGRESS: {
    label: "With Doctor",
    classes: "bg-[var(--brand-tint)] text-[var(--brand-primary)] border-[#BBD5DC]",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-[var(--status-success-bg)] text-[var(--status-success)] border-[#BFE0D0]",
  },
  CANCELLED: {
    label: "Cancelled",
    classes: "bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]",
  },
  RESCHEDULED: {
    label: "Rescheduled",
    classes: "bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]",
  },
  NO_SHOW: {
    label: "No-Show",
    classes: "bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[#EBC4C4]",
  },
  SCHEDULED: {
    label: "Reminder Scheduled",
    classes: "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[#E8D5B0]",
  },
  SENT: {
    label: "Reminder Sent",
    classes: "bg-[var(--brand-tint)] text-[var(--brand-primary)] border-[#BBD5DC]",
  },
  CONFIRMED: {
    label: "Confirmed",
    classes: "bg-[var(--status-success-bg)] text-[var(--status-success)] border-[#BFE0D0]",
  },
  NONE: {
    label: "No Reminder",
    classes: "bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]",
  },
  FAILED: {
    label: "Delivery Failed",
    classes: "bg-[var(--status-danger-bg)] text-[var(--status-danger)] border-[#EBC4C4]",
  },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const cfg = STATUS_STYLES[status] ?? {
    label: status,
    classes: "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]",
  };

  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-code text-[11px] font-medium ${cfg.classes}`}
    >
      {cfg.label}
    </span>
  );
}
