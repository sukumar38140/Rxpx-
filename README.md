# RxPx Hospitals

This workspace contains two applications:

- The **Pharmacy and Lab Billing Form** is the default page at [index.html](./index.html). It fills the RxPx bill templates, previews them, and supports printing or opening a filled PDF. It works offline and does not require login. It keeps patient details for the current browser session and the last bill number of each type in local storage; it does not upload bill data.
- The existing **Hospital Management System** is available at [hms.html](./hms.html). It includes OP, IP, Pharmacy, Lab, Reports, and doctor settings.

## Billing form

Open `index.html` in Chrome, or deploy the workspace to Vercel. Choose a Pharmacy or Lab bill, enter the patient and item details, then use **Open PDF** or **Print bill**. Print on A4 at 100% scale.

The source page is `src/app.html`; the bill PDFs, preview drawings, and logo are in `templates/` and `assets/`. To rebuild the standalone `index.html` after changing a template:

```
npm install
npm run assets
npm run build
```

Changing the form itself requires editing `src/app.html` and running `npm run build`.

## Existing HMS

The HMS frontend is plain HTML, CSS, and JavaScript. To deploy its backend, configure Vercel with a private Google spreadsheet containing an `Events` tab with the header row `id,date,type,operator,payload,at`; enable the Google Sheets and Drive APIs; create a service account and share the spreadsheet with it; and set `SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, and a `SESSION_SECRET` of at least 32 characters. Set `STAFF_EMAIL`, `STAFF_PASSWORD`, `DOCTOR_EMAIL`, and `DOCTOR_PASSWORD` for administrator accounts, or manage staff accounts through the spreadsheet account store. Never commit credentials or `.env` files. Configure prices in Settings before recording visits or billing. Use synthetic patient data while testing.

The HMS supports two roles, append-only Sheets records, CSV preview/import, stock calculation, doctor price controls, patient/visit references, date reports, manual Excel download, and printable itemized bills. Records persist in Sheets across redeployments.

## Limitations

The HMS is a starter, not production-ready. Its printed bills are not GST-compliant invoices or insurance/TPA claim forms; payment collection and insurer claim status are not tracked. Drive uploads and automatic backups, statutory numbering, refunds, record correction, discharge, payment workflow, clinical approval, robust duplicate patient matching, and full audit controls are not implemented. Sheets read-then-append is not transactional; concurrent requests can oversell or duplicate imports. Add serialized writes, rate limiting, stronger authentication, monitoring, backups, privacy review, and accountant verification before using real patient data. The Google integration has not been tested against live credentials. Service account Drive storage may require a shared drive or delegated user credentials. HMS exports are downloaded locally, not saved to Drive. Prices are exact-name matched. The HMS is not an offline application.

The billing form is not an insurance claim system. Coverage and reimbursement are decided by the insurer/TPA.
# Rxpx-
