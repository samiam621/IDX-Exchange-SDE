// @vitest-environment jsdom
// Week 11: clicking a PropertyCard (or pressing Enter on it) opens that property's detail page
import { afterEach, describe, it } from 'vitest';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PropertyCard from '../../src/components/PropertyCard';

afterEach(cleanup);

const HOME = { id: 42, L_Address: '42 Elm St', L_City: 'Irvine', L_State: 'CA', L_SystemPrice: 1000000, L_Photos: '' };

// stand-in detail page that shows which id the router matched
function Detail() {
  return <p>detail for {useParams().id}</p>;
}

const renderCard = () =>
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<PropertyCard property={HOME} />} />
        <Route path="/property/:id" element={<Detail />} />
      </Routes>
    </MemoryRouter>
  );

describe('PropertyCard navigation', () => {
  it('clicking the card navigates to /property/:id', () => {
    renderCard();
    fireEvent.click(screen.getByRole('link'));
    screen.getByText('detail for 42');
  });

  it('pressing Enter on the focused card navigates too', () => {
    renderCard();
    fireEvent.keyDown(screen.getByRole('link'), { key: 'Enter' });
    screen.getByText('detail for 42');
  });
});
