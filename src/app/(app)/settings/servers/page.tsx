import { redirect } from "next/navigation";

/** Servers moved to their own top-level page. */
export default function LegacyServersPage() {
  redirect("/servers");
}
