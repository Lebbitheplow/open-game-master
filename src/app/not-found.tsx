import type { Metadata } from "next";
import { NotFoundPage } from "@/app/NotFoundPage";

export const metadata: Metadata = { title: "Page not found · Open Game Master" };

export default function NotFound() {
  return <NotFoundPage />;
}
