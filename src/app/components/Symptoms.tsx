"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createSymptom,
  deleteSymptom,
  getSymptoms,
  updateSymptom,
  type Symptom,
} from "@/lib/symptoms";

interface SymptomsProps {
  serialNumber: string | null;
}

export default function Symptoms({ serialNumber }: SymptomsProps) {
  const [symptoms, setSymptoms] = useState<Symptom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newDescription, setNewDescription] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    if (!serialNumber) {
      setSymptoms([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setSymptoms(await getSymptoms(serialNumber));
      setError(null);
    } catch (err) {
      console.error("Failed to load symptoms:", err);
      setError("Could not load symptoms.");
    } finally {
      setLoading(false);
    }
  }, [serialNumber]);

  useEffect(() => {
    // Loading initial state from Supabase (an external store) on mount,
    // and again whenever the active device's serial number changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const handleAdd = async () => {
    const description = newDescription.trim();
    if (!description || !serialNumber) return;
    try {
      await createSymptom(serialNumber, description);
      setNewDescription("");
      await load();
    } catch (err) {
      console.error("Failed to add symptom:", err);
      setError("Could not add symptom.");
    }
  };

  const startEditing = (symptom: Symptom) => {
    setEditingId(symptom.id);
    setDraft(symptom.description);
  };

  const commitEditing = async (id: number) => {
    const description = draft.trim();
    setEditingId(null);
    if (!description) return;
    try {
      await updateSymptom(id, description);
      await load();
    } catch (err) {
      console.error("Failed to update symptom:", err);
      setError("Could not update symptom.");
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm("Delete this symptom?")) return;
    try {
      await deleteSymptom(id);
      await load();
    } catch (err) {
      console.error("Failed to delete symptom:", err);
      setError("Could not delete symptom.");
    }
  };

  return (
    <section className="rounded-md border border-line bg-surface p-4">
      <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
        Symptoms
      </h2>

      {!serialNumber ? (
        <p className="mt-3 text-sm text-muted">
          Symptoms are tracked per device. Upload a log to identify this device, then add as many
          symptoms as you like.
        </p>
      ) : (
        <>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleAdd();
              }}
              placeholder="Add a new symptom…"
              className="flex-1 rounded border border-line bg-background p-2 text-sm text-foreground outline-none focus:border-cold"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!newDescription.trim()}
              className="rounded-md bg-hot px-4 py-2 font-mono text-xs font-bold uppercase tracking-wide text-white transition-colors hover:bg-hot/90 disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
            >
              Add
            </button>
          </div>

          {error && <p className="mt-2 text-sm text-hot">{error}</p>}

          {loading ? (
            <p className="mt-3 text-sm text-muted">Loading…</p>
          ) : symptoms.length === 0 ? (
            <p className="mt-3 text-sm text-muted">No symptoms recorded yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {symptoms.map((symptom) => (
                <li
                  key={symptom.id}
                  className="flex items-center gap-2 rounded border border-line px-3 py-2 text-sm"
                >
                  {editingId === symptom.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitEditing(symptom.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      className="flex-1 rounded border border-line bg-background p-1.5 text-sm text-foreground outline-none focus:border-cold"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => startEditing(symptom)}
                      className="flex-1 truncate text-left text-foreground hover:text-cold"
                    >
                      {symptom.description}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDelete(symptom.id)}
                    className="font-mono text-xs uppercase tracking-wide text-hot underline underline-offset-4 hover:opacity-80"
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
