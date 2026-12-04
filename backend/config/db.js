require('dotenv').config();

// mysql2/promise: the MySQL driver with async/await support
const mysql = require('mysql2/promise');

// a pool reuses connections across concurrent requests instead of opening one per query
const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
});

module.exports = pool;