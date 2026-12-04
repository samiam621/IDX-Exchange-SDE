
const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// sortBy whitelist: real rets_property column names (NOT RESO names like ListPrice).
// Only these strings can ever reach the ORDER BY, so user input never becomes SQL.
const SORT_COLUMNS = ['L_SystemPrice', 'L_ListingDate', 'LM_Int2_3', 'L_Keyword2']; // price, date listed, sqft, beds
const SORT_ORDERS = ['asc', 'desc'];

// Returns a positive integer id, or null. The regex rejects "1.5", "-1", "1e3" and "abc"
// before Number() can coerce them, and isSafeInteger rejects ids too long to compare exactly.
function parsePropertyId(value) {
    if (!/^\d+$/.test(value)) {
        return null;
    }

    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

router.get('/', async(req,res)=>{
   
    try{
        const {city,zipcode,minPrice,maxPrice,beds,baths}=req.query;
        // validate everything before touching the DB, so a bad request costs no query.
        // limit is capped at 100 so one request can't pull the whole table.
        let limit = 20;
        if (req.query.limit !== undefined) {
            const n = Number(req.query.limit);
            if (!Number.isInteger(n) || n < 1 || n > 100) {
                return res.status(400).json({ error: 'limit must be a whole number from 1 to 100' });
            }
            limit = n;
        }

    
        let offset = 0;
        if (req.query.offset !== undefined) {
            const n = Number(req.query.offset);
            if (!Number.isInteger(n) || n < 0) {
                return res.status(400).json({ error: 'offset must be a whole number, 0 or more' });
            }
            offset = n;
        }
    
        // each filter, if sent, must be a number 0 or more
        for (const [name, value] of Object.entries({ minPrice, maxPrice, beds, baths })) {
            if (value !== undefined && (value === '' || isNaN(Number(value)) || Number(value) < 0)) {
                return res.status(400).json({ error: `${name} must be a number, 0 or more` });
            }
        }

        // sorting: sortBy must be a whitelisted column, sortOrder asc|desc (default asc)
        const { sortBy } = req.query;
        const sortOrder = String(req.query.sortOrder ?? 'asc').toLowerCase();
        if (sortBy !== undefined && !SORT_COLUMNS.includes(sortBy)) {
            return res.status(400).json({ error: `sortBy must be one of: ${SORT_COLUMNS.join(', ')}` });
        }
        if (!SORT_ORDERS.includes(sortOrder)) {
            return res.status(400).json({ error: 'sortOrder must be asc or desc' });
        }
        // id as a tie-breaker keeps pages stable when many rows share a price/beds value
        // build the ORDER BY: chosen column + direction, or id when no sort was picked
        const orderBy = sortBy ? `${sortBy} ${sortOrder.toUpperCase()}, id` : 'id';

        // min can't exceed max
        if (minPrice !== undefined && maxPrice !== undefined && Number(minPrice) > Number(maxPrice)) {
            return res.status(400).json({ error: 'minPrice cannot be greater than maxPrice' });
        }
        // Build the WHERE from whichever filters were sent. Each filter adds a "column ? "
        // fragment and pushes its value into params in the same order; mysql2 fills the ?s
        // and escapes the values, so user input is never pasted into the SQL text.
        // Price/beds/baths use >= / <= because the UI means "at least N beds", not exactly N.
        const conditions = [];
        const params = [];

        if(city){
            conditions.push('L_City = ?');
            params.push(city);
        }
        if (zipcode) {
            conditions.push('L_Zip = ?');
            params.push(zipcode);
        }
        if(minPrice){
            conditions.push('L_SystemPrice >= ?');
            params.push(minPrice);
        }
        if (maxPrice) {
            conditions.push('L_SystemPrice <= ?');
            params.push(maxPrice);
        }
        if (beds) {
            conditions.push('L_Keyword2 >= ?');
            params.push(beds);
        }
        if(baths){
            conditions.push('LM_Dec_3 >= ?');
            params.push(baths);
        }
        const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    
        // Two queries share the same WHERE: COUNT gives the total for the page count,
        // the second fetches only this page. Destructuring: [rows][first row].total.
        const [[{total}]] = await pool.query(
        `SELECT COUNT(*) AS total FROM rets_property ${where}`, params
        )

        const [rows] = await pool.query(
            // only the columns a listing card needs; the detail route returns SELECT *
            `SELECT id, L_Address, L_City, L_State, L_Zip, L_SystemPrice, L_Keyword2, LM_Dec_3, LM_Int2_3, L_Photos
            FROM rets_property
            ${where}
            ORDER BY ${orderBy}
            LIMIT ? OFFSET ?`,
            [...params, limit, offset]
        );

            res.json({ total, limit, offset, "results": rows });
        }catch(err){
            console.error(err);
            res.status(500).json({error: "Server error"});
        }   
});

router.get('/:id/openhouses', async (req, res) => {
    const id = parsePropertyId(req.params.id);
    if (id === null) {
        return res.status(400).json({ error: 'Property ID must be a positive whole number within the supported range' });
    }

    try {
        // Open houses are keyed by the MLS listing id, not our row id, so look that up first.
        // This also lets an unknown property return 404 instead of an empty list.
        const [properties] = await pool.query(
            'SELECT L_ListingID FROM rets_property WHERE id = ? LIMIT 1',
            [id]
        );

        if (properties.length === 0) {
            return res.status(404).json({ error: `Property with ID ${id} was not found` });
        }

        // Date and start time live inside the all_data JSON text. JSON_VALID guards the sort
        // so one malformed row sorts as NULL instead of failing the whole query.
        const [openhouses] = await pool.query(
            `SELECT *
            FROM rets_openhouse
            WHERE L_ListingID = ?
            ORDER BY
                CASE WHEN JSON_VALID(all_data)
                    THEN JSON_UNQUOTE(JSON_EXTRACT(all_data, '$.OH_Date'))
                END,
                CASE WHEN JSON_VALID(all_data)
                    THEN JSON_UNQUOTE(JSON_EXTRACT(all_data, '$.OH_StartTime'))
                END`,
            [properties[0].L_ListingID]
        );

        res.json(openhouses);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Unable to retrieve open houses for this property' });
    }
});

router.get('/:id', async (req, res) => {
    const id = parsePropertyId(req.params.id);
    if (id === null) {
        return res.status(400).json({ error: 'Property ID must be a positive whole number within the supported range' });
    }

    try {
        const [properties] = await pool.query(
            'SELECT * FROM rets_property WHERE id = ? LIMIT 1',
            [id]
        );

        if (properties.length === 0) {
            return res.status(404).json({ error: `Property with ID ${id} was not found` });
        }

        res.json(properties[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Unable to retrieve this property' });
    }
});

module.exports = router;