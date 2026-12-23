import { connectDB, disconnectDB } from '../config/db.js';
import { ServiceArea } from '../models/ServiceArea.js';
import { WasteCategory } from '../models/WasteCategory.js';

const UNSPLASH_PARAMS = 'auto=format&fit=crop&w=1200&q=80';

function unsplashImage(photoId: string): string {
  return `https://images.unsplash.com/photo-${photoId}?${UNSPLASH_PARAMS}`;
}

interface CategorySeed {
  name: string;
  description: string;
  image: string;
  examples: string[];
  pricePerKg: number;
  isActive: boolean;
}

interface ServiceAreaSeed {
  name: string;
  city: string;
  description: string;
  isActive: boolean;
}

// Prices are in BDT per kilogram, based on typical Dhaka recyclable rates.
const CATEGORY_SEEDS: readonly CategorySeed[] = [
  {
    name: 'Plastic',
    description:
      'Clean plastic bottles, jugs, containers, and packaging that can be sorted and recycled into new plastic products, reducing the need for virgin plastic.',
    image: unsplashImage('1571727153934-b9e0059b7ab2'),
    examples: [
      'PET water and soft drink bottles',
      'Plastic milk and detergent jugs',
      'Plastic food containers and lids',
      'Clean plastic bags and packaging film',
    ],
    pricePerKg: 25,
    isActive: true,
  },
  {
    name: 'Paper & Cardboard',
    description:
      'Clean newspapers, office paper, books, and corrugated cardboard boxes that can be repulped into recycled paper and packaging.',
    image: unsplashImage('1583521214690-73421a1829a9'),
    examples: [
      'Newspapers and magazines',
      'Office and school paper',
      'Corrugated cardboard boxes',
      'Paper bags and packaging',
    ],
    pricePerKg: 12,
    isActive: true,
  },
  {
    name: 'E-Waste',
    description:
      'Discarded electronic devices and components such as phones, computers, chargers, and cables that need safe recycling to recover valuable metals and prevent toxic materials from entering the environment.',
    image: unsplashImage('1550745165-9bc0b252726f'),
    examples: [
      'Mobile phones and tablets',
      'Laptops and desktop computers',
      'Chargers, cables, and adapters',
      'Small appliances and circuit boards',
    ],
    pricePerKg: 150,
    isActive: true,
  },
  {
    name: 'Glass',
    description:
      'Rinsed glass bottles, jars, and containers that can be crushed and melted into new glass products. Keep broken glass wrapped securely for safe handling.',
    image: unsplashImage('1604187351574-c75ca79f5807'),
    examples: [
      'Glass beverage bottles',
      'Food jars and sauce containers',
      'Glass cosmetic containers',
      'Broken glass (wrapped securely)',
    ],
    pricePerKg: 8,
    isActive: true,
  },
  {
    name: 'Metal',
    description:
      'Aluminum and tin cans, clean metal containers, lids, and small scrap metal items that can be melted down and reused in manufacturing.',
    image: unsplashImage('1622483767028-3f66f32aef97'),
    examples: [
      'Aluminum beverage cans',
      'Tin food cans',
      'Metal lids, caps, and foil',
      'Small metal household items',
    ],
    pricePerKg: 90,
    isActive: true,
  },
  {
    name: 'Organic Waste',
    description:
      'Food scraps, fruit and vegetable peels, garden trimmings, and other biodegradable waste suitable for composting and nutrient recovery.',
    image: unsplashImage('1416879595882-3373a0480b5b'),
    examples: [
      'Fruit and vegetable peels',
      'Food scraps and leftovers',
      'Garden leaves and grass clippings',
      'Tea bags and coffee grounds',
    ],
    pricePerKg: 5,
    isActive: true,
  },
];

const SERVICE_AREA_SEEDS: readonly ServiceAreaSeed[] = [
  {
    name: 'Dhanmondi',
    city: 'Dhaka',
    description:
      'Door-to-door collection for Dhanmondi residential streets, apartment buildings, and local shops, covering recyclable and organic waste.',
    isActive: true,
  },
  {
    name: 'Gulshan',
    city: 'Dhaka',
    description:
      'Scheduled pickup across Gulshan 1 and Gulshan 2 for apartments, offices, restaurants, and embassies, with separate recyclable and organic streams.',
    isActive: true,
  },
  {
    name: 'Uttara',
    city: 'Dhaka',
    description:
      'Waste collection service covering Uttara Model Town sectors, residential blocks, and nearby markets.',
    isActive: true,
  },
  {
    name: 'Mirpur',
    city: 'Dhaka',
    description:
      'Pickup for Mirpur apartments, family homes, and local markets, including recyclable, e-waste, and organic waste.',
    isActive: true,
  },
  {
    name: 'Banani',
    city: 'Dhaka',
    description:
      'Door-to-door collection for Banani residential roads, apartment complexes, offices, and restaurants.',
    isActive: true,
  },
];

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function areaKey(city: string, name: string): string {
  return `${normalize(city)}::${normalize(name)}`;
}

async function seedCategories(): Promise<{ inserted: number; skipped: number }> {
  const existing = await WasteCategory.find({}).select('name').lean();
  const existingNames = new Set(existing.map((category) => normalize(category.name)));

  let inserted = 0;
  let skipped = 0;

  for (const seed of CATEGORY_SEEDS) {
    if (existingNames.has(normalize(seed.name))) {
      skipped += 1;
      console.info(`[seed:demo] Category already exists, skipping: ${seed.name}`);
      continue;
    }

    await WasteCategory.create(seed);
    existingNames.add(normalize(seed.name));
    inserted += 1;
    console.info(`[seed:demo] Inserted category: ${seed.name}`);
  }

  return { inserted, skipped };
}

async function seedServiceAreas(): Promise<{ inserted: number; skipped: number }> {
  const existing = await ServiceArea.find({}).select('name city').lean();
  const existingKeys = new Set(existing.map((area) => areaKey(area.city, area.name)));

  let inserted = 0;
  let skipped = 0;

  for (const seed of SERVICE_AREA_SEEDS) {
    if (existingKeys.has(areaKey(seed.city, seed.name))) {
      skipped += 1;
      console.info(`[seed:demo] Service area already exists, skipping: ${seed.name}, ${seed.city}`);
      continue;
    }

    await ServiceArea.create(seed);
    existingKeys.add(areaKey(seed.city, seed.name));
    inserted += 1;
    console.info(`[seed:demo] Inserted service area: ${seed.name}, ${seed.city}`);
  }

  return { inserted, skipped };
}

async function seedDemoData(): Promise<void> {
  try {
    await connectDB();

    const categories = await seedCategories();
    const areas = await seedServiceAreas();

    console.info(
      `[seed:demo] Waste categories: ${categories.inserted} inserted, ${categories.skipped} skipped.`,
    );
    console.info(
      `[seed:demo] Service areas: ${areas.inserted} inserted, ${areas.skipped} skipped.`,
    );
    console.info('[seed:demo] Demo data seeding complete.');
  } catch (error) {
    console.error('[seed:demo] Failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    try {
      await disconnectDB();
    } catch (error) {
      console.error(
        '[seed:demo] Failed to disconnect from MongoDB:',
        error instanceof Error ? error.message : error,
      );
      process.exitCode = 1;
    }
  }
}

void seedDemoData();
