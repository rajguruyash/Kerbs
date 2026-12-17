// The catalogue and serviceability table are bundled into the build, so the Worker has them with no network call.
// Policy documents are NOT bundled: they are chunked, embedded and stored once by `npm run ingest`.
import productsJson from '../data/products.json' with { type: 'json' };
import serviceabilityJson from '../data/serviceability.json' with { type: 'json' };
import type { Product } from './types.js';
import type { ServiceabilityData } from './shop/serviceability.js';

export const products = productsJson as unknown as Product[];
export const serviceability = serviceabilityJson as unknown as ServiceabilityData;
