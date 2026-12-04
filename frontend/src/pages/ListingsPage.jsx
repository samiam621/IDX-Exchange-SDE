import { useEffect, useState } from 'react';
import { fetchProperties } from '../api/client';
import PropertyCard from '../components/PropertyCard';
import PropertyFilters from '../components/PropertyFilters';
import Pagination from '../components/Pagination';

// Sort dropdown options: value is "column:order" using the backend's real column names
const SORT_OPTIONS = [
  ['', 'Default'],
  ['L_SystemPrice:asc', 'Price: low to high'],
  ['L_SystemPrice:desc', 'Price: high to low'],
  ['L_ListingDate:desc', 'Newest listed'],
  ['L_ListingDate:asc', 'Oldest listed'],
  ['LM_Int2_3:desc', 'Sqft: largest'],
  ['LM_Int2_3:asc', 'Sqft: smallest'],
  ['L_Keyword2:desc', 'Beds: most'],
  ['L_Keyword2:asc', 'Beds: fewest'],
];

// Filter form + card grid + pagination
export default function ListingsPage() {
  // active filters and current page (20 listings per page)
  const [filters, setFilters] = useState({});
  const [currentPage, setCurrentPage] = useState(1);
  const [sort, setSort] = useState(''); // "" = default order, else "column:order"
  const [itemsPerPage] = useState(20);
  // result of the latest finished request, tagged with the query it answered
  const [result, setResult] = useState({ key: null, data: null, error: null });

  // one string per distinct query; loading = no answer yet for the CURRENT query
  // split "L_SystemPrice:desc" into sortBy + sortOrder for the API (default sends neither)
  const [sortBy, sortOrder] = sort.split(':');
  // pages are 1-based in the UI but the API takes an offset: page 3 at 20/page skips 40 rows
  const key = JSON.stringify({ ...filters, sortBy, sortOrder, limit: itemsPerPage, offset: (currentPage - 1) * itemsPerPage });
  const loading = result.key !== key;
  const { data, error } = result;

  useEffect(() => {
    // Debug challenge fix: if the query changes before this request finishes, cleanup marks
    // it stale so its late response can't overwrite (flash over) the newer results.
    let stale = false;
    fetchProperties(JSON.parse(key))
      .then((d) => !stale && setResult({ key, data: d, error: null }))
      .catch((err) => !stale && setResult({ key, data: null, error: err.message }));
    return () => { stale = true; };
  }, [key]);

  // new filters (or clearing them) always start at page 1 with the default sort
  const search = (f) => { setFilters(f); setSort(''); setCurrentPage(1); };

  // a new sort order starts at page 1; changing pages keeps the sort
  const changeSort = (e) => { setSort(e.target.value); setCurrentPage(1); };

  // go to another page (filters stay the same) and jump back to the top
  const changePage = (page) => {
    setCurrentPage(page);
    window.scrollTo(0, 0);
  };

  // pick what to show under the filters: loading, error, empty, or results
  let content;
  if (loading) content = <p className="status">Loading properties...</p>;
  else if (error) content = <p className="status error">Error: {error}</p>;
  else if (data.results.length === 0) content = <p className="status">No properties found. Try widening or clearing your filters.</p>;
  else {
    const first = (currentPage - 1) * itemsPerPage + 1; // number of the first listing on this page
    content = (
      <>
        <p>Showing {first}-{first + data.results.length - 1} of {data.total} properties</p>
        <div className="grid">
          {data.results.map((p) => <PropertyCard key={p.id} property={p} />)}
        </div>
        <Pagination
          currentPage={currentPage}
          // round up: 41 results at 20/page is 3 pages, the last one holding 1
          totalPages={Math.ceil(data.total / itemsPerPage)}
          onPageChange={changePage}
        />
      </>
    );
  }

  // filters always stay on screen; Clear = search with no filters
  return (
    <div className="page">
      <PropertyFilters onSearch={search} onClear={() => search({})} />
      {/* sort dropdown: controlled by `sort` state so it resets when filters change */}
      <label className="sort">Sort by{' '}
        <select value={sort} onChange={changeSort}>
          {SORT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {content}
    </div>
  );
}
