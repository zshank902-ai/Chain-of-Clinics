import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import bcrypt from "bcryptjs";
import { prisma } from "../backend/services/db";
import { ROLES } from "../shared/types";

const NPPES_API_BASE = "https://npiregistry.cms.hhs.gov/api/?version=2.1";

const DEFAULT_SPECIALTY_QUERIES = [
  "Family Medicine",
  "Internal Medicine",
  "Pediatrics",
  "Cardiovascular Disease",
  "Dermatology",
  "Orthopaedic Surgery",
  "Otolaryngology",
];

interface NppesAddress {
  address_purpose?: string;
  address_1?: string;
  address_2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  telephone_number?: string;
}

interface NppesTaxonomy {
  code?: string;
  desc?: string;
  primary?: boolean;
  state?: string;
  license?: string;
}

interface NppesResult {
  number: string;
  enumeration_type: "NPI-1" | "NPI-2";
  basic?: {
    first_name?: string;
    middle_name?: string;
    last_name?: string;
    credential?: string;
    organization_name?: string;
    status?: string;
  };
  addresses?: NppesAddress[];
  taxonomies?: NppesTaxonomy[];
}

interface ImportedClinicRecord {
  npi: string;
  code: string;
  name: string;
  address: string;
  zip: string;
  phone: string;
  openTime: string;
  closeTime: string;
}

interface ImportedDoctorRecord {
  npi: string;
  name: string;
  email: string;
  specialty: string;
  clinicCode: string;
  slotDurationMin: number;
  bio: string;
  days: number[];
  startTime: string;
  endTime: string;
}

function titleCase(input: string): string {
  const UPPER_KEEP = new Set(["LLC", "PC", "PA", "MD", "DO", "NP", "ENT", "II", "III", "IV"]);
  return input
    .trim()
    .split(/\s+/)
    .map((word) => {
      const clean = word.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      if (UPPER_KEEP.has(clean)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

function formatCredential(raw?: string): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/\./g, "").replace(/,+$/, "").trim();
  if (!cleaned) return "";
  return cleaned;
}

function formatPhone(raw?: string): string {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return raw?.trim() && raw.trim().length >= 7 ? raw.trim() : "(555) 200-0000";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16) || "provider";
}

function pickLocationAddress(addresses?: NppesAddress[]): NppesAddress | null {
  if (!addresses || addresses.length === 0) return null;
  return (
    addresses.find((a) => a.address_purpose === "LOCATION" && a.address_1) ??
    addresses.find((a) => Boolean(a.address_1)) ??
    null
  );
}

function pickPrimaryTaxonomy(taxonomies?: NppesTaxonomy[]): NppesTaxonomy | null {
  if (!taxonomies || taxonomies.length === 0) return null;
  return taxonomies.find((t) => t.primary) ?? taxonomies[0] ?? null;
}

async function queryNppes(params: Record<string, string | number>): Promise<NppesResult[]> {
  const url = new URL(NPPES_API_BASE);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, String(v));
  }

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`NPPES API returned HTTP ${res.status} for ${url.toString()}`);
  }
  const data = (await res.json()) as {
    Errors?: Array<{ description?: string }>;
    results?: NppesResult[];
  };
  if (data.Errors && data.Errors.length > 0) {
    throw new Error(
      `NPPES API error: ${data.Errors.map((e) => e.description).join("; ")}`
    );
  }
  return Array.isArray(data.results) ? data.results : [];
}

