import type { Metadata } from "next";
import { AdminClient } from "@/components/admin/AdminClient";

// Nothing on this page is secret by itself: it's an empty shell until the
// database has confirmed that whoever is signed in is an admin.
export const metadata: Metadata = {
  title: "Beheer",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return (
    <main id="main-content" lang="nl" className="flex flex-1 flex-col px-4 pb-14 sm:px-6">
      <div className="mx-auto w-full max-w-[1180px]">
        <AdminClient />
      </div>
    </main>
  );
}
