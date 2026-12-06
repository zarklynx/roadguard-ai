import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { seed } from "./services/seed";
// Seeding is a development helper only (needs an inspector login, see README)
if (import.meta.env.DEV) window.seed = seed;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
