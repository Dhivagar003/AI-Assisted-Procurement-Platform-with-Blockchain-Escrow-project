export type AppItem = { name: string; slug: string; desc: string };
export type Category = { title: string; slug: string; tagline: string; apps: AppItem[] };

const a = (name: string, desc: string): AppItem => ({
  name,
  desc,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
});

export const categories: Category[] = [
  {
    title: "Smith",
    slug: "smith",
    tagline: "Craft & metalwork businesses",
    apps: [a("Gold Smith", "Inventory, karat tracking and custom orders"), a("Black Smith", "Job cards, materials and workshop billing")],
  },
  {
    title: "Health & Fitness",
    slug: "health",
    tagline: "Care, wellness and grooming",
    apps: [a("Eye Wear Store", "Prescriptions, frames and lens stock"), a("Pharmacy", "Medicines, expiry alerts and billing"), a("Hair Salon", "Appointments, stylists and services")],
  },
  {
    title: "Retail Sector",
    slug: "retail",
    tagline: "Stores of every size",
    apps: [a("Super Market", "POS, barcode stock and suppliers"), a("Hyper Market", "Multi-counter sales and warehouses"), a("Apparels & Fashion", "Sizes, colours and seasonal stock")],
  },
  {
    title: "Food & Hospitality",
    slug: "food",
    tagline: "Kitchens and dining",
    apps: [a("Restaurant", "Tables, KOT, menu and daily sales")],
  },
  {
    title: "Trades",
    slug: "trades",
    tagline: "Companies and teams",
    apps: [a("Startup", "Team, projects and expenses"), a("Organization", "Departments, staff and records")],
  },
];

export const allApps = categories.flatMap((c) => c.apps.map((app) => ({ ...app, category: c.title })));

export function searchApps(q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return allApps;
  return allApps.filter((x) => `${x.name} ${x.category} ${x.desc}`.toLowerCase().includes(s));
}
