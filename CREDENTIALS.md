# Seeded Credentials Reference (All 4 Panels)

All accounts below are seeded with `bcryptjs`-hashed passwords in SQLite (`dev.db`) and verified server-side via `/api/auth/login` with signed `HttpOnly` JWT session cookies.

## 1. Admin Panel (`/admin`)
| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| `ADMIN` | Dr. Rebecca Shaw (Chain Director) | `admin@clinicchain.local` | `Admin!2026` |

## 2. Front Desk Panel (`/desk` — 5 Clinics)
| Role | Branch | Email | Password |
| :--- | :--- | :--- | :--- |
| `FRONT_DESK` | Central Downtown Clinic | `desk.clinic1@clinicchain.local` | `Desk!2026` |
| `FRONT_DESK` | Northside Medical Center | `desk.clinic2@clinicchain.local` | `Desk!2026` |
| `FRONT_DESK` | Westgate Health Clinic | `desk.clinic3@clinicchain.local` | `Desk!2026` |
| `FRONT_DESK` | Harborview Clinic | `desk.clinic4@clinicchain.local` | `Desk!2026` |
| `FRONT_DESK` | Eastpark Family Practice | `desk.clinic5@clinicchain.local` | `Desk!2026` |

## 3. Doctor Panel (`/doctor` — All 22 Doctors)
All 22 doctor accounts use password: `Doctor!2026`

| Clinic | Doctor | Specialty | Email |
| :--- | :--- | :--- | :--- |
| Central Downtown | Dr. Mei Lin | General Practice | `dr.lin@clinicchain.local` |
| Central Downtown | Dr. Arjun Patel | Cardiology | `dr.patel@clinicchain.local` |
| Central Downtown | Dr. Hannah Brooks | Pediatrics | `dr.brooks@clinicchain.local` |
| Central Downtown | Dr. David Kim | Dermatology | `dr.kim@clinicchain.local` |
| Central Downtown | Dr. Sofia Morales | ENT | `dr.morales@clinicchain.local` |
| Northside Medical | Dr. Samuel Okafor | General Practice | `dr.okafor@clinicchain.local` |
| Northside Medical | Dr. Claire Bennett | Pediatrics | `dr.bennett@clinicchain.local` |
| Northside Medical | Dr. Tariq Al-Mansoor | Orthopedics | `dr.almansoor@clinicchain.local` |
| Northside Medical | Dr. Nadia Kowalski | Dermatology | `dr.kowalski@clinicchain.local` |
| Northside Medical | Dr. Ryan Gallagher | Cardiology | `dr.gallagher@clinicchain.local` |
| Westgate Health | Dr. Priya Nair | General Practice | `dr.nair@clinicchain.local` |
| Westgate Health | Dr. Lucas Fernandez | Orthopedics | `dr.fernandez@clinicchain.local` |
| Westgate Health | Dr. Amira Hassan | Pediatrics | `dr.hassan@clinicchain.local` |
| Westgate Health | Dr. Thomas Wright | ENT | `dr.wright@clinicchain.local` |
| Harborview Clinic | Dr. Grace Chen | General Practice | `dr.chen@clinicchain.local` |
| Harborview Clinic | Dr. Matteo Rossi | Cardiology | `dr.rossi@clinicchain.local` |
| Harborview Clinic | Dr. Fatima Zahra | Dermatology | `dr.zahra@clinicchain.local` |
| Harborview Clinic | Dr. Owen Campbell | ENT | `dr.campbell@clinicchain.local` |
| Eastpark Family | Dr. Evelyn Park | General Practice | `dr.park@clinicchain.local` |
| Eastpark Family | Dr. Daniel Mensah | Pediatrics | `dr.mensah@clinicchain.local` |
| Eastpark Family | Dr. Laura Novak | Orthopedics | `dr.novak@clinicchain.local` |
| Eastpark Family | Dr. Kenji Takahashi | General Practice | `dr.takahashi@clinicchain.local` |

## 4. Patient Portal (`/my-appointments` & `/book`)
Sample seeded patient accounts (new patients can also self-register at `/register`):

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| `PATIENT` | Sara Jenkins | `patient.sara@clinicchain.local` | `Patient!2026` |
| `PATIENT` | Omar Farooq | `patient.omar@clinicchain.local` | `Patient!2026` |
| `PATIENT` | Elena Vance | `patient.elena@clinicchain.local` | `Patient!2026` |
| `PATIENT` | Marcus Reid | `patient.marcus@clinicchain.local` | `Patient!2026` |
| `PATIENT` | Priya Kapoor | `patient.priya@clinicchain.local` | `Patient!2026` |
