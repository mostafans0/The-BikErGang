# Internal presentation limitations

This file is for the project team and is not linked from customer navigation.

- Paymob and Fawry presentation outcomes are application-controlled when `PRESENTATION_MODE=true`; no external authorization, charge, settlement, refund, or reconciliation occurs.
- Application-owned payment references are used. Provider transaction IDs remain null unless a real provider supplies one.
- Shipping progression and internal shipment references are managed by the application; no carrier shipment or carrier tracking record is created.
- Important communication is represented in-app. Transactional email and SMS delivery are intentionally omitted.
- The existing catalog, imagery, review dataset and recommendation inputs are the prepared project dataset; no live merchant feed or external review network is connected.
- Moto AI uses OpenAI only when configured. Otherwise it presents a graceful unavailable state; no generated response is falsely represented as live.
- Analytics reflect captured application events. No arbitrary chart values are inserted for the presentation.
- Production ERP, WMS, tax, carrier and payment-settlement infrastructure are intentionally outside this presentation scope.
- Stale-payment expiry (`expire_stale_payments`) and webhook-loss reconciliation (`reconcilePendingPayments`) run daily via `/api/cron/payments-sweep`, but reconciliation only polls Fawry today — a Paymob transaction-inquiry adapter method was not added because it needs a live Paymob sandbox account to write and verify against, which isn't available yet.
- Refunds are not implemented. `orders.payment_status` allows `'refunded'` at the schema level, and cancellation of a paid order is explicitly refused rather than silently refunding — a real refund would be issued manually through the provider dashboard.
