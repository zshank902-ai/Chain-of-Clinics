"use client";

import Papa from "papaparse";
import { useRef, useState } from "react";

interface ImportBatchItem {
  id: string;
  type: string;
  fileName: string;
  totalRows: number;
  insertedRows: number;
  skippedRows: number;
  errorSummary: string;
  createdAt: string;
  uploadedBy: { name: string; email: string };
}

const SAMPLE_PATIENTS_CSV = `fullName,phone,email,dateOfBirth
Avery Bennett,(555) 610-4401,avery.bennett.csv@example.local,1988-06-14
Nolan Rivera,(555) 610-4402,nolan.rivera.csv@example.local,1993-11-22`;

const SAMPLE_HISTORY_CSV = `clinicCode,doctorEmail,patientName,patientEmail,patientPhone,appointmentDate,startTime,status,source,reason,cancellationReason
CENTRAL,dr.lin@clinicchain.local,Avery Bennett,avery.bennett.csv@example.local,(555) 610-4401,2026-10-15,10:00,COMPLETED,PHONE,Annual physical,
EAST,dr.park@clinicchain.local,Nolan Rivera,nolan.rivera.csv@example.local,(555) 610-4402,2026-10-16,14:00,NO_SHOW,PHONE,Follow-up visit,Forgot appointment`;

