const mysql = require('mysql2/promise');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('dotenv').config();

// 1. Validate mandatory database environment variables
const requiredEnvVars = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASS', 'DB_NAME'];
const missingVars = requiredEnvVars.filter(v => process.env[v] === undefined || process.env[v] === null || process.env[v].toString().trim() === '');

if (missingVars.length > 0) {
  console.error('\n================================================================================');
  console.error(' ❌ FATAL CONFIGURATION ERROR: MISSING DATABASE ENVIRONMENT VARIABLES');
  console.error('================================================================================');
  console.error(' The application requires all database settings to be loaded from environment variables.');
  console.error(' The following required environment variable(s) are missing in .env:\n');
  missingVars.forEach(v => console.error(`   - ${v}`));
  console.error('\n Please configure these environment variables before starting the application.');
  console.error('================================================================================\n');
  process.exit(1);
}

// 2. Build production database configuration (No hardcoded credentials or fallbacks)
const dbConfig = {
  host: process.env.DB_HOST.trim(),
  port: parseInt(process.env.DB_PORT.trim(), 10),
  user: process.env.DB_USER.trim(),
  password: process.env.DB_PASS,
  database: process.env.DB_NAME.trim(),
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '50', 10),
  queueLimit: 0,
  connectTimeout: parseInt(process.env.DB_CONNECT_TIMEOUT || '10000', 10),
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  timezone: '+05:30',
  dateStrings: true
};

const isProduction = process.env.NODE_ENV === 'production';

// 3. Log database connection details (Password protected)
console.log('[Database Engine] Initializing MySQL connection pool...');
console.log(`  • Host:     ${dbConfig.host}`);
console.log(`  • Port:     ${dbConfig.port}`);
console.log(`  • Database: ${dbConfig.database}`);
console.log(`  • User:     ${dbConfig.user}`);
console.log('  • Timezone: IST (+05:30 / Asia/Kolkata)');
console.log('  • Password: [PROTECTED]');

// 4. Create MySQL connection pool
const pool = mysql.createPool(dbConfig);

// Ensure every pooled connection enforces Indian Standard Time (+05:30)
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+05:30', innodb_lock_wait_timeout = 15");
});

// Never fall back to SQLite or any secondary DB in production; rely solely on MySQL pool auto-reconnect.
pool.isProduction = isProduction;

/**
 * Wait for MySQL to accept connections using a bounded retry loop.
 * Essential after a VPS reboot when Node/PM2 starts before mysqld finishes booting.
 */
pool.waitForReady = async ({
  maxAttempts = parseInt(process.env.DB_STARTUP_RETRIES || '25', 10),
  delayMs = parseInt(process.env.DB_STARTUP_RETRY_DELAY_MS || '3000', 10),
} = {}) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await pool.query('SELECT 1');
      console.log(`[Database Engine] ✅ MySQL ready on ${dbConfig.host}:${dbConfig.port} (attempt ${attempt}/${maxAttempts}).`);
      return true;
    } catch (err) {
      const code = err.code || 'UNKNOWN';
      console.warn(`[Database Engine] ⏳ Waiting for MySQL (${code}) — attempt ${attempt}/${maxAttempts}, retrying in ${delayMs}ms...`);
      if (attempt === maxAttempts) {
        console.error('\n================================================================================');
        console.error(' ❌ FATAL DATABASE ERROR: MYSQL UNREACHABLE AFTER RETRIES');
        console.error('================================================================================');
        console.error(` Error Code: ${code}`);
        console.error(` Message:    ${err.message}`);
        console.error(` Target:     ${dbConfig.host}:${dbConfig.port}`);
        console.error(` Database:   ${dbConfig.database}`);
        console.error('================================================================================\n');
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
};

module.exports = pool;
