import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { LanguageProvider } from './i18n/LanguageContext.jsx'
import { MarketProvider } from './i18n/MarketContext.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider><MarketProvider>
      <App />
    </MarketProvider></LanguageProvider>
  </StrictMode>,
)
