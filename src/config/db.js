const {Pool} = require('pg');

if(!process.env.DATABASE_URL){
    throw new error('DATABASE_URL environment variable is not set. Please set it in your .env file.');
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl:{
        rejectUnauthorized: false  // Required for Supabase hosted PostgreSQL connections
    },
    max : 10,
    idleTimeoutMillis : 30000,
    connectionTimeoutMillis : 2000
});