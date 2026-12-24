export const finMigrations = [
  { version: '001', url: new URL('../migrations/001_financial_state.sql', import.meta.url) },
  { version: '002', url: new URL('../migrations/002_finalize_and_activation.sql', import.meta.url) },
  { version: '003', url: new URL('../migrations/003_confirmed_release.sql', import.meta.url) },
  { version: '004', url: new URL('../migrations/004_f420_redemption_scope.sql', import.meta.url) },
  { version: '005', url: new URL('../migrations/005_synthetic_terminal_outbox.sql', import.meta.url) },
  { version: '006', url: new URL('../migrations/006_synthetic_movement_origin.sql', import.meta.url) },
  { version: '007', url: new URL('../migrations/007_synthetic_effect_binding.sql', import.meta.url) },
  { version: '008', url: new URL('../migrations/008_f420_fence_counters.sql', import.meta.url) },
  { version: '009', url: new URL('../migrations/009_remove_f424_postgres.sql', import.meta.url) },
  { version: '010', url: new URL('../migrations/010_signed_terminal_outbox.sql', import.meta.url) },
  { version: '011', url: new URL('../migrations/011_order_fence_and_ledger_guards.sql', import.meta.url) },
  { version: '012', url: new URL('../migrations/012_sealed_events_and_deliveries.sql', import.meta.url) },
];
