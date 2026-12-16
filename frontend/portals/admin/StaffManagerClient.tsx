"use client";

import { useState } from "react";
import {
  isValidPasswordInput,
  isValidPersonName,
  isValidPhoneDigits,
  isValidSpecialtyName,
  PASSWORD_ERROR,
  PERSON_NAME_ERROR,
  PHONE_DIGITS_ERROR,
  sanitizePersonNameInput,
  sanitizePhoneInput,
  sanitizeSpecialtyInput,
  SPECIALTY_ERROR,
} from "@shared/validation";

interface ClinicRow {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  openTime: string;
  closeTime: string;
  isActive: boolean;
  _count: { doctors: number };
}

interface ScheduleRow {
  id: string;
  doctorId: string;
  clinicId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

interface DoctorRow {
  id: string;
  clinicId: string;
  name: string;
  specialty: string;
  bio?: string;
  slotDurationMin: number;
  isActive: boolean;
  clinic: { id: string; name: string; code: string };
  schedules: ScheduleRow[];
  users: Array<{ email: string }>;
}

interface FrontDeskUserRow {
  id: string;
  name: string;
  email: string;
  clinicId: string | null;
  isActive: boolean;
  clinic: { id: string; name: string; code: string } | null;
}

type PasswordTarget =
  | { kind: "DOCTOR"; id: string; name: string; email: string }
  | { kind: "FRONT_DESK"; id: string; name: string; email: string };

function generateStrongPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let out = "Cln!";
  for (const b of bytes) {
    out += chars[b % chars.length];
  }
  return out;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function StaffManagerClient({
  initialClinics,
  initialDoctors,
  initialFrontDeskUsers = [],
}: {
  initialClinics: ClinicRow[];
  initialDoctors: DoctorRow[];
  initialFrontDeskUsers?: FrontDeskUserRow[];
}) {
  const [clinics, setClinics] = useState<ClinicRow[]>(
    initialClinics.map((c) => ({ ...c, phone: sanitizePhoneInput(c.phone) }))
  );
  const [doctors, setDoctors] = useState<DoctorRow[]>(initialDoctors);
  const [frontDeskUsers, setFrontDeskUsers] = useState<FrontDeskUserRow[]>(
    initialFrontDeskUsers
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add Clinic Branch Form
  const [showAddClinic, setShowAddClinic] = useState(false);
  const [newClinicCode, setNewClinicCode] = useState("");
  const [newClinicName, setNewClinicName] = useState("");
  const [newClinicAddress, setNewClinicAddress] = useState("");
  const [newClinicPhone, setNewClinicPhone] = useState("");
  const [newClinicOpen, setNewClinicOpen] = useState("08:00");
  const [newClinicClose, setNewClinicClose] = useState("18:00");

  // Add Doctor Form
  const [showAddDoctor, setShowAddDoctor] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newSpecialty, setNewSpecialty] = useState("General Practice");
  const [newClinicId, setNewClinicId] = useState(initialClinics[0]?.id ?? "");
  const [newSlotDur, setNewSlotDur] = useState(20);
  const [newStart, setNewStart] = useState("09:00");
  const [newEnd, setNewEnd] = useState("17:00");
  const [newDays, setNewDays] = useState<number[]>([1, 2, 3, 4, 5]);

  // Edit Doctor Details Modal
  const [editingDoctorProfile, setEditingDoctorProfile] = useState<DoctorRow | null>(null);
  const [editDocName, setEditDocName] = useState("");
  const [editDocClinicId, setEditDocClinicId] = useState("");
  const [editDocSpecialty, setEditDocSpecialty] = useState("");
  const [editDocSlotDur, setEditDocSlotDur] = useState(20);
  const [editDocBio, setEditDocBio] = useState("");

  // Add Front Desk Form
  const [showAddDesk, setShowAddDesk] = useState(false);
  const [deskName, setDeskName] = useState("");
  const [deskEmail, setDeskEmail] = useState("");
  const [deskPassword, setDeskPassword] = useState("");
  const [deskClinicId, setDeskClinicId] = useState(initialClinics[0]?.id ?? "");

  // Password Reset Modal (shared by Doctors & Front Desk)
  const [passwordTarget, setPasswordTarget] = useState<PasswordTarget | null>(null);
  const [modalPassword, setModalPassword] = useState("");

  // Schedule editor modal
  const [editingDoctor, setEditingDoctor] = useState<DoctorRow | null>(null);
  const [shiftTimes, setShiftTimes] = useState<
    Record<number, { clinicId: string; startTime: string; endTime: string }>
  >({});

  function openShiftEditor(doc: DoctorRow) {
    const nextTimes: Record<
      number,
      { clinicId: string; startTime: string; endTime: string }
    > = {};
    for (let dow = 0; dow < 7; dow++) {
      const sched =
        doc.schedules.find((s) => s.dayOfWeek === dow && s.isActive) ??
        doc.schedules.find((s) => s.dayOfWeek === dow && s.clinicId === doc.clinicId);
      nextTimes[dow] = {
        clinicId: sched?.clinicId ?? doc.clinicId,
        startTime: sched?.startTime ?? "09:00",
        endTime: sched?.endTime ?? "17:00",
      };
    }
    setShiftTimes(nextTimes);
    setEditingDoctor(doc);
  }

  function openDoctorProfileEditor(doc: DoctorRow) {
    setEditingDoctorProfile(doc);
    setEditDocName(doc.name);
    setEditDocClinicId(doc.clinicId);
    setEditDocSpecialty(doc.specialty);
    setEditDocSlotDur(doc.slotDurationMin);
    setEditDocBio(doc.bio ?? "");
  }

  async function refreshAll() {
    const res = await fetch("/api/admin/staff", {
      headers: { "x-portal": "ADMIN" },
    });
    if (res.ok) {
      const data = await res.json();
      setClinics(
        (data.clinics as ClinicRow[]).map((c) => ({
          ...c,
          phone: sanitizePhoneInput(c.phone),
        }))
      );
      setDoctors(data.doctors);
      if (Array.isArray(data.frontDeskUsers)) {
        setFrontDeskUsers(data.frontDeskUsers);
      }
      if (editingDoctor) {
        const updated = (data.doctors as DoctorRow[]).find(
          (d) => d.id === editingDoctor.id
        );
        if (updated) setEditingDoctor(updated);
      }
    }
  }

  async function saveClinic(c: ClinicRow) {
    setError(null);
    setNotice(null);
    if (!isValidPhoneDigits(c.phone)) {
      setError(PHONE_DIGITS_ERROR);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({
          action: "UPDATE_CLINIC",
          clinicId: c.id,
          openTime: c.openTime,
          closeTime: c.closeTime,
          phone: c.phone,
          isActive: c.isActive,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        setError(err.error ?? "Failed to update clinic.");
        return;
      }
      setNotice(`Saved settings for ${c.name}.`);
      await refreshAll();
    } catch {
      setError("Network error while saving clinic settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateClinic(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!isValidPhoneDigits(newClinicPhone)) {
      setError(PHONE_DIGITS_ERROR);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({
          action: "CREATE_CLINIC",
          code: newClinicCode,
          name: newClinicName,
          address: newClinicAddress,
          phone: newClinicPhone,
          openTime: newClinicOpen,
          closeTime: newClinicClose,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to create clinic branch.");
        return;
      }
      setNotice(`Added clinic branch ${json.clinic.name} (${json.clinic.code}).`);
      setNewClinicCode("");
      setNewClinicName("");
      setNewClinicAddress("");
      setNewClinicPhone("");
      setShowAddClinic(false);
      await refreshAll();
    } catch {
      setError("Network error while creating clinic branch.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveDoctorProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDoctorProfile) return;
    setError(null);
    setNotice(null);
    if (!isValidPersonName(editDocName)) {
      setError(PERSON_NAME_ERROR);
      return;
    }
    if (!isValidSpecialtyName(editDocSpecialty)) {
      setError(SPECIALTY_ERROR);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({
          action: "UPDATE_DOCTOR",
          doctorId: editingDoctorProfile.id,
          clinicId: editDocClinicId,
          slotDurationMin: Number(editDocSlotDur),
          isActive: editingDoctorProfile.isActive,
          name: editDocName,
          specialty: editDocSpecialty,
          bio: editDocBio,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update physician profile.");
        return;
      }
      setNotice(`Updated profile for ${editDocName}.`);
      setEditingDoctorProfile(null);
      await refreshAll();
    } catch {
      setError("Network error while updating physician profile.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleDoctorStatus(doc: DoctorRow) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_DOCTOR",
          doctorId: doc.id,
          clinicId: doc.clinicId,
          slotDurationMin: doc.slotDurationMin,
          isActive: !doc.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update physician status.");
        return;
      }
      setNotice(`${doc.name} is now ${!doc.isActive ? "Active" : "Inactive"}.`);
      await refreshAll();
    } catch {
      setError("Network error while updating physician status.");
    } finally {
      setBusy(false);
    }
  }

  async function upsertDayShift(
    doctor: DoctorRow,
    dayOfWeek: number,
    clinicId: string,
    nextActive: boolean,
    startTime: string,
    endTime: string
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPSERT_SCHEDULE",
          doctorId: doctor.id,
          clinicId,
          dayOfWeek,
          startTime,
          endTime,
          isActive: nextActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update shift schedule.");
        return;
      }
      setNotice(`Updated ${DAY_NAMES[dayOfWeek]} shift for ${doctor.name}.`);
      await refreshAll();
    } catch {
      setError("Network error while updating shift schedule.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDoctor(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!isValidPersonName(newName)) {
      setError(PERSON_NAME_ERROR);
      return;
    }
    if (!isValidSpecialtyName(newSpecialty)) {
      setError(SPECIALTY_ERROR);
      return;
    }
    if (!isValidPasswordInput(newPassword)) {
      setError(PASSWORD_ERROR);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_DOCTOR",
          name: newName,
          email: newEmail,
          password: newPassword,
          specialty: newSpecialty,
          clinicId: newClinicId,
          slotDurationMin: Number(newSlotDur),
          days: newDays,
          startTime: newStart,
          endTime: newEnd,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to create physician.");
        return;
      }
      setNotice(`Added ${newName} with login ${newEmail}.`);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      setShowAddDoctor(false);
      await refreshAll();
    } catch {
      setError("Network error while creating physician.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFrontDesk(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!isValidPersonName(deskName)) {
      setError(PERSON_NAME_ERROR);
      return;
    }
    if (!isValidPasswordInput(deskPassword)) {
      setError(PASSWORD_ERROR);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_FRONT_DESK",
          name: deskName,
          email: deskEmail,
          password: deskPassword,
          clinicId: deskClinicId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to create front desk account.");
        return;
      }
      setNotice(`Added front desk account ${deskEmail}.`);
      setDeskName("");
      setDeskEmail("");
      setDeskPassword("");
      setShowAddDesk(false);
      await refreshAll();
    } catch {
      setError("Network error while creating front desk account.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleFrontDeskStatus(staff: FrontDeskUserRow) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TOGGLE_FRONT_DESK",
          userId: staff.id,
          isActive: !staff.isActive,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to update front desk status.");
        return;
      }
      setNotice(`${staff.name} is now ${!staff.isActive ? "Active" : "Inactive"}.`);
      await refreshAll();
    } catch {
      setError("Network error while updating front desk status.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordTarget) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload =
        passwordTarget.kind === "DOCTOR"
          ? {
              action: "SET_DOCTOR_PASSWORD",
              doctorId: passwordTarget.id,
              newPassword: modalPassword,
            }
          : {
              action: "SET_FRONT_DESK_PASSWORD",
              userId: passwordTarget.id,
              newPassword: modalPassword,
            };

      const res = await fetch("/api/admin/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to update password.");
        return;
      }
      setNotice(
        `Updated portal password for ${passwordTarget.name} (${passwordTarget.email}).`
      );
      setPasswordTarget(null);
      setModalPassword("");
    } catch {
      setError("Network error while updating password.");
    } finally {
      setBusy(false);
    }
  }

  function toggleNewDay(day: number) {
    setNewDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Clinics &amp; Staff Directory
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-medium">
            Clinics, Physicians &amp; Weekly Shifts
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Configure clinic hours, create physician portal accounts, and update weekly shift schedules.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setShowAddClinic((v) => !v);
              setShowAddDesk(false);
              setShowAddDoctor(false);
            }}
            className="min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {showAddClinic ? "Close Clinic Form" : "+ Add Clinic Branch"}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddDesk((v) => !v);
              setShowAddDoctor(false);
              setShowAddClinic(false);
            }}
            className="min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            {showAddDesk ? "Close Desk Form" : "+ Add Front Desk"}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddDoctor((v) => !v);
              setShowAddDesk(false);
              setShowAddClinic(false);
            }}
            className="min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
          >
            {showAddDoctor ? "Close Form" : "+ Add Physician"}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)]">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]">
          {error}
        </div>
      )}

      {showAddClinic && (
        <form
          onSubmit={handleCreateClinic}
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <h2 className="text-base font-semibold">Add Clinic Branch</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium">Branch Code</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={16}
                value={newClinicCode}
                onChange={(e) => setNewClinicCode(e.target.value.toUpperCase())}
                placeholder="SOUTH"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Clinic Name</label>
              <input
                type="text"
                required
                minLength={3}
                value={newClinicName}
                onChange={(e) => setNewClinicName(e.target.value)}
                placeholder="Southgate Health Center"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Phone</label>
              <input
                type="tel"
                inputMode="numeric"
                required
                minLength={10}
                pattern="[0-9]{10,15}"
                title="Enter 10 to 15 digits (numbers only)"
                value={newClinicPhone}
                onChange={(e) => setNewClinicPhone(sanitizePhoneInput(e.target.value))}
                placeholder="5552104600"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium">Address</label>
              <input
                type="text"
                required
                minLength={5}
                value={newClinicAddress}
                onChange={(e) => setNewClinicAddress(e.target.value)}
                placeholder="500 Southgate Blvd"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Opens</label>
              <input
                type="time"
                required
                value={newClinicOpen}
                onChange={(e) => setNewClinicOpen(e.target.value)}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-2 py-1.5 font-code text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Closes</label>
              <input
                type="time"
                required
                value={newClinicClose}
                onChange={(e) => setNewClinicClose(e.target.value)}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-2 py-1.5 font-code text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] rounded bg-[var(--brand-primary)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Creating..." : "Create Clinic Branch"}
          </button>
        </form>
      )}

      {showAddDesk && (
        <form
          onSubmit={handleCreateFrontDesk}
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <h2 className="text-base font-semibold">Add Front Desk Staff Account</h2>
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium">Staff Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={deskName}
                onChange={(e) => setDeskName(sanitizePersonNameInput(e.target.value))}
                placeholder="Morgan Lee"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Login Email</label>
              <input
                type="email"
                required
                value={deskEmail}
                onChange={(e) => setDeskEmail(e.target.value)}
                placeholder="desk.il1@clinic.org"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Assigned Clinic</label>
              <select
                value={deskClinicId}
                onChange={(e) => setDeskClinicId(e.target.value)}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
              >
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Initial Password</label>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  required
                  minLength={8}
                  placeholder="Min 8 chars"
                  value={deskPassword}
                  onChange={(e) => setDeskPassword(e.target.value)}
                  className="block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-xs"
                />
                <button
                  type="button"
                  onClick={() => setDeskPassword(generateStrongPassword())}
                  className="shrink-0 rounded border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                >
                  Gen
                </button>
              </div>
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] rounded bg-[var(--brand-primary)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Creating..." : "Create Front Desk Account"}
          </button>
        </form>
      )}

      {showAddDoctor && (
        <form
          onSubmit={handleCreateDoctor}
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
        >
          <h2 className="text-base font-semibold">Onboard New Physician &amp; Login Account</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={newName}
                onChange={(e) => setNewName(sanitizePersonNameInput(e.target.value))}
                placeholder="Dr. Jordan Ellis"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Portal Login Email</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="dr.ellis@clinic.org"
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Initial Password</label>
              <input
                type="password"
                required
                minLength={8}
                placeholder="Minimum 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium">Primary Clinic</label>
              <select
                value={newClinicId}
                onChange={(e) => setNewClinicId(e.target.value)}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
              >
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Specialty</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={newSpecialty}
                onChange={(e) => setNewSpecialty(sanitizeSpecialtyInput(e.target.value))}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Slot Duration (min)</label>
              <select
                value={newSlotDur}
                onChange={(e) => setNewSlotDur(Number(e.target.value))}
                className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 font-code text-sm"
              >
                <option value={20}>20 min</option>
                <option value={30}>30 min</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium">Shift Start</label>
                <input
                  type="time"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-2 py-1.5 font-code text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Shift End</label>
                <input
                  type="time"
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-2 py-1.5 font-code text-xs"
                />
              </div>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium">Working Days</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {DAY_NAMES.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => toggleNewDay(idx)}
                  className={`rounded border px-3 py-1 font-code text-xs ${
                    newDays.includes(idx)
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                      : "border-[var(--border-strong)] bg-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || newDays.length === 0}
            className="min-h-[42px] rounded bg-[var(--brand-primary)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Saving..." : "Create Physician & Schedule"}
          </button>
        </form>
      )}

      {/* Clinics Hours Editor */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold">Clinic Branches ({clinics.length})</h2>
        <div className="mt-4 space-y-3">
          {clinics.map((c) => (
            <div
              key={c.id}
              className="grid gap-3 rounded border border-[var(--border-hairline)] p-3.5 sm:grid-cols-12 sm:items-center"
            >
              <div className="sm:col-span-3">
                <div className="font-semibold text-sm">{c.name}</div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {c.address} · {c._count.doctors} doctors
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] uppercase text-[var(--text-muted)]">Phone</label>
                <input
                  type="tel"
                  inputMode="numeric"
                  minLength={10}
                  pattern="[0-9]{10,15}"
                  title="Enter 10 to 15 digits (numbers only)"
                  value={c.phone}
                  onChange={(e) => {
                    const sanitized = sanitizePhoneInput(e.target.value);
                    setClinics((prev) =>
                      prev.map((row) =>
                        row.id === c.id ? { ...row, phone: sanitized } : row
                      )
                    );
                  }}
                  className="mt-0.5 w-full rounded border border-[var(--border-strong)] px-2 py-1 font-code text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] uppercase text-[var(--text-muted)]">Opens</label>
                <input
                  type="time"
                  value={c.openTime}
                  onChange={(e) =>
                    setClinics((prev) =>
                      prev.map((row) =>
                        row.id === c.id ? { ...row, openTime: e.target.value } : row
                      )
                    )
                  }
                  className="mt-0.5 w-full rounded border border-[var(--border-strong)] px-2 py-1 font-code text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] uppercase text-[var(--text-muted)]">Closes</label>
                <input
                  type="time"
                  value={c.closeTime}
                  onChange={(e) =>
                    setClinics((prev) =>
                      prev.map((row) =>
                        row.id === c.id ? { ...row, closeTime: e.target.value } : row
                      )
                    )
                  }
                  className="mt-0.5 w-full rounded border border-[var(--border-strong)] px-2 py-1 font-code text-xs"
                />
              </div>
              <div className="sm:col-span-1 flex items-center gap-1.5">
                <input
                  id={`clinic-active-${c.id}`}
                  type="checkbox"
                  checked={c.isActive}
                  onChange={(e) =>
                    setClinics((prev) =>
                      prev.map((row) =>
                        row.id === c.id ? { ...row, isActive: e.target.checked } : row
                      )
                    )
                  }
                />
                <label htmlFor={`clinic-active-${c.id}`} className="text-xs">
                  Active
                </label>
              </div>
              <div className="sm:col-span-2 text-right">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => saveClinic(c)}
                  className="min-h-[36px] rounded border border-[var(--brand-primary)] px-3 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                >
                  Save Branch
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Doctors Roster */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold">
          Physician Roster &amp; Shift Schedules ({doctors.length})
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="py-2 pr-4 font-medium">Physician</th>
                <th className="py-2 pr-4 font-medium">Clinic</th>
                <th className="py-2 pr-4 font-medium">Specialty</th>
                <th className="py-2 pr-4 font-medium">Active Shift Days</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {doctors.map((doc) => {
                const activeDays = doc.schedules
                  .filter((s) => s.isActive)
                  .map((s) => DAY_NAMES[s.dayOfWeek])
                  .join(", ");
                return (
                  <tr key={doc.id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{doc.name}</div>
                      <div className="font-code text-[11px] text-[var(--text-muted)]">
                        {doc.users[0]?.email ?? ""}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">{doc.clinic.name}</td>
                    <td className="py-2.5 pr-4 text-xs">
                      {doc.specialty} · {doc.slotDurationMin}m
                    </td>
                    <td className="py-2.5 pr-4 font-code text-xs">
                      {activeDays || "No active shifts"}
                    </td>
                    <td className="py-2.5 pr-4 font-code text-xs">
                      {doc.isActive ? (
                        <span className="text-[var(--status-success)]">Active</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Inactive</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDoctorProfileEditor(doc)}
                          className="rounded border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          Edit Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordTarget({
                              kind: "DOCTOR",
                              id: doc.id,
                              name: doc.name,
                              email: doc.users[0]?.email ?? "",
                            });
                            setModalPassword(generateStrongPassword());
                          }}
                          className="rounded border border-[var(--brand-primary)] px-2.5 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                        >
                          Set Password
                        </button>
                        <button
                          type="button"
                          onClick={() => openShiftEditor(doc)}
                          className="rounded border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          Edit Shifts
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleDoctorStatus(doc)}
                          className="rounded border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          {doc.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Front Desk Staff Accounts */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold">
          Front Desk Accounts ({frontDeskUsers.length})
        </h2>
        {frontDeskUsers.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--text-secondary)]">
            No front desk user accounts yet. Click &ldquo;+ Add Front Desk&rdquo; above to create one.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 pr-4 font-medium">Staff Member</th>
                  <th className="py-2 pr-4 font-medium">Assigned Clinic</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {frontDeskUsers.map((staff) => (
                  <tr key={staff.id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium">{staff.name}</div>
                      <div className="font-code text-[11px] text-[var(--text-muted)]">
                        {staff.email}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      {staff.clinic?.name ?? "Unassigned"}
                    </td>
                    <td className="py-2.5 pr-4 font-code text-xs">
                      {staff.isActive ? (
                        <span className="text-[var(--status-success)]">Active</span>
                      ) : (
                        <span className="text-[var(--text-muted)]">Inactive</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPasswordTarget({
                              kind: "FRONT_DESK",
                              id: staff.id,
                              name: staff.name,
                              email: staff.email,
                            });
                            setModalPassword(generateStrongPassword());
                          }}
                          className="rounded border border-[var(--brand-primary)] px-2.5 py-1 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                        >
                          Set Password
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => toggleFrontDeskStatus(staff)}
                          className="rounded border border-[var(--border-strong)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          {staff.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Physician Details Modal */}
      {editingDoctorProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-doctor-title"
        >
          <form
            onSubmit={handleSaveDoctorProfile}
            className="w-full max-w-lg rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <p className="font-code text-xs uppercase text-[var(--brand-primary)]">
                  Physician Profile
                </p>
                <h2 id="edit-doctor-title" className="font-editorial mt-1 text-2xl font-medium">
                  Edit {editingDoctorProfile.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoctorProfile(null)}
                className="rounded border border-[var(--border-strong)] px-3 py-1 text-xs font-medium"
              >
                Close
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Physician Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editDocName}
                  onChange={(e) => setEditDocName(sanitizePersonNameInput(e.target.value))}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Specialty</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editDocSpecialty}
                  onChange={(e) => setEditDocSpecialty(sanitizeSpecialtyInput(e.target.value))}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Primary Clinic</label>
                <select
                  value={editDocClinicId}
                  onChange={(e) => setEditDocClinicId(e.target.value)}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
                >
                  {clinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium">Slot Duration</label>
                <select
                  value={editDocSlotDur}
                  onChange={(e) => setEditDocSlotDur(Number(e.target.value))}
                  className="mt-1 block w-full min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 font-code text-sm"
                >
                  <option value={15}>15 min</option>
                  <option value={20}>20 min</option>
                  <option value={30}>30 min</option>
                  <option value={45}>45 min</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium">Bio / Clinical Focus</label>
              <textarea
                rows={3}
                maxLength={500}
                value={editDocBio}
                onChange={(e) => setEditDocBio(e.target.value)}
                className="mt-1 block w-full rounded border border-[var(--border-strong)] p-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingDoctorProfile(null)}
                className="min-h-[40px] rounded border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] rounded bg-[var(--brand-primary)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {busy ? "Saving..." : "Save Physician"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Set Portal Password Modal */}
      {passwordTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="set-password-title"
        >
          <form
            onSubmit={handleSavePassword}
            className="w-full max-w-md rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <p className="font-code text-xs uppercase text-[var(--brand-primary)]">
                  Portal Credentials · {passwordTarget.kind === "DOCTOR" ? "Physician" : "Front Desk"}
                </p>
                <h2 id="set-password-title" className="font-editorial mt-1 text-2xl font-medium">
                  Set Portal Password
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="rounded border border-[var(--border-strong)] px-3 py-1 text-xs font-medium"
              >
                Close
              </button>
            </div>

            <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">{passwordTarget.name}</div>
              <div className="mt-0.5 font-code text-[var(--text-secondary)]">
                Login ID: {passwordTarget.email}
              </div>
            </div>

            <div>
              <label htmlFor="new-portal-password" className="block text-xs font-medium">
                New Portal Password (share with staff member)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="new-portal-password"
                  type="text"
                  required
                  minLength={8}
                  value={modalPassword}
                  onChange={(e) => setModalPassword(e.target.value)}
                  className="block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
                />
                <button
                  type="button"
                  onClick={() => setModalPassword(generateStrongPassword())}
                  className="shrink-0 rounded border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                >
                  Generate
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="min-h-[40px] rounded border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || modalPassword.length < 8}
                className="min-h-[40px] rounded bg-[var(--brand-primary)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {busy ? "Saving..." : "Save Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Shift Schedule Modal */}
      {editingDoctor && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-4">
              <div>
                <p className="font-code text-xs text-[var(--brand-primary)]">
                  Weekly Shift Schedule
                </p>
                <h2 className="font-editorial mt-1 text-2xl font-medium">
                  {editingDoctor.name} ({editingDoctor.clinic.name})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoctor(null)}
                className="rounded border border-[var(--border-strong)] px-3 py-1 text-xs font-medium"
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              {DAY_NAMES.map((dayLabel, dow) => {
                const draft = shiftTimes[dow] ?? {
                  clinicId: editingDoctor.clinicId,
                  startTime: "09:00",
                  endTime: "17:00",
                };
                const sched = editingDoctor.schedules.find(
                  (s) => s.dayOfWeek === dow && s.clinicId === draft.clinicId
                );
                const isActive = Boolean(sched?.isActive);
                return (
                  <div
                    key={dayLabel}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs"
                  >
                    <span className="w-10 font-code font-semibold">{dayLabel}</span>
                    <select
                      aria-label={`${dayLabel} clinic`}
                      value={draft.clinicId}
                      onChange={(e) => {
                        const nextClinicId = e.target.value;
                        const match = editingDoctor.schedules.find(
                          (s) => s.dayOfWeek === dow && s.clinicId === nextClinicId
                        );
                        setShiftTimes((prev) => ({
                          ...prev,
                          [dow]: {
                            clinicId: nextClinicId,
                            startTime: match?.startTime ?? draft.startTime,
                            endTime: match?.endTime ?? draft.endTime,
                          },
                        }));
                      }}
                      className="rounded border border-[var(--border-strong)] bg-white px-2 py-1 text-xs"
                    >
                      {clinics.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <input
                        aria-label={`${dayLabel} start time`}
                        type="time"
                        value={draft.startTime}
                        onChange={(e) =>
                          setShiftTimes((prev) => ({
                            ...prev,
                            [dow]: { ...draft, startTime: e.target.value },
                          }))
                        }
                        className="rounded border border-[var(--border-strong)] px-2 py-1 font-code text-xs"
                      />
                      <span>–</span>
                      <input
                        aria-label={`${dayLabel} end time`}
                        type="time"
                        value={draft.endTime}
                        onChange={(e) =>
                          setShiftTimes((prev) => ({
                            ...prev,
                            [dow]: { ...draft, endTime: e.target.value },
                          }))
                        }
                        className="rounded border border-[var(--border-strong)] px-2 py-1 font-code text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isActive && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            upsertDayShift(
                              editingDoctor,
                              dow,
                              draft.clinicId,
                              true,
                              draft.startTime,
                              draft.endTime
                            )
                          }
                          className="rounded border border-[var(--brand-primary)] px-2.5 py-1 font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                        >
                          Save
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          upsertDayShift(
                            editingDoctor,
                            dow,
                            draft.clinicId,
                            !isActive,
                            draft.startTime,
                            draft.endTime
                          )
                        }
                        className={`rounded border px-3 py-1 font-medium ${
                          isActive
                            ? "border-[#E5B4B4] text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                            : "border-[#BFE0D0] bg-[var(--status-success-bg)] text-[var(--status-success)]"
                        }`}
                      >
                        {isActive ? "Turn Off" : "Enable"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