export function CsvImportClient({
  initialBatches,
}: {
  initialBatches: ImportBatchItem[];
}) {
  const [importType, setImportType] = useState<"PATIENTS" | "HISTORY">("PATIENTS");
  const [fileName, setFileName] = useState("");
  const [parsedRows, setParsedRows] = useState<Array<Record<string, unknown>>>([]);
  const [batches, setBatches] = useState<ImportBatchItem[]>(initialBatches);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function downloadTemplate(kind: "PATIENTS" | "HISTORY") {
    const content = kind === "PATIENTS" ? SAMPLE_PATIENTS_CSV : SAMPLE_HISTORY_CSV;
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      kind === "PATIENTS" ? "patients-template.csv" : "appointments-history-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setResultMsg(null);
    setRowErrors([]);
    setFileName(file.name);

    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        if (res.errors.length > 0) {
          setError(`CSV parse issue: ${res.errors[0].message}`);
          setParsedRows([]);
          return;
        }
        const rows = res.data ?? [];
        if (rows.length > 500) {
          setError(
            `CSV contains ${rows.length} rows. Please split files into batches of at most 500 rows.`
          );
          setParsedRows([]);
          return;
        }
        setParsedRows(rows);
      },
      error: (err) => {
        setError(`Failed to read CSV: ${err.message}`);
        setParsedRows([]);
      },
    });
  }

  async function handleCommitImport() {
    if (parsedRows.length === 0) return;
    setSubmitting(true);
    setError(null);
    setResultMsg(null);

    try {
      const res = await fetch("/api/admin/import", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({
          type: importType,
          fileName: fileName || `${importType.toLowerCase()}.csv`,
          rows: parsedRows,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Import failed.");
        return;
      }

      setBatches((prev) => [data.batch, ...prev]);
      setRowErrors(data.errors ?? []);
      setResultMsg(
        `Imported ${data.batch.insertedRows} of ${data.batch.totalRows} rows (${data.batch.skippedRows} skipped).`
      );
      setParsedRows([]);
      setFileName("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch {
      setError("Network error while importing CSV.");
    } finally {
      setSubmitting(false);
    }
  }

  const previewColumns = parsedRows[0] ? Object.keys(parsedRows[0]) : [];

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border-hairline)] pb-5">
        <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
          Bulk Data Import
        </p>
        <h1 className="font-editorial mt-1 text-3xl font-medium">
          Import Patients &amp; Appointment History
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Upload patient rosters or past visit logs in CSV format. Duplicate emails and slot conflicts are skipped and logged below.
        </p>
      </div>

      <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {(["PATIENTS", "HISTORY"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setImportType(t);
                  setParsedRows([]);
                  setFileName("");
                  setResultMsg(null);
                  setError(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className={`min-h-[42px] rounded border px-4 py-2 text-xs font-semibold ${
                  importType === t
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-strong)] bg-white text-[var(--text-primary)]"
                }`}
              >
                {t === "PATIENTS" ? "1. Patients CSV" : "2. Appointment History CSV"}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => downloadTemplate("PATIENTS")}
              className="min-h-[38px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-xs hover:bg-[var(--bg-subtle)]"
            >
              Download Patients Template
            </button>
            <button
              type="button"
              onClick={() => downloadTemplate("HISTORY")}
              className="min-h-[38px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-xs hover:bg-[var(--bg-subtle)]"
            >
              Download History Template
            </button>
          </div>
        </div>

        <div className="rounded border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-5">
          <label htmlFor="csv-upload" className="block text-sm font-medium">
            Select {importType === "PATIENTS" ? "Patients" : "Historical Appointments"} CSV file
          </label>
          <p className="mt-1 font-code text-xs text-[var(--text-muted)]">
            {importType === "PATIENTS"
              ? "Columns: fullName, phone, email, dateOfBirth (YYYY-MM-DD)"
              : "Columns: clinicCode, doctorEmail, patientName, patientEmail, patientPhone, appointmentDate, startTime, status, source, reason, cancellationReason"}
          </p>
          <input
            ref={fileInputRef}
            id="csv-upload"
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="mt-3 block text-sm"
          />
        </div>

        {error && (
          <div className="rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]">
            {error}
          </div>
        )}
        {resultMsg && (
          <div className="rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)]">
            {resultMsg}
          </div>
        )}
        {rowErrors.length > 0 && (
          <div className="rounded border border-[#E8D5B0] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning)]">
            <div className="font-semibold">Skipped row notes:</div>
            <ul className="mt-1 list-disc pl-4">
              {rowErrors.map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          </div>
        )}

        {parsedRows.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">
                Preview ({parsedRows.length} rows parsed from <code className="font-code">{fileName}</code>)
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCommitImport}
                className="min-h-[42px] rounded bg-[var(--brand-primary)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {submitting ? "Importing..." : `Import ${parsedRows.length} Rows`}
              </button>
            </div>

            <div className="overflow-x-auto rounded border border-[var(--border-hairline)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                  <tr>
                    {previewColumns.map((col) => (
                      <th key={col} className="px-3 py-2 font-code font-medium">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {parsedRows.slice(0, 8).map((row, idx) => (
                    <tr key={idx}>
                      {previewColumns.map((col) => (
                        <td key={col} className="px-3 py-2">
                          {String(row[col] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold">Import Audit History</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="py-2 pr-4 font-medium">File Name</th>
                <th className="py-2 pr-4 font-medium">Type</th>
                <th className="py-2 pr-4 font-medium">Total</th>
                <th className="py-2 pr-4 font-medium">Inserted</th>
                <th className="py-2 pr-4 font-medium">Skipped</th>
                <th className="py-2 pr-4 font-medium">Uploaded By</th>
                <th className="py-2 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-code text-xs">
              {batches.map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5 pr-4 font-sans font-medium">{b.fileName}</td>
                  <td className="py-2.5 pr-4">{b.type}</td>
                  <td className="py-2.5 pr-4">{b.totalRows}</td>
                  <td className="py-2.5 pr-4 text-[var(--status-success)]">{b.insertedRows}</td>
                  <td className="py-2.5 pr-4 text-[var(--accent-warm)]">{b.skippedRows}</td>
                  <td className="py-2.5 pr-4 font-sans">{b.uploadedBy.name}</td>
                  <td className="py-2.5 font-sans text-[var(--text-secondary)]">
                    {b.errorSummary || "Completed cleanly"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
