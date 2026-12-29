import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Station } from './Station';
import './styles.css';

// One address for the complete application, and one each for the two single-purpose screens:
//   /         complete application
//   /order    order intake only
//   /pickup   open orders only (confirm that orders were picked up)
const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
const screen = path === '/order' ? <Station mode="order" /> : path === '/pickup' ? <Station mode="pickup" /> : <App />;

createRoot(document.getElementById('root')!).render(<StrictMode>{screen}</StrictMode>);
