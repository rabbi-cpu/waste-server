import { connectDB, disconnectDB } from '../config/db.js';
import { ServiceArea } from '../models/ServiceArea.js';
import { WasteCategory } from '../models/WasteCategory.js';

/**
 * Idempotent demo catalog seed.
 *
 * Upserts a set of active waste categories and service areas by name so the
 * public catalog pages (`/services`, `/waste-categories`, the home page and the
 * customer request wizard) have live data to render. Safe to run repeatedly.
 */

interface CategorySeed {
  name: string;
  description: string;
  image: string;
  examples: string[];
  pricePerKg: number;
}

interface AreaSeed {
  name: string;
  city: string;
  description: string;
}

const CATEGORIES: CategorySeed[] = [
  {
    name: 'Recyclables',
    description:
      'Mixed recyclable household materials sorted at our partner facility and returned to the manufacturing stream.',
    image:
      'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&w=1200&q=80',
    examples: ['Plastic bottles', 'Aluminum cans', 'Mixed containers', 'Food cartons'],
    pricePerKg: 0.45,
  },
  {
    name: 'Organic Waste',
    description:
      'Compostable food scraps and garden trimmings collected for community composting and soil enrichment.',
    image:
      'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1200&q=80',
    examples: ['Fruit & vegetable scraps', 'Yard trimmings', 'Coffee grounds', 'Eggshells'],
    pricePerKg: 0.25,
  },
  {
    name: 'Paper & Cardboard',
    description:
      'Clean paper and cardboard flattened, baled and sent to certified paper mills for recycling.',
    image:
      'https://images.unsplash.com/photo-1605600659908-0ef719419d41?auto=format&fit=crop&w=1200&q=80',
    examples: ['Newspapers', 'Cardboard boxes', 'Office paper', 'Magazines'],
    pricePerKg: 0.3,
  },
  {
    name: 'Plastic',
    description:
      'Rigid and flexible plastics separated by resin type and processed into recycled pellets and flakes.',
    image:
      'https://images.unsplash.com/photo-1567113463300-102a7eb3cb26?auto=format&fit=crop&w=1200&q=80',
    examples: ['PET bottles', 'HDPE containers', 'Plastic film', 'Grocery bags'],
    pricePerKg: 0.55,
  },
  {
    name: 'Glass',
    description:
      'Glass bottles and jars sorted by color, crushed into cullet and melted into new glass products.',
    image:
      'https://images.unsplash.com/photo-1519677100203-a0e668c92439?auto=format&fit=crop&w=1200&q=80',
    examples: ['Glass bottles', 'Glass jars', 'Clear containers', 'Stemware'],
    pricePerKg: 0.2,
  },
  {
    name: 'Metal & Scrap',
    description:
      'Ferrous and non-ferrous metals weighed, sorted and sold to licensed smelters for reuse.',
    image:
      'https://images.unsplash.com/photo-1518709268805-4e9042af2176?auto=format&fit=crop&w=1200&q=80',
    examples: ['Aluminum cans', 'Steel tins', 'Copper wire', 'Scrap metal'],
    pricePerKg: 0.8,
  },
  {
    name: 'E-Waste',
    description:
      'Electronics dismantled safely so valuable metals are recovered and hazardous components are handled responsibly.',
    image:
      'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=1200&q=80',
    examples: ['Old phones', 'Laptops', 'Chargers & cables', 'Circuit boards'],
    pricePerKg: 1.2,
  },
  {
    name: 'Textiles',
    description:
      'Wearable clothing and fabrics sorted for reuse, upcycling or fiber recycling.',
    image:
      'https://images.unsplash.com/photo-1489987707025-afc232f7ea0f?auto=format&fit=crop&w=1200&q=80',
    examples: ['Clothing', 'Bedding', 'Towels', 'Fabric scraps'],
    pricePerKg: 0.35,
  },
];

const AREAS: AreaSeed[] = [
  {
    name: 'Downtown',
    city: 'Metro City',
    description: 'Central business district, apartments and mixed-use blocks.',
  },
  {
    name: 'Riverside',
    city: 'Metro City',
    description: 'Riverside neighborhoods and waterfront residences.',
  },
  {
    name: 'Green Valley',
    city: 'Metro City',
    description: 'Suburban residential streets with easy curbside access.',
  },
  {
    name: 'Northgate',
    city: 'Metro City',
    description: 'Northern districts, light commercial zones and offices.',
  },
];

async function seedCatalog(): Promise<void> {
  await connectDB();

  try {
    const categoryResults = await Promise.all(
      CATEGORIES.map((category) =>
        WasteCategory.updateOne(
          { name: category.name },
          {
            $set: {
              description: category.description,
              image: category.image,
              examples: category.examples,
              pricePerKg: category.pricePerKg,
              isActive: true,
            },
          },
          { upsert: true },
        ),
      ),
    );

    const areaResults = await Promise.all(
      AREAS.map((area) =>
        ServiceArea.updateOne(
          { name: area.name },
          {
            $set: {
              city: area.city,
              description: area.description,
              isActive: true,
            },
          },
          { upsert: true },
        ),
      ),
    );

    const createdCategories = categoryResults.filter((r) => r.upsertedCount > 0).length;
    const createdAreas = areaResults.filter((r) => r.upsertedCount > 0).length;

    console.info(
      `[seed:catalog] Waste categories: ${createdCategories} created, ${
        CATEGORIES.length - createdCategories
      } updated. Service areas: ${createdAreas} created, ${
        AREAS.length - createdAreas
      } updated.`,
    );
  } finally {
    await disconnectDB();
  }
}

seedCatalog().catch((error: unknown) => {
  console.error(
    '[seed:catalog] Failed:',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
