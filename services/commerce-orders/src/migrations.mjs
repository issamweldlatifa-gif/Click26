export const commerceMigrations = [
  { version: '001', url: new URL('../migrations/001_payment_state.sql', import.meta.url) },
  { version: '002', url: new URL('../migrations/002_payment_decisions.sql', import.meta.url) },
  { version: '003', url: new URL('../migrations/003_synthetic_fin_inbox.sql', import.meta.url) },
  { version: '004', url: new URL('../migrations/004_receipt_only.sql', import.meta.url) },
  { version: '005', url: new URL('../migrations/005_signed_price_and_fin_results.sql', import.meta.url) },
  { version: '006', url: new URL('../migrations/006_durable_fin_inbox.sql', import.meta.url) },
  { version: '007', url: new URL('../migrations/007_fence_watermark_and_sealed_results.sql', import.meta.url) },
  { version: '008', url: new URL('../migrations/008_sealed_payment_decisions.sql', import.meta.url) },
];
