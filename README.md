# ArthaDvisor

**Deterministic Indian Mutual Fund & SIF Research Workbench**

ArthaDvisor is an open-source, zero-login quantitative analytics suite for Indian mutual funds and Specialised Investment Funds (SIF). All financial calculations, CAS PDF parsing, and tax lot simulations run deterministically in TypeScript—either locally in the browser or via stateless Next.js API routes backed by official AMFI and MFAPI feeds.

---

## Core Modules

- **Planning Calculators** (`/calculators`) — SIP, Step-Up SIP, Lumpsum, SWP, STP & Profit-Transfer STP, Inflation-Adjusted Goal Planner, ELSS Section 80C, XIRR/CAGR, and Cost of Delay.
- **Historical Quant Lab** (`/quant-lab`) — Live MFAPI NAV backtests (SIP, Lumpsum, SWP, STP), multi-fund Rolling Returns & histograms, Sharpe / Sortino / Max Drawdown / Alpha / Beta, and AMFI Category Quartile rankings.
- **AMFI & SIF Research Suite** (`/tools`, `/research/*`) — 72+ research views covering Trailing/Annual/Monthly/Quarterly Returns, Benchmark comparisons, PPF vs ELSS, Fund Screener & Volatility, Live NAV & 52-Week High/Low, Dividends (IDCW), Quarterly AAUM (AMC & Scheme), Debt YTM/Credit Quality, and 75 AMC/SIF Factsheets.
- **Ephemeral Portfolio X-Ray** (`/portfolio-xray`) — 100% browser-local CAMS/KFintech CAS PDF decryption (`pdfjs-dist`), Web Crypto PBKDF2 + AES-GCM `sessionStorage` vault with optional PIN lock & 6-hour auto-purge, SEBI monthly stock overlap matrix, market-cap distribution, and live NAV correlation.
- **SWP & Tax Simulator** (`/swp-simulator`) — Multi-bucket withdrawal modeling, FIFO lot accounting, FY 2024–26 Indian capital gains rules, annual rebalancing, and full architectural print/PDF dossiers.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict)
- **Styling & UI:** Tailwind CSS v4, custom dark-mode architectural blueprint controls (`BlueprintSelect`, `BlueprintDatePicker`, `BlueprintCheckbox`, `NumericInput`), Recharts, `reicon-react`
- **Client Crypto & PDF:** Web Crypto API (`PBKDF2` + `AES-GCM`), `pdfjs-dist`
- **Data Feeds:** AMFI `NAVAll.txt` & `SIF_NAVAll.txt`, AMFI AAUM/NAV History APIs, `MFAPI.in`, SEBI monthly scheme portfolio disclosures
- **Testing:** Vitest (unit & financial math), Playwright (desktop & mobile UI/print verification)

---

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Copy PDF worker & build production bundle |
| `npm run start` | Serve production build |
| `npm run lint` | Run ESLint across workspace |
| `npx vitest run` | Run unit & financial calculation tests |

---

## Disclaimer

ArthaDvisor is built for educational and quantitative research purposes only and does not constitute SEBI-registered investment or tax advice.

## License

MIT
