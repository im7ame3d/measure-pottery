/** Delivery options shared by checkout and the policy pages. Standard delivery is priced live from OTO. */
export const DELIVERY = [
  { id: "standard", title: "Delivery", sub: "2–4 business days", ar: ["توصيل", "٢–٤ أيام عمل"] },
  { id: "pickup", title: "Studio pickup", sub: "Ready in 1 business day", ar: ["الاستلام من المعمل", "جاهز خلال يوم عمل واحد"] },
] as const;

/** Charged when OTO can't be reached for a live price. */
export const FALLBACK_DELIVERY = 25;

/** Contact details shown in the footer, the contact page and the policy page. */
export const CONTACT = { phone: "+966 55 435 2666", whatsapp: "https://wa.me/966554352666", email: "Noraalsheikh90@gmail.com" };