async function fetchRealClinics(
  city: string,
  state: string,
  targetCount: number
): Promise<ImportedClinicRecord[]> {
  const seenNpis = new Set<string>();
  const clinics: ImportedClinicRecord[] = [];

  const batches = [
    await queryNppes({
      enumeration_type: "NPI-2",
      city,
      state,
      taxonomy_description: "Clinic/Center*",
      address_purpose: "LOCATION",
      limit: Math.min(200, Math.max(40, targetCount * 8)),
    }),
    await queryNppes({
      enumeration_type: "NPI-2",
      city,
      state,
      address_purpose: "LOCATION",
      limit: Math.min(200, Math.max(60, targetCount * 10)),
    }),
  ];

  for (const list of batches) {
    for (const item of list) {
      if (clinics.length >= targetCount) break;
      if (seenNpis.has(item.number)) continue;
      if (item.basic?.status !== "A") continue;

      const orgName = item.basic?.organization_name?.trim();
      const taxDesc = pickPrimaryTaxonomy(item.taxonomies)?.desc ?? "";
      const addr = pickLocationAddress(item.addresses);
      if (!orgName || !addr?.address_1 || !addr.city || !addr.state) continue;
      if (/laboratory|pathology/i.test(taxDesc) || /^\d+$/.test(orgName)) continue;

      seenNpis.add(item.number);
      const zip = (addr.postal_code ?? "").slice(0, 5);
      const street = [titleCase(addr.address_1), addr.address_2 ? titleCase(addr.address_2) : ""]
        .filter(Boolean)
        .join(", ");

      clinics.push({
        npi: item.number,
        code: `${state.toUpperCase()}-${clinics.length + 1}`,
        name: titleCase(orgName),
        address: `${street}, ${titleCase(addr.city)}, ${addr.state.toUpperCase()}${zip ? ` ${zip}` : ""}`,
        zip,
        phone: formatPhone(addr.telephone_number),
        openTime: "08:00",
        closeTime: "18:00",
      });
    }
  }

  return clinics;
}

async function fetchRealDoctors(
  city: string,
  state: string,
  targetCount: number,
  clinics: ImportedClinicRecord[]
): Promise<ImportedDoctorRecord[]> {
  const seenNpis = new Set<string>();
  const usedEmails = new Set<string>();
  const doctors: ImportedDoctorRecord[] = [];

  const clinicByZip = new Map<string, ImportedClinicRecord>();
  for (const c of clinics) {
    if (c.zip && !clinicByZip.has(c.zip)) {
      clinicByZip.set(c.zip, c);
    }
  }

  const perSpecialtyTarget = Math.max(
    1,
    Math.ceil(targetCount / DEFAULT_SPECIALTY_QUERIES.length)
  );
  const fetchLimit = Math.min(50, Math.max(10, perSpecialtyTarget * 4));

  const pools = await Promise.all(
    DEFAULT_SPECIALTY_QUERIES.map(async (specialtyQuery) => ({
      specialtyQuery,
      results: await queryNppes({
        enumeration_type: "NPI-1",
        city,
        state,
        taxonomy_description: `${specialtyQuery}*`,
        address_purpose: "LOCATION",
        limit: fetchLimit,
      }),
    }))
  );

  const tryAddDoctor = (item: NppesResult, fallbackSpecialty: string): boolean => {
    if (doctors.length >= targetCount) return false;
    if (seenNpis.has(item.number)) return false;
    if (item.basic?.status !== "A") return false;

    const first = item.basic?.first_name?.trim();
    const last = item.basic?.last_name?.trim();
    if (!first || !last) return false;

    const tax = pickPrimaryTaxonomy(item.taxonomies);
    const specialty = tax?.desc?.trim() || fallbackSpecialty;
    const addr = pickLocationAddress(item.addresses);
    const zip = (addr?.postal_code ?? "").slice(0, 5);

    const matchedClinic =
      (zip ? clinicByZip.get(zip) : undefined) ??
      clinics[doctors.length % clinics.length];

    const credential = formatCredential(item.basic?.credential);
    const displayName = credential
      ? `Dr. ${titleCase(first)} ${titleCase(last)}, ${credential}`
      : `Dr. ${titleCase(first)} ${titleCase(last)}`;

    let email = `dr.${slugify(last)}.${item.number.slice(-4)}@clinic.local`;
    if (usedEmails.has(email)) {
      email = `dr.${slugify(first)}.${slugify(last)}.${item.number.slice(-4)}@clinic.local`;
    }
    usedEmails.add(email);
    seenNpis.add(item.number);

    const isLongSlot = /cardio|orthop|surg/i.test(specialty);
    const dayRotations = [
      [1, 2, 3, 4, 5],
      [0, 1, 2, 3, 4],
      [1, 2, 3, 5, 6],
    ];
    const days = dayRotations[doctors.length % dayRotations.length];

    const licenseNote =
      tax?.license && tax?.state ? ` · ${tax.state} Lic #${tax.license}` : "";

    doctors.push({
      npi: item.number,
      name: displayName,
      email,
      specialty,
      clinicCode: matchedClinic.code,
      slotDurationMin: isLongSlot ? 30 : 20,
      bio: `NPI ${item.number} · ${specialty}${licenseNote}`,
      days,
      startTime: "09:00",
      endTime: "17:00",
    });
    return true;
  };

  // Pass 1: pull balanced counts per specialty
  for (const pool of pools) {
    let addedForSpecialty = 0;
    for (const item of pool.results) {
      if (addedForSpecialty >= perSpecialtyTarget || doctors.length >= targetCount) {
        break;
      }
      if (tryAddDoctor(item, pool.specialtyQuery)) {
        addedForSpecialty++;
      }
    }
  }

  // Pass 2: fill any remaining target slots across pools
  for (const pool of pools) {
    for (const item of pool.results) {
      if (doctors.length >= targetCount) break;
      tryAddDoctor(item, pool.specialtyQuery);
    }
  }

  return doctors;
}

