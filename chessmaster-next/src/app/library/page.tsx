import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthedProfile } from "@/lib/auth/getUser";
import { LibraryClient } from "./LibraryClient";

export default async function LibraryPage() {
  const profile = await getAuthedProfile();
  if (!profile) redirect("/login?next=/library");
  return <Suspense><LibraryClient /></Suspense>;
}
