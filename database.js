require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  query_timeout: 5000,
  ssl: {
    rejectUnauthorized: false, // Required for Supabase hosted connections
  },
  max: 3
});

pool.on('error', (e) => console.error('pool error', e));

module.exports = pool;