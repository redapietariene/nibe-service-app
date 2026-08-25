import { createClient } from "@/utils/supabase/client";

export interface Symptom {
  id: number;
  description: string;
}

export async function getSymptoms(serialNumber: string): Promise<Symptom[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("symptoms")
    .select("id, description")
    .eq("serial_number", serialNumber)
    .order("id");
  if (error) throw error;
  return data ?? [];
}

export async function createSymptom(serialNumber: string, description: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase
    .from("symptoms")
    .insert({ serial_number: serialNumber, description });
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

export async function deleteSymptomsForSerial(serialNumber: string): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.from("symptoms").delete().eq("serial_number", serialNumber);
  if (error) throw error;
}