async function applyToDatabase(params: {
  clinics: ImportedClinicRecord[];
  doctors: ImportedDoctorRecord[];
  reset: boolean;
  adminEmail: string;
  adminPassword: string;
}) {
  const { clinics, doctors, reset, adminEmail, adminPassword } = params;

  if (reset) {
    console.log("Clearing existing database records (--reset)...");
    await prisma.reminderLog.deleteMany();
    await prisma.appointment.deleteMany();
    await prisma.importBatch.deleteMany();
    await prisma.user.deleteMany();
    await prisma.doctorSchedule.deleteMany();
    await prisma.doctor.deleteMany();
    await prisma.patient.deleteMany();
    await prisma.clinic.deleteMany();
  }

  const adminHash = await bcrypt.hash(adminPassword, 10);

  await prisma.user.upsert({
    where: { email: adminEmail.toLowerCase() },
    update: { passwordHash: adminHash, isActive: true },
    create: {
      email: adminEmail.toLowerCase(),
      passwordHash: adminHash,
      role: ROLES.ADMIN,
      name: "Chain Administrator",
      isActive: true,
    },
  });

  const clinicIdByCode = new Map<string, string>();
  for (const c of clinics) {
    const clinic = await prisma.clinic.upsert({
      where: { code: c.code },
      update: {
        name: c.name,
        address: c.address,
        phone: c.phone,
        openTime: c.openTime,
        closeTime: c.closeTime,
        isActive: true,
      },
      create: {
        code: c.code,
        name: c.name,
        address: c.address,
        phone: c.phone,
        openTime: c.openTime,
        closeTime: c.closeTime,
        isActive: true,
      },
    });
    clinicIdByCode.set(c.code, clinic.id);
  }

  let createdDoctors = 0;
  for (const d of doctors) {
    const clinicId = clinicIdByCode.get(d.clinicCode);
    if (!clinicId) continue;

    const existingUser = await prisma.user.findUnique({
      where: { email: d.email },
      select: { id: true },
    });
    if (existingUser) continue;

    const randomDoctorPass = crypto.randomBytes(18).toString("base64url");
    const doctorHash = await bcrypt.hash(randomDoctorPass, 10);

    await prisma.$transaction(async (tx) => {
      const doctor = await tx.doctor.create({
        data: {
          clinicId,
          name: d.name,
          specialty: d.specialty,
          bio: d.bio,
          slotDurationMin: d.slotDurationMin,
          isActive: true,
        },
      });

      await tx.doctorSchedule.createMany({
        data: d.days.map((day) => ({
          doctorId: doctor.id,
          clinicId,
          dayOfWeek: day,
          startTime: d.startTime,
          endTime: d.endTime,
          isActive: true,
        })),
      });

      await tx.user.create({
        data: {
          email: d.email,
          passwordHash: doctorHash,
          role: ROLES.DOCTOR,
          name: d.name,
          clinicId,
          doctorId: doctor.id,
          isActive: true,
        },
      });
    });
    createdDoctors++;
  }

  console.log(`✓ Applied ${clinics.length} real clinics and ${createdDoctors} real doctors to database.`);
  console.log(`  Unique Admin ID (Email): ${adminEmail}`);
  console.log(`  Unique Admin Password:   ${adminPassword}`);
  console.log("  Note: No demo front-desk or patient accounts were created.");
}

