import { redirect } from "next/navigation";
import { requireUser } from "@/server/session";

export default async function SettingsIndexPage() {
  const user = await requireUser();
  redirect(user.role === "admin" ? "/settings/agency" : "/settings/account");
}
