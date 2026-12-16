export const configuration = () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  apiPort: parseInt(process.env.API_PORT || '3001', 10),
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  corsOrigins: process.env.CORS_ORIGINS || 'http://localhost:4000',
  appUrl: process.env.APP_URL || 'http://localhost:4000',

  database: { url: process.env.DATABASE_URL },

  jwt: {
    secret: process.env.JWT_SECRET || 'change-me-in-production-min-32-characters',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'change-refresh-me-in-production-min-32',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  smtp: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    password: process.env.SMTP_PASSWORD,
    from: process.env.EMAIL_FROM || 'SWG360 <noreply@industry360.sa>',
  },

  storage: { uploadDir: process.env.UPLOAD_DIR || './uploads' },

  integration: {
    // simulate: the outbox acknowledges itself (demo / before Oracle access);
    // live: messages are posted to the configured IntegrationEndpoint.
    oracleMode: process.env.ORACLE_MODE || 'simulate',
  },

  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL || '60', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT || '2000', 10),
  },
});
