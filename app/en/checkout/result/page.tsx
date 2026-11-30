import type { Metadata } from "next";
import CheckoutResult from "@/views/CheckoutResult";

export const metadata: Metadata = { title: "Payment result", robots: { index: false } };

export default function CheckoutResultPage() {
  return <CheckoutResult />;
}
