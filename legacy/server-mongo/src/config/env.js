import dotenv from 'dotenv';

dotenv.config();

const parseKeys = () => {
  if (process.env.HMAC_KEYS_JSON) {
    try {
      const parsed = JSON.parse(process.env.HMAC_KEYS_JSON);
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
        return parsed;
      }
    } catch {
      // Fallback to default key map if JSON is malformed
    }
  }
  return {
    k1: 'metriverify-legacy-hmac-key-2025',
    k2: 'metriverify-primary-hmac-key-2026',
  };
};

export const config = {
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/metriverify',
  useInMemoryDb: process.env.USE_IN_MEMORY_DB === 'true',
  jwtSecret: process.env.JWT_SECRET || 'metriverify-dev-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  hmacActiveKeyId: process.env.HMAC_ACTIVE_KEY_ID || 'k2',
  hmacKeys: parseKeys(),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  publicVerifyBaseUrl: process.env.PUBLIC_VERIFY_BASE_URL || 'http://localhost:5173',
  bcryptCost: 12,
};
