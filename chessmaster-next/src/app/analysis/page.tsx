import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthedProfile } from "@/lib/auth/getUser";
import { AnalysisClient } from "./AnalysisClient";

export default async function AnalysisPage() {
  const profile = await getAuthedProfile();
  if (!profile) redirect("/login?next=/analysis");
  return <Suspense><AnalysisClient /></Suspense>;
}
