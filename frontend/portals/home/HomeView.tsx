import Link from "next/link";
import { AppHeader } from "@frontend/components/AppHeader";
import type { SessionPayload } from "@shared/types";

interface HomeClinicItem {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  openTime: string;
  closeTime: string;
  _count: { doctors: number };
}

interface HomeViewProps {
  user: SessionPayload | null;
  clinics: HomeClinicItem[];
  doctorCount: number;
  todayAppointmentsCount: number;
}

/** Public landing page view displaying regional clinics, availability entrypoints, and stats. */
export function HomeView({
  user,
  clinics,
  doctorCount,
  todayAppointmentsCount,
}: HomeViewProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={user} activePath="/" />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6 lg:py-14">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-7">
            <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              Meridian Clinic Network · Patient Portal
            </p>
            <h1 className="font-editorial mt-3 text-4xl font-medium tracking-tight text-[var(--text-primary)] sm:text-5xl sm:leading-[1.08]">
              Outpatient care across {clinics.length} clinics, booked to the slot.
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-[var(--text-secondary)]">
              Sign in or create your patient account to compare open appointment times across {doctorCount} physicians and book your visit online, or manage an existing reservation with your booking code.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              {user ? (
                <>
                  <Link
                    href="/book"
                    className="inline-flex min-h-[48px] items-center justify-center rounded bg-[var(--brand-primary)] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                  >
                    Book an Appointment
                  </Link>
                  <Link
                    href="/my-appointments"
                    className="inline-flex min-h-[48px] items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    My Appointments
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/login?next=%2Fbook"
                    className="inline-flex min-h-[48px] items-center justify-center rounded bg-[var(--brand-primary)] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                  >
                    Patient Sign In to Book
                  </Link>
                  <Link
                    href="/register?next=%2Fbook"
                    className="inline-flex min-h-[48px] items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 py-3 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    Create Patient Account
                  </Link>
                </>
              )}
              <Link
                href="/manage"
                className="inline-flex min-h-[48px] items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-5 py-3 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                Manage Booking
              </Link>
            </div>

            <div className="mt-10 grid grid-cols-3 gap-4 border-t border-[var(--border-hairline)] pt-6">
              <div>
                <div className="font-code text-2xl font-semibold text-[var(--text-primary)]">
                  {clinics.length}
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">Clinic Branches</div>
              </div>
              <div>
                <div className="font-code text-2xl font-semibold text-[var(--text-primary)]">
                  {doctorCount}
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">Active Physicians</div>
              </div>
              <div>
                <div className="font-code text-2xl font-semibold text-[var(--text-primary)]">
                  {todayAppointmentsCount}
                </div>
                <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Appointments Today
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 shadow-2xs">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Locations &amp; Clinic Hours
                </h2>
                <span className="font-code text-xs text-[var(--text-muted)]">Select branch</span>
              </div>

              <ul className="divide-y divide-[var(--border-hairline)]">
                {clinics.map((clinic) => (
                  <li key={clinic.id} className="py-3.5 first:pt-3 last:pb-1">
                    <Link
                      href={
                        user
                          ? `/book?clinicId=${encodeURIComponent(clinic.id)}`
                          : `/login?next=${encodeURIComponent(`/book?clinicId=${clinic.id}`)}`
                      }
                      className="group flex items-start justify-between gap-4 rounded -mx-2 px-2 py-1 transition-colors hover:bg-[var(--bg-canvas)]"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-primary)]">
                            {clinic.name}
                          </span>
                          <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-code text-[10px] text-[var(--text-muted)]">
                            {clinic.code}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {clinic.address} · {clinic.phone}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-code text-xs font-medium text-[var(--brand-primary)]">
                          {clinic._count.doctors} Doctors
                        </div>
                        <div className="font-code text-[11px] text-[var(--text-muted)]">
                          {clinic.openTime}–{clinic.closeTime}
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-[var(--text-muted)] sm:px-6">
          <span>Meridian Clinic Network · Regional Outpatient Scheduling</span>
          <div className="flex items-center gap-4">
            <Link
              href={user ? "/book" : "/login?next=%2Fbook"}
              className="hover:text-[var(--text-primary)]"
            >
              Book Visit
            </Link>
            <Link href="/manage" className="hover:text-[var(--text-primary)]">
              Manage Booking
            </Link>
            <Link href="/login" className="hover:text-[var(--text-primary)]">
              Patient Sign In
            </Link>
            <Link href="/staff/login" className="hover:text-[var(--text-primary)]">
              Staff &amp; Physician Portal
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