function generateUniqueAdminCredentials(): { email: string; password: string } {
  const idSuffix = crypto.randomBytes(3).toString("hex");
  const pwPart = crypto.randomBytes(9).toString("base64url");
  return {
    email: `admin.${idSuffix}@meridian.clinic`,
    password: `Mrd!${pwPart}9`,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      city: { type: "string", default: "Chicago" },
      state: { type: "string", default: "IL" },
      clinics: { type: "string", default: "5" },
      doctors: { type: "string", default: "22" },
      out: { type: "string", default: "data/nppes-preview.json" },
      "from-file": { type: "string", default: "" },
      apply: { type: "boolean", default: false },
      reset: { type: "boolean", default: false },
      "admin-email": { type: "string", default: "" },
      "admin-password": { type: "string", default: "" },
    },
  });

  let clinics: ImportedClinicRecord[];
  let doctors: ImportedDoctorRecord[];

  const fromFile = values["from-file"].trim();
  if (fromFile) {
    const filePath = path.resolve(process.cwd(), fromFile);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      clinics?: ImportedClinicRecord[];
      doctors?: ImportedDoctorRecord[];
    };
    clinics = parsed.clinics ?? [];
    doctors = parsed.doctors ?? [];
    console.log(
      `Loaded ${clinics.length} clinics and ${doctors.length} doctors from ${filePath}.`
    );
  } else {
    const city = values.city.trim();
    const state = values.state.trim().toUpperCase();
    const clinicTarget = Math.max(1, Number.parseInt(values.clinics, 10) || 5);
    const doctorTarget = Math.max(1, Number.parseInt(values.doctors, 10) || 22);

    console.log(
      `Fetching real records from CMS NPPES API v2.1 for ${city}, ${state} (${clinicTarget} clinics, ${doctorTarget} doctors)...`
    );

    clinics = await fetchRealClinics(city, state, clinicTarget);
    if (clinics.length === 0) {
      throw new Error(`No active NPI-2 organizations found in ${city}, ${state}.`);
    }

    doctors = await fetchRealDoctors(city, state, doctorTarget, clinics);

    const outputPath = path.resolve(process.cwd(), values.out);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(
      outputPath,
      JSON.stringify(
        {
          fetchedAt: new Date().toISOString(),
          source: "CMS NPPES NPI Registry API v2.1",
          query: { city, state, clinicTarget, doctorTarget },
          clinics,
          doctors,
        },
        null,
        2
      )
    );

    console.log(`✓ Fetched ${clinics.length} real clinics and ${doctors.length} real physicians.`);
    console.log(`✓ Saved dataset preview to ${outputPath}`);
  }

  if (values.apply) {
    const generated = generateUniqueAdminCredentials();
    await applyToDatabase({
      clinics,
      doctors,
      reset: values.reset,
      adminEmail: values["admin-email"].trim() || generated.email,
      adminPassword: values["admin-password"].trim() || generated.password,
    });
  } else {
    console.log("Dry-run only (dev.db unchanged). Pass --apply (and optionally --reset) to load into SQLite.");
  }
}

main()
  .catch((err) => {
    console.error("NPPES import failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
