import { redirect } from "next/navigation";
import { realUser } from "@/lib/auth";

export default async function Home() {
  redirect((await realUser()) ? "/bubbles" : "/login");
}
