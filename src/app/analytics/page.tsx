import { redirect } from "next/navigation";

// Analytics is now Results' website block (#223, option A): an old link opens it there.
export default function Page() {
  redirect("/results#website");
}
