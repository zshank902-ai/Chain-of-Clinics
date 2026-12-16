import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../backend/services/db";
import { addDays, formatLocalDate, generateTimeSlots } from "../shared/date-utils";
import { ROLES } from "../shared/types";

// Deterministic PRNG so seeded operational metrics stay consistent across resets
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLINICS_DATA = [
  {
    code: "CENTRAL",
    name: "Central Downtown Clinic",
    address: "420 Market St, Suite 100",
    phone: "(555) 210-4100",
    openTime: "08:00",
    closeTime: "18:00",
    loadFactor: 0.82, // Highest volume flagship
  },
  {
    code: "NORTH",
    name: "Northside Medical Center",
    address: "1180 Oakridge Blvd",
    phone: "(555) 210-4200",
    openTime: "08:00",
    closeTime: "18:00",
    loadFactor: 0.74,
  },
  {
    code: "WEST",
    name: "Westgate Health Clinic",
    address: "755 Westgate Ave",
    phone: "(555) 210-4300",
    openTime: "08:00",
    closeTime: "17:30",
    loadFactor: 0.58,
  },
  {
    code: "HARBOR",
    name: "Harborview Clinic",
    address: "210 Pier Point Rd",
    phone: "(555) 210-4400",
    openTime: "08:30",
    closeTime: "17:30",
    loadFactor: 0.46,
  },
  {
    code: "EAST",
    name: "Eastpark Family Practice",
    address: "940 Elmhurst Way",
    phone: "(555) 210-4500",
    openTime: "08:00",
    closeTime: "17:30",
    loadFactor: 0.42, // Spare capacity for cross-clinic overflow
  },
] as const;

