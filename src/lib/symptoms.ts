import { createClient } from "@/utils/supabase/client";

export interface Symptom {
  id: number;
  description: string;
}

export async function getSymptoms(): Promise<Symptom[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("symptoms")
    .select("id, description")
    .order("id");
  if (error) throw error;
  return data ?? [];
}

export async function createSymptom(description: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("symptoms").insert({ description });
  if (error) throw error;
}

export async function updateSymptom(id: number, description: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("symptoms")
    .update({ description })
    .eq("id", id);
  if (error) throw error;
}

export async function deleteSymptom(id: number): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("symptoms").delete().eq("id", id);
  if (error) throw error;
}
