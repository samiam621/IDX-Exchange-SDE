const request = require('supertest');

// Replace the real MySQL pool with a mock so tests never touch a database.
// Each test queues the rows pool.query should return, in call order.
jest.mock('../config/db', () => ({ query: jest.fn() }));
const pool = require('../config/db');
const app = require('../index');

// silence the request logger and the route error logs during tests
beforeAll(() => {
    jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
});
beforeEach(() => pool.query.mockReset());

const ROW = { id: 1, L_Address: '1 Main St', L_City: 'Irvine', L_SystemPrice: 900000 };

// mysql2 returns [rows, fields]; the list route runs COUNT first, then the page query
const mockList = (total, rows) =>
    pool.query.mockResolvedValueOnce([[{ total }]]).mockResolvedValueOnce([rows]);

// SQL and params of the page query (second call)
const pageQuery = () => ({ sql: pool.query.mock.calls[1][0], params: pool.query.mock.calls[1][1] });

describe('GET /api/properties', () => {
    it('returns total, limit, offset and results with defaults', async () => {
        mockList(1, [ROW]);
        const res = await request(app).get('/api/properties');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ total: 1, limit: 20, offset: 0, results: [ROW] });
        expect(pageQuery().sql).not.toContain('WHERE');
        expect(pageQuery().sql).toContain('ORDER BY id');
        expect(pageQuery().params).toEqual([20, 0]);
    });

    it('passes limit and offset through for pagination', async () => {
        mockList(87, []);
        const res = await request(app).get('/api/properties?limit=10&offset=40');
        expect(res.body).toMatchObject({ total: 87, limit: 10, offset: 40 });
        expect(pageQuery().params).toEqual([10, 40]);
    });

    it.each([
        ['city', 'Irvine', 'L_City = ?'],
        ['zipcode', '92618', 'L_Zip = ?'],
        ['minPrice', '500000', 'L_SystemPrice >= ?'],
        ['maxPrice', '900000', 'L_SystemPrice <= ?'],
        ['beds', '3', 'L_Keyword2 >= ?'],
        ['baths', '2', 'LM_Dec_3 >= ?'],
    ])('filter %s=%s adds "%s" with a bound parameter', async (name, value, clause) => {
        mockList(0, []);
        await request(app).get(`/api/properties?${name}=${value}`);
        const [countSql, countParams] = pool.query.mock.calls[0];
        expect(countSql).toContain(`WHERE ${clause}`);
        expect(countParams).toEqual([value]);
        expect(pageQuery().params).toEqual([value, 20, 0]);
    });

    it('combines several filters with AND, in a fixed order', async () => {
        mockList(0, []);
        await request(app).get('/api/properties?beds=3&city=Irvine&maxPrice=900000');
        expect(pageQuery().sql).toContain('WHERE L_City = ? AND L_SystemPrice <= ? AND L_Keyword2 >= ?');
        expect(pageQuery().params).toEqual(['Irvine', '900000', '3', 20, 0]);
    });

    it('never puts filter values into the SQL text (injection attempt is just a parameter)', async () => {
        mockList(0, []);
        const evil = "Irvine' OR 1=1 --";
        await request(app).get('/api/properties').query({ city: evil });
        expect(pageQuery().sql).not.toContain(evil);
        expect(pageQuery().params[0]).toBe(evil);
    });

    it('sorts by a whitelisted column with id as tie-breaker', async () => {
        mockList(0, []);
        await request(app).get('/api/properties?sortBy=L_SystemPrice&sortOrder=DESC');
        expect(pageQuery().sql).toContain('ORDER BY L_SystemPrice DESC, id');
    });

    it.each([
        ['limit=0', 'limit must be a whole number from 1 to 100'],
        ['limit=101', 'limit must be a whole number from 1 to 100'],
        ['limit=2.5', 'limit must be a whole number from 1 to 100'],
        ['offset=-1', 'offset must be a whole number, 0 or more'],
        ['offset=abc', 'offset must be a whole number, 0 or more'],
        ['minPrice=abc', 'minPrice must be a number, 0 or more'],
        ['maxPrice=-5', 'maxPrice must be a number, 0 or more'],
        ['beds=', 'beds must be a number, 0 or more'],
        ['baths=two', 'baths must be a number, 0 or more'],
        ['minPrice=900&maxPrice=100', 'minPrice cannot be greater than maxPrice'],
        ['sortBy=password', 'sortBy must be one of: L_SystemPrice, L_ListingDate, LM_Int2_3, L_Keyword2'],
        ['sortBy=L_SystemPrice&sortOrder=sideways', 'sortOrder must be asc or desc'],
    ])('400 for invalid %s', async (qs, error) => {
        const res = await request(app).get(`/api/properties?${qs}`);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error });
        expect(pool.query).not.toHaveBeenCalled();
    });

    it('500 when the database fails', async () => {
        pool.query.mockRejectedValueOnce(new Error('db down'));
        const res = await request(app).get('/api/properties');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Server error' });
    });
});

