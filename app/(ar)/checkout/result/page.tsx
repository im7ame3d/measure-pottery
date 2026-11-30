import type { Metadata } from "next";
import CheckoutResult from "@/views/CheckoutResult";

export const metadata: Metadata = { title: "نتيجة الدفع", robots: { index: false } };

export default function CheckoutResultPage() {
  return <CheckoutResult />;
}
