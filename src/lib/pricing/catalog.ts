// Official price list, ported from the Flask app's pricing.py. Prices in INR.
export const CAR_SERVICES: Record<string, Record<string, number>> = {
  "Hatchback": { "Wash": 550, "Wash & Wax": 1200, "Interior Cleaning": 2500, "Exterior Polish": 4500, "A/C Duct Cleaning": 1000 },
  "Sedan/LUV": { "Wash": 650, "Wash & Wax": 1500, "Interior Cleaning": 3500, "Exterior Polish": 6500, "A/C Duct Cleaning": 1300 },
  "SUV/MUV": { "Wash": 750, "Wash & Wax": 1800, "Interior Cleaning": 4500, "Exterior Polish": 9000, "A/C Duct Cleaning": 1600 },
  "Premium Cars": { "Wash": 850, "Wash & Wax": 2000, "Interior Cleaning": 7000, "Exterior Polish": 12000, "A/C Duct Cleaning": 1800 },
};

export const CAR_PACKAGES: Record<string, Record<string, number>> = {
  "Hatchback": { Silver: 400, Gold: 550, Platinum: 700 },
  "Sedan/LUV": { Silver: 450, Gold: 650, Platinum: 850 },
  "SUV/MUV": { Silver: 500, Gold: 750, Platinum: 950 },
  "Premium Cars": { Silver: 550, Gold: 850, Platinum: 1100 },
};

export const BIKE_PACKAGES: Record<string, number> = {
  "Basic Wash": 150, "Standard Wash": 200, "Deep Wash": 250, "Premium Wash": 350, // selling prices
};

/** Official price for a service or package in a category, or null if unlisted. */
export function catalogPrice(category: string, name: string): number | null {
  if (category === "Bike") return BIKE_PACKAGES[name] ?? null;
  return CAR_SERVICES[category]?.[name] ?? CAR_PACKAGES[category]?.[name] ?? null;
}

/** Names that may be chosen for a vehicle category. */
export function serviceNames(category: string): string[] {
  if (category === "Bike") return Object.keys(BIKE_PACKAGES);
  return [...Object.keys(CAR_SERVICES[category] ?? {}), ...Object.keys(CAR_PACKAGES[category] ?? {})];
}
