import { createClient } from "@/utils/supabase/server";

export async function getCachedModelName(articleNumber: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("heat_pump_models")
    .select("model_name")
    .eq("article_number", articleNumber)
    .maybeSingle();
  if (error) throw error;
  return data?.model_name ?? null;
}

export async function cacheModelName(articleNumber: string, modelName: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("heat_pump_models")
    .upsert({ article_number: articleNumber, model_name: modelName });
  if (error) throw error;
}