describe('GET /api/properties/:id', () => {
    it('returns the property', async () => {
        pool.query.mockResolvedValueOnce([[ROW]]);
        const res = await request(app).get('/api/properties/1');
        expect(res.status).toBe(200);
        expect(res.body).toEqual(ROW);
        expect(pool.query.mock.calls[0][1]).toEqual([1]);
    });

    it('404 when no property has that id', async () => {
        pool.query.mockResolvedValueOnce([[]]);
        const res = await request(app).get('/api/properties/999');
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'Property with ID 999 was not found' });
    });

    it.each(['abc', '0', '-1', '1.5', '99999999999999999999'])('400 for invalid id %s', async (id) => {
        const res = await request(app).get(`/api/properties/${id}`);
        expect(res.status).toBe(400);
        expect(pool.query).not.toHaveBeenCalled();
    });

    it('500 when the database fails', async () => {
        pool.query.mockRejectedValueOnce(new Error('db down'));
        const res = await request(app).get('/api/properties/1');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Unable to retrieve this property' });
    });
});

describe('GET /api/properties/:id/openhouses', () => {
    const OPEN_HOUSE = { id: 7, L_ListingID: 'L100', OH_StartTime: '13:00:00' };

    it('looks up the listing id, then returns its open houses', async () => {
        pool.query
            .mockResolvedValueOnce([[{ L_ListingID: 'L100' }]])
            .mockResolvedValueOnce([[OPEN_HOUSE]]);
        const res = await request(app).get('/api/properties/1/openhouses');
        expect(res.status).toBe(200);
        expect(res.body).toEqual([OPEN_HOUSE]);
        expect(pool.query.mock.calls[1][1]).toEqual(['L100']);
    });

    it('returns an empty array when the property has none', async () => {
        pool.query
            .mockResolvedValueOnce([[{ L_ListingID: 'L100' }]])
            .mockResolvedValueOnce([[]]);
        const res = await request(app).get('/api/properties/1/openhouses');
        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });

    it('404 for an unknown property', async () => {
        pool.query.mockResolvedValueOnce([[]]);
        const res = await request(app).get('/api/properties/999/openhouses');
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: 'Property with ID 999 was not found' });
        expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it('400 for an invalid id', async () => {
        const res = await request(app).get('/api/properties/abc/openhouses');
        expect(res.status).toBe(400);
    });

    it('500 when the database fails', async () => {
        pool.query.mockRejectedValueOnce(new Error('db down'));
        const res = await request(app).get('/api/properties/1/openhouses');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ error: 'Unable to retrieve open houses for this property' });
    });
});

describe('GET /api/health', () => {
    it('ok when the database answers', async () => {
        pool.query.mockResolvedValueOnce([[{ 1: 1 }]]);
        const res = await request(app).get('/api/health');
        expect(res.body).toEqual({ status: 'ok', db: 'connected' });
    });

    it('500 when the database is unreachable', async () => {
        pool.query.mockRejectedValueOnce(new Error('db down'));
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ status: 'error', db: 'disconnected' });
    });
});
