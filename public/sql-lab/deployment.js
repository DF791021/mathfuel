// Default source and production build: never send browser credentials.
// The isolated preview build replaces this module solely to reach Vercel's
// protected preview gateway, not to authenticate with MathFuel.
export const previewGateway = false;