// Exact 22 doctors distributed across the 5 clinics (5 + 5 + 4 + 4 + 4 = 22)
const DOCTORS_DATA = [
  // Central Downtown (5)
  { clinicCode: "CENTRAL", name: "Dr. Mei Lin", email: "dr.lin@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 5], start: "08:00", end: "16:40", bio: "Primary care physician focused on preventive chronic care." },
  { clinicCode: "CENTRAL", name: "Dr. Arjun Patel", email: "dr.patel@clinicchain.local", specialty: "Cardiology", slotDurationMin: 30, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", bio: "Non-invasive cardiology and hypertension management." },
  { clinicCode: "CENTRAL", name: "Dr. Hannah Brooks", email: "dr.brooks@clinicchain.local", specialty: "Pediatrics", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 6], start: "08:20", end: "16:20", bio: "Pediatric wellness, immunizations, and acute visits." },
  { clinicCode: "CENTRAL", name: "Dr. David Kim", email: "dr.kim@clinicchain.local", specialty: "Dermatology", slotDurationMin: 20, days: [1, 2, 4, 5, 6], start: "09:00", end: "17:00", bio: "Clinical dermatology and skin lesion evaluation." },
  { clinicCode: "CENTRAL", name: "Dr. Sofia Morales", email: "dr.morales@clinicchain.local", specialty: "ENT", slotDurationMin: 20, days: [0, 1, 3, 4, 5], start: "08:40", end: "16:40", bio: "Ear, nose, throat diagnostics and sinus care." },

  // Northside Medical (5)
  { clinicCode: "NORTH", name: "Dr. Samuel Okafor", email: "dr.okafor@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 5], start: "08:00", end: "16:40", bio: "Family medicine and same-day acute care." },
  { clinicCode: "NORTH", name: "Dr. Claire Bennett", email: "dr.bennett@clinicchain.local", specialty: "Pediatrics", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 6], start: "08:20", end: "16:40", bio: "Childhood asthma, developmental screenings, and acute care." },
  { clinicCode: "NORTH", name: "Dr. Tariq Al-Mansoor", email: "dr.almansoor@clinicchain.local", specialty: "Orthopedics", slotDurationMin: 30, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", bio: "Sports injury and musculoskeletal joint evaluations." },
  { clinicCode: "NORTH", name: "Dr. Nadia Kowalski", email: "dr.kowalski@clinicchain.local", specialty: "Dermatology", slotDurationMin: 20, days: [1, 3, 4, 5, 6], start: "09:00", end: "16:40", bio: "Eczema, dermatitis, and outpatient dermatology." },
  { clinicCode: "NORTH", name: "Dr. Ryan Gallagher", email: "dr.gallagher@clinicchain.local", specialty: "Cardiology", slotDurationMin: 30, days: [0, 2, 3, 4, 5], start: "08:30", end: "16:30", bio: "Preventive cardiology and ECG follow-ups." },

  // Westgate Health (4)
  { clinicCode: "WEST", name: "Dr. Priya Nair", email: "dr.nair@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 5], start: "08:20", end: "16:40", bio: "Adult primary care and metabolic health." },
  { clinicCode: "WEST", name: "Dr. Lucas Fernandez", email: "dr.fernandez@clinicchain.local", specialty: "Orthopedics", slotDurationMin: 30, days: [1, 2, 3, 4, 6], start: "09:00", end: "17:00", bio: "Fracture follow-up and spine care." },
  { clinicCode: "WEST", name: "Dr. Amira Hassan", email: "dr.hassan@clinicchain.local", specialty: "Pediatrics", slotDurationMin: 20, days: [0, 1, 2, 4, 5], start: "08:40", end: "16:40", bio: "Adolescent and newborn outpatient pediatrics." },
  { clinicCode: "WEST", name: "Dr. Thomas Wright", email: "dr.wright@clinicchain.local", specialty: "ENT", slotDurationMin: 20, days: [1, 2, 3, 5, 6], start: "09:00", end: "16:40", bio: "Audiology referrals and chronic throat conditions." },

  // Harborview Clinic (4)
  { clinicCode: "HARBOR", name: "Dr. Grace Chen", email: "dr.chen@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 6], start: "08:30", end: "16:30", bio: "Comprehensive adult and senior primary care." },
  { clinicCode: "HARBOR", name: "Dr. Matteo Rossi", email: "dr.rossi@clinicchain.local", specialty: "Cardiology", slotDurationMin: 30, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", bio: "Arrhythmia monitoring and cardiac risk assessment." },
  { clinicCode: "HARBOR", name: "Dr. Fatima Zahra", email: "dr.zahra@clinicchain.local", specialty: "Dermatology", slotDurationMin: 20, days: [0, 1, 3, 4, 5], start: "08:40", end: "16:20", bio: "Medical dermatology and allergy patch testing." },
  { clinicCode: "HARBOR", name: "Dr. Owen Campbell", email: "dr.campbell@clinicchain.local", specialty: "ENT", slotDurationMin: 20, days: [1, 2, 4, 5, 6], start: "09:00", end: "16:40", bio: "Pediatric and adult ENT consultations." },

  // Eastpark Family (4)
  { clinicCode: "EAST", name: "Dr. Evelyn Park", email: "dr.park@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 1, 2, 3, 4, 5], start: "08:00", end: "16:40", bio: "Family physician with same-day walk-in capacity." },
  { clinicCode: "EAST", name: "Dr. Daniel Mensah", email: "dr.mensah@clinicchain.local", specialty: "Pediatrics", slotDurationMin: 20, days: [0, 1, 2, 3, 5, 6], start: "08:20", end: "16:20", bio: "Routine pediatric checkups and acute illness visits." },
  { clinicCode: "EAST", name: "Dr. Laura Novak", email: "dr.novak@clinicchain.local", specialty: "Orthopedics", slotDurationMin: 30, days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", bio: "Physical rehabilitation and joint pain clinic." },
  { clinicCode: "EAST", name: "Dr. Kenji Takahashi", email: "dr.takahashi@clinicchain.local", specialty: "General Practice", slotDurationMin: 20, days: [0, 2, 3, 4, 5, 6], start: "08:40", end: "16:40", bio: "Preventive care and minor outpatient procedures." },
] as const;

const DEMO_PATIENTS = [
  { fullName: "Sara Jenkins", email: "patient.sara@clinicchain.local", phone: "(555) 401-1001", dob: "1991-04-12" },
  { fullName: "Omar Farooq", email: "patient.omar@clinicchain.local", phone: "(555) 401-1002", dob: "1986-09-23" },
  { fullName: "Elena Vance", email: "patient.elena@clinicchain.local", phone: "(555) 401-1003", dob: "1994-11-05" },
  { fullName: "Marcus Reid", email: "patient.marcus@clinicchain.local", phone: "(555) 401-1004", dob: "1979-02-18" },
  { fullName: "Priya Kapoor", email: "patient.priya@clinicchain.local", phone: "(555) 401-1005", dob: "1989-07-30" },
] as const;

const FIRST_NAMES = [
  "Liam", "Noah", "Emma", "Olivia", "Ava", "Sophia", "Isabella", "Mia", "Ethan", "Mason",
  "Lucas", "Aiden", "Chloe", "Zoe", "Layla", "Amina", "Yusuf", "Zainab", "Rohan", "Ananya",
  "Julian", "Caleb", "Nora", "Hazel", "Clara", "Isaac", "Gabriel", "Maya", "Naomi", "Leo",
];

const LAST_NAMES = [
  "Carter", "Mitchell", "Perez", "Roberts", "Turner", "Phillips", "Evans", "Edwards", "Collins", "Stewart",
  "Sanchez", "Morris", "Rogers", "Reed", "Cook", "Morgan", "Bell", "Murphy", "Bailey", "Rivera",
  "Cooper", "Richardson", "Cox", "Howard", "Ward", "Torres", "Peterson", "Gray", "Ramirez", "James",
];

const VISIT_REASONS = [
  "Annual wellness exam",
  "Persistent cough & fever",
  "Blood pressure follow-up",
  "Skin rash consultation",
  "Joint pain evaluation",
  "Pediatric immunization",
  "Earache & sinus congestion",
  "Lab results review",
  "Medication refill check",
  "Routine physical clearance",
];

const NO_SHOW_REASONS = [
  "Forgot appointment (no reminder sent)",
  "Waited on hold earlier, assumed cancelled",
  "Transport / traffic delay",
  "Booked duplicate slot at another clinic",
  "Work schedule conflict",
];

const CANCEL_REASONS = [
  "Rescheduled via phone",
  "Symptoms resolved",
  "Moved to another branch",
  "Personal emergency",
];

async function main() {
  const rng = createRng(20261129);
  const today = new Date();
  const todayStr = formatLocalDate(today);

  console.log("Resetting existing records for clean idempotent seed...");
  await prisma.reminderLog.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.user.deleteMany();
  await prisma.doctorSchedule.deleteMany();
  await prisma.doctor.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.clinic.deleteMany();

  // Hash role passwords once per role (distinct salts automatically via bcrypt.hash)
  const adminHash = await bcrypt.hash("Admin!2026", 10);
  const deskHash = await bcrypt.hash("Desk!2026", 10);
  const doctorHash = await bcrypt.hash("Doctor!2026", 10);
  const patientHash = await bcrypt.hash("Patient!2026", 10);

  // 1. Seed 5 Clinics
  const clinicMap = new Map<string, { id: string; code: string; name: string; loadFactor: number }>();
  for (const c of CLINICS_DATA) {
    const created = await prisma.clinic.create({
      data: {
        code: c.code,
        name: c.name,
        address: c.address,
        phone: c.phone,
        openTime: c.openTime,
        closeTime: c.closeTime,
        isActive: true,
      },
    });
    clinicMap.set(c.code, { id: created.id, code: created.code, name: created.name, loadFactor: c.loadFactor });
  }
  console.log(`✓ Seeded ${clinicMap.size} clinics`);

  // 2. Seed Admin User
  const adminUser = await prisma.user.create({
    data: {
      email: "admin@clinicchain.local",
      passwordHash: adminHash,
      role: ROLES.ADMIN,
      name: "Dr. Rebecca Shaw (Chain Director)",
      isActive: true,
    },
  });

  // 3. Seed 5 Front Desk Users (1 per clinic)
  const deskClinics = ["CENTRAL", "NORTH", "WEST", "HARBOR", "EAST"];
  for (let i = 0; i < deskClinics.length; i++) {
    const clinic = clinicMap.get(deskClinics[i])!;
    await prisma.user.create({
      data: {
        email: `desk.clinic${i + 1}@clinicchain.local`,
        passwordHash: deskHash,
        role: ROLES.FRONT_DESK,
        name: `${clinic.name} Front Desk`,
        clinicId: clinic.id,
        isActive: true,
      },
    });
  }
  console.log("✓ Seeded 1 Admin + 5 Front Desk accounts");

  // 4. Seed 22 Doctors + their Schedules + Doctor User Accounts
  interface SeededDoctor {
    id: string;
    name: string;
    specialty: string;
    clinicId: string;
    clinicCode: string;
    slotDurationMin: number;
    loadFactor: number;
    schedules: Map<number, Array<{ startTime: string; endTime: string }>>;
  }

  const seededDoctors: SeededDoctor[] = [];
  for (const d of DOCTORS_DATA) {
    const clinic = clinicMap.get(d.clinicCode)!;
    const doctor = await prisma.doctor.create({
      data: {
        clinicId: clinic.id,
        name: d.name,
        specialty: d.specialty,
        bio: d.bio,
        slotDurationMin: d.slotDurationMin,
        isActive: true,
      },
    });

    const scheduleMap = new Map<number, Array<{ startTime: string; endTime: string }>>();
    for (const day of d.days) {
      await prisma.doctorSchedule.create({
        data: {
          doctorId: doctor.id,
          clinicId: clinic.id,
          dayOfWeek: day,
          startTime: d.start,
          endTime: d.end,
          isActive: true,
        },
      });
      scheduleMap.set(day, generateTimeSlots(d.start, d.end, d.slotDurationMin));
    }

    await prisma.user.create({
      data: {
        email: d.email,
        passwordHash: doctorHash,
        role: ROLES.DOCTOR,
        name: d.name,
        clinicId: clinic.id,
        doctorId: doctor.id,
        isActive: true,
      },
    });

    // Specialties like General Practice and Pediatrics run hotter
    const specialtyBoost =
      d.specialty === "General Practice" || d.specialty === "Pediatrics" ? 0.08 : -0.02;

    seededDoctors.push({
      id: doctor.id,
      name: doctor.name,
      specialty: d.specialty,
      clinicId: clinic.id,
      clinicCode: d.clinicCode,
      slotDurationMin: d.slotDurationMin,
      loadFactor: Math.min(0.92, Math.max(0.32, clinic.loadFactor + specialtyBoost)),
      schedules: scheduleMap,
    });
  }
  console.log(`✓ Seeded ${seededDoctors.length} doctors, schedules, and doctor accounts`);

  // 5. Seed 180 Patients (5 Demo Login Patients + 175 Imported Legacy Patients)
  const patientIds: string[] = [];
  for (const dp of DEMO_PATIENTS) {
    const patient = await prisma.patient.create({
      data: {
        fullName: dp.fullName,
        email: dp.email,
        phone: dp.phone,
        dateOfBirth: dp.dob,
        source: "IMPORTED",
      },
    });
    patientIds.push(patient.id);

    await prisma.user.create({
      data: {
        email: dp.email,
        passwordHash: patientHash,
        role: ROLES.PATIENT,
        name: dp.fullName,
        patientId: patient.id,
        isActive: true,
      },
    });
  }

  for (let i = 0; i < 175; i++) {
    const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
    const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    const year = 1955 + Math.floor(rng() * 52);
    const month = String(1 + Math.floor(rng() * 12)).padStart(2, "0");
    const day = String(1 + Math.floor(rng() * 28)).padStart(2, "0");
    const patient = await prisma.patient.create({
      data: {
        fullName: `${first} ${last}`,
        email: `${first.toLowerCase()}.${last.toLowerCase()}.${i + 100}@example.local`,
        phone: `(555) ${300 + Math.floor(i / 100)}-${String(1000 + i).padStart(4, "0")}`,
        dateOfBirth: `${year}-${month}-${day}`,
        source: "IMPORTED",
      },
    });
    patientIds.push(patient.id);
  }
  console.log(`✓ Seeded ${patientIds.length} patients (5 with demo login accounts)`);

  // 6. Seed 1,300+ Historical, Live Today, and Upcoming Appointments
  const usedActiveSlotKeys = new Set<string>();
  let bookingSeq = 1001;
  const nextBookingCode = () => `BK-${String(bookingSeq++).padStart(5, "0")}`;

  interface AppointmentSeedRow {
    bookingCode: string;
    clinicId: string;
    doctorId: string;
    patientId: string;
    appointmentDate: string;
    startTime: string;
    endTime: string;
    status: string;
    source: string;
    reason: string;
    cancellationReason: string | null;
    reminderStatus: string;
    checkedInAt: Date | null;
    completedAt: Date | null;
  }

  const appointmentsToInsert: AppointmentSeedRow[] = [];
  let historicalTotal = 0;
  let historicalNoShows = 0;

  // A. Past 60 days imported legacy history (-60 .. -1)
  for (let offset = -60; offset <= -1; offset++) {
    const dateObj = addDays(today, offset);
    const dateStr = formatLocalDate(dateObj);
    const dow = dateObj.getDay();

    // Mondays (1) and Tuesdays (2) have higher surge; weekends slightly lower
    const dayMultiplier = dow === 1 || dow === 2 ? 1.12 : dow === 0 || dow === 6 ? 0.65 : 0.95;

    for (const doc of seededDoctors) {
      const slots = doc.schedules.get(dow);
      if (!slots || slots.length === 0) continue;

      for (const slot of slots) {
        const hour = Number(slot.startTime.slice(0, 2));
        // Morning rush (09:00-11:59) vs quieter mid-afternoon (14:00-15:59)
        const timeFactor = hour >= 9 && hour <= 11 ? 1.15 : hour >= 14 && hour <= 15 ? 0.72 : 0.9;
        // Scale to yield ~1,250-1,450 realistic historical rows across 60 days
        const fillProb = Math.min(0.88, doc.loadFactor * dayMultiplier * timeFactor * 0.24);
        if (rng() > fillProb) continue;

        const key = `${doc.id}|${dateStr}|${slot.startTime}`;
        if (usedActiveSlotKeys.has(key)) continue;

        const patientId = patientIds[Math.floor(rng() * patientIds.length)];
        const reason = VISIT_REASONS[Math.floor(rng() * VISIT_REASONS.length)];
        const sourceRoll = rng();
        const source = sourceRoll < 0.68 ? "PHONE" : sourceRoll < 0.92 ? "WALK_IN" : "ONLINE";

        // Calibrated ~18.2% NO_SHOW rate on historical bookings (pre-system baseline)
        const statusRoll = rng();
        let status = "COMPLETED";
        let cancellationReason: string | null = null;
        let checkedInAt: Date | null = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), hour, 0);
        let completedAt: Date | null = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate(), hour, doc.slotDurationMin);

        if (statusRoll < 0.182) {
          status = "NO_SHOW";
          cancellationReason = NO_SHOW_REASONS[Math.floor(rng() * NO_SHOW_REASONS.length)];
          checkedInAt = null;
          completedAt = null;
          historicalNoShows++;
        } else if (statusRoll < 0.24) {
          status = "CANCELLED";
          cancellationReason = CANCEL_REASONS[Math.floor(rng() * CANCEL_REASONS.length)];
          checkedInAt = null;
          completedAt = null;
        }

        if (status !== "CANCELLED") {
          usedActiveSlotKeys.add(key);
        }

        historicalTotal++;
        appointmentsToInsert.push({
          bookingCode: nextBookingCode(),
          clinicId: doc.clinicId,
          doctorId: doc.id,
          patientId,
          appointmentDate: dateStr,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status,
          source,
          reason,
          cancellationReason,
          reminderStatus: source === "ONLINE" && rng() > 0.35 ? "CONFIRMED" : "NONE",
          checkedInAt,
          completedAt,
        });
      }
    }
  }

  // B. Today's live queue across all 5 clinics (offset = 0)
  const todayDow = today.getDay();
  for (const doc of seededDoctors) {
    const slots = doc.schedules.get(todayDow);
    if (!slots || slots.length === 0) continue;

    // Pick 3-4 spread-out slots today per active doctor, leaving plenty open to book
    const candidateIndices = [1, 3, 5, 7, 10, 12].filter((idx) => idx < slots.length);
    for (let j = 0; j < candidateIndices.length; j++) {
      if (rng() > 0.65) continue;
      const slot = slots[candidateIndices[j]];
      const key = `${doc.id}|${todayStr}|${slot.startTime}`;
      if (usedActiveSlotKeys.has(key)) continue;
      usedActiveSlotKeys.add(key);

      const patientId = patientIds[Math.floor(rng() * patientIds.length)];
      const reason = VISIT_REASONS[Math.floor(rng() * VISIT_REASONS.length)];
      const source = rng() < 0.55 ? "ONLINE" : rng() < 0.8 ? "WALK_IN" : "PHONE";

      let status = "BOOKED";
      let reminderStatus = "SENT";
      let checkedInAt: Date | null = null;
      let completedAt: Date | null = null;

      if (j === 0) {
        status = "COMPLETED";
        checkedInAt = new Date();
        completedAt = new Date();
        reminderStatus = "CONFIRMED";
      } else if (j === 1) {
        status = "IN_PROGRESS";
        checkedInAt = new Date();
        reminderStatus = "CONFIRMED";
      } else if (j === 2) {
        status = "CHECKED_IN";
        checkedInAt = new Date();
        reminderStatus = "CONFIRMED";
      } else if (j === 3 && rng() < 0.25) {
        status = "NO_SHOW";
        reminderStatus = "SENT";
      }

      appointmentsToInsert.push({
        bookingCode: nextBookingCode(),
        clinicId: doc.clinicId,
        doctorId: doc.id,
        patientId,
        appointmentDate: todayStr,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status,
        source,
        reason,
        cancellationReason: status === "NO_SHOW" ? "Did not arrive within grace window" : null,
        reminderStatus,
        checkedInAt,
        completedAt,
      });
    }
  }

  // C. Upcoming 10 days (+1 .. +10), including guaranteed bookings for the 5 demo patients
  for (let i = 0; i < DEMO_PATIENTS.length; i++) {
    const patientId = patientIds[i];
    const targetDate = addDays(today, i + 1);
    const dateStr = formatLocalDate(targetDate);
    const dow = targetDate.getDay();

    const availableDoctor = seededDoctors.find((d) => {
      const s = d.schedules.get(dow);
      return s && s.length > 2 && !usedActiveSlotKeys.has(`${d.id}|${dateStr}|${s[2].startTime}`);
    });

    if (availableDoctor) {
      const slot = availableDoctor.schedules.get(dow)![2];
      usedActiveSlotKeys.add(`${availableDoctor.id}|${dateStr}|${slot.startTime}`);
      appointmentsToInsert.push({
        bookingCode: nextBookingCode(),
        clinicId: availableDoctor.clinicId,
        doctorId: availableDoctor.id,
        patientId,
        appointmentDate: dateStr,
        startTime: slot.startTime,
        endTime: slot.endTime,
        status: "BOOKED",
        source: "ONLINE",
        reason: VISIT_REASONS[i % VISIT_REASONS.length],
        cancellationReason: null,
        reminderStatus: i % 2 === 0 ? "CONFIRMED" : "SCHEDULED",
        checkedInAt: null,
        completedAt: null,
      });
    }
  }

  for (let offset = 1; offset <= 10; offset++) {
    const dateObj = addDays(today, offset);
    const dateStr = formatLocalDate(dateObj);
    const dow = dateObj.getDay();

    for (const doc of seededDoctors) {
      const slots = doc.schedules.get(dow);
      if (!slots || slots.length === 0) continue;

      for (const slot of slots) {
        if (rng() > doc.loadFactor * 0.14) continue;
        const key = `${doc.id}|${dateStr}|${slot.startTime}`;
        if (usedActiveSlotKeys.has(key)) continue;
        usedActiveSlotKeys.add(key);

        const patientId = patientIds[Math.floor(rng() * patientIds.length)];
        appointmentsToInsert.push({
          bookingCode: nextBookingCode(),
          clinicId: doc.clinicId,
          doctorId: doc.id,
          patientId,
          appointmentDate: dateStr,
          startTime: slot.startTime,
          endTime: slot.endTime,
          status: "BOOKED",
          source: rng() < 0.72 ? "ONLINE" : "PHONE",
          reason: VISIT_REASONS[Math.floor(rng() * VISIT_REASONS.length)],
          cancellationReason: null,
          reminderStatus: offset <= 2 ? (rng() < 0.7 ? "CONFIRMED" : "SENT") : "SCHEDULED",
          checkedInAt: null,
          completedAt: null,
        });
      }
    }
  }

  // Insert appointments in chunks (SQLite parameter limits)
  const CHUNK_SIZE = 200;
  for (let i = 0; i < appointmentsToInsert.length; i += CHUNK_SIZE) {
    await prisma.appointment.createMany({
      data: appointmentsToInsert.slice(i, i + CHUNK_SIZE),
    });
  }

  // 7. Seed ReminderLogs for upcoming & today's appointments with SENT/CONFIRMED reminders
  const remindedAppointments = await prisma.appointment.findMany({
    where: {
      reminderStatus: { in: ["SENT", "CONFIRMED"] },
    },
    include: { clinic: true, doctor: true },
    take: 150,
  });

  if (remindedAppointments.length > 0) {
    await prisma.reminderLog.createMany({
      data: remindedAppointments.map((appt, idx) => ({
        appointmentId: appt.id,
        channel: idx % 3 === 0 ? "EMAIL" : "SMS",
        windowType: idx % 4 === 0 ? "2H" : "24H",
        status: appt.reminderStatus,
        messagePreview: `Reminder: Visit with ${appt.doctor.name} at ${appt.clinic.name} on ${appt.appointmentDate} at ${appt.startTime}. Reply C to confirm.`,
        sentAt: new Date(),
      })),
    });
  }

  // 8. Seed initial ImportBatch audit record
  await prisma.importBatch.create({
    data: {
      uploadedById: adminUser.id,
      type: "HISTORY",
      fileName: "legacy_patients_and_history_60d.csv",
      totalRows: historicalTotal + patientIds.length,
      insertedRows: historicalTotal + patientIds.length,
      skippedRows: 0,
      errorSummary: "Initial clinic chain migration: 180 patients and 60 days of appointment history imported.",
    },
  });

  const noShowPct = historicalTotal > 0 ? ((historicalNoShows / historicalTotal) * 100).toFixed(1) : "0.0";
  console.log(`✓ Seeded ${appointmentsToInsert.length} total appointments`);
  console.log(`  - Past 60 days history: ${historicalTotal} (${historicalNoShows} no-shows = ${noShowPct}%)`);
  console.log(`  - Reminder logs: ${remindedAppointments.length}`);
  console.log("✓ Seeded initial CSV ImportBatch audit log");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
