import { useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { type AuditPerson, type AuditRow, auditCsv, auditCsvFilename } from "@/lib/resq/audit-csv";

const PAGE = 1000;

/** Reads every audit record the signed-in person is allowed to see, newest first. */
async function fetchAllAudit(): Promise<AuditRow[]> {
  const all: AuditRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("audit_logs")
      .select("id, created_at, action, actor_id, actor_label, entity_type, entity_id, details")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

type Ready = { blob: Blob; filename: string; count: number };

/**
 * Two steps on purpose: the file is prepared first, then saved from its own click,
 * because browsers block a download that starts after a wait.
 */
export function AuditExport({ people, userId }: { people: readonly AuditPerson[]; userId: string }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<Ready | null>(null);

  const prepare = async () => {
    setBusy(true);
    try {
      const rows = await fetchAllAudit();
      const blob = new Blob([auditCsv(rows, people)], { type: "text/csv;charset=utf-8" });
      setReady({ blob, filename: auditCsvFilename(new Date()), count: rows.length });
    } catch {
      toast.error("The audit trail could not be read. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const save = async (file: Ready) => {
    downloadBlob(file.blob, file.filename);
    setReady(null);
    // Taking a copy of the audit trail is itself recorded.
    const { error } = await supabase.from("audit_logs").insert({ actor_id: userId, action: "audit.exported", entity_type: "audit_log", details: { records: file.count, file: file.filename } });
    if (error) toast.warning("The file was saved, but the export could not be recorded in the audit trail.");
    await queryClient.invalidateQueries({ queryKey: ["logs", "audit"] });
  };

  if (ready) {
    return (
      <Button size="sm" onClick={() => void save(ready)}>
        <Download aria-hidden="true" /> Download CSV ({ready.count} records)
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" disabled={busy} onClick={() => void prepare()}>
      <Download aria-hidden="true" /> {busy ? "Preparing…" : "Export CSV"}
    </Button>
  );
}
